import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

const oidcDiscoverySchema = z.object({
  issuer: z.string().url().optional(),
  authorization_endpoint: z.string().url(),
  token_endpoint: z.string().url(),
  userinfo_endpoint: z.string().url().optional(),
});

export type OidcDiscoveryDocument = z.infer<typeof oidcDiscoverySchema>;

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  id_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().positive().optional(),
});

export type OidcTokenResponse = z.infer<typeof tokenResponseSchema>;

export interface IdTokenPayload {
  sub?: string;
  nonce?: string;
  preferred_username?: string;
  name?: string;
  email?: string;
  exp?: number;
  iss?: string;
  aud?: string | string[];
}

export interface OidcUserInfo {
  sub?: string;
  preferred_username?: string;
  name?: string;
  email?: string;
}

export function generateCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function generateCodeChallenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

export function generateRandomToken(byteLength = 24): string {
  return randomBytes(byteLength).toString("base64url");
}

export function sanitizeReturnTo(raw: string | undefined | null): string {
  if (!raw) {
    return "/";
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }
  return trimmed;
}

export function decodeJwtPayload(token: string): IdTokenPayload {
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) {
    throw new Error("Invalid JWT format");
  }
  const json = Buffer.from(parts[1], "base64url").toString("utf8");
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid JWT payload");
  }
  return parsed as IdTokenPayload;
}

const discoveryCache = new Map<string, { doc: OidcDiscoveryDocument; expiresAt: number }>();
const DISCOVERY_CACHE_TTL_MS = 5 * 60 * 1000;

export function clearOidcDiscoveryCache(): void {
  discoveryCache.clear();
}

export async function discoverOidc(
  issuerUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<OidcDiscoveryDocument> {
  const normalizedIssuer = issuerUrl.replace(/\/+$/, "");
  const cached = discoveryCache.get(normalizedIssuer);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.doc;
  }

  const discoveryUrl = `${normalizedIssuer}/.well-known/openid-configuration`;
  const response = await fetchFn(discoveryUrl, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`OIDC discovery failed with status ${response.status}`);
  }
  const body: unknown = await response.json();
  const doc = oidcDiscoverySchema.parse(body);

  discoveryCache.set(normalizedIssuer, {
    doc,
    expiresAt: Date.now() + DISCOVERY_CACHE_TTL_MS,
  });
  return doc;
}

export function buildAuthorizationUrl(
  metadata: OidcDiscoveryDocument,
  params: {
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    codeChallenge: string;
    scope?: string;
  },
): string {
  const url = new URL(metadata.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", params.scope ?? "openid profile email");
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export async function exchangeCodeForTokens(
  metadata: OidcDiscoveryDocument,
  params: {
    code: string;
    codeVerifier: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<OidcTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    code_verifier: params.codeVerifier,
  });

  const response = await fetchFn(metadata.token_endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`OIDC token exchange failed with status ${response.status}`);
  }
  const json: unknown = await response.json();
  return tokenResponseSchema.parse(json);
}

export async function fetchUserInfo(
  userinfoEndpoint: string,
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<OidcUserInfo> {
  const response = await fetchFn(userinfoEndpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`OIDC userinfo request failed with status ${response.status}`);
  }
  const json: unknown = await response.json();
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("Invalid userinfo response");
  }
  return json as OidcUserInfo;
}
