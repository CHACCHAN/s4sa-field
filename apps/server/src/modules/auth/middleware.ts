import type { ApiError } from "@s4sa-field/shared";
import type { MiddlewareHandler } from "hono";
import type { Env } from "../../config/env";
import { readSessionCookie } from "./cookie";
import type { AuthService } from "./service";
import type { AuthEnv } from "./types";

export function createAttachSessionMiddleware(
  env: Env,
  authService: AuthService,
): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const parsed = readSessionCookie(c, env);
    if (!parsed) {
      c.set("session", null);
      c.set("user", null);
      await next();
      return;
    }

    const resolved = await authService.resolveSession(parsed.tokenKind, parsed.sessionId);
    c.set("session", resolved);
    c.set("user", resolved ? resolved.user : null);
    await next();
  };
}

export const requireSession: MiddlewareHandler<AuthEnv> = async (c, next) => {
  const user = c.get("user");
  if (!user) {
    const body: ApiError = {
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication required",
      },
    };
    return c.json(body, 401);
  }
  await next();
};

export const requireRegistered: MiddlewareHandler<AuthEnv> = async (c, next) => {
  const user = c.get("user");
  if (!user) {
    const body: ApiError = {
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication required",
      },
    };
    return c.json(body, 401);
  }
  if (user.kind !== "registered") {
    const body: ApiError = {
      error: {
        code: "REGISTERED_USER_REQUIRED",
        message: "This feature requires a registered Authentik account",
      },
    };
    return c.json(body, 403);
  }
  await next();
};
