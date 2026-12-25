import type { BattleEvent, CardDefinition, MaskedMatchView } from "@s4sa-field/shared";
import { ArrowRight } from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { CardCost } from "../cards/GameCard";
import { compareInHand } from "../cards/gist";
import { HandCard } from "../cards/HandCard";
import { ArtImage } from "../components/ArtImage";
import { ElementGlyph } from "../components/emblems";
import { TableBackdrop } from "../components/TableBackdrop";
import { Button, Notice } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { artAt } from "../lib/art";
import { useLeaveGuard } from "../lib/leaveGuard";
import { playSound } from "../sound/player";
import { BattleMenu } from "./BattleMenu";
import { ExchangeDialog } from "./ExchangeDialog";
import { TimeLine, TurnDial } from "./gauges";
import { HowToPlay } from "./HowToPlay";
import {
  canJoin,
  type HandPick,
  type HandScene,
  slotsOf,
  suggestGuards,
  togglePick,
  usabilityOf,
} from "./hand";
import { isReadable } from "./headline";
import { ELEMENT_META } from "./labels";
import { PlayerPlate } from "./PlayerHud";
import { ResultScreen } from "./ResultScreen";
import { Scenery } from "./Scenery";
import { describeStage, type Moment, type Stage } from "./stage";
import { type MatchMode, useMatch } from "./useMatch";
import { readFastSetting, writeFastSetting } from "./usePlayback";
import { VfxCanvas } from "./VfxCanvas";

/** 残りがこの秒数を切ったときだけ、持ち時間を知らせる */
const HURRY_SEC = 15;

const GUARD_LABELS = { block: "防ぐ", reflect: "はね返す", deflect: "弾く", stop: "打ち消す" };

const MAIN_BUTTON = "max-sm:!py-3 low:!py-2 short:!py-2.5";

interface MainAction {
  label: string;
  /** その場面でふつうに選ぶ手か。目立つ色にする */
  strong: boolean;
  disabled?: boolean;
  run: () => void;
}

