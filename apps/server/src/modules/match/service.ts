import { randomUUID } from "node:crypto";
import {
  type BattleEvent,
  type CardDefinition,
  type CpuProfile,
  createInitialMatchState,
  createOfficialRegistry,
  decideCpuCommand,
  type EffectRegistry,
  type InitialPlayerInput,
  type MaskedMatchView,
  type MatchConfig,
  type MatchState,
  maskEventsForPlayer,
  maskMatchStateForPlayer,
  type PlayerCommand,
  type SessionUser,
  step,
  type WsSignal,
} from "@s4sa-field/shared";
import type { Env } from "../../config/env";
import { type Logger, serializeError } from "../../infra/logger";
import { matchSignalChannel, type SignalBus } from "../../infra/ws-hub";
import type {
  MatchLogRepository,
  MatchMode,
  MatchStore,
  StoredMatchRecord,
  TournamentMatchContext,
} from "./store";

const MAX_AUTO_CPU_STEPS = 80;

const CPU_NAMES = ["ベアトリーチェ", "カスパル", "ヴィオラ"] as const;
const CPU_ELEMENTS = ["fire", "water", "wood"] as const;

export class MatchError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "MatchError";
  }
}

export interface MatchResponse {
  view: MaskedMatchView;
  events: BattleEvent[];
  turnDeadlineAt: string | null;
}

export type ActionCommandInput =
  | {
      type: "play_card";
      cardIndex: number;
      extraCardIndexes?: number[];
      targetPlayerId?: string;
    }
  | {
      type: "pray";
    }
  | {
      type: "exchange";
      direction: "mp_to_gold" | "gold_to_mp";
      amount: number;
    }
  | {
      type: "surrender";
    };

export interface StartPracticeInput {
  playerCount?: 2 | 4;
  cpuProfile?: CpuProfile;
  allowExceptionCards?: boolean;
  seed?: number;
}

export interface StartOnlineMatchInput {
  mode: Exclude<MatchMode, "practice">;
  players: InitialPlayerInput[];
  allowExceptionCards?: boolean;
  seed?: number;
  tournamentContext?: TournamentMatchContext;
}

/** 工房でつくられ、公式カードになっているカードをすべて返す。 */
export type CreatedCardLoader = () => Promise<CardDefinition[]>;
export type MatchFinishedHook = (record: StoredMatchRecord) => Promise<void>;

export interface MatchServiceDeps {
  env: Env;
  store: MatchStore;
  logger: Logger;
  signalBus?: SignalBus;
  matchLogRepository?: MatchLogRepository;
  baseRegistry?: EffectRegistry;
  createdCardLoader?: CreatedCardLoader;
  onMatchFinished?: MatchFinishedHook;
}

function getWaitingPlayer(state: MatchState) {
  if (state.phase === "finished") {
    return null;
  }
  if (state.phase === "defense_prompt" && state.pendingAttack) {
    const targetId = state.pendingAttack.targetPlayerIds[state.pendingAttack.currentDefenseIndex];
    if (!targetId) {
      return null;
    }
    const target = state.players.find((p) => p.id === targetId);
    return target?.alive ? target : null;
  }
  if (state.phase === "action_select") {
    const active = state.players[state.activePlayerIndex];
    return active?.alive ? active : null;
  }
  return null;
}

function getWaitingCpuId(state: MatchState): string | null {
  const waiting = getWaitingPlayer(state);
  return waiting?.isCpu ? waiting.id : null;
}

function generateSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}

function computeDeadline(state: MatchState, env: Env, nowMs = Date.now()): string | null {
  if (state.phase === "finished") {
    return null;
  }
  const timeoutSec =
    state.phase === "defense_prompt" ? env.GAME_DEFENSE_TIMEOUT_SEC : env.GAME_TURN_TIMEOUT_SEC;
  return new Date(nowMs + timeoutSec * 1000).toISOString();
}

export class MatchService {
  private readonly baseRegistry: EffectRegistry;
  private createdCardLoader?: CreatedCardLoader;
  private onMatchFinished?: MatchFinishedHook;

  constructor(private readonly deps: MatchServiceDeps) {
    this.baseRegistry = deps.baseRegistry ?? createOfficialRegistry();
    this.createdCardLoader = deps.createdCardLoader;
    this.onMatchFinished = deps.onMatchFinished;
  }

  setCreatedCardLoader(loader: CreatedCardLoader): void {
    this.createdCardLoader = loader;
  }

  setOnMatchFinished(hook: MatchFinishedHook): void {
    this.onMatchFinished = hook;
  }

