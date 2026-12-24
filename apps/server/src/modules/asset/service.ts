import { createHash, randomUUID } from "node:crypto";
import type { AssetRecord, SessionUser } from "@s4sa-field/shared";
import sharp from "sharp";
import type { Env } from "../../config/env";
import { type Logger, serializeError } from "../../infra/logger";
import type { AssetKind, AssetRepository, AssetStorage } from "./repository";

export class AssetError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 413,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AssetError";
  }
}

export type DetectedImageFormat = "png" | "jpeg" | "gif" | "webp";

/**
 * Strict magic-byte image format detection.
 * Never trusts file extensions or client-supplied Content-Type headers.
 */
export function detectImageFormat(bytes: Uint8Array): DetectedImageFormat | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }

  // GIF: 47 49 46 38 (GIF87a / GIF89a)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "gif";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

export interface AssetServiceDeps {
  env: Env;
  repository: AssetRepository;
  storage: AssetStorage;
  logger: Logger;
}

export class AssetService {
  constructor(private readonly deps: AssetServiceDeps) {}

  async uploadImage(input: {
    user: SessionUser;
    bytes: Uint8Array;
    kind: AssetKind;
  }): Promise<{ asset: AssetRecord; url: string }> {
    const { env, repository, storage, logger } = this.deps;

    if (input.bytes.byteLength === 0) {
      throw new AssetError(400, "EMPTY_FILE", "Uploaded file is empty");
    }

    if (input.bytes.byteLength > env.UPLOAD_MAX_BYTES) {
      throw new AssetError(
        413,
        "PAYLOAD_TOO_LARGE",
        `Uploaded image exceeds maximum size of ${env.UPLOAD_MAX_BYTES} bytes`,
      );
    }

    const format = detectImageFormat(input.bytes);
    if (!format) {
      throw new AssetError(
        400,
        "INVALID_IMAGE_FORMAT",
        "Only valid PNG, JPEG, GIF, and WebP images are allowed",
      );
    }

    let webpBuffer: Buffer;
    let width: number;
    let height: number;
    try {
      // sharp strips EXIF/metadata by default (without calling .withMetadata())
      const processed = await sharp(input.bytes, { failOn: "error" })
        .rotate()
        .resize(env.UPLOAD_MAX_DIMENSION, env.UPLOAD_MAX_DIMENSION, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 85 })
        .toBuffer({ resolveWithObject: true });
      webpBuffer = processed.data;
      width = processed.info.width;
      height = processed.info.height;
    } catch (err) {
      logger.warn("Image re-encoding failed", {
        format,
        error: serializeError(err),
      });
      throw new AssetError(
        400,
        "INVALID_IMAGE_FORMAT",
        "Image could not be decoded or re-encoded safely",
      );
    }

    const webpBytes = new Uint8Array(webpBuffer);
    const sha256 = createHash("sha256").update(webpBytes).digest("hex");
    const assetId = randomUUID();
    const prefix = input.kind === "avatar" ? "avatars" : "cards";
    const objectKey = `${prefix}/${input.user.id}/${assetId}.webp`;

    await storage.putObject(objectKey, webpBytes, "image/webp");

    try {
      const asset = await repository.create({
        id: assetId,
        ownerId: input.user.id,
        kind: input.kind,
        objectKey,
        mimeType: "image/webp",
        byteSize: webpBytes.byteLength,
        width,
        height,
        sha256,
      });
      return {
        asset,
        url: `/api/assets/${asset.id}`,
      };
    } catch (err) {
      try {
        await storage.deleteObject(objectKey);
      } catch {
        // Best-effort cleanup if DB insert fails
      }
      throw err;
    }
  }

  async getAssetBytes(assetId: string): Promise<{
    asset: AssetRecord;
    body: Uint8Array;
  }> {
    const asset = await this.deps.repository.findById(assetId);
    if (!asset) {
      throw new AssetError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    const stored = await this.deps.storage.getObject(asset.objectKey);
    if (!stored) {
      throw new AssetError(404, "ASSET_NOT_FOUND", "Asset object not found in storage");
    }

    return {
      asset,
      body: stored.body,
    };
  }
}
