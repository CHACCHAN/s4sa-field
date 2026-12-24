import { CreateBucketCommand, HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import type { Env } from "../config/env";
import type { Logger } from "./logger";

export interface S3ClientConfig {
  endpoint: string;
  region: string;
  bucket: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
}

export function createS3ConfigFromEnv(env: Env): S3ClientConfig {
  return {
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  };
}

export function createS3Client(config: S3ClientConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function isBucketNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const e = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.name === "NotFound" ||
    e.name === "NoSuchBucket" ||
    e.Code === "NoSuchBucket" ||
    e.$metadata?.httpStatusCode === 404
  );
}

export async function ensureS3Bucket(s3: S3Client, bucket: string, logger?: Logger): Promise<void> {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    logger?.debug("S3 bucket already exists", { bucket });
  } catch (err) {
    if (!isBucketNotFoundError(err)) {
      throw err;
    }
    try {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
      logger?.info("Created S3 bucket", { bucket });
    } catch (createErr) {
      const code =
        createErr && typeof createErr === "object"
          ? ((createErr as { name?: string; Code?: string }).name ??
            (createErr as { Code?: string }).Code)
          : undefined;
      if (code === "BucketAlreadyOwnedByYou" || code === "BucketAlreadyExists") {
        return;
      }
      throw createErr;
    }
  }
}

export async function checkS3Health(s3: S3Client, bucket: string): Promise<boolean> {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    return true;
  } catch {
    return false;
  }
}
