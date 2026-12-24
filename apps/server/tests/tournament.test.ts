import { describe, expect, test } from "bun:test";
import type { ApiError, RankingEntry, TournamentDetail, WsSignal } from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import { InMemorySignalBus, tournamentSignalChannel } from "../src/infra/ws-hub";
import { SESSION_COOKIE_NAME } from "../src/modules/auth";
import { InMemoryMatchStore, MatchService } from "../src/modules/match";
import {
  getCurrentSeason,
  InMemoryTournamentRepository,
  TournamentService,
} from "../src/modules/tournament";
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

function makeTournamentTestEnv() {
  const env = parseEnv(makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "true" }));
  const logger = createSilentLogger();
  const sessionStore = new InMemorySessionStore();
  const userRepository = new InMemoryUserRepository();
  const matchStore = new InMemoryMatchStore();
  const signalBus = new InMemorySignalBus();
  const tournamentRepository = new InMemoryTournamentRepository();

  const matchService = new MatchService({
    env,
    store: matchStore,
    logger,
    signalBus,
  });

  const tournamentService = new TournamentService({
    repository: tournamentRepository,
    matchService,
    logger,
    signalBus,
  });

  const app = createApp({
    env,
    logger,
    sessionStore,
    userRepository,
    matchStore,
    matchService,
    tournamentService,
    signalBus,
    health: { checkDb: async () => true, checkRedis: async () => true },
  });

  return { app, signalBus, tournamentService, matchService, matchStore, tournamentRepository };
}

