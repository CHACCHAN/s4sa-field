import type { BattleEvent, MaskedMatchView } from "@s4sa-field/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { readPref, writePref } from "../lib/prefs";
import { playSound } from "../sound/player";
import { cueForEvent } from "../sound/score";
import { getStatusMeta } from "./labels";
import type { HpImpact } from "./PlayerHud";
import {
  applyEventToView,
  blowsToAccept,
  didViewerWin,
  hpChanges,
  MAX_PLAYBACK_MS,
  type PlaybackStep,
  planPlayback,
} from "./playback";
import type { QueuedVfxEvent } from "./VfxCanvas";

/** 持ち時間のある対戦で、「受け入れる」を押さなくても先へ進むまでの時間 */
const AUTO_ACCEPT_MS = 5000;

const FAST_KEY = "s4sa.battle.fast";

export function readFastSetting(): boolean {
  return readPref(FAST_KEY) === "1";
}

export function writeFastSetting(fast: boolean): void {
  writePref(FAST_KEY, fast ? "1" : "0");
}

/** 演出の出どころと当たる場所。画面のどこに座席があるかを、その場で測る。 */
function positionOf(playerId: string | undefined): { x: number; y: number } {
  const seat = playerId
    ? document.querySelector(`[data-seat="${CSS.escape(playerId)}"]`)?.getBoundingClientRect()
    : undefined;
  if (!seat) return { x: 0.5, y: 0.5 };
  return {
    x: (seat.left + seat.width / 2) / window.innerWidth,
    y: (seat.top + seat.height / 2) / window.innerHeight,
  };
}

function mergeEvents(shown: BattleEvent[], added: readonly BattleEvent[]): BattleEvent[] {
  const lastSeq = shown.at(-1)?.seq ?? 0;
  const fresh = added.filter((event) => event.seq > lastSeq);
  return fresh.length > 0 ? [...shown, ...fresh] : shown;
}

/**
 * サーバーから届いた最新の盤面を預かり、出来事を順に見せながら追いつかせる。
 * `view` は「いま見せている盤面」で、`playing` の間は操作を受け付けない。
 * 自分が何かを受けたところでは `awaiting` になって止まり、`accept` で続きへ進む。
 */
export function usePlayback({
  initialView,
  initialEvents,
  fast,
  timed,
  onMatchFinished,
}: {
  initialView: MaskedMatchView;
  initialEvents: BattleEvent[];
  fast: boolean;
  /** 持ち時間のある対戦か */
  timed: boolean;
  onMatchFinished?: (finalView: MaskedMatchView) => void;
}) {
  const [view, setView] = useState(initialView);
  const [events, setEvents] = useState(initialEvents);
  const [playing, setPlaying] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [impacts, setImpacts] = useState<Record<string, HpImpact>>({});
  const [vfxQueue, setVfxQueue] = useState<QueuedVfxEvent[]>([]);

  /** 送信時に使う、サーバー側の最新の版 */
  const versionRef = useRef(initialView.version);
  const lastEventSeqRef = useRef(initialView.lastEventSeq);
  const latestRef = useRef(initialView);
  const shownRef = useRef(initialView);
  const stepsRef = useRef<PlaybackStep[]>([]);
  const timerRef = useRef<number | null>(null);
  const awaitingRef = useRef(false);
  const blowsRef = useRef(new Set<number>());
  const finishedRef = useRef(initialView.phase === "finished");
  const fastRef = useRef(fast);
  fastRef.current = fast;
  const onFinishedRef = useRef(onMatchFinished);
  onFinishedRef.current = onMatchFinished;

  const show = useCallback((next: MaskedMatchView) => {
    shownRef.current = next;
    setView(next);
  }, []);

  /** 時計と「受け入れる」待ちを片づける */
  const stopWaiting = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    awaitingRef.current = false;
    setAwaiting(false);
  }, []);

  const settle = useCallback(() => {
    stopWaiting();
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
  }, [show, stopWaiting]);

  /** 次の出来事へ進む。`toBlow` なら、自分が何かを受けるところまで一気に進む。 */
  const advance = useCallback(
    (toBlow = false) => {
      stopWaiting();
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

        const isBlow = blowsRef.current.has(event.seq);
        if (toBlow && !isBlow && stepsRef.current.length > 0) continue;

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
              sourceNorm: positionOf(event.actorId),
              targetNorm: positionOf(event.targetId),
            },
          ]);
        }
        if (isBlow) {
          awaitingRef.current = true;
          setAwaiting(true);
          if (timed) timerRef.current = window.setTimeout(() => advance(), AUTO_ACCEPT_MS);
          return;
        }
        if (holdMs > 0) {
          timerRef.current = window.setTimeout(() => advance(), holdMs);
          return;
        }
      }
    },
    [settle, show, stopWaiting, timed],
  );

  /** 古い返事なら無視して false を返す。 */
  const receive = useCallback(
    (nextView: MaskedMatchView, incoming: readonly BattleEvent[]): boolean => {
      if (nextView.version < versionRef.current) return false;
      const fresh = incoming.filter((event) => event.seq > lastEventSeqRef.current);
      const { phase, waitingForPlayerId } = latestRef.current;
      const answered = phase === "defense_prompt" && waitingForPlayerId === nextView.viewerPlayerId;
      versionRef.current = nextView.version;
      lastEventSeqRef.current = Math.max(lastEventSeqRef.current, nextView.lastEventSeq);
      latestRef.current = nextView;

      // 見せ残しと合わせて割り当て直し、続けて届いても上限の時間を超えないようにする
      const pending = stepsRef.current.map((step) => step.event);
      stepsRef.current = planPlayback(
        [...pending, ...fresh],
        fastRef.current,
        timed ? MAX_PLAYBACK_MS.timed : MAX_PLAYBACK_MS.practice,
      );
      for (const seq of blowsToAccept(fresh, nextView.viewerPlayerId, answered)) {
        blowsRef.current.add(seq);
      }
      if (timerRef.current !== null || awaitingRef.current) return true;
      if (stepsRef.current.length === 0) {
        settle();
      } else {
        setPlaying(true);
        advance();
      }
      return true;
    },
    [advance, settle, timed],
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
    awaiting,
    impacts,
    vfxQueue,
    receive,
    /** 受けたことを確かめて、続きへ進む */
    accept: () => advance(),
    /** いま見せている出来事を切り上げて、次を見せる */
    next: () => advance(),
    skip: () => advance(true),
    versionRef,
    lastEventSeqRef,
  };
}
