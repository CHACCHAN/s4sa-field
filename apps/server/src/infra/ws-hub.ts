import type { WsSignal } from "@s4sa-field/shared";
import { wsClientMessageSchema } from "@s4sa-field/shared";
import { Hono } from "hono";
import { createBunWebSocket } from "hono/bun";
import type { WSContext } from "hono/ws";
import type Redis from "ioredis";
import type { Env } from "../config/env";
import type { Logger } from "./logger";

export type SignalHandler = (signal: WsSignal) => void;

export interface SignalBus {
  publish(channel: string, signal: WsSignal): Promise<void>;
  subscribe(channel: string, handler: SignalHandler): () => void;
  close(): Promise<void>;
}

export const roomSignalChannel = (roomId: string) => `pubsub:room:${roomId}`;
export const matchSignalChannel = (matchId: string) => `pubsub:match:${matchId}`;
export const tournamentSignalChannel = (tournamentId: string) =>
  `pubsub:tournament:${tournamentId}`;

export class InMemorySignalBus implements SignalBus {
  private readonly listeners = new Map<string, Set<SignalHandler>>();

  async publish(channel: string, signal: WsSignal): Promise<void> {
    const handlers = this.listeners.get(channel);
    if (!handlers) {
      return;
    }
    for (const handler of handlers) {
      handler(signal);
    }
  }

  subscribe(channel: string, handler: SignalHandler): () => void {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);

