import { defineCardPack } from "../../catalog";
import { ARMORS } from "./armors";
import { EXCEPTIONS } from "./exceptions";
import { ITEMS } from "./items";
import { MIRACLES } from "./miracles";
import { TRADES } from "./trades";
import { WEAPONS } from "./weapons";

/**
 * 標準カードパック。
 * カードを足すときは、該当カテゴリの表に 1 行書くだけでよい。説明文・効果・演出は recipes.ts が作り、
 * 使い方・通常枠/例外枠は効果グラフから、MP・値段・引きやすさは強さから自動で決まる。
 */
export const STANDARD_PACK = defineCardPack({
  id: "standard",
  name: "標準カード",
  cards: [...WEAPONS, ...ARMORS, ...MIRACLES, ...ITEMS, ...TRADES, ...EXCEPTIONS],
});
