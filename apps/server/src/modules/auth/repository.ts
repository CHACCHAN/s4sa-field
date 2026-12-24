import type { UserRole } from "@s4sa-field/shared";
import type Redis from "ioredis";
import type { User as PrismaUser } from "../../generated/prisma/client";
import type { Database } from "../../infra/db";
import type {
  OidcStateRecord,
  SessionStore,
  StoredAuthSession,
  StoredGuestSession,
  UserRecord,
  UserRepository,
} from "./types";

const GUEST_KEY_PREFIX = "session:guest:";
const AUTH_KEY_PREFIX = "session:auth:";
const OIDC_STATE_KEY_PREFIX = "oidc:state:";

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

export class RedisSessionStore implements SessionStore {
  constructor(private readonly redis: Redis) {}

  async getGuestSession(id: string): Promise<StoredGuestSession | null> {
    const raw = await this.redis.get(`${GUEST_KEY_PREFIX}${id}`);
    return parseJson<StoredGuestSession>(raw);
  }

  async setGuestSession(session: StoredGuestSession, ttlSec: number): Promise<void> {
    const safeTtl = Math.max(1, Math.floor(ttlSec));
    await this.redis.set(
      `${GUEST_KEY_PREFIX}${session.id}`,
      JSON.stringify(session),
      "EX",
      safeTtl,
    );
  }

  async deleteGuestSession(id: string): Promise<void> {
    await this.redis.del(`${GUEST_KEY_PREFIX}${id}`);
  }

  async getAuthSession(id: string): Promise<StoredAuthSession | null> {
    const raw = await this.redis.get(`${AUTH_KEY_PREFIX}${id}`);
    return parseJson<StoredAuthSession>(raw);
  }

  async setAuthSession(session: StoredAuthSession, ttlSec: number): Promise<void> {
    const safeTtl = Math.max(1, Math.floor(ttlSec));
    await this.redis.set(`${AUTH_KEY_PREFIX}${session.id}`, JSON.stringify(session), "EX", safeTtl);
  }

  async deleteAuthSession(id: string): Promise<void> {
    await this.redis.del(`${AUTH_KEY_PREFIX}${id}`);
  }

  async setOidcState(state: string, record: OidcStateRecord, ttlSec: number): Promise<void> {
    const safeTtl = Math.max(1, Math.floor(ttlSec));
    await this.redis.set(`${OIDC_STATE_KEY_PREFIX}${state}`, JSON.stringify(record), "EX", safeTtl);
  }

  async consumeOidcState(state: string): Promise<OidcStateRecord | null> {
    const key = `${OIDC_STATE_KEY_PREFIX}${state}`;
    const results = await this.redis.multi().get(key).del(key).exec();
    const firstResult = results?.[0];
    if (!firstResult || firstResult[0]) {
      return null;
    }
    const raw = typeof firstResult[1] === "string" ? firstResult[1] : null;
    return parseJson<OidcStateRecord>(raw);
  }
}

function normalizeUserRole(role: string): UserRole {
  return role === "admin" ? "admin" : "player";
}

function toUserRecord(row: PrismaUser): UserRecord {
  return {
    id: row.id,
    authentikSub: row.authentikSub,
    displayName: row.displayName,
    avatarAssetId: row.avatarAssetId ?? null,
    role: normalizeUserRole(row.role),
  };
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string): Promise<UserRecord | null> {
    const row = await this.db.user.findUnique({ where: { id } });
    return row ? toUserRecord(row) : null;
  }

  async upsertByAuthentikSub(input: {
    authentikSub: string;
    displayName: string;
  }): Promise<UserRecord> {
    const row = await this.db.user.upsert({
      where: { authentikSub: input.authentikSub },
      create: {
        authentikSub: input.authentikSub,
        displayName: input.displayName,
      },
      update: {
        updatedAt: new Date(),
      },
    });
    return toUserRecord(row);
  }

  async updateDisplayName(id: string, displayName: string): Promise<UserRecord | null> {
    try {
      const row = await this.db.user.update({
        where: { id },
        data: {
          displayName,
          updatedAt: new Date(),
        },
      });
      return toUserRecord(row);
    } catch (err) {
      if (
        err &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code?: unknown }).code === "P2025"
      ) {
        return null;
      }
      throw err;
    }
  }
}
