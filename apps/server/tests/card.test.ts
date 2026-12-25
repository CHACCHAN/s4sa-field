import { describe, expect, it } from "bun:test";
import { type EffectGraphV1, IR_VERSION, OFFICIAL_CARDS, VFX_TEMPLATES } from "@s4sa-field/shared";
import { Hono } from "hono";
import { parseEnv } from "../src/config/env";
import {
  type AuthEnv,
  AuthService,
  createAttachSessionMiddleware,
  SESSION_COOKIE_NAME,
  signCookieValue,
} from "../src/modules/auth";
import { CardService, createCardRoutes, InMemoryCardRepository } from "../src/modules/card";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

function validFireGraph(amount = 10): EffectGraphV1 {
  return {
    irVersion: IR_VERSION,
    id: "test_fire_graph",
    nodes: [
      { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "sel", type: "target.select", params: { mode: "selected" } },
      {
        id: "dmg",
        type: "action.deal_damage",
        params: { amount, element: "fire", kind: "flat" },
      },
      { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
      { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

function cyclicGraph(): EffectGraphV1 {
  return {
    irVersion: IR_VERSION,
    id: "cyclic_graph",
    nodes: [
      { id: "a", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "b", type: "action.heal", params: { amount: 5, kind: "flat" } },
    ],
    edges: [
      { from: "a", fromPort: "flow", to: "b", toPort: "flow" },
      { from: "b", fromPort: "flow", to: "a", toPort: "flow" },
    ],
  };
}

async function setupCardTestApp() {
  const env = parseEnv(
    makeBaseRawEnv({ AUTH_DEV_MOCK_ENABLED: "true", AI_DEV_MOCK_ENABLED: "true" }),
  );
  const logger = createSilentLogger();
  const sessionStore = new InMemorySessionStore();
  const userRepo = new InMemoryUserRepository();
  const authService = new AuthService({
    env,
    sessionStore,
    userRepository: userRepo,
    logger,
  });
  const cardRepo = new InMemoryCardRepository();
  const cardService = new CardService({ env, repository: cardRepo });

  const app = new Hono<AuthEnv>();
  app.use("/api/*", createAttachSessionMiddleware(env, authService));
  app.route("/api/cards", createCardRoutes(cardService, logger));

  const createAuthCookie = async (
    sub: string,
    name: string,
    role: "player" | "admin" = "player",
  ) => {
    const user = await userRepo.upsertByAuthentikSub({ authentikSub: sub, displayName: name });
    if (role === "admin") {
      userRepo.byId.set(user.id, { ...user, role: "admin" });
      userRepo.bySub.set(user.authentikSub, { ...user, role: "admin" });
    }
    const sid = `auth-${sub}`;
    await sessionStore.setAuthSession(
      {
        id: sid,
        kind: "registered",
        userId: user.id,
        authentikSub: user.authentikSub,
        displayName: user.displayName,
        avatarAssetId: user.avatarAssetId,
        role,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
      3600,
    );
    return {
      userId: user.id,
      cookie: `${SESSION_COOKIE_NAME}=${signCookieValue(`a:${sid}`, env.SESSION_SIGNING_SECRET)}`,
    };
  };

  const createGuestCookie = async (name: string) => {
    const gid = `guest-${name}`;
    await sessionStore.setGuestSession(
      {
        id: gid,
        kind: "guest",
        displayName: name,
        role: "guest",
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
      3600,
    );
    return `${SESSION_COOKIE_NAME}=${signCookieValue(`g:${gid}`, env.SESSION_SIGNING_SECRET)}`;
  };

  return { app, cardService, cardRepo, createAuthCookie, createGuestCookie };
}

describe("card module", () => {
  it("lets a copied card keep the picture of the standard card it came from", async () => {
    const { app, cardService, createAuthCookie } = await setupCardTestApp();
    const { cookie } = await createAuthCookie("painter", "絵師");
    const [source] = OFFICIAL_CARDS;
    const send = (method: string, path: string, body: object) =>
      app.request(`/api/cards${path}`, {
        method,
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    const base = {
      name: "写しの剣",
      category: "weapon",
      element: "fire",
      effectGraph: validFireGraph(8),
      vfxPreset: VFX_TEMPLATES.fire,
    };

    const res = await send("POST", "", { ...base, imageCardId: source?.id });
    expect(res.status).toBe(201);
    const { card } = (await res.json()) as { card: { id: string; imageCardId: string | null } };
    expect(card.imageCardId).toBe(source?.id as string);
    const inMatch = (await cardService.getCardsForMatch()).find(({ id }) => id === card.id);
    expect(inMatch?.imageCardId).toBe(source?.id as string);

    // ほかを直しただけでは絵は変わらず、外せば無くなる
    const renamed = await send("PATCH", `/${card.id}`, { name: "写しの大剣" });
    expect(((await renamed.json()) as { card: typeof card }).card.imageCardId).toBe(
      source?.id as string,
    );
    const cleared = await send("PATCH", `/${card.id}`, { imageCardId: null });
    expect(((await cleared.json()) as { card: typeof card }).card.imageCardId).toBeNull();

    const unknown = await send("POST", "", { ...base, imageCardId: "card_nowhere" });
    expect(unknown.status).toBe(400);
  });

  it("enforces RBAC on create and update", async () => {
    const { app, createGuestCookie } = await setupCardTestApp();
    const guestCookie = await createGuestCookie("visitor");

    const unauthRes = await app.request("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "テスト剣",
        category: "weapon",
        element: "fire",
        effectGraph: validFireGraph(),
        vfxPreset: VFX_TEMPLATES.fire,
      }),
    });
    expect(unauthRes.status).toBe(401);

    const guestRes = await app.request("/api/cards", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: guestCookie,
      },
      body: JSON.stringify({
        name: "テスト剣",
        category: "weapon",
        element: "fire",
        effectGraph: validFireGraph(),
        vfxPreset: VFX_TEMPLATES.fire,
      }),
    });
    expect(guestRes.status).toBe(403);
  });

  it("rejects cyclic IR, invalid VFX, and balance violations with 400 and details", async () => {
    const { app, createAuthCookie } = await setupCardTestApp();
    const owner = await createAuthCookie("u-owner", "Owner");

    const cyclicRes = await app.request("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({
        name: "ループ剣",
        category: "weapon",
        element: "none",
        effectGraph: cyclicGraph(),
        vfxPreset: VFX_TEMPLATES.none,
      }),
    });
    expect(cyclicRes.status).toBe(400);
    const cyclicBody = (await cyclicRes.json()) as {
      error: { code: string; details?: { errors?: Array<{ code: string }> } };
    };
    expect(cyclicBody.error.code).toBe("INVALID_EFFECT_GRAPH");
    expect(cyclicBody.error.details?.errors?.[0]?.code).toBe("CYCLE_DETECTED");

    const badVfxRes = await app.request("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({
        name: "不正VFX剣",
        category: "weapon",
        element: "fire",
        effectGraph: validFireGraph(),
        vfxPreset: { vfxVersion: 1, durationMs: 99999, screenShake: 2, layers: [] },
      }),
    });
    expect(badVfxRes.status).toBe(400);
    const badVfxBody = (await badVfxRes.json()) as { error: { code: string } };
    expect(badVfxBody.error.code).toBe("INVALID_VFX_PRESET");

    const unbalancedExceptionGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "unbalanced_kill",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        { id: "ch", type: "cond.chance", params: { probability: 0.5 } },
        { id: "kill", type: "action.instant_defeat", params: { bypassDefense: false } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "ch", toPort: "flow" },
        { from: "ch", fromPort: "true", to: "kill", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "kill", toPort: "target" },
      ],
    };
    const balanceRes = await app.request("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({
        name: "チート即死剣",
        category: "weapon",
        element: "dark",
        costMp: 1,
        effectGraph: unbalancedExceptionGraph,
        vfxPreset: VFX_TEMPLATES.exception,
      }),
    });
    expect(balanceRes.status).toBe(400);
    const balanceBody = (await balanceRes.json()) as {
      error: { code: string; details?: { violations?: Array<{ code: string }> } };
    };
    expect(balanceBody.error.code).toBe("BALANCE_CONSTRAINT_VIOLATION");
    expect(balanceBody.error.details?.violations?.map(({ code }) => code)).toContain("TOO_STRONG");
  });

  it("manages immutable revisions, ownership, draft visibility, and getCardsForMatch", async () => {
    const { app, cardService, createAuthCookie } = await setupCardTestApp();
    const owner = await createAuthCookie("u-owner-2", "Alice");
    const other = await createAuthCookie("u-other-2", "Bob");
    const admin = await createAuthCookie("u-admin-2", "Admin", "admin");

    // Create draft
    const createRes = await app.request("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({
        name: "試作ファイア",
        description: "初版",
        category: "weapon",
        element: "fire",
        costMp: 3,
        status: "draft",
        effectGraph: validFireGraph(10),
        vfxPreset: VFX_TEMPLATES.fire,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      card: { id: string; revisionNo: number; currentRevisionId: string; status: string };
      revision: { revisionNo: number };
    };
    expect(created.card.revisionNo).toBe(1);
    const cardId = created.card.id;
    const rev1Id = created.card.currentRevisionId;

    // Visibility: owner sees draft, other does NOT see draft
    const ownerList = (await (
      await app.request("/api/cards", { headers: { Cookie: owner.cookie } })
    ).json()) as { cards: Array<{ id: string }> };
    expect(ownerList.cards.length).toBeGreaterThan(OFFICIAL_CARDS.length);
    expect(ownerList.cards.some((c) => c.id === cardId)).toBe(true);

    const otherList = (await (
      await app.request("/api/cards", { headers: { Cookie: other.cookie } })
    ).json()) as { cards: Array<{ id: string }> };
    expect(otherList.cards.some((c) => c.id === cardId)).toBe(false);

    // Other cannot GET or PATCH draft
    expect(
      (await app.request(`/api/cards/${cardId}`, { headers: { Cookie: other.cookie } })).status,
    ).toBe(403);
    expect(
      (
        await app.request(`/api/cards/${cardId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: other.cookie },
          body: JSON.stringify({ name: "奪取" }),
        })
      ).status,
    ).toBe(403);

    // 山札の外にあるカードは、作者の対戦にも入らない
    expect(await cardService.getCardsForMatch()).toEqual([]);

    // Owner updates -> revision 2 & publish
    const patchRes = await app.request(`/api/cards/${cardId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({
        name: "改・試作ファイア",
        status: "published",
        effectGraph: validFireGraph(14),
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      card: { revisionNo: number; currentRevisionId: string; status: string };
    };
    expect(patched.card.revisionNo).toBe(2);
    expect(patched.card.currentRevisionId).not.toBe(rev1Id);
    expect(patched.card.status).toBe("published");

    // Admin updates -> revision 3
    const adminPatchRes = await app.request(`/api/cards/${cardId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ description: "管理者調整版" }),
    });
    expect(adminPatchRes.status).toBe(200);

    // Revisions history has 3 immutable entries [3, 2, 1]
    const revsRes = await app.request(`/api/cards/${cardId}/revisions`, {
      headers: { Cookie: other.cookie },
    });
    expect(revsRes.status).toBe(200);
    const revsBody = (await revsRes.json()) as {
      revisions: Array<{ revisionNo: number; id: string }>;
    };
    expect(revsBody.revisions.map((r) => r.revisionNo)).toEqual([3, 2, 1]);

    // 公開したカードは誰の対戦にも入る
    const otherMatchCards = await cardService.getCardsForMatch();
    expect(otherMatchCards.length).toBe(1);
    expect(otherMatchCards[0]?.name).toBe("改・試作ファイア");
    expect(otherMatchCards[0]?.isAttack).toBe(true);

    // Official card cannot be modified
    const officialPatch = await app.request(`/api/cards/${OFFICIAL_CARDS[0]?.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ name: "改変" }),
    });
    expect(officialPatch.status).toBe(403);
  });
});
