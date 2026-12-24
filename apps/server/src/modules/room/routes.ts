import type { ApiError } from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type Logger, serializeError } from "../../infra/logger";
import { type AuthEnv, requireSession } from "../auth";
import { RoomError, type RoomService } from "./service";

const createRoomSchema = z.object({
  passphrase: z.string().trim().min(2).max(64),
  mode: z.enum(["ffa", "team"]).optional(),
  maxPlayers: z.number().int().min(2).max(8).optional(),
  allowExceptionCards: z.boolean().optional(),
  rulesetId: z.string().min(1).optional(),
  customCardIds: z.array(z.string().min(1)).max(20).optional(),
});

const joinRoomSchema = z.object({
  passphrase: z.string().trim().min(1).max(64),
});

const updateRoomSchema = z.object({
  mode: z.enum(["ffa", "team"]).optional(),
  maxPlayers: z.number().int().min(2).max(8).optional(),
  allowExceptionCards: z.boolean().optional(),
  rulesetId: z.string().min(1).optional(),
  customCardIds: z.array(z.string().min(1)).max(20).optional(),
  teamId: z.string().min(1).max(16).nullable().optional(),
});

const readySchema = z
  .object({
    ready: z.boolean().optional(),
  })
  .optional();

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

export function createRoomRoutes(roomService: RoomService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.use("*", requireSession);

  router.post("/", async (c) => {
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

    const parsed = createRoomSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid room creation request", parsed.error.flatten()),
        400,
      );
    }

    try {
      const room = await roomService.createRoom(user, parsed.data);
      return c.json(room, 201);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to create room", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to create room"), 500);
    }
  });

  router.post("/join", async (c) => {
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

    const parsed = joinRoomSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid room join request", parsed.error.flatten()),
        400,
      );
    }

    try {
      const room = await roomService.joinRoom(user, parsed.data.passphrase);
      return c.json(room, 200);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to join room", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to join room"), 500);
    }
  });

  router.get("/:roomId", async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const roomId = c.req.param("roomId");
    try {
      const room = await roomService.getRoom(user.id, roomId);
      return c.json(room, 200);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to get room", { roomId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to get room"), 500);
    }
  });

  router.patch("/:roomId", async (c) => {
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

    const parsed = updateRoomSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid room update request", parsed.error.flatten()),
        400,
      );
    }

    const roomId = c.req.param("roomId");
    try {
      const room = await roomService.updateRoom(user.id, roomId, parsed.data);
      return c.json(room, 200);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to update room", { roomId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to update room"), 500);
    }
  });

  router.post("/:roomId/ready", async (c) => {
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

    const parsed = readySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid ready request", parsed.error.flatten()),
        400,
      );
    }

    const roomId = c.req.param("roomId");
    try {
      const room = await roomService.setReady(user.id, roomId, parsed.data?.ready);
      return c.json(room, 200);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to update ready state", { roomId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to update ready state"), 500);
    }
  });

  router.post("/:roomId/start", async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const roomId = c.req.param("roomId");
    try {
      const room = await roomService.startRoom(user.id, roomId);
      return c.json(room, 200);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to start room match", { roomId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to start room match"), 500);
    }
  });

  router.post("/:roomId/leave", async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    const roomId = c.req.param("roomId");
    try {
      const result = await roomService.leaveRoom(user.id, roomId);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof RoomError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to leave room", { roomId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to leave room"), 500);
    }
  });

  return router;
}
