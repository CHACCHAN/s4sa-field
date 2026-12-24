import type { ApiError, AuthMeResponse } from "@s4sa-field/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../../config/env";
import { type Logger, serializeError } from "../../infra/logger";
import {
  clearOidcStateCookie,
  clearSessionCookie,
  readOidcStateCookie,
  setOidcStateCookie,
  setSessionCookie,
} from "./cookie";
import { requireSession } from "./middleware";
import { AuthError, type AuthService, OIDC_STATE_TTL_SEC } from "./service";
import type { AuthEnv } from "./types";

const guestBodySchema = z
  .object({
    displayName: z.string().trim().min(1).max(32).optional(),
  })
  .optional();

const profileBodySchema = z.object({
  displayName: z.string().trim().min(1).max(32),
});

const devLoginBodySchema = z
  .object({
    sub: z.string().trim().min(1).max(128).optional(),
    displayName: z.string().trim().min(1).max(32).optional(),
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

export function createAuthRoutes(env: Env, authService: AuthService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.get("/me", (c) => {
    const user = c.get("user");
    const response: AuthMeResponse = {
      authenticated: user !== null,
      user,
    };
    return c.json(response, 200);
  });

  router.post("/guest", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await readOptionalJson(c.req.raw);
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = guestBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid guest login request", parsed.error.flatten()),
        400,
      );
    }

    const result = await authService.createGuestSession(parsed.data?.displayName);
    setSessionCookie(c, env, "guest", result.sessionId, result.ttlSec);
    return c.json(result.response, 201);
  });

  router.patch("/profile", requireSession, async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = profileBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid profile update request", parsed.error.flatten()),
        400,
      );
    }

    const session = c.get("session");
    if (!session) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    try {
      const response = await authService.updateDisplayName(session, parsed.data.displayName);
      return c.json(response, 200);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to update profile", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to update profile"), 500);
    }
  });

  router.get("/login", async (c) => {
    const returnTo = c.req.query("returnTo");
    try {
      const result = await authService.beginOidcLogin(returnTo);
      setOidcStateCookie(c, env, result.state, OIDC_STATE_TTL_SEC);
      return c.redirect(result.authorizationUrl, 302);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("OIDC login initiation failed", { error: serializeError(err) });
      return c.json(apiError("OIDC_DISCOVERY_ERROR", "Failed to initiate OIDC login"), 502);
    }
  });

  router.get("/callback", async (c) => {
    const errorParam = c.req.query("error");
    if (errorParam) {
      clearOidcStateCookie(c, env);
      const description = c.req.query("error_description") ?? errorParam;
      return c.json(apiError("OIDC_PROVIDER_ERROR", description), 400);
    }

    const code = c.req.query("code");
    const state = c.req.query("state");
    const stateCookie = readOidcStateCookie(c, env);
    clearOidcStateCookie(c, env);

    if (!code || !state) {
      return c.json(apiError("INVALID_OIDC_CALLBACK", "Missing code or state parameter"), 400);
    }

    try {
      const result = await authService.completeOidcCallback({
        code,
        state,
        stateCookie,
      });
      setSessionCookie(c, env, "auth", result.sessionId, result.ttlSec);
      return c.redirect(result.returnTo, 302);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("OIDC callback failed", { error: serializeError(err) });
      return c.json(apiError("OIDC_CALLBACK_ERROR", "Failed to complete OIDC login"), 502);
    }
  });

  router.post("/dev-login", async (c) => {
    if (!env.AUTH_DEV_MOCK_ENABLED || env.NODE_ENV === "production") {
      return c.json(apiError("NOT_FOUND", "Endpoint is not available"), 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await readOptionalJson(c.req.raw);
    } catch {
      return c.json(apiError("INVALID_JSON", "Invalid JSON request body"), 400);
    }

    const parsed = devLoginBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        apiError("VALIDATION_ERROR", "Invalid dev-login request", parsed.error.flatten()),
        400,
      );
    }

    try {
      const result = await authService.devLogin(parsed.data);
      setSessionCookie(c, env, "auth", result.sessionId, result.ttlSec);
      return c.json(result.response, 200);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Dev login failed", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to perform dev login"), 500);
    }
  });

  router.post("/logout", async (c) => {
    const session = c.get("session");
    await authService.logout(session);
    clearSessionCookie(c, env);
    return c.json({ ok: true }, 200);
  });

  return router;
}
