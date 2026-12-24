import { describe, expect, test } from "bun:test";
import type { ApiError, MaskedMatchView } from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import { SESSION_COOKIE_NAME } from "../src/modules/auth";
import {
  InMemoryPracticeMatchStore,
  type MatchLogRepository,
  type MatchResponse,
} from "../src/modules/match";
import {
  createSilentLogger,
  extractCookiePair,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

function assertPresent<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

function makeTestApp(matchLogRepository?: MatchLogRepository) {
  return createApp({
    env: parseEnv(makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "true" })),
    logger: createSilentLogger(),
    sessionStore: new InMemorySessionStore(),
    userRepository: new InMemoryUserRepository(),
    matchStore: new InMemoryPracticeMatchStore(),
    matchLogRepository,
    health: { checkDb: async () => true, checkRedis: async () => true },
  });
}

async function createGuestCookie(app: ReturnType<typeof makeTestApp>, displayName = "ゲスト") {
  const res = await app.request("/api/auth/guest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName }),
  });
  expect(res.status).toBe(201);
  return assertPresent(extractCookiePair(res, SESSION_COOKIE_NAME), "guest cookie");
}

describe("practice match & catalog endpoints", () => {
  test("GET /api/cards returns official cards and statuses", async () => {
    const app = makeTestApp();
    const res = await app.request("/api/cards");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      cards: unknown[];
      statuses: unknown[];
    };
    expect(body.cards.length).toBe(36);
    expect(body.statuses.length).toBe(8);
  });

  test("GET /api/editor/catalog returns live nodeCatalog, vfxEmitters, and eventHooks", async () => {
    const app = makeTestApp();
    const devRes = await app.request("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sub: "catalog-dev", displayName: "Dev" }),
    });
    const cookie = assertPresent(extractCookiePair(devRes, SESSION_COOKIE_NAME), "dev cookie");
    const res = await app.request("/api/editor/catalog", {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      irVersion: number;
      vfxVersion: number;
      nodeCatalog: unknown[];
      vfxEmitters: string[];
      eventHooks: string[];
    };
    expect(body.irVersion).toBe(1);
    expect(body.vfxVersion).toBe(1);
    expect(body.nodeCatalog.length).toBeGreaterThanOrEqual(24);
    expect(body.vfxEmitters.length).toBe(6);
    expect(body.eventHooks.length).toBe(13);
  });

  test("requires session on /api/matches/*", async () => {
    const app = makeTestApp();
    const res = await app.request("/api/matches/practice", { method: "POST" });
    expect(res.status).toBe(401);
  });

  test("guest starts 1v1 and 4-player matches with hand masking and ownership check", async () => {
    const app = makeTestApp();
    const cookieA = await createGuestCookie(app, "PlayerA");
    const cookieB = await createGuestCookie(app, "PlayerB");

    const start1v1 = await app.request("/api/matches/practice", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ playerCount: 2, cpuProfile: "balanced", seed: 42 }),
    });
    expect(start1v1.status).toBe(201);
    const m1 = (await start1v1.json()) as MatchResponse;
    expect(m1.view.players.length).toBe(2);
    expect(m1.events.length).toBeGreaterThan(0);

    // Hand masking: viewer sees own hand, opponents only expose handCount
    const viewer = m1.view.players.find((p) => p.id === m1.view.viewerPlayerId);
    const opponent = m1.view.players.find((p) => p.id !== m1.view.viewerPlayerId);
    expect(Array.isArray(viewer?.hand)).toBe(true);
    expect(opponent?.hand).toBeUndefined();
    expect(typeof opponent?.handCount).toBe("number");

    // Another user cannot access A's match
    const forbidden = await app.request(`/api/matches/${m1.view.matchId}/state`, {
      headers: { Cookie: cookieB },
    });
    expect(forbidden.status).toBe(403);

    // Incremental event sync with sinceEventSeq
    const lastSeq = m1.view.lastEventSeq;
    const syncNone = await app.request(
      `/api/matches/${m1.view.matchId}/state?sinceEventSeq=${lastSeq}`,
      { headers: { Cookie: cookieA } },
    );
    expect(syncNone.status).toBe(200);
    expect(((await syncNone.json()) as MatchResponse).events.length).toBe(0);

    // 4-player practice match
    const start4p = await app.request("/api/matches/practice", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        playerCount: 4,
        cpuProfile: "tactical",
        allowExceptionCards: false,
        seed: 777,
      }),
    });
    expect(start4p.status).toBe(201);
    const m4 = (await start4p.json()) as MatchResponse;
    expect(m4.view.players.length).toBe(4);
    expect(m4.view.config.allowExceptionCards).toBe(false);
    const viewer4 = m4.view.players.find((p) => p.id === m4.view.viewerPlayerId);
    for (const cardId of viewer4?.hand ?? []) {
      const def = m4.view.knownCards[cardId];
      expect(def?.tier).not.toBe("exception");
    }
  });

  test("idempotency replay, 409 version conflict, and defense / leave lifecycle", async () => {
    const loggedMatches: string[] = [];
    const matchLogRepo: MatchLogRepository = {
      recordFinishedMatch: async (record) => {
        loggedMatches.push(record.state.matchId);
      },
    };
    const app = makeTestApp(matchLogRepo);
    const cookie = await createGuestCookie(app, "Tester");

    const startRes = await app.request("/api/matches/practice", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ playerCount: 2, cpuProfile: "aggressive", seed: 101 }),
    });
    expect(startRes.status).toBe(201);
    let currentView: MaskedMatchView = ((await startRes.json()) as MatchResponse).view;

    // If CPU opened with an attack and we are prompted to defend, test /defenses first
    if (currentView.phase === "defense_prompt") {
      const defRes = await app.request(`/api/matches/${currentView.matchId}/defenses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          "Idempotency-Key": "def-key-1",
        },
        body: JSON.stringify({ expectedVersion: currentView.version }),
      });
      expect(defRes.status).toBe(200);
      currentView = ((await defRes.json()) as MatchResponse).view;
    }

    if (currentView.phase === "action_select") {
      const initialVersion = currentView.version;

      // Version conflict check
      const conflictRes = await app.request(`/api/matches/${currentView.matchId}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          expectedVersion: initialVersion + 99,
          command: { type: "pray" },
        }),
      });
      expect(conflictRes.status).toBe(409);
      expect(((await conflictRes.json()) as ApiError).error.code).toBe("VERSION_CONFLICT");

      // Valid action with Idempotency-Key
      const actionRes1 = await app.request(`/api/matches/${currentView.matchId}/actions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          "Idempotency-Key": "act-key-1",
        },
        body: JSON.stringify({
          expectedVersion: initialVersion,
          command: { type: "pray" },
        }),
      });
      expect(actionRes1.status).toBe(200);
      const body1 = (await actionRes1.json()) as MatchResponse;
      expect(body1.view.version).toBeGreaterThan(initialVersion);

      // Replay with same Idempotency-Key returns identical response (even though version moved)
      const actionRes2 = await app.request(`/api/matches/${currentView.matchId}/actions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          "Idempotency-Key": "act-key-1",
        },
        body: JSON.stringify({
          expectedVersion: initialVersion,
          command: { type: "pray" },
        }),
      });
      expect(actionRes2.status).toBe(200);
      const body2 = (await actionRes2.json()) as MatchResponse;
      expect(body2.view.version).toBe(body1.view.version);
      expect(body2.view.lastEventSeq).toBe(body1.view.lastEventSeq);

      currentView = body1.view;
    }

    // Leave / surrender finishes match and logs it once
    const leaveRes = await app.request(`/api/matches/${currentView.matchId}/leave`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(leaveRes.status).toBe(200);
    const left = (await leaveRes.json()) as MatchResponse;
    expect(left.view.phase).toBe("finished");
    expect(loggedMatches).toContain(currentView.matchId);
  });

  test("reaches defense_prompt cleanly when CPU or player attacks", async () => {
    const app = makeTestApp();
    const cookie = await createGuestCookie(app, "Defender");
    let sawDefensePrompt = false;

    for (let seed = 1; seed <= 12 && !sawDefensePrompt; seed++) {
      const startRes = await app.request("/api/matches/practice", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ playerCount: 2, cpuProfile: "aggressive", seed }),
      });
      let view = ((await startRes.json()) as MatchResponse).view;
      for (let stepIdx = 0; stepIdx < 6 && view.phase !== "finished"; stepIdx++) {
        if (view.phase === "defense_prompt") {
          sawDefensePrompt = true;
          const defRes = await app.request(`/api/matches/${view.matchId}/defenses`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: cookie },
            body: JSON.stringify({ expectedVersion: view.version }),
          });
          expect(defRes.status).toBe(200);
          view = ((await defRes.json()) as MatchResponse).view;
          break;
        }
        const actRes = await app.request(`/api/matches/${view.matchId}/actions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ expectedVersion: view.version, command: { type: "pray" } }),
        });
        expect(actRes.status).toBe(200);
        view = ((await actRes.json()) as MatchResponse).view;
      }
    }

    expect(sawDefensePrompt).toBe(true);
  });
});
