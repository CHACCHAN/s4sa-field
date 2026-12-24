import type { PublicConfig } from "@s4sa-field/shared";
import { type Env, isAuthentikConfigured, isLiteLlmConfigured } from "./env";

export function buildPublicConfig(env: Env): PublicConfig {
  return {
    appBaseUrl: env.APP_BASE_URL,
    auth: {
      authentikEnabled: isAuthentikConfigured(env),
      devMockEnabled: env.AUTH_DEV_MOCK_ENABLED && env.NODE_ENV !== "production",
      guestSessionTtlSec: env.GUEST_SESSION_TTL_SEC,
    },
    ai: {
      enabled:
        isLiteLlmConfigured(env) || (env.AI_DEV_MOCK_ENABLED && env.NODE_ENV !== "production"),
      devMockEnabled: env.AI_DEV_MOCK_ENABLED && env.NODE_ENV !== "production",
      rateLimitPerMin: env.AI_RATE_LIMIT_PER_MIN,
    },
    game: {
      defaultHp: env.GAME_DEFAULT_HP,
      maxHpCap: env.GAME_MAX_HP_CAP,
      defaultMp: env.GAME_DEFAULT_MP,
      maxMpCap: env.GAME_MAX_MP_CAP,
      defaultGold: env.GAME_DEFAULT_GOLD,
      initialHandSize: env.GAME_INITIAL_HAND_SIZE,
      maxHandSize: env.GAME_MAX_HAND_SIZE,
      turnDraw: env.GAME_TURN_DRAW,
      turnIncome: env.GAME_TURN_INCOME,
      maxPlayers: env.GAME_MAX_PLAYERS,
      turnTimeoutSec: env.GAME_TURN_TIMEOUT_SEC,
      defenseTimeoutSec: env.GAME_DEFENSE_TIMEOUT_SEC,
      engineMaxSteps: env.GAME_ENGINE_MAX_STEPS,
      engineMaxChainDepth: env.GAME_ENGINE_MAX_CHAIN_DEPTH,
    },
    balance: {
      standardHpRatioCap: env.BALANCE_STANDARD_HP_RATIO_CAP,
      maxStandardPower: env.BALANCE_MAX_STANDARD_POWER,
      exceptionMaxProcRate: env.BALANCE_EXCEPTION_MAX_PROC_RATE,
      exceptionMinCost: env.BALANCE_EXCEPTION_MIN_COST,
      exceptionMaxDrawWeight: env.BALANCE_EXCEPTION_MAX_DRAW_WEIGHT,
    },
    upload: {
      maxBytes: env.UPLOAD_MAX_BYTES,
      maxDimension: env.UPLOAD_MAX_DIMENSION,
    },
    ws: {
      heartbeatIntervalMs: env.WS_HEARTBEAT_INTERVAL_MS,
      idleTimeoutMs: env.WS_IDLE_TIMEOUT_MS,
    },
  };
}
