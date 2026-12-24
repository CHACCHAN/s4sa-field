import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ApiError } from "@s4sa-field/shared";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";
import type { Env } from "./config/env";
import { buildPublicConfig } from "./config/public-config";
import { type Logger, serializeError } from "./infra/logger";
import type { SignalBus, WsHub } from "./infra/ws-hub";
import { type AiRateLimiter, AiService, createAiRoutes, InMemoryAiRateLimiter } from "./modules/ai";
import {
  type AssetRepository,
  AssetService,
  type AssetStorage,
  createAssetRoutes,
  InMemoryAssetRepository,
  InMemoryAssetStorage,
} from "./modules/asset";
import {
  type AuthEnv,
  AuthService,
  createAttachSessionMiddleware,
  createAuthRoutes,
  type SessionStore,
  type UserRepository,
} from "./modules/auth";
import {
  type CardRepository,
  CardService,
  createCardRoutes,
  InMemoryCardRepository,
} from "./modules/card";
import { createEditorRoutes, EditorService } from "./modules/editor";
import {
  createMatchRoutes,
  InMemoryPracticeMatchStore,
  type MatchLogRepository,
  MatchService,
  type MatchStore,
} from "./modules/match";
import { createRoomRoutes, InMemoryRoomStore, RoomService, type RoomStore } from "./modules/room";
import {
  createRankingRoutes,
  createTournamentRoutes,
  InMemoryTournamentRepository,
  type TournamentRepository,
  TournamentService,
} from "./modules/tournament";

export interface HealthChecks {
  checkDb(): Promise<boolean>;
  checkRedis(): Promise<boolean>;
  checkS3?: () => Promise<boolean>;
}

export interface AppDeps {
  env: Env;
  logger: Logger;
  sessionStore: SessionStore;
  userRepository: UserRepository;
  cardRepository?: CardRepository;
  cardService?: CardService;
  editorService?: EditorService;
  assetRepository?: AssetRepository;
  assetStorage?: AssetStorage;
  assetService?: AssetService;
  aiRateLimiter?: AiRateLimiter;
  aiService?: AiService;
  matchStore?: MatchStore;
  matchLogRepository?: MatchLogRepository;
  matchService?: MatchService;
  roomStore?: RoomStore;
  roomService?: RoomService;
  tournamentRepository?: TournamentRepository;
  tournamentService?: TournamentService;
  signalBus?: SignalBus;
  wsHub?: WsHub;
  health: HealthChecks;
  fetchFn?: typeof fetch;
  staticDir?: string;
}

function resolveDefaultStaticDir(env: Env): string | null {
  if (env.STATIC_DIR) {
    const abs = resolve(env.STATIC_DIR);
    return existsSync(join(abs, "index.html")) ? abs : null;
  }

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), "apps/web/dist"),
    resolve(process.cwd(), "../web/dist"),
    resolve(currentDir, "../../web/dist"),
    resolve(currentDir, "../../../web/dist"),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "index.html"))) {
      return candidate;
    }
  }
  return null;
}