  private registryForRecord(record: StoredMatchRecord): EffectRegistry {
    const snapshot = record.customCardSnapshot;
    if (!snapshot || Object.keys(snapshot).length === 0) {
      return this.baseRegistry;
    }
    return {
      cards: {
        ...this.baseRegistry.cards,
        ...snapshot,
      },
      statuses: this.baseRegistry.statuses,
    };
  }

  private registryForCards(createdCards: CardDefinition[]): {
    registry: EffectRegistry;
    snapshot: Record<string, CardDefinition>;
  } {
    const snapshot: Record<string, CardDefinition> = {};
    for (const card of createdCards) {
      snapshot[card.id] = card;
    }
    return {
      snapshot,
      registry:
        createdCards.length > 0
          ? {
              cards: {
                ...this.baseRegistry.cards,
                ...snapshot,
              },
              statuses: this.baseRegistry.statuses,
            }
          : this.baseRegistry,
    };
  }

  private buildMatchConfig(allowExceptionCardsOverride?: boolean): MatchConfig {
    const { env } = this.deps;
    return {
      defaultHp: env.GAME_DEFAULT_HP,
      maxHpCap: env.GAME_MAX_HP_CAP,
      defaultMp: env.GAME_DEFAULT_MP,
      maxMpCap: env.GAME_MAX_MP_CAP,
      defaultGold: env.GAME_DEFAULT_GOLD,
      initialHandSize: env.GAME_INITIAL_HAND_SIZE,
      maxHandSize: env.GAME_MAX_HAND_SIZE,
      allowExceptionCards: allowExceptionCardsOverride ?? env.GAME_ALLOW_EXCEPTION_CARDS_DEFAULT,
      engineMaxSteps: env.GAME_ENGINE_MAX_STEPS,
      engineMaxChainDepth: env.GAME_ENGINE_MAX_CHAIN_DEPTH,
    };
  }

  private advanceCpuLoop(
    initialState: MatchState,
    registry: EffectRegistry,
  ): {
    state: MatchState;
    events: BattleEvent[];
  } {
    let state = initialState;
    const events: BattleEvent[] = [];

    for (let i = 0; i < MAX_AUTO_CPU_STEPS; i++) {
      const cpuId = getWaitingCpuId(state);
      if (!cpuId) {
        break;
      }
      const cmd = decideCpuCommand(state, cpuId, registry);
      const stepped = step(state, cmd, registry);
      state = stepped.nextState;
      events.push(...stepped.events);
    }

    return { state, events };
  }

  private async publishMatchUpdated(state: MatchState): Promise<void> {
    if (!this.deps.signalBus) {
      return;
    }
    const signal: WsSignal = {
      type: "match.updated",
      matchId: state.matchId,
      version: state.version,
      lastEventSeq: state.lastEventSeq,
      phase: state.phase,
      timestamp: new Date().toISOString(),
    };
    try {
      await this.deps.signalBus.publish(matchSignalChannel(state.matchId), signal);
    } catch (err) {
      this.deps.logger.warn("Failed to publish match.updated signal", {
        matchId: state.matchId,
        error: serializeError(err),
      });
    }
  }

  private async handleFinishedSideEffects(
    record: StoredMatchRecord,
    newEvents: BattleEvent[],
  ): Promise<boolean> {
    if (record.state.phase !== "finished" || record.finishedLogged) {
      return record.finishedLogged;
    }

    let logged = false;
    if (this.deps.matchLogRepository) {
      try {
        const allEvents = await this.deps.store.getEventsSince(record.state.matchId, 0);
        const combined = allEvents.length > 0 ? allEvents : newEvents;
        await this.deps.matchLogRepository.recordFinishedMatch(record, combined);
        logged = true;
      } catch (err) {
        this.deps.logger.warn("Failed to persist finished match log", {
          matchId: record.state.matchId,
          error: serializeError(err),
        });
      }
    } else {
      logged = true;
    }

    if (this.onMatchFinished) {
      try {
        await this.onMatchFinished(record);
      } catch (err) {
        this.deps.logger.warn("onMatchFinished callback failed", {
          matchId: record.state.matchId,
          error: serializeError(err),
        });
      }
    }

    return logged;
  }

  private canUserAccessRecord(userId: string, record: StoredMatchRecord): boolean {
    if (record.ownerUserId === userId) {
      return true;
    }
    return Array.isArray(record.participantUserIds) && record.participantUserIds.includes(userId);
  }

  async canViewMatch(userId: string, matchId: string): Promise<boolean> {
    const record = await this.deps.store.getMatch(matchId);
    if (!record) {
      return false;
    }
    return this.canUserAccessRecord(userId, record);
  }

