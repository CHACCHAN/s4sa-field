import { type DamageKind, type EffectGraphV1, IR_VERSION } from "../../ir";
import type { Element } from "../../types";

/**
 * 標準カードでよく使う効果グラフの組み立て関数。
 * グラフ id はカード id と一致させる決まりなので、ここでは持たず catalog 側で付与する。
 */

export function weaponGraph(
  element: Element,
  amount: number,
  kind: DamageKind = "flat",
  extra?: {
    statusId?: string;
    statusChance?: number;
    statusTurns?: number;
    selfDamage?: number;
    selfHeal?: number;
  },
) {
  const nodes: EffectGraphV1["nodes"] = [
    { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
    { id: "sel", type: "target.select", params: { mode: "selected" } },
    { id: "dmg", type: "action.deal_damage", params: { amount, element, kind } },
    { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
  ];
  const edges: EffectGraphV1["edges"] = [
    { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
    { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
    { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
  ];

  let lastFlow = "vfx";

  if (extra?.statusId && extra.statusChance !== undefined && extra.statusTurns) {
    nodes.push(
      { id: "ch", type: "cond.chance", params: { probability: extra.statusChance } },
      {
        id: "st",
        type: "status.apply",
        params: { statusId: extra.statusId, turns: extra.statusTurns },
      },
    );
    edges.push(
      { from: lastFlow, fromPort: "flow", to: "ch", toPort: "flow" },
      { from: "ch", fromPort: "true", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
    );
    lastFlow = "ch";
  }

  if (extra?.selfDamage && extra.selfDamage > 0) {
    nodes.push(
      { id: "selfT", type: "target.select", params: { mode: "self" } },
      {
        id: "sdmg",
        type: "action.deal_damage",
        params: { amount: extra.selfDamage, element, kind: "flat", selfDamage: true },
      },
    );
    edges.push(
      { from: lastFlow, fromPort: "flow", to: "sdmg", toPort: "flow" },
      { from: "selfT", fromPort: "target", to: "sdmg", toPort: "target" },
    );
  }

  if (extra?.selfHeal && extra.selfHeal > 0) {
    nodes.push(
      { id: "selfT", type: "target.select", params: { mode: "self" } },
      { id: "sh", type: "action.heal", params: { amount: extra.selfHeal, kind: "flat" } },
    );
    edges.push(
      { from: lastFlow, fromPort: "flow", to: "sh", toPort: "flow" },
      { from: "selfT", fromPort: "target", to: "sh", toPort: "target" },
    );
  }

  return { irVersion: IR_VERSION, nodes, edges };
}

export function aoeDamageGraph(element: Element, amount: number, kind: DamageKind = "flat") {
  return {
    irVersion: IR_VERSION,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "all_enemies" as const } },
      { id: "dmg", type: "action.deal_damage" as const, params: { amount, element, kind } },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
      { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

export function armorGraph(opts: {
  amount?: number;
  ratio?: number;
  elements?: Element[];
  reflect?: number;
  negateChance?: number;
}) {
  const nodes: EffectGraphV1["nodes"] = [
    { id: "t1", type: "trigger.on_event", params: { event: "defense.resolve" } },
  ];
  const edges: EffectGraphV1["edges"] = [];
  let prev = "t1";

  if (opts.amount !== undefined || opts.ratio !== undefined) {
    nodes.push({
      id: "mit",
      type: "action.mitigate",
      params: {
        ...(opts.amount !== undefined ? { amount: opts.amount } : {}),
        ...(opts.ratio !== undefined ? { ratio: opts.ratio } : {}),
        ...(opts.elements ? { elements: opts.elements } : {}),
      },
    });
    edges.push({ from: prev, fromPort: "flow", to: "mit", toPort: "flow" });
    prev = "mit";
  }

  if (opts.reflect !== undefined) {
    nodes.push({
      id: "ref",
      type: "action.reflect",
      params: {
        ratio: opts.reflect,
        ...(opts.elements ? { elements: opts.elements } : {}),
      },
    });
    edges.push({ from: prev, fromPort: "flow", to: "ref", toPort: "flow" });
    prev = "ref";
  }

  if (opts.negateChance !== undefined) {
    nodes.push({
      id: "neg",
      type: "action.negate",
      params: {
        chance: opts.negateChance,
        ...(opts.elements ? { elements: opts.elements } : {}),
      },
    });
    edges.push({ from: prev, fromPort: "flow", to: "neg", toPort: "flow" });
    prev = "neg";
  }

  nodes.push({ id: "vfx", type: "vfx.emit", params: { presetRef: "self" } });
  edges.push({ from: prev, fromPort: "flow", to: "vfx", toPort: "flow" });

  return { irVersion: IR_VERSION, nodes, edges };
}

export function selfStatusGraph(statusId: string, turns: number) {
  return {
    irVersion: IR_VERSION,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "self" as const } },
      { id: "st", type: "status.apply" as const, params: { statusId, turns } },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
      { from: "st", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

export function enemyStatusGraph(statusId: string, turns: number) {
  return {
    irVersion: IR_VERSION,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "selected" as const } },
      { id: "st", type: "status.apply" as const, params: { statusId, turns } },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
      { from: "st", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

export function selfHealGraph(amount: number) {
  return {
    irVersion: IR_VERSION,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "self" as const } },
      {
        id: "h",
        type: "action.heal" as const,
        params: { amount, kind: "flat" as const },
      },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "h", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "h", toPort: "target" },
      { from: "h", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

export function instantDefeatExceptionGraph(
  probability: number,
  fallbackDamage: number,
  element: Element,
) {
  return {
    irVersion: IR_VERSION,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "selected" as const } },
      { id: "ch", type: "cond.chance" as const, params: { probability } },
      {
        id: "ko",
        type: "action.instant_defeat" as const,
        params: { bypassDefense: false },
      },
      {
        id: "fb",
        type: "action.deal_damage" as const,
        params: { amount: fallbackDamage, element, kind: "flat" as const },
      },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "ch", toPort: "flow" },
      { from: "ch", fromPort: "true", to: "ko", toPort: "flow" },
      { from: "ch", fromPort: "false", to: "fb", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "ko", toPort: "target" },
      { from: "sel", fromPort: "target", to: "fb", toPort: "target" },
      { from: "ko", fromPort: "flow", to: "vfx", toPort: "flow" },
      { from: "fb", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}
