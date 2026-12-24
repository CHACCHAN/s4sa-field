import { describe, expect, test } from "bun:test";
import { publicConfigSchema } from "@s4sa-field/shared";
import { parseEnv } from "../src/config/env";
import { buildPublicConfig } from "../src/config/public-config";
import { makeBaseRawEnv, TEST_SECRETS } from "./helpers";

describe("env validation", () => {
  test("parses valid env with expected defaults", () => {
    const env = parseEnv(makeBaseRawEnv());

    expect(env.PORT).toBe(3000);
    expect(env.S3_REGION).toBe("us-east-1");
    expect(env.S3_BUCKET).toBe("s4sa-field");
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.GUEST_SESSION_TTL_SEC).toBe(604800);
    expect(env.AUTH_DEV_MOCK_ENABLED).toBe(false);
    expect(env.AI_DEV_MOCK_ENABLED).toBe(false);
    expect(env.GAME_DEFAULT_HP).toBe(40);
    expect(env.GAME_MAX_HP_CAP).toBe(99);
    expect(env.GAME_DEFAULT_MP).toBe(10);
    expect(env.GAME_MAX_MP_CAP).toBe(99);
    expect(env.GAME_DEFAULT_GOLD).toBe(20);
    expect(env.GAME_INITIAL_HAND_SIZE).toBe(6);
    expect(env.GAME_MAX_HAND_SIZE).toBe(9);
    expect(env.GAME_MAX_PLAYERS).toBe(8);
    expect(env.GAME_TURN_TIMEOUT_SEC).toBe(45);
    expect(env.GAME_DEFENSE_TIMEOUT_SEC).toBe(20);
    expect(env.GAME_ALLOW_EXCEPTION_CARDS_DEFAULT).toBe(true);
    expect(env.GAME_ENGINE_MAX_STEPS).toBe(64);
    expect(env.GAME_ENGINE_MAX_CHAIN_DEPTH).toBe(8);
    expect(env.BALANCE_STANDARD_HP_RATIO_CAP).toBe(0.8);
    expect(env.BALANCE_MAX_STANDARD_POWER).toBe(24);
    expect(env.BALANCE_EXCEPTION_MAX_PROC_RATE).toBe(0.2);
    expect(env.BALANCE_EXCEPTION_MIN_COST).toBe(12);
    expect(env.BALANCE_EXCEPTION_MAX_DRAW_WEIGHT).toBe(10);
    expect(env.UPLOAD_MAX_BYTES).toBe(5242880);
    expect(env.UPLOAD_MAX_DIMENSION).toBe(1024);
    expect(env.WS_HEARTBEAT_INTERVAL_MS).toBe(25000);
    expect(env.WS_IDLE_TIMEOUT_MS).toBe(90000);
  });

  test("strictly parses boolean 'false' string as false", () => {
    const env = parseEnv(
      makeBaseRawEnv({
        S3_FORCE_PATH_STYLE: "false",
        GAME_ALLOW_EXCEPTION_CARDS_DEFAULT: "false",
      }),
    );
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
    expect(env.GAME_ALLOW_EXCEPTION_CARDS_DEFAULT).toBe(false);
  });

  test("rejects missing required datastore variables and short signing secret", () => {
    expect(() => parseEnv(makeBaseRawEnv({ DATABASE_URL: "" }))).toThrow(/DATABASE_URL/);
    expect(() => parseEnv(makeBaseRawEnv({ REDIS_URL: "" }))).toThrow(/REDIS_URL/);
    expect(() => parseEnv(makeBaseRawEnv({ S3_ACCESS_KEY_ID: "" }))).toThrow(/S3_ACCESS_KEY_ID/);
    expect(() => parseEnv(makeBaseRawEnv({ SESSION_SIGNING_SECRET: "too-short" }))).toThrow(
      /SESSION_SIGNING_SECRET/,
    );
  });

  test("rejects missing Authentik vars when AUTH_DEV_MOCK_ENABLED is false", () => {
    expect(() =>
      parseEnv(
        makeBaseRawEnv({
          AUTH_DEV_MOCK_ENABLED: "false",
          AUTHENTIK_ISSUER_URL: "",
          AUTHENTIK_CLIENT_ID: "",
          AUTHENTIK_CLIENT_SECRET: "",
          AUTHENTIK_REDIRECT_URI: "",
        }),
      ),
    ).toThrow(/AUTHENTIK_ISSUER_URL/);
  });

  test("allows missing Authentik vars when AUTH_DEV_MOCK_ENABLED is true in non-production", () => {
    const env = parseEnv(
      makeBaseRawEnv({
        NODE_ENV: "development",
        AUTH_DEV_MOCK_ENABLED: "true",
        AUTHENTIK_ISSUER_URL: "",
        AUTHENTIK_CLIENT_ID: "",
        AUTHENTIK_CLIENT_SECRET: "",
        AUTHENTIK_REDIRECT_URI: "",
      }),
    );
    expect(env.AUTH_DEV_MOCK_ENABLED).toBe(true);
  });

  test("rejects missing LiteLLM vars when AI_DEV_MOCK_ENABLED is false", () => {
    expect(() =>
      parseEnv(
        makeBaseRawEnv({
          AI_DEV_MOCK_ENABLED: "false",
          LITELLM_BASE_URL: "",
          LITELLM_API_KEY: "",
          LITELLM_MODEL: "",
        }),
      ),
    ).toThrow(/LITELLM_BASE_URL/);
  });

  test("rejects AUTH_DEV_MOCK_ENABLED=true in production", () => {
    expect(() =>
      parseEnv(
        makeBaseRawEnv({
          NODE_ENV: "production",
          AUTH_DEV_MOCK_ENABLED: "true",
        }),
      ),
    ).toThrow(/AUTH_DEV_MOCK_ENABLED/);
  });

  test("rejects AI_DEV_MOCK_ENABLED=true in production", () => {
    expect(() =>
      parseEnv(
        makeBaseRawEnv({
          NODE_ENV: "production",
          AI_DEV_MOCK_ENABLED: "true",
        }),
      ),
    ).toThrow(/AI_DEV_MOCK_ENABLED/);
  });

  test("enforces game and balance guardrail bounds", () => {
    expect(() =>
      parseEnv(makeBaseRawEnv({ GAME_DEFAULT_HP: "120", GAME_MAX_HP_CAP: "99" })),
    ).toThrow(/GAME_DEFAULT_HP/);
    expect(() =>
      parseEnv(makeBaseRawEnv({ GAME_DEFAULT_MP: "100", GAME_MAX_MP_CAP: "99" })),
    ).toThrow(/GAME_DEFAULT_MP/);
    expect(() =>
      parseEnv(makeBaseRawEnv({ GAME_INITIAL_HAND_SIZE: "10", GAME_MAX_HAND_SIZE: "9" })),
    ).toThrow(/GAME_INITIAL_HAND_SIZE/);
    expect(() => parseEnv(makeBaseRawEnv({ BALANCE_STANDARD_HP_RATIO_CAP: "0" }))).toThrow(
      /BALANCE_STANDARD_HP_RATIO_CAP/,
    );
    expect(() => parseEnv(makeBaseRawEnv({ BALANCE_STANDARD_HP_RATIO_CAP: "1.2" }))).toThrow(
      /BALANCE_STANDARD_HP_RATIO_CAP/,
    );
    expect(() => parseEnv(makeBaseRawEnv({ BALANCE_EXCEPTION_MAX_PROC_RATE: "0" }))).toThrow(
      /BALANCE_EXCEPTION_MAX_PROC_RATE/,
    );
    expect(() => parseEnv(makeBaseRawEnv({ BALANCE_EXCEPTION_MAX_PROC_RATE: "1.01" }))).toThrow(
      /BALANCE_EXCEPTION_MAX_PROC_RATE/,
    );
  });

  test("buildPublicConfig matches schema and leaks zero secrets", () => {
    const env = parseEnv(makeBaseRawEnv());
    const publicConfig = buildPublicConfig(env);

    expect(() => publicConfigSchema.parse(publicConfig)).not.toThrow();
    expect(publicConfig.auth.authentikEnabled).toBe(true);
    expect(publicConfig.ai.enabled).toBe(true);

    const serialized = JSON.stringify(publicConfig);
    for (const secretValue of Object.values(TEST_SECRETS)) {
      expect(serialized).not.toContain(secretValue);
    }
    expect(serialized).not.toContain("DATABASE_URL");
    expect(serialized).not.toContain("SESSION_SIGNING_SECRET");
    expect(serialized).not.toContain("AUTHENTIK_CLIENT_SECRET");
    expect(serialized).not.toContain("LITELLM_API_KEY");
    expect(serialized).not.toContain("S3_SECRET_ACCESS_KEY");
  });
});
