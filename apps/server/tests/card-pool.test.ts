import { describe, expect, test } from "bun:test";
import { IR_VERSION, OFFICIAL_CARDS, type SessionUser, VFX_TEMPLATES } from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import { SESSION_COOKIE_NAME } from "../src/modules/auth";
import { CardService, InMemoryCardRepository } from "../src/modules/card";
import { InMemoryMatchStore, MatchService } from "../src/modules/match";
import {
  createSilentLogger,
  extractCookiePair,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

const NEW_CARD = {
  name: "暁の短剣",
  description: "火属性の9ダメージ。",
  category: "weapon",
  element: "fire",
  costMp: 3,
  effectGraph: {
    irVersion: IR_VERSION,
    id: "dawn_dagger",
    nodes: [
      { id: "t", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "s", type: "target.select", params: { mode: "selected" } },
      {
        id: "d",
        type: "action.deal_damage",
        params: { amount: 9, element: "fire", kind: "flat" },
      },
    ],
    edges: [
      { from: "t", fromPort: "flow", to: "d", toPort: "flow" },
      { from: "s", fromPort: "target", to: "d", toPort: "target" },
    ],
  },
  vfxPreset: VFX_TEMPLATES.fire,
};

function setup() {
  const env = parseEnv(makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "true" }));
  const logger = createSilentLogger();
  const matchStore = new InMemoryMatchStore();
  const cardService = new CardService({ env, repository: new InMemoryCardRepository() });
  const matchService = new MatchService({ env, logger, store: matchStore });
  const app = createApp({
    env,
    logger,
    sessionStore: new InMemorySessionStore(),
    userRepository: new InMemoryUserRepository(),
    matchStore,
    matchService,
    cardService,
    health: { checkDb: async () => true, checkRedis: async () => true },
  });
  const post = (path: string, body: unknown, cookie = "", method = "POST") =>
    app.request(path, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  const cookieOf = (res: Response) => extractCookiePair(res, SESSION_COOKIE_NAME) ?? "";
  const poolOf = async (matchId: string) =>
    Object.values((await matchStore.getMatch(matchId))?.customCardSnapshot ?? {}).map(
      (card) => card.name,
    );
  return { app, matchService, post, cookieOf, poolOf };
}

const guest = (id: string): SessionUser =>
  ({ id, kind: "guest", displayName: id, role: "guest" }) as unknown as SessionUser;

describe("つくったカードは公式カードになる", () => {
  test("つくった直後から、別の人の練習・オンライン・大会の山札に入る", async () => {
    const { app, matchService, post, cookieOf, poolOf } = setup();
    const author = cookieOf(await post("/api/auth/dev-login", { sub: "a", displayName: "作者" }));
    const created = await post("/api/cards", NEW_CARD, author);
    expect(created.status).toBe(201);

    // 図鑑: ログインしていない人にも公式カードとして見える
    const list = (await (await app.request("/api/cards")).json()) as {
      cards: Array<{ name: string; isOfficial: boolean }>;
    };
    expect(list.cards.length).toBe(OFFICIAL_CARDS.length + 1);
    expect(list.cards.every((c) => c.isOfficial)).toBe(true);

    const practice = await matchService.startPracticeMatch(guest("g1"), {});
    expect(await poolOf(practice.view.matchId)).toEqual(["暁の短剣"]);

    for (const mode of ["online", "tournament"] as const) {
      const started = await matchService.startOnlineMatch({
        mode,
        players: ["g1", "g2"].map((id) => ({ id, name: id, isCpu: false })),
      });
      expect(await poolOf(started.matchId)).toEqual(["暁の短剣"]);
    }
  });

  test("山札から外すと次の対戦から消え、始まっている対戦は変わらない", async () => {
    const { matchService, post, cookieOf, poolOf } = setup();
    const author = cookieOf(await post("/api/auth/dev-login", { sub: "a", displayName: "作者" }));
    const { card } = (await (await post("/api/cards", NEW_CARD, author)).json()) as {
      card: { id: string };
    };
    const before = await matchService.startPracticeMatch(guest("g"), {});
    const out = await post(`/api/cards/${card.id}`, { status: "draft" }, author, "PATCH");
    expect(out.status).toBe(200);

    const after = await matchService.startPracticeMatch(guest("g"), {});
    expect(await poolOf(before.view.matchId)).toEqual(["暁の短剣"]);
    expect(await poolOf(after.view.matchId)).toEqual([]);
  });

  test("削除できるのは作者だけで、始まっている対戦は変わらない", async () => {
    const { app, matchService, post, cookieOf, poolOf } = setup();
    const author = cookieOf(await post("/api/auth/dev-login", { sub: "a", displayName: "作者" }));
    const other = cookieOf(await post("/api/auth/dev-login", { sub: "b", displayName: "ほか" }));
    const { card } = (await (await post("/api/cards", NEW_CARD, author)).json()) as {
      card: { id: string };
    };
    const remove = async (id: string, cookie = "") =>
      (await app.request(`/api/cards/${id}`, { method: "DELETE", headers: { Cookie: cookie } }))
        .status;
    const before = await matchService.startPracticeMatch(guest("g"), {});

    expect(await remove(card.id)).toBe(401);
    expect(await remove(card.id, other)).toBe(403);
    expect(await remove(OFFICIAL_CARDS[0]?.id ?? "", author)).toBe(403);
    expect((await app.request(`/api/cards/${card.id}`)).status).toBe(200);

    expect(await remove(card.id, author)).toBe(200);
    expect((await app.request(`/api/cards/${card.id}`)).status).toBe(404);
    expect(await remove(card.id, author)).toBe(404);
    expect((await post(`/api/cards/${card.id}`, { name: "幻" }, author, "PATCH")).status).toBe(404);

    const after = await matchService.startPracticeMatch(guest("g"), {});
    expect(await poolOf(before.view.matchId)).toEqual(["暁の短剣"]);
    expect(await poolOf(after.view.matchId)).toEqual([]);
  });

  test("カードを読めないときも、同梱のカードで対戦を始められる", async () => {
    const { matchService, poolOf } = setup();
    matchService.setCreatedCardLoader(async () => {
      throw new Error("db down");
    });
    const { view } = await matchService.startPracticeMatch(guest("g"), {});
    expect(await poolOf(view.matchId)).toEqual([]);
  });
});
