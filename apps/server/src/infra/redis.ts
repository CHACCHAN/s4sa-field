import Redis from "ioredis";
import type { Logger } from "./logger";

export function createRedisClient(redisUrl: string, logger?: Logger): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  if (logger) {
    client.on("error", (err) => {
      logger.warn("Redis client error", { error: err.message });
    });
  }

  return client;
}

export async function checkRedisHealth(redis: Redis): Promise<boolean> {
  try {
    const pong = await redis.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}
