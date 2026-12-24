import { z } from "zod";
import { elementSchema } from "../types";

export const IR_VERSION = 1 as const;
export type IrVersion = typeof IR_VERSION;

export const EVENT_HOOKS = [
  "turn.start",
  "turn.end",
  "action.declared",
  "target.resolve",
  "damage.calculate",
  "defense.prompt",
  "defense.resolve",
  "damage.before_apply",
  "damage.after_apply",
  "status.apply",
  "status.tick",
  "resource.change",
  "player.defeated",
] as const;
export const eventHookSchema = z.enum(EVENT_HOOKS);
export type EventHook = z.infer<typeof eventHookSchema>;

export const PORT_TYPES = ["flow", "number", "boolean", "target", "element"] as const;
export const portTypeSchema = z.enum(PORT_TYPES);
export type PortType = z.infer<typeof portTypeSchema>;

export const COMPARE_OPS = ["==", "!=", "<", "<=", ">", ">="] as const;
export const compareOpSchema = z.enum(COMPARE_OPS);
export type CompareOp = z.infer<typeof compareOpSchema>;

export const MATH_OPS = ["add", "sub", "mul", "div", "percent", "min", "max", "clamp"] as const;
export const mathOpSchema = z.enum(MATH_OPS);
export type MathOp = z.infer<typeof mathOpSchema>;

export const TARGET_SELECT_MODES = [
  "self",
  "selected",
  "attacker",
  "all_enemies",
  "all_alive",
  "random_enemy",
] as const;
export const targetSelectModeSchema = z.enum(TARGET_SELECT_MODES);
export type TargetSelectMode = z.infer<typeof targetSelectModeSchema>;

export const DAMAGE_KINDS = ["flat", "pierce", "percent"] as const;
export const damageKindSchema = z.enum(DAMAGE_KINDS);
export type DamageKind = z.infer<typeof damageKindSchema>;

export const NODE_TYPES = [
  "trigger.on_event",
  "cond.chance",
  "cond.compare",
  "cond.element_is",
  "cond.has_status",
  "cond.alive_count",
  "logic.and",
  "logic.or",
  "logic.not",
  "logic.if",
  "math.op",
  "target.select",
  "target.redirect",
  "target.exclude",
  "action.deal_damage",
  "action.heal",
  "action.resource",
  "action.draw",
  "action.discard",
  "action.mitigate",
  "action.reflect",
  "action.negate",
  "action.instant_defeat",
  "status.apply",
  "status.remove",
  "status.decrement",
  "vfx.emit",
] as const;
export const nodeTypeSchema = z.enum(NODE_TYPES);
export type NodeType = z.infer<typeof nodeTypeSchema>;

const baseNodeFields = {
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  position: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .optional(),
};

