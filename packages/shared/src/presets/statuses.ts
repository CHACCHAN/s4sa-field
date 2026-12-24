import type { StatusDefinition } from "../engine/types";
import { IR_VERSION } from "../ir";
import { VFX_TEMPLATES } from "../vfx";

export const OFFICIAL_STATUSES: readonly StatusDefinition[] = [
  {
    id: "poison",
    name: "毒",
    description: "ターン終了時に3ダメージを受ける。",
    element: "dark",
    maxStacks: 3,
    vfxPreset: VFX_TEMPLATES.status,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_poison",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "s1", type: "target.select", params: { mode: "self" } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 3, element: "none", kind: "flat", selfDamage: true },
        },
        { id: "dec", type: "status.decrement", params: { statusId: "poison", amount: 1 } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "d1", toPort: "flow" },
        { from: "s1", fromPort: "target", to: "d1", toPort: "target" },
        { from: "d1", fromPort: "flow", to: "dec", toPort: "flow" },
      ],
    },
  },
  {
    id: "cold",
    name: "風邪",
    description: "行動時に35%の確率で不発になる。",
    element: "water",
    maxStacks: 2,
    vfxPreset: VFX_TEMPLATES.water,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_cold",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "c1", type: "cond.chance", params: { probability: 0.35 } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 0, element: "water", kind: "flat" },
        },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "dec", type: "status.decrement", params: { statusId: "cold", amount: 1 } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "c1", toPort: "flow" },
        { from: "c1", fromPort: "true", to: "d1", toPort: "flow" },
        { from: "t2", fromPort: "flow", to: "dec", toPort: "flow" },
      ],
    },
  },
  {
    id: "fog",
    name: "霧",
    description: "攻撃時、35%の確率で相手に回避される。",
    element: "none",
    maxStacks: 2,
    vfxPreset: VFX_TEMPLATES.stealth,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_fog",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "defense.resolve" } },
        { id: "n1", type: "action.negate", params: { chance: 0.35 } },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "dec", type: "status.decrement", params: { statusId: "fog", amount: 1 } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "n1", toPort: "flow" },
        { from: "t2", fromPort: "flow", to: "dec", toPort: "flow" },
      ],
    },
  },
  {
    id: "flash",
    name: "閃光",
    description: "1人を狙う攻撃が、だれに当たるか分からなくなる。",
    element: "light",
    maxStacks: 1,
    vfxPreset: VFX_TEMPLATES.light,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_flash",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "target.resolve" } },
        {
          id: "c1",
          type: "cond.compare",
          params: { op: "==", left: "$event.targetScope", right: "single" },
        },
        {
          id: "r1",
          type: "target.redirect",
          params: { newTarget: "$actor.id", reason: "flash" },
        },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "dec", type: "status.decrement", params: { statusId: "flash", amount: 1 } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "c1", toPort: "flow" },
        { from: "c1", fromPort: "true", to: "r1", toPort: "flow" },
        { from: "t2", fromPort: "flow", to: "dec", toPort: "flow" },
      ],
    },
  },
  {
    id: "hell_disease",
    name: "地獄病",
    description: "受けるHP回復がすべてダメージに反転する。",
    element: "dark",
    maxStacks: 1,
    vfxPreset: VFX_TEMPLATES.dark,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_hell_disease",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "status.tick" } },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "dec", type: "status.decrement", params: { statusId: "hell_disease", amount: 1 } },
      ],
      edges: [{ from: "t2", fromPort: "flow", to: "dec", toPort: "flow" }],
    },
  },
  {
    id: "taunt_redirect",
    name: "挑発",
    description: "持続中、他者へ向かう単体攻撃を自身へ強制リダイレクトする。",
    element: "earth",
    maxStacks: 1,
    vfxPreset: VFX_TEMPLATES.taunt,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_taunt_redirect",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "target.resolve" } },
        {
          id: "c1",
          type: "cond.compare",
          params: { op: "==", left: "$event.targetScope", right: "single" },
        },
        {
          id: "r1",
          type: "target.redirect",
          params: { newTarget: "$status.ownerId", reason: "taunt_redirect" },
        },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "dec", type: "status.decrement", params: { statusId: "taunt_redirect", amount: 1 } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "c1", toPort: "flow" },
        { from: "c1", fromPort: "true", to: "r1", toPort: "flow" },
        { from: "t2", fromPort: "flow", to: "dec", toPort: "flow" },
      ],
    },
  },
  {
    id: "stealth_untargetable",
    name: "隠密",
    description: "持続中、単体攻撃の対象候補から除外される（全体攻撃は命中）。",
    element: "dark",
    maxStacks: 1,
    vfxPreset: VFX_TEMPLATES.stealth,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_stealth_untargetable",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "target.resolve" } },
        {
          id: "c1",
          type: "cond.compare",
          params: { op: "==", left: "$event.targetScope", right: "single" },
        },
        {
          id: "e1",
          type: "target.exclude",
          params: { target: "$status.ownerId", reason: "stealth_untargetable" },
        },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        {
          id: "dec",
          type: "status.decrement",
          params: { statusId: "stealth_untargetable", amount: 1 },
        },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "c1", toPort: "flow" },
        { from: "c1", fromPort: "true", to: "e1", toPort: "flow" },
        { from: "t2", fromPort: "flow", to: "dec", toPort: "flow" },
      ],
    },
  },
  {
    id: "damage_split",
    name: "ダメージ分散",
    description: "受けるダメージを生存プレイヤー全員に均等分配する。",
    element: "light",
    maxStacks: 1,
    vfxPreset: VFX_TEMPLATES.split,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "status_damage_split",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "damage.before_apply" } },
        { id: "t2", type: "trigger.on_event", params: { event: "turn.end" } },
        { id: "dec", type: "status.decrement", params: { statusId: "damage_split", amount: 1 } },
      ],
      edges: [{ from: "t2", fromPort: "flow", to: "dec", toPort: "flow" }],
    },
  },
] as const;
