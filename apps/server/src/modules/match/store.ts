import type { BattleEvent, CardDefinition, MatchState } from "@s4sa-field/shared";
import type Redis from "ioredis";
import type { Prisma } from "../../generated/prisma/client";
import type { Database } from "../../infra/db";

export const MATCH_STATE_TTL_SEC = 4 * 60 * 60;
export const MATCH_IDEMPOTENCY_TTL_SEC = 2 * 60;
const TIMED_MATCHES_SET_KEY = "match:active";

const matchStateKey = (matchId: string) => `match:${matchId}:state`;
const matchEventsKey = (matchId: string) => `match:${matchId}:events`;
const matchIdempotencyKey = (matchId: string, key: string) => `match:${matchId}:idempotency:${key}`;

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
  /** 持ち時間を見張る必要のある対戦 */
  listTimedMatchIds(): Promise<string[]>;
  /** 保存期限が切れたなどで、もう見張らなくてよい対戦を外す */
  untrackTimedMatch(matchId: string): Promise<void>;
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

export class RedisMatchStore implements MatchStore {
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
    const key = matchEventsKey(matchId);
    const first = parseJson<BattleEvent>(await this.redis.lindex(key, 0));
    if (!first) {
      return [];
    }
    // 出来事の番号は途切れずに並ぶので、最初の番号との差がリストの位置になる
    const raws = await this.redis.lrange(key, Math.max(0, sinceEventSeq + 1 - first.seq), -1);
    return raws.flatMap((raw) => parseJson<BattleEvent>(raw) ?? []);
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

  async listTimedMatchIds(): Promise<string[]> {
    return this.redis.smembers(TIMED_MATCHES_SET_KEY);
  }

  async untrackTimedMatch(matchId: string): Promise<void> {
    await this.redis.srem(TIMED_MATCHES_SET_KEY, matchId);
  }
}

export class InMemoryMatchStore implements MatchStore {
  private readonly matches = new Map<string, StoredMatchRecord>();
  private readonly events = new Map<string, BattleEvent[]>();
  private readonly idempotency = new Map<string, string>();
  private readonly timedIds = new Set<string>();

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

  async listTimedMatchIds(): Promise<string[]> {
    return Array.from(this.timedIds);
  }

  async untrackTimedMatch(matchId: string): Promise<void> {
    this.timedIds.delete(matchId);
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
