import { z } from "zod";

const optionalTrimmedString = z.preprocess((val) => {
  if (typeof val !== "string") {
    return val;
  }
  const trimmed = val.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}, z.string().min(1).optional());

const optionalUrlString = z.preprocess((val) => {
  if (typeof val !== "string") {
    return val;
  }
  const trimmed = val.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}, z.string().url().optional());

function parseBooleanEnv(defaultValue: boolean) {
  return z.preprocess((val) => {
    if (val === undefined || val === null || val === "") {
      return defaultValue;
    }
    if (typeof val === "boolean") {
      return val;
    }
    if (typeof val === "string") {
      const normalized = val.trim().toLowerCase();
      if (normalized === "true" || normalized === "1") {
        return true;
      }
      if (normalized === "false" || normalized === "0") {
        return false;
      }
    }
    return val;
  }, z.boolean());
}

function emptyToUndefined(val: unknown): unknown {
  if (typeof val === "string" && val.trim() === "") {
    return undefined;
  }
  return val;
}

const envSchema = z
  .object({
    // Application / Server
    NODE_ENV: z.preprocess(
      emptyToUndefined,
      z.enum(["development", "test", "production"]).default("production"),
    ),
    PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(3000)),
    APP_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().default("http://localhost:3000")),
    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z.enum(["debug", "info", "warn", "error"]).default("info"),
    ),
    CORS_ORIGIN: z.string().default(""),
    STATIC_DIR: optionalTrimmedString,

    // Datastores (PostgreSQL / Redis / SeaweedFS)
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    REDIS_URL: z.string().min(1, "REDIS_URL is required"),
    S3_ENDPOINT: z.string().url("S3_ENDPOINT must be a valid URL"),
    S3_REGION: z.preprocess(emptyToUndefined, z.string().min(1).default("us-east-1")),
    S3_BUCKET: z.preprocess(emptyToUndefined, z.string().min(1).default("s4sa-field")),
    S3_FORCE_PATH_STYLE: parseBooleanEnv(true),
    S3_ACCESS_KEY_ID: z.string().min(1, "S3_ACCESS_KEY_ID is required"),
    S3_SECRET_ACCESS_KEY: z.string().min(1, "S3_SECRET_ACCESS_KEY is required"),

    // Auth (Guest Cookie / Authentik OIDC)
    SESSION_SIGNING_SECRET: z
      .string()
      .min(32, "SESSION_SIGNING_SECRET must be at least 32 characters"),
    GUEST_SESSION_TTL_SEC: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(604800),
    ),
    AUTHENTIK_ISSUER_URL: optionalUrlString,
    AUTHENTIK_CLIENT_ID: optionalTrimmedString,
    AUTHENTIK_CLIENT_SECRET: optionalTrimmedString,
    AUTHENTIK_REDIRECT_URI: optionalUrlString,
    AUTH_DEV_MOCK_ENABLED: parseBooleanEnv(false),

    // AI Agent (LiteLLM / OpenAI compatible API)
    LITELLM_BASE_URL: optionalUrlString,
    LITELLM_API_KEY: optionalTrimmedString,
    LITELLM_MODEL: optionalTrimmedString,
    LITELLM_TIMEOUT_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(30000),
    ),
    LITELLM_MAX_TOKENS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(2048),
    ),
    AI_RATE_LIMIT_PER_MIN: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(20),
    ),
    AI_DEV_MOCK_ENABLED: parseBooleanEnv(false),

    // Game defaults & engine guardrails
    GAME_DEFAULT_HP: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(40)),
    GAME_MAX_HP_CAP: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(99)),
    GAME_DEFAULT_MP: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().nonnegative().default(10),
    ),
    GAME_MAX_MP_CAP: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().nonnegative().default(99),
    ),
    GAME_DEFAULT_GOLD: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().nonnegative().default(20),
    ),
    GAME_INITIAL_HAND_SIZE: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(6),
    ),
    GAME_MAX_HAND_SIZE: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(9),
    ),
    GAME_TURN_DRAW: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().nonnegative().default(1),
    ),
    GAME_TURN_INCOME: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().nonnegative().default(1),
    ),
    GAME_MAX_PLAYERS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(2).default(8)),
    GAME_TURN_TIMEOUT_SEC: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(45),
    ),
    GAME_DEFENSE_TIMEOUT_SEC: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(20),
    ),
    GAME_ENGINE_MAX_STEPS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(64),
    ),
    GAME_ENGINE_MAX_CHAIN_DEPTH: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(8),
    ),

    // Balance guardrails
    BALANCE_STANDARD_HP_RATIO_CAP: z.preprocess(
      emptyToUndefined,
      z.coerce.number().gt(0).lte(1).default(0.8),
    ),
    BALANCE_MAX_STANDARD_POWER: z.preprocess(
      emptyToUndefined,
      z.coerce.number().positive().default(24),
    ),
    BALANCE_EXCEPTION_MAX_PROC_RATE: z.preprocess(
      emptyToUndefined,
      z.coerce.number().gt(0).lte(1).default(0.2),
    ),
    BALANCE_EXCEPTION_MIN_COST: z.preprocess(
      emptyToUndefined,
      z.coerce.number().nonnegative().default(12),
    ),
    BALANCE_EXCEPTION_MAX_DRAW_WEIGHT: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(10),
    ),

    // Upload & WebSocket
    UPLOAD_MAX_BYTES: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(5242880),
    ),
    UPLOAD_MAX_DIMENSION: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(1024),
    ),
    WS_HEARTBEAT_INTERVAL_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(25000),
    ),
    WS_IDLE_TIMEOUT_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().default(90000),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      if (env.AUTH_DEV_MOCK_ENABLED) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AUTH_DEV_MOCK_ENABLED"],
          message: "AUTH_DEV_MOCK_ENABLED must be false when NODE_ENV is production",
        });
      }
      if (env.AI_DEV_MOCK_ENABLED) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AI_DEV_MOCK_ENABLED"],
          message: "AI_DEV_MOCK_ENABLED must be false when NODE_ENV is production",
        });
      }
    }

    if (!env.AUTH_DEV_MOCK_ENABLED) {
      const requiredAuthKeys = [
        "AUTHENTIK_ISSUER_URL",
        "AUTHENTIK_CLIENT_ID",
        "AUTHENTIK_CLIENT_SECRET",
        "AUTHENTIK_REDIRECT_URI",
      ] as const;
      for (const key of requiredAuthKeys) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when AUTH_DEV_MOCK_ENABLED is false`,
          });
        }
      }
    }

    if (!env.AI_DEV_MOCK_ENABLED) {
      const requiredAiKeys = ["LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_MODEL"] as const;
      for (const key of requiredAiKeys) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when AI_DEV_MOCK_ENABLED is false`,
          });
        }
      }
    }

    if (env.GAME_DEFAULT_HP > env.GAME_MAX_HP_CAP) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["GAME_DEFAULT_HP"],
        message: "GAME_DEFAULT_HP must be less than or equal to GAME_MAX_HP_CAP",
      });
    }

    if (env.GAME_DEFAULT_MP > env.GAME_MAX_MP_CAP) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["GAME_DEFAULT_MP"],
        message: "GAME_DEFAULT_MP must be less than or equal to GAME_MAX_MP_CAP",
      });
    }

    if (env.GAME_INITIAL_HAND_SIZE > env.GAME_MAX_HAND_SIZE) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["GAME_INITIAL_HAND_SIZE"],
        message: "GAME_INITIAL_HAND_SIZE must be less than or equal to GAME_MAX_HAND_SIZE",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return result.data;
}

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export function isAuthentikConfigured(env: Env): boolean {
  return Boolean(
    env.AUTHENTIK_ISSUER_URL &&
      env.AUTHENTIK_CLIENT_ID &&
      env.AUTHENTIK_CLIENT_SECRET &&
      env.AUTHENTIK_REDIRECT_URI,
  );
}

export function isLiteLlmConfigured(env: Env): boolean {
  return Boolean(env.LITELLM_BASE_URL && env.LITELLM_API_KEY && env.LITELLM_MODEL);
}
