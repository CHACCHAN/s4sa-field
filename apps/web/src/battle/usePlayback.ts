import type { BattleEvent, MaskedMatchView } from "@s4sa-field/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { readPref, writePref } from "../lib/prefs";
import { playSound } from "../sound/player";
import { cueForEvent } from "../sound/score";
import { getStatusMeta } from "./labels";
import type { HpImpact } from "./PlayerHud";
import {
  applyEventToView,
  didViewerWin,
  hpChanges,
  type PlaybackStep,
  planPlayback,
} from "./playback";
import type { QueuedVfxEvent } from "./VfxCanvas";

const FAST_KEY = "s4sa.battle.fast";

export function readFastSetting(): boolean {
  return readPref(FAST_KEY) === "1";
}

export function writeFastSetting(fast: boolean): void {
  writePref(FAST_KEY, fast ? "1" : "0");
}

/** 相手の並びの最大幅（max-w-4xl） */
const OPPONENT_ROW_PX = 896;

/** 盤面の中での、演出の出どころと当たる場所。 */
function positionOf(playerId: string | undefined, view: MaskedMatchView): { x: number; y: number } {
  if (!playerId || playerId === view.viewerPlayerId) return { x: 0.5, y: 0.94 };
  const opponents = view.players.filter((p) => p.id !== view.viewerPlayerId);
  const index = opponents.findIndex((p) => p.id === playerId);
  // 広い画面では、相手の並びは中央の決まった幅に収まる
  const spread = Math.min(1, OPPONENT_ROW_PX / window.innerWidth);
  const x = (Math.max(0, index) + 0.5) / opponents.length;
  return { x: 0.5 + (x - 0.5) * spread, y: 0.12 };
}

function mergeEvents(shown: BattleEvent[], added: readonly BattleEvent[]): BattleEvent[] {
  const lastSeq = shown.at(-1)?.seq ?? 0;
  const fresh = added.filter((event) => event.seq > lastSeq);
  return fresh.length > 0 ? [...shown, ...fresh] : shown;
}

/**
 * サーバーから届いた最新の盤面を預かり、出来事を順に見せながら追いつかせる。
 * `view` は「いま見せている盤面」で、`playing` の間は操作を受け付けない。
 */
export function usePlayback({
  initialView,
  initialEvents,
  fast,
  onMatchFinished,
}: {
  initialView: MaskedMatchView;
  initialEvents: BattleEvent[];
  fast: boolean;
  onMatchFinished?: (finalView: MaskedMatchView) => void;
}) {
  const [view, setView] = useState(initialView);
  const [events, setEvents] = useState(initialEvents);
  const [playing, setPlaying] = useState(false);
  const [impacts, setImpacts] = useState<Record<string, HpImpact>>({});
  const [vfxQueue, setVfxQueue] = useState<QueuedVfxEvent[]>([]);

  /** 送信時に使う、サーバー側の最新の版 */
  const versionRef = useRef(initialView.version);
  const lastEventSeqRef = useRef(initialView.lastEventSeq);
  const latestRef = useRef(initialView);
  const shownRef = useRef(initialView);
  const stepsRef = useRef<PlaybackStep[]>([]);
  const timerRef = useRef<number | null>(null);
  const finishedRef = useRef(initialView.phase === "finished");
  const fastRef = useRef(fast);
  fastRef.current = fast;
  const onFinishedRef = useRef(onMatchFinished);
  onFinishedRef.current = onMatchFinished;

  const show = useCallback((next: MaskedMatchView) => {
    shownRef.current = next;
    setView(next);
  }, []);

  const settle = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    const rest = stepsRef.current.map((step) => step.event);
    stepsRef.current = [];
    if (rest.length > 0) setEvents((prev) => mergeEvents(prev, rest));
    show(latestRef.current);
    setPlaying(false);
    if (latestRef.current.phase === "finished" && !finishedRef.current) {
      finishedRef.current = true;
      playSound(didViewerWin(latestRef.current) ? "win" : "lose");
      onFinishedRef.current?.(latestRef.current);
    }
  }, [show]);

  const advance = useCallback(() => {
    timerRef.current = null;
    // 見ていない間に溜め込まない
    if (document.hidden) {
      settle();
      return;
    }
    while (true) {
      const step = stepsRef.current.shift();
      if (!step) {
        settle();
        return;
      }
      const { event, holdMs } = step;
      const before = shownRef.current;
      const after = applyEventToView(before, event, latestRef.current);
      show(after);
      setEvents((prev) => mergeEvents(prev, [event]));

      const cue = cueForEvent(event, (statusId) => getStatusMeta(statusId).helpful);
      if (cue) playSound(cue);

      const changes = hpChanges(before, after);
      if (changes.length > 0) {
        setImpacts((prev) => ({
          ...prev,
          ...Object.fromEntries(
            changes.map(({ playerId, delta }) => [playerId, { seq: event.seq, delta }]),
          ),
        }));
      }
      const { vfxPreset } = event;
      if (event.type === "vfx.emitted" && vfxPreset) {
        setVfxQueue((prev) => [
          ...prev.slice(-24),
          {
            seq: event.seq,
            preset: vfxPreset,
            sourceNorm: positionOf(event.actorId, after),
            targetNorm: positionOf(event.targetId, after),
          },
        ]);
      }
      if (holdMs > 0) {
        timerRef.current = window.setTimeout(advance, holdMs);
        return;
      }
    }
  }, [settle, show]);

  /** 古い返事なら無視して false を返す。 */
  const receive = useCallback(
    (nextView: MaskedMatchView, incoming: readonly BattleEvent[]): boolean => {
      if (nextView.version < versionRef.current) return false;
      const fresh = incoming.filter((event) => event.seq > lastEventSeqRef.current);
      versionRef.current = nextView.version;
      lastEventSeqRef.current = Math.max(lastEventSeqRef.current, nextView.lastEventSeq);
      latestRef.current = nextView;

      // 見せ残しと合わせて割り当て直し、続けて届いても上限の時間を超えないようにする
      const pending = stepsRef.current.map((step) => step.event);
      stepsRef.current = planPlayback([...pending, ...fresh], fastRef.current);
      if (timerRef.current !== null) return true;
      if (stepsRef.current.length === 0) {
        settle();
      } else {
        setPlaying(true);
        advance();
      }
      return true;
    },
    [advance, settle],
  );

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    },
    [],
  );

  return {
    view,
    events,
    playing,
    impacts,
    vfxQueue,
    receive,
    skip: settle,
    versionRef,
    lastEventSeqRef,
  };
}
