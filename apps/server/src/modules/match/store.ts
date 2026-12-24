import { randomUUID } from "node:crypto";
import type { BattleEvent, CardDefinition, MatchState } from "@s4sa-field/shared";
import type Redis from "ioredis";
import type { Prisma } from "../../generated/prisma/client";
import type { Database } from "../../infra/db";

export const MATCH_STATE_TTL_SEC = 4 * 60 * 60; // 4 hours per docs/03 Sec 2
export const MATCH_IDEMPOTENCY_TTL_SEC = 2 * 60; // 2 minutes per docs/03 Sec 2
export const MATCH_LOCK_TTL_MS = 5_000; // 5 seconds per docs/03 Sec 2
const TIMED_MATCHES_SET_KEY = "match:timed";

const matchStateKey = (matchId: string) => `match:${matchId}:state`;
const matchEventsKey = (matchId: string) => `match:${matchId}:events`;
const matchLockKey = (matchId: string) => `match:${matchId}:lock`;
const matchIdempotencyKey = (matchId: string, key: string) => `match:${matchId}:idempotency:${key}`;

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export type MatchMode = "practice" | "online" | "tournament";

export interface TournamentMatchContext {
  tournamentId: string;
  tournamentMatchId: string;
}

export interface StoredMatchRecord {
  mode: MatchMode;
  state: MatchState;
  viewerPlayerId: string;
  ownerUserId: string;
  participantUserIds: string[];
  customCardSnapshot: Record<string, CardDefinition>;
  seed: number;
  startedAt: string;
  finishedLogged: boolean;
  turnDeadlineAt: string | null;
  tournamentContext?: TournamentMatchContext;
}

export interface MatchStore {
  getMatch(matchId: string): Promise<StoredMatchRecord | null>;
  saveMatch(record: StoredMatchRecord, newEvents: BattleEvent[]): Promise<void>;
  getEventsSince(matchId: string, sinceEventSeq: number): Promise<BattleEvent[]>;
  getIdempotencyResponse<T>(matchId: string, key: string): Promise<T | null>;
  setIdempotencyResponse<T>(matchId: string, key: string, value: T): Promise<void>;
  withLock<T>(matchId: string, fn: () => Promise<T>): Promise<T>;
  /** 持ち時間を見張る必要のある対戦 */
  listTimedMatchIds(): Promise<string[]>;
}

export interface MatchLogRepository {
  recordFinishedMatch(record: StoredMatchRecord, events: BattleEvent[]): Promise<void>;
}

function parseJson<T>(raw: string | null): T | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class RedisPracticeMatchStore implements MatchStore {
  constructor(private readonly redis: Redis) {}

  async getMatch(matchId: string): Promise<StoredMatchRecord | null> {
    const raw = await this.redis.get(matchStateKey(matchId));
    return parseJson<StoredMatchRecord>(raw);
  }

  async saveMatch(record: StoredMatchRecord, newEvents: BattleEvent[]): Promise<void> {
    const matchId = record.state.matchId;
    const stateK = matchStateKey(matchId);
    const eventsK = matchEventsKey(matchId);
    const multi = this.redis.multi();
    multi.set(stateK, JSON.stringify(record), "EX", MATCH_STATE_TTL_SEC);
    if (newEvents.length > 0) {
      multi.rpush(eventsK, ...newEvents.map((ev) => JSON.stringify(ev)));
      multi.expire(eventsK, MATCH_STATE_TTL_SEC);
    }
    if (record.turnDeadlineAt === null) {
      multi.srem(TIMED_MATCHES_SET_KEY, matchId);
    } else {
      multi.sadd(TIMED_MATCHES_SET_KEY, matchId);
    }
    await multi.exec();
  }

  async getEventsSince(matchId: string, sinceEventSeq: number): Promise<BattleEvent[]> {
    const raws = await this.redis.lrange(matchEventsKey(matchId), 0, -1);
    const result: BattleEvent[] = [];
    for (const raw of raws) {
      const parsed = parseJson<BattleEvent>(raw);
      if (parsed && parsed.seq > sinceEventSeq) {
        result.push(parsed);
      }
    }
    return result;
  }

  async getIdempotencyResponse<T>(matchId: string, key: string): Promise<T | null> {
    const raw = await this.redis.get(matchIdempotencyKey(matchId, key));
    return parseJson<T>(raw);
  }

  async setIdempotencyResponse<T>(matchId: string, key: string, value: T): Promise<void> {
    await this.redis.set(
      matchIdempotencyKey(matchId, key),
      JSON.stringify(value),
      "EX",
      MATCH_IDEMPOTENCY_TTL_SEC,
    );
  }

  async withLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const key = matchLockKey(matchId);
    const token = randomUUID();
    const maxAttempts = 25;
    let acquired = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const res = await this.redis.set(key, token, "PX", MATCH_LOCK_TTL_MS, "NX");
      if (res === "OK") {
        acquired = true;
        break;
      }
      await sleep(20 + Math.min(attempt * 10, 80));
    }

    if (!acquired) {
      throw new Error(`Failed to acquire lock for match ${matchId}`);
    }

    try {
      return await fn();
    } finally {
      await this.redis.eval(RELEASE_LOCK_LUA, 1, key, token).catch(() => {});
    }
  }

  async listTimedMatchIds(): Promise<string[]> {
    return this.redis.smembers(TIMED_MATCHES_SET_KEY);
  }
}

