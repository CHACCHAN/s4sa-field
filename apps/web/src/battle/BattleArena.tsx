import {
  type BattleEvent,
  type CardDefinition,
  type MaskedMatchView,
  OFFICIAL_REGISTRY,
  stackElement,
  type WsSignal,
} from "@s4sa-field/shared";
import { ArrowLeft, ArrowRight, Menu, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CardCost } from "../cards/GameCard";
import { compareInHand } from "../cards/gist";
import { HandCard } from "../cards/HandCard";
import { CelestialChart, SceneArt } from "../components/emblems";
import { Button, INPUT_CLASS, Notice, Segmented } from "../components/ui";
import { useApp } from "../context/AppContext";
import { ApiRequestError, api, type MatchActionCommandInput } from "../lib/api";
import { opponentArtUrl, sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import { getSoundLevel, playSound, SOUND_LEVELS, setSoundLevel } from "../sound/player";
import { HowToPlay } from "./HowToPlay";
import { headlineOf, isReadable } from "./headline";
import { ELEMENT_META, formatTeamLabel } from "./labels";
import { PlayerHud } from "./PlayerHud";
import { didViewerWin } from "./playback";
import { canAddToStack, type HandPick, stackDamage, stackEventsFrom, togglePick } from "./stack";
import { readFastSetting, usePlayback, writeFastSetting } from "./usePlayback";
import { VfxCanvas } from "./VfxCanvas";

/** 残りがこの秒数を切ったときだけ、持ち時間を知らせる */
const HURRY_SEC = 15;

function isCardPlayableInAction(
  card: CardDefinition | undefined,
  mp: number,
  gold: number,
  validTargets: string[] | undefined,
): { playable: boolean; reason?: string } {
  if (!card) return { playable: false };
  if (card.category === "armor" && !card.isAttack) {
    return { playable: false };
  }
  if (card.isDefense && !card.isAttack && card.targetScope !== "self") {
    return { playable: false };
  }
  if (card.costMp > mp) {
    return { playable: false, reason: "MP不足" };
  }
  if (card.costGold > gold) {
    return { playable: false, reason: "お金不足" };
  }
  if (card.targetScope === "single" && (!validTargets || validTargets.length === 0)) {
    return { playable: false, reason: "相手なし" };
  }
  return { playable: true };
}

function isCardPlayableInDefense(
  card: CardDefinition | undefined,
  mp: number,
  gold: number,
): { playable: boolean; reason?: string } {
  if (!card) return { playable: false };
  const canDefend = card.category === "armor" || card.isDefense === true;
  if (!canDefend) {
    return { playable: false };
  }
  if (card.costMp > mp) {
    return { playable: false, reason: "MP不足" };
  }
  if (card.costGold > gold) {
    return { playable: false, reason: "お金不足" };
  }
  return { playable: true };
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
  const { setInMatch } = useApp();
  useLayoutEffect(() => {
    setInMatch(true);
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => setInMatch(false);
  }, [setInMatch]);

  const [turnDeadlineAt, setTurnDeadlineAt] = useState<string | null>(initialTurnDeadlineAt);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 選んだ手札。重ねて出すときは 2 枚以上になる */
  const [picks, setPicks] = useState<HandPick[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);

  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exchangeDir, setExchangeDir] = useState<"mp_to_gold" | "gold_to_mp">("gold_to_mp");
  const [exchangeAmount, setExchangeAmount] = useState(2);
  const [confirmSurrender, setConfirmSurrender] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const logRef = useRef<HTMLOListElement | null>(null);
  const boardRef = useRef<HTMLElement | null>(null);
  const [fast, setFast] = useState(readFastSetting);
  const { view, events, playing, impacts, vfxQueue, receive, skip, versionRef, lastEventSeqRef } =
    usePlayback({ initialView, initialEvents, fast, onMatchFinished });

  const toggleFast = () => {
    setFast(!fast);
    writeFastSetting(!fast);
  };

  const [soundLevel, setSoundLevelState] = useState(getSoundLevel);
  const cycleSound = () => {
    const index = SOUND_LEVELS.findIndex((entry) => entry.id === soundLevel);
    const next = SOUND_LEVELS[(index + 1) % SOUND_LEVELS.length]?.id ?? "normal";
    setSoundLevel(next);
    setSoundLevelState(next);
    playSound("yourTurn");
  };

  const selfPlayer = useMemo(
    () => view.players.find((p) => p.id === view.viewerPlayerId) ?? view.players[0],
    [view.players, view.viewerPlayerId],
  );

  const opponents = useMemo(
    () => view.players.filter((p) => p.id !== selfPlayer?.id),
    [view.players, selfPlayer?.id],
  );

  const applyMatchPayload = useCallback(
    (nextView: MaskedMatchView, incoming: BattleEvent[], nextDeadline: string | null) => {
      if (receive(nextView, incoming)) setTurnDeadlineAt(nextDeadline);
    },
    [receive],
  );

  const isFinished = !playing && view.phase === "finished";

  const syncMatchState = useCallback(async () => {
    try {
      const synced = await api.getMatchState(view.matchId, lastEventSeqRef.current);
      applyMatchPayload(synced.view, synced.events, synced.turnDeadlineAt ?? null);
    } catch {
      // Transient sync failure will retry on next signal/reconnect
    }
  }, [applyMatchPayload, lastEventSeqRef, view.matchId]);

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
    [syncMatchState, versionRef, view.matchId],
  );

  const wsEnabled = (mode === "online" || mode === "tournament") && !isFinished;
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

  // 記録は枠の中だけを末尾へ送る（ページ全体は動かさない）
  const eventCount = events.length;
  useEffect(() => {
    const log = logRef.current;
    if (log && menuOpen && eventCount > 0) log.scrollTop = log.scrollHeight;
  }, [eventCount, menuOpen]);

  // 狭い画面では手札を選ぶと盤面が上に隠れる。結果を見せる間だけ盤面へ戻し、終わったら手札へ返す
  useEffect(() => {
    const board = boardRef.current;
    if (!playing || !board || board.getBoundingClientRect().top >= 0) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    const returnTo = window.scrollY;
    let movedByUser = false;
    const onUserMove = () => {
      movedByUser = true;
    };
    window.addEventListener("wheel", onUserMove, { passive: true });
    window.addEventListener("touchmove", onUserMove, { passive: true });
    board.scrollIntoView({ block: "start", behavior });
    return () => {
      window.removeEventListener("wheel", onUserMove);
      window.removeEventListener("touchmove", onUserMove);
      if (!movedByUser) window.scrollTo({ top: returnTo, behavior });
    };
  }, [playing]);

  // Reset selections when turn/view advances
  useEffect(() => {
    setPicks([]);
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
    !playing && view.phase === "action_select" && view.waitingForPlayerId === selfPlayer?.id;
  const isMyDefenseTurn =
    !playing && view.phase === "defense_prompt" && view.waitingForPlayerId === selfPlayer?.id;

  // 自分の出番を音でも知らせる。別の画面を見ていても気づける
  useEffect(() => {
    if (isMyDefenseTurn) playSound("danger");
    else if (isMyActionTurn) playSound("yourTurn");
  }, [isMyActionTurn, isMyDefenseTurn]);

  const waitingPlayer = view.waitingForPlayerId
    ? view.players.find((p) => p.id === view.waitingForPlayerId)
    : null;

  const lead = picks[0];
  const selectedCard = lead?.card;
  const pickedCards = picks.map((pick) => pick.card);

  const selectedCardValidTargets = lead ? view.validTargetsByCardIndex[lead.index] : undefined;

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
        setError(describeError(err, "行動を送れませんでした。もう一度お試しください。"));
        if (err instanceof ApiRequestError && err.status === 409) {
          await syncMatchState();
        }
      } finally {
        setBusy(false);
      }
    },
    [applyMatchPayload, busy, syncMatchState, versionRef, view.matchId],
  );

  const handleDefense = useCallback(
    async (cardIndexes: readonly number[]) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await api.submitMatchDefense(view.matchId, versionRef.current, cardIndexes);
        applyMatchPayload(res.view, res.events, res.turnDeadlineAt ?? null);
      } catch (err) {
        setError(describeError(err, "行動を送れませんでした。もう一度お試しください。"));
        if (err instanceof ApiRequestError && err.status === 409) {
          await syncMatchState();
        }
      } finally {
        setBusy(false);
      }
    },
    [applyMatchPayload, busy, syncMatchState, versionRef, view.matchId],
  );

  const incomingAttack = view.pendingAttack;
  const incomingAttacker = incomingAttack
    ? view.players.find((p) => p.id === incomingAttack.sourcePlayerId)
    : undefined;

  const myHandIds = selfPlayer?.hand ?? [];
  const handSlots = myHandIds
    .flatMap((cardId, index) => {
      const card = view.knownCards[cardId];
      if (!card || !selfPlayer) return [];
      const { mp, gold } = selfPlayer;
      const check: { playable: boolean; reason?: string } = isMyDefenseTurn
        ? isCardPlayableInDefense(card, mp, gold)
        : isMyActionTurn
          ? isCardPlayableInAction(card, mp, gold, view.validTargetsByCardIndex[index])
          : { playable: false };
      // 同じカードが複数あっても、何枚目かで安定した key にする
      const nth = myHandIds.slice(0, index).filter((id) => id === cardId).length;
      return [{ key: `${cardId}#${nth}`, card, index, check }];
    })
    .sort((a, b) => compareInHand(a.card, b.card));
  const handUsable = handSlots.some((slot) => slot.check.playable);
  const wallet = { mp: selfPlayer?.mp ?? 0, gold: selfPlayer?.gold ?? 0 };
  const pickPhase = isMyDefenseTurn ? "defense" : "action";
  // まだ重ねられる札が残っているときだけ、そのことを伝える
  const canStackMore = handSlots.some(
    ({ card, index, check }) =>
      check.playable &&
      !picks.some((pick) => pick.index === index) &&
      canAddToStack(picks, card, wallet, pickPhase),
  );
  const winnerPlayer = view.winnerId ? view.players.find((p) => p.id === view.winnerId) : null;
  const iWon = didViewerWin(view);

  const maxExchangeAmount =
    exchangeDir === "gold_to_mp" ? (selfPlayer?.gold ?? 0) : (selfPlayer?.mp ?? 0);

  const visibleEvents = useMemo(() => events.filter(isReadable), [events]);

  // 盤面中央に置くカード: 最後に使われた攻撃と、それを受けたカード
  const lastPlayed = useMemo(
    () =>
      stackEventsFrom(
        events,
        [...events]
          .reverse()
          .find((ev) => ev.type === "action.declared" && ev.cardId && ev.reason !== "stack"),
      ),
    [events],
  );
  const guards = useMemo(() => {
    const after = lastPlayed[0]?.seq;
    if (after === undefined) return [];
    return stackEventsFrom(
      events,
      events.find((ev) => ev.seq > after && ev.type === "defense.resolved" && ev.cardId),
    );
  }, [events, lastPlayed]);
  const cardsOf = (cardIds: readonly (string | undefined)[]) =>
    cardIds.flatMap((id) => (id && (view.knownCards[id] ?? OFFICIAL_REGISTRY.cards[id])) || []);
  const table = sceneArtUrl("table");

  const targetName = view.players.find((p) => p.id === effectiveTargetId)?.name;
  const connectionLost = mode !== "practice" && !isFinished && wsStatus === "reconnecting";

  // 盤面の中央に置くカードと大きな 1 行。見せるものは常に 1 つだけにする
  const lastEvent = visibleEvents.at(-1);
  const shown = guards.length > 0 ? guards : lastPlayed;
  const stage: { cards: CardDefinition[]; key: string; title: string; detail?: string } = playing
    ? {
        cards: cardsOf(shown.map((ev) => ev.cardId)),
        key: `play-${shown[0]?.seq}`,
        title: lastEvent ? headlineOf(lastEvent, view.players, view.viewerPlayerId) : "",
      }
    : isMyDefenseTurn
      ? {
          cards: incomingAttack
            ? cardsOf([incomingAttack.sourceCardId, ...(incomingAttack.extraCardIds ?? [])])
            : [],
          key: `incoming-${lastPlayed[0]?.seq}`,
          title: incomingAttack?.instantDefeat
            ? `${incomingAttacker?.name ?? "相手"}の一撃必殺！`
            : `${incomingAttacker?.name ?? "相手"}の攻撃 ${incomingAttack?.baseDamage ?? ""}`,
          detail: selectedCard
            ? `${picks.length > 1 ? pickedCards.map((c) => c.name).join("＋") : selectedCard.description}${canStackMore ? " ほかの防具も重ねられます。" : ""}`
            : handUsable
              ? "防ぐカードを選べます。"
              : "防げるカードがありません。",
        }
      : isMyActionTurn
        ? selectedCard
          ? {
              cards: pickedCards,
              key: `select-${lead?.index}`,
              title: picks.length > 1 ? `攻撃 ${stackDamage(pickedCards)}` : selectedCard.name,
              detail: `${
                picks.length === 1
                  ? selectedCard.description
                  : new Set(pickedCards.map((c) => c.element).filter((e) => e !== "none")).size > 1
                    ? "属性が混ざるので、無属性になります。"
                    : `${picks.length}枚を重ねた${ELEMENT_META[stackElement(pickedCards)].label}属性の攻撃。`
              }${canStackMore ? " ほかの武器も重ねられます。" : ""}`,
            }
          : {
              cards: [],
              key: "choose",
              title: "あなたの番",
              detail: handUsable ? "カードを1枚選んでください。" : "使えるカードがありません。",
            }
        : {
            cards: [],
            key: "wait",
            title: isFinished ? "決着" : `${waitingPlayer?.name ?? "相手"}が考えています…`,
          };
  // だれからだれへの一手か。自分のための札では出さない
  const route = playing
    ? { from: lastPlayed[0]?.actorId, to: lastPlayed[0]?.targetId }
    : isMyDefenseTurn
      ? { from: incomingAttacker?.id, to: selfPlayer?.id }
      : isMyActionTurn && selectedCard
        ? { from: selfPlayer?.id, to: effectiveTargetId }
        : {};
  const hitsAll =
    view.players.length > 2 &&
    stage.cards[0]?.targetScope === "aoe" &&
    route.from !== undefined &&
    !isMyDefenseTurn;
  const callName = (id: string) =>
    id === selfPlayer?.id
      ? "あなた"
      : (view.players.find((p) => p.id === id && p.name !== selfPlayer?.name)?.name ?? "相手");
  const spend = {
    mp: pickedCards.reduce((sum, card) => sum + card.costMp, 0),
    gold: pickedCards.reduce((sum, card) => sum + card.costGold, 0),
  };
  const needsTargetChoice =
    selectedCard?.targetScope === "single" && (selectedCardValidTargets?.length ?? 0) > 1;

  return (
    <div className="relative flex min-h-dvh flex-col short:h-dvh short:min-h-0 short:flex-row">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex h-12 items-center justify-end px-3 short:px-2">
        {remainingSec !== null && remainingSec <= HURRY_SEC && !isFinished ? (
          <span className="mr-auto rounded-md bg-night/90 short:fixed short:bottom-2 short:left-3 px-2 text-sm font-medium text-[#ff9b7a]">
            あと<span className="numerals px-0.5 text-lg font-semibold">{remainingSec}</span>秒
          </span>
        ) : null}
        <button
          type="button"
          aria-expanded={menuOpen}
          onClick={() => {
            setConfirmSurrender(false);
            setMenuOpen((prev) => !prev);
          }}
          className="pointer-events-auto flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm text-vellum transition-colors hover:bg-vellum/10 short:text-ink short:hover:bg-paper-edge"
        >
          {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span className="short:sr-only">{menuOpen ? "閉じる" : "メニュー"}</span>
        </button>
        {menuOpen ? (
          <div className="pointer-events-auto absolute top-full right-3 w-72 text-ink short:max-h-[calc(100dvh-3.5rem)] short:overflow-y-auto space-y-3 rounded-xl border border-rule bg-paper p-4 shadow-lg">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setHelpOpen(true);
                  setMenuOpen(false);
                }}
              >
                遊び方
              </Button>
              <Button size="sm" aria-pressed={fast} onClick={toggleFast}>
                進み方: {fast ? "速い" : "ふつう"}
              </Button>
              <Button size="sm" onClick={cycleSound}>
                音: {SOUND_LEVELS.find((entry) => entry.id === soundLevel)?.label}
              </Button>
              {isMyActionTurn ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      setExchangeOpen(true);
                      setMenuOpen(false);
                    }}
                  >
                    両替する
                  </Button>
                  <Button
                    size="sm"
                    variant={confirmSurrender ? "danger" : "secondary"}
                    disabled={busy}
                    onClick={() => {
                      if (!confirmSurrender) {
                        setConfirmSurrender(true);
                        return;
                      }
                      setConfirmSurrender(false);
                      setMenuOpen(false);
                      void handleAction({ type: "surrender" });
                    }}
                  >
                    {confirmSurrender ? "本当に降参する" : "降参"}
                  </Button>
                </>
              ) : null}
            </div>
            <div>
              <h2 className="font-serif text-base font-medium">これまでの流れ</h2>
              <ol
                ref={logRef}
                className="mt-2 max-h-56 space-y-1.5 overflow-y-auto border-t border-rule pt-2 text-[13px] leading-relaxed text-ink-soft"
              >
                {visibleEvents.map((ev) => (
                  <li key={ev.seq}>{ev.message}</li>
                ))}
              </ol>
            </div>
            <Button size="sm" variant="quiet" className="-ml-3" onClick={onBackToSetup}>
              <ArrowLeft className="h-4 w-4" />
              対戦をぬける
            </Button>
          </div>
        ) : null}
      </div>

      {helpOpen ? (
        <HowToPlay
          remainingSec={isMyActionTurn || isMyDefenseTurn ? remainingSec : null}
          onClose={() => setHelpOpen(false)}
        />
      ) : null}

      {connectionLost || error ? (
        <div className="absolute inset-x-3 top-14 z-30 mx-auto max-w-md space-y-2 text-ink">
          {connectionLost ? <Notice>接続が切れました。つなぎ直しています…</Notice> : null}
          {error ? (
            <Notice tone="error" onDismiss={() => setError(null)}>
              {error}
            </Notice>
          ) : null}
        </div>
      ) : null}

      {/* 盤面 */}
      <section
        ref={boardRef}
        aria-label="盤面"
        className="relative isolate flex min-h-80 flex-1 flex-col overflow-hidden bg-night text-vellum short:min-h-0 short:w-[48%] short:flex-none"
      >
        {table ? (
          <img
            src={table}
            alt=""
            className="absolute inset-0 -z-10 h-full w-full object-cover opacity-45"
          />
        ) : (
          <CelestialChart
            drift
            className="absolute top-1/2 left-1/2 -z-10 w-[46rem] max-w-none -translate-x-1/2 -translate-y-[42%] text-vellum/20"
          />
        )}

        <div
          className={`mx-auto grid w-full gap-2 px-3 pt-12 pb-2 lg:pt-4 short:pt-2 ${
            opponents.length === 1
              ? "max-w-md"
              : opponents.length === 2
                ? "max-w-4xl grid-cols-2"
                : "max-w-4xl grid-cols-3"
          }`}
        >
          {opponents.map((opponent) => (
            <PlayerHud
              key={opponent.id}
              player={opponent}
              showTeam={Boolean(opponent.teamId)}
              portrait={
                opponents.length === 1 && opponent.cpuProfile
                  ? opponentArtUrl(opponent.cpuProfile)
                  : undefined
              }
              impact={impacts[opponent.id]}
              activeTurn={view.activePlayerId === opponent.id && !isFinished}
              selected={isMyActionTurn && needsTargetChoice && effectiveTargetId === opponent.id}
              onSelect={
                isMyActionTurn &&
                needsTargetChoice &&
                selectedCardValidTargets?.includes(opponent.id)
                  ? () => setSelectedTargetId(opponent.id)
                  : undefined
              }
            />
          ))}
        </div>

        <div className="flex flex-1 items-center justify-center gap-5 px-5 py-4 sm:gap-10 short:gap-3 short:px-3 short:py-1">
          {stage.cards.length > 0 ? (
            <ul key={stage.key} className="flex shrink-0">
              {stage.cards.map((card, nth) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同じカードを重ねられるので、何枚目かで区別する
                  key={`${card.id}#${nth}`}
                  className="card-reveal w-[clamp(6.5rem,15dvh,8rem)] sm:w-[clamp(7rem,22dvh,14rem)] [&+&]:-ml-[4.5rem] sm:[&+&]:-ml-20 short:w-20 short:[&+&]:-ml-14"
                >
                  <HandCard card={card} />
                </li>
              ))}
            </ul>
          ) : null}
          <div
            className={`max-w-xs ${stage.cards.length > 0 ? "" : "text-center"}`}
            aria-live="polite"
          >
            {route.from && (hitsAll || (route.to && route.from !== route.to)) ? (
              <p className="mb-2 flex items-center gap-2 text-sm text-vellum-soft">
                <span className="truncate">{callName(route.from)}</span>
                <ArrowRight aria-label="から" className="h-4 w-4 shrink-0 text-[#ff9b7a]" />
                <span className="truncate">{hitsAll ? "敵全員" : callName(route.to ?? "")}</span>
              </p>
            ) : null}
            <p className="font-serif text-xl leading-snug font-medium text-balance sm:text-3xl short:text-lg">
              {stage.title}
            </p>
            {stage.detail ? (
              <p className="mt-2 text-sm leading-relaxed text-vellum-soft">{stage.detail}</p>
            ) : null}
            {spend.mp > 0 || spend.gold > 0 ? (
              <p className="mt-2 flex gap-2 text-sm">
                使う <CardCost costMp={spend.mp} costGold={spend.gold} />
              </p>
            ) : null}
            {needsTargetChoice ? (
              <p className="mt-2 text-sm">上の相手を押すと、狙いを変えられます。</p>
            ) : null}
          </div>
        </div>

        <VfxCanvas events={vfxQueue} />
      </section>

      {/* 手元 */}
      {selfPlayer ? (
        <section
          aria-label="あなたの手元"
          className="pb-safe mx-auto w-full max-w-5xl space-y-2 px-3 pt-2 sm:space-y-3 sm:pt-3 short:min-w-0 short:flex-1 short:space-y-1.5 short:overflow-y-auto short:pt-2"
        >
          <div className="mx-auto max-w-2xl short:mr-10">
            <PlayerHud
              self
              showTeam={Boolean(selfPlayer.teamId)}
              player={selfPlayer}
              impact={impacts[selfPlayer.id]}
              activeTurn={
                playing ? view.activePlayerId === selfPlayer.id : isMyActionTurn || isMyDefenseTurn
              }
            />
          </div>

          {/* 押すボタンは、その場面で 1 つだけ */}
          <div className="flex min-h-12 justify-center short:min-h-0">
            {playing ? (
              <Button size="lg" onClick={skip}>
                結果まで飛ばす
              </Button>
            ) : isMyActionTurn ? (
              selectedCard && lead ? (
                <Button
                  variant="primary"
                  size="lg"
                  disabled={busy || (selectedCard.targetScope === "single" && !effectiveTargetId)}
                  onClick={() =>
                    void handleAction({
                      type: "play_card",
                      cardIndex: lead.index,
                      extraCardIndexes: picks.slice(1).map((pick) => pick.index),
                      ...(effectiveTargetId ? { targetPlayerId: effectiveTargetId } : {}),
                    })
                  }
                >
                  {`${needsTargetChoice ? `${targetName}に` : picks.length > 1 ? "" : "このカードを"}${picks.length > 1 ? `${picks.length}枚重ねて使う` : "使う"}`}
                </Button>
              ) : (
                <Button
                  size="lg"
                  variant={handUsable ? "secondary" : "primary"}
                  disabled={busy}
                  onClick={() => void handleAction({ type: "pray" })}
                >
                  使わずに1枚引く
                </Button>
              )
            ) : isMyDefenseTurn ? (
              <Button
                variant={picks.length === 0 ? "secondary" : "primary"}
                size="lg"
                disabled={busy}
                onClick={() => void handleDefense(picks.map((pick) => pick.index))}
              >
                {picks.length === 0
                  ? "そのまま受ける"
                  : picks.length > 1
                    ? `${picks.length}枚重ねて防ぐ`
                    : "このカードで防ぐ"}
              </Button>
            ) : null}
          </div>

          {exchangeOpen && isMyActionTurn ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-paper-deep p-4 text-sm">
              <Segmented
                label="両替の向き"
                size="sm"
                value={exchangeDir}
                options={[
                  { value: "gold_to_mp", label: "¥をMPに" },
                  { value: "mp_to_gold", label: "MPを¥に" },
                ]}
                onChange={setExchangeDir}
              />
              <label className="flex items-center gap-2">
                量
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, maxExchangeAmount)}
                  value={exchangeAmount}
                  onChange={(e) =>
                    setExchangeAmount(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                  }
                  className={`${INPUT_CLASS} !w-20 !py-1.5`}
                />
              </label>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || maxExchangeAmount < exchangeAmount}
                onClick={() =>
                  void handleAction({
                    type: "exchange",
                    direction: exchangeDir,
                    amount: exchangeAmount,
                  })
                }
              >
                両替する
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setExchangeOpen(false)}>
                やめる
              </Button>
            </div>
          ) : null}

          <ul className="flex flex-wrap justify-center gap-1.5 pt-1.5 pb-2 sm:flex-nowrap sm:gap-2 sm:pt-3.5 short:flex-wrap short:gap-1.5 short:pt-2 short:pb-0">
            {handSlots.map(({ key, card, index, check }) => {
              return (
                <li
                  key={key}
                  className="w-[calc((100%-1.5rem)/5)] sm:w-auto sm:min-w-0 sm:max-w-28 sm:flex-1 short:w-[calc((100%-1.5rem)/5)] short:max-w-none short:flex-none"
                >
                  <HandCard
                    small
                    card={card}
                    selected={picks.some((pick) => pick.index === index)}
                    disabled={!check.playable || busy}
                    note={check.reason}
                    onClick={() => {
                      playSound("select");
                      setPicks((prev) => togglePick(prev, { index, card }, wallet, pickPhase));
                    }}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* 決着 */}
      {isFinished ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-night/75 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="match-result"
            className="w-full max-w-md rounded-xl bg-paper p-7 text-center short:max-w-lg short:grid short:grid-cols-[auto_1fr] short:gap-x-6 short:p-5 short:text-left"
          >
            <SceneArt
              src={sceneArtUrl(iWon ? "victory" : "defeat")}
              className="arch mx-auto aspect-[4/5] w-36 short:row-span-3"
            />
            <h2 id="match-result" className="mt-5 font-serif text-4xl font-medium">
              {iWon ? "勝利" : winnerPlayer || view.winnerTeamId ? "敗北" : "引き分け"}
            </h2>
            <p className="mt-2 text-sm text-ink-soft">
              {view.winnerTeamId
                ? `${formatTeamLabel(view.winnerTeamId)}が${view.turn}ターンで制しました。`
                : winnerPlayer
                  ? `${winnerPlayer.name}が${view.turn}ターンで制しました。`
                  : `${view.turn}ターンで全員が倒れました。`}
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center short:mt-3 short:justify-start">
              {onRestart ? (
                <Button variant="primary" onClick={onRestart}>
                  もう一度戦う
                </Button>
              ) : null}
              <Button onClick={onBackToSetup}>
                {mode === "practice" ? "相手を選び直す" : "戻る"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
