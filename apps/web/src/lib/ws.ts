import { type WsSignal, wsSignalSchema } from "@s4sa-field/shared";
import { useEffect, useRef, useState } from "react";

export type SignalSocketStatus = "idle" | "connecting" | "open" | "reconnecting" | "closed";

export interface UseSignalSocketOptions {
  enabled: boolean;
  heartbeatIntervalMs?: number;
  onSignal: (signal: WsSignal) => void;
  onReconnectSync?: () => void;
}

export function useSignalSocket(
  path: string | null,
  options: UseSignalSocketOptions,
): SignalSocketStatus {
  const { enabled, heartbeatIntervalMs = 25000, onSignal, onReconnectSync } = options;
  const [status, setStatus] = useState<SignalSocketStatus>("idle");

  const onSignalRef = useRef(onSignal);
  onSignalRef.current = onSignal;
  const onReconnectSyncRef = useRef(onReconnectSync);
  onReconnectSyncRef.current = onReconnectSync;

  useEffect(() => {
    if (!enabled || !path || typeof window === "undefined") {
      setStatus("idle");
      return;
    }

    let disposed = false;
    let attempt = 0;
    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const clearTimers = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${protocol}//${window.location.host}${path}`;
      setStatus(attempt === 0 ? "connecting" : "reconnecting");

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (disposed) {
          ws?.close();
          return;
        }
        attempt = 0;
        setStatus("open");
        // Always perform authoritative REST sync on open/reconnect.
        onReconnectSyncRef.current?.();

        const safeInterval = Math.max(5000, heartbeatIntervalMs);
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, safeInterval);
      };

      ws.onmessage = (event) => {
        if (disposed || typeof event.data !== "string") return;
        try {
          const parsed = JSON.parse(event.data) as unknown;
          const result = wsSignalSchema.safeParse(parsed);
          if (result.success) {
            if (result.data.type === "pong") {
              return;
            }
            onSignalRef.current(result.data);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        // Close handler triggers reconnect
      };

      ws.onclose = () => {
        clearTimers();
        if (disposed) {
          setStatus("closed");
          return;
        }
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      attempt += 1;
      const delayMs = Math.min(10000, 600 * 2 ** Math.min(attempt, 4));
      setStatus("reconnecting");
      reconnectTimer = window.setTimeout(() => {
        connect();
      }, delayMs);
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      ws = null;
      setStatus("closed");
    };
  }, [enabled, heartbeatIntervalMs, path]);

  return status;
}