  private async loadOwnedMatch(viewerUserId: string, matchId: string): Promise<StoredMatchRecord> {
    const record = await this.deps.store.getMatch(matchId);
    if (!record) {
      throw new MatchError(404, "MATCH_NOT_FOUND", "Match not found");
    }
    if (!this.canUserAccessRecord(viewerUserId, record)) {
      throw new MatchError(403, "MATCH_FORBIDDEN", "You do not have access to this match");
    }
    return record;
  }

  private toResponse(
    record: StoredMatchRecord,
    viewerUserId: string,
    events: BattleEvent[],
  ): MatchResponse {
    const registry = this.registryForRecord(record);
    return {
      view: maskMatchStateForPlayer(record.state, viewerUserId, registry),
      events: maskEventsForPlayer(events, viewerUserId),
      turnDeadlineAt: record.turnDeadlineAt ?? null,
    };
  }

  /**
   * 対戦の山札に入るカード一式。同梱のカードと、工房でつくられたカードを区別しない。
   * 途中でカードが直されても対戦が変わらないよう、開始時の内容を控えておく。
   */
  private async loadCardPool() {
    let created: CardDefinition[] = [];
    try {
      created = (await this.createdCardLoader?.()) ?? [];
    } catch (err) {
      // カードを読めなくても、同梱のカードだけで対戦は始められる
      this.deps.logger.warn("Failed to load created cards for match", {
        error: serializeError(err),
      });
    }
    return { ...this.registryForCards(created), createdCount: created.length };
  }

  async startPracticeMatch(
    ownerUser: SessionUser,
    input: StartPracticeInput,
  ): Promise<MatchResponse> {
    const playerCount = input.playerCount ?? 2;
    const cpuProfile: CpuProfile = input.cpuProfile ?? "balanced";
    const seed =
      typeof input.seed === "number" && Number.isFinite(input.seed)
        ? Math.floor(input.seed) >>> 0
        : generateSeed();
    const matchId = randomUUID();
    const config = this.buildMatchConfig(input.allowExceptionCards);

    const { registry, snapshot, createdCount } = await this.loadCardPool();

    const players: InitialPlayerInput[] = [
      {
        id: ownerUser.id,
        name: ownerUser.displayName,
        isCpu: false,
        element: "none",
      },
    ];
    for (let i = 0; i < playerCount - 1; i++) {
      players.push({
        id: `cpu-${i + 1}`,
        name: CPU_NAMES[i] ?? `CPU ${i + 1}`,
        isCpu: true,
        cpuProfile,
        element: CPU_ELEMENTS[i % CPU_ELEMENTS.length] ?? "none",
      });
    }

    const initialState = createInitialMatchState({
      matchId,
      seed,
      players,
      config,
      registry,
    });

    const startedEvent: BattleEvent = {
      seq: initialState.lastEventSeq + 1,
      type: "match.started",
      turn: initialState.turn,
      message: `${playerCount}人対戦を開始しました`,
      meta: {
        mode: "practice",
        seed,
        allowExceptionCards: config.allowExceptionCards,
        createdCardCount: createdCount,
      },
    };
    const stateWithStart: MatchState = {
      ...initialState,
      lastEventSeq: startedEvent.seq,
    };

    const advanced = this.advanceCpuLoop(stateWithStart, registry);
    const events: BattleEvent[] = [startedEvent, ...advanced.events];

    const record: StoredMatchRecord = {
      mode: "practice",
      state: advanced.state,
      viewerPlayerId: ownerUser.id,
      ownerUserId: ownerUser.id,
      participantUserIds: [ownerUser.id],
      customCardSnapshot: snapshot,
      seed,
      startedAt: new Date().toISOString(),
      finishedLogged: false,
      turnDeadlineAt: computeDeadline(advanced.state, this.deps.env),
    };

    await this.deps.store.saveMatch(record, events);
    record.finishedLogged = await this.handleFinishedSideEffects(record, events);
    if (record.finishedLogged) {
      await this.deps.store.saveMatch(record, []);
    }
    await this.publishMatchUpdated(record.state);

    return this.toResponse(record, ownerUser.id, events);
  }

