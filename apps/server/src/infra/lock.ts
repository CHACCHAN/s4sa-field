import { randomUUID } from "node:crypto";
import type Redis from "ioredis";

/** 同じ相手への読み書きを 1 つずつ順に行うための鍵。`key` が違えば待たない。 */
export interface KeyedLock {
  run<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

/** 持ち主が落ちても、この時間がたてば鍵は開く */
const LOCK_TTL_MS = 5_000;
const MAX_ATTEMPTS = 25;

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export class RedisLock implements KeyedLock {
  constructor(private readonly redis: Redis) {}

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const redisKey = `${key}:lock`;
    const token = randomUUID();

    for (let attempt = 0; ; attempt++) {
      if ((await this.redis.set(redisKey, token, "PX", LOCK_TTL_MS, "NX")) === "OK") {
        break;
      }
      if (attempt >= MAX_ATTEMPTS) {
        throw new Error(`Failed to acquire lock for ${key}`);
      }
      await Bun.sleep(20 + Math.min(attempt * 10, 80));
    }

    try {
      return await fn();
    } finally {
      await this.redis.eval(RELEASE_LOCK_LUA, 1, redisKey, token).catch(() => {});
    }
  }
}

export class InMemoryLock implements KeyedLock {
  private readonly chains = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(key) ?? Promise.resolve();
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const chain = previous.then(() => gate);
    this.chains.set(key, chain);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.chains.get(key) === chain) {
        this.chains.delete(key);
      }
    }
  }
}
