import type { StandardCardSource } from "../../catalog";
import { type EffectGraphV1, IR_VERSION } from "../../ir";
import { VFX_TEMPLATES } from "../../vfx";

function tradeGraph(kind: "sell" | "buy" | "exchange"): Omit<EffectGraphV1, "id"> {
  return {
    irVersion: IR_VERSION,
    nodes: [
      { id: "start", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "trade", type: "action.trade", params: { kind } },
      { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
    ],
    edges: [
      { from: "start", fromPort: "flow", to: "trade", toPort: "flow" },
      { from: "trade", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

const TRADE = {
  category: "trade",
  element: "none",
  price: 1,
  vfxPreset: VFX_TEMPLATES.none,
} as const;

/** 標準カード: 取引。売り買いの決まりそのものなので、工房では作れない。 */
export const TRADES: readonly StandardCardSource[] = [
  {
    ...TRADE,
    id: "card_sell",
    name: "売る",
    description: "手札を1枚、相手に売りつける。¥が足りない相手は、MPやHPで払う。",
    drawWeight: 100,
    effectGraph: tradeGraph("sell"),
  },
  {
    ...TRADE,
    id: "card_buy",
    name: "買う",
    description: "相手の手札から1枚、値段どおりに買う。どれになるかは分からない。",
    drawWeight: 80,
    effectGraph: tradeGraph("buy"),
  },
  {
    ...TRADE,
    id: "card_exchange",
    name: "両替",
    description: "自分のHP・MP・¥を、好きなように分けなおす。",
    drawWeight: 80,
    effectGraph: tradeGraph("exchange"),
  },
];
