import {
  type ApiError,
  cardCategorySchema,
  elementSchema,
  simulateCardRequestSchema,
} from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type Logger, serializeError } from "../../infra/logger";
import { type AuthEnv, requireRegistered } from "../auth";
import { EditorError, type EditorService } from "./service";

const validateBodySchema = z.object({
  effectGraph: z.unknown(),
  vfxPreset: z.unknown().optional(),
});

const evaluateBalanceBodySchema = z.object({
  effectGraph: z.unknown(),
  costMp: z.number().int().min(0).max(99).optional(),
  price: z.number().int().min(1).max(99).optional(),
  drawWeight: z.number().int().min(1).max(100).optional(),
  category: cardCategorySchema.optional(),
  element: elementSchema.optional(),
});

function apiError(code: string, message: string, details?: unknown): ApiError {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}

export function createEditorRoutes(editorService: EditorService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.use("*", requireRegistered);

  router.get("/catalog", (c) => {
    return c.json(editorService.getCatalog(), 200);
  });

  router.post("/validate", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = validateBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid validate request payload", parsed.error.flatten()),
        400,
      );
    }

    const result = editorService.validateAssets(parsed.data);
    return c.json(result, 200);
  });

  router.post("/evaluate-balance", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = evaluateBalanceBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError(
          "VALIDATION_ERROR",
          "Invalid evaluate-balance request payload",
          parsed.error.flatten(),
        ),
        400,
      );
    }

    const report = editorService.evaluateBalance(parsed.data);
    return c.json(report, 200);
  });

  router.post("/simulate", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = simulateCardRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid simulate request payload", parsed.error.flatten()),
        400,
      );
    }

    try {
      const result = editorService.simulate(parsed.data);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof EditorError) {
        return c.json(apiError(err.code, err.message, err.details), err.status);
      }
      logger.error("Failed to simulate card", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to simulate card"), 500);
    }
  });

  return router;
}
