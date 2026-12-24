import type { ApiError } from "@s4sa-field/shared";
import { Hono } from "hono";
import { type Logger, serializeError } from "../../infra/logger";
import { type AuthEnv, requireRegistered } from "../auth";
import type { AssetKind } from "./repository";
import { AssetError, type AssetService } from "./service";

function apiError(code: string, message: string): ApiError {
  return { error: { code, message } };
}

function parseAssetKind(raw: unknown): AssetKind | null {
  if (raw === null || raw === undefined || raw === "") {
    return "card_image";
  }
  if (raw === "card_image" || raw === "avatar") {
    return raw;
  }
  return null;
}

export function createAssetRoutes(assetService: AssetService, logger: Logger) {
  const router = new Hono<AuthEnv>();

  router.post("/upload", requireRegistered, async (c) => {
    const user = c.get("user");
    if (!user) {
      return c.json(apiError("UNAUTHORIZED", "Authentication required"), 401);
    }

    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json(apiError("INVALID_MULTIPART", "Expected multipart/form-data payload"), 400);
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return c.json(apiError("MISSING_FILE", "Form field 'file' is required"), 400);
    }

    const kind = parseAssetKind(formData.get("kind"));
    if (!kind) {
      return c.json(
        apiError("INVALID_KIND", "Form field 'kind' must be card_image or avatar"),
        400,
      );
    }

    try {
      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      const result = await assetService.uploadImage({
        user,
        bytes,
        kind,
      });
      return c.json(result, 201);
    } catch (err) {
      if (err instanceof AssetError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to upload asset", { error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to upload asset"), 500);
    }
  });

  router.get("/:assetId", async (c) => {
    const assetId = c.req.param("assetId");
    try {
      const { asset, body } = await assetService.getAssetBytes(assetId);
      return new Response(Buffer.from(body), {
        status: 200,
        headers: {
          "Content-Type": "image/webp",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=31536000, immutable",
          ETag: `"${asset.sha256}"`,
        },
      });
    } catch (err) {
      if (err instanceof AssetError) {
        return c.json(apiError(err.code, err.message), err.status);
      }
      logger.error("Failed to serve asset", { assetId, error: serializeError(err) });
      return c.json(apiError("INTERNAL_ERROR", "Failed to serve asset"), 500);
    }
  });

  return router;
}
