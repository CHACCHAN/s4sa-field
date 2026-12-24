import type { CardDefinition } from "./types";

type Element = CardDefinition["element"];

/** 一度に重ねて出せる枚数（最初の 1 枚を含む） */
export const MAX_STACK_CARDS = 3;

/** ほかの武器と重ねて出せる武器か。即死・割合ダメージ・例外枠は 1 枚で使う。 */
export function isStackableWeapon(card: CardDefinition): boolean {
  return (
    card.category === "weapon" &&
    card.targetScope === "single" &&
    card.tier !== "exception" &&
    !card.effectGraph.nodes.some(
      (node) =>
        node.type === "action.instant_defeat" ||
        (node.type === "action.deal_damage" && node.params.kind === "percent"),
    )
  );
}

export function isDefenseCard(card: CardDefinition): boolean {
  return card.isDefense === true || card.category === "armor";
}

/** 重ねた武器の属性。無属性は相手に合わせ、違う属性が混ざると無属性になる。 */
export function stackElement(cards: readonly Pick<CardDefinition, "element">[]): Element {
  const elements = new Set(cards.map((card) => card.element).filter((e) => e !== "none"));
  const [only] = elements;
  return elements.size === 1 && only ? only : "none";
}
