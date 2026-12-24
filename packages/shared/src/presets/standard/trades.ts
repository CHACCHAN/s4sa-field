import type { StandardCardSource } from "../../catalog";
import { VFX_TEMPLATES } from "../../vfx";
import { inCategory, tradeGraph } from "./graphs";

/** 標準カード: 取引。売り買いの決まりそのものなので、工房では作れない。 */
export const TRADES: readonly StandardCardSource[] = inCategory("trade", [
  {
    id: "card_sell",
    name: "売る",
    description: "手札を1枚、相手に売りつける。¥が足りない相手は、MPやHPで払う。",
    element: "none",
    price: 1,
    drawWeight: 100,
    effectGraph: tradeGraph("sell"),
    vfxPreset: VFX_TEMPLATES.none,
  },
  {
    id: "card_buy",
    name: "買う",
    description: "相手の手札から1枚、値段どおりに買う。どれになるかは分からない。",
    element: "none",
    price: 1,
    drawWeight: 80,
    effectGraph: tradeGraph("buy"),
    vfxPreset: VFX_TEMPLATES.none,
  },
  {
    id: "card_exchange",
    name: "両替",
    description: "自分のHP・MP・¥を、好きなように分けなおす。",
    element: "none",
    price: 1,
    drawWeight: 80,
    effectGraph: tradeGraph("exchange"),
    vfxPreset: VFX_TEMPLATES.none,
  },
]);
