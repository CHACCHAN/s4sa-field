import { defineCardPack } from "../../catalog";
import { ARMORS } from "./armors";
import { EXCEPTIONS } from "./exceptions";
import { ITEMS } from "./items";
import { MIRACLES } from "./miracles";
import { WEAPONS } from "./weapons";

/**
 * 標準カードパック。
 * カードを足すときは、該当カテゴリのファイルに 1 件追記するだけでよい。
 * 対象範囲・攻撃/防御の別・通常枠/例外枠は効果グラフから自動判定される。
 */
export const STANDARD_PACK = defineCardPack({
  id: "standard",
  name: "標準カード",
  cards: [...WEAPONS, ...ARMORS, ...MIRACLES, ...ITEMS, ...EXCEPTIONS],
});
