import {
  type BattleEvent,
  type CardDefinition,
  type MaskedMatchView,
  OFFICIAL_REGISTRY,
  type WsSignal,
} from "@s4sa-field/shared";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CardCost, GameCard } from "../cards/GameCard";
import { CelestialChart, SceneArt } from "../components/emblems";
import { Button, INPUT_CLASS, Notice, Segmented } from "../components/ui";
import { ApiRequestError, api, type MatchActionCommandInput } from "../lib/api";
import { sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import { getSoundLevel, playSound, SOUND_LEVELS, setSoundLevel } from "../sound/player";
import { ELEMENT_META, formatTeamLabel, TARGET_LABELS } from "./labels";
import { PlayerHud } from "./PlayerHud";
import { didViewerWin } from "./playback";
import { readFastSetting, usePlayback, writeFastSetting } from "./usePlayback";
import { VfxCanvas } from "./VfxCanvas";

/** 読み物として残す必要のない、進行上の細かなイベント */
const HIDDEN_EVENTS: ReadonlySet<BattleEvent["type"]> = new Set([
  "vfx.emitted",
  "turn.ended",
  "defense.prompted",
]);

const STRONG_EVENTS: ReadonlySet<BattleEvent["type"]> = new Set([
  "damage.applied",
  "damage.instant_defeat",
  "player.defeated",
  "match.finished",
]);

/** 盤面中央に添える、直近の出来事の行数 */
const CAPTION_LINES = 3;

function isCardPlayableInAction(
  card: CardDefinition | undefined,
  mp: number,
  gold: number,
  validTargets: string[] | undefined,
): { playable: boolean; reason?: string } {
  if (!card) return { playable: false, reason: "使えない" };
  if (card.category === "armor" && !card.isAttack) {
    return { playable: false, reason: "受けるときに使う" };
  }
  if (card.isDefense && !card.isAttack && card.targetScope !== "self") {
    return { playable: false, reason: "受けるときに使う" };
  }
  if (card.costMp > mp) {
    return { playable: false, reason: "MPが足りない" };
  }
  if (card.costGold > gold) {
    return { playable: false, reason: "所持金が足りない" };
  }
  if (card.targetScope === "single" && (!validTargets || validTargets.length === 0)) {
    return { playable: false, reason: "狙える相手がいない" };
  }
  return { playable: true };
}

function isCardPlayableInDefense(
  card: CardDefinition | undefined,
  mp: number,
  gold: number,
): { playable: boolean; reason?: string } {
  if (!card) return { playable: false, reason: "使えない" };
  const canDefend = card.category === "armor" || card.isDefense === true;
  if (!canDefend) {
    return { playable: false, reason: "防御には使えない" };
  }
  if (card.costMp > mp) {
    return { playable: false, reason: "MPが足りない" };
  }
  if (card.costGold > gold) {
    return { playable: false, reason: "所持金が足りない" };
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
  const [turnDeadlineAt, setTurnDeadlineAt] = useState<string | null>(initialTurnDeadlineAt);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [selectedDefenseIndex, setSelectedDefenseIndex] = useState<number | null>(null);

  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exchangeDir, setExchangeDir] = useState<"mp_to_gold" | "gold_to_mp">("gold_to_mp");
  const [exchangeAmount, setExchangeAmount] = useState(2);
  const [confirmSurrender, setConfirmSurrender] = useState(false);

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
    if (log && eventCount > 0) log.scrollTop = log.scrollHeight;
  }, [eventCount]);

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
    async (cardIndex?: number) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await api.submitMatchDefense(view.matchId, versionRef.current, cardIndex);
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
  const incomingCard = incomingAttack ? view.knownCards[incomingAttack.sourceCardId] : undefined;
  const incomingAttacker = incomingAttack
    ? view.players.find((p) => p.id === incomingAttack.sourcePlayerId)
    : undefined;

  const myHandIds = selfPlayer?.hand ?? [];
  const handSlots = myHandIds.flatMap((cardId, index) => {
    const card = view.knownCards[cardId];
    if (!card) return [];
    // 同じカードが複数あっても、何枚目かで安定した key にする
    const nth = myHandIds.slice(0, index).filter((id) => id === cardId).length;
    return [{ key: `${cardId}#${nth}`, card, index }];
  });
  const winnerPlayer = view.winnerId ? view.players.find((p) => p.id === view.winnerId) : null;
  const iWon = didViewerWin(view);

  const maxExchangeAmount =
    exchangeDir === "gold_to_mp" ? (selfPlayer?.gold ?? 0) : (selfPlayer?.mp ?? 0);

  const visibleEvents = useMemo(() => events.filter((ev) => !HIDDEN_EVENTS.has(ev.type)), [events]);

  // 盤面中央に置くカード: 迫っている攻撃、なければ最後に使われたカード
  const lastPlayed = useMemo(() => {
    const event = [...events].reverse().find((ev) => ev.type === "action.declared" && ev.cardId);
    if (!event?.cardId) return null;
    const card = view.knownCards[event.cardId] ?? OFFICIAL_REGISTRY.cards[event.cardId];
    return card ? { seq: event.seq, card } : null;
  }, [events, view.knownCards]);
  // その攻撃を受けたカード。攻撃カードの隣に置く
  const guardCard = useMemo(() => {
    if (!lastPlayed) return null;
    const event = events.find(
      (ev) => ev.seq > lastPlayed.seq && ev.type === "defense.resolved" && ev.cardId,
    );
    if (!event?.cardId) return null;
    const card = view.knownCards[event.cardId] ?? OFFICIAL_REGISTRY.cards[event.cardId];
    return card ? { seq: event.seq, card } : null;
  }, [events, lastPlayed, view.knownCards]);
  const tableCard = (playing ? undefined : incomingCard) ?? lastPlayed?.card;
  const table = sceneArtUrl("table");

  const targetName = view.players.find((p) => p.id === effectiveTargetId)?.name;
  const connectionLost = mode !== "practice" && !isFinished && wsStatus === "reconnecting";

  const acting = view.players.find((p) => p.id === view.activePlayerId);
  const prompt = playing
    ? acting?.id === selfPlayer?.id
      ? "あなたの行動"
      : `${acting?.name ?? "相手"}の行動`
    : isMyDefenseTurn
      ? `${incomingAttacker?.name ?? "相手"}の「${incomingCard?.name ?? "攻撃"}」が迫っています。`
      : isMyActionTurn
        ? selectedCard
          ? selectedCard.targetScope === "single"
            ? `「${selectedCard.name}」で${targetName ?? "相手"}を狙います。`
            : `「${selectedCard.name}」の対象は${TARGET_LABELS[selectedCard.targetScope]}です。`
          : "あなたの番です。手札から1枚選んでください。"
        : waitingPlayer
          ? `${waitingPlayer.name}が考えています…`
          : "相手の行動を待っています…";

  return (
    <div className="space-y-4 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <Button variant="quiet" size="sm" onClick={onBackToSetup} className="-ml-3">
            <ArrowLeft className="h-4 w-4" />
            {mode === "practice" ? "相手を選び直す" : "戻る"}
          </Button>
          <h1 className="font-serif text-xl font-medium">第{view.turn}ターン</h1>
          {remainingSec !== null ? (
            <span
              className={`text-sm ${remainingSec <= 10 ? "font-medium text-blood" : "text-ink-soft"}`}
            >
              残り<span className="numerals px-0.5 text-lg font-semibold">{remainingSec}</span>秒
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {confirmSurrender ? null : (
            <Button variant="quiet" size="sm" aria-pressed={fast} onClick={toggleFast}>
              進み方: {fast ? "速い" : "ふつう"}
            </Button>
          )}
          {confirmSurrender ? null : (
            <Button variant="quiet" size="sm" onClick={cycleSound}>
              音: {SOUND_LEVELS.find((entry) => entry.id === soundLevel)?.label}
            </Button>
          )}
          {isFinished ? null : confirmSurrender ? (
            <div className="flex items-center gap-2 text-sm">
              負けになります。
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setConfirmSurrender(false);
                  void handleAction({ type: "surrender" });
                }}
              >
                降参する
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setConfirmSurrender(false)}>
                続ける
              </Button>
            </div>
          ) : isMyActionTurn ? (
            <Button variant="quiet" size="sm" onClick={() => setConfirmSurrender(true)}>
              降参
            </Button>
          ) : null}
        </div>
      </div>

      {connectionLost ? <Notice>接続が切れました。つなぎ直しています…</Notice> : null}
      {error ? (
        <Notice tone="error" onDismiss={() => setError(null)}>
          {error}
        </Notice>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_17rem]">
        {/* 盤面 */}
        <section
          ref={boardRef}
          aria-label="盤面"
          className={`relative isolate flex flex-col overflow-hidden rounded-xl bg-night text-vellum ${
            opponents.length === 1 ? "min-h-72 md:min-h-[21rem] md:flex-row" : "min-h-96"
          }`}
        >
          {table ? (
            <img
              src={table}
              alt=""
              className="absolute inset-0 -z-10 h-full w-full object-cover opacity-70"
            />
          ) : (
            <CelestialChart
              drift
              className="absolute top-1/2 left-1/2 -z-10 w-[46rem] max-w-none -translate-x-1/2 -translate-y-[42%] text-vellum/20"
            />
          )}

          <div
            className={`grid gap-2 p-3 sm:p-4 ${
              opponents.length === 1
                ? "content-start md:w-72"
                : opponents.length === 2
                  ? "grid-cols-2"
                  : "grid-cols-1 sm:grid-cols-3"
            }`}
          >
            {opponents.map((opponent) => (
              <PlayerHud
                key={opponent.id}
                ground="night"
                player={opponent}
                impact={impacts[opponent.id]}
                activeTurn={view.activePlayerId === opponent.id && !isFinished}
                selectable={
                  isMyActionTurn &&
                  selectedCard?.targetScope === "single" &&
                  Boolean(selectedCardValidTargets?.includes(opponent.id))
                }
                selected={isMyActionTurn && effectiveTargetId === opponent.id}
                onSelect={() => setSelectedTargetId(opponent.id)}
              />
            ))}
          </div>

          <div className="flex flex-1 items-center justify-center gap-5 p-4 sm:gap-8">
            {tableCard ? (
              <div
                key={lastPlayed?.seq ?? tableCard.id}
                className="card-reveal w-28 shrink-0 text-ink sm:w-36"
              >
                <GameCard card={tableCard} />
              </div>
            ) : null}
            {guardCard ? (
              <div
                key={guardCard.seq}
                className="card-reveal hidden w-28 shrink-0 text-ink sm:block sm:w-36"
              >
                <GameCard card={guardCard.card} />
              </div>
            ) : null}
            <ol className="max-w-sm space-y-1.5 font-serif text-[15px] leading-relaxed sm:text-lg">
              {visibleEvents.slice(-CAPTION_LINES).map((ev, i, lines) => (
                <li
                  key={ev.seq}
                  className={i === lines.length - 1 ? "text-vellum" : "text-vellum-soft"}
                >
                  {ev.message}
                </li>
              ))}
            </ol>
          </div>

          <VfxCanvas events={vfxQueue} />
          {playing ? (
            <button
              type="button"
              onClick={skip}
              className="absolute right-3 bottom-3 z-20 min-h-11 rounded-md border border-vellum/40 bg-night/90 px-3 text-sm text-vellum transition-colors hover:border-vellum"
            >
              結果まで飛ばす
            </button>
          ) : null}
        </section>

        <details open className="order-3 lg:relative lg:order-none">
          <summary className="cursor-pointer font-serif text-lg font-medium lg:pointer-events-none lg:list-none">
            記録
          </summary>
          <ol
            ref={logRef}
            className="mt-2 max-h-48 space-y-1.5 overflow-y-auto border-t border-ink/80 pt-3 pr-2 text-[13px] leading-relaxed text-ink-soft lg:absolute lg:inset-x-0 lg:top-8 lg:bottom-0 lg:max-h-none"
          >
            {visibleEvents.map((ev) => (
              <li
                key={ev.seq}
                className={
                  ev.type === "turn.started"
                    ? "pt-2 text-ink-faint"
                    : STRONG_EVENTS.has(ev.type)
                      ? "font-medium text-ink"
                      : ""
                }
              >
                {ev.message}
              </li>
            ))}
          </ol>
        </details>

        {/* 手元 */}
        {selfPlayer ? (
          <section aria-label="あなたの手元" className="min-w-0 space-y-4 lg:col-span-2">
            <div className="grid items-center gap-x-6 gap-y-3 md:grid-cols-[17rem_1fr]">
              <PlayerHud
                ground="paper"
                player={{ ...selfPlayer, handCount: myHandIds.length }}
                impact={impacts[selfPlayer.id]}
                activeTurn={
                  playing
                    ? view.activePlayerId === selfPlayer.id
                    : isMyActionTurn || isMyDefenseTurn
                }
              />
              <div className="space-y-3">
                <p className="font-serif text-xl leading-snug font-medium" aria-live="polite">
                  {isFinished ? "決着がつきました。" : prompt}
                </p>

                {isMyActionTurn ? (
                  <>
                    {selectedCard ? (
                      <p className="flex flex-wrap items-baseline gap-x-4 text-sm text-ink-soft">
                        {selectedCard.description}
                        <CardCost costMp={selectedCard.costMp} costGold={selectedCard.costGold} />
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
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
                      >
                        カードを使う
                      </Button>
                      <Button
                        disabled={busy}
                        title="カードを1枚引き、MPと所持金を少し得て番を終える"
                        onClick={() => void handleAction({ type: "pray" })}
                      >
                        祈って1枚引く
                      </Button>
                      <Button
                        variant="quiet"
                        disabled={busy}
                        aria-expanded={exchangeOpen}
                        onClick={() => setExchangeOpen((prev) => !prev)}
                      >
                        両替する
                      </Button>
                    </div>
                  </>
                ) : null}
                {isMyDefenseTurn && incomingAttack ? (
                  <>
                    <p className="text-sm text-ink-soft">
                      {ELEMENT_META[incomingAttack.element].label}属性、
                      {incomingAttack.instantDefeat ? (
                        <strong className="text-blood">受ければ即死です。</strong>
                      ) : (
                        `威力 ${incomingAttack.baseDamage}。`
                      )}
                      防具を選んで受けるか、そのまま受けます。
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        disabled={busy || selectedDefenseIndex === null}
                        onClick={() => void handleDefense(selectedDefenseIndex ?? undefined)}
                      >
                        選んだカードで防ぐ
                      </Button>
                      <Button disabled={busy} onClick={() => void handleDefense(undefined)}>
                        そのまま受ける
                      </Button>
                    </div>
                  </>
                ) : null}
              </div>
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
                <span className="text-ink-soft">
                  {maxExchangeAmount < exchangeAmount
                    ? `${maxExchangeAmount}までしか両替できません。`
                    : "1対1で交換します。"}
                </span>
              </div>
            ) : null}

            {myHandIds.length === 0 ? (
              <p className="rounded-lg bg-paper-deep px-5 py-10 text-center text-sm text-ink-soft">
                手札がありません。祈ると1枚引けます。
              </p>
            ) : (
              <ul className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pt-3 pb-3 sm:-mx-8 sm:px-8">
                {handSlots.map(({ key, card, index }) => {
                  const check = isMyDefenseTurn
                    ? isCardPlayableInDefense(card, selfPlayer.mp, selfPlayer.gold)
                    : isMyActionTurn
                      ? isCardPlayableInAction(
                          card,
                          selfPlayer.mp,
                          selfPlayer.gold,
                          view.validTargetsByCardIndex[index],
                        )
                      : { playable: false, reason: undefined };
                  const toggle = (prev: number | null) => (prev === index ? null : index);
                  return (
                    <li key={key} className="w-36 shrink-0">
                      <GameCard
                        card={card}
                        selected={
                          (isMyDefenseTurn ? selectedDefenseIndex : selectedCardIndex) === index
                        }
                        disabled={!check.playable || busy}
                        note={check.reason}
                        onClick={() => {
                          playSound("select");
                          if (isMyDefenseTurn) setSelectedDefenseIndex(toggle);
                          else setSelectedCardIndex(toggle);
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}
      </div>

      {/* 決着 */}
      {isFinished ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-night/75 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="match-result"
            className="w-full max-w-md rounded-xl bg-paper p-7 text-center"
          >
            <SceneArt
              src={sceneArtUrl(iWon ? "victory" : "defeat")}
              className="arch mx-auto aspect-[4/5] w-36"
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
            <ul className="mt-5 border-t border-rule text-sm">
              {view.players.map((p) => (
                <li key={p.id} className="flex justify-between border-b border-rule py-2">
                  <span className={p.alive ? "font-medium" : "text-ink-faint"}>{p.name}</span>
                  <span className="text-ink-soft">{p.alive ? `残りHP ${p.hp}` : "脱落"}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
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