async function createRegisteredUser(
  app: ReturnType<typeof makeTournamentTestEnv>["app"],
  sub: string,
  displayName: string,
) {
  const res = await app.request("/api/auth/dev-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sub, displayName }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { user: { id: string } };
  const cookie = assertPresent(extractCookiePair(res, SESSION_COOKIE_NAME), "auth cookie");
  return { userId: body.user.id, cookie };
}

describe("tournaments & rankings", () => {
  test("RBAC: guests can read tournaments/rankings but cannot create/join", async () => {
    const { app } = makeTournamentTestEnv();
    const guestRes = await app.request("/api/auth/guest", { method: "POST" });
    const guestCookie = assertPresent(extractCookiePair(guestRes, SESSION_COOKIE_NAME), "guest");

    expect(
      (await app.request("/api/tournaments", { headers: { Cookie: guestCookie } })).status,
    ).toBe(200);
    expect((await app.request("/api/rankings", { headers: { Cookie: guestCookie } })).status).toBe(
      200,
    );

    const createRes = await app.request("/api/tournaments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: guestCookie },
      body: JSON.stringify({ name: "Test Cup", format: "single_elimination", maxParticipants: 4 }),
    });
    expect(createRes.status).toBe(403);
    expect(((await createRes.json()) as ApiError).error.code).toBe("REGISTERED_USER_REQUIRED");
  });

  test("single elimination with 3 players handles BYE, linked match finish, and rankings", async () => {
    const { app, signalBus, tournamentService } = makeTournamentTestEnv();
    const p1 = await createRegisteredUser(app, "u1", "Alpha");
    const p2 = await createRegisteredUser(app, "u2", "Beta");
    const p3 = await createRegisteredUser(app, "u3", "Gamma");

    // Create tournament
    const createRes = await app.request("/api/tournaments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: p1.cookie },
      body: JSON.stringify({
        name: "Spring Cup",
        format: "single_elimination",
        maxParticipants: 4,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as TournamentDetail;
    expect(created.participants.length).toBe(1);

    const signals: WsSignal[] = [];
    const unsub = signalBus.subscribe(tournamentSignalChannel(created.id), (s) => signals.push(s));

    // Join p2 and p3
    expect(
      (
        await app.request(`/api/tournaments/${created.id}/join`, {
          method: "POST",
          headers: { Cookie: p2.cookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(`/api/tournaments/${created.id}/join`, {
          method: "POST",
          headers: { Cookie: p3.cookie },
        })
      ).status,
    ).toBe(200);

    // Start tournament -> 3 players in 4-slot bracket => p1 gets BYE directly to Finals
    const startRes = await app.request(`/api/tournaments/${created.id}/start`, {
      method: "POST",
      headers: { Cookie: p1.cookie },
    });
    expect(startRes.status).toBe(200);
    const started = (await startRes.json()) as TournamentDetail;
    expect(started.status).toBe("running");

    const byeMatch = started.matches.find((m) => m.status === "bye");
    expect(byeMatch?.winnerUserId).toBe(p1.userId);
    const readyMatch = assertPresent(
      started.matches.find((m) => m.roundNo === 1 && m.status === "ready"),
      "round 1 ready match",
    );

    // Launch linked online match for semifinal
    const launchRes = await app.request(
      `/api/tournaments/${created.id}/matches/${readyMatch.id}/start`,
      {
        method: "POST",
        headers: { Cookie: p2.cookie },
      },
    );
    expect(launchRes.status).toBe(200);
    const launched = (await launchRes.json()) as { matchId: string };

    // p3 surrenders -> p2 wins automatically via onMatchFinished hook!
    const leaveRes = await app.request(`/api/matches/${launched.matchId}/leave`, {
      method: "POST",
      headers: { Cookie: p3.cookie },
    });
    expect(leaveRes.status).toBe(200);

    const afterSemi = (await (
      await app.request(`/api/tournaments/${created.id}`)
    ).json()) as TournamentDetail;
    const finals = assertPresent(
      afterSemi.matches.find((m) => m.roundNo === 2),
      "finals match",
    );
    expect(finals.status).toBe("ready");
    expect([finals.playerAId, finals.playerBId].sort()).toEqual([p1.userId, p2.userId].sort());

    // 決勝は一度引き分ける。勝ち抜きでは、同じ組み合わせでもう一度戦える
    const startFinals = async () => {
      const res = await app.request(`/api/tournaments/${created.id}/matches/${finals.id}/start`, {
        method: "POST",
        headers: { Cookie: p1.cookie },
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as { matchId: string }).matchId;
    };
    const drawnMatchId = await startFinals();
    await tournamentService.handleLinkedMatchFinished(created.id, finals.id, null);
    const redo = (await tournamentService.getTournament(created.id)).matches.find(
      (m) => m.id === finals.id,
    );
    expect(redo?.status).toBe("ready");
    const finalMatchId = await startFinals();
    expect(finalMatchId).not.toBe(drawnMatchId);

    // p2 が降参し、p1 が優勝する
    await app.request(`/api/matches/${finalMatchId}/leave`, {
      method: "POST",
      headers: { Cookie: p2.cookie },
    });
    const finished = await tournamentService.getTournament(created.id);
    expect(finished.status).toBe("finished");
    expect(finished.participants.find((p) => p.userId === p1.userId)?.finalRank).toBe(1);
    expect(finished.participants.find((p) => p.userId === p2.userId)?.finalRank).toBe(2);
    expect(finished.participants.find((p) => p.userId === p3.userId)?.finalRank).toBe(3);

    // Check rankings for both "all" and current quarter season
    const allRes = (await (await app.request("/api/rankings?season=all")).json()) as {
      season: string;
      items: RankingEntry[];
    };
    expect(allRes.season).toBe("all");
    expect(allRes.items.length).toBe(3);
    expect(allRes.items[0]?.userId).toBe(p1.userId);
    expect(allRes.items[0]?.tournamentWins).toBe(1);

    const currentSeason = getCurrentSeason();
    const qRes = (await (await app.request(`/api/rankings?season=${currentSeason}`)).json()) as {
      season: string;
      items: RankingEntry[];
    };
    expect(qRes.items.find((r) => r.userId === p1.userId)?.tournamentWins).toBe(1);
    expect(signals.length).toBeGreaterThanOrEqual(4);
    unsub();
  });

  test("結果を記しそこねた試合や、記録の消えた試合からも、大会を続けられる", async () => {
    const { app, tournamentService, matchStore, tournamentRepository } = makeTournamentTestEnv();
    const p1 = await createRegisteredUser(app, "rec1", "一");
    const p2 = await createRegisteredUser(app, "rec2", "二");
    const post = async <T>(cookie: string, path: string, body: unknown = {}) => {
      const res = await app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
      expect(res.ok).toBe(true);
      return (await res.json()) as T;
    };
    const { id } = await post<TournamentDetail>(p1.cookie, "/api/tournaments", {
      name: "復旧杯",
      format: "single_elimination",
      maxParticipants: 2,
    });
    await post(p2.cookie, `/api/tournaments/${id}/join`);
    const started = await post<TournamentDetail>(p1.cookie, `/api/tournaments/${id}/start`);
    const final = assertPresent(started.matches[0], "final");
    const enter = (cookie: string) =>
      post<{ matchId: string; tournament: TournamentDetail }>(
        cookie,
        `/api/tournaments/${id}/matches/${final.id}/start`,
      );

    // 二人が同時に始めても、同じ対戦に入る
    const [a, b] = await Promise.all([enter(p1.cookie), enter(p2.cookie)]);
    expect(a.matchId).toBe(b.matchId);

    // 対戦の記録が消えていたら、新しく始め直す
    const getMatch = matchStore.getMatch.bind(matchStore);
    matchStore.getMatch = async (matchId) => (matchId === a.matchId ? null : getMatch(matchId));
    const restarted = await enter(p1.cookie);
    expect(restarted.matchId).not.toBe(a.matchId);

    // 終わったときの記録に失敗しても、もう一度入ろうとしたときに記される
    const updateMatch = tournamentRepository.updateMatch.bind(tournamentRepository);
    tournamentRepository.updateMatch = async () => {
      throw new Error("database is down");
    };
    await post(p2.cookie, `/api/matches/${restarted.matchId}/leave`);
    tournamentRepository.updateMatch = updateMatch;
    expect((await tournamentService.getTournament(id)).status).toBe("running");

    const recovered = await enter(p1.cookie);
    expect(recovered.tournament.status).toBe("finished");
    expect(recovered.tournament.matches[0]?.winnerUserId).toBe(p1.userId);
  });

  test("round robin generates pairwise matches, allows draws, and crowns champion", async () => {
    const { app, tournamentService } = makeTournamentTestEnv();
    const p1 = await createRegisteredUser(app, "rr1", "R1");
    const p2 = await createRegisteredUser(app, "rr2", "R2");
    const p3 = await createRegisteredUser(app, "rr3", "R3");

    const createRes = await app.request("/api/tournaments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: p1.cookie },
      body: JSON.stringify({
        name: "RR League",
        format: "round_robin",
        maxParticipants: 4,
      }),
    });
    const created = (await createRes.json()) as TournamentDetail;
    await app.request(`/api/tournaments/${created.id}/join`, {
      method: "POST",
      headers: { Cookie: p2.cookie },
    });
    await app.request(`/api/tournaments/${created.id}/join`, {
      method: "POST",
      headers: { Cookie: p3.cookie },
    });

    const startRes = await app.request(`/api/tournaments/${created.id}/start`, {
      method: "POST",
      headers: { Cookie: p1.cookie },
    });
    const started = (await startRes.json()) as TournamentDetail;
    // 3 players => 3 pairwise matches
    expect(started.matches.length).toBe(3);

    for (const m of started.matches) {
      const hasP1 = m.playerAId === p1.userId || m.playerBId === p1.userId;
      const winnerUserId = hasP1 ? p1.userId : null; // p1 wins all, p2 vs p3 draws
      await tournamentService.handleLinkedMatchFinished(created.id, m.id, winnerUserId);
    }

    const done = (await (
      await app.request(`/api/tournaments/${created.id}`)
    ).json()) as TournamentDetail;
    expect(done.status).toBe("finished");
    expect(done.participants.find((p) => p.userId === p1.userId)?.finalRank).toBe(1);
  });
});
