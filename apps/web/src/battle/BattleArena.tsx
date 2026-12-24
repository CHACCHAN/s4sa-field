import type { BattleEvent, CardDefinition, MaskedMatchView } from "@s4sa-field/shared";
import { ArrowRight } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { CardCost } from "../cards/GameCard";
import { compareInHand } from "../cards/gist";
import { HandCard } from "../cards/HandCard";
import { ArtImage } from "../components/ArtImage";
import { CelestialChart } from "../components/emblems";
import { Button, Notice } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { sceneArt } from "../lib/art";
import { playSound } from "../sound/player";
import { BattleMenu } from "./BattleMenu";
import { ExchangeDialog } from "./ExchangeDialog";
import { HowToPlay } from "./HowToPlay";
import { isReadable } from "./headline";
import { OpponentSeat, SelfPlate } from "./PlayerHud";
import { ResultScreen } from "./ResultScreen";
import { canAddToStack, type HandPick, togglePick } from "./stack";
import { describeStage, type Moment, type Stage } from "./stage";
import { type Usability, usabilityOf } from "./usable";
import { type MatchMode, useMatch } from "./useMatch";
import { readFastSetting, writeFastSetting } from "./usePlayback";
import { VfxCanvas } from "./VfxCanvas";

/** 残りがこの秒数を切ったときだけ、持ち時間を知らせる */
const HURRY_SEC = 15;

const SEAT_ROWS: Record<number, string> = {
  2: "max-w-3xl grid-cols-2",
  3: "max-w-5xl grid-cols-3",
};