    return () => {
      const current = this.listeners.get(channel);
      if (!current) {
        return;
      }
      current.delete(handler);
      if (current.size === 0) {
        this.listeners.delete(channel);
      }
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class RedisSignalBus implements SignalBus {
  private readonly subscriber: Redis;
  private readonly listeners = new Map<string, Set<SignalHandler>>();
  private closed = false;

  constructor(
    private readonly publisher: Redis,
    private readonly logger?: Logger,
  ) {
    this.subscriber = publisher.duplicate();
    this.subscriber.on("error", (err) => {
      this.logger?.warn("Redis SignalBus subscriber error", { error: err.message });
    });
    this.subscriber.on("message", (channel, message) => {
      const handlers = this.listeners.get(channel);
      if (!handlers || handlers.size === 0) {
        return;
      }
      let parsed: WsSignal;
      try {
        parsed = JSON.parse(message) as WsSignal;
      } catch {
        this.logger?.warn("Failed to parse pubsub signal", { channel });
        return;
      }
      for (const handler of handlers) {
        handler(parsed);
      }
    });
  }

  async publish(channel: string, signal: WsSignal): Promise<void> {
    if (this.closed) {
      return;
    }
    await this.publisher.publish(channel, JSON.stringify(signal));
  }

  subscribe(channel: string, handler: SignalHandler): () => void {
    let set = this.listeners.get(channel);
    const shouldSub = !set;
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);

    if (shouldSub && !this.closed) {
      this.subscriber.subscribe(channel).catch((err) => {
        this.logger?.warn("Failed to subscribe Redis channel", {
          channel,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    return () => {
      const current = this.listeners.get(channel);
      if (!current) {
        return;
      }
      current.delete(handler);
      if (current.size === 0) {
        this.listeners.delete(channel);
        if (!this.closed) {
          this.subscriber.unsubscribe(channel).catch(() => {});
        }
      }
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.listeners.clear();
    await this.subscriber.quit().catch(() => {});
  }
}

interface TrackedConnection {
  ws: WSContext;
  lastActiveAt: number;
  unsubscribe: () => void;
}

export interface WsAuthContext {
  Variables: {
    wsUserId: string | null;
  };
}

export interface WsHubDeps {
  env: Env;
  signalBus: SignalBus;
  logger: Logger;
  resolveUserIdFromCookie(cookieHeader: string | undefined): Promise<string | null>;
  canAccessMatch?: (userId: string, matchId: string) => Promise<boolean>;
}

export class WsHub {
  private readonly bunWs = createBunWebSocket();
  private readonly connections = new Set<TrackedConnection>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: WsHubDeps) {
    const sweepIntervalMs = Math.max(
      5_000,
      Math.min(deps.env.WS_HEARTBEAT_INTERVAL_MS, Math.floor(deps.env.WS_IDLE_TIMEOUT_MS / 2)),
    );
    this.sweepTimer = setInterval(() => {
      this.sweepIdleConnections();
    }, sweepIntervalMs);
    if (typeof this.sweepTimer.unref === "function") {
      this.sweepTimer.unref();
    }
  }

  get websocket() {
    return this.bunWs.websocket;
  }

  private sweepIdleConnections(): void {
    const now = Date.now();
    const timeoutMs = this.deps.env.WS_IDLE_TIMEOUT_MS;
    for (const conn of this.connections) {
      if (now - conn.lastActiveAt > timeoutMs) {
        this.cleanup(conn);
        try {
          conn.ws.close(1000, "Idle timeout");
        } catch {
          // ignore already-closed socket
        }
      }
    }
  }

  private cleanup(conn: TrackedConnection): void {
    if (!this.connections.has(conn)) {
      return;
    }
    this.connections.delete(conn);
    conn.unsubscribe();
  }

  private bindChannelHandlers(channel: string) {
    let tracked: TrackedConnection | null = null;
    return {
      onOpen: (_event: Event, ws: WSContext) => {
        const unsubscribe = this.deps.signalBus.subscribe(channel, (signal) => {
          try {
            ws.send(JSON.stringify(signal));
          } catch {
            // socket closed; cleanup will run on onClose
          }
        });
        tracked = {
          ws,
          lastActiveAt: Date.now(),
          unsubscribe,
        };
        this.connections.add(tracked);
      },
      onMessage: (event: MessageEvent, ws: WSContext) => {
        if (tracked) {
          tracked.lastActiveAt = Date.now();
        }
        const raw = typeof event.data === "string" ? event.data : "";
        if (!raw) {
          return;
        }
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(raw);
        } catch {
          return;
        }
        const msg = wsClientMessageSchema.safeParse(parsedJson);
        if (!msg.success) {
          return;
        }
        if (msg.data.type === "ping") {
          const pong: WsSignal = {
            type: "pong",
            timestamp: new Date().toISOString(),
          };
          try {
            ws.send(JSON.stringify(pong));
          } catch {
            // ignore
          }
        }
      },
      onClose: () => {
        if (tracked) {
          this.cleanup(tracked);
          tracked = null;
        }
      },
      onError: () => {
        if (tracked) {
          this.cleanup(tracked);
          tracked = null;
        }
      },
    };
  }

  createRoutes(): Hono<WsAuthContext> {
    const router = new Hono<WsAuthContext>();

    router.get(
      "/rooms/:roomId",
      async (c, next) => {
        const userId = await this.deps.resolveUserIdFromCookie(c.req.header("cookie"));
        if (!userId) {
          return c.json(
            { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
            401,
          );
        }
        c.set("wsUserId", userId);
        await next();
      },
      this.bunWs.upgradeWebSocket((c) => {
        const roomId = c.req.param("roomId") ?? "";
        return this.bindChannelHandlers(roomSignalChannel(roomId));
      }),
    );

    router.get(
      "/matches/:matchId",
      async (c, next) => {
        const userId = await this.deps.resolveUserIdFromCookie(c.req.header("cookie"));
        if (!userId) {
          return c.json(
            { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
            401,
          );
        }
        const matchId = c.req.param("matchId");
        if (this.deps.canAccessMatch) {
          const allowed = await this.deps.canAccessMatch(userId, matchId);
          if (!allowed) {
            return c.json({ error: { code: "MATCH_FORBIDDEN", message: "Forbidden" } }, 403);
          }
        }
        c.set("wsUserId", userId);
        await next();
      },
      this.bunWs.upgradeWebSocket((c) => {
        const matchId = c.req.param("matchId") ?? "";
        return this.bindChannelHandlers(matchSignalChannel(matchId));
      }),
    );

    router.get(
      "/tournaments/:tournamentId",
      this.bunWs.upgradeWebSocket((c) => {
        const tournamentId = c.req.param("tournamentId") ?? "";
        return this.bindChannelHandlers(tournamentSignalChannel(tournamentId));
      }),
    );

    return router;
  }

  close(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    for (const conn of this.connections) {
      this.cleanup(conn);
      try {
        conn.ws.close(1001, "Server shutting down");
      } catch {
        // ignore
      }
    }
  }
}
