import { randomUUID } from "node:crypto";
import type { Logger } from "../src/infra/logger";
import type {
  OidcStateRecord,
  SessionStore,
  StoredAuthSession,
  StoredGuestSession,
  UserRecord,
  UserRepository,
} from "../src/modules/auth";

export const TEST_SECRETS = {
  databaseUrl: "postgres://s4sa:super_secret_db_pw@localhost:5432/s4sa_field",
  redisUrl: "redis://:super_secret_redis_pw@localhost:6379",
  s3AccessKeyId: "super-secret-s3-access-key",
  s3SecretAccessKey: "super-secret-s3-secret-key",
  sessionSigningSecret: "super-secret-session-signing-key-at-least-32-chars",
  authentikClientSecret: "super-secret-authentik-client-secret",
  litellmApiKey: "sk-super-secret-litellm-api-key",
} as const;

export function makeBaseRawEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: "test",
    PORT: "3000",
    APP_BASE_URL: "http://localhost:3000",
    LOG_LEVEL: "error",
    CORS_ORIGIN: "",
    DATABASE_URL: TEST_SECRETS.databaseUrl,
    REDIS_URL: TEST_SECRETS.redisUrl,
    S3_ENDPOINT: "http://localhost:8333",
    S3_REGION: "us-east-1",
    S3_BUCKET: "s4sa-field",
    S3_FORCE_PATH_STYLE: "true",
    S3_ACCESS_KEY_ID: TEST_SECRETS.s3AccessKeyId,
    S3_SECRET_ACCESS_KEY: TEST_SECRETS.s3SecretAccessKey,
    SESSION_SIGNING_SECRET: TEST_SECRETS.sessionSigningSecret,
    AUTHENTIK_ISSUER_URL: "http://localhost:9000/application/o/s4sa",
    AUTHENTIK_CLIENT_ID: "s4sa-client-id",
    AUTHENTIK_CLIENT_SECRET: TEST_SECRETS.authentikClientSecret,
    AUTHENTIK_REDIRECT_URI: "http://localhost:3000/api/auth/callback",
    AUTH_DEV_MOCK_ENABLED: "false",
    LITELLM_BASE_URL: "http://localhost:4000/v1",
    LITELLM_API_KEY: TEST_SECRETS.litellmApiKey,
    LITELLM_MODEL: "gpt-4o-mini",
    AI_DEV_MOCK_ENABLED: "false",
    ...overrides,
  };
}

export function createSilentLogger(): Logger {
  return {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
}

export class InMemorySessionStore implements SessionStore {
  readonly guests = new Map<string, StoredGuestSession>();
  readonly auths = new Map<string, StoredAuthSession>();
  readonly oidcStates = new Map<string, OidcStateRecord>();

  async getGuestSession(id: string): Promise<StoredGuestSession | null> {
    return this.guests.get(id) ?? null;
  }

  async setGuestSession(session: StoredGuestSession, _ttlSec: number): Promise<void> {
    this.guests.set(session.id, session);
  }

  async deleteGuestSession(id: string): Promise<void> {
    this.guests.delete(id);
  }

  async getAuthSession(id: string): Promise<StoredAuthSession | null> {
    return this.auths.get(id) ?? null;
  }

  async setAuthSession(session: StoredAuthSession, _ttlSec: number): Promise<void> {
    this.auths.set(session.id, session);
  }

  async deleteAuthSession(id: string): Promise<void> {
    this.auths.delete(id);
  }

  async setOidcState(state: string, record: OidcStateRecord, _ttlSec: number): Promise<void> {
    this.oidcStates.set(state, record);
  }

  async consumeOidcState(state: string): Promise<OidcStateRecord | null> {
    const existing = this.oidcStates.get(state) ?? null;
    this.oidcStates.delete(state);
    return existing;
  }
}

export class InMemoryUserRepository implements UserRepository {
  readonly byId = new Map<string, UserRecord>();
  readonly bySub = new Map<string, UserRecord>();

  async findById(id: string): Promise<UserRecord | null> {
    return this.byId.get(id) ?? null;
  }

  async upsertByAuthentikSub(input: {
    authentikSub: string;
    displayName: string;
  }): Promise<UserRecord> {
    const existing = this.bySub.get(input.authentikSub);
    if (existing) {
      return existing;
    }
    const created: UserRecord = {
      id: randomUUID(),
      authentikSub: input.authentikSub,
      displayName: input.displayName,
      avatarAssetId: null,
      role: "player",
    };
    this.byId.set(created.id, created);
    this.bySub.set(created.authentikSub, created);
    return created;
  }

  async updateDisplayName(id: string, displayName: string): Promise<UserRecord | null> {
    const existing = this.byId.get(id);
    if (!existing) {
      return null;
    }
    const updated: UserRecord = { ...existing, displayName };
    this.byId.set(id, updated);
    this.bySub.set(updated.authentikSub, updated);
    return updated;
  }
}

export function getSetCookieHeaders(res: Response): string[] {
  const headersWithGetSetCookie = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headersWithGetSetCookie.getSetCookie === "function") {
    return headersWithGetSetCookie.getSetCookie();
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

export function extractCookiePair(res: Response, cookieName: string): string | null {
  for (const header of getSetCookieHeaders(res)) {
    const pair = header.split(";")[0]?.trim();
    if (pair?.startsWith(`${cookieName}=`)) {
      return pair;
    }
  }
  return null;
}

export function findSetCookieHeader(res: Response, cookieName: string): string | null {
  for (const header of getSetCookieHeaders(res)) {
    if (header.trim().startsWith(`${cookieName}=`)) {
      return header;
    }
  }
  return null;
}