export function BattleArena({
  mode,
  initialView,
  initialEvents,
  initialTurnDeadlineAt = null,
  heartbeatIntervalMs,
  onRestart,
  onBackToSetup,
  onMatchFinished,
}: {
  mode: MatchMode;
  initialView: MaskedMatchView;
  initialEvents: BattleEvent[];
  initialTurnDeadlineAt?: string | null;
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

  const [fast, setFast] = useState(readFastSetting);
  const match = useMatch({
    mode,
    initialView,
    initialEvents,
    initialTurnDeadlineAt,
    heartbeatIntervalMs,
    fast,
    onMatchFinished,
  });
  const { view, events, playing, impacts, busy, isFinished, remainingSec } = match;

  /** 選んだ手札。重ねて出すときは 2 枚以上になる */
  const [picks, setPicks] = useState<HandPick[]>([]);
  const [aimedId, setAimedId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);

  const self = view.players.find((p) => p.id === view.viewerPlayerId);
  const opponents = view.players.filter((p) => p.id !== view.viewerPlayerId);
  const isMyTurn = !playing && view.waitingForPlayerId === view.viewerPlayerId;
  const moment: Moment = playing
    ? "playing"
    : isMyTurn && view.phase === "action_select"
      ? "action"
      : isMyTurn && view.phase === "defense_prompt"
        ? "defense"
        : "waiting";
  const phase = moment === "defense" ? "defense" : "action";

  // 盤面が進んだら、選びかけの札と小窓を片づける
  // biome-ignore lint/correctness/useExhaustiveDependencies: version と再生の終わりだけを合図にする
  useEffect(() => {
    setPicks([]);
    setExchangeOpen(false);
  }, [view.version, playing]);

  // 自分の出番を音でも知らせる。別の画面を見ていても気づける
  useEffect(() => {
    if (moment === "defense") playSound("danger");
    else if (moment === "action") playSound("yourTurn");
  }, [moment]);

  const wallet = { mp: self?.mp ?? 0, gold: self?.gold ?? 0 };
  const handIds = self?.hand ?? [];
  const slots = handIds
    .flatMap((cardId, index) => {
      const card = view.knownCards[cardId];
      if (!card) return [];
      const state: Usability =
        moment === "action" || moment === "defense"
          ? usabilityOf(card, wallet, phase, view.validTargetsByCardIndex[index])
          : { usable: false };
      // 同じカードが複数あっても、何枚目かで安定した key にする
      const nth = handIds.slice(0, index).filter((id) => id === cardId).length;
      return [{ key: `${cardId}#${nth}`, card, index, state }];
    })
    .sort((a, b) => compareInHand(a.card, b.card));

  const lead = picks[0];
  const targets =
    lead?.card.targetScope === "single" ? (view.validTargetsByCardIndex[lead.index] ?? []) : [];
  const targetId = aimedId && targets.includes(aimedId) ? aimedId : targets[0];
  const choosesTarget = moment === "action" && targets.length > 1;

  const stage = describeStage(view, events, moment, {
    cards: picks.map((pick) => pick.card),
    targetId,
    choosesTarget,
    canStackMore: slots.some(
      ({ card, index, state }) =>
        state.usable &&
        !picks.some((pick) => pick.index === index) &&
        canAddToStack(picks, card, wallet, phase),
    ),
    anyUsable: slots.some((slot) => slot.state.usable),
  });

  const log = useMemo(() => events.filter(isReadable), [events]);
  const duel = opponents.length === 1;
  const table = sceneArt("table");
  const canLoseByLeaving = mode !== "practice" && !isFinished && Boolean(self?.alive);

  const handleLeave = () => {
    // 人との対戦では、待たせないように降参してから抜ける
    if (canLoseByLeaving) void api.leaveMatch(view.matchId).catch(() => undefined);
    onBackToSetup();
  };

  return (
    <div className="on-night relative isolate flex min-h-dvh flex-col overflow-x-clip bg-night short:h-dvh short:min-h-0 short:flex-row">
      <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden">
        {table ? (
          <ArtImage art={table} className="candle opacity-40" />
        ) : (
          <CelestialChart
            drift
            className="absolute top-1/2 left-1/2 w-[60rem] max-w-none -translate-x-1/2 -translate-y-1/2 text-vellum/20"
          />
        )}
        <div className="absolute inset-0 bg-linear-to-t from-night via-night/40 to-night/20" />
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex items-center justify-between px-2 pt-1 sm:px-4 sm:pt-3">
        {remainingSec !== null && remainingSec <= HURRY_SEC && !isFinished ? (
          <span className="rounded-lg bg-night/90 px-3 py-1 text-blood short:fixed short:bottom-2 short:left-2">
            あと<span className="numerals px-1 text-2xl font-semibold">{remainingSec}</span>秒
          </span>
        ) : (
          <span />
        )}
        <BattleMenu
          log={log}
          fast={fast}
          leaveLabel={canLoseByLeaving ? "降参してぬける" : "対戦をぬける"}
          confirmLeave={canLoseByLeaving}
          onToggleFast={() => {
            setFast(!fast);
            writeFastSetting(!fast);
          }}
          onHelp={() => setHelpOpen(true)}
          onLeave={handleLeave}
        />
      </div>

      {match.connectionLost || match.error ? (
        <div className="absolute inset-x-3 top-16 z-30 mx-auto max-w-md space-y-2">
          {match.connectionLost ? <Notice>接続が切れました。つなぎ直しています…</Notice> : null}
          {match.error ? (
            <Notice tone="error" onDismiss={match.clearError}>
              {match.error}
            </Notice>
          ) : null}
        </div>
      ) : null}

      {/* 盤面。1 対 1 の広い画面では、相手をまん中に据え、札とことばを左右に置く */}
      <section
        aria-label="盤面"
        className={`relative flex flex-1 flex-col px-3 pt-12 low:pt-11 sm:px-6 short:w-[46%] short:flex-none short:pt-2 ${
          duel
            ? "lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-14 lg:pt-8"
            : "sm:pt-10"
        }`}
      >
        <ul
          aria-label="対戦相手"
          className={`mx-auto grid w-full gap-3 sm:gap-8 ${duel ? "lg:col-start-2 lg:row-start-1 lg:w-auto" : (SEAT_ROWS[opponents.length] ?? "max-w-6xl grid-cols-4")}`}
        >
          {opponents.map((opponent) => {
            const canAim = choosesTarget && targets.includes(opponent.id);
            return (
              <li key={opponent.id} className="min-w-0">
                <OpponentSeat
                  player={opponent}
                  duel={duel}
                  ally={Boolean(self?.teamId && opponent.teamId === self.teamId)}
                  impact={impacts[opponent.id]}
                  active={view.activePlayerId === opponent.id && !isFinished}
                  aimed={canAim && targetId === opponent.id}
                  onAim={canAim ? () => setAimedId(opponent.id) : undefined}
                />
              </li>
            );
          })}
        </ul>
        <StageArea
          stage={stage}
          duel={duel}
          spend={moment === "action" || moment === "defense" ? picks.map((pick) => pick.card) : []}
        />
      </section>

      {/* 手元 */}
      {self ? (
        <section
          aria-label="あなたの手元"
          className="pb-safe relative z-10 mx-auto grid w-full max-w-[88rem] gap-x-8 gap-y-2.5 px-3 pt-2 sm:px-6 xl:grid-cols-[13rem_1fr_13rem] xl:items-center xl:pb-5 short:min-w-0 short:flex-1 short:content-start short:gap-y-2 short:overflow-y-auto short:pr-3 short:pl-0"
        >
          <div className="mx-auto w-full max-w-xl short:max-w-none short:pr-11">
            <SelfPlate player={self} impact={impacts[self.id]} />
          </div>

          {/* 押すボタンは、その場面で 1 つだけ。両替だけは控えめに添える */}
          <div className="flex min-h-14 items-center justify-center gap-2 xl:col-start-3 xl:row-start-1 xl:flex-col short:min-h-0">
            {moment === "playing" ? (
              <Button size="lg" variant="quiet" onClick={match.skip}>
                結果まで飛ばす
              </Button>
            ) : moment === "action" && lead ? (
              <Button
                variant="primary"
                size="lg"
                className="max-sm:!py-3 short:!py-2.5"
                disabled={busy || (lead.card.targetScope === "single" && !targetId)}
                onClick={() =>
                  match.act({
                    type: "play_card",
                    cardIndex: lead.index,
                    extraCardIndexes: picks.slice(1).map((pick) => pick.index),
                    ...(targetId ? { targetPlayerId: targetId } : {}),
                  })
                }
              >
                {picks.length > 1 ? `${picks.length}枚重ねて使う` : "このカードを使う"}
              </Button>
            ) : moment === "action" ? (
              <>
                <Button
                  size="lg"
                  className="max-sm:!py-3 short:!py-2.5"
                  variant={slots.some((slot) => slot.state.usable) ? "secondary" : "primary"}
                  disabled={busy}
                  onClick={() => match.act({ type: "pray" })}
                >
                  {handIds.length < view.config.maxHandSize
                    ? "祈って1枚引く"
                    : "祈って1枚取り替える"}
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy || wallet.mp + wallet.gold === 0}
                  onClick={() => setExchangeOpen(true)}
                >
                  両替
                </Button>
              </>
            ) : moment === "defense" ? (
              <Button
                variant={lead ? "primary" : "secondary"}
                size="lg"
                className="max-sm:!py-3 short:!py-2.5"
                disabled={busy}
                onClick={() => match.defend(picks.map((pick) => pick.index))}
              >
                {picks.length > 1
                  ? `${picks.length}枚重ねて防ぐ`
                  : lead
                    ? "このカードで防ぐ"
                    : "そのまま受ける"}
              </Button>
            ) : null}
          </div>

          <ul
            aria-label="手札"
            className="flex flex-wrap justify-center gap-1.5 pt-2 pb-2 sm:flex-nowrap sm:gap-2.5 sm:pt-3 xl:col-start-2 xl:row-start-1 short:flex-wrap short:gap-1.5 short:pb-0"
          >
            {slots.map(({ key, card, index, state }) => (
              <li
                key={key}
                className="card-reveal w-[calc((100%-1.5rem)/5)] sm:w-auto sm:min-w-0 sm:max-w-36 sm:flex-1 short:w-[calc((100%-1.5rem)/5)] short:max-w-none short:flex-none"
              >
                <HandCard
                  small
                  card={card}
                  selected={picks.some((pick) => pick.index === index)}
                  disabled={!state.usable || busy}
                  note={state.reason}
                  onClick={() => {
                    playSound("select");
                    setPicks((prev) => togglePick(prev, { index, card }, wallet, phase));
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="pointer-events-none fixed inset-0 z-20">
        <VfxCanvas events={match.vfxQueue} />
      </div>

      {helpOpen ? (
        <HowToPlay
          remainingSec={isMyTurn ? remainingSec : null}
          onClose={() => setHelpOpen(false)}
        />
      ) : null}
      {exchangeOpen && self && moment === "action" ? (
        <ExchangeDialog
          mp={self.mp}
          gold={self.gold}
          maxMp={self.maxMp}
          busy={busy}
          onExchange={(direction, amount) => match.act({ type: "exchange", direction, amount })}
          onClose={() => setExchangeOpen(false)}
        />
      ) : null}
      {isFinished ? (
        <ResultScreen
          view={view}
          backLabel={mode === "practice" ? "相手を選び直す" : "戻る"}
          onRestart={onRestart}
          onBack={onBackToSetup}
        />
      ) : null}
    </div>
  );
}

/** 盤面に出たカードと、大きな 1 行。 */
function StageArea({
  stage,
  duel,
  spend,
}: {
  stage: Stage;
  duel: boolean;
  /** 払う費用を出すカード */
  spend: readonly CardDefinition[];
}) {
  const costMp = spend.reduce((sum, card) => sum + card.costMp, 0);
  const costGold = spend.reduce((sum, card) => sum + card.costGold, 0);
  const hasCards = stage.cards.length > 0;

  return (
    <div
      className={`flex flex-1 items-center justify-center gap-5 py-3 low:gap-3.5 low:py-2 sm:gap-10 short:gap-3 short:py-1 ${duel ? "lg:contents" : ""}`}
    >
      {hasCards ? (
        <ul
          key={stage.key}
          className={`flex shrink-0 ${duel ? "lg:col-start-1 lg:row-start-1 lg:justify-self-end" : ""}`}
        >
          {stage.cards.map((card, nth) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: 同じカードを重ねられるので、何枚目かで区別する
              key={`${card.id}#${nth}`}
              className={`card-reveal w-[clamp(5.5rem,13dvh,8rem)] low:w-[4.25rem] low:[&+&]:-ml-10 sm:w-[clamp(7rem,20dvh,11rem)] [&+&]:-ml-[4.5rem] sm:[&+&]:-ml-20 short:w-20 short:[&+&]:-ml-14 ${duel ? "lg:w-[clamp(11rem,29dvh,18rem)] lg:[&+&]:-ml-[9rem]" : ""}`}
            >
              <HandCard card={card} />
            </li>
          ))}
        </ul>
      ) : null}
      <div
        className={`max-w-xs min-w-0 ${hasCards ? "" : "text-center"} ${duel ? "lg:col-start-3 lg:row-start-1 lg:max-w-sm lg:text-left" : ""}`}
        aria-live="polite"
      >
        {stage.route ? (
          <p className="mb-2 flex items-center gap-2 text-sm text-ink-soft sm:text-base">
            <span className={stage.route.to ? "truncate" : ""}>{stage.route.from}</span>
            {stage.route.to ? (
              <>
                <ArrowRight aria-label="から" className="h-4 w-4 shrink-0 text-clay" />
                <span className="truncate">{stage.route.to}</span>
              </>
            ) : null}
          </p>
        ) : null}
        <p
          className={`font-serif text-2xl leading-snug font-medium text-balance low:text-xl sm:text-4xl short:text-lg ${duel ? "lg:text-5xl" : ""}`}
        >
          {stage.title}
        </p>
        {stage.detail ? (
          <p className="mt-2 text-sm leading-relaxed text-ink-soft low:mt-1 low:text-[13px] low:leading-snug sm:mt-3 sm:text-base short:text-[13px]">
            {stage.detail}
          </p>
        ) : null}
        {costMp + costGold > 0 ? (
          <p className="mt-2 flex gap-2 low:mt-1 low:text-sm sm:mt-3">
            使う <CardCost costMp={costMp} costGold={costGold} />
          </p>
        ) : null}
      </div>
    </div>
  );
}
