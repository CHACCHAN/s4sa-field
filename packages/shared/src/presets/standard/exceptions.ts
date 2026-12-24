import type { StandardCardSource } from "../../catalog";
import { shelf } from "./recipes";

/** 標準カード: 例外枠。めったに授からず、めったに決まらない、桁ちがいの奇跡。 */
export const EXCEPTIONS: readonly StandardCardSource[] = shelf("miracle", {
  fire: [
    ["eclipse_nova", "日蝕ノヴァ", { chance: 0.18, hit: 36, miss: 5 }],
    ["fire_crimson_supernova", "紅蓮の超新星", { chance: 0.15, hit: 40, miss: 6 }],
  ],
  light: [
    ["ascension_bow", "熾天使の弓", { chance: 0.15, defeat: true, miss: 4 }],
    ["divine_verdict", "天罰の雷霆", { chance: 0.2, defeat: true, miss: 3 }],
    ["light_solar_wheel", "太陽の戦車輪", { chance: 0.18, hit: 34, miss: 4 }],
  ],
  dark: [
    ["black_hole", "虚無の黒点", { chance: 0.12, defeat: true, miss: 8 }],
    ["dark_phantom_lantern", "幽炎の角灯", { chance: 0.18, defeat: true, miss: 4 }],
  ],
});
