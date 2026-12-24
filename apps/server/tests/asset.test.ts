import { describe, expect, it } from "bun:test";
import { assetRecordSchema } from "@s4sa-field/shared";
import { Hono } from "hono";
import sharp from "sharp";
import { parseEnv } from "../src/config/env";
import {
  AssetService,
  createAssetRoutes,
  detectImageFormat,
  InMemoryAssetRepository,
  InMemoryAssetStorage,
} from "../src/modules/asset";
import {
  type AuthEnv,
  AuthService,
  createAttachSessionMiddleware,
  SESSION_COOKIE_NAME,
  signCookieValue,
} from "../src/modules/auth";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

async function setupAssetTestApp(overrides: Record<string, string> = {}) {
  const env = parseEnv(
    makeBaseRawEnv({
      AUTH_DEV_MOCK_ENABLED: "true",
      AI_DEV_MOCK_ENABLED: "true",
      UPLOAD_MAX_DIMENSION: "128",
      ...overrides,
    }),
  );
  const logger = createSilentLogger();
  const sessionStore = new InMemorySessionStore();
  const userRepo = new InMemoryUserRepository();
  const authService = new AuthService({
    env,
    sessionStore,
    userRepository: userRepo,
    logger,
  });
  const assetRepo = new InMemoryAssetRepository();
  const assetStorage = new InMemoryAssetStorage();
  const assetService = new AssetService({
    env,
    repository: assetRepo,
    storage: assetStorage,
    logger,
  });

  const app = new Hono<AuthEnv>();
  app.use("/api/*", createAttachSessionMiddleware(env, authService));
  app.route("/api/assets", createAssetRoutes(assetService, logger));

  const user = await userRepo.upsertByAuthentikSub({
    authentikSub: "asset-user",
    displayName: "Artist",
  });
  await sessionStore.setAuthSession(
    {
      id: "auth-asset",
      kind: "registered",
      userId: user.id,
      authentikSub: user.authentikSub,
      displayName: user.displayName,
      avatarAssetId: user.avatarAssetId,
      role: user.role,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    },
    3600,
  );
  const authCookie = `${SESSION_COOKIE_NAME}=${signCookieValue("a:auth-asset", env.SESSION_SIGNING_SECRET)}`;

  await sessionStore.setGuestSession(
    {
      id: "guest-asset",
      kind: "guest",
      displayName: "Guest",
      role: "guest",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    },
    3600,
  );
  const guestCookie = `${SESSION_COOKIE_NAME}=${signCookieValue("g:guest-asset", env.SESSION_SIGNING_SECRET)}`;

  return { app, userId: user.id, authCookie, guestCookie, assetRepo, assetStorage };
}

describe("asset module", () => {
  it("enforces RBAC on upload", async () => {
    const { app, guestCookie } = await setupAssetTestApp();
    const form = new FormData();
    form.set("file", new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" }));

    expect((await app.request("/api/assets/upload", { method: "POST", body: form })).status).toBe(
      401,
    );
    expect(
      (
        await app.request("/api/assets/upload", {
          method: "POST",
          headers: { Cookie: guestCookie },
          body: form,
        })
      ).status,
    ).toBe(403);
  });

  it("validates magic bytes, resizes, re-encodes PNG to WebP, stores and serves with headers", async () => {
    const { app, userId, authCookie, assetStorage } = await setupAssetTestApp();

    const pngBytes = await sharp({
      create: {
        width: 300,
        height: 200,
        channels: 4,
        background: { r: 220, g: 40, b: 80, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    expect(detectImageFormat(new Uint8Array(pngBytes))).toBe("png");

    const form = new FormData();
    form.set("file", new File([new Uint8Array(pngBytes)], "card.png", { type: "image/png" }));
    form.set("kind", "card_image");

    const uploadRes = await app.request("/api/assets/upload", {
      method: "POST",
      headers: { Cookie: authCookie },
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const body = (await uploadRes.json()) as { asset: unknown; url: string };
    const asset = assetRecordSchema.parse(body.asset);
    expect(asset.ownerId).toBe(userId);
    expect(asset.kind).toBe("card_image");
    expect(asset.mimeType).toBe("image/webp");
    expect(asset.objectKey).toBe(`cards/${userId}/${asset.id}.webp`);
    expect(asset.width).toBe(128);
    expect(asset.height).toBeLessThanOrEqual(128);
    expect(body.url).toBe(`/api/assets/${asset.id}`);

    const stored = await assetStorage.getObject(asset.objectKey);
    expect(stored).not.toBeNull();
    if (!stored) {
      throw new Error("Expected stored object to exist");
    }
    expect(detectImageFormat(stored.body)).toBe("webp");

    // Serve publicly (no cookie needed) with strict cache & nosniff headers
    const getRes = await app.request(`/api/assets/${asset.id}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("image/webp");
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getRes.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    const servedBytes = new Uint8Array(await getRes.arrayBuffer());
    expect(detectImageFormat(servedBytes)).toBe("webp");
  });

  it("stores avatars under avatars/{userId}/{assetId}.webp", async () => {
    const { app, userId, authCookie } = await setupAssetTestApp();
    const gifBytes = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 20, g: 120, b: 220, alpha: 1 },
      },
    })
      .gif()
      .toBuffer();

    const form = new FormData();
    form.set("file", new File([new Uint8Array(gifBytes)], "me.gif", { type: "image/gif" }));
    form.set("kind", "avatar");

    const res = await app.request("/api/assets/upload", {
      method: "POST",
      headers: { Cookie: authCookie },
      body: form,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { asset: { objectKey: string; kind: string } };
    expect(body.asset.kind).toBe("avatar");
    expect(body.asset.objectKey.startsWith(`avatars/${userId}/`)).toBe(true);
    expect(body.asset.objectKey.endsWith(".webp")).toBe(true);
  });

  it("rejects spoofed MIME/extensions and oversized files", async () => {
    const { app, authCookie } = await setupAssetTestApp({ UPLOAD_MAX_BYTES: "64" });

    // Spoofed PNG
    const spoofForm = new FormData();
    spoofForm.set(
      "file",
      new File([new TextEncoder().encode("not an image")], "evil.png", { type: "image/png" }),
    );
    const spoofRes = await app.request("/api/assets/upload", {
      method: "POST",
      headers: { Cookie: authCookie },
      body: spoofForm,
    });
    expect(spoofRes.status).toBe(400);
    const spoofBody = (await spoofRes.json()) as { error: { code: string } };
    expect(spoofBody.error.code).toBe("INVALID_IMAGE_FORMAT");

    // Oversized payload
    const bigForm = new FormData();
    bigForm.set("file", new File([new Uint8Array(128)], "big.png", { type: "image/png" }));
    const bigRes = await app.request("/api/assets/upload", {
      method: "POST",
      headers: { Cookie: authCookie },
      body: bigForm,
    });
    expect(bigRes.status).toBe(413);
  });
});