export function createApp(deps: AppDeps): Hono<AuthEnv> {
  const { env, logger } = deps;
  const app = new Hono<AuthEnv>();

  const publicConfig = buildPublicConfig(env);
  const authService = new AuthService({
    env,
    sessionStore: deps.sessionStore,
    userRepository: deps.userRepository,
    logger,
    fetchFn: deps.fetchFn,
  });

  const cardService =
    deps.cardService ??
    new CardService({
      env,
      repository: deps.cardRepository ?? new InMemoryCardRepository(),
    });

  const editorService = deps.editorService ?? new EditorService({ env });

  const assetService =
    deps.assetService ??
    new AssetService({
      env,
      repository: deps.assetRepository ?? new InMemoryAssetRepository(),
      storage: deps.assetStorage ?? new InMemoryAssetStorage(),
      logger,
    });

  const aiService =
    deps.aiService ??
    new AiService({
      env,
      editorService,
      rateLimiter: deps.aiRateLimiter ?? new InMemoryAiRateLimiter(),
      logger,
      fetchFn: deps.fetchFn,
    });

  const matchService =
    deps.matchService ??
    new MatchService({
      env,
      store: deps.matchStore ?? new InMemoryPracticeMatchStore(),
      matchLogRepository: deps.matchLogRepository,
      signalBus: deps.signalBus,
      logger,
      customCardLoader: (userId, cardIds) => cardService.getCardsForMatch(userId, cardIds),
    });

  if (deps.matchService && deps.cardService) {
    matchService.setCustomCardLoader((userId, cardIds) =>
      cardService.getCardsForMatch(userId, cardIds),
    );
  }

  const roomService =
    deps.roomService ??
    new RoomService({
      env,
      store: deps.roomStore ?? new InMemoryRoomStore(),
      matchService,
      signalBus: deps.signalBus,
      logger,
    });

  const tournamentService =
    deps.tournamentService ??
    new TournamentService({
      repository: deps.tournamentRepository ?? new InMemoryTournamentRepository(),
      matchService,
      signalBus: deps.signalBus,
      logger,
    });

  if (!deps.tournamentService) {
    matchService.setOnMatchFinished(async (record) => {
      if (record.tournamentContext) {
        await tournamentService.handleLinkedMatchFinished(
          record.tournamentContext.tournamentId,
          record.tournamentContext.tournamentMatchId,
          record.state.winnerId,
        );
      }
    });
  }

  app.onError((err, c) => {
    logger.error("Unhandled server error", {
      path: c.req.path,
      method: c.req.method,
      error: serializeError(err),
    });
    const body: ApiError = {
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      },
    };
    return c.json(body, 500);
  });

  if (env.CORS_ORIGIN.trim().length > 0) {
    const allowedOrigins = env.CORS_ORIGIN.split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0);
    app.use(
      "/api/*",
      cors({
        origin: (origin) => (allowedOrigins.includes(origin) ? origin : undefined),
        credentials: true,
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
      }),
    );
  }

  app.use("/api/*", createAttachSessionMiddleware(env, authService));

  // Health endpoints
  app.get("/healthz", (c) => {
    return c.json(
      {
        status: "ok",
        timestamp: new Date().toISOString(),
      },
      200,
    );
  });

  app.get("/readyz", async (c) => {
    const [dbOk, redisOk, s3Ok] = await Promise.all([
      deps.health.checkDb(),
      deps.health.checkRedis(),
      deps.health.checkS3 ? deps.health.checkS3() : Promise.resolve(true),
    ]);

    const ready = dbOk && redisOk;
    return c.json(
      {
        status: ready ? "ready" : "not_ready",
        timestamp: new Date().toISOString(),
        checks: {
          db: dbOk ? "ok" : "error",
          redis: redisOk ? "ok" : "error",
          s3: deps.health.checkS3 ? (s3Ok ? "ok" : "degraded") : "skipped",
        },
      },
      ready ? 200 : 503,
    );
  });

  // WebSocket signal gateway
  if (deps.wsHub) {
    app.route("/ws", deps.wsHub.createRoutes());
  }

  // Public config endpoint (non-secret values only)
  app.get("/api/config/public", (c) => {
    return c.json(publicConfig, 200);
  });

  // All module REST routes
  app.route("/api/auth", createAuthRoutes(env, authService, logger));
  app.route("/api/cards", createCardRoutes(cardService, logger));
  app.route("/api/editor", createEditorRoutes(editorService, logger));
  app.route("/api/assets", createAssetRoutes(assetService, logger));
  app.route("/api/ai", createAiRoutes(aiService, logger));
  app.route("/api/matches", createMatchRoutes(matchService, logger));
  app.route("/api/rooms", createRoomRoutes(roomService, logger));
  app.route("/api/tournaments", createTournamentRoutes(tournamentService, logger));
  app.route("/api/rankings", createRankingRoutes(tournamentService, logger));

  // Static SPA serving (production single-container mode)
  const staticDir =
    deps.staticDir !== undefined
      ? existsSync(join(deps.staticDir, "index.html"))
        ? deps.staticDir
        : null
      : resolveDefaultStaticDir(env);

  if (staticDir) {
    app.use("/*", async (c, next) => {
      const path = c.req.path;
      if (
        path.startsWith("/api/") ||
        path === "/api" ||
        path.startsWith("/ws/") ||
        path === "/ws" ||
        path === "/healthz" ||
        path === "/readyz"
      ) {
        await next();
        return;
      }
      return serveStatic({ root: staticDir })(c, next);
    });

    app.get("*", async (c, next) => {
      const path = c.req.path;
      if (
        path.startsWith("/api/") ||
        path === "/api" ||
        path.startsWith("/ws/") ||
        path === "/ws" ||
        path === "/healthz" ||
        path === "/readyz"
      ) {
        await next();
        return;
      }
      return serveStatic({ root: staticDir, path: "index.html" })(c, next);
    });
  }

  app.notFound((c) => {
    const path = c.req.path;
    if (path.startsWith("/api/") || path === "/api") {
      const body: ApiError = {
        error: {
          code: "NOT_FOUND",
          message: "API endpoint not found",
        },
      };
      return c.json(body, 404);
    }
    return c.text("Not Found", 404);
  });

  return app;
}
