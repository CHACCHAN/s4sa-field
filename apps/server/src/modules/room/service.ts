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
  allowExceptionCards?: boolean;
  rulesetId?: string;
  customCardIds?: string[];
}

export interface UpdateRoomInput {
  mode?: RoomMode;
  maxPlayers?: number;
  allowExceptionCards?: boolean;
  rulesetId?: string;
  customCardIds?: string[];
  teamId?: string | null;
}

export interface RoomServiceDeps {
  env: Env;
  store: RoomStore;
  matchService: MatchService;
  logger: Logger;
  signalBus?: SignalBus;
}

export class RoomService {
  constructor(private readonly deps: RoomServiceDeps) {}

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
    const passHash = hashPassphrase(passphrase);
    const existingRoomId = await this.deps.store.getRoomIdByPassHash(passHash);
    if (existingRoomId) {
      const existing = await this.deps.store.getRoom(existingRoomId);
      if (existing && existing.view.status !== "closed") {
        throw new RoomError(
          409,
          "PASSPHRASE_IN_USE",
          "That passphrase is already in use by an active room",
        );
      }
    }

    const maxPlayers = Math.max(
      2,
      Math.min(input.maxPlayers ?? this.deps.env.GAME_MAX_PLAYERS, this.deps.env.GAME_MAX_PLAYERS),
    );
    const mode: RoomMode = input.mode ?? "ffa";
    const now = new Date().toISOString();
    const roomId = randomUUID();

    const settings: RoomSettings = {
      mode,
      maxPlayers,
      allowExceptionCards:
        input.allowExceptionCards ?? this.deps.env.GAME_ALLOW_EXCEPTION_CARDS_DEFAULT,
      rulesetId: input.rulesetId,
      customCardIds: input.customCardIds,
    };

    const hostMember: RoomMember = {
      playerId: user.id,
      displayName: user.displayName,
      kind: user.kind,
      teamId: mode === "team" ? "A" : null,
      ready: true,
      isHost: true,
      joinedAt: now,
    };

