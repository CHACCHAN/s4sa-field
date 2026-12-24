import {
  type BattleEvent,
  type CardDefinition,
  type MaskedMatchView,
  OFFICIAL_REGISTRY,
  stackElement,
} from "@s4sa-field/shared";
import { headlineOf, isReadable } from "./headline";
import { ELEMENT_META } from "./labels";
import { stackDamage, stackEventsFrom } from "./stack";

/** 盤面の中央に出すもの。カードと大きな 1 行だけで、いま何が起きているかを伝える。 */
export interface Stage {
  /** 中身が変わったら、カードを出し直す合図 */
  key: string;
  cards: CardDefinition[];
  title: string;
  detail?: string;
  /** だれの一手か。相手のある一手では、だれへかも示す */
  route?: { from: string; to?: string };
}

export type Moment = "playing" | "action" | "defense" | "waiting";

/** 手札から選んでいるもの */
export interface StagePicks {
  cards: readonly CardDefinition[];
  /** 選んだ札が狙う相手 */
  targetId?: string;
  /** 狙う相手を選べるか */
  choosesTarget: boolean;
  /** まだ重ねられる札があるか */
  canStackMore: boolean;
  /** 使える札が 1 枚でもあるか */
  anyUsable: boolean;
}

export function describeStage(
  view: MaskedMatchView,
  events: readonly BattleEvent[],
  moment: Moment,
  picks: StagePicks,
): Stage {
  const selfId = view.viewerPlayerId;
  const selfName = view.players.find((p) => p.id === selfId)?.name;
  const callName = (id: string) =>
    id === selfId
      ? "あなた"
      : (view.players.find((p) => p.id === id && p.name !== selfName)?.name ?? "相手");
  const cardsOf = (ids: readonly (string | undefined)[]) =>
    ids.flatMap((id) => (id && (view.knownCards[id] ?? OFFICIAL_REGISTRY.cards[id])) || []);
  const routeOf = (
    from: string | undefined,
    to: string | undefined,
    lead: CardDefinition | undefined,
  ): Stage["route"] => {
    if (!from) return undefined;
    if (view.players.length > 2 && lead?.targetScope === "aoe") {
      return { from: callName(from), to: "敵全員" };
    }
    return { from: callName(from), to: to && from !== to ? callName(to) : undefined };
  };

  // 最後に使われた札と、それを受けた札
  const played = stackEventsFrom(
    events,
    events.findLast((e) => e.type === "action.declared" && e.cardId && e.reason !== "stack"),
  );

  if (moment === "playing") {
    const playedSeq = played[0]?.seq ?? Number.POSITIVE_INFINITY;
    const guards = stackEventsFrom(
      events,
      events.find((e) => e.seq > playedSeq && e.type === "defense.resolved" && e.cardId),
    );
    const shown = guards.length > 0 ? guards : played;
    const last = events.findLast(isReadable);
    const lead = cardsOf([played[0]?.cardId])[0];
    return {
      key: `play-${shown[0]?.seq}`,
      cards: cardsOf(shown.map((e) => e.cardId)),
      // 札を出した直後は、だれの一手かが上に出ているので、札の名前だけでよい
      title:
        last?.type === "action.declared" && last.cardId
          ? (cardsOf([last.cardId])[0]?.name ?? "")
          : last
            ? headlineOf(last, view.players, selfId)
            : "",
      route: routeOf(played[0]?.actorId, played[0]?.targetId, lead),
    };
  }

  const lead = picks.cards[0];

  if (moment === "defense" && view.pendingAttack) {
    const attack = view.pendingAttack;
    return {
      key: `incoming-${played[0]?.seq}`,
      cards: cardsOf([attack.sourceCardId, ...(attack.extraCardIds ?? [])]),
      title: attack.instantDefeat ? "一撃必殺！" : `攻撃 ${attack.baseDamage}`,
      detail: lead
        ? `${picks.cards.length > 1 ? picks.cards.map((c) => c.name).join("＋") : lead.description}${picks.canStackMore ? " ほかの防具も重ねられます。" : ""}`
        : picks.anyUsable
          ? "防ぐカードを選べます。"
          : "防げるカードがありません。",
      route: routeOf(attack.sourcePlayerId, selfId, undefined),
    };
  }

  if (moment === "action") {
    if (!lead) {
      return {
        key: "choose",
        cards: [],
        title: "あなたの番",
        detail: picks.anyUsable
          ? "カードを選んでください。"
          : "使えるカードがありません。祈って、次に備えます。",
      };
    }
    const count = picks.cards.length;
    const mixed = new Set(picks.cards.map((c) => c.element).filter((e) => e !== "none")).size > 1;
    const effect =
      count === 1
        ? lead.description
        : mixed
          ? "属性が混ざるので、無属性になります。"
          : `${count}枚を重ねた${ELEMENT_META[stackElement(picks.cards)].label}属性の攻撃。`;
    return {
      key: `select-${lead.id}`,
      cards: [...picks.cards],
      title: count > 1 ? `攻撃 ${stackDamage(picks.cards)}` : lead.name,
      detail: `${effect}${picks.canStackMore ? " ほかの武器も重ねられます。" : ""}`,
      // 1 対 1 では狙いが決まっているので、わざわざ示さない
      route:
        picks.choosesTarget && picks.targetId
          ? { from: `狙い: ${callName(picks.targetId)}（絵を押して変更）` }
          : undefined,
    };
  }

  const waiting = view.waitingForPlayerId;
  return {
    key: "wait",
    cards: [],
    title:
      view.phase === "finished" ? "決着" : `${waiting ? callName(waiting) : "相手"}が考えています…`,
  };
}