export class InMemoryPracticeMatchStore implements MatchStore {
  private readonly matches = new Map<string, StoredMatchRecord>();
  private readonly events = new Map<string, BattleEvent[]>();
  private readonly idempotency = new Map<string, string>();
  private readonly timedIds = new Set<string>();
  private readonly lockChains = new Map<string, Promise<void>>();

  async getMatch(matchId: string): Promise<StoredMatchRecord | null> {
    const existing = this.matches.get(matchId);
    return existing ? (JSON.parse(JSON.stringify(existing)) as StoredMatchRecord) : null;
  }

  async saveMatch(record: StoredMatchRecord, newEvents: BattleEvent[]): Promise<void> {
    const id = record.state.matchId;
    this.matches.set(id, JSON.parse(JSON.stringify(record)) as StoredMatchRecord);
    if (newEvents.length > 0) {
      const current = this.events.get(id) ?? [];
      current.push(...(JSON.parse(JSON.stringify(newEvents)) as BattleEvent[]));
      this.events.set(id, current);
    }
    if (record.turnDeadlineAt === null) {
      this.timedIds.delete(id);
    } else {
      this.timedIds.add(id);
    }
  }

  async getEventsSince(matchId: string, sinceEventSeq: number): Promise<BattleEvent[]> {
    const list = this.events.get(matchId) ?? [];
    return list.filter((ev) => ev.seq > sinceEventSeq);
  }

  async getIdempotencyResponse<T>(matchId: string, key: string): Promise<T | null> {
    const raw = this.idempotency.get(matchIdempotencyKey(matchId, key));
    return parseJson<T>(raw ?? null);
  }

  async setIdempotencyResponse<T>(matchId: string, key: string, value: T): Promise<void> {
    this.idempotency.set(matchIdempotencyKey(matchId, key), JSON.stringify(value));
  }

  async withLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.lockChains.get(matchId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const nextChain = previous.then(() => gate);
    this.lockChains.set(matchId, nextChain);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.lockChains.get(matchId) === nextChain) {
        this.lockChains.delete(matchId);
      }
    }
  }

  async listTimedMatchIds(): Promise<string[]> {
    return Array.from(this.timedIds);
  }
}

export class PrismaMatchLogRepository implements MatchLogRepository {
  constructor(private readonly db: Database) {}

  async recordFinishedMatch(record: StoredMatchRecord, events: BattleEvent[]): Promise<void> {
    const { state } = record;
    const participants = state.players.map((p) => ({
      id: p.id,
      name: p.name,
      isCpu: p.isCpu,
      teamId: p.teamId ?? null,
      finalHp: p.hp,
      alive: p.alive,
      isWinner: state.winnerTeamId ? state.winnerTeamId === p.teamId : state.winnerId === p.id,
    }));

    const eventsSummary = events.map((ev) => ({
      seq: ev.seq,
      type: ev.type,
      turn: ev.turn,
      actorId: ev.actorId ?? null,
      targetId: ev.targetId ?? null,
      cardId: ev.cardId ?? null,
      amount: ev.amount ?? null,
    }));

    await this.db.matchLog.create({
      data: {
        id: state.matchId,
        mode: record.mode,
        rulesetSnapshot: state.config as unknown as Prisma.InputJsonValue,
        prngSeed: BigInt(record.seed),
        participants: participants as unknown as Prisma.InputJsonValue,
        winnerRef: state.winnerTeamId ?? state.winnerId,
        turnCount: state.turn,
        eventsSummary: eventsSummary as unknown as Prisma.InputJsonValue,
        startedAt: new Date(record.startedAt),
        finishedAt: new Date(),
      },
    });
  }
}
