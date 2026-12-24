import {
  type BattleEvent,
  type CardDefinition,
  combineElements,
  type Element,
  guardElementFor,
  type MaskedMatchView,
  OFFICIAL_REGISTRY,
} from "@s4sa-field/shared";
import { damageAfter, describeGuards, stackEventsFrom } from "./hand";
import { headlineOf, isReadable } from "./headline";
import { ELEMENT_META } from "./labels";
import { type Mood, moodOfCards } from "./mood";

/** 盤面の中央に出すもの。カードと大きな 1 行だけで、いま何が起きているかを伝える。 */
export interface Stage {
  /** 中身が変わったら、カードを出し直す合図 */
  key: string;
  cards: CardDefinition[];
  /** 病にかかった、悪魔が現れた、といった出来事の絵の置き場所。あれば札の代わりに出す */
  picture?: string;
  /** 効果に合わせて変わる背景。無ければ静かなまま */
  mood?: Mood;
  title: string;
  /** 攻撃の属性。大きな 1 行の横に印を出す */
  element?: Element;
  /** 防いだ結果の見込み */
  outcome?: { text: string; safe: boolean };
  detail?: string;
  /** 使う防具の効き目や、いまは使えない理由。本文とは分けて添える */
  aside?: { title?: string; text: string };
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
  /** まだ一緒に出せる札があるか */
  canAddMore: boolean;
  /** 使える札が 1 枚でもあるか */
  anyUsable: boolean;
  /** 使えないけれど、読むために押した札 */
  peek?: { card: CardDefinition; why?: string };
}

/** その攻撃を、何で防げるか */
export function guardHint(attack: {
  element: Element;
  unblockable: boolean;
  instantDefeat: boolean;
}): string {
  if (attack.instantDefeat) return "当たれば倒れます。守では防げません。";
  const needed = guardElementFor(attack.element);
  if (needed === null || attack.unblockable) {
    return `${attack.element === "light" ? "光" : "この攻撃"}は、守では防げません。`;
  }
  if (attack.element === "dark") return "少しでも通ると倒れます。どの防具でも防げます。";
  if (needed === "any") return "どの防具でも防げます。";
  return `${ELEMENT_META[needed].label}か光の防具で防げます。`;
}

const SPECIAL_GUARDS = {
  reflect: "攻撃した人へはね返す",
  deflect: "ほかのだれかへ弾く",
  stop: "打ち消す",
} as const;

/** 札ではなく、起きたことそのものを見せる絵 */
function pictureOf(event: BattleEvent, doom: boolean): string | undefined {
  switch (event.type) {
    case "status.applied":
    case "status.worsened": {
      const status = OFFICIAL_REGISTRY.statuses[event.statusId ?? ""];
      // 加護は、かけた札がそのまま見えていればよい
      return status && status.kind !== "blessing" ? `statuses/${status.id}` : undefined;
    }
    case "action.discarded":
      return doom ? "events/sacrifice" : "events/discard";
    case "doom.started":
      return "events/doom";
    case "doom.struck":
      return `events/${event.reason}`;
    default:
      return undefined;
  }
}

/** 起きたことに合わせた背景。病や回復は、出した札の属性より優先する */
function moodOf(event: BattleEvent | undefined, cards: readonly CardDefinition[]) {
  switch (event?.type) {
    case "heal.applied":
      return "heal";
    case "doom.started":
    case "doom.struck":
      return "doom";
    case "status.applied":
    case "status.worsened":
      return MOOD_OF_STATUS[event.statusId ?? ""] ?? moodOfCards(cards);
    default:
      return moodOfCards(cards);
  }
}

const MOOD_OF_STATUS: Readonly<Record<string, Mood>> = {
  cold: "cold",
  fever: "fever",
  hell: "hell",
  heaven: "heaven",
  fog: "fog",
  flash: "flash",
  dream: "dream",
  gloom: "gloom",
};

const elementName = (element: Element) =>
  element === "none" ? "" : `${ELEMENT_META[element].label}の`;

export function describeStage(
  view: MaskedMatchView,
  events: readonly BattleEvent[],
  moment: Moment,
  picks: StagePicks,
): Stage {
  const stage = arrangeStage(view, events, moment, picks);
  // 終末が来たら、何も起きていないあいだも赤く陰ったままにする
  return { ...stage, mood: stage.mood ?? (view.doom ? "doom" : undefined) };
}

