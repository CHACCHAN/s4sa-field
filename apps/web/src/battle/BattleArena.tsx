import type { BattleEvent, CardDefinition, MaskedMatchView, WsSignal } from "@s4sa-field/shared";
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Clock,
  Flag,
  Hand,
  Heart,
  Play,
  Radio,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldOff,
  Skull,
  Sparkles,
  Swords,
  Trophy,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Panel, StatusBadge } from "../components/StatusBadge";
import { ApiRequestError, api, type MatchActionCommandInput } from "../lib/api";
import { useSignalSocket } from "../lib/ws";
import { CardTile } from "./CardTile";
import { ELEMENT_META, PHASE_LABELS } from "./labels";
import { PlayerHud } from "./PlayerHud";
import { type QueuedVfxEvent, VfxCanvas } from "./VfxCanvas";

function getEventToneClass(type: BattleEvent["type"]): string {
  switch (type) {
    case "damage.applied":
    case "damage.instant_defeat":
    case "player.defeated":
      return "border-rose-500/30 bg-rose-950/30 text-rose-100";
    case "heal.applied":
    case "card.drawn":
      return "border-emerald-500/30 bg-emerald-950/25 text-emerald-100";
    case "heal.inverted":
    case "status.applied":
    case "status.ticked":
      return "border-purple-500/30 bg-purple-950/25 text-purple-100";
    case "target.redirected":
    case "target.excluded":
    case "target.randomized":
      return "border-amber-400/35 bg-amber-950/30 text-amber-100";
    case "attack.negated":
    case "attack.reflected":
    case "attack.dodged":
    case "defense.resolved":
      return "border-sky-400/30 bg-sky-950/25 text-sky-100";
    case "match.finished":
      return "border-amber-400/50 bg-amber-500/15 text-amber-100 font-semibold";
    case "vfx.emitted":
      return "border-slate-800/60 bg-slate-900/40 text-slate-400";
    default:
      return "border-slate-800/80 bg-[#121826]/75 text-slate-200";
  }
}

function getNormalizedPos(
  playerId: string | undefined,
  viewerId: string,
  opponents: Array<{ id: string }>,
): { x: number; y: number } {
  if (!playerId || playerId === viewerId) {
    return { x: 0.5, y: 0.78 };
  }
  const idx = opponents.findIndex((p) => p.id === playerId);
  if (idx < 0 || opponents.length === 0) {
    return { x: 0.5, y: 0.3 };
  }
  if (opponents.length === 1) {
    return { x: 0.5, y: 0.28 };
  }
  const step = 0.72 / Math.max(1, opponents.length - 1);
  return { x: 0.14 + idx * step, y: 0.28 };
}

function isCardPlayableInAction(
  card: CardDefinition | undefined,
  mp: number,
  gold: number,
  validTargets: string[] | undefined,
): { playable: boolean; reason?: string } {
  if (!card) return { playable: false, reason: "不明カード" };
  if (card.category === "armor" && !card.isAttack) {
    return { playable: false, reason: "防御専用" };
  }
  if (card.isDefense && !card.isAttack && card.targetScope !== "self") {
    return { playable: false, reason: "防御専用" };
  }
  if (card.costMp > mp) {
    return { playable: false, reason: `MP不足 (${card.costMp})` };
  }
  if (card.costGold > gold) {
    return { playable: false, reason: `¥不足 (${card.costGold})` };
  }
  if (card.targetScope === "single" && (!validTargets || validTargets.length === 0)) {
    return { playable: false, reason: "対象なし" };
  }
  return { playable: true };
}

function isCardPlayableInDefense(
  card: CardDefinition | undefined,
  mp: number,
  gold: number,
): { playable: boolean; reason?: string } {
  if (!card) return { playable: false, reason: "不明カード" };
  const canDefend = card.category === "armor" || card.isDefense === true;
  if (!canDefend) {
    return { playable: false, reason: "防御不可" };
  }
  if (card.costMp > mp) {
    return { playable: false, reason: `MP不足 (${card.costMp})` };
  }
  if (card.costGold > gold) {
    return { playable: false, reason: `¥不足 (${card.costGold})` };
  }
  return { playable: true };
}

