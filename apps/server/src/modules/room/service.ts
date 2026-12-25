import { randomUUID } from "node:crypto";
import type {
  RoomMember,
  RoomMode,
  RoomSettings,
  RoomView,
  SessionUser,
  WsSignal,
} from "@s4sa-field/shared";
import type { Env } from "../../config/env";
import { InMemoryLock, type KeyedLock } from "../../infra/lock";
import { type Logger, serializeError } from "../../infra/logger";
import { roomSignalChannel, type SignalBus } from "../../infra/ws-hub";
import type { MatchService } from "../match";
import { hashPassphrase, type RoomStore, type StoredRoomRecord } from "./store";

export class RoomError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RoomError";
  }
}

export interface CreateRoomInput {
  passphrase: string;
  mode?: RoomMode;
  maxPlayers?: number;
  rulesetId?: string;
}

export interface UpdateRoomInput {
  mode?: RoomMode;
  maxPlayers?: number;
  rulesetId?: string;
  teamId?: string | null;
}

function newMember(
  user: SessionUser,
  { isHost, teamId }: Pick<RoomMember, "isHost" | "teamId">,
): RoomMember {
  return {
    playerId: user.id,
    displayName: user.displayName,
    kind: user.kind,
    teamId,
    ready: isHost,
    isHost,
    joinedAt: new Date().toISOString(),
  };
}

export interface RoomServiceDeps {
  env: Env;
  store: RoomStore;
  matchService: MatchService;
  /** サーバーを複数並べるときは、必ず共有の鍵を渡す */
  lock?: KeyedLock;
  logger: Logger;
  signalBus?: SignalBus;
}

export class RoomService {
  private readonly lock: KeyedLock;

  constructor(private readonly deps: RoomServiceDeps) {
    this.lock = deps.lock ?? new InMemoryLock();
  }

  private async publishRoomUpdated(view: RoomView): Promise<void> {
    if (!this.deps.signalBus) {
      return;
    }
    const signal: WsSignal = {
      type: "room.updated",
      roomId: view.roomId,
      version: view.version,
      status: view.status,
      timestamp: new Date().toISOString(),
    };
    try {
      await this.deps.signalBus.publish(roomSignalChannel(view.roomId), signal);
    } catch (err) {
      this.deps.logger.warn("Failed to publish room.updated signal", {
        roomId: view.roomId,
        error: serializeError(err),
      });
    }
  }

  private async loadRoom(roomId: string): Promise<StoredRoomRecord> {
    const record = await this.deps.store.getRoom(roomId);
    if (!record) {
      throw new RoomError(404, "ROOM_NOT_FOUND", "Room not found");
    }
    return record;
  }

  /** 部屋の様子を変えて保存し、中の人へ知らせる。同時に届いた操作は 1 つずつ行う。 */
  private async changeRoom(
    roomId: string,
    change: (record: StoredRoomRecord) => Promise<void> | void,
  ): Promise<RoomView> {
    return this.lock.run(`room:${roomId}`, async () => {
      const record = await this.loadRoom(roomId);
      const before = JSON.stringify(record.view);
      await change(record);
      if (JSON.stringify(record.view) !== before) {
        await this.commit(record);
      }
      return record.view;
    });
  }

  private async commit(record: StoredRoomRecord): Promise<void> {
    record.view.version += 1;
    record.view.updatedAt = new Date().toISOString();
    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
  }

  /** 対戦を終えた部屋か。同じ合言葉で、もう一度集まれるようにするために調べる。 */
  private async isMatchOver({ view }: StoredRoomRecord): Promise<boolean> {
    if (view.status !== "playing" || !view.matchId) {
      return false;
    }
    return (await this.deps.matchService.getProgress(view.matchId)).status !== "playing";
  }

  private assertMember(record: StoredRoomRecord, userId: string): RoomMember {
    const member = record.view.members.find((m) => m.playerId === userId);
    if (!member) {
      throw new RoomError(403, "ROOM_FORBIDDEN", "You are not a member of this room");
    }
    return member;
  }

