import { describe, expect, test } from "bun:test";
import {
  type ApiError,
  createOfficialRegistry,
  getWaitingPlayer,
  type MaskedMatchView,
  NODE_CATALOG,
  OFFICIAL_CARDS,
  OFFICIAL_STATUSES,
} from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import { SESSION_COOKIE_NAME } from "../src/modules/auth";
import { toSessionUser } from "../src/modules/auth/permissions";
import {
  InMemoryMatchStore,
  type MatchLogRepository,
  type MatchResponse,
  MatchService,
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
    matchStore: new InMemoryMatchStore(),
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
    expect(body.cards).toHaveLength(OFFICIAL_CARDS.length);
    expect(body.statuses).toHaveLength(OFFICIAL_STATUSES.length);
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
    expect(body.nodeCatalog).toHaveLength(NODE_CATALOG.length);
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
      body: JSON.stringify({ playerCount: 2, seed: 42 }),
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

        seed: 777,
      }),
    });
    expect(start4p.status).toBe(201);
    const m4 = (await start4p.json()) as MatchResponse;
    expect(m4.view.players.length).toBe(4);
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
      body: JSON.stringify({ playerCount: 2, seed: 101 }),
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
        body: JSON.stringify({ playerCount: 2, seed }),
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

describe("match service", () => {
  const env = parseEnv(makeBaseRawEnv());
  const human = toSessionUser({
    kind: "guest",
    id: "human",
    displayName: "人",
    role: "guest",
    createdAt: new Date(0).toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });

  function makeService() {
    const store = new InMemoryMatchStore();
    return { store, service: new MatchService({ env, store, logger: createSilentLogger() }) };
  }

  test("人が倒れたあとも、残りの戦いが最後まで進む", async () => {
    const { store, service } = makeService();
    let longest = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const started = await service.startPracticeMatch(human, { playerCount: 4, seed });
      const { matchId } = started.view;
      if (started.view.phase === "finished") continue;
      const left = await service.leaveMatch(human.id, matchId);
      expect(left.view.phase).toBe("finished");
      longest = Math.max(longest, left.events.length);

      // Redis から途中を取り出すときの前提: 出来事の番号は途切れない
      const seqs = (await store.getEventsSince(matchId, 0)).map((event) => event.seq);
      expect(seqs).toEqual(seqs.map((_, i) => (seqs[0] ?? 0) + i));
    }
    // 以前の上限（80 手）では足りない長さの戦いも含まれている
    expect(longest).toBeGreaterThan(200);
  });

  const startThree = async (service: MatchService) => {
    const { matchId } = await service.startOnlineMatch({
      mode: "online",
      seed: 5,
      players: ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase(), isCpu: false })),
    });
    return matchId;
  };

  test("ほかの人が抜けても、選んでいる人の持ち時間は巻き戻らない", async () => {
    const { store, service } = makeService();
    const matchId = await startThree(service);
    const record = assertPresent(await store.getMatch(matchId), "record");
    const waiting = getWaitingPlayer(record.state)?.id;
    const leaver = assertPresent(
      ["a", "b", "c"].find((id) => id !== waiting),
      "leaver",
    );
    const turnDeadlineAt = new Date(Date.now() + 5_000).toISOString();
    await store.saveMatch({ ...record, turnDeadlineAt }, []);
    const left = await service.leaveMatch(leaver, matchId);
    expect(left.turnDeadlineAt).toBe(turnDeadlineAt);
    expect(assertPresent(left.turnRemainingMs, "remaining")).toBeLessThanOrEqual(5_000);
  });

  test("ほかの人の控えの鍵を送っても、その人への返事は返らない", async () => {
    const { store, service } = makeService();
    const matchId = await startThree(service);
    const { state } = assertPresent(await store.getMatch(matchId), "record");
    const first = assertPresent(getWaitingPlayer(state)?.id, "waiting");
    const other = first === "a" ? "b" : "a";
    const pray = (id: string) =>
      service.submitAction(id, matchId, "same", state.version, { type: "pray" });
    const mine = await pray(first);
    expect(await pray(first)).toEqual(mine);
    expect(pray(other)).rejects.toMatchObject({ status: 409 });
  });

  test("CPUの手が拒まれても、対戦は先へ進む", async () => {
    const store = new InMemoryMatchStore();
    const official = createOfficialRegistry();
    let broken = false;
    const cards = Object.fromEntries(
      Object.entries(official.cards).map(([id, card]) => [
        id,
        Object.defineProperty({ ...card }, "costMp", {
          enumerable: true,
          get() {
            // CPU が手を考えるときだけ失敗させる
            if (broken && new Error().stack?.includes("decideCpuCommand"))
              throw new Error("broken");
            return card.costMp;
          },
        }),
      ]),
    );
    const service = new MatchService({
      env,
      store,
      logger: createSilentLogger(),
      baseRegistry: { ...official, cards },
    });
    const { view } = await service.startPracticeMatch(human, { playerCount: 2, seed: 3 });
    broken = true;
    const action = view.phase === "defense_prompt" ? "submitDefense" : "submitAction";
    const next =
      action === "submitDefense"
        ? await service.submitDefense(human.id, view.matchId, undefined, view.version, [])
        : await service.submitAction(human.id, view.matchId, undefined, view.version, {
            type: "pray",
          });
    expect(next.view.waitingForPlayerId).toBe(human.id);
    expect(next.view.version).toBeGreaterThan(view.version);
  });

  test("前のルールで始まった対戦は、見つからないものとして片づける", async () => {
    const { store, service } = makeService();
    const { matchId } = await service.startOnlineMatch({
      mode: "online",
      players: [
        { id: "a", name: "A", isCpu: false },
        { id: "b", name: "B", isCpu: false },
      ],
    });
    const record = assertPresent(await store.getMatch(matchId), "record");
    const state: Partial<typeof record.state> = record.state;
    delete state.doomTurn;
    await store.saveMatch(record, []);

    expect(await service.getProgress(matchId)).toEqual({ status: "missing" });
    expect(service.getMatchState("a", matchId)).rejects.toMatchObject({ status: 404 });
    expect(await service.tickExpiredMatches()).toBe(0);
    expect(await store.listTimedMatchIds()).toEqual([]);
  });

  test("保存期限の切れた対戦は、見張りから外す", async () => {
    const { store, service } = makeService();
    const { matchId } = await service.startOnlineMatch({
      mode: "online",
      players: [
        { id: "a", name: "A", isCpu: false },
        { id: "b", name: "B", isCpu: false },
      ],
    });
    expect(await store.listTimedMatchIds()).toEqual([matchId]);
    store.getMatch = async () => null;
    expect(await service.tickExpiredMatches()).toBe(0);
    expect(await store.listTimedMatchIds()).toEqual([]);
    expect(await service.getProgress(matchId)).toEqual({ status: "missing" });
  });
});
