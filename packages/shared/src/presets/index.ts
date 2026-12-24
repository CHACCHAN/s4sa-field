import type { CardDefinition, EffectRegistry, StatusDefinition } from "../engine/types";
import { OFFICIAL_CARDS, STANDARD_PACK } from "./cards";
import { OFFICIAL_STATUSES } from "./statuses";

export { OFFICIAL_CARDS, OFFICIAL_STATUSES, STANDARD_PACK };

/**
 * Builds a fresh EffectRegistry populated with all 36 official cards and 8 official statuses.
 */
export function createOfficialRegistry(): EffectRegistry {
  const cards: Record<string, CardDefinition> = {};
  for (const card of OFFICIAL_CARDS) {
    cards[card.id] = card;
  }
  const statuses: Record<string, StatusDefinition> = {};
  for (const status of OFFICIAL_STATUSES) {
    statuses[status.id] = status;
  }
  return { cards, statuses };
}

export const OFFICIAL_REGISTRY: EffectRegistry = createOfficialRegistry();
export * from "./characters";
