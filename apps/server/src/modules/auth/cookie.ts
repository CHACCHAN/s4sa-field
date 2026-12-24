import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env } from "../../config/env";

export const SESSION_COOKIE_NAME = "s4sa_session";
export const OIDC_STATE_COOKIE_NAME = "s4sa_oidc_state";

export interface ParsedSessionToken {
  tokenKind: "guest" | "auth";
  sessionId: string;
}

export function isSecureCookie(env: Env): boolean {
  return env.NODE_ENV === "production" || env.APP_BASE_URL.startsWith("https://");
}

function computeSignature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function signCookieValue(value: string, secret: string): string {
  const sig = computeSignature(value, secret);
  return `${value}.${sig}`;
}

export function verifySignedCookieValue(signed: string, secret: string): string | null {
  const lastDot = signed.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === signed.length - 1) {
    return null;
  }
  const value = signed.slice(0, lastDot);
  const providedSig = signed.slice(lastDot + 1);
  const expectedSig = computeSignature(value, secret);

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }
  return value;
}

export function formatSessionToken(tokenKind: "guest" | "auth", sessionId: string): string {
  return `${tokenKind === "guest" ? "g" : "a"}:${sessionId}`;
}

export function parseSessionToken(value: string): ParsedSessionToken | null {
  if (value.startsWith("g:") && value.length > 2) {
    return { tokenKind: "guest", sessionId: value.slice(2) };
  }
  if (value.startsWith("a:") && value.length > 2) {
    return { tokenKind: "auth", sessionId: value.slice(2) };
  }
  return null;
}

export function setSessionCookie(
  c: Context,
  env: Env,
  tokenKind: "guest" | "auth",
  sessionId: string,
  maxAgeSec: number,
): void {
  const raw = formatSessionToken(tokenKind, sessionId);
  const signed = signCookieValue(raw, env.SESSION_SIGNING_SECRET);
  setCookie(c, SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(env),
    path: "/",
    maxAge: maxAgeSec,
  });
}

export function readSessionCookie(c: Context, env: Env): ParsedSessionToken | null {
  const cookieValue = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookieValue) {
    return null;
  }
  const verified = verifySignedCookieValue(cookieValue, env.SESSION_SIGNING_SECRET);
  if (!verified) {
    return null;
  }
  return parseSessionToken(verified);
}

export function clearSessionCookie(c: Context, env: Env): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(env),
    path: "/",
  });
}

export function setOidcStateCookie(c: Context, env: Env, state: string, maxAgeSec: number): void {
  const signed = signCookieValue(state, env.SESSION_SIGNING_SECRET);
  setCookie(c, OIDC_STATE_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(env),
    path: "/api/auth/callback",
    maxAge: maxAgeSec,
  });
}

export function readOidcStateCookie(c: Context, env: Env): string | null {
  const cookieValue = getCookie(c, OIDC_STATE_COOKIE_NAME);
  if (!cookieValue) {
    return null;
  }
  return verifySignedCookieValue(cookieValue, env.SESSION_SIGNING_SECRET);
}

export function clearOidcStateCookie(c: Context, env: Env): void {
  deleteCookie(c, OIDC_STATE_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(env),
    path: "/api/auth/callback",
  });
}