export const effectNodeSchema = z.discriminatedUnion("type", [
  z.object({
    ...baseNodeFields,
    type: z.literal("trigger.on_event"),
    params: z.object({
      event: eventHookSchema,
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("cond.chance"),
    params: z.object({
      probability: z.number().min(0).max(1),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("cond.compare"),
    params: z.object({
      op: compareOpSchema,
      left: z.union([z.number(), z.string()]),
      right: z.union([z.number(), z.string()]),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("cond.element_is"),
    params: z.object({
      element: elementSchema,
      source: z.enum(["attack", "defense", "card"]).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("cond.has_status"),
    params: z.object({
      statusId: z.string().min(1),
      target: z.enum(["self", "selected", "attacker"]).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("cond.alive_count"),
    params: z.object({
      op: compareOpSchema,
      count: z.number().int().min(0),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("logic.and"),
    params: z.object({}).default({}),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("logic.or"),
    params: z.object({}).default({}),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("logic.not"),
    params: z.object({}).default({}),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("logic.if"),
    params: z.object({}).default({}),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("math.op"),
    params: z.object({
      op: mathOpSchema,
      a: z.union([z.number(), z.string()]).optional(),
      b: z.union([z.number(), z.string()]).optional(),
      min: z.number().optional(),
      max: z.number().optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("target.select"),
    params: z.object({
      mode: targetSelectModeSchema,
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("target.redirect"),
    params: z.object({
      newTarget: z.string().min(1),
      reason: z.string().min(1).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("target.exclude"),
    params: z.object({
      target: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.deal_damage"),
    params: z.object({
      amount: z.number().min(0),
      element: elementSchema,
      kind: damageKindSchema.default("flat"),
      selfDamage: z.boolean().optional(),
      ignoreDefense: z.boolean().optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.heal"),
    params: z.object({
      amount: z.number().min(0),
      kind: z.enum(["flat", "percent"]).default("flat"),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.resource"),
    params: z.object({
      resource: z.enum(["mp", "gold", "max_hp"]),
      amount: z.number(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.draw"),
    params: z.object({
      count: z.number().int().min(1),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.discard"),
    params: z.object({
      count: z.number().int().min(1),
      target: z.enum(["self", "selected", "random"]).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.mitigate"),
    params: z.object({
      amount: z.number().min(0).optional(),
      ratio: z.number().min(0).max(1).optional(),
      elements: z.array(elementSchema).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.reflect"),
    params: z.object({
      ratio: z.number().min(0).max(2).default(1),
      elements: z.array(elementSchema).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.negate"),
    params: z.object({
      elements: z.array(elementSchema).optional(),
      chance: z.number().min(0).max(1).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("action.instant_defeat"),
    params: z.object({
      bypassDefense: z.boolean().default(false),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("status.apply"),
    params: z.object({
      statusId: z.string().min(1),
      turns: z.number().int().min(1),
      stacks: z.number().int().min(1).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("status.remove"),
    params: z.object({
      statusId: z.string().min(1),
      mode: z.enum(["single", "all_negative", "all"]).optional(),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("status.decrement"),
    params: z.object({
      statusId: z.string().min(1),
      amount: z.number().int().min(1).default(1),
    }),
  }),
  z.object({
    ...baseNodeFields,
    type: z.literal("vfx.emit"),
    params: z.object({
      presetRef: z.string().min(1).default("self"),
      layerIndex: z.number().int().min(0).max(2).optional(),
    }),
  }),
]);
export type EffectNode = z.infer<typeof effectNodeSchema>;

export const effectEdgeSchema = z.object({
  id: z.string().min(1).optional(),
  from: z.string().min(1),
  fromPort: z.string().min(1),
  to: z.string().min(1),
  toPort: z.string().min(1),
});
export type EffectEdge = z.infer<typeof effectEdgeSchema>;

export const effectGraphV1Schema = z.object({
  irVersion: z.literal(IR_VERSION),
  id: z.string().min(1),
  nodes: z.array(effectNodeSchema).min(1),
  edges: z.array(effectEdgeSchema),
});
export type EffectGraphV1 = z.infer<typeof effectGraphV1Schema>;

export interface IrValidationError {
  code:
    | "SCHEMA_INVALID"
    | "DUPLICATE_NODE_ID"
    | "UNKNOWN_EDGE_SOURCE"
    | "UNKNOWN_EDGE_TARGET"
    | "CYCLE_DETECTED";
  message: string;
  path?: string;
}

export type IrValidationResult =
  | {
      ok: true;
      graph: EffectGraphV1;
      topologicalOrder: string[];
    }
  | {
      ok: false;
      errors: IrValidationError[];
    };

/**
 * Validates an EffectGraphV1 document:
 * 1. Zod schema compliance
 * 2. Unique node IDs
 * 3. Valid edge endpoints
 * 4. Acyclicity (DAG) via Kahn's algorithm
 */
export function validateEffectGraph(input: unknown): IrValidationResult {
  const parsed = effectGraphV1Schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        code: "SCHEMA_INVALID" as const,
        message: issue.message,
        path: issue.path.join("."),
      })),
    };
  }

  const graph = parsed.data;
  const errors: IrValidationError[] = [];
  const nodeIds = new Set<string>();

  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push({
        code: "DUPLICATE_NODE_ID",
        message: `Duplicate node ID: "${node.id}"`,
        path: `nodes.${node.id}`,
      });
    }
    nodeIds.add(node.id);
  }

  for (let i = 0; i < graph.edges.length; i++) {
    const edge = graph.edges[i];
    if (!edge) continue;
    if (!nodeIds.has(edge.from)) {
      errors.push({
        code: "UNKNOWN_EDGE_SOURCE",
        message: `Edge source node "${edge.from}" does not exist`,
        path: `edges.${i}.from`,
      });
    }
    if (!nodeIds.has(edge.to)) {
      errors.push({
        code: "UNKNOWN_EDGE_TARGET",
        message: `Edge target node "${edge.to}" does not exist`,
        path: `edges.${i}.to`,
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Kahn's algorithm for DAG acyclicity check & topological sort
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  }

  for (const edge of graph.edges) {
    adjacency.get(edge.from)?.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) {
      queue.push(id);
    }
  }

  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    topologicalOrder.push(current);
    const neighbors = adjacency.get(current) ?? [];
    for (const next of neighbors) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  if (topologicalOrder.length !== nodeIds.size) {
    const cycleNodes = [...nodeIds].filter((id) => (inDegree.get(id) ?? 0) > 0);
    return {
      ok: false,
      errors: [
        {
          code: "CYCLE_DETECTED",
          message: `Effect graph contains a cycle involving nodes: ${cycleNodes.join(", ")}`,
          path: "edges",
        },
      ],
    };
  }

  return { ok: true, graph, topologicalOrder };
}

export type NodeCatalogCategory =
  "trigger" | "condition" | "logic" | "math" | "target" | "action" | "status" | "vfx";

export interface NodePortDefinition {
  name: string;
  type: PortType;
}

export interface NodeCatalogEntry {
  type: NodeType;
  category: NodeCatalogCategory;
  label: string;
  description: string;
  inputs: NodePortDefinition[];
  outputs: NodePortDefinition[];
  defaultParams: Record<string, unknown>;
  exceptionOnly?: boolean;
}

export const NODE_CATALOG: readonly NodeCatalogEntry[] = [
  {
    type: "trigger.on_event",
    category: "trigger",
    label: "イベントトリガー",
    description: "指定イベントフック発火時にグラフの評価を開始する",
    inputs: [],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { event: "action.declared" },
  },
  {
    type: "cond.chance",
    category: "condition",
    label: "確率判定",
    description: "シード付き PRNG を用いて確率分岐を行う",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [
      { name: "true", type: "flow" },
      { name: "false", type: "flow" },
      { name: "result", type: "boolean" },
    ],
    defaultParams: { probability: 0.5 },
  },
  {
    type: "cond.compare",
    category: "condition",
    label: "数値・値比較",
    description: "2 つの値やイベント変数を比較して分岐する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "left", type: "number" },
      { name: "right", type: "number" },
    ],
    outputs: [
      { name: "true", type: "flow" },
      { name: "false", type: "flow" },
      { name: "result", type: "boolean" },
    ],
    defaultParams: { op: "==", left: "$event.targetScope", right: "single" },
  },
  {
    type: "cond.element_is",
    category: "condition",
    label: "属性判定",
    description: "攻撃・防御・カードの属性一致を判定する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "element", type: "element" },
    ],
    outputs: [
      { name: "true", type: "flow" },
      { name: "false", type: "flow" },
      { name: "result", type: "boolean" },
    ],
    defaultParams: { element: "fire", source: "attack" },
  },
  {
    type: "cond.has_status",
    category: "condition",
    label: "状態異常判定",
    description: "対象が指定の状態異常を保持しているか判定する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [
      { name: "true", type: "flow" },
      { name: "false", type: "flow" },
      { name: "result", type: "boolean" },
    ],
    defaultParams: { statusId: "poison", target: "selected" },
  },
  {
    type: "cond.alive_count",
    category: "condition",
    label: "生存人数判定",
    description: "生存プレイヤー数を条件に分岐する（集団戦向け）",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [
      { name: "true", type: "flow" },
      { name: "false", type: "flow" },
      { name: "result", type: "boolean" },
    ],
    defaultParams: { op: ">=", count: 3 },
  },
  {
    type: "logic.and",
    category: "logic",
    label: "AND ゲート",
    description: "2 つの真偽入力がともに真のとき真を出力する",
    inputs: [
      { name: "a", type: "boolean" },
      { name: "b", type: "boolean" },
    ],
    outputs: [{ name: "result", type: "boolean" }],
    defaultParams: {},
  },
  {
    type: "logic.or",
    category: "logic",
    label: "OR ゲート",
    description: "いずれかの真偽入力が真のとき真を出力する",
    inputs: [
      { name: "a", type: "boolean" },
      { name: "b", type: "boolean" },
    ],
    outputs: [{ name: "result", type: "boolean" }],
    defaultParams: {},
  },
  {
    type: "logic.not",
    category: "logic",
    label: "NOT ゲート",
    description: "真偽入力を反転して出力する",
    inputs: [{ name: "a", type: "boolean" }],
    outputs: [{ name: "result", type: "boolean" }],
    defaultParams: {},
  },
  {
    type: "logic.if",
    category: "logic",
    label: "条件分岐",
    description: "真偽値に応じて then / else フローへ分岐する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "condition", type: "boolean" },
    ],
    outputs: [
      { name: "then", type: "flow" },
      { name: "else", type: "flow" },
    ],
    defaultParams: {},
  },
  {
    type: "math.op",
    category: "math",
    label: "数値演算",
    description: "加減乗除・割合・min/max/clamp を計算する",
    inputs: [
      { name: "a", type: "number" },
      { name: "b", type: "number" },
    ],
    outputs: [{ name: "value", type: "number" }],
    defaultParams: { op: "add", a: 0, b: 0 },
  },
  {
    type: "target.select",
    category: "target",
    label: "対象選択",
    description: "効果の適用対象グループを選択する",
    inputs: [],
    outputs: [{ name: "target", type: "target" }],
    defaultParams: { mode: "selected" },
  },
  {
    type: "target.redirect",
    category: "target",
    label: "対象リダイレクト",
    description: "target.resolve 中に攻撃対象を別プレイヤーへ差し替える",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { newTarget: "$status.ownerId", reason: "taunt_redirect" },
  },
  {
    type: "target.exclude",
    category: "target",
    label: "対象候補除外",
    description: "target.resolve 中に自身を単体攻撃候補から除外する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { target: "$status.ownerId", reason: "stealth_untargetable" },
  },
  {
    type: "action.deal_damage",
    category: "action",
    label: "ダメージ付与",
    description: "属性ダメージ（通常 / 貫通 / 割合）を対象へ与える",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
      { name: "amount", type: "number" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { amount: 8, element: "none", kind: "flat" },
  },
  {
    type: "action.heal",
    category: "action",
    label: "HP 回復",
    description: "対象の HP を回復する（地獄病時は反転）",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
      { name: "amount", type: "number" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { amount: 6, kind: "flat" },
  },
  {
    type: "action.resource",
    category: "action",
    label: "リソース増減",
    description: "MP / ¥ / 最大 HP を増減する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { resource: "mp", amount: 4 },
  },
  {
    type: "action.draw",
    category: "action",
    label: "カードドロー",
    description: "山札からカードを引く",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { count: 1 },
  },
  {
    type: "action.discard",
    category: "action",
    label: "手札捨札",
    description: "手札から指定枚数を捨て札にする",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { count: 1, target: "selected" },
  },
  {
    type: "action.mitigate",
    category: "action",
    label: "ダメージ軽減",
    description: "防御時に固定値または割合でダメージを軽減する",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { amount: 4 },
  },
  {
    type: "action.reflect",
    category: "action",
    label: "ダメージ反射",
    description: "防御時に受けた攻撃を攻撃者へ跳ね返す",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { ratio: 1 },
  },
  {
    type: "action.negate",
    category: "action",
    label: "攻撃弾き（無効化）",
    description: "防御時に攻撃ダメージを無効化する",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { chance: 1 },
  },
  {
    type: "action.instant_defeat",
    category: "action",
    label: "即死付与（例外枠専用）",
    description: "対象を即座に脱落させる特殊効果（tier: exception 必須）",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { bypassDefense: false },
    exceptionOnly: true,
  },
  {
    type: "status.apply",
    category: "status",
    label: "状態異常付与",
    description: "対象に状態異常プラグインを付与する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { statusId: "poison", turns: 2 },
  },
  {
    type: "status.remove",
    category: "status",
    label: "状態異常解除",
    description: "対象の状態異常を解除する",
    inputs: [
      { name: "flow", type: "flow" },
      { name: "target", type: "target" },
    ],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { statusId: "poison", mode: "single" },
  },
  {
    type: "status.decrement",
    category: "status",
    label: "残ターン減少",
    description: "付与中ステータスの残りターン数を減らす",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { statusId: "poison", amount: 1 },
  },
  {
    type: "vfx.emit",
    category: "vfx",
    label: "VFX 演出再生",
    description: "紐付いた VFX プリセットをクライアント演出イベントへ送出する",
    inputs: [{ name: "flow", type: "flow" }],
    outputs: [{ name: "flow", type: "flow" }],
    defaultParams: { presetRef: "self" },
  },
] as const;