  async startOnlineMatch(input: StartOnlineMatchInput): Promise<{
    matchId: string;
    turnDeadlineAt: string | null;
    events: BattleEvent[];
  }> {
    if (input.players.length < 2) {
      throw new MatchError(400, "INVALID_PLAYER_COUNT", "At least 2 players are required");
    }

    const seed =
      typeof input.seed === "number" && Number.isFinite(input.seed)
        ? Math.floor(input.seed) >>> 0
        : generateSeed();
    const matchId = randomUUID();
    const config = this.buildMatchConfig(input.allowExceptionCards);
    const { registry, snapshot, createdCount } = await this.loadCardPool();

    const initialState = createInitialMatchState({
      matchId,
      seed,
      players: input.players,
      config,
      registry,
    });

    const startedEvent: BattleEvent = {
      seq: initialState.lastEventSeq + 1,
      type: "match.started",
      turn: initialState.turn,
      message: `${input.players.length}人${input.mode === "tournament" ? "トーナメント" : "オンライン"}対戦を開始しました`,
      meta: {
        mode: input.mode,
        seed,
        allowExceptionCards: config.allowExceptionCards,
        createdCardCount: createdCount,
      },
    };
    const stateWithStart: MatchState = {
      ...initialState,
      lastEventSeq: startedEvent.seq,
    };

    const humanIds = input.players.filter((p) => !p.isCpu).map((p) => p.id);
    const ownerUserId = humanIds[0] ?? input.players[0]?.id ?? "";

    const record: StoredMatchRecord = {
      mode: input.mode,
      state: stateWithStart,
      viewerPlayerId: ownerUserId,
      ownerUserId,
      participantUserIds: humanIds,
      customCardSnapshot: snapshot,
      seed,
      startedAt: new Date().toISOString(),
      finishedLogged: false,
      turnDeadlineAt: computeDeadline(stateWithStart, this.deps.env),
      tournamentContext: input.tournamentContext,
    };

    const events: BattleEvent[] = [startedEvent];
    await this.deps.store.saveMatch(record, events);
    await this.publishMatchUpdated(record.state);

    return {
      matchId,
      turnDeadlineAt: record.turnDeadlineAt,
      events,
    };
  }

  async getMatchState(
    viewerUserId: string,
    matchId: string,
    sinceEventSeq = 0,
  ): Promise<MatchResponse> {
    const record = await this.loadOwnedMatch(viewerUserId, matchId);
    const events = await this.deps.store.getEventsSince(matchId, sinceEventSeq);
    return this.toResponse(record, viewerUserId, events);
  }

  private async executePlayerCommand(input: {
    viewerUserId: string;
    matchId: string;
    idempotencyKey?: string;
    expectedVersion: number;
    command: PlayerCommand;
  }): Promise<MatchResponse> {
    return this.deps.store.withLock(input.matchId, async () => {
      const record = await this.loadOwnedMatch(input.viewerUserId, input.matchId);

      if (input.idempotencyKey) {
        const cached = await this.deps.store.getIdempotencyResponse<MatchResponse>(
          input.matchId,
          input.idempotencyKey,
        );
        if (cached) {
          return cached;
        }
      }

      if (record.state.version !== input.expectedVersion) {
        throw new MatchError(
          409,
          "VERSION_CONFLICT",
          `Expected version ${input.expectedVersion}, but current version is ${record.state.version}`,
        );
      }

      if (record.state.phase === "finished") {
        throw new MatchError(400, "MATCH_ALREADY_FINISHED", "Match has already finished");
      }

      const registry = this.registryForRecord(record);
      let stepped: { nextState: MatchState; events: BattleEvent[] };
      try {
        stepped = step(record.state, input.command, registry);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Invalid match command";
        throw new MatchError(400, "INVALID_COMMAND", message);
      }

      const advanced = this.advanceCpuLoop(stepped.nextState, registry);
      const allNewEvents = [...stepped.events, ...advanced.events];

      const updatedRecord: StoredMatchRecord = {
        ...record,
        state: advanced.state,
        turnDeadlineAt: computeDeadline(advanced.state, this.deps.env),
      };

      await this.deps.store.saveMatch(updatedRecord, allNewEvents);
      updatedRecord.finishedLogged = await this.handleFinishedSideEffects(
        updatedRecord,
        allNewEvents,
      );
      if (updatedRecord.finishedLogged && !record.finishedLogged) {
        await this.deps.store.saveMatch(updatedRecord, []);
      }
      await this.publishMatchUpdated(updatedRecord.state);

      const response = this.toResponse(updatedRecord, input.viewerUserId, allNewEvents);
      if (input.idempotencyKey) {
        await this.deps.store.setIdempotencyResponse(input.matchId, input.idempotencyKey, response);
      }
      return response;
    });
  }

