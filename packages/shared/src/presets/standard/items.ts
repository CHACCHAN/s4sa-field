import type { StandardCardSource } from "../../catalog";
import { IR_VERSION } from "../../ir";
import { VFX_TEMPLATES } from "../../vfx";
import { selfHealGraph } from "./graphs";

/** 標準カード: 雑貨 */
export const ITEMS: readonly StandardCardSource[] = [
  {
    id: "card_potion",
    name: "回復薬",
    description: "自身のHPを10回復する。",
    category: "item",
    element: "none",
    costMp: 0,
    costGold: 3,
    drawWeight: 71,
    effectGraph: selfHealGraph(10),
    vfxPreset: VFX_TEMPLATES.heal,
  },
  {
    id: "card_ether",
    name: "魔力水",
    description: "自身のMPを8回復する。",
    category: "item",
    element: "water",
    costMp: 0,
    costGold: 4,
    drawWeight: 80,
    effectGraph: {
      irVersion: IR_VERSION,
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "res", type: "action.resource", params: { resource: "mp", amount: 8 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "res", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "res", toPort: "target" },
        { from: "res", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_gold_bag",
    name: "金貨袋",
    description: "所持金を¥12増やす。",
    category: "item",
    element: "earth",
    costMp: 2,
    costGold: 0,
    drawWeight: 85,
    effectGraph: {
      irVersion: IR_VERSION,
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "res", type: "action.resource", params: { resource: "gold", amount: 12 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "res", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "res", toPort: "target" },
        { from: "res", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.earth,
  },
  {
    id: "card_scout_scroll",
    name: "偵察の巻物",
    description: "カードを2枚引く。",
    category: "item",
    element: "wood",
    costMp: 1,
    costGold: 2,
    drawWeight: 84,
    effectGraph: {
      irVersion: IR_VERSION,
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "dr", type: "action.draw", params: { count: 2 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "dr", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "dr", toPort: "target" },
        { from: "dr", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.wood,
  },
  {
    id: "card_panacea",
    name: "万能薬",
    description: "自身の不利な状態異常をすべて解除し、HPを5回復。",
    category: "item",
    element: "light",
    costMp: 1,
    costGold: 3,
    drawWeight: 73,
    effectGraph: {
      irVersion: IR_VERSION,
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        {
          id: "rm",
          type: "status.remove",
          params: { statusId: "poison", mode: "all_negative" },
        },
        { id: "h", type: "action.heal", params: { amount: 5, kind: "flat" } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "rm", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "rm", toPort: "target" },
        { from: "rm", fromPort: "flow", to: "h", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "h", toPort: "target" },
        { from: "h", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.heal,
  },
];
