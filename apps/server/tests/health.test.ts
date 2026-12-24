import { describe, expect, test } from "bun:test";
import { publicConfigSchema } from "@s4sa-field/shared";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
  TEST_SECRETS,
} from "./helpers";

function createTestApp(health: { db: boolean; redis: boolean; s3?: boolean }) {
  return createApp({
    env: parseEnv(makeBaseRawEnv()),
    logger: createSilentLogger(),
    sessionStore: new InMemorySessionStore(),
    userRepository: new InMemoryUserRepository(),
    health: {
      checkDb: async () => health.db,
      checkRedis: async () => health.redis,
      checkS3: health.s3 === undefined ? undefined : async () => health.s3 ?? false,
    },
  });
}

describe("health and public config endpoints", () => {
  test("GET /healthz returns 200 ok with timestamp", async () => {
    const app = createTestApp({ db: false, redis: false });
    const res = await app.request("/healthz");

    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; timestamp: string };
    expect(body.status).toBe("ok");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  test("GET /readyz returns 200 when DB and Redis are healthy", async () => {
    const app = createTestApp({ db: true, redis: true, s3: true });
    const res = await app.request("/readyz");

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      checks: { db: string; redis: string; s3: string };
    };
    expect(body.status).toBe("ready");
    expect(body.checks).toEqual({ db: "ok", redis: "ok", s3: "ok" });
  });

  test("GET /readyz returns 200 when S3 is degraded but DB and Redis are healthy", async () => {
    const app = createTestApp({ db: true, redis: true, s3: false });
    const res = await app.request("/readyz");

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      checks: { db: string; redis: string; s3: string };
    };
    expect(body.checks.s3).toBe("degraded");
  });

  test("GET /readyz returns 503 when DB is unhealthy", async () => {
    const app = createTestApp({ db: false, redis: true, s3: true });
    const res = await app.request("/readyz");

    expect(res.status).toBe(503);
    const body = (await res.json()) as {
      status: string;
      checks: { db: string; redis: string };
    };
    expect(body.status).toBe("not_ready");
    expect(body.checks.db).toBe("error");
    expect(body.checks.redis).toBe("ok");
  });

  test("GET /readyz returns 503 when Redis is unhealthy", async () => {
    const app = createTestApp({ db: true, redis: false, s3: true });
    const res = await app.request("/readyz");

    expect(res.status).toBe(503);
    const body = (await res.json()) as {
      status: string;
      checks: { db: string; redis: string };
    };
    expect(body.status).toBe("not_ready");
    expect(body.checks.db).toBe("ok");
    expect(body.checks.redis).toBe("error");
  });

  test("GET /api/config/public returns valid PublicConfig with no secrets", async () => {
    const app = createTestApp({ db: true, redis: true });
    const res = await app.request("/api/config/public");

    expect(res.status).toBe(200);
    const text = await res.text();
    for (const secretValue of Object.values(TEST_SECRETS)) {
      expect(text).not.toContain(secretValue);
    }
    const parsed = publicConfigSchema.parse(JSON.parse(text));
    expect(parsed.game.defaultHp).toBe(40);
    expect(parsed.balance.standardHpRatioCap).toBe(0.8);
  });
});
