import {
  type ApiError,
  aiChatMessageSchema,
  cardCategorySchema,
  elementSchema,
} from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Logger } from "../../infra/logger";
import { type AuthEnv, requireRegistered } from "../auth";
import type { AiService, CurrentCardContext } from "./service";

const aiChatRequestSchema = z.object({
  messages: z.array(aiChatMessageSchema).min(1).max(40),
  currentCard: z
    .object({
      id: z.string().min(1).optional(),
      name: z.string().optional(),
      description: z.string().optional(),
      category: cardCategorySchema.optional(),
      element: elementSchema.optional(),
      costMp: z.number().int().min(0).optional(),
      costGold: z.number().int().min(0).optional(),
      drawWeight: z.number().int().min(1).max(100).optional(),
      effectGraph: z.unknown().optional(),
      vfxPreset: z.unknown().optional(),
    })
    .optional(),
});

function apiError(code: string, message: string, details?: unknown): ApiError {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}

export function createAiRoutes(aiService: AiService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.post("/chat", requireRegistered, async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = aiChatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid AI chat request", parsed.error.flatten()),
        400,
      );
    }

    const rate = await aiService.checkRateLimit(user.id);
    if (!rate.allowed) {
      logger.warn("AI rate limit exceeded", { userId: user.id });
      const retryAfter = Math.max(1, rate.resetAtSec - Math.floor(Date.now() / 1000));
      return c.json(
        apiError("RATE_LIMITED", "AI rate limit exceeded. Please wait a moment."),
        429,
        {
          "Retry-After": String(retryAfter),
          "X-RateLimit-Remaining": "0",
        },
      );
    }

    const stream = aiService.createChatStream({
      userId: user.id,
      messages: parsed.data.messages,
      currentCard: parsed.data.currentCard as CurrentCardContext | undefined,
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    });
  });

  return router;
}