function formatTeamLabel(teamId: string): string {
  if (teamId === "A" || teamId === "teamA") return "Team A";
  if (teamId === "B" || teamId === "teamB") return "Team B";
  return teamId;
}

export function BattleArena({
  initialView,
  initialEvents,
  initialTurnDeadlineAt = null,
  mode = "practice",
  heartbeatIntervalMs,
  onRestart,
  onBackToSetup,
  onMatchFinished,
}: {
  initialView: MaskedMatchView;
  initialEvents: BattleEvent[];
  initialTurnDeadlineAt?: string | null;
  mode?: "practice" | "online" | "tournament";
  heartbeatIntervalMs?: number;
  onRestart?: () => void;
  onBackToSetup: () => void;
  onMatchFinished?: (finalView: MaskedMatchView) => void;
}) {
  const [view, setView] = useState<MaskedMatchView>(initialView);
  const [events, setEvents] = useState<BattleEvent[]>(initialEvents);
  const [turnDeadlineAt, setTurnDeadlineAt] = useState<string | null>(initialTurnDeadlineAt);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [vfxQueue, setVfxQueue] = useState<QueuedVfxEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [selectedDefenseIndex, setSelectedDefenseIndex] = useState<number | null>(null);

  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exchangeDir, setExchangeDir] = useState<"mp_to_gold" | "gold_to_mp">("gold_to_mp");
  const [exchangeAmount, setExchangeAmount] = useState(2);

  const logEndRef = useRef<HTMLDivElement | null>(null);
  const versionRef = useRef(initialView.version);
  const lastEventSeqRef = useRef(initialView.lastEventSeq);
  const finishedNotifiedRef = useRef(initialView.phase === "finished");
  const onMatchFinishedRef = useRef(onMatchFinished);
  onMatchFinishedRef.current = onMatchFinished;

  versionRef.current = view.version;
  lastEventSeqRef.current = view.lastEventSeq;

  const selfPlayer = useMemo(
    () => view.players.find((p) => p.id === view.viewerPlayerId) ?? view.players[0],
    [view.players, view.viewerPlayerId],
  );

  const opponents = useMemo(
    () => view.players.filter((p) => p.id !== selfPlayer?.id),
    [view.players, selfPlayer?.id],
  );

  const applyMatchPayload = useCallback(
    (nextView: MaskedMatchView, incoming: BattleEvent[], nextDeadline?: string | null) => {
      setView(nextView);
      versionRef.current = nextView.version;
      lastEventSeqRef.current = nextView.lastEventSeq;
      if (nextDeadline !== undefined) {
        setTurnDeadlineAt(nextDeadline);
      }

      if (incoming.length > 0) {
        setEvents((prev) => {
          const seen = new Set(prev.map((e) => e.seq));
          const merged = [...prev];
          for (const ev of incoming) {
            if (!seen.has(ev.seq)) {
              merged.push(ev);
            }
          }
          return merged;
        });

        const nextSelf = nextView.players.find((p) => p.id === nextView.viewerPlayerId);
        const nextOpponents = nextView.players.filter((p) => p.id !== nextSelf?.id);
        const viewerId = nextSelf?.id ?? nextView.viewerPlayerId;

        const newVfx: QueuedVfxEvent[] = [];
        for (const ev of incoming) {
          if (ev.type === "vfx.emitted" && ev.vfxPreset) {
            const cardName = ev.cardId ? nextView.knownCards[ev.cardId]?.name : undefined;
            newVfx.push({
              seq: ev.seq,
              preset: ev.vfxPreset,
              sourceNorm: getNormalizedPos(ev.actorId, viewerId, nextOpponents),
              targetNorm: getNormalizedPos(ev.targetId, viewerId, nextOpponents),
              label: cardName,
            });
          }
        }
        if (newVfx.length > 0) {
          setVfxQueue((prev) => [...prev.slice(-24), ...newVfx]);
        }
      }

      if (nextView.phase === "finished" && !finishedNotifiedRef.current) {
        finishedNotifiedRef.current = true;
        onMatchFinishedRef.current?.(nextView);
      }
    },
    [],
  );

  // Sync initial match VFX once on mount
  useEffect(() => {
    applyMatchPayload(initialView, initialEvents, initialTurnDeadlineAt);
  }, [applyMatchPayload, initialEvents, initialTurnDeadlineAt, initialView]);

  const syncMatchState = useCallback(async () => {
    try {
      const synced = await api.getMatchState(view.matchId, lastEventSeqRef.current);
      applyMatchPayload(synced.view, synced.events, synced.turnDeadlineAt ?? null);
    } catch {
      // Transient sync failure will retry on next signal/reconnect
    }
  }, [applyMatchPayload, view.matchId]);

  const handleSignal = useCallback(
    (signal: WsSignal) => {
      if (signal.type !== "match.updated" || signal.matchId !== view.matchId) {
        return;
      }
      // Skip redundant REST GET if we already applied this version.
      if (signal.version <= versionRef.current) {
        return;
      }
      void syncMatchState();
    },
    [syncMatchState, view.matchId],
  );

  const wsEnabled = (mode === "online" || mode === "tournament") && view.phase !== "finished";
  const wsStatus = useSignalSocket(wsEnabled ? `/ws/matches/${view.matchId}` : null, {
    enabled: wsEnabled,
    heartbeatIntervalMs,
    onSignal: handleSignal,
    onReconnectSync: () => {
      void syncMatchState();
    },
  });

  // Countdown timer from turnDeadlineAt
  useEffect(() => {
    if (!turnDeadlineAt || view.phase === "finished") {
      setRemainingSec(null);
      return;
    }

    const update = () => {
      const deadlineMs = Date.parse(turnDeadlineAt);
      if (!Number.isFinite(deadlineMs)) {
        setRemainingSec(null);
        return;
      }
      const diff = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRemainingSec(diff);
    };

    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [turnDeadlineAt, view.phase]);

  // Auto-scroll battle log to newest event
  const eventCount = events.length;
  useEffect(() => {
    if (eventCount > 0) {
      logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [eventCount]);

  // Reset selections when turn/view advances
  useEffect(() => {
    setSelectedCardIndex(null);
    setSelectedDefenseIndex(null);
    setExchangeOpen(false);
    const firstAliveOpponent = opponents.find((o) => o.alive);
    setSelectedTargetId((prev) => {
      if (prev && opponents.some((o) => o.id === prev && o.alive)) {
        return prev;
      }
      return firstAliveOpponent?.id ?? null;
    });
  }, [opponents]);

  const isMyActionTurn =
    view.phase === "action_select" && view.waitingForPlayerId === selfPlayer?.id;
  const isMyDefenseTurn =
    view.phase === "defense_prompt" && view.waitingForPlayerId === selfPlayer?.id;
  const isFinished = view.phase === "finished";

  const waitingPlayer = view.waitingForPlayerId
    ? view.players.find((p) => p.id === view.waitingForPlayerId)
    : null;

  const selectedCard =
    selectedCardIndex !== null && selfPlayer?.hand?.[selectedCardIndex]
      ? view.knownCards[selfPlayer.hand[selectedCardIndex]]
      : undefined;

  const selectedCardValidTargets =
    selectedCardIndex !== null ? view.validTargetsByCardIndex[selectedCardIndex] : undefined;

  const effectiveTargetId = useMemo(() => {
    if (selectedCard?.targetScope !== "single") {
      return undefined;
    }
    if (selectedTargetId && selectedCardValidTargets?.includes(selectedTargetId)) {
      return selectedTargetId;
    }
    return selectedCardValidTargets?.[0];
  }, [selectedCard, selectedCardValidTargets, selectedTargetId]);

  const handleAction = useCallback(
    async (command: MatchActionCommandInput) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await api.submitMatchAction(view.matchId, versionRef.current, command);
        applyMatchPayload(res.view, res.events, res.turnDeadlineAt ?? null);
      } catch (err) {
        if (err instanceof ApiRequestError) {
          setError(`${err.message} (${err.code})`);
          if (err.status === 409) {
            await syncMatchState();
          }
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("行動の送信に失敗しました");
        }
      } finally {
        setBusy(false);
      }
    },
    [applyMatchPayload, busy, syncMatchState, view.matchId],
  );

  const handleDefense = useCallback(
    async (cardIndex?: number) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await api.submitMatchDefense(view.matchId, versionRef.current, cardIndex);
        applyMatchPayload(res.view, res.events, res.turnDeadlineAt ?? null);
      } catch (err) {
        if (err instanceof ApiRequestError) {
          setError(`${err.message} (${err.code})`);
          if (err.status === 409) {
            await syncMatchState();
          }
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("防御選択の送信に失敗しました");
        }
      } finally {
        setBusy(false);
      }
    },
    [applyMatchPayload, busy, syncMatchState, view.matchId],
  );

  const handleLeave = useCallback(async () => {
    if (busy) return;
    if (isFinished) {
      onBackToSetup();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.leaveMatch(view.matchId);
      applyMatchPayload(res.view, res.events, null);
    } catch {
      onBackToSetup();
    } finally {
      setBusy(false);
    }
  }, [applyMatchPayload, busy, isFinished, onBackToSetup, view.matchId]);

  const incomingAttack = view.pendingAttack;
  const incomingCard = incomingAttack ? view.knownCards[incomingAttack.sourceCardId] : undefined;
  const incomingAttacker = incomingAttack
    ? view.players.find((p) => p.id === incomingAttack.sourcePlayerId)
    : undefined;

  const myHandIds = selfPlayer?.hand ?? [];
  const winnerPlayer = view.winnerId ? view.players.find((p) => p.id === view.winnerId) : null;
  const iWon = Boolean(
    selfPlayer &&
      ((view.winnerTeamId && selfPlayer.teamId === view.winnerTeamId) ||
        view.winnerId === selfPlayer.id),
  );

  const maxExchangeAmount =
    exchangeDir === "gold_to_mp" ? (selfPlayer?.gold ?? 0) : (selfPlayer?.mp ?? 0);

  const activePlayerName = view.players.find((p) => p.id === view.activePlayerId)?.name ?? "—";

  const visibleEvents = useMemo(() => events.filter((ev) => ev.type !== "vfx.emitted"), [events]);

  const isTeamMatch = view.players.some((p) => Boolean(p.teamId));

  return (
    <div className="space-y-4">
      {/* Arena Header Bar */}
      <Panel className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{mode === "practice" ? "セットアップ" : "戻る"}</span>
          </button>
          <StatusBadge tone="amber">ターン {view.turn}</StatusBadge>
          <StatusBadge tone={isMyDefenseTurn ? "rose" : isMyActionTurn ? "emerald" : "cyan"}>
            {PHASE_LABELS[view.phase] ?? view.phase}
          </StatusBadge>
          {isTeamMatch ? <StatusBadge tone="cyan">チーム戦</StatusBadge> : null}
          <StatusBadge tone={view.config.allowExceptionCards ? "violet" : "slate"}>
            例外枠: {view.config.allowExceptionCards ? "許可" : "無効"}
          </StatusBadge>
          {remainingSec !== null ? (
            <StatusBadge tone={remainingSec <= 10 ? "rose" : "slate"}>
              <Clock className="h-3 w-3" />
              <span className="font-mono">残り {remainingSec}s</span>
            </StatusBadge>
          ) : null}
          {mode !== "practice" ? (
            <StatusBadge
              tone={
                wsStatus === "open" ? "emerald" : wsStatus === "reconnecting" ? "amber" : "slate"
              }
            >
              <Radio className="h-3 w-3" />
              <span>{wsStatus === "open" ? "WS 同期中" : wsStatus}</span>
            </StatusBadge>
          ) : null}
          <span className="hidden text-xs text-slate-400 sm:inline">
            手番: <span className="font-semibold text-slate-200">{activePlayerName}</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[10px] text-slate-500 md:inline">
            v{view.version} • seq {view.lastEventSeq}
          </span>
          {!isFinished ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAction({ type: "surrender" })}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>降参</span>
            </button>
          ) : null}
        </div>
      </Panel>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/45 px-4 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Opponent Strip */}
      <div
        className={`grid gap-3 ${
          opponents.length <= 1
            ? "mx-auto max-w-md grid-cols-1"
            : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        }`}
      >
        {opponents.map((opp) => {
          const isTargetable =
            isMyActionTurn &&
            selectedCard?.targetScope === "single" &&
            Boolean(selectedCardValidTargets?.includes(opp.id));
          const isSelected = effectiveTargetId === opp.id && selectedCard?.targetScope === "single";

          return (
            <PlayerHud
              key={opp.id}
              name={opp.name}
              isCpu={opp.isCpu}
              teamId={opp.teamId}
              isActiveTurn={view.activePlayerId === opp.id && !isFinished}
              isAlive={opp.alive}
              hp={opp.hp}
              maxHp={opp.maxHp}
              mp={opp.mp}
              maxMp={opp.maxMp}
              gold={opp.gold}
              handCount={opp.handCount}
              statuses={opp.statuses.map((s) => ({
                statusId: s.statusId,
                turnsRemaining: s.remainingTurns,
                stacks: s.stacks,
              }))}
              isTargetable={isTargetable || (!selectedCard && opp.alive && isMyActionTurn)}
              isSelectedTarget={isSelected}
              onSelect={() => setSelectedTargetId(opp.id)}
            />
          );
        })}
      </div>

      {/* Center Stage: VFX Canvas + Battle Log */}
      <Panel
        highlight={isMyDefenseTurn}
        className="tactical-grid relative overflow-hidden border-slate-800"
      >
        <VfxCanvas events={vfxQueue} />

        <div className="relative z-10 flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
              <Swords className="h-4 w-4 text-amber-300" />
              <span>バトルログ & VFX ステージ</span>
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              {visibleEvents.length} events
            </span>
          </div>

          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1 sm:max-h-64">
            {visibleEvents.map((ev) => (
              <div
                key={ev.seq}
                className={`flex items-start gap-2 rounded-lg border px-3 py-1.5 text-xs leading-relaxed ${getEventToneClass(ev.type)}`}
              >
                <span className="mt-0.5 shrink-0 font-mono text-[10px] opacity-60">#{ev.seq}</span>
                <div className="min-w-0 flex-1">
                  <span>{ev.message}</span>
                  {ev.element ? (
                    <span
                      className={`ml-1.5 inline-flex rounded border px-1 py-0 text-[9px] font-bold ${ELEMENT_META[ev.element].badgeClass}`}
                    >
                      {ELEMENT_META[ev.element].label}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
            <div ref={logEndRef} />
          </div>
        </div>
      </Panel>

      {/* Defense Prompt Banner */}
      {isMyDefenseTurn && incomingAttack && selfPlayer ? (
        <Panel highlight className="border-rose-500/50 bg-rose-950/25 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/20 text-rose-200">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-rose-100">防御選択フェーズ</span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${ELEMENT_META[incomingAttack.element].badgeClass}`}
                  >
                    {ELEMENT_META[incomingAttack.element].label}属性
                  </span>
                  {incomingAttack.instantDefeat ? (
                    <StatusBadge tone="rose">
                      <Skull className="h-3 w-3" />
                      即死効果
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="amber">基礎ダメージ {incomingAttack.baseDamage}</StatusBadge>
                  )}
                </div>
                <p className="mt-1 text-xs text-rose-100/85">
                  <span className="font-semibold">{incomingAttacker?.name ?? "敵"}</span> の{" "}
                  <span className="font-bold text-amber-200">
                    「{incomingCard?.name ?? incomingAttack.sourceCardId}」
                  </span>{" "}
                  が迫っています。防具で防ぐか、無防御で受けてください。
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || selectedDefenseIndex === null}
                onClick={() =>
                  void handleDefense(
                    selectedDefenseIndex === null ? undefined : selectedDefenseIndex,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Shield className="h-4 w-4" />
                <span>選択防具で防御</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDefense(undefined)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-500/20 px-4 py-2 text-xs font-bold text-rose-100 transition hover:bg-rose-500/30 disabled:opacity-50"
              >
                <ShieldOff className="h-4 w-4" />
                <span>無防御で受ける</span>
              </button>
            </div>
          </div>
        </Panel>
      ) : null}

      {/* Self HUD + Action Bar + Hand */}
      {selfPlayer ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4 xl:col-span-3">
            <PlayerHud
              name={selfPlayer.name}
              isSelf
              teamId={selfPlayer.teamId}
              isActiveTurn={view.activePlayerId === selfPlayer.id && !isFinished}
              isAlive={selfPlayer.alive}
              hp={selfPlayer.hp}
              maxHp={selfPlayer.maxHp}
              mp={selfPlayer.mp}
              maxMp={selfPlayer.maxMp}
              gold={selfPlayer.gold}
              handCount={myHandIds.length}
              statuses={selfPlayer.statuses.map((s) => ({
                statusId: s.statusId,
                turnsRemaining: s.remainingTurns,
                stacks: s.stacks,
              }))}
            />
          </div>

          <Panel className="flex flex-col gap-3 p-4 lg:col-span-8 xl:col-span-9">
            {/* Action Controls */}
            {isMyActionTurn ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      busy ||
                      selectedCardIndex === null ||
                      (selectedCard?.targetScope === "single" && !effectiveTargetId)
                    }
                    onClick={() => {
                      if (selectedCardIndex === null) return;
                      void handleAction({
                        type: "play_card",
                        cardIndex: selectedCardIndex,
                        ...(effectiveTargetId ? { targetPlayerId: effectiveTargetId } : {}),
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-md shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{selectedCard ? `「${selectedCard.name}」を使用` : "カードを使用"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction({ type: "pray" })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>祈る</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setExchangeOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    <span>両替 MP⇄¥</span>
                  </button>
                </div>

                {selectedCard ? (
                  <div className="text-[11px] text-slate-300">
                    {selectedCard.targetScope === "single" ? (
                      <span>
                        対象:{" "}
                        <span className="font-bold text-amber-300">
                          {view.players.find((p) => p.id === effectiveTargetId)?.name ??
                            "上の相手をクリック"}
                        </span>
                      </span>
                    ) : selectedCard.targetScope === "aoe" ? (
                      <span className="text-violet-300">全体対象（対象選択不要）</span>
                    ) : (
                      <span className="text-emerald-300">自分対象（対象選択不要）</span>
                    )}
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    手札からカードを選択してください
                  </span>
                )}
              </div>
            ) : !isMyDefenseTurn && !isFinished ? (
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 text-xs text-slate-400">
                <span className="inline-flex items-center gap-2">
                  <Hand className="h-3.5 w-3.5 text-slate-500" />
                  {waitingPlayer
                    ? `${waitingPlayer.name} の${
                        view.phase === "defense_prompt" ? "防御選択" : "行動選択"
                      }を待機中...`
                    : "相手の処理中..."}
                </span>
              </div>
            ) : null}

            {/* Inline Exchange Panel */}
            {exchangeOpen && isMyActionTurn ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-500/35 bg-sky-950/25 px-3.5 py-2.5 text-xs">
                <div className="flex overflow-hidden rounded-lg border border-slate-700 bg-[#0b0f17]">
                  <button
                    type="button"
                    onClick={() => setExchangeDir("gold_to_mp")}
                    className={`px-3 py-1.5 font-semibold transition ${
                      exchangeDir === "gold_to_mp"
                        ? "bg-sky-500 text-slate-950"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    ¥ → MP
                  </button>
                  <button
                    type="button"
                    onClick={() => setExchangeDir("mp_to_gold")}
                    className={`px-3 py-1.5 font-semibold transition ${
                      exchangeDir === "mp_to_gold"
                        ? "bg-amber-500 text-slate-950"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    MP → ¥
                  </button>
                </div>

                <label className="flex items-center gap-2">
                  <span className="text-slate-300">量:</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, maxExchangeAmount)}
                    value={exchangeAmount}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setExchangeAmount(Number.isFinite(val) ? Math.max(1, val) : 1);
                    }}
                    className="w-16 rounded-lg border border-slate-700 bg-[#0b0f17] px-2 py-1 text-center font-mono text-slate-100 focus:border-sky-400 focus:outline-none"
                  />
                </label>

                <button
                  type="button"
                  disabled={busy || maxExchangeAmount < exchangeAmount}
                  onClick={() =>
                    void handleAction({
                      type: "exchange",
                      direction: exchangeDir,
                      amount: exchangeAmount,
                    })
                  }
                  className="rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  両替を実行
                </button>

                {maxExchangeAmount < exchangeAmount ? (
                  <span className="text-rose-300">所持資源が不足しています</span>
                ) : null}
              </div>
            ) : null}

            {/* Hand Cards */}
            <div className="flex gap-2.5 overflow-x-auto pb-2">
              {myHandIds.length === 0 ? (
                <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-slate-700 text-xs text-slate-500">
                  手札がありません。「祈る」でドローできます。
                </div>
              ) : (
                (() => {
                  const seenCounts = new Map<string, number>();
                  return myHandIds.map((cardId, idx) => {
                    const occurrence = (seenCounts.get(cardId) ?? 0) + 1;
                    seenCounts.set(cardId, occurrence);
                    const slotKey = `${view.matchId}-${cardId}#${occurrence}`;
                    const card = view.knownCards[cardId];
                    if (!card) return null;

                    const check = isMyDefenseTurn
                      ? isCardPlayableInDefense(card, selfPlayer.mp, selfPlayer.gold)
                      : isMyActionTurn
                        ? isCardPlayableInAction(
                            card,
                            selfPlayer.mp,
                            selfPlayer.gold,
                            view.validTargetsByCardIndex[idx],
                          )
                        : { playable: false, reason: undefined };

                    const isSelected = isMyDefenseTurn
                      ? selectedDefenseIndex === idx
                      : selectedCardIndex === idx;

                    return (
                      <CardTile
                        key={slotKey}
                        card={{
                          id: card.id,
                          name: card.name,
                          description: card.description,
                          category: card.category,
                          element: card.element,
                          tier: card.tier,
                          costMp: card.costMp,
                          costGold: card.costGold,
                        }}
                        selected={isSelected}
                        disabled={!check.playable || busy}
                        disabledReason={check.reason}
                        compact
                        onClick={() => {
                          if (isMyDefenseTurn) {
                            setSelectedDefenseIndex((prev) => (prev === idx ? null : idx));
                          } else if (isMyActionTurn) {
                            setSelectedCardIndex((prev) => (prev === idx ? null : idx));
                          }
                        }}
                      />
                    );
                  });
                })()
              )}
            </div>
          </Panel>
        </div>
      ) : null}

      {/* Victory / Defeat Modal */}
      {isFinished ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <Panel
            highlight={iWon}
            className={`w-full max-w-md p-6 text-center ${
              iWon ? "border-amber-400/50" : "border-rose-500/40"
            }`}
          >
            <div
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border ${
                iWon
                  ? "border-amber-400/50 bg-amber-500/20 text-amber-300"
                  : "border-rose-400/40 bg-rose-500/20 text-rose-300"
              }`}
            >
              {iWon ? <Trophy className="h-8 w-8" /> : <Heart className="h-8 w-8 opacity-75" />}
            </div>

            <h3 className="mt-4 text-2xl font-bold text-slate-50">
              {iWon ? "勝利！" : winnerPlayer || view.winnerTeamId ? "敗北..." : "引き分け"}
            </h3>
            <p className="mt-1.5 text-sm text-slate-300">
              {view.winnerTeamId
                ? `勝利チーム: ${formatTeamLabel(view.winnerTeamId)}（ターン ${view.turn}）`
                : winnerPlayer
                  ? `勝者: ${winnerPlayer.name}（ターン ${view.turn}）`
                  : `決着ターン: ${view.turn}`}
            </p>

            <div className="mt-5 space-y-1.5 rounded-xl border border-slate-800 bg-[#0b0f17]/90 p-3 text-left text-xs">
              {view.players.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-slate-200">
                    {p.name}
                    {p.teamId ? ` [${formatTeamLabel(p.teamId)}]` : ""}
                    {p.id === view.winnerId || (view.winnerTeamId && p.teamId === view.winnerTeamId)
                      ? " 👑"
                      : ""}
                  </span>
                  <span className="shrink-0 font-mono text-slate-400">
                    HP {p.hp}/{p.maxHp} • MP {p.mp} • ¥{p.gold}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              {onRestart ? (
                <button
                  type="button"
                  onClick={onRestart}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-400"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>もう一度対戦</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleLeave()}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-slate-500"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{mode === "practice" ? "セットアップへ戻る" : "ロビーへ戻る"}</span>
              </button>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
