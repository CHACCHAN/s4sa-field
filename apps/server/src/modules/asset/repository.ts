import { randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { AssetRecord } from "@s4sa-field/shared";
import type { Asset as PrismaAsset } from "../../generated/prisma/client";
import type { Database } from "../../infra/db";

export type AssetKind = "card_image" | "avatar";

export interface CreateAssetInput {
  id: string;
  ownerId: string;
  kind: AssetKind;
  objectKey: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
}

export interface AssetRepository {
  create(input: CreateAssetInput): Promise<AssetRecord>;
  findById(id: string): Promise<AssetRecord | null>;
}

export interface AssetStorage {
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
  getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  deleteObject(key: string): Promise<void>;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function toAssetRecord(row: PrismaAsset): AssetRecord {
  const kind: AssetKind = row.kind === "avatar" ? "avatar" : "card_image";
  return {
    id: row.id,
    ownerId: row.ownerId ?? "",
    kind,
    objectKey: row.objectKey,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    byteSize: row.sizeBytes,
    sha256: row.sha256,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaAssetRepository implements AssetRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateAssetInput): Promise<AssetRecord> {
    const row = await this.db.asset.create({
      data: {
        id: input.id,
        ownerId: input.ownerId,
        kind: input.kind,
        objectKey: input.objectKey,
        mimeType: input.mimeType,
        sizeBytes: input.byteSize,
        width: input.width,
        height: input.height,
        sha256: input.sha256,
      },
    });
    return toAssetRecord(row);
  }

  async findById(id: string): Promise<AssetRecord | null> {
    if (!isUuid(id)) {
      return null;
    }
    const row = await this.db.asset.findUnique({ where: { id } });
    return row ? toAssetRecord(row) : null;
  }
}

export class InMemoryAssetRepository implements AssetRepository {
  readonly items = new Map<string, AssetRecord>();

  async create(input: CreateAssetInput): Promise<AssetRecord> {
    const record: AssetRecord = {
      id: input.id || randomUUID(),
      ownerId: input.ownerId,
      kind: input.kind,
      objectKey: input.objectKey,
      mimeType: input.mimeType,
      width: input.width,
      height: input.height,
      byteSize: input.byteSize,
      sha256: input.sha256,
      createdAt: new Date().toISOString(),
    };
    this.items.set(record.id, record);
    return { ...record };
  }

  async findById(id: string): Promise<AssetRecord | null> {
    const found = this.items.get(id);
    return found ? { ...found } : null;
  }
}

function isS3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const e = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.name === "NoSuchKey" ||
    e.name === "NotFound" ||
    e.Code === "NoSuchKey" ||
    e.$metadata?.httpStatusCode === 404
  );
}

export class S3AssetStorage implements AssetStorage {
  constructor(
    private readonly s3: S3Client,
    private readonly bucket: string,
  ) {}

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    try {
      const response = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      if (!response.Body) {
        return null;
      }
      const bytes = await response.Body.transformToByteArray();
      return {
        body: bytes,
        contentType: response.ContentType ?? "image/webp",
      };
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return null;
      }
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }
}

export class InMemoryAssetStorage implements AssetStorage {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    this.objects.set(key, {
      body: new Uint8Array(body),
      contentType,
    });
  }

  async getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    const found = this.objects.get(key);
    if (!found) {
      return null;
    }
    return {
      body: new Uint8Array(found.body),
      contentType: found.contentType,
    };
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }
}