function arrangeStage(
  view: MaskedMatchView,
  events: readonly BattleEvent[],
  moment: Moment,
  picks: StagePicks,
): Stage {
  const selfId = view.viewerPlayerId;
  const self = view.players.find((p) => p.id === selfId);
  const callName = (id: string) =>
    id === selfId
      ? "あなた"
      : (view.players.find((p) => p.id === id && p.name !== self?.name)?.name ?? "相手");
  const cardsOf = (ids: readonly (string | undefined)[]) =>
    ids.flatMap((id) => (id && (view.knownCards[id] ?? OFFICIAL_REGISTRY.cards[id])) || []);

  if (moment === "playing") {
    // 最後に出されたカード。攻撃・防御・取引のどれでもよい
    const lead = events.findLast(
      (e) =>
        e.cardId &&
        e.reason !== "stack" &&
        (e.type === "action.declared" ||
          e.type === "action.exchanged" ||
          e.type === "defense.resolved" ||
          e.type === "trade.sold" ||
          e.type === "trade.bought"),
    );
    const cards = cardsOf(stackEventsFrom(events, lead).map((e) => e.cardId));
    const last = events.findLast(isReadable);
    const isDeclared = last?.type === "action.declared" && last.cardId;
    const toAll = view.players.length > 2 && cards[0]?.targetScope === "aoe";
    const picture = last && pictureOf(last, view.doom);
    const showsTarget = lead?.type !== "defense.resolved" && lead?.targetId !== lead?.actorId;
    return {
      key: picture ? `event-${last.seq}` : `play-${lead?.seq}`,
      cards,
      picture,
      mood: moodOf(last, cards),
      // 札を出した直後は、だれの一手かが上に出ているので、札の名前だけでよい
      title: isDeclared
        ? (cardsOf([last.cardId])[0]?.name ?? "")
        : last
          ? headlineOf(last, view.players, selfId)
          : "",
      route:
        lead?.actorId &&
        !picture &&
        (isDeclared || (showsTarget && last?.targetId === lead.targetId))
          ? {
              from: callName(lead.actorId),
              to: !showsTarget
                ? undefined
                : toAll
                  ? "敵全員"
                  : lead.targetId && callName(lead.targetId),
            }
          : undefined,
    };
  }

  if (picks.peek) {
    const { card, why } = picks.peek;
    return {
      key: `peek-${card.id}`,
      cards: [card],
      title: card.name,
      detail: card.description,
      aside: why ? { text: why } : undefined,
    };
  }

  const [lead] = picks.cards;

  if (moment === "defense" && view.pendingAttack) {
    const attack = view.pendingAttack;
    // 最後に選んだ防具の説明を読ませる
    return {
      key: `incoming-${view.version}`,
      cards: cardsOf([attack.sourceCardId, ...attack.extraCardIds]),
      mood: attack.element === "none" ? "strike" : attack.element,
      title: attack.instantDefeat
        ? "一撃必殺！"
        : `${elementName(attack.element)}攻撃 ${attack.baseDamage}`,
      element: attack.element,
      outcome: outcomeOf(picks.cards, attack, Boolean(self?.statuses.some(isTaunt))),
      detail: `${guardHint(attack)}${
        self?.statuses.some((s) => s.statusId === "flash") ? "閃光で、1枚しか使えません。" : ""
      }`,
      aside:
        picks.cards.length > 0
          ? {
              title: picks.cards.map((card) => card.name).join("＋"),
              text: describeGuards(picks.cards),
            }
          : undefined,
      route: { from: callName(attack.sourcePlayerId), to: "あなた" },
    };
  }

  if (moment === "action") {
    if (!lead) {
      return {
        key: "choose",
        cards: [],
        title: "あなたの番",
        detail: picks.anyUsable ? "カードを選んでください。" : "使えるカードがありません。",
      };
    }
    const base = {
      key: `select-${lead.id}`,
      cards: [...picks.cards],
      mood: moodOfCards(picks.cards),
      // 1 対 1 では狙いが決まっているので、わざわざ示さない
      route:
        picks.choosesTarget && picks.targetId
          ? {
              from: `${lead.targetScope === "any" ? "だれに" : "狙い"}: ${callName(picks.targetId)}（名札を押して変更）`,
            }
          : undefined,
    };
    if (lead.category === "armor") {
      return {
        ...base,
        title: picks.cards.length > 1 ? `防具を${picks.cards.length}枚捨てる` : lead.name,
        detail: picks.cards.length > 1 ? "同じ枚数を授かれます。" : lead.description,
        aside:
          picks.cards.length > 1
            ? undefined
            : { text: "攻撃されたときに使います。いらなければ、捨てて引き直せます。" },
      };
    }
    if (lead.trade === "sell") {
      const goods = picks.cards[1];
      return {
        ...base,
        title: goods ? `¥${goods.price}で売る` : "売る",
        detail: goods
          ? `「${goods.name}」を売りつけます。¥が足りない相手は、MPやHPで払います。`
          : "売るカードを選んでください。",
      };
    }
    const damage = picks.cards.reduce((sum, card) => sum + card.attack, 0);
    const element = combineElements(picks.cards);
    const mixed = new Set(picks.cards.map((c) => c.element).filter((e) => e !== "none")).size > 1;
    const stacked = picks.cards.length > 1;
    const canName = lead.category === "weapon" && lead.tier !== "exception" && damage > 0;
    return {
      ...base,
      title: canName ? `${elementName(element)}攻撃 ${damage}` : lead.name,
      element: canName ? element : undefined,
      detail: [
        stacked ? picks.cards.map((c) => c.name).join("＋") : lead.description,
        stacked && mixed && element === "none" ? "属性が混ざり、無属性になりました。" : "",
        picks.canAddMore ? "＋攻のカードを重ねられます。" : "",
      ]
        .filter(Boolean)
        .join(stacked ? "。" : ""),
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

const isTaunt = (status: { statusId: string }) => status.statusId === "taunt";

/** 選んだ防具で、どうなるか。確かなことだけを出す。 */
function outcomeOf(
  cards: readonly CardDefinition[],
  attack: NonNullable<MaskedMatchView["pendingAttack"]>,
  halved: boolean,
): Stage["outcome"] {
  const [lead] = cards;
  if (lead?.guardStyle && lead.guardStyle !== "block") {
    return { text: SPECIAL_GUARDS[lead.guardStyle], safe: true };
  }
  const passed = attack.instantDefeat ? null : damageAfter(cards, attack.baseDamage);
  if (passed === null) return undefined;
  if (passed === 0) return { text: "防ぎきれる", safe: true };
  if (attack.element === "dark") return { text: "このままでは倒れる", safe: false };
  return { text: `${halved ? Math.ceil(passed / 2) : passed}ダメージ受ける`, safe: false };
}
