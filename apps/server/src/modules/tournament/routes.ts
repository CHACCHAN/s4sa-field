import type { ApiError } from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type Logger, serializeError } from "../../infra/logger";
import { type AuthEnv, requireRegistered } from "../auth";
import { TournamentError, type TournamentService } from "./service";

const createTournamentSchema = z.object({
  name: z.string().trim().min(1).max(64),
  format: z.enum(["single_elimination", "round_robin"]).default("single_elimination"),
  maxParticipants: z.number().int().min(2).max(32).default(8),
  rulesetId: z.string().min(1).optional(),
});

const reportResultSchema = z.object({
  winnerUserId: z.string().min(1).nullable(),
});

function apiError(code: string, message: string, details?: unknown): ApiError {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}

export function createTournamentRoutes(tournamentService: TournamentService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  // Public / guest read-only
  router.get("/", async (c) => {
    try {
      const items = await tournamentService.listTournaments();
      return c.json({ items }, 200);
    } catch (err) {
      logger.error("Failed to list tournaments", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to list tournaments"), 500);
    }
  });

  router.get("/:id", async (c) => {
    const id = c.req.param("id");
    try {
      const detail = await tournamentService.getTournament(id);
      return c.json(detail, 200);
    } catch (err) {
      if (err instanceof TournamentError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to get tournament", { id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to get tournament"), 500);
    }
  });

  // Authentik registered users only
  router.post("/", requireRegistered, async (c) => {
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

    const parsed = createTournamentSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid tournament creation request", parsed.error.flatten()),
        400,
      );
    }

    try {
      const created = await tournamentService.createTournament(user, parsed.data);
      return c.json(created, 201);
    } catch (err) {
      if (err instanceof TournamentError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to create tournament", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to create tournament"), 500);
    }
  });

  router.post("/:id/join", requireRegistered, async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const id = c.req.param("id");
    try {
      const updated = await tournamentService.joinTournament(user, id);
      return c.json(updated, 200);
    } catch (err) {
      if (err instanceof TournamentError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to join tournament", { id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to join tournament"), 500);
    }
  });

  router.post("/:id/start", requireRegistered, async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const id = c.req.param("id");
    try {
      const updated = await tournamentService.startTournament(user, id);
      return c.json(updated, 200);
    } catch (err) {
      if (err instanceof TournamentError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to start tournament", { id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to start tournament"), 500);
    }
  });

  router.post("/:id/matches/:tmId/start", requireRegistered, async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const id = c.req.param("id");
    const tmId = c.req.param("tmId");
    try {
      const result = await tournamentService.startTournamentMatch(user, id, tmId);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof TournamentError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to start tournament match", { id, tmId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to start tournament match"), 500);
    }
  });

  router.post("/:id/matches/:tmId/report", requireRegistered, async (c) => {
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

    const parsed = reportResultSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid match report request", parsed.error.flatten()),
        400,
      );
    }

    const id = c.req.param("id");
    const tmId = c.req.param("tmId");
    try {
      const updated = await tournamentService.reportMatchResult(
        user,
        id,
        tmId,
        parsed.data.winnerUserId,
      );
      return c.json(updated, 200);
    } catch (err) {
      if (err instanceof TournamentError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to report tournament match", { id, tmId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to report tournament match"), 500);
    }
  });

  return router;
}

export function createRankingRoutes(tournamentService: TournamentService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.get("/", async (c) => {
    const season = c.req.query("season") ?? "all";
    try {
      const items = await tournamentService.listRankings(season);
      return c.json({ season, items }, 200);
    } catch (err) {
      logger.error("Failed to list rankings", { season, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to list rankings"), 500);
    }
  });

  return router;
}
