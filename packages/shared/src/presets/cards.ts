import type { CardDefinition } from "../engine/types";
import { STANDARD_PACK } from "./standard";

export { STANDARD_PACK };

/** 標準カードパックに含まれる全カード。 */
export const OFFICIAL_CARDS: readonly CardDefinition[] = STANDARD_PACK.cards;
