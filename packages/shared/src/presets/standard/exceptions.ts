import type { StandardCardSource } from "../../catalog";
import { IR_VERSION } from "../../ir";
import { VFX_TEMPLATES } from "../../vfx";
import { instantDefeatExceptionGraph } from "./graphs";

/** 標準カード: 例外枠（低確率・高威力） */
export const EXCEPTIONS: readonly StandardCardSource[] = [
  {
    id: "card_ascension_bow",
    name: "昇天弓",
    description: "15%で即死付与。外れた場合は光属性4ダメージ。",
    category: "miracle",
    element: "light",
    costMp: 8,
    costGold: 6,
    drawWeight: 6,
    effectGraph: instantDefeatExceptionGraph(0.15, 4, "light"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
  {
    id: "card_eclipse_nova",
    name: "日蝕ノヴァ",
    description: "18%で闇属性36ダメージ。外れた場合は5ダメージ。",
    category: "miracle",
    element: "dark",
    costMp: 8,
    costGold: 5,
    drawWeight: 8,
    effectGraph: {
      irVersion: IR_VERSION,
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        { id: "ch", type: "cond.chance", params: { probability: 0.18 } },
        {
          id: "big",
          type: "action.deal_damage",
          params: { amount: 36, element: "dark", kind: "flat" },
        },
        {
          id: "fb",
          type: "action.deal_damage",
          params: { amount: 5, element: "dark", kind: "flat" },
        },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "ch", toPort: "flow" },
        { from: "ch", fromPort: "true", to: "big", toPort: "flow" },
        { from: "ch", fromPort: "false", to: "fb", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "big", toPort: "target" },
        { from: "sel", fromPort: "target", to: "fb", toPort: "target" },
        { from: "big", fromPort: "flow", to: "vfx", toPort: "flow" },
        { from: "fb", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.exception,
  },
  {
    id: "card_divine_verdict",
    name: "神罰の宣告",
    description: "15%で即死付与。外れた場合は光属性6ダメージ。",
    category: "miracle",
    element: "light",
    costMp: 9,
    costGold: 6,
    drawWeight: 5,
    effectGraph: instantDefeatExceptionGraph(0.15, 6, "light"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
];
