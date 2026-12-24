import { createApp } from "./app";
import { getEnv } from "./config/env";
import { loadRootEnv } from "./config/load-env";
import { checkDbHealth, createDbClient, runMigrations } from "./infra/db";
import { createLogger, serializeError } from "./infra/logger";
import { checkRedisHealth, createRedisClient } from "./infra/redis";
import { checkS3Health, createS3Client, createS3ConfigFromEnv, ensureS3Bucket } from "./infra/s3";
import { RedisSignalBus, WsHub } from "./infra/ws-hub";
import { AiService, RedisAiRateLimiter } from "./modules/ai";
import { AssetService, PrismaAssetRepository, S3AssetStorage } from "./modules/asset";
import {
  AuthService,
  PrismaUserRepository,
  RedisSessionStore,
  SESSION_COOKIE_NAME,
  verifySignedCookieValue,
} from "./modules/auth";
import { CardService, PrismaCardRepository } from "./modules/card";
import { EditorService } from "./modules/editor";
import { MatchService, PrismaMatchLogRepository, RedisPracticeMatchStore } from "./modules/match";
import { RedisRoomStore, RoomService } from "./modules/room";
import { PrismaTournamentRepository, TournamentService } from "./modules/tournament";

function extractCookieToken(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

loadRootEnv();

async function main() {
  const env = getEnv();
  const logger = createLogger(env.LOG_LEVEL);

  logger.info("Starting S4SA Field server", {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    appBaseUrl: env.APP_BASE_URL,
  });

  await runMigrations(env.DATABASE_URL);
  logger.info("Database migrations completed");

  const dbClient = createDbClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL, logger);
  const s3Config = createS3ConfigFromEnv(env);
  const s3 = createS3Client(s3Config);

  try {
    await ensureS3Bucket(s3, s3Config.bucket, logger);
  } catch (err) {
    logger.warn("Failed to ensure S3 bucket on startup (continuing)", {
      bucket: s3Config.bucket,
      error: serializeError(err),
    });
  }

  const sessionStore = new RedisSessionStore(redis);
  const userRepository = new PrismaUserRepository(dbClient.db);
  const signalBus = new RedisSignalBus(redis, logger);
  const authService = new AuthService({
    env,
    sessionStore,
    userRepository,
    logger,
  });

  const cardRepository = new PrismaCardRepository(dbClient.db);
  const cardService = new CardService({
    env,
    repository: cardRepository,
  });

  const editorService = new EditorService({ env });

  const assetRepository = new PrismaAssetRepository(dbClient.db);
  const assetStorage = new S3AssetStorage(s3, s3Config.bucket);
  const assetService = new AssetService({
    env,
    repository: assetRepository,
    storage: assetStorage,
    logger,
  });

  const aiRateLimiter = new RedisAiRateLimiter(redis);
  const aiService = new AiService({
    env,
    editorService,
    rateLimiter: aiRateLimiter,
    logger,
  });

  const matchStore = new RedisPracticeMatchStore(redis);
  const matchLogRepository = new PrismaMatchLogRepository(dbClient.db);
  const matchService = new MatchService({
    env,
    store: matchStore,
    matchLogRepository,
    signalBus,
    logger,
    customCardLoader: (userId, cardIds) => cardService.getCardsForMatch(userId, cardIds),
  });

  const roomStore = new RedisRoomStore(redis);
  const roomService = new RoomService({
    env,
    store: roomStore,
    matchService,
    signalBus,
    logger,
  });

  const tournamentRepository = new PrismaTournamentRepository(dbClient.db);
  const tournamentService = new TournamentService({
    repository: tournamentRepository,
    matchService,
    signalBus,
    logger,
  });

  matchService.setOnMatchFinished(async (record) => {
    if (record.tournamentContext) {
      await tournamentService.handleLinkedMatchFinished(
        record.tournamentContext.tournamentId,
        record.tournamentContext.tournamentMatchId,
        record.state.winnerId,
      );
    }
  });

  const wsHub = new WsHub({
    env,
    signalBus,
    logger,
    resolveUserIdFromCookie: async (cookieHeader) => {
      const signed = extractCookieToken(cookieHeader, SESSION_COOKIE_NAME);
      if (!signed) {
        return null;
      }
      const verified = verifySignedCookieValue(signed, env.SESSION_SIGNING_SECRET);
      if (!verified) {
        return null;
      }
      if (verified.startsWith("g:") && verified.length > 2) {
        const resolved = await authService.resolveSession("guest", verified.slice(2));
        return resolved?.user.id ?? null;
      }
      if (verified.startsWith("a:") && verified.length > 2) {
        const resolved = await authService.resolveSession("auth", verified.slice(2));
        return resolved?.user.id ?? null;
      }
      return null;
    },
    canAccessMatch: (userId, matchId) => matchService.canViewMatch(userId, matchId),
  });

  const app = createApp({
    env,
    logger,
    sessionStore,
    userRepository,
    cardRepository,
    cardService,
    editorService,
    assetRepository,
    assetStorage,
    assetService,
    aiRateLimiter,
    aiService,
    matchStore,
    matchLogRepository,
    matchService,
    roomStore,
    roomService,
    tournamentRepository,
    tournamentService,
    signalBus,
    wsHub,
    health: {
      checkDb: () => checkDbHealth(dbClient.db),
      checkRedis: () => checkRedisHealth(redis),
      checkS3: () => checkS3Health(s3, s3Config.bucket),
    },
  });

  const timeoutTimer = setInterval(() => {
    void matchService.tickExpiredMatches().catch((err) => {
      logger.warn("Error in turn timeout ticker", { error: serializeError(err) });
    });
  }, 5_000);
  if (typeof timeoutTimer.unref === "function") {
    timeoutTimer.unref();
  }

  const server = Bun.serve({
    hostname: "0.0.0.0",
    port: env.PORT,
    fetch: app.fetch,
    websocket: wsHub.websocket,
  });

  logger.info("Server listening", { url: server.url.toString() });

  const shutdown = async (signal: string) => {
    logger.info("Shutting down server", { signal });
    clearInterval(timeoutTimer);
    wsHub.close();
    server.stop(true);
    await Promise.allSettled([signalBus.close(), dbClient.close(), redis.quit()]);
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      message: "Fatal startup error",
      error: serializeError(err),
    }),
  );
  process.exit(1);
});
