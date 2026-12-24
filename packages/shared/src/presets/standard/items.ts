import type { StandardCardSource } from "../../catalog";
import { VFX_TEMPLATES } from "../../vfx";
import { inCategory, selfGraph } from "./graphs";

/** 標準カード: 雑貨。1 回使うと無くなる。 */
export const ITEMS: readonly StandardCardSource[] = inCategory("item", [
  {
    id: "card_moon_herb",
    name: "朝露の聖瓶",
    description: "自分のHPが5回復する。",
    element: "water",
    effectGraph: selfGraph({
      id: "heal",
      type: "action.heal",
      params: { amount: 5, kind: "flat" },
    }),
    vfxPreset: VFX_TEMPLATES.heal,
  },
  {
    id: "card_potion",
    name: "生命の聖水瓶",
    description: "自分のHPが10回復する。",
    element: "none",
    effectGraph: selfGraph({
      id: "heal",
      type: "action.heal",
      params: { amount: 10, kind: "flat" },
    }),
    vfxPreset: VFX_TEMPLATES.heal,
  },
  {
    id: "card_ether",
    name: "薫香の霊花",
    description: "自分のMPが10増える。",
    element: "water",
    effectGraph: selfGraph({
      id: "mp",
      type: "action.resource",
      params: { resource: "mp", amount: 10 },
    }),
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_gold_bag",
    name: "黄金の法螺貝",
    description: "自分の¥が12増える。",
    element: "earth",
    effectGraph: selfGraph({
      id: "gold",
      type: "action.resource",
      params: { resource: "gold", amount: 12 },
    }),
    vfxPreset: VFX_TEMPLATES.earth,
  },
  {
    id: "card_scout_scroll",
    name: "偵察の巻物",
    description: "カードを2枚授かる。",
    element: "wood",
    effectGraph: selfGraph({ id: "draw", type: "action.draw", params: { count: 2 } }),
    vfxPreset: VFX_TEMPLATES.wood,
  },
  {
    id: "card_panacea",
    name: "浄化の聖石鹸",
    description: "自分の病と災いが、すべて治る。",
    element: "none",
    drawWeight: 100,
    effectGraph: selfGraph({
      id: "cure",
      type: "status.remove",
      params: { statusId: "cold", mode: "all_negative" },
    }),
    vfxPreset: VFX_TEMPLATES.heal,
  },
  {
    id: "card_taunt_banner",
    name: "挑発の旗印",
    description: "自分の番が2回来るまで、攻撃を引き受け、ダメージは半分になる。",
    element: "earth",
    drawWeight: 50,
    effectGraph: selfGraph({
      id: "status",
      type: "status.apply",
      params: { statusId: "taunt", turns: 2 },
    }),
    vfxPreset: VFX_TEMPLATES.taunt,
  },
  {
    id: "card_stealth_mist",
    name: "隠密の煙幕",
    description: "次の自分の番まで、ひとりを狙う攻撃を受けない。",
    element: "dark",
    drawWeight: 50,
    effectGraph: selfGraph({
      id: "status",
      type: "status.apply",
      params: { statusId: "stealth", turns: 1 },
    }),
    vfxPreset: VFX_TEMPLATES.stealth,
  },
  {
    id: "card_soul_link",
    name: "生命の共有",
    description: "自分の番が2回来るまで、受けるダメージを全員で分ける。",
    element: "light",
    drawWeight: 50,
    effectGraph: selfGraph({
      id: "status",
      type: "status.apply",
      params: { statusId: "split", turns: 2 },
    }),
    vfxPreset: VFX_TEMPLATES.split,
  },
]);