  async createRoom(user: SessionUser, input: CreateRoomInput): Promise<RoomView> {
    const passphrase = input.passphrase.trim();
    if (passphrase.length < 2 || passphrase.length > 64) {
      throw new RoomError(400, "INVALID_PASSPHRASE", "Passphrase must be 2-64 characters");
    }
    const mode: RoomMode = input.mode ?? "ffa";
    const settings: RoomSettings = {
      mode,
      maxPlayers: this.clampMaxPlayers(input.maxPlayers ?? this.deps.env.GAME_MAX_PLAYERS),
      rulesetId: input.rulesetId,
    };
    const passHash = hashPassphrase(passphrase);

    // 同じ合言葉で同時につくられても、部屋は 1 つにする
    return this.lock.run(`room-pass:${passHash}`, async () => {
      const existingRoomId = await this.deps.store.getRoomIdByPassHash(passHash);
      const existing = existingRoomId ? await this.deps.store.getRoom(existingRoomId) : null;
      if (existing && existing.view.status !== "closed") {
        return this.changeRoom(existing.view.roomId, async (record) => {
          if (await this.isMatchOver(record)) {
            record.view.settings = settings;
            this.reopenFor(record, user);
          } else if (!record.view.members.some((m) => m.playerId === user.id)) {
            throw new RoomError(
              409,
              "PASSPHRASE_IN_USE",
              "That passphrase is already in use by an active room",
            );
          }
        });
      }

      const now = new Date().toISOString();
      const record: StoredRoomRecord = {
        passphraseHash: passHash,
        view: {
          roomId: randomUUID(),
          hostPlayerId: user.id,
          status: "waiting",
          version: 0,
          matchId: null,
          settings,
          members: [newMember(user, { isHost: true, teamId: mode === "team" ? "A" : null })],
          createdAt: now,
          updatedAt: now,
        },
      };
      await this.commit(record);
      return record.view;
    });
  }

  private clampMaxPlayers(requested: number, atLeast = 2): number {
    return Math.max(2, atLeast, Math.min(requested, this.deps.env.GAME_MAX_PLAYERS));
  }

  /** 対戦を終えた部屋を空け、`user` を主催者にして集まるところから始める。 */
  private reopenFor({ view }: StoredRoomRecord, user: SessionUser): void {
    view.status = "waiting";
    view.matchId = null;
    view.hostPlayerId = user.id;
    view.members = [
      newMember(user, { isHost: true, teamId: view.settings.mode === "team" ? "A" : null }),
    ];
  }

  async joinRoom(user: SessionUser, passphraseInput: string): Promise<RoomView> {
    const passphrase = passphraseInput.trim();
    if (passphrase.length === 0) {
      throw new RoomError(400, "INVALID_PASSPHRASE", "Passphrase is required");
    }
    const roomId = await this.deps.store.getRoomIdByPassHash(hashPassphrase(passphrase));
    if (!roomId) {
      throw new RoomError(404, "ROOM_NOT_FOUND", "No active room found for that passphrase");
    }

    return this.changeRoom(roomId, async (record) => {
      const { view } = record;
      if (view.status === "closed") {
        throw new RoomError(404, "ROOM_NOT_FOUND", "Room is closed");
      }
      if (await this.isMatchOver(record)) {
        this.reopenFor(record, user);
        return;
      }
      if (view.members.some((m) => m.playerId === user.id)) {
        return;
      }
      if (view.status !== "waiting") {
        throw new RoomError(409, "ROOM_ALREADY_STARTED", "Room match has already started");
      }
      if (view.members.length >= view.settings.maxPlayers) {
        throw new RoomError(409, "ROOM_FULL", "Room is full");
      }
      const sizeOf = (team: string) => view.members.filter((m) => m.teamId === team).length;
      const teamId = view.settings.mode === "team" ? (sizeOf("B") < sizeOf("A") ? "B" : "A") : null;
      view.members.push(newMember(user, { isHost: false, teamId }));
    });
  }

