import type { EffectGraphV1 } from "../ir";
import type { CardCategory, Element } from "../types";
import type { CardDefinition } from "./types";

/*
 * 手札の組み合わせと属性の決まり（docs/02 §1）。
 * 審判（reducer）・コンピューター・画面が、必ずここの同じ関数で判断する。
 */

/** 火は水で、水は火で、木は土で、土は木で防ぐ */
const BLOCKED_BY: Partial<Record<Element, Element>> = {
  fire: "water",
  water: "fire",
  wood: "earth",
  earth: "wood",
};

/** その属性の攻撃を、守で防げる防具の属性。`"any"` はどれでも、`null` はどれでも防げない。 */
export function guardElementFor(attack: Element): Element | "any" | null {
  if (attack === "none" || attack === "dark") return "any";
  return BLOCKED_BY[attack] ?? null;
}

/** 守で防げるか。光の防具は、火・水・木・土のどれの代わりにもなる。 */
export function canGuardAgainst(attack: Element, guard: Element): boolean {
  const needed = guardElementFor(attack);
  if (needed === null) return false;
  return needed === "any" || guard === needed || guard === "light";
}

/** 重ねた武器の属性。違う属性が混ざると無属性になる。光は火・水・木・土に合わせられる。 */
export function combineElements(cards: readonly Pick<CardDefinition, "element">[]): Element {
  const elements = new Set(cards.map((card) => card.element));
  const hasLight = elements.delete("light");
  if (elements.size === 0) return hasLight ? "light" : "none";
  const [only] = elements;
  if (elements.size > 1 || !only || (hasLight && only === "dark")) return "none";
  return only;
}

/** ほかの武器と一緒に出せる武器か。全員を狙うものや例外枠は 1 枚で使う。 */
function isCombinableWeapon(card: CardDefinition): boolean {
  return (
    card.category === "weapon" &&
    card.isAttack &&
    card.targetScope === "single" &&
    card.tier !== "exception"
  );
}

/** 一度に出せる武器の組か。ふつうの武器は 1 枚まで、＋攻は何枚でも重ねられる。 */
export function canCombineWeapons(cards: readonly CardDefinition[]): boolean {
  if (cards.length <= 1) return true;
  return cards.every(isCombinableWeapon) && cards.filter((card) => !card.isPlus).length <= 1;
}

/** 自分の番に使えるカードか。守りの効果しか持たないカードは、攻撃されたときにだけ使う。 */
export function canUseOnTurn(card: {
  category: CardCategory;
  effectGraph: EffectGraphV1;
}): boolean {
  if (card.category === "armor") return false;
  return card.effectGraph.nodes.some(
    (node) => node.type === "trigger.on_event" && node.params.event !== "defense.resolve",
  );
}

export interface IncomingAttack {
  element: Element;
  unblockable: boolean;
  instantDefeat: boolean;
}

function filterMatches(card: CardDefinition, attack: Element): boolean {
  return card.effectGraph.nodes.every((node) => {
    if (node.type !== "action.reflect" && node.type !== "action.negate") return true;
    const { elements } = node.params;
    return !elements || elements.length === 0 || elements.includes(attack);
  });
}

/** この攻撃を、そのカードで防げるか。 */
export function canGuardWith(card: CardDefinition, attack: IncomingAttack): boolean {
  if (!card.guardStyle) return false;
  if (card.guardStyle !== "block") return filterMatches(card, attack.element);
  // 一撃必殺には大きさが無いので、守では減らせない
  return (
    !attack.unblockable && !attack.instantDefeat && canGuardAgainst(attack.element, card.element)
  );
}

/** 一度に出せる防具の組か。守は何枚でも足せるが、はね返す・弾く・打ち消すは 1 枚で使う。 */
export function canCombineGuards(cards: readonly CardDefinition[]): boolean {
  return cards.length <= 1 || cards.every((card) => card.guardStyle === "block");
}

/**
 * 守の組のうち、受けるダメージがいちばん小さく、無駄と枚数もいちばん少ないもの。
 * コンピューターの判断と、画面のおすすめに使う。
 */
export function chooseBlocks<T extends { card: Pick<CardDefinition, "guard"> }>(
  guards: readonly T[],
  damage: number,
  limit: number,
): T[] {
  let best: T[] = [];
  let bestRest = damage;
  let bestSpare = 0;
  const visit = (from: number, picked: T[], total: number) => {
    const rest = Math.max(0, damage - total);
    const spare = Math.max(0, total - damage);
    const gain = bestRest - rest || bestSpare - spare || best.length - picked.length;
    if (gain > 0) {
      best = picked;
      bestRest = rest;
      bestSpare = spare;
    }
    if (rest === 0 || picked.length >= limit) return;
    for (let i = from; i < guards.length; i++) {
      const next = guards[i];
      if (next) visit(i + 1, [...picked, next], total + next.card.guard);
    }
  };
  visit(0, [], 0);
  return best;
}
