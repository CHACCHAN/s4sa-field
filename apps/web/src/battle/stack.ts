import {
  type BattleEvent,
  type CardDefinition,
  isDefenseCard,
  isStackableWeapon,
  MAX_STACK_CARDS,
} from "@s4sa-field/shared";
import { cardGist } from "../cards/gist";

export interface HandPick {
  index: number;
  card: CardDefinition;
}

/** いまの選び方に、このカードを重ねられるか。サーバーの判定と同じ条件にする。 */
export function canAddToStack(
  picks: readonly HandPick[],
  card: CardDefinition,
  wallet: { mp: number; gold: number },
  phase: "action" | "defense",
): boolean {
  const canStack = phase === "defense" ? isDefenseCard : isStackableWeapon;
  const all = [...picks.map((pick) => pick.card), card];
  return (
    picks.length > 0 &&
    all.length <= MAX_STACK_CARDS &&
    all.every(canStack) &&
    all.reduce((sum, c) => sum + c.costMp, 0) <= wallet.mp &&
    all.reduce((sum, c) => sum + c.costGold, 0) <= wallet.gold
  );
}

/** 手札を押したあとの選び方。もう一度押すと外れ、重ねられないカードなら選び直す。 */
export function togglePick(
  picks: readonly HandPick[],
  pressed: HandPick,
  wallet: { mp: number; gold: number },
  phase: "action" | "defense",
): HandPick[] {
  if (picks.some((pick) => pick.index === pressed.index)) {
    return picks.filter((pick) => pick.index !== pressed.index);
  }
  return canAddToStack(picks, pressed.card, wallet, phase) ? [...picks, pressed] : [pressed];
}

/** 重ねた武器の、攻撃の合計 */
export function stackDamage(cards: readonly CardDefinition[]): number {
  return cards.reduce(
    (sum, card) => sum + (Number.parseInt(cardGist(card).value ?? "0", 10) || 0),
    0,
  );
}

/** 重ねて出されたカードの出来事を、最初の 1 枚から順に取り出す */
export function stackEventsFrom(
  events: readonly BattleEvent[],
  first: BattleEvent | undefined,
): BattleEvent[] {
  if (!first) return [];
  return [
    first,
    ...events.filter(
      (event) =>
        event.seq > first.seq &&
        event.type === first.type &&
        event.turn === first.turn &&
        event.actorId === first.actorId &&
        event.reason === "stack",
    ),
  ];
}
