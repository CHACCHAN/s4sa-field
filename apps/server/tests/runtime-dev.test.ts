import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import { loadRootEnv } from "../src/config/load-env";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

describe("local dev runtime behavior", () => {
  test("serves built SPA from apps/server working directory", async () => {
    const originalCwd = process.cwd();
    const root = mkdtempSync(join(tmpdir(), "s4sa-spa-test-"));
    try {
      mkdirSync(join(root, "apps/server"), { recursive: true });
      mkdirSync(join(root, "apps/web/dist"), { recursive: true });
      writeFileSync(join(root, "apps/web/dist/index.html"), "<!doctype html><title>built</title>");
      process.chdir(join(root, "apps/server"));
      const app = createApp({
        env: parseEnv(makeBaseRawEnv()),
        logger: createSilentLogger(),
        sessionStore: new InMemorySessionStore(),
        userRepository: new InMemoryUserRepository(),
        health: {
          checkDb: async () => true,
          checkRedis: async () => true,
        },
      });

      const rootRes = await app.request("/");
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers.get("content-type")).toContain("text/html");
      expect(await rootRes.text()).toContain("built");

      const spaRes = await app.request("/practice");
      expect(spaRes.status).toBe(200);
      expect(spaRes.headers.get("content-type")).toContain("text/html");
    } finally {
      process.chdir(originalCwd);
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("loadRootEnv refreshes non-OS env keys while preserving OS env vars", () => {
    const dir = mkdtempSync(join(tmpdir(), "s4sa-env-test-"));
    const tempEnvPath = join(dir, ".env");
    const testKey = "S4SA_TEST_RELOADABLE_KEY";
    const originalPath = process.env.PATH;
    const originalTestKey = process.env[testKey];

    try {
      process.env[testKey] = "stale-value";
      writeFileSync(
        tempEnvPath,
        [
          "# comment line",
          `${testKey}="updated-value"`,
          'PATH="/should/not/override/os/path"',
        ].join("\n"),
        "utf8",
      );

      loadRootEnv(tempEnvPath);

      expect(process.env[testKey]).toBe("updated-value");
      expect(process.env.PATH).toBe(originalPath);
    } finally {
      if (originalTestKey === undefined) {
        delete process.env[testKey];
      } else {
        process.env[testKey] = originalTestKey;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
