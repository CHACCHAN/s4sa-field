import { describe, expect, test } from "bun:test";
import type { ApiError, RoomView, WsSignal } from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import {
  InMemorySignalBus,
  matchSignalChannel,
  roomSignalChannel,
  WsHub,
} from "../src/infra/ws-hub";
import { AuthService, SESSION_COOKIE_NAME, verifySignedCookieValue } from "../src/modules/auth";
import { InMemoryMatchStore, type MatchResponse, MatchService } from "../src/modules/match";
import { InMemoryRoomStore } from "../src/modules/room";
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

function makeRoomTestEnv() {
  const env = parseEnv(makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "true" }));
  const logger = createSilentLogger();
  const sessionStore = new InMemorySessionStore();
  const userRepository = new InMemoryUserRepository();
  const matchStore = new InMemoryMatchStore();
  const roomStore = new InMemoryRoomStore();
  const signalBus = new InMemorySignalBus();

  const authService = new AuthService({
    env,
    sessionStore,
    userRepository,
    logger,
  });

  const matchService = new MatchService({
    env,
    store: matchStore,
    logger,
    signalBus,
  });

  const app = createApp({
    env,
    logger,
    sessionStore,
    userRepository,
    matchStore,
    roomStore,
    signalBus,
    matchService,
    health: { checkDb: async () => true, checkRedis: async () => true },
  });

  return { env, logger, authService, matchService, matchStore, roomStore, signalBus, app };
}

