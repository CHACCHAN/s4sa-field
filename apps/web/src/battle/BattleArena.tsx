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
import { playSound } from "../sound/player";
import { BattleMenu } from "./BattleMenu";
import { ExchangeDialog } from "./ExchangeDialog";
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
import { OpponentSeat, SelfPlate } from "./PlayerHud";
import { ResultScreen } from "./ResultScreen";
import { describeStage, type Moment, type Stage } from "./stage";
import { type MatchMode, useMatch } from "./useMatch";
import { readFastSetting, writeFastSetting } from "./usePlayback";
import { VfxCanvas } from "./VfxCanvas";

/** 残りがこの秒数を切ったときだけ、持ち時間を知らせる */
const HURRY_SEC = 15;

const GUARD_LABELS = { block: "防ぐ", reflect: "はね返す", deflect: "弾く", stop: "打ち消す" };

interface MainAction {
  label: string;
  /** その場面でふつうに選ぶ手か。目立つ色にする */
  strong: boolean;
  disabled?: boolean;
  run: () => void;
}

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
      ...(scene ? usabilityOf(slot, scene, picks) : { use: null, reason: undefined }),
    }))
    .sort((a, b) => compareInHand(a.card, b.card));

  const lead = picks[0];
  const targets =
    lead?.card.targetScope === "single" ? (view.validTargetsByCardIndex[lead.index] ?? []) : [];
  const targetId = aimedId && targets.includes(aimedId) ? aimedId : targets[0];
  const choosesTarget = moment === "action" && targets.length > 1;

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
  });

  const mainAction = describeAction();

  const log = useMemo(() => events.filter(isReadable), [events]);
  const duel = opponents.length === 1;
  const canLoseByLeaving = mode !== "practice" && !isFinished && Boolean(self?.alive);

  const handleLeave = () => {
    // 人との対戦では、待たせないように降参してから抜ける
    if (canLoseByLeaving) void api.leaveMatch(view.matchId).catch(() => undefined);
    onBackToSetup();
  };

  /** いま押せる、ただ 1 つのボタン */
  function describeAction(): MainAction | null {
    const indexes = picks.map((pick) => pick.index);
    if (moment === "defense") {
      const style = lead?.card.guardStyle;
      return {
        label: !lead ? "そのまま受ける" : style ? GUARD_LABELS[style] : "防ぐ",
        strong: Boolean(lead),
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
      disabled:
        (card.trade === "sell" && picks.length < 2) || (card.targetScope === "single" && !targetId),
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
      <TableBackdrop opacityClass="opacity-30" drift>
        <div className="absolute inset-0 bg-linear-to-t from-paper via-paper/40 to-paper/20" />
      </TableBackdrop>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex items-center justify-between px-2 pt-1 sm:px-4 sm:pt-3">
        <span>
          <span className="flex items-center gap-2 short:fixed short:bottom-2 short:left-2">
            {view.doom && !isFinished ? (
              <span
                title="授かるのは武器だけになり、悪魔がHPを奪います"
                className="bg-blood-wash px-3 py-1 font-dot text-blood"
              >
                終末
              </span>
            ) : null}
            {remainingSec !== null && remainingSec <= HURRY_SEC && !isFinished ? (
              <span className="bg-paper/90 px-3 py-1 font-dot text-blood">
                あと<span className="numerals px-1 text-2xl">{remainingSec}</span>秒
              </span>
            ) : null}
          </span>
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

      {/* 盤面。1 対 1 の広い画面では、相手をまん中に据え、札とことばを左右に置く */}
      <section
        aria-label="盤面"
        className={`relative flex flex-1 flex-col px-3 pt-11 sm:px-6 short:w-[46%] short:flex-none short:pt-2 ${
          duel
            ? "lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-14 lg:pt-8"
            : "sm:pt-9 lg:pt-6 squat:pt-4"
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
                  fullHp={view.config.defaultHp}
                  purse={Boolean(lead?.card.trade)}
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
          className="pb-safe relative z-10 mx-auto grid w-full max-w-[88rem] gap-x-8 gap-y-2.5 px-3 pt-2 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-end lg:pb-4 short:min-w-0 short:grid-cols-1 short:flex-1 short:content-start short:gap-y-2 short:overflow-y-auto short:pr-3 short:pl-0"
        >
          <div className="mx-auto w-full max-w-xl lg:mx-0 lg:max-w-md short:max-w-none short:pr-11">
            <SelfPlate player={self} fullHp={view.config.defaultHp} impact={impacts[self.id]} />
          </div>

          {/* 押すボタンは、その場面で 1 つだけ */}
          <div className="flex min-h-14 items-center justify-center low:min-h-11 short:min-h-0">
            {moment === "playing" ? (
              <Button size="lg" variant="quiet" className="low:!py-2" onClick={match.skip}>
                結果まで飛ばす
              </Button>
            ) : mainAction ? (
              <Button
                variant={mainAction.strong ? "primary" : "secondary"}
                size="lg"
                className="max-sm:!py-3 low:!py-2 short:!py-2.5"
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
            className="flex flex-wrap justify-center gap-1.5 pt-2 pb-2 lg:col-span-3 lg:flex-nowrap lg:gap-2.5 lg:pt-3 short:col-span-1 short:flex-wrap short:gap-1.5 short:pb-0"
          >
            {slots.map(({ key, card, index, kept, use, reason }) => (
              <li
                key={key}
                className="card-reveal w-[calc((100%-(var(--per-row)-1)*0.375rem)/var(--per-row))] max-w-28 lg:w-auto lg:max-w-[min(9rem,14dvh)] lg:min-w-0 lg:flex-1 short:w-[calc((100%-(var(--per-row)-1)*0.375rem)/var(--per-row))] short:max-w-none short:flex-none"
              >
                <HandCard
                  small
                  card={card}
                  selected={picks.some((pick) => pick.index === index)}
                  disabled={!use || busy}
                  light={!scene ? "soft" : use === "main" ? "lit" : use ? "soft" : "dim"}
                  note={reason}
                  onClick={() => {
                    if (!scene) return;
                    playSound("select");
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
  const picture = stage.picture ? artAt(stage.picture) : undefined;
  const shown = picture ? 1 : stage.cards.length;
  const itemClass = `card-reveal w-[clamp(5.5rem,13dvh,8rem)] low:w-[3.75rem] low:[&+&]:-ml-10 sm:w-[clamp(6rem,13dvh,11rem)] [&+&]:-ml-[4.5rem] sm:[&+&]:-ml-14 short:w-20 short:[&+&]:-ml-14 ${duel ? "lg:w-[clamp(11rem,29dvh,18rem)] lg:[&+&]:-ml-[9rem]" : ""}`;

  return (
    <div
      className={`flex flex-1 items-center justify-center gap-5 py-3 low:gap-3.5 low:py-2 sm:gap-10 squat:py-2 short:gap-3 short:py-1 ${duel ? "lg:contents" : ""}`}
    >
      {shown > 0 ? (
        <ul
          key={stage.key}
          className={`flex shrink-0 ${duel ? "lg:col-start-1 lg:row-start-1 lg:justify-self-end" : ""}`}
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
        className={`max-w-xs min-w-0 ${shown > 0 ? "" : "text-center"} ${duel ? "lg:col-start-3 lg:row-start-1 lg:max-w-sm lg:text-left" : "sm:max-w-md"}`}
        aria-live="polite"
      >
        {stage.route ? (
          <p className="mb-2 flex items-center gap-2 text-sm text-ink-soft sm:text-base">
            <span className={stage.route.to ? "truncate" : ""}>{stage.route.from}</span>
            {stage.route.to ? (
              <>
                <ArrowRight aria-label="から" className="h-4 w-4 shrink-0 text-gold" />
                <span className="truncate">{stage.route.to}</span>
              </>
            ) : null}
          </p>
        ) : null}
        <p
          className={`font-serif text-2xl leading-snug text-balance low:text-xl sm:text-3xl short:text-lg ${duel ? "lg:text-5xl" : "lg:text-4xl squat:text-3xl"}`}
        >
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
          <p className="mt-2 text-sm leading-relaxed text-ink-soft low:mt-1 low:text-[13px] low:leading-snug sm:mt-3 sm:text-base short:text-[13px]">
            {stage.detail}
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