export function BattleArena({
  mode,
  initialView,
  initialEvents,
  initialTurnDeadlineAt = null,
  heartbeatIntervalMs,
  onRestart,
  restarting,
  restartError,
  onBackToSetup,
  onMatchFinished,
}: {
  mode: MatchMode;
  initialView: MaskedMatchView;
  initialEvents: BattleEvent[];
  initialTurnDeadlineAt?: string | null;
  heartbeatIntervalMs?: number;
  onRestart?: () => void;
  restarting?: boolean;
  restartError?: string | null;
  onBackToSetup: () => void;
  onMatchFinished?: (finalView: MaskedMatchView) => void;
}) {
  const { setFullScreen } = useApp();
  useLayoutEffect(() => {
    setFullScreen(true);
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => setFullScreen(false);
  }, [setFullScreen]);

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
  /** 使えないけれど、効果を読むために押した札 */
  const [peeked, setPeeked] = useState<HandPick | null>(null);
  const [aimedId, setAimedId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);

  const self = view.players.find((p) => p.id === view.viewerPlayerId);
  const seats = view.players.length;
  const isMyTurn = !playing && view.waitingForPlayerId === view.viewerPlayerId;
  const moment: Moment = playing
    ? "playing"
    : isMyTurn && view.phase === "action_select"
      ? "action"
      : isMyTurn && view.phase === "defense_prompt"
        ? "defense"
        : "waiting";
  const attack = view.pendingAttack;
  const scene: HandScene | null =
    moment === "defense" && attack
      ? {
          phase: "defense",
          mp: self?.mp ?? 0,
          attack,
          onlyOne: self?.statuses.some((status) => status.statusId === "flash") ?? false,
        }
      : moment === "action"
        ? { phase: "action", mp: self?.mp ?? 0, targets: view.validTargetsByCardIndex }
        : null;
  const hand = slotsOf(view);

  // 盤面が進んだら選び直す。攻撃されたときは、おすすめの防具を選んでおく
  // biome-ignore lint/correctness/useExhaustiveDependencies: version と再生の終わりだけを合図にする
  useEffect(() => {
    setPicks(
      scene?.phase === "defense" && attack ? suggestGuards(hand, attack, scene.onlyOne) : [],
    );
    setPeeked(null);
    setAimedId(null);
    setExchangeOpen(false);
  }, [view.version, playing]);

  // 自分の出番を音でも知らせる。別の画面を見ていても気づける
  useEffect(() => {
    if (moment === "defense") playSound("danger");
    else if (moment === "action") playSound("yourTurn");
  }, [moment]);

  const slots = hand
    .map((slot) => ({
      ...slot,
      // 同じカードが複数あっても、何枚目かで安定した key にする
      key: `${slot.card.id}#${hand.filter((h) => h.index < slot.index && h.card.id === slot.card.id).length}`,
      ...(scene
        ? usabilityOf(slot, scene, picks)
        : { use: null, reason: undefined, why: undefined }),
    }))
    .sort((a, b) => compareInHand(a.card, b.card));

  const lead = picks[0];
  /** 選んだ札が届く人。1 人に使う札なら、名札を押してこの中から選ぶ */
  const reach =
    moment === "action" && lead && lead.card.category !== "armor"
      ? (view.validTargetsByCardIndex[lead.index] ?? [])
      : [];
  const picksOne = lead?.card.targetScope === "single" || lead?.card.targetScope === "any";
  const targetId = !picksOne ? undefined : aimedId && reach.includes(aimedId) ? aimedId : reach[0];
  const choosesTarget = picksOne && reach.length > 1;

  const anyUsable = slots.some((slot) => slot.use === "main");

  const stage = describeStage(view, events, moment, {
    cards: picks.map((pick) => pick.card),
    targetId,
    choosesTarget,
    canAddMore: slots.some(
      ({ card, index, use }) =>
        scene !== null &&
        use === "main" &&
        !picks.some((pick) => pick.index === index) &&
        canJoin(picks, card, scene),
    ),
    anyUsable,
    peek: peeked
      ? { card: peeked.card, why: slots.find((slot) => slot.index === peeked.index)?.why }
      : undefined,
  });

  const mainAction = describeAction();

  const log = useMemo(() => events.filter(isReadable), [events]);
  const duel = seats === 2;
  /** 狭い画面で、名札を横に何枚まで並べるか。5 人からは 2 段にする */
  const seatsPerRow = seats > 4 ? Math.ceil(seats / 2) : seats;
  useLeaveGuard(isFinished ? null : "対戦の途中です。ぬけますか？");
  const canLoseByLeaving = mode !== "practice" && !isFinished && Boolean(self?.alive);

  const handleLeave = () => {
    // 人との対戦では、待たせないように降参してから抜ける
    if (canLoseByLeaving) void api.leaveMatch(view.matchId).catch(() => undefined);
    onBackToSetup();
  };

  /** いま押せる、ただ 1 つのボタン */
  function describeAction(): MainAction | null {
    if (peeked) return { label: "戻る", strong: false, run: () => setPeeked(null) };
    const indexes = picks.map((pick) => pick.index);
    if (moment === "defense") {
      const style = lead?.card.guardStyle;
      return {
        label: !lead ? "受け入れる" : style ? GUARD_LABELS[style] : "防ぐ",
        strong: Boolean(lead) || !anyUsable,
        run: () => match.defend(indexes),
      };
    }
    if (moment !== "action") return null;
    if (!lead) {
      const hasWeapon = hand.some(({ card }) => card.category === "weapon");
      return {
        label: hasWeapon ? "なにもしない" : "祈って1枚授かる",
        strong: !anyUsable,
        run: () => match.act({ type: "pray" }),
      };
    }
    const { card } = lead;
    if (card.category === "armor") {
      return {
        label: `${picks.length}枚捨てて引き直す`,
        strong: true,
        run: () => match.act({ type: "discard", cardIndexes: indexes }),
      };
    }
    if (card.trade === "exchange") {
      return { label: "分け方を決める", strong: true, run: () => setExchangeOpen(true) };
    }
    return {
      label:
        card.trade === "sell"
          ? "売りつける"
          : card.trade === "buy"
            ? "買う"
            : card.category === "weapon"
              ? "攻撃する"
              : "使う",
      strong: true,
      disabled: (card.trade === "sell" && picks.length < 2) || (picksOne && !targetId),
      run: () =>
        match.act({
          type: "play_card",
          cardIndex: lead.index,
          extraCardIndexes: indexes.slice(1),
          ...(targetId ? { targetPlayerId: targetId } : {}),
        }),
    };
  }

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-x-clip bg-paper short:h-dvh short:min-h-0 short:flex-row">
      <Scenery mood={isFinished ? undefined : stage.mood} />
      <TableBackdrop className="mask-b-from-30% mask-b-to-90% opacity-25" drift />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex items-center justify-between px-2 pt-1 sm:px-4 sm:pt-3">
        <span className="flex items-center gap-2 short:fixed short:bottom-1 short:left-2">
          <TurnDial view={view} />
          {remainingSec !== null && remainingSec <= HURRY_SEC && match.clock ? (
            <span className="bg-paper/90 px-2 font-dot text-blood">
              あと<span className="numerals px-1 text-2xl">{remainingSec}</span>秒
            </span>
          ) : null}
        </span>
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

      {/* 盤面。全員の名札を同じ一覧に並べ、起きていることをまん中に大きく見せる */}
      <section
        aria-label="盤面"
        className="relative flex flex-1 flex-col px-3 pt-13 sm:px-6 sm:pt-20 lg:pt-4 short:w-[46%] short:flex-none short:pt-2"
      >
        <ul
          aria-label="対戦している人"
          style={{ "--per-row": seatsPerRow, "--seats": seats } as CSSProperties}
          className={`mx-auto flex w-full max-w-[calc(var(--seats)*17rem+4rem)] flex-wrap justify-center gap-1.5 sm:gap-3 ${seats > 4 ? "xl:flex-nowrap" : "lg:flex-nowrap"} lg:max-w-[min(calc(var(--seats)*17rem+4rem),calc(100%-17rem))] short:flex-wrap short:gap-1.5`}
        >
          {view.players.map((player) => {
            const isSelf = player.id === view.viewerPlayerId;
            const canAim = choosesTarget && reach.includes(player.id);
            return (
              <li
                key={player.id}
                className={`w-[calc((100%-(var(--per-row)-1)*0.375rem)/var(--per-row))] min-w-0 sm:w-[calc((100%-(var(--per-row)-1)*0.75rem)/var(--per-row))] ${seats > 4 ? "xl:w-auto xl:flex-1" : "lg:w-auto lg:flex-1"} short:w-[calc((100%-(var(--per-row)-1)*0.375rem)/var(--per-row))] short:flex-none`}
              >
                <PlayerPlate
                  player={player}
                  isSelf={isSelf}
                  fullHp={view.config.defaultHp}
                  purse={isSelf || Boolean(lead?.card.trade)}
                  large={duel}
                  crowded={seats > 4}
                  ally={!isSelf && Boolean(self?.teamId && player.teamId === self.teamId)}
                  impact={impacts[player.id]}
                  active={view.activePlayerId === player.id && !isFinished}
                  aimed={picksOne ? targetId === player.id : reach.includes(player.id)}
                  clock={view.waitingForPlayerId === player.id ? match.clock : null}
                  onAim={canAim ? () => setAimedId(player.id) : undefined}
                />
              </li>
            );
          })}
        </ul>
        <StageArea
          stage={stage}
          crowded={seats > 4}
          spend={
            peeked
              ? [peeked.card]
              : moment === "action" || moment === "defense"
                ? picks.map((pick) => pick.card)
                : []
          }
          onNext={playing && !match.awaiting ? match.next : undefined}
        />
      </section>

      {/* 手元 */}
      {self ? (
        <section
          aria-label="あなたの手元"
          className="pb-safe relative z-10 mx-auto w-full max-w-[88rem] px-3 pt-2 sm:px-6 lg:pb-4 short:min-w-0 short:flex-1 short:overflow-y-auto short:pr-3 short:pl-0"
        >
          {/* 押すボタンは、その場面で 1 つだけ。上の線は自分の持ち時間 */}
          <div className="relative flex min-h-14 flex-col items-center justify-center gap-2 low:min-h-11 short:min-h-11 short:pr-24">
            {isMyTurn && match.clock ? (
              <TimeLine clock={match.clock} className="h-1.5 w-full max-w-md" />
            ) : null}
            {match.awaiting ? (
              <Button size="lg" variant="primary" className={MAIN_BUTTON} onClick={match.accept}>
                受け入れる
              </Button>
            ) : moment === "playing" ? (
              <Button
                size="lg"
                variant="quiet"
                className="low:!py-2 short:!py-2"
                onClick={match.skip}
              >
                飛ばす
              </Button>
            ) : mainAction ? (
              <Button
                variant={mainAction.strong ? "primary" : "secondary"}
                size="lg"
                className={MAIN_BUTTON}
                disabled={busy || mainAction.disabled}
                onClick={mainAction.run}
              >
                {mainAction.label}
              </Button>
            ) : null}
          </div>

          <ul
            aria-label="手札"
            style={{ "--per-row": slots.length > 10 ? 6 : 5 } as CSSProperties}
            className="flex flex-wrap justify-center gap-1.5 pt-2 pb-2 low:pt-1 lg:flex-nowrap lg:gap-2.5 lg:pt-3 short:flex-wrap short:gap-1.5 short:pb-0"
          >
            {slots.map(({ key, card, index, kept, use, reason }) => (
              <li
                key={key}
                className="card-reveal w-[calc((100%-(var(--per-row)-1)*0.375rem)/var(--per-row))] max-w-28 lg:w-auto lg:max-w-[min(9rem,14dvh)] lg:min-w-0 lg:flex-1 short:w-[calc((100%-(var(--per-row)-1)*0.375rem)/var(--per-row))] short:max-w-none short:flex-none"
              >
                <HandCard
                  small
                  card={card}
                  selected={
                    peeked ? peeked.index === index : picks.some((pick) => pick.index === index)
                  }
                  disabled={playing || busy || isFinished}
                  light={!scene ? "soft" : use === "main" ? "lit" : use ? "soft" : "dim"}
                  note={reason}
                  onClick={() => {
                    playSound("select");
                    // 使えない札も、押せば効果と、使えない理由が読める
                    if (!scene || !use) {
                      setPeeked(peeked?.index === index ? null : { index, card, kept });
                      return;
                    }
                    setPeeked(null);
                    setPicks((prev) => togglePick(prev, { index, card, kept }, scene));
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
          current={{ hp: self.hp, mp: self.mp, gold: self.gold }}
          caps={{ hp: view.config.maxHpCap, mp: view.config.maxMpCap }}
          busy={busy}
          onExchange={(split) => {
            if (lead) match.act({ type: "play_card", cardIndex: lead.index, split });
          }}
          onClose={() => setExchangeOpen(false)}
        />
      ) : null}
      {isFinished ? (
        <ResultScreen
          view={view}
          backLabel={mode === "practice" ? "人数を選び直す" : "戻る"}
          onRestart={onRestart}
          restarting={restarting}
          restartError={restartError}
          onBack={onBackToSetup}
        />
      ) : null}
    </div>
  );
}

/** 盤面に出たカードと、大きな 1 行。 */
function StageArea({
  stage,
  crowded,
  spend,
  onNext,
}: {
  stage: Stage;
  /** 相手が 2 段に並ぶか。縦長の画面で、札をひとまわり小さくする */
  crowded: boolean;
  /** 払う費用を出すカード */
  spend: readonly CardDefinition[];
  /** 見せている途中に盤面を押すと、次へ進む */
  onNext?: () => void;
}) {
  const costMp = spend.reduce((sum, card) => sum + card.costMp, 0);
  const picture = stage.picture ? artAt(stage.picture) : undefined;
  const shown = picture ? 1 : stage.cards.length;
  // 何枚重ねても、札 2 枚分の幅に収める
  const step = shown > 1 ? Math.min(0.5, 0.95 / (shown - 1)) : 1;
  const itemClass = "card-reveal w-(--card) [&+&]:-ml-[calc(var(--card)*(1-var(--step)))]";

  return (
    <div className="relative flex flex-1 items-center justify-center gap-5 py-3 squat:py-0.5 low:gap-3.5 low:py-1 sm:gap-10 lg:gap-14 short:gap-3 short:py-1">
      {onNext ? (
        <button
          type="button"
          aria-label="次へ進む"
          onClick={onNext}
          className="absolute inset-0 z-10 cursor-pointer"
        />
      ) : null}
      {shown > 0 ? (
        <ul
          key={stage.key}
          style={{ "--step": step } as CSSProperties}
          className={`flex shrink-0 low:[--card:5.75rem] ${shown > 1 ? "[--card:6rem]" : "[--card:clamp(5.5rem,17dvh,9rem)]"} ${crowded ? "sm:[--card:8rem] lg:[--card:clamp(6.25rem,60dvh-21rem,18rem)] xl:[--card:clamp(7.5rem,60dvh-16.25rem,18rem)]" : "sm:[--card:clamp(9rem,22dvh,15rem)] lg:[--card:clamp(7.5rem,60dvh-16.25rem,18rem)]"} short:[--card:5.5rem]`}
        >
          {picture ? (
            <li className={`${itemClass} aspect-square border border-ink`}>
              <ArtImage art={picture} width={288} />
            </li>
          ) : (
            stage.cards.map((card, nth) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: 同じカードを重ねられるので、何枚目かで区別する
                key={`${card.id}#${nth}`}
                className={itemClass}
              >
                <HandCard card={card} />
              </li>
            ))
          )}
        </ul>
      ) : null}
      <div
        className={`stage-text max-w-xs min-w-0 sm:max-w-md ${shown > 0 ? "" : "text-center"}`}
        aria-live="polite"
      >
        {stage.route ? (
          <p className="mb-2 flex items-center gap-2 text-sm sm:text-base">
            <span className={stage.route.to ? "truncate" : ""}>{stage.route.from}</span>
            {stage.route.to ? (
              <>
                <ArrowRight aria-label="から" className="h-4 w-4 shrink-0 text-gold" />
                <span className="truncate">{stage.route.to}</span>
              </>
            ) : null}
          </p>
        ) : null}
        <p className="font-serif text-2xl leading-snug text-balance low:text-xl sm:text-4xl lg:text-5xl squat:text-3xl short:text-lg">
          {stage.element && stage.element !== "none" ? (
            <ElementGlyph
              element={stage.element}
              className={`mr-2 inline-block h-[0.85em] w-[0.85em] align-[-0.06em] ${ELEMENT_META[stage.element].textClass}`}
            />
          ) : null}
          {stage.title}
        </p>
        {stage.outcome ? (
          <p
            className={`mt-2 font-serif text-lg low:mt-1 low:text-base sm:mt-3 sm:text-2xl short:text-base ${stage.outcome.safe ? "text-moss" : "text-blood"}`}
          >
            {stage.outcome.text}
          </p>
        ) : null}
        {stage.detail ? (
          <p className="mt-2 text-sm leading-relaxed low:mt-1 low:text-[13px] low:leading-snug sm:mt-3 sm:text-base short:text-[13px]">
            {stage.detail}
          </p>
        ) : null}
        {stage.aside ? (
          <p className="mt-2.5 border-l-2 border-gold pl-3 text-sm leading-relaxed low:mt-1.5 low:text-[13px] low:leading-snug sm:mt-4 sm:text-base squat:mt-2 squat:text-sm short:mt-1.5 short:text-[13px]">
            {stage.aside.title ? (
              <span className="block font-serif text-[1.1em]">{stage.aside.title}</span>
            ) : null}
            {stage.aside.text}
          </p>
        ) : null}
        {costMp > 0 ? (
          <p className="mt-2 low:mt-1 low:text-sm sm:mt-3">
            <CardCost costMp={costMp} /> を払う
          </p>
        ) : null}
      </div>
    </div>
  );
}