  async submitAction(
    viewerUserId: string,
    matchId: string,
    idempotencyKey: string | undefined,
    expectedVersion: number,
    action: ActionCommandInput,
  ): Promise<MatchResponse> {
    let command: PlayerCommand;
    switch (action.type) {
      case "play_card":
        command = {
          type: "play_card",
          playerId: viewerUserId,
          cardIndex: action.cardIndex,
          extraCardIndexes: action.extraCardIndexes,
          targetPlayerId: action.targetPlayerId,
        };
        break;
      case "pray":
        command = { type: "pray", playerId: viewerUserId };
        break;
      case "exchange":
        command = {
          type: "exchange",
          playerId: viewerUserId,
          direction: action.direction,
          amount: action.amount,
        };
        break;
      case "surrender":
        command = { type: "surrender", playerId: viewerUserId };
        break;
    }

    return this.executePlayerCommand({
      viewerUserId,
      matchId,
      idempotencyKey,
      expectedVersion,
      command,
    });
  }

  async submitDefense(
    viewerUserId: string,
    matchId: string,
    idempotencyKey: string | undefined,
    expectedVersion: number,
    cardIndex?: number,
    extraCardIndexes?: number[],
  ): Promise<MatchResponse> {
    return this.executePlayerCommand({
      viewerUserId,
      matchId,
      idempotencyKey,
      expectedVersion,
      command: {
        type: "defend",
        playerId: viewerUserId,
        cardIndex,
        extraCardIndexes,
      },
    });
  }

  async leaveMatch(viewerUserId: string, matchId: string): Promise<MatchResponse> {
    return this.deps.store.withLock(matchId, async () => {
      const record = await this.loadOwnedMatch(viewerUserId, matchId);
      if (record.state.phase === "finished") {
        return this.toResponse(record, viewerUserId, []);
      }

      const registry = this.registryForRecord(record);
      const stepped = step(record.state, { type: "surrender", playerId: viewerUserId }, registry);
      const advanced = this.advanceCpuLoop(stepped.nextState, registry);
      const allNewEvents = [...stepped.events, ...advanced.events];

      const updatedRecord: StoredMatchRecord = {
        ...record,
        state: advanced.state,
        turnDeadlineAt: computeDeadline(advanced.state, this.deps.env),
      };
      await this.deps.store.saveMatch(updatedRecord, allNewEvents);
      updatedRecord.finishedLogged = await this.handleFinishedSideEffects(
        updatedRecord,
        allNewEvents,
      );
      if (updatedRecord.finishedLogged && !record.finishedLogged) {
        await this.deps.store.saveMatch(updatedRecord, []);
      }
      await this.publishMatchUpdated(updatedRecord.state);
      return this.toResponse(updatedRecord, viewerUserId, allNewEvents);
    });
  }

  async tickExpiredMatches(nowMs = Date.now()): Promise<number> {
    const activeIds = await this.deps.store.listActiveMatchIds();
    let processed = 0;

    for (const matchId of activeIds) {
      try {
        const didTick = await this.deps.store.withLock(matchId, async () => {
          const record = await this.deps.store.getMatch(matchId);
          if (!record || record.state.phase === "finished" || !record.turnDeadlineAt) {
            return false;
          }
          if (Date.parse(record.turnDeadlineAt) > nowMs) {
            return false;
          }
          const waiting = getWaitingPlayer(record.state);
          if (!waiting) {
            return false;
          }

          const registry = this.registryForRecord(record);
          const autoCommand: PlayerCommand =
            record.state.phase === "defense_prompt"
              ? { type: "defend", playerId: waiting.id }
              : { type: "pray", playerId: waiting.id };

          const stepped = step(record.state, autoCommand, registry);
          const advanced = this.advanceCpuLoop(stepped.nextState, registry);
          const allNewEvents = [...stepped.events, ...advanced.events];

          const updatedRecord: StoredMatchRecord = {
            ...record,
            state: advanced.state,
            turnDeadlineAt: computeDeadline(advanced.state, this.deps.env, nowMs),
          };
          await this.deps.store.saveMatch(updatedRecord, allNewEvents);
          updatedRecord.finishedLogged = await this.handleFinishedSideEffects(
            updatedRecord,
            allNewEvents,
          );
          if (updatedRecord.finishedLogged && !record.finishedLogged) {
            await this.deps.store.saveMatch(updatedRecord, []);
          }
          await this.publishMatchUpdated(updatedRecord.state);
          return true;
        });

        if (didTick) {
          processed += 1;
        }
      } catch (err) {
        this.deps.logger.warn("Failed to tick expired match", {
          matchId,
          error: serializeError(err),
        });
      }
    }

    return processed;
  }
}
