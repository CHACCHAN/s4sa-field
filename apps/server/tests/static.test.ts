import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import { parseEnv } from "../src/config/env";
import {
  createSilentLogger,
  InMemorySessionStore,
  InMemoryUserRepository,
  makeBaseRawEnv,
} from "./helpers";

describe("画面の配信", () => {
  let dir = "";
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "s4sa-static-"));
    await mkdir(join(dir, "assets"));
    await Bun.write(join(dir, "index.html"), "<!doctype html><title>入口</title>");
    await Bun.write(join(dir, "assets/app-abc.js"), "console.log('そのまま')");
    await Bun.write(join(dir, "assets/app-abc.js.br"), "圧縮済み");
    app = createApp({
      env: parseEnv(makeBaseRawEnv()),
      logger: createSilentLogger(),
      sessionStore: new InMemorySessionStore(),
      userRepository: new InMemoryUserRepository(),
      staticDir: dir,
      health: { checkDb: async () => true, checkRedis: async () => true },
    });
  });

  afterAll(async () => {
    await rm(dir, { recursive: true });
  });

  test("部品は圧縮済みのものを送り、ずっと使い回してもらう", async () => {
    const res = await app.request("/assets/app-abc.js", {
      headers: { "Accept-Encoding": "gzip, br" },
    });
    expect(res.headers.get("Content-Encoding")).toBe("br");
    expect(res.headers.get("Content-Type")).toContain("javascript");
    expect(res.headers.get("Cache-Control")).toContain("immutable");

    const plain = await app.request("/assets/app-abc.js");
    expect(plain.headers.get("Content-Encoding")).toBeNull();
    expect(await plain.text()).toContain("そのまま");
  });

  test("どのページを開いても入口を返し、毎回新しいかを確かめてもらう", async () => {
    for (const path of ["/", "/cards", "/editor"]) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("入口");
      expect(res.headers.get("Cache-Control")).toBe("no-cache");
    }
  });

  test("無い部品と無い API には、入口ではなく 404 を返す", async () => {
    const missing = await app.request("/assets/app-old.js");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBeNull();
    const api = await app.request("/api/nothing");
    expect(api.status).toBe(404);
    expect(api.headers.get("Content-Type")).toContain("application/json");
  });

  test("API の返事は圧縮する", async () => {
    const res = await app.request("/api/cards", { headers: { "Accept-Encoding": "gzip" } });
    expect(res.headers.get("Content-Encoding")).toBe("gzip");
    const body = JSON.parse(
      new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await res.arrayBuffer()))),
    ) as { cards: unknown[] };
    expect(body.cards.length).toBeGreaterThan(36);
  });
});
