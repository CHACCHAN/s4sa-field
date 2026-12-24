import { describe, expect, it } from "bun:test";
import { type AiSseEvent, aiSseEventSchema } from "@s4sa-field/shared";
import { Hono } from "hono";
import { parseEnv } from "../src/config/env";
import { AiService, createAiRoutes, InMemoryAiRateLimiter } from "../src/modules/ai";
import {
  type AuthEnv,
  AuthService,
  createAttachSessionMiddleware,
  SESSION_COOKIE_NAME,
  signCookieValue,
} from "../src/modules/auth";
import { EditorService } from "../src/modules/editor";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

function parseSseEvents(raw: string): AiSseEvent[] {
  const events: AiSseEvent[] = [];
  const blocks = raw.split("\n\n");
  for (const block of blocks) {
    const line = block.split("\n").find((entry) => entry.startsWith("data: "));
    if (!line) continue;
    const json = JSON.parse(line.slice("data: ".length)) as unknown;
    events.push(aiSseEventSchema.parse(json));
  }
  return events;
}

async function setupAiTestApp(envOverrides: Record<string, string> = {}, fetchFn?: typeof fetch) {
  const env = parseEnv(
    makeBaseRawEnv({
      AUTH_DEV_MOCK_ENABLED: "true",
      AI_DEV_MOCK_ENABLED: "true",
      AI_RATE_LIMIT_PER_MIN: "5",
      ...envOverrides,
    }),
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
  const rateLimiter = new InMemoryAiRateLimiter();
  const aiService = new AiService({
    env,
    editorService,
    rateLimiter,
    logger,
    fetchFn,
  });

  const app = new Hono<AuthEnv>();
  app.use("/api/*", createAttachSessionMiddleware(env, authService));
  app.route("/api/ai", createAiRoutes(aiService, logger));

  const user = await userRepo.upsertByAuthentikSub({
    authentikSub: "ai-user",
    displayName: "Designer",
  });
  await sessionStore.setAuthSession(
    {
      id: "auth-ai",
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
  const authCookie = `${SESSION_COOKIE_NAME}=${signCookieValue("a:auth-ai", env.SESSION_SIGNING_SECRET)}`;

  await sessionStore.setGuestSession(
    {
      id: "guest-ai",
      kind: "guest",
      displayName: "Guest",
      role: "guest",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    },
    3600,
  );
  const guestCookie = `${SESSION_COOKIE_NAME}=${signCookieValue("g:guest-ai", env.SESSION_SIGNING_SECRET)}`;

  return { app, authCookie, guestCookie };
}

describe("ai module", () => {
  it("enforces registered-only RBAC on POST /api/ai/chat", async () => {
    const { app, guestCookie } = await setupAiTestApp();
    const payload = JSON.stringify({
      messages: [{ role: "user", content: "火属性の武器を作って" }],
    });

    expect(
      (
        await app.request("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await app.request("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: guestCookie },
          body: payload,
        })
      ).status,
    ).toBe(403);
  });

  it("streams SSE events using all 4 real tools in dev mock mode", async () => {
    const { app, authCookie } = await setupAiTestApp();

    const res = await app.request("/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify({
        messages: [{ role: "user", content: "めったに当たらない即死のカードを作って" }],
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const raw = await res.text();
    const events = parseSseEvents(raw);

    const toolCalls = events.filter((e) => e.type === "tool_call").map((e) => e.name);
    expect(toolCalls).toEqual([
      "get_editor_catalog",
      "evaluate_balance",
      "simulate_card",
      "propose_card_patch",
    ]);

    const proposalEvt = events.find((e) => e.type === "proposal");
    expect(proposalEvt).toBeDefined();
    if (proposalEvt && proposalEvt.type === "proposal") {
      expect(proposalEvt.proposal.costMp).toBe(8);
      const report = proposalEvt.balanceReport as { tier: string; valid: boolean };
      expect(report.tier).toBe("exception");
      expect(report.valid).toBe(true);
      expect(proposalEvt.simulation?.trials).toBe(30);
    }

    expect(events.some((e) => e.type === "token")).toBe(true);
    expect(events[events.length - 1]?.type).toBe("done");
  });

  it("executes OpenAI-compatible LiteLLM tool calls when mock mode is disabled", async () => {
    let callCount = 0;
    const mockFetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "tc_1",
                      type: "function",
                      function: {
                        name: "get_editor_catalog",
                        arguments: "{}",
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: "カタログを確認しました。",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const { app, authCookie } = await setupAiTestApp({ AI_DEV_MOCK_ENABLED: "false" }, mockFetch);

    const res = await app.request("/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: authCookie },
      body: JSON.stringify({
        messages: [{ role: "user", content: "カタログを見せて" }],
      }),
    });
    expect(res.status).toBe(200);
    const events = parseSseEvents(await res.text());
    expect(callCount).toBe(2);
    expect(events.some((e) => e.type === "tool_call" && e.name === "get_editor_catalog")).toBe(
      true,
    );
    expect(events.some((e) => e.type === "tool_result" && e.name === "get_editor_catalog")).toBe(
      true,
    );
    expect(events.some((e) => e.type === "token" && e.text.includes("カタログ"))).toBe(true);
    expect(events[events.length - 1]?.type).toBe("done");
  });

  it("enforces per-user AI rate limit with 429 RATE_LIMITED", async () => {
    const { app, authCookie } = await setupAiTestApp({ AI_RATE_LIMIT_PER_MIN: "2" });
    const req = () =>
      app.request("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: authCookie },
        body: JSON.stringify({
          messages: [{ role: "user", content: "回復カードを作って" }],
        }),
      });

    expect((await req()).status).toBe(200);
    expect((await req()).status).toBe(200);
    const limited = await req();
    expect(limited.status).toBe(429);
    const body = (await limited.json()) as { error: { code: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
  });
});
