import { type ApiError, cardCategorySchema, elementSchema } from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type Logger, serializeError } from "../../infra/logger";
import { type AuthEnv, requireRegistered } from "../auth";
import { CardError, type CardService } from "./service";

const cardStatusInputSchema = z.enum(["draft", "published", "archived"]);

const createCardBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  category: cardCategorySchema,
  element: elementSchema.optional(),
  costMp: z.number().int().min(0).max(99).optional(),
  price: z.number().int().min(1).max(99).optional(),
  drawWeight: z.number().int().min(1).max(100).optional(),
  imageAssetId: z.string().uuid().nullable().optional(),
  imageCardId: z.string().max(80).nullable().optional(),
  status: cardStatusInputSchema.optional(),
  effectGraph: z.unknown(),
  vfxPreset: z.unknown(),
});

const updateCardBodySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  category: cardCategorySchema.optional(),
  element: elementSchema.optional(),
  costMp: z.number().int().min(0).max(99).optional(),
  price: z.number().int().min(1).max(99).optional(),
  drawWeight: z.number().int().min(1).max(100).optional(),
  imageAssetId: z.string().uuid().nullable().optional(),
  imageCardId: z.string().max(80).nullable().optional(),
  status: cardStatusInputSchema.optional(),
  effectGraph: z.unknown().optional(),
  vfxPreset: z.unknown().optional(),
});

function apiError(code: string, message: string, details?: unknown): ApiError {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}

export function createCardRoutes(cardService: CardService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.get("/", async (c) => {
    const viewer = c.get("user");
    try {
      const result = await cardService.listCards(viewer);
      return c.json(result, 200);
    } catch (err) {
      logger.error("Failed to list cards", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to list cards"), 500);
    }
  });

  router.get("/:id", async (c) => {
    const viewer = c.get("user");
    const id = c.req.param("id");
    try {
      const result = await cardService.getCard(id, viewer);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof CardError) {
        return c.json(apiError(err.code, err.message, err.details), err.status);
      }
      logger.error("Failed to get card", { cardId: id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to get card"), 500);
    }
  });

  router.get("/:id/revisions", async (c) => {
    const viewer = c.get("user");
    const id = c.req.param("id");
    try {
      const result = await cardService.getCardRevisions(id, viewer);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof CardError) {
        return c.json(apiError(err.code, err.message, err.details), err.status);
      }
      logger.error("Failed to get card revisions", { cardId: id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to get card revisions"), 500);
    }
  });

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

    const parsed = createCardBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid card payload", parsed.error.flatten()),
        400,
      );
    }

    try {
      const result = await cardService.createCard(user, parsed.data);
      return c.json(result, 201);
    } catch (err) {
      if (err instanceof CardError) {
        return c.json(apiError(err.code, err.message, err.details), err.status);
      }
      logger.error("Failed to create card", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to create card"), 500);
    }
  });

  router.patch("/:id", requireRegistered, async (c) => {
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

    const parsed = updateCardBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid card update payload", parsed.error.flatten()),
        400,
      );
    }

    const id = c.req.param("id");
    try {
      const result = await cardService.updateCard(user, id, parsed.data);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof CardError) {
        return c.json(apiError(err.code, err.message, err.details), err.status);
      }
      logger.error("Failed to update card", { cardId: id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to update card"), 500);
    }
  });

  router.delete("/:id", requireRegistered, async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const id = c.req.param("id");
    try {
      await cardService.deleteCard(user, id);
      return c.json({ ok: true }, 200);
    } catch (err) {
      if (err instanceof CardError) {
        return c.json(apiError(err.code, err.message, err.details), err.status);
      }
      logger.error("Failed to delete card", { cardId: id, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to delete card"), 500);
    }
  });

  return router;
}
