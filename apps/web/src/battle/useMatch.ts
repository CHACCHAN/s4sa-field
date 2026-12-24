import type { BattleEvent, MaskedMatchView, WsSignal } from "@s4sa-field/shared";
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../context/AppContext";
import { ApiRequestError, api, type MatchActionCommandInput, type MatchResponse } from "../lib/api";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import type { Clock } from "./gauges";
import { usePlayback } from "./usePlayback";

export type MatchMode = "practice" | "online" | "tournament";

/** 締め切りまでの残り秒数。持ち時間が無ければ null。 */
function useRemainingSec(deadlineAt: string | null): number | null {
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  useEffect(() => {
    const deadlineMs = deadlineAt ? Date.parse(deadlineAt) : Number.NaN;
    if (!Number.isFinite(deadlineMs)) {
      setRemainingSec(null);
      return;
    }
    const update = () => {
      setRemainingSec(Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [deadlineAt]);
  return remainingSec;
}

/** 対戦の通信をまとめて受け持つ。画面は「いま見せている盤面」と、行動を送る関数だけを使う。 */
export function useMatch({
  mode,
  initialView,
  initialEvents,
  initialTurnDeadlineAt,
  heartbeatIntervalMs,
  fast,
  onMatchFinished,
}: {
  mode: MatchMode;
  initialView: MaskedMatchView;
  initialEvents: BattleEvent[];
  initialTurnDeadlineAt: string | null;
  heartbeatIntervalMs?: number;
  fast: boolean;
  onMatchFinished?: (finalView: MaskedMatchView) => void;
}) {
  const { publicConfig } = useApp();
  const [turnDeadlineAt, setTurnDeadlineAt] = useState(initialTurnDeadlineAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { receive, versionRef, lastEventSeqRef, ...playback } = usePlayback({
    initialView,
    initialEvents,
    fast,
    timed: mode !== "practice",
    onMatchFinished,
  });
  const { view, playing } = playback;
  const { matchId } = view;
  const isFinished = !playing && view.phase === "finished";

  const apply = useCallback(
    (res: MatchResponse) => {
      if (receive(res.view, res.events)) setTurnDeadlineAt(res.turnDeadlineAt ?? null);
    },
    [receive],
  );

  const sync = useCallback(async () => {
    try {
      apply(await api.getMatchState(matchId, lastEventSeqRef.current));
    } catch {
      // 一時的な失敗は、次の知らせか再接続のときにやり直す
    }
  }, [apply, lastEventSeqRef, matchId]);

  const wsEnabled = mode !== "practice" && !isFinished;
  const wsStatus = useSignalSocket(wsEnabled ? `/ws/matches/${matchId}` : null, {
    enabled: wsEnabled,
    heartbeatIntervalMs,
    onSignal: (signal: WsSignal) => {
      const isNews =
        signal.type === "match.updated" &&
        signal.matchId === matchId &&
        signal.version > versionRef.current;
      if (isNews) void sync();
    },
    onReconnectSync: () => void sync(),
  });

  const send = useCallback(
    async (request: () => Promise<MatchResponse>) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        apply(await request());
      } catch (err) {
        setError(describeError(err, "行動を送れませんでした。もう一度お試しください。"));
        if (err instanceof ApiRequestError && err.status === 409) await sync();
      } finally {
        setBusy(false);
      }
    },
    [apply, busy, sync],
  );

  const act = (command: MatchActionCommandInput) =>
    void send(() => api.submitMatchAction(matchId, versionRef.current, command));
  const defend = (cardIndexes: readonly number[]) =>
    void send(() => api.submitMatchDefense(matchId, versionRef.current, cardIndexes));

  const totalSec =
    view.phase === "defense_prompt"
      ? publicConfig?.game.defenseTimeoutSec
      : publicConfig?.game.turnTimeoutSec;
  const endsAt = turnDeadlineAt ? Date.parse(turnDeadlineAt) : Number.NaN;
  /** いま選んでいる人の持ち時間。無制限の対戦や、見せている途中では無い */
  const clock: Clock | null =
    !playing && !isFinished && totalSec && Number.isFinite(endsAt) ? { endsAt, totalSec } : null;

  return {
    ...playback,
    isFinished,
    clock,
    remainingSec: useRemainingSec(view.phase === "finished" ? null : turnDeadlineAt),
    connectionLost: wsEnabled && wsStatus === "reconnecting",
    busy,
    error,
    clearError: () => setError(null),
    act,
    defend,
  };
}
