import type { SessionUser, UserRole } from "@s4sa-field/shared";
import type { Env } from "../../config/env";
import type { Logger } from "../../infra/logger";

export interface StoredGuestSession {
  kind: "guest";
  id: string;
  displayName: string;
  role: "guest";
  createdAt: string;
  expiresAt: string;
}

export interface StoredAuthSession {
  kind: "registered";
  id: string;
  userId: string;
  authentikSub: string;
  displayName: string;
  avatarAssetId: string | null;
  role: UserRole;
  createdAt: string;
  expiresAt: string;
}

export type StoredSession = StoredGuestSession | StoredAuthSession;

export interface OidcStateRecord {
  codeVerifier: string;
  nonce: string;
  returnTo: string;
  createdAt: string;
}

export interface UserRecord {
  id: string;
  authentikSub: string;
  displayName: string;
  avatarAssetId: string | null;
  role: UserRole;
}

export interface SessionStore {
  getGuestSession(id: string): Promise<StoredGuestSession | null>;
  setGuestSession(session: StoredGuestSession, ttlSec: number): Promise<void>;
  deleteGuestSession(id: string): Promise<void>;

  getAuthSession(id: string): Promise<StoredAuthSession | null>;
  setAuthSession(session: StoredAuthSession, ttlSec: number): Promise<void>;
  deleteAuthSession(id: string): Promise<void>;

  setOidcState(state: string, record: OidcStateRecord, ttlSec: number): Promise<void>;
  consumeOidcState(state: string): Promise<OidcStateRecord | null>;
}

export interface UserRepository {
  findById(id: string): Promise<UserRecord | null>;
  upsertByAuthentikSub(input: { authentikSub: string; displayName: string }): Promise<UserRecord>;
  updateDisplayName(id: string, displayName: string): Promise<UserRecord | null>;
}

export interface ResolvedSession {
  tokenKind: "guest" | "auth";
  sessionId: string;
  user: SessionUser;
  stored: StoredSession;
}

export interface AuthModuleDeps {
  env: Env;
  sessionStore: SessionStore;
  userRepository: UserRepository;
  logger: Logger;
  fetchFn?: typeof fetch;
}

export type AuthEnv = {
  Variables: {
    session: ResolvedSession | null;
    user: SessionUser | null;
  };
};