  async getRoom(userId: string, roomId: string): Promise<RoomView> {
    const record = await this.loadRoom(roomId);
    this.assertMember(record, userId);
    return record.view;
  }

  async updateRoom(userId: string, roomId: string, input: UpdateRoomInput): Promise<RoomView> {
    return this.changeRoom(roomId, (record) => {
      const member = this.assertMember(record, userId);
      const { settings, members, status } = record.view;
      if (status !== "waiting") {
        throw new RoomError(409, "ROOM_NOT_WAITING", "Cannot modify room after match has started");
      }

      const changesSettings =
        input.mode !== undefined || input.maxPlayers !== undefined || input.rulesetId !== undefined;
      if (changesSettings && !member.isHost) {
        throw new RoomError(403, "HOST_ONLY", "Only the room host can update settings");
      }

      if (input.mode !== undefined) {
        settings.mode = input.mode;
        for (const [i, m] of members.entries()) {
          m.teamId = input.mode === "team" ? (m.teamId ?? (i % 2 === 0 ? "A" : "B")) : null;
        }
      }
      if (input.maxPlayers !== undefined) {
        settings.maxPlayers = this.clampMaxPlayers(input.maxPlayers, members.length);
      }
      if (input.rulesetId !== undefined) {
        settings.rulesetId = input.rulesetId;
      }
      if (input.teamId !== undefined) {
        member.teamId = input.teamId;
      }
    });
  }

  async setReady(userId: string, roomId: string, ready?: boolean): Promise<RoomView> {
    return this.changeRoom(roomId, (record) => {
      const member = this.assertMember(record, userId);
      if (record.view.status !== "waiting") {
        throw new RoomError(
          409,
          "ROOM_NOT_WAITING",
          "Cannot change ready state after match started",
        );
      }
      member.ready = ready ?? !member.ready;
    });
  }

  async startRoom(userId: string, roomId: string): Promise<RoomView> {
    return this.changeRoom(roomId, async (record) => {
      const { view } = record;
      const isTeam = view.settings.mode === "team";
      if (!this.assertMember(record, userId).isHost) {
        throw new RoomError(403, "HOST_ONLY", "Only the room host can start the match");
      }
      if (view.status !== "waiting") {
        throw new RoomError(409, "ROOM_ALREADY_STARTED", "Match has already started");
      }
      if (view.members.length < 2) {
        throw new RoomError(400, "NOT_ENOUGH_PLAYERS", "At least 2 players are required to start");
      }
      if (view.members.some((m) => !m.isHost && !m.ready)) {
        throw new RoomError(400, "PLAYERS_NOT_READY", "All players must be ready before starting");
      }
      if (isTeam && new Set(view.members.map((m) => m.teamId ?? "A")).size < 2) {
        throw new RoomError(
          400,
          "TEAMS_REQUIRED",
          "Team mode requires players on at least two different teams",
        );
      }

      const started = await this.deps.matchService.startOnlineMatch({
        mode: "online",
        players: view.members.map((m) => ({
          id: m.playerId,
          name: m.displayName,
          isCpu: false,
          teamId: isTeam ? (m.teamId ?? "A") : undefined,
        })),
      });
      view.status = "playing";
      view.matchId = started.matchId;
    });
  }

  async leaveRoom(userId: string, roomId: string): Promise<{ ok: true; room: RoomView | null }> {
    const view = await this.changeRoom(roomId, (record) => {
      this.assertMember(record, userId);
      const remaining = record.view.members.filter((m) => m.playerId !== userId);
      record.view.members = remaining;
      const nextHost = remaining.find((m) => m.isHost) ?? remaining[0];
      if (nextHost) {
        nextHost.isHost = true;
        record.view.hostPlayerId = nextHost.playerId;
      } else {
        record.view.status = "closed";
      }
    });
    return { ok: true, room: view.status === "closed" ? null : view };
  }
}