    const record: StoredRoomRecord = {
      passphraseHash: passHash,
      view: {
        roomId,
        hostPlayerId: user.id,
        status: "waiting",
        version: 1,
        matchId: null,
        settings,
        members: [hostMember],
        createdAt: now,
        updatedAt: now,
      },
    };

    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
    return record.view;
  }

  async joinRoom(user: SessionUser, passphraseInput: string): Promise<RoomView> {
    const passphrase = passphraseInput.trim();
    if (passphrase.length === 0) {
      throw new RoomError(400, "INVALID_PASSPHRASE", "Passphrase is required");
    }
    const passHash = hashPassphrase(passphrase);
    const roomId = await this.deps.store.getRoomIdByPassHash(passHash);
    if (!roomId) {
      throw new RoomError(404, "ROOM_NOT_FOUND", "No active room found for that passphrase");
    }

    const record = await this.loadRoom(roomId);
    if (record.view.status === "closed") {
      throw new RoomError(404, "ROOM_NOT_FOUND", "Room is closed");
    }

    const existingMember = record.view.members.find((m) => m.playerId === user.id);
    if (existingMember) {
      return record.view;
    }

    if (record.view.status !== "waiting") {
      throw new RoomError(409, "ROOM_ALREADY_STARTED", "Room match has already started");
    }
    if (record.view.members.length >= record.view.settings.maxPlayers) {
      throw new RoomError(409, "ROOM_FULL", "Room is full");
    }

    const teamId =
      record.view.settings.mode === "team"
        ? record.view.members.length % 2 === 0
          ? "A"
          : "B"
        : null;

    const newMember: RoomMember = {
      playerId: user.id,
      displayName: user.displayName,
      kind: user.kind,
      teamId,
      ready: false,
      isHost: false,
      joinedAt: new Date().toISOString(),
    };

    record.view.members.push(newMember);
    record.view.version += 1;
    record.view.updatedAt = new Date().toISOString();

    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
    return record.view;
  }

  async getRoom(userId: string, roomId: string): Promise<RoomView> {
    const record = await this.loadRoom(roomId);
    this.assertMember(record, userId);
    return record.view;
  }

  async updateRoom(userId: string, roomId: string, input: UpdateRoomInput): Promise<RoomView> {
    const record = await this.loadRoom(roomId);
    const member = this.assertMember(record, userId);
    if (record.view.status !== "waiting") {
      throw new RoomError(409, "ROOM_NOT_WAITING", "Cannot modify room after match has started");
    }

    const hasSettingUpdates =
      input.mode !== undefined ||
      input.maxPlayers !== undefined ||
      input.allowExceptionCards !== undefined ||
      input.rulesetId !== undefined ||
      input.customCardIds !== undefined;

    if (hasSettingUpdates) {
      if (!member.isHost) {
        throw new RoomError(403, "HOST_ONLY", "Only the room host can update settings");
      }
      if (input.mode !== undefined) {
        record.view.settings.mode = input.mode;
        if (input.mode === "team") {
          for (let i = 0; i < record.view.members.length; i++) {
            const m = record.view.members[i];
            if (m && !m.teamId) {
              m.teamId = i % 2 === 0 ? "A" : "B";
            }
          }
        } else {
          for (const m of record.view.members) {
            m.teamId = null;
          }
        }
      }
      if (input.maxPlayers !== undefined) {
        const clamped = Math.max(
          2,
          Math.max(
            record.view.members.length,
            Math.min(input.maxPlayers, this.deps.env.GAME_MAX_PLAYERS),
          ),
        );
        record.view.settings.maxPlayers = clamped;
      }
      if (input.allowExceptionCards !== undefined) {
        record.view.settings.allowExceptionCards = input.allowExceptionCards;
      }
      if (input.rulesetId !== undefined) {
        record.view.settings.rulesetId = input.rulesetId;
      }
      if (input.customCardIds !== undefined) {
        record.view.settings.customCardIds = input.customCardIds;
      }
    }

    if (input.teamId !== undefined) {
      member.teamId = input.teamId;
    }

    record.view.version += 1;
    record.view.updatedAt = new Date().toISOString();
    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
    return record.view;
  }

  async setReady(userId: string, roomId: string, ready?: boolean): Promise<RoomView> {
    const record = await this.loadRoom(roomId);
    const member = this.assertMember(record, userId);
    if (record.view.status !== "waiting") {
      throw new RoomError(409, "ROOM_NOT_WAITING", "Cannot change ready state after match started");
    }

    member.ready = ready === undefined ? !member.ready : ready;
    record.view.version += 1;
    record.view.updatedAt = new Date().toISOString();
    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
    return record.view;
  }

  async startRoom(userId: string, roomId: string): Promise<RoomView> {
    const record = await this.loadRoom(roomId);
    const member = this.assertMember(record, userId);
    if (!member.isHost) {
      throw new RoomError(403, "HOST_ONLY", "Only the room host can start the match");
    }
    if (record.view.status !== "waiting") {
      throw new RoomError(409, "ROOM_ALREADY_STARTED", "Match has already started");
    }
    if (record.view.members.length < 2) {
      throw new RoomError(400, "NOT_ENOUGH_PLAYERS", "At least 2 players are required to start");
    }

    const unready = record.view.members.filter((m) => !m.isHost && !m.ready);
    if (unready.length > 0) {
      throw new RoomError(400, "PLAYERS_NOT_READY", "All players must be ready before starting");
    }

    if (record.view.settings.mode === "team") {
      const teamSet = new Set(record.view.members.map((m) => m.teamId ?? "A"));
      if (teamSet.size < 2) {
        throw new RoomError(
          400,
          "TEAMS_REQUIRED",
          "Team mode requires players on at least two different teams",
        );
      }
    }

    const customCards = await this.deps.matchService.loadCustomCards(
      userId,
      record.view.settings.customCardIds,
    );

    const started = await this.deps.matchService.startOnlineMatch({
      mode: "online",
      allowExceptionCards: record.view.settings.allowExceptionCards,
      customCards,
      players: record.view.members.map((m) => ({
        id: m.playerId,
        name: m.displayName,
        isCpu: false,
        teamId: record.view.settings.mode === "team" ? (m.teamId ?? "A") : undefined,
        element: "none",
      })),
    });

    record.view.status = "playing";
    record.view.matchId = started.matchId;
    record.view.version += 1;
    record.view.updatedAt = new Date().toISOString();

    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
    return record.view;
  }

  async leaveRoom(userId: string, roomId: string): Promise<{ ok: true; room: RoomView | null }> {
    const record = await this.loadRoom(roomId);
    this.assertMember(record, userId);

    const remaining = record.view.members.filter((m) => m.playerId !== userId);
    if (remaining.length === 0) {
      record.view.members = [];
      record.view.status = "closed";
      record.view.version += 1;
      record.view.updatedAt = new Date().toISOString();
      await this.deps.store.saveRoom(record);
      await this.publishRoomUpdated(record.view);
      return { ok: true, room: null };
    }

    if (!remaining.some((m) => m.isHost)) {
      const nextHost = remaining[0];
      if (nextHost) {
        nextHost.isHost = true;
        record.view.hostPlayerId = nextHost.playerId;
      }
    }
    record.view.members = remaining;
    record.view.version += 1;
    record.view.updatedAt = new Date().toISOString();

    await this.deps.store.saveRoom(record);
    await this.publishRoomUpdated(record.view);
    return { ok: true, room: record.view };
  }
}
