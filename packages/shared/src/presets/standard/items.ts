import type { StandardCardSource } from "../../catalog";
import { shelf } from "./recipes";

/** いざというときのためのカード。引きやすさを、強さとは別に決める */
const COMMON = { drawWeight: 100 };
const SCARCE = { drawWeight: 50 };

/** 標準カード: 雑貨。1 回使うと無くなる。 */
export const ITEMS: readonly StandardCardSource[] = shelf("item", {
  none: [
    ["potion", "生命の聖水瓶", { heal: 10 }],
    ["elixir_teardrop", "天恵の聖涙", { heal: 20 }],
    ["gambit_teardrop", "運命の涙", { chance: 0.5, heal: 16, miss: 6 }],
    ["panacea", "浄化の聖石鹸", { cure: true }, COMMON],
    ["night_broom", "夜空の箒", { cure: true, draw: 1 }],
    ["scout_scroll", "占いの札", { draw: 2 }],
    ["sealed_urn", "禁忌の壺", { draw: 3 }],
    ["silver_shell", "銀貨の貝殻", { gold: 8 }],
    ["soul_link", "契約の組紐", { bless: ["split", 2] }, SCARCE],
    ["winged_effigy", "身代わりの聖人形", { bless: ["split", 3] }, SCARCE],
  ],
  fire: [
    ["crimson_chalice", "紅玉の聖杯", { heal: 14 }],
    ["spark_powder", "雷光の聖粉", { heal: 4, mp: 5 }],
  ],
  water: [
    ["moon_herb", "朝露の聖瓶", { heal: 5 }],
    ["moon_petal", "月光の花弁", { mp: 6 }],
    ["ether", "薫香の霊花", { mp: 10 }],
  ],
  earth: [["gold_bag", "黄金の法螺貝", { gold: 12 }]],
  light: [
    ["seraph_feather", "熾天使の羽根", { mp: 14 }],
    ["taunt_banner", "太陽のお守り", { bless: ["taunt", 2] }, SCARCE],
  ],
  dark: [
    ["astral_censer", "星霧の香炉", { mp: 18 }],
    ["stealth_mist", "蜃気楼の幻影", { bless: ["stealth", 1] }, SCARCE],
    ["cursed_mortar", "禁断の石臼", { curse: "hell", recoil: 5 }],
  ],
});
