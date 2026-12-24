import { type CardDefinition, isDefenseCard } from "@s4sa-field/shared";

export interface Usability {
  usable: boolean;
  /** 使えない理由。いまは出番のない札には付けない */
  reason?: string;
}

/** その場面で、手札のカードを使えるか。 */
export function usabilityOf(
  card: CardDefinition,
  wallet: { mp: number; gold: number },
  phase: "action" | "defense",
  validTargets?: readonly string[],
): Usability {
  const fits =
    phase === "defense"
      ? isDefenseCard(card)
      : card.category !== "armor" &&
        (card.isAttack || !card.isDefense || card.targetScope === "self");
  if (!fits) return { usable: false };
  if (card.costMp > wallet.mp) return { usable: false, reason: "MP不足" };
  if (card.costGold > wallet.gold) return { usable: false, reason: "お金不足" };
  const needsTarget = card.targetScope === "single" || card.targetScope === "aoe";
  if (phase === "action" && needsTarget && !validTargets?.length) {
    return { usable: false, reason: "狙えない" };
  }
  return { usable: true };
}
