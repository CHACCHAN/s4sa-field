import { createHash } from "node:crypto";
import type { RoomView } from "@s4sa-field/shared";
import type Redis from "ioredis";

export const ROOM_TTL_SEC = 6 * 60 * 60; // 6 hours per docs/03 Sec 2

const roomStateKey = (roomId: string) => `room:${roomId}:state`;
const roomPassKey = (passHash: string) => `room:pass:${passHash}`;

export function hashPassphrase(passphrase: string): string {
  const normalized = passphrase.trim().toLowerCase();
  return createHash("sha256").update(normalized).digest("hex");
}

export interface StoredRoomRecord {
  view: RoomView;
  passphraseHash: string;
}

export interface RoomStore {
  getRoom(roomId: string): Promise<StoredRoomRecord | null>;
  getRoomIdByPassHash(passHash: string): Promise<string | null>;
  saveRoom(record: StoredRoomRecord): Promise<void>;
  deleteRoom(roomId: string, passHash: string): Promise<void>;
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

export class RedisRoomStore implements RoomStore {
  constructor(private readonly redis: Redis) {}

  async getRoom(roomId: string): Promise<StoredRoomRecord | null> {
    const raw = await this.redis.get(roomStateKey(roomId));
    return parseJson<StoredRoomRecord>(raw);
  }

  async getRoomIdByPassHash(passHash: string): Promise<string | null> {
    const raw = await this.redis.get(roomPassKey(passHash));
    if (!raw) {
      return null;
    }
    const parsed = parseJson<{ roomId?: string }>(raw);
    return parsed?.roomId ?? null;
  }

  async saveRoom(record: StoredRoomRecord): Promise<void> {
    const roomId = record.view.roomId;
    const multi = this.redis.multi();
    multi.set(roomStateKey(roomId), JSON.stringify(record), "EX", ROOM_TTL_SEC);
    if (record.view.status === "closed") {
      multi.del(roomPassKey(record.passphraseHash));
    } else {
      multi.set(roomPassKey(record.passphraseHash), JSON.stringify({ roomId }), "EX", ROOM_TTL_SEC);
    }
    await multi.exec();
  }

  async deleteRoom(roomId: string, passHash: string): Promise<void> {
    await this.redis.del(roomStateKey(roomId), roomPassKey(passHash));
  }
}

export class InMemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, StoredRoomRecord>();
  private readonly passIndex = new Map<string, string>();

  async getRoom(roomId: string): Promise<StoredRoomRecord | null> {
    const existing = this.rooms.get(roomId);
    return existing ? (JSON.parse(JSON.stringify(existing)) as StoredRoomRecord) : null;
  }

  async getRoomIdByPassHash(passHash: string): Promise<string | null> {
    return this.passIndex.get(passHash) ?? null;
  }

  async saveRoom(record: StoredRoomRecord): Promise<void> {
    const roomId = record.view.roomId;
    this.rooms.set(roomId, JSON.parse(JSON.stringify(record)) as StoredRoomRecord);
    if (record.view.status === "closed") {
      this.passIndex.delete(record.passphraseHash);
    } else {
      this.passIndex.set(record.passphraseHash, roomId);
    }
  }

  async deleteRoom(roomId: string, passHash: string): Promise<void> {
    this.rooms.delete(roomId);
    this.passIndex.delete(passHash);
  }
}
