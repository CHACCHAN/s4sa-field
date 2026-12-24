import { type EffectGraphV1, type EffectNode, IR_VERSION } from "../../ir";
import type { CardCategory, Element } from "../../types";

/**
 * 標準カードでよく使う効果の組み立て関数。
 * グラフ id はカード id と一致させる決まりなので、ここでは持たず catalog 側で付与する。
 */

type Graph = Omit<EffectGraphV1, "id">;
type Mode = "self" | "selected" | "all_enemies";
type Hook = "action.declared" | "defense.resolve";
type Action = { node: EffectNode; to?: Mode };

/** 効果を上から順に起こすだけの、枝分かれのないグラフ */
function sequence(event: Hook, actions: readonly Action[]): Graph {
  const nodes: EffectNode[] = [{ id: "start", type: "trigger.on_event", params: { event } }];
  const edges: EffectGraphV1["edges"] = [];
  let previous = "start";
  const steps: Action[] = [
    ...actions,
    { node: { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } } },
  ];
  for (const { node, to } of steps) {
    if (to) {
      const targetId = `to_${to}`;
      if (!nodes.some((other) => other.id === targetId)) {
        nodes.push({ id: targetId, type: "target.select", params: { mode: to } });
      }
      edges.push({ from: targetId, fromPort: "target", to: node.id, toPort: "target" });
    }
    nodes.push(node);
    edges.push({ from: previous, fromPort: "flow", to: node.id, toPort: "flow" });
    previous = node.id;
  }
  return { irVersion: IR_VERSION, nodes, edges };
}

export function attackGraph(
  element: Element,
  amount: number,
  extra: {
    /** ほかの武器に重ねられる「＋攻」 */
    plus?: boolean;
    /** 全員を狙う。数字は 1 人ごとに当たる確率 */
    everyone?: number;
    /** ダメージを与えた相手につける状態 */
    status?: string;
    recoil?: number;
    selfHeal?: number;
  } = {},
): Graph {
  const to: Mode = extra.everyone === undefined ? "selected" : "all_enemies";
  const actions: Action[] = [
    {
      to,
      node: {
        id: "damage",
        type: "action.deal_damage",
        params: {
          amount,
          element,
          kind: "flat",
          ...(extra.plus ? { plus: true } : {}),
          ...(extra.everyone === undefined ? {} : { hitRate: extra.everyone }),
        },
      },
    },
  ];
  if (extra.status) {
    actions.push({
      to,
      node: { id: "status", type: "status.apply", params: { statusId: extra.status } },
    });
  }
  if (extra.recoil) {
    actions.push({
      to: "self",
      node: {
        id: "recoil",
        type: "action.deal_damage",
        params: { amount: extra.recoil, element: "none", kind: "flat", selfDamage: true },
      },
    });
  }
  if (extra.selfHeal) {
    actions.push({
      to: "self",
      node: { id: "heal", type: "action.heal", params: { amount: extra.selfHeal, kind: "flat" } },
    });
  }
  return sequence("action.declared", actions);
}

/** 守。属性はカードの属性をそのまま使う */
export function blockGraph(amount: number): Graph {
  return sequence("defense.resolve", [
    { node: { id: "guard", type: "action.mitigate", params: { amount } } },
  ]);
}

export function reflectGraph(to: "attacker" | "random"): Graph {
  return sequence("defense.resolve", [
    { node: { id: "reflect", type: "action.reflect", params: { to } } },
  ]);
}

export function stopGraph(chance: number): Graph {
  return sequence("defense.resolve", [
    { node: { id: "stop", type: "action.negate", params: { chance } } },
  ]);
}

export function selfGraph(...nodes: EffectNode[]): Graph {
  return sequence(
    "action.declared",
    nodes.map((node) => ({ node, to: "self" as const })),
  );
}

export function curseGraph(statusId: string): Graph {
  return sequence("action.declared", [
    { to: "selected", node: { id: "status", type: "status.apply", params: { statusId } } },
  ]);
}

export function tradeGraph(kind: "sell" | "buy" | "exchange"): Graph {
  return sequence("action.declared", [
    { node: { id: "trade", type: "action.trade", params: { kind } } },
  ]);
}

/** 低い確率で起きる大きな効果と、外れたときの小さなダメージ */
export function gambleGraph(
  probability: number,
  jackpot: { defeat: true } | { damage: number },
  fallbackDamage: number,
  element: Element,
): Graph {
  const big: EffectNode =
    "defeat" in jackpot
      ? { id: "big", type: "action.instant_defeat", params: { bypassDefense: false } }
      : {
          id: "big",
          type: "action.deal_damage",
          params: { amount: jackpot.damage, element, kind: "flat" },
        };
  return {
    irVersion: IR_VERSION,
    nodes: [
      { id: "start", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "to_selected", type: "target.select", params: { mode: "selected" } },
      { id: "chance", type: "cond.chance", params: { probability } },
      big,
      {
        id: "small",
        type: "action.deal_damage",
        params: { amount: fallbackDamage, element, kind: "flat" },
      },
      { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
    ],
    edges: [
      { from: "start", fromPort: "flow", to: "chance", toPort: "flow" },
      { from: "chance", fromPort: "true", to: "big", toPort: "flow" },
      { from: "chance", fromPort: "false", to: "small", toPort: "flow" },
      { from: "to_selected", fromPort: "target", to: "big", toPort: "target" },
      { from: "to_selected", fromPort: "target", to: "small", toPort: "target" },
      { from: "big", fromPort: "flow", to: "vfx", toPort: "flow" },
      { from: "small", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

/** 分類ごとに同じ書き出しを省くための小さな道具 */
export function inCategory<C extends CardCategory, T extends object>(
  category: C,
  cards: readonly T[],
): Array<T & { category: C }> {
  return cards.map((card) => ({ ...card, category }));
}
