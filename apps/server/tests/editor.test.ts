import { describe, expect, it } from "bun:test";
import {
  type EffectGraphV1,
  IR_VERSION,
  simulateCardResponseSchema,
  VFX_TEMPLATES,
} from "@s4sa-field/shared";
import { Hono } from "hono";
import { parseEnv } from "../src/config/env";
import {
  type AuthEnv,
  AuthService,
  createAttachSessionMiddleware,
  SESSION_COOKIE_NAME,
  signCookieValue,
} from "../src/modules/auth";
import { createEditorRoutes, EditorService } from "../src/modules/editor";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

const SAMPLE_GRAPH: EffectGraphV1 = {
  irVersion: IR_VERSION,
  id: "editor_test_blade",
  nodes: [
    { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
    { id: "sel", type: "target.select", params: { mode: "selected" } },
    {
      id: "dmg",
      type: "action.deal_damage",
      params: { amount: 12, element: "fire", kind: "flat" },
    },
    { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
  ],
  edges: [
    { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
    { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
    { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
  ],
};

async function setupEditorTestApp() {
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
  const editorService = new EditorService({ env });

  const app = new Hono<AuthEnv>();
  app.use("/api/*", createAttachSessionMiddleware(env, authService));
  app.route("/api/editor", createEditorRoutes(editorService, logger));

  const user = await userRepo.upsertByAuthentikSub({
    authentikSub: "editor-user",
    displayName: "Creator",
  });
  await sessionStore.setAuthSession(
    {
      id: "auth-editor",
      kind: "registered",
      userId: user.id,
      authentikSub: user.authentikSub,
      displayName: user.displayName,
      avatarAssetId: user.avatarAssetId,
      role: user.role,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    },
    3600,
  );
  const authCookie = `${SESSION_COOKIE_NAME}=${signCookieValue("a:auth-editor", env.SESSION_SIGNING_SECRET)}`;

  await sessionStore.setGuestSession(
    {
      id: "guest-editor",
      kind: "guest",
      displayName: "Guest",
      role: "guest",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    },
    3600,
  );
  const guestCookie = `${SESSION_COOKIE_NAME}=${signCookieValue("g:guest-editor", env.SESSION_SIGNING_SECRET)}`;

  return { app, authCookie, guestCookie };
}

describe("editor module", () => {
  it("requires registered Authentik user on all endpoints", async () => {
    const { app, guestCookie } = await setupEditorTestApp();

    expect((await app.request("/api/editor/catalog")).status).toBe(401);
    expect(
      (await app.request("/api/editor/catalog", { headers: { Cookie: guestCookie } })).status,
    ).toBe(403);
    expect(
      (
        await app.request("/api/editor/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: guestCookie },
          body: JSON.stringify({ effectGraph: SAMPLE_GRAPH }),
        })
      ).status,
    ).toBe(403);
  });

  it("returns catalog with nodes, hooks, templates, statuses, and balance config", async () => {
    const { app, authCookie } = await setupEditorTestApp();
    const res = await app.request("/api/editor/catalog", {
      headers: { Cookie: authCookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.irVersion).toBe(1);
    expect(body.vfxVersion).toBe(1);
    expect(Array.isArray(body.eventHooks)).toBe(true);
    expect(Array.isArray(body.nodeCatalog)).toBe(true);
    expect(Array.isArray(body.vfxEmitters)).toBe(true);
    expect(typeof body.vfxTemplates).toBe("object");
    expect(Array.isArray(body.officialStatuses)).toBe(true);
    expect(typeof body.balance).toBe("object");
  });

  it("validates IR and VFX preset including cycle detection", async () => {
    const { app, authCookie } = await setupEditorTestApp();

    const okRes = await app.request("/api/editor/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify({ effectGraph: SAMPLE_GRAPH, vfxPreset: VFX_TEMPLATES.fire }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      valid: boolean;
      ir: { ok: boolean };
      vfx: { ok: boolean };
    };
    expect(okBody.valid).toBe(true);
    expect(okBody.ir.ok).toBe(true);
    expect(okBody.vfx.ok).toBe(true);

    const cyclicRes = await app.request("/api/editor/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify({
        effectGraph: {
          irVersion: 1,
          id: "cyc",
          nodes: [
            { id: "n1", type: "trigger.on_event", params: { event: "action.declared" } },
            { id: "n2", type: "action.heal", params: { amount: 2, kind: "flat" } },
          ],
          edges: [
            { from: "n1", fromPort: "flow", to: "n2", toPort: "flow" },
            { from: "n2", fromPort: "flow", to: "n1", toPort: "flow" },
          ],
        },
      }),
    });
    expect(cyclicRes.status).toBe(200);
    const cyclicBody = (await cyclicRes.json()) as {
      valid: boolean;
      ir: { ok: boolean; errors: Array<{ code: string }> };
    };
    expect(cyclicBody.valid).toBe(false);
    expect(cyclicBody.ir.ok).toBe(false);
    expect(cyclicBody.ir.errors[0]?.code).toBe("CYCLE_DETECTED");
  });

  it("evaluates balance and runs deterministic simulations", async () => {
    const { app, authCookie } = await setupEditorTestApp();

    const balRes = await app.request("/api/editor/evaluate-balance", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify({
        effectGraph: SAMPLE_GRAPH,
        costMp: 3,
        costGold: 0,
        category: "weapon",
      }),
    });
    expect(balRes.status).toBe(200);
    const bal = (await balRes.json()) as { tier: string; valid: boolean; netPower: number };
    expect(bal.tier).toBe("standard");
    expect(bal.valid).toBe(true);
    expect(bal.netPower).toBe(12);

    const payload = {
      candidateCard: {
        id: "cand-1",
        name: "テスト炎剣",
        description: "火属性12ダメージ",
        category: "weapon",
        element: "fire",
        costMp: 3,
        costGold: 0,
        effectGraph: SAMPLE_GRAPH,
        vfxPreset: VFX_TEMPLATES.fire,
      },
      mode: "1v1",
      trials: 12,
      seed: 1234,
    };

    const simRes1 = await app.request("/api/editor/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify(payload),
    });
    const simRes2 = await app.request("/api/editor/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify(payload),
    });
    expect(simRes1.status).toBe(200);
    expect(simRes2.status).toBe(200);

    const sim1 = simulateCardResponseSchema.parse(await simRes1.json());
    const sim2 = simulateCardResponseSchema.parse(await simRes2.json());
    expect(sim1).toEqual(sim2);
    expect(sim1.trials).toBe(12);
    expect(sim1.mode).toBe("1v1");
  });
});
