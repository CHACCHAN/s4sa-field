import { type ApiError, MAX_STACK_CARDS } from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type Logger, serializeError } from "../../infra/logger";
import { type AuthEnv, requireSession } from "../auth";
import { MatchError, type MatchService } from "./service";

const startPracticeSchema = z
  .object({
    playerCount: z.union([z.literal(2), z.literal(4)]).optional(),
    cpuProfile: z.enum(["balanced", "aggressive", "tactical"]).optional(),
    allowExceptionCards: z.boolean().optional(),
    seed: z.number().int().nonnegative().optional(),
  })
  .optional();

/** 重ねて出すカード。最初の 1 枚は cardIndex で受け取る */
const extraCardIndexesSchema = z
  .array(z.number().int().nonnegative())
  .max(MAX_STACK_CARDS - 1)
  .optional();

const actionCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("play_card"),
    cardIndex: z.number().int().nonnegative(),
    extraCardIndexes: extraCardIndexesSchema,
    targetPlayerId: z.string().min(1).optional(),
  }),
  z.object({
    type: z.literal("pray"),
  }),
  z.object({
    type: z.literal("exchange"),
    direction: z.enum(["mp_to_gold", "gold_to_mp"]),
    amount: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("surrender"),
  }),
]);

const submitActionSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  command: actionCommandSchema,
});

const submitDefenseSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  cardIndex: z.number().int().nonnegative().optional(),
  extraCardIndexes: extraCardIndexesSchema,
});

function apiError(code: string, message: string, details?: unknown): ApiError {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}

async function readOptionalJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim().length === 0) {
    return undefined;
  }
  return JSON.parse(text) as unknown;
}

export function createMatchRoutes(matchService: MatchService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.use("*", requireSession);

  router.post("/practice", async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await readOptionalJson(c.req.raw);
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = startPracticeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid practice match options", parsed.error.flatten()),
        400,
      );
    }

    try {
      const response = await matchService.startPracticeMatch(user, parsed.data ?? {});
      return c.json(response, 201);
    } catch (err) {
      if (err instanceof MatchError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to start practice match", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to start practice match"), 500);
    }
  });

  router.get("/:matchId/state", async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const matchId = c.req.param("matchId");
    const sinceRaw = c.req.query("sinceEventSeq");
    const sinceEventSeq = sinceRaw ? Number.parseInt(sinceRaw, 10) : 0;
    if (!Number.isFinite(sinceEventSeq) || sinceEventSeq < 0) {
      return c.json(
        apiError("VALIDATION_ERROR", "sinceEventSeq must be a non-negative integer"),
        400,
      );
    }

    try {
      const response = await matchService.getMatchState(user.id, matchId, sinceEventSeq);
      return c.json(response, 200);
    } catch (err) {
      if (err instanceof MatchError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to fetch match state", { matchId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to fetch match state"), 500);
    }
  });

  router.post("/:matchId/actions", async (c) => {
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

    const parsed = submitActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid action request", parsed.error.flatten()),
        400,
      );
    }

    const matchId = c.req.param("matchId");
    const idempotencyKey = c.req.header("Idempotency-Key")?.trim() || undefined;

    try {
      const response = await matchService.submitAction(
        user.id,
        matchId,
        idempotencyKey,
        parsed.data.expectedVersion,
        parsed.data.command,
      );
      return c.json(response, 200);
    } catch (err) {
      if (err instanceof MatchError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to process match action", { matchId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to process match action"), 500);
    }
  });

  router.post("/:matchId/defenses", async (c) => {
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

    const parsed = submitDefenseSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid defense request", parsed.error.flatten()),
        400,
      );
    }

    const matchId = c.req.param("matchId");
    const idempotencyKey = c.req.header("Idempotency-Key")?.trim() || undefined;

    try {
      const response = await matchService.submitDefense(
        user.id,
        matchId,
        idempotencyKey,
        parsed.data.expectedVersion,
        parsed.data.cardIndex,
        parsed.data.extraCardIndexes,
      );
      return c.json(response, 200);
    } catch (err) {
      if (err instanceof MatchError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to process match defense", { matchId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to process match defense"), 500);
    }
  });

  router.post("/:matchId/leave", async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const matchId = c.req.param("matchId");
    try {
      const response = await matchService.leaveMatch(user.id, matchId);
      return c.json(response, 200);
    } catch (err) {
      if (err instanceof MatchError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to leave match", { matchId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to leave match"), 500);
    }
  });

  return router;
}
