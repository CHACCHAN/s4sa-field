import { randomUUID } from "node:crypto";
import type { AuthMeResponse, SessionUser } from "@s4sa-field/shared";
import { isAuthentikConfigured } from "../../config/env";
import {
  buildAuthorizationUrl,
  decodeJwtPayload,
  discoverOidc,
  exchangeCodeForTokens,
  fetchUserInfo,
  generateCodeChallenge,
  generateCodeVerifier,
  generateRandomToken,
  sanitizeReturnTo,
} from "./oidc";
import { toSessionUser } from "./permissions";
import type {
  AuthModuleDeps,
  ResolvedSession,
  StoredAuthSession,
  StoredGuestSession,
} from "./types";

export const OIDC_STATE_TTL_SEC = 600;
export const DEFAULT_AUTH_SESSION_TTL_SEC = 7 * 24 * 60 * 60;

export class AuthError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 502 | 503,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export class AuthService {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly deps: AuthModuleDeps) {
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  async resolveSession(
    tokenKind: "guest" | "auth",
    sessionId: string,
  ): Promise<ResolvedSession | null> {
    if (tokenKind === "guest") {
      const stored = await this.deps.sessionStore.getGuestSession(sessionId);
      if (!stored) {
        return null;
      }
      if (Date.parse(stored.expiresAt) <= Date.now()) {
        await this.deps.sessionStore.deleteGuestSession(sessionId);
        return null;
      }
      return {
        tokenKind: "guest",
        sessionId,
        stored,
        user: toSessionUser(stored),
      };
    }

    const stored = await this.deps.sessionStore.getAuthSession(sessionId);
    if (!stored) {
      return null;
    }
    if (Date.parse(stored.expiresAt) <= Date.now()) {
      await this.deps.sessionStore.deleteAuthSession(sessionId);
      return null;
    }
    return {
      tokenKind: "auth",
      sessionId,
      stored,
      user: toSessionUser(stored),
    };
  }

  async createGuestSession(displayNameInput?: string): Promise<{
    sessionId: string;
    ttlSec: number;
    response: AuthMeResponse;
  }> {
    const trimmed = displayNameInput?.trim() ?? "";
    const displayName = trimmed.length > 0 ? trimmed.slice(0, 32) : "ゲスト";
    const id = randomUUID();
    const ttlSec = this.deps.env.GUEST_SESSION_TTL_SEC;
    const now = Date.now();
    const stored: StoredGuestSession = {
      kind: "guest",
      id,
      displayName,
      role: "guest",
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlSec * 1000).toISOString(),
    };

    await this.deps.sessionStore.setGuestSession(stored, ttlSec);