async function createGuest(app: ReturnType<typeof makeRoomTestEnv>["app"], displayName: string) {
  const res = await app.request("/api/auth/guest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string } };
  const cookie = assertPresent(extractCookiePair(res, SESSION_COOKIE_NAME), "guest cookie");
  return { userId: body.user.id, cookie };
}

describe("online rooms, locks, timers, and WebSocket hub", () => {
  test("room create, passphrase join, ready check, settings update, and team battle start", async () => {
    const { app, signalBus } = makeRoomTestEnv();
    const p1 = await createGuest(app, "Host");
    const p2 = await createGuest(app, "Guest2");
    const outsider = await createGuest(app, "Outsider");

    const createRes = await app.request("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: p1.cookie },
      body: JSON.stringify({ passphrase: "Alpha Room", mode: "team", maxPlayers: 4 }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as RoomView;
    expect(created.status).toBe("waiting");
    expect(created.settings.mode).toBe("team");

    const roomSignals: WsSignal[] = [];
    const unsubRoom = signalBus.subscribe(roomSignalChannel(created.roomId), (s) => {
      roomSignals.push(s);
    });

    // Duplicate passphrase rejected
    const dupRes = await app.request("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: p2.cookie },
      body: JSON.stringify({ passphrase: "  alpha room  " }),
    });
    expect(dupRes.status).toBe(409);

    // Join case-insensitively
    const joinRes = await app.request("/api/rooms/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: p2.cookie },
      body: JSON.stringify({ passphrase: "ALPHA ROOM" }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as RoomView;
    expect(joined.members.length).toBe(2);

    // Non-member cannot read room
    const forbidden = await app.request(`/api/rooms/${created.roomId}`, {
      headers: { Cookie: outsider.cookie },
    });
    expect(forbidden.status).toBe(403);

    // Non-host cannot update settings
    const nonHostPatch = await app.request(`/api/rooms/${created.roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: p2.cookie },
      body: JSON.stringify({ maxPlayers: 4 }),
    });
    expect(nonHostPatch.status).toBe(403);

    // Cannot start before p2 is ready
    const prematureStart = await app.request(`/api/rooms/${created.roomId}/start`, {
      method: "POST",
      headers: { Cookie: p1.cookie },
    });
    expect(prematureStart.status).toBe(400);

    // p2 sets ready and switches team B (already B, confirm update works)
    const readyRes = await app.request(`/api/rooms/${created.roomId}/ready`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: p2.cookie },
      body: JSON.stringify({ ready: true }),
    });
    expect(readyRes.status).toBe(200);

    // Host starts online team match
    const startRes = await app.request(`/api/rooms/${created.roomId}/start`, {
      method: "POST",
      headers: { Cookie: p1.cookie },
    });
    expect(startRes.status).toBe(200);
    const startedRoom = (await startRes.json()) as RoomView;
    expect(startedRoom.status).toBe("playing");
    const matchId = assertPresent(startedRoom.matchId, "started matchId");
    expect(roomSignals.some((s) => s.type === "room.updated" && s.status === "playing")).toBe(true);
    unsubRoom();

    // Verify online match state masking for both players
    const state1Res = await app.request(`/api/matches/${matchId}/state`, {
      headers: { Cookie: p1.cookie },
    });
    const state2Res = await app.request(`/api/matches/${matchId}/state`, {
      headers: { Cookie: p2.cookie },
    });
    expect(state1Res.status).toBe(200);
    expect(state2Res.status).toBe(200);
    const s1 = (await state1Res.json()) as MatchResponse;
    const s2 = (await state2Res.json()) as MatchResponse;
    expect(s1.turnDeadlineAt).toBeTruthy();

    // p1 sees own hand, NOT p2's hand
    expect(Array.isArray(s1.view.players.find((p) => p.id === p1.userId)?.hand)).toBe(true);
    expect(s1.view.players.find((p) => p.id === p2.userId)?.hand).toBeUndefined();
    expect(Array.isArray(s2.view.players.find((p) => p.id === p2.userId)?.hand)).toBe(true);
    expect(s2.view.players.find((p) => p.id === p1.userId)?.hand).toBeUndefined();

    // Outsider cannot view match
    expect(
      (await app.request(`/api/matches/${matchId}/state`, { headers: { Cookie: outsider.cookie } }))
        .status,
    ).toBe(403);

    // Concurrent requests: one wins, one hits 409 VERSION_CONFLICT (serialized by lock)
    const active = s1.view.activePlayerId === p1.userId ? p1 : p2;
    const matchSignals: WsSignal[] = [];
    const unsubMatch = signalBus.subscribe(matchSignalChannel(matchId), (sig) => {
      matchSignals.push(sig);
    });

    const [rA, rB] = await Promise.all([
      app.request(`/api/matches/${matchId}/actions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: active.cookie,
          "Idempotency-Key": "concurrent-a",
        },
        body: JSON.stringify({ expectedVersion: s1.view.version, command: { type: "pray" } }),
      }),
      app.request(`/api/matches/${matchId}/actions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: active.cookie,
          "Idempotency-Key": "concurrent-b",
        },
        body: JSON.stringify({ expectedVersion: s1.view.version, command: { type: "pray" } }),
      }),
    ]);
    const statuses = [rA.status, rB.status].sort();
    expect(statuses).toEqual([200, 409]);
    const conflictRes = rA.status === 409 ? rA : rB;
    expect(((await conflictRes.json()) as ApiError).error.code).toBe("VERSION_CONFLICT");
    expect(matchSignals.some((sig) => sig.type === "match.updated")).toBe(true);
    unsubMatch();

    // Surrender in team mode sets winnerTeamId
    const leaveRes = await app.request(`/api/matches/${matchId}/leave`, {
      method: "POST",
      headers: { Cookie: p1.cookie },
    });
    expect(leaveRes.status).toBe(200);
    const finished = (await leaveRes.json()) as MatchResponse;
    expect(finished.view.phase).toBe("finished");
    expect(finished.view.winnerTeamId).toBe("B");
  });

  test("同時に入っても、だれも抜け落ちない", async () => {
    const { app } = makeRoomTestEnv();
    const host = await createGuest(app, "主");
    const guests = await Promise.all(["一", "二", "三"].map((name) => createGuest(app, name)));
    const post = (cookie: string, path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    const room = (await (
      await post(host.cookie, "/api/rooms", { passphrase: "同時", maxPlayers: 4 })
    ).json()) as RoomView;
    await Promise.all(guests.map((g) => post(g.cookie, "/api/rooms/join", { passphrase: "同時" })));
    const after = (await (
      await app.request(`/api/rooms/${room.roomId}`, { headers: { Cookie: host.cookie } })
    ).json()) as RoomView;
    expect(after.members.map((m) => m.playerId).sort()).toEqual(
      [host, ...guests].map((g) => g.userId).sort(),
    );
  });

  test("対戦が終わった部屋には、同じ合言葉でもう一度集まれる", async () => {
    const { app } = makeRoomTestEnv();
    const p1 = await createGuest(app, "P1");
    const p2 = await createGuest(app, "P2");
    const post = (cookie: string, path: string, body: unknown = {}) =>
      app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    const word = { passphrase: "金曜の夜会" };
    const room = (await (await post(p1.cookie, "/api/rooms", word)).json()) as RoomView;
    await post(p2.cookie, "/api/rooms/join", word);
    await post(p2.cookie, `/api/rooms/${room.roomId}/ready`, { ready: true });
    const playing = (await (
      await post(p1.cookie, `/api/rooms/${room.roomId}/start`)
    ).json()) as RoomView;
    expect(playing.status).toBe("playing");

    // 対戦中に入り直すと、同じ対戦へ戻る
    const back = (await (await post(p2.cookie, "/api/rooms/join", word)).json()) as RoomView;
    expect(back.matchId).toBe(playing.matchId);

    await post(p1.cookie, `/api/matches/${playing.matchId}/leave`);

    // 終わったあとは、先に来た人を主催者にして集まり直す
    const again = (await (await post(p2.cookie, "/api/rooms/join", word)).json()) as RoomView;
    expect(again.status).toBe("waiting");
    expect(again.matchId).toBeNull();
    expect(again.hostPlayerId).toBe(p2.userId);
    expect(again.members.map((m) => m.playerId)).toEqual([p2.userId]);

    // 「部屋をつくる」を押しても同じ部屋が使え、よその人には取られない
    expect((await post(p2.cookie, "/api/rooms", word)).status).toBe(201);
    expect((await post(p1.cookie, "/api/rooms", word)).status).toBe(409);
    const joined = (await (await post(p1.cookie, "/api/rooms/join", word)).json()) as RoomView;
    expect(joined.members.length).toBe(2);
  });

  test("チーム戦では、人が入れ替わっても少ないほうのチームに入る", async () => {
    const { app } = makeRoomTestEnv();
    const [a, b, c, d] = await Promise.all(
      ["A", "B", "C", "D"].map((name) => createGuest(app, name)),
    );
    if (!a || !b || !c || !d) throw new Error("guests");
    const send = (cookie: string, path: string, body: object, method = "POST") =>
      app.request(path, {
        method,
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    const word = { passphrase: "swap teams" };
    const made = await send(a.cookie, "/api/rooms", { ...word, mode: "team", maxPlayers: 4 });
    const { roomId } = (await made.json()) as RoomView;
    await send(b.cookie, "/api/rooms/join", word);
    await send(c.cookie, "/api/rooms/join", word);
    await send(b.cookie, `/api/rooms/${roomId}/leave`, {});
    const room = (await (await send(d.cookie, "/api/rooms/join", word)).json()) as RoomView;
    expect(room.members.map((m) => m.teamId)).toEqual(["A", "A", "B"]);
    const odd = await send(d.cookie, `/api/rooms/${roomId}`, { teamId: "C" }, "PATCH");
    expect(odd.status).toBe(400);
  });

  test("turn timeout tickExpiredMatches auto-advances expired human turn", async () => {
    const { app, matchService, matchStore } = makeRoomTestEnv();
    const p1 = await createGuest(app, "T1");
    const p2 = await createGuest(app, "T2");

    const started = await matchService.startOnlineMatch({
      mode: "online",
      players: [
        { id: p1.userId, name: "T1", isCpu: false },
        { id: p2.userId, name: "T2", isCpu: false },
      ],
    });
    const before = assertPresent(await matchStore.getMatch(started.matchId), "match record");
    const beforeVersion = before.state.version;

    // Force deadline into the past
    before.turnDeadlineAt = new Date(Date.now() - 5_000).toISOString();
    await matchStore.saveMatch(before, []);

    const ticked = await matchService.tickExpiredMatches(Date.now());
    expect(ticked).toBe(1);

    const after = assertPresent(await matchStore.getMatch(started.matchId), "updated match");
    expect(after.state.version).toBeGreaterThan(beforeVersion);
    expect(Date.parse(assertPresent(after.turnDeadlineAt, "new deadline"))).toBeGreaterThan(
      Date.now() - 1000,
    );
  });

  test("WsHub handles auth, ping/pong, and signal broadcasts over live WebSocket", async () => {
    const { env, logger, authService, signalBus, matchService } = makeRoomTestEnv();
    const wsHub = new WsHub({
      env,
      signalBus,
      logger,
      resolveUserIdFromCookie: async (cookieHeader) => {
        if (!cookieHeader) return null;
        const match = cookieHeader.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
        if (!match?.[1]) return null;
        const verified = verifySignedCookieValue(
          decodeURIComponent(match[1]),
          env.SESSION_SIGNING_SECRET,
        );
        if (!verified) return null;
        if (verified.startsWith("g:") && verified.length > 2) {
          const resolved = await authService.resolveSession("guest", verified.slice(2));
          return resolved?.user.id ?? null;
        }
        if (verified.startsWith("a:") && verified.length > 2) {
          const resolved = await authService.resolveSession("auth", verified.slice(2));
          return resolved?.user.id ?? null;
        }
        return null;
      },
      canAccessMatch: (userId, matchId) => matchService.canViewMatch(userId, matchId),
    });

    const app = wsHub.createRoutes();
    const server = Bun.serve({
      port: 0,
      fetch: (req, srv) => app.fetch(req, { server: srv }),
      websocket: wsHub.websocket,
    });

    try {
      // Unauthenticated WS upgrade to /rooms/:id returns 401
      const unauthRes = await fetch(`http://127.0.0.1:${server.port}/rooms/r-1`);
      expect(unauthRes.status).toBe(401);

      // Tournament WS channel allows unauthenticated read-only connections
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/tournaments/t-1`);
      const received: WsSignal[] = [];

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("WS test timeout")), 5_000);
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: "ping" }));
          void signalBus.publish("pubsub:tournament:t-1", {
            type: "tournament.updated",
            tournamentId: "t-1",
            version: 1,
            status: "running",
            timestamp: new Date().toISOString(),
          });
        };
        ws.onmessage = (ev) => {
          const msg = JSON.parse(String(ev.data)) as WsSignal;
          received.push(msg);
          if (
            received.some((m) => m.type === "pong") &&
            received.some((m) => m.type === "tournament.updated")
          ) {
            clearTimeout(timeout);
            resolve();
          }
        };
        ws.onerror = () => {
          clearTimeout(timeout);
          reject(new Error("WebSocket error"));
        };
      });

      ws.close();
      expect(received.some((m) => m.type === "pong")).toBe(true);
      expect(received.some((m) => m.type === "tournament.updated")).toBe(true);
    } finally {
      wsHub.close();
      server.stop(true);
    }
  });
});
