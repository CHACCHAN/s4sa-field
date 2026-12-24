import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { ApiError, AuthMeResponse } from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import {
  clearOidcDiscoveryCache,
  OIDC_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "../src/modules/auth";
import {
  createSilentLogger,
  extractCookiePair,
  findSetCookieHeader,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

function createFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function assertPresent<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

describe("auth module & RBAC", () => {
  beforeEach(() => {
    clearOidcDiscoveryCache();
  });

  test("guest session lifecycle: create, me, profile update, tamper reject, logout", async () => {
    const sessionStore = new InMemorySessionStore();
    const app = createApp({
      env: parseEnv(makeBaseRawEnv()),
      logger: createSilentLogger(),
      sessionStore,
      userRepository: new InMemoryUserRepository(),
      health: { checkDb: async () => true, checkRedis: async () => true },
    });

    // Initially unauthenticated
    const unauthRes = await app.request("/api/auth/me");
    expect(unauthRes.status).toBe(200);
    expect((await unauthRes.json()) as AuthMeResponse).toEqual({
      authenticated: false,
      user: null,
    });

    // Create guest session
    const createRes = await app.request("/api/auth/guest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "テストゲスト" }),
    });
    expect(createRes.status).toBe(201);
    const setCookieHeader = findSetCookieHeader(createRes, SESSION_COOKIE_NAME);
    expect(setCookieHeader).not.toBeNull();
    expect(setCookieHeader?.toLowerCase()).toContain("httponly");
    expect(setCookieHeader?.toLowerCase()).toContain("samesite=lax");

    const sessionCookie = assertPresent(
      extractCookiePair(createRes, SESSION_COOKIE_NAME),
      "guest session cookie",
    );
    const created = (await createRes.json()) as AuthMeResponse;
    expect(created.authenticated).toBe(true);
    expect(created.user?.kind).toBe("guest");
    expect(created.user?.displayName).toBe("テストゲスト");
    expect(created.user?.permissions.canUseEditor).toBe(false);

    // Fetch /me with valid cookie
    const meRes = await app.request("/api/auth/me", {
      headers: { Cookie: sessionCookie },
    });
    expect(meRes.status).toBe(200);
    const me = (await meRes.json()) as AuthMeResponse;
    expect(me.authenticated).toBe(true);
    expect(me.user?.id).toBe(created.user?.id);

    // Update guest displayName
    const patchRes = await app.request("/api/auth/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ displayName: "変更後ゲスト" }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as AuthMeResponse;
    expect(patched.user?.displayName).toBe("変更後ゲスト");

    // Tampered cookie is rejected
    const tamperedCookie = `${sessionCookie.slice(0, -2)}XX`;
    const tamperedRes = await app.request("/api/auth/me", {
      headers: { Cookie: tamperedCookie },
    });
    expect(tamperedRes.status).toBe(200);
    expect((await tamperedRes.json()) as AuthMeResponse).toEqual({
      authenticated: false,
      user: null,
    });

    // Logout deletes Redis session
    const logoutRes = await app.request("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(logoutRes.status).toBe(200);
    expect(sessionStore.guests.size).toBe(0);

    const afterLogoutRes = await app.request("/api/auth/me", {
      headers: { Cookie: sessionCookie },
    });
    expect((await afterLogoutRes.json()) as AuthMeResponse).toEqual({
      authenticated: false,
      user: null,
    });
  });

  describe("Authentik OIDC PKCE (S256) flow", () => {
    let lastCodeChallenge: string | null = null;
    let lastCodeVerifier: string | null = null;
    let lastNonce: string | null = null;
    let overrideNonce: string | null = null;

    const mockServer = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        const origin = url.origin;

        if (url.pathname === "/application/o/s4sa/.well-known/openid-configuration") {
          return Response.json({
            issuer: `${origin}/application/o/s4sa`,
            authorization_endpoint: `${origin}/authorize`,
            token_endpoint: `${origin}/token`,
            userinfo_endpoint: `${origin}/userinfo`,
          });
        }

        if (url.pathname === "/token" && req.method === "POST") {
          const text = await req.text();
          const params = new URLSearchParams(text);
          lastCodeVerifier = params.get("code_verifier");
          const expectedChallenge = lastCodeVerifier
            ? createHash("sha256").update(lastCodeVerifier).digest("base64url")
            : null;
          if (!lastCodeChallenge || expectedChallenge !== lastCodeChallenge) {
            return Response.json({ error: "invalid_grant" }, { status: 400 });
          }

          return Response.json({
            access_token: "mock-access-token",
            token_type: "Bearer",
            expires_in: 300,
            id_token: createFakeJwt({
              sub: "authentik-sub-123",
              nonce: overrideNonce ?? lastNonce,
              preferred_username: "s4sa_player",
              name: "S4SA Player",
            }),
          });
        }

        if (url.pathname === "/userinfo") {
          return Response.json({
            sub: "authentik-sub-123",
            preferred_username: "s4sa_player",
          });
        }

        return new Response("Not Found", { status: 404 });
      },
    });

    afterAll(() => {
      mockServer.stop(true);
    });

    test("completes login + callback with PKCE S256, state, nonce, and DB upsert", async () => {
      lastCodeChallenge = null;
      lastCodeVerifier = null;
      lastNonce = null;
      overrideNonce = null;

      const issuerUrl = `${mockServer.url.origin}/application/o/s4sa`;
      const sessionStore = new InMemorySessionStore();
      const userRepository = new InMemoryUserRepository();
      const app = createApp({
        env: parseEnv(makeBaseRawEnv({ AUTHENTIK_ISSUER_URL: issuerUrl })),
        logger: createSilentLogger(),
        sessionStore,
        userRepository,
        health: { checkDb: async () => true, checkRedis: async () => true },
      });

      const loginRes = await app.request("/api/auth/login?returnTo=/editor");
      expect(loginRes.status).toBe(302);
      const location = assertPresent(loginRes.headers.get("location"), "login redirect location");
      const authUrl = new URL(location);

      expect(authUrl.searchParams.get("response_type")).toBe("code");
      expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
      lastCodeChallenge = authUrl.searchParams.get("code_challenge");
      lastNonce = authUrl.searchParams.get("nonce");
      const state = assertPresent(authUrl.searchParams.get("state"), "OIDC state");
      expect(lastCodeChallenge).toBeTruthy();
      expect(lastNonce).toBeTruthy();

      const stateCookie = assertPresent(
        extractCookiePair(loginRes, OIDC_STATE_COOKIE_NAME),
        "OIDC state cookie",
      );

      // Callback completes and upserts user
      const callbackRes = await app.request(`/api/auth/callback?code=auth-code-1&state=${state}`, {
        headers: { Cookie: stateCookie },
      });
      expect(callbackRes.status).toBe(302);
      expect(callbackRes.headers.get("location")).toBe("/editor");
      expect(lastCodeVerifier).toBeTruthy();

      const sessionCookie = assertPresent(
        extractCookiePair(callbackRes, SESSION_COOKIE_NAME),
        "auth session cookie",
      );
      expect(userRepository.bySub.has("authentik-sub-123")).toBe(true);
      // トークンの期限（300 秒）ではなく、7 日のあいだ続く
      expect(callbackRes.headers.get("set-cookie")).toContain(`Max-Age=${7 * 24 * 60 * 60}`);

      // Replay of same state fails (one-time consume)
      const replayRes = await app.request(`/api/auth/callback?code=auth-code-1&state=${state}`, {
        headers: { Cookie: stateCookie },
      });
      expect(replayRes.status).toBe(400);
      const replayBody = (await replayRes.json()) as ApiError;
      expect(replayBody.error.code).toBe("INVALID_OIDC_STATE");

      // /me returns registered user
      const meRes = await app.request("/api/auth/me", {
        headers: { Cookie: sessionCookie },
      });
      const me = (await meRes.json()) as AuthMeResponse;
      expect(me.authenticated).toBe(true);
      expect(me.user?.kind).toBe("registered");
      expect(me.user?.displayName).toBe("s4sa_player");
      expect(me.user?.permissions.canUseEditor).toBe(true);
    });

    test("rejects mismatched OIDC nonce and open-redirect returnTo", async () => {
      overrideNonce = "wrong-nonce";
      const issuerUrl = `${mockServer.url.origin}/application/o/s4sa`;
      const app = createApp({
        env: parseEnv(makeBaseRawEnv({ AUTHENTIK_ISSUER_URL: issuerUrl })),
        logger: createSilentLogger(),
        sessionStore: new InMemorySessionStore(),
        userRepository: new InMemoryUserRepository(),
        health: { checkDb: async () => true, checkRedis: async () => true },
      });

      const loginRes = await app.request("/api/auth/login?returnTo=//evil.example");
      const authUrl = new URL(
        assertPresent(loginRes.headers.get("location"), "login redirect location"),
      );
      lastCodeChallenge = authUrl.searchParams.get("code_challenge");
      lastNonce = authUrl.searchParams.get("nonce");
      const state = assertPresent(authUrl.searchParams.get("state"), "OIDC state");
      const stateCookie = assertPresent(
        extractCookiePair(loginRes, OIDC_STATE_COOKIE_NAME),
        "OIDC state cookie",
      );

      const callbackRes = await app.request(`/api/auth/callback?code=code-2&state=${state}`, {
        headers: { Cookie: stateCookie },
      });
      expect(callbackRes.status).toBe(401);
      const errBody = (await callbackRes.json()) as ApiError;
      expect(errBody.error.code).toBe("INVALID_OIDC_NONCE");

      // Also verify open redirect falls back to "/"
      overrideNonce = null;
      const loginRes2 = await app.request("/api/auth/login?returnTo=//evil.example");
      const authUrl2 = new URL(
        assertPresent(loginRes2.headers.get("location"), "second login redirect location"),
      );
      lastCodeChallenge = authUrl2.searchParams.get("code_challenge");
      lastNonce = authUrl2.searchParams.get("nonce");
      const state2 = assertPresent(authUrl2.searchParams.get("state"), "second OIDC state");
      const stateCookie2 = assertPresent(
        extractCookiePair(loginRes2, OIDC_STATE_COOKIE_NAME),
        "second OIDC state cookie",
      );
      const callbackRes2 = await app.request(`/api/auth/callback?code=code-3&state=${state2}`, {
        headers: { Cookie: stateCookie2 },
      });
      expect(callbackRes2.status).toBe(302);
      expect(callbackRes2.headers.get("location")).toBe("/");
    });
  });

  test("login returns 503 when Authentik is unset, dev-login gated by AUTH_DEV_MOCK_ENABLED", async () => {
    const appDisabled = createApp({
      env: parseEnv(makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "false" })),
      logger: createSilentLogger(),
      sessionStore: new InMemorySessionStore(),
      userRepository: new InMemoryUserRepository(),
      health: { checkDb: async () => true, checkRedis: async () => true },
    });
    expect((await appDisabled.request("/api/auth/dev-login", { method: "POST" })).status).toBe(404);

    const appMock = createApp({
      env: parseEnv(
        makeBaseRawEnv({
          AUTH_DEV_MOCK_ENABLED: "true",
          AUTHENTIK_ISSUER_URL: "",
          AUTHENTIK_CLIENT_ID: "",
          AUTHENTIK_CLIENT_SECRET: "",
          AUTHENTIK_REDIRECT_URI: "",
        }),
      ),
      logger: createSilentLogger(),
      sessionStore: new InMemorySessionStore(),
      userRepository: new InMemoryUserRepository(),
      health: { checkDb: async () => true, checkRedis: async () => true },
    });
    const loginRes = await appMock.request("/api/auth/login");
    expect(loginRes.status).toBe(503);
    expect(((await loginRes.json()) as ApiError).error.code).toBe("AUTHENTIK_NOT_CONFIGURED");
  });

  test("RBAC guard matrix across unauthenticated, guest, and registered users", async () => {
    const app = createApp({
      env: parseEnv(makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "true" })),
      logger: createSilentLogger(),
      sessionStore: new InMemorySessionStore(),
      userRepository: new InMemoryUserRepository(),
      health: { checkDb: async () => true, checkRedis: async () => true },
    });

    const guestRes = await app.request("/api/auth/guest", { method: "POST" });
    const guestCookie = assertPresent(
      extractCookiePair(guestRes, SESSION_COOKIE_NAME),
      "guest cookie",
    );

    const regRes = await app.request("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sub: "dev-user-1", displayName: "Dev User" }),
    });
    expect(regRes.status).toBe(200);
    const regCookie = assertPresent(
      extractCookiePair(regRes, SESSION_COOKIE_NAME),
      "registered cookie",
    );

    // GET /api/tournaments -> open to all
    expect((await app.request("/api/tournaments")).status).toBe(200);
    expect(
      (await app.request("/api/tournaments", { headers: { Cookie: guestCookie } })).status,
    ).toBe(200);
    expect((await app.request("/api/tournaments", { headers: { Cookie: regCookie } })).status).toBe(
      200,
    );

    // GET /api/editor/catalog -> 401 unauth, 403 guest, 200 registered
    expect((await app.request("/api/editor/catalog")).status).toBe(401);
    const guestEditorRes = await app.request("/api/editor/catalog", {
      headers: { Cookie: guestCookie },
    });
    expect(guestEditorRes.status).toBe(403);
    expect(((await guestEditorRes.json()) as ApiError).error.code).toBe("REGISTERED_USER_REQUIRED");
    const regEditorRes = await app.request("/api/editor/catalog", {
      headers: { Cookie: regCookie },
    });
    expect(regEditorRes.status).toBe(200);
    const catalog = (await regEditorRes.json()) as { irVersion: number; vfxVersion: number };
    expect(catalog.irVersion).toBe(1);
    expect(catalog.vfxVersion).toBe(1);

    // POST /api/tournaments -> 401 unauth, 403 guest, 201 registered
    expect((await app.request("/api/tournaments", { method: "POST" })).status).toBe(401);
    expect(
      (
        await app.request("/api/tournaments", {
          method: "POST",
          headers: { Cookie: guestCookie },
        })
      ).status,
    ).toBe(403);
    const regTournamentRes = await app.request("/api/tournaments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: regCookie },
      body: JSON.stringify({
        name: "RBAC Cup",
        format: "single_elimination",
        maxParticipants: 4,
      }),
    });
    expect(regTournamentRes.status).toBe(201);

    // POST /api/assets/upload -> 401 unauth, 403 guest, passes RBAC for registered (400 missing file)
    expect((await app.request("/api/assets/upload", { method: "POST" })).status).toBe(401);
    expect(
      (
        await app.request("/api/assets/upload", {
          method: "POST",
          headers: { Cookie: guestCookie },
        })
      ).status,
    ).toBe(403);
    const regUploadRes = await app.request("/api/assets/upload", {
      method: "POST",
      headers: { Cookie: regCookie },
    });
    expect(regUploadRes.status).toBe(400);
  });
});