    return {
      sessionId: id,
      ttlSec,
      response: {
        authenticated: true,
        user: toSessionUser(stored),
      },
    };
  }

  async updateDisplayName(
    session: ResolvedSession,
    displayNameInput: string,
  ): Promise<AuthMeResponse> {
    const displayName = displayNameInput.trim();
    if (displayName.length === 0 || displayName.length > 32) {
      throw new AuthError(400, "INVALID_DISPLAY_NAME", "Display name must be 1-32 characters");
    }

    if (session.stored.kind === "guest") {
      const updated: StoredGuestSession = {
        ...session.stored,
        displayName,
      };
      const remainingSec = Math.max(
        60,
        Math.floor((Date.parse(updated.expiresAt) - Date.now()) / 1000),
      );
      await this.deps.sessionStore.setGuestSession(updated, remainingSec);
      return {
        authenticated: true,
        user: toSessionUser(updated),
      };
    }

    const updatedUser = await this.deps.userRepository.updateDisplayName(
      session.stored.userId,
      displayName,
    );
    if (!updatedUser) {
      throw new AuthError(404, "USER_NOT_FOUND", "User not found");
    }

    const updatedSession: StoredAuthSession = {
      ...session.stored,
      displayName: updatedUser.displayName,
      avatarAssetId: updatedUser.avatarAssetId,
      role: updatedUser.role,
    };
    const remainingSec = Math.max(
      60,
      Math.floor((Date.parse(updatedSession.expiresAt) - Date.now()) / 1000),
    );
    await this.deps.sessionStore.setAuthSession(updatedSession, remainingSec);

    return {
      authenticated: true,
      user: toSessionUser(updatedSession),
    };
  }

  async beginOidcLogin(returnToRaw?: string): Promise<{
    state: string;
    authorizationUrl: string;
  }> {
    const { env } = this.deps;
    const {
      AUTHENTIK_ISSUER_URL: issuerUrl,
      AUTHENTIK_CLIENT_ID: clientId,
      AUTHENTIK_REDIRECT_URI: redirectUri,
    } = env;
    if (!issuerUrl || !clientId || !redirectUri || !isAuthentikConfigured(env)) {
      throw new AuthError(503, "AUTHENTIK_NOT_CONFIGURED", "Authentik OIDC is not configured");
    }

    const metadata = await discoverOidc(issuerUrl, this.fetchFn);
    const state = generateRandomToken(24);
    const nonce = generateRandomToken(24);
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    const returnTo = sanitizeReturnTo(returnToRaw);

    await this.deps.sessionStore.setOidcState(
      state,
      {
        codeVerifier,
        nonce,
        returnTo,
        createdAt: new Date().toISOString(),
      },
      OIDC_STATE_TTL_SEC,
    );

    const authorizationUrl = buildAuthorizationUrl(metadata, {
      clientId,
      redirectUri,
      state,
      nonce,
      codeChallenge,
    });

    return { state, authorizationUrl };
  }

  async completeOidcCallback(input: {
    code: string;
    state: string;
    stateCookie: string | null;
  }): Promise<{
    sessionId: string;
    ttlSec: number;
    returnTo: string;
    user: SessionUser;
  }> {
    const { env } = this.deps;
    const {
      AUTHENTIK_ISSUER_URL: issuerUrl,
      AUTHENTIK_CLIENT_ID: clientId,
      AUTHENTIK_CLIENT_SECRET: clientSecret,
      AUTHENTIK_REDIRECT_URI: redirectUri,
    } = env;
    if (!issuerUrl || !clientId || !clientSecret || !redirectUri || !isAuthentikConfigured(env)) {
      throw new AuthError(503, "AUTHENTIK_NOT_CONFIGURED", "Authentik OIDC is not configured");
    }

    if (!input.stateCookie || input.stateCookie !== input.state) {
      throw new AuthError(400, "INVALID_OIDC_STATE", "OIDC state mismatch");
    }

    const stateRecord = await this.deps.sessionStore.consumeOidcState(input.state);
    if (!stateRecord) {
      throw new AuthError(400, "INVALID_OIDC_STATE", "OIDC state is invalid or expired");
    }

    const metadata = await discoverOidc(issuerUrl, this.fetchFn);
    const tokenResponse = await exchangeCodeForTokens(
      metadata,
      {
        code: input.code,
        codeVerifier: stateRecord.codeVerifier,
        clientId,
        clientSecret,
        redirectUri,
      },
      this.fetchFn,
    );

    const idPayload = decodeJwtPayload(tokenResponse.id_token);
    if (!idPayload.nonce || idPayload.nonce !== stateRecord.nonce) {
      throw new AuthError(401, "INVALID_OIDC_NONCE", "OIDC ID token nonce mismatch");
    }

    let sub = idPayload.sub;
    let displayName = idPayload.preferred_username ?? idPayload.name;

    if (metadata.userinfo_endpoint && (!sub || !displayName)) {
      const userInfo = await fetchUserInfo(
        metadata.userinfo_endpoint,
        tokenResponse.access_token,
        this.fetchFn,
      );
      if (sub && userInfo.sub && userInfo.sub !== sub) {
        throw new AuthError(401, "OIDC_SUBJECT_MISMATCH", "OIDC subject mismatch");
      }
      sub = sub ?? userInfo.sub;
      displayName = displayName ?? userInfo.preferred_username ?? userInfo.name;
    }

    if (!sub) {
      throw new AuthError(401, "MISSING_OIDC_SUBJECT", "OIDC subject (sub) claim is missing");
    }

    const resolvedDisplayName = (displayName?.trim() || "プレイヤー").slice(0, 32);
    const userRecord = await this.deps.userRepository.upsertByAuthentikSub({
      authentikSub: sub,
      displayName: resolvedDisplayName,
    });

    const ttlSec =
      typeof tokenResponse.expires_in === "number" && Number.isFinite(tokenResponse.expires_in)
        ? Math.max(60, Math.min(Math.floor(tokenResponse.expires_in), DEFAULT_AUTH_SESSION_TTL_SEC))
        : DEFAULT_AUTH_SESSION_TTL_SEC;

    const sessionId = randomUUID();
    const now = Date.now();
    const stored: StoredAuthSession = {
      kind: "registered",
      id: sessionId,
      userId: userRecord.id,
      authentikSub: userRecord.authentikSub,
      displayName: userRecord.displayName,
      avatarAssetId: userRecord.avatarAssetId,
      role: userRecord.role,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlSec * 1000).toISOString(),
    };

    await this.deps.sessionStore.setAuthSession(stored, ttlSec);

    return {
      sessionId,
      ttlSec,
      returnTo: sanitizeReturnTo(stateRecord.returnTo),
      user: toSessionUser(stored),
    };
  }

  async devLogin(input?: { sub?: string; displayName?: string }): Promise<{
    sessionId: string;
    ttlSec: number;
    response: AuthMeResponse;
  }> {
    const { env } = this.deps;
    if (!env.AUTH_DEV_MOCK_ENABLED || env.NODE_ENV === "production") {
      throw new AuthError(404, "NOT_FOUND", "Endpoint is not available");
    }

    const authentikSub = input?.sub?.trim() || "dev-mock-user";
    const displayName = (input?.displayName?.trim() || "開発ユーザー").slice(0, 32);

    const userRecord = await this.deps.userRepository.upsertByAuthentikSub({
      authentikSub,
      displayName,
    });

    const ttlSec = DEFAULT_AUTH_SESSION_TTL_SEC;
    const sessionId = randomUUID();
    const now = Date.now();
    const stored: StoredAuthSession = {
      kind: "registered",
      id: sessionId,
      userId: userRecord.id,
      authentikSub: userRecord.authentikSub,
      displayName: userRecord.displayName,
      avatarAssetId: userRecord.avatarAssetId,
      role: userRecord.role,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlSec * 1000).toISOString(),
    };

    await this.deps.sessionStore.setAuthSession(stored, ttlSec);

    return {
      sessionId,
      ttlSec,
      response: {
        authenticated: true,
        user: toSessionUser(stored),
      },
    };
  }

  async logout(session: ResolvedSession | null): Promise<void> {
    if (!session) {
      return;
    }
    if (session.tokenKind === "guest") {
      await this.deps.sessionStore.deleteGuestSession(session.sessionId);
    } else {
      await this.deps.sessionStore.deleteAuthSession(session.sessionId);
    }
  }
}
