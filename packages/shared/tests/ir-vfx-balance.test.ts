import { describe, expect, it } from "bun:test";
import { DEFAULT_BALANCE_CONFIG, evaluateCardBalance } from "../src/balance";
import {
  type EffectGraphV1,
  IR_VERSION,
  NODE_CATALOG,
  NODE_TYPES,
  validateEffectGraph,
} from "../src/ir";
import { VFX_EMITTERS, VFX_TEMPLATES, VFX_VERSION, vfxPresetV1Schema } from "../src/vfx";

describe("IR schema & DAG validation", () => {
  it("工房には、取引と以前の版だけの部品を除いた全部品が並ぶ", () => {
    const hidden = ["target.redirect", "target.exclude", "status.decrement", "action.trade"];
    const listed = NODE_CATALOG.map((entry) => entry.type as string);
    expect([...listed, ...hidden].sort()).toEqual([...NODE_TYPES].sort());
  });

  it("validates fire blade example from docs/02", () => {
    const graph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "card_fire_blade",
      nodes: [
        { id: "n1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "n2", type: "target.select", params: { mode: "selected" } },
        {
          id: "n3",
          type: "action.deal_damage",
          params: { amount: 10, element: "fire", kind: "flat" },
        },
        { id: "n4", type: "vfx.emit", params: { presetRef: "self" } },
        { id: "n5", type: "cond.chance", params: { probability: 0.3 } },
        { id: "n6", type: "status.apply", params: { statusId: "poison", turns: 2 } },
      ],
      edges: [
        { from: "n1", fromPort: "flow", to: "n3", toPort: "flow" },
        { from: "n2", fromPort: "target", to: "n3", toPort: "target" },
        { from: "n3", fromPort: "flow", to: "n4", toPort: "flow" },
        { from: "n4", fromPort: "flow", to: "n5", toPort: "flow" },
        { from: "n5", fromPort: "true", to: "n6", toPort: "flow" },
        { from: "n2", fromPort: "target", to: "n6", toPort: "target" },
      ],
    };

    const result = validateEffectGraph(graph);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.topologicalOrder.length).toBe(6);
    }
  });

  it("rejects duplicate node IDs and unknown edge endpoints", () => {
    const duplicate = validateEffectGraph({
      irVersion: 1,
      id: "dup",
      nodes: [
        { id: "n1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "n1", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [],
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.errors.some((e) => e.code === "DUPLICATE_NODE_ID")).toBe(true);
    }

    const badEdge = validateEffectGraph({
      irVersion: 1,
      id: "bad-edge",
      nodes: [{ id: "n1", type: "trigger.on_event", params: { event: "action.declared" } }],
      edges: [{ from: "n1", fromPort: "flow", to: "missing", toPort: "flow" }],
    });
    expect(badEdge.ok).toBe(false);
    if (!badEdge.ok) {
      expect(badEdge.errors.some((e) => e.code === "UNKNOWN_EDGE_TARGET")).toBe(true);
    }
  });

  it("rejects cycles using Kahn's algorithm", () => {
    const cyclic = validateEffectGraph({
      irVersion: 1,
      id: "cyclic",
      nodes: [
        { id: "a", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "b", type: "vfx.emit", params: { presetRef: "self" } },
        { id: "c", type: "action.draw", params: { count: 1 } },
      ],
      edges: [
        { from: "a", fromPort: "flow", to: "b", toPort: "flow" },
        { from: "b", fromPort: "flow", to: "c", toPort: "flow" },
        { from: "c", fromPort: "flow", to: "b", toPort: "flow" },
      ],
    });
    expect(cyclic.ok).toBe(false);
    if (!cyclic.ok) {
      expect(cyclic.errors.some((e) => e.code === "CYCLE_DETECTED")).toBe(true);
    }
  });

  it("validates action.mitigate node", () => {
    const res = validateEffectGraph({
      irVersion: 1,
      id: "armor_test",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "defense.resolve" } },
        { id: "m1", type: "action.mitigate", params: { amount: 6 } },
      ],
      edges: [{ from: "t1", fromPort: "flow", to: "m1", toPort: "flow" }],
    });
    expect(res.ok).toBe(true);
  });
});

describe("VFX schema & templates", () => {
  it("validates all built-in VFX templates", () => {
    const entries = Object.entries(VFX_TEMPLATES);
    expect(entries.length).toBeGreaterThanOrEqual(14);
    for (const [key, template] of entries) {
      const parsed = vfxPresetV1Schema.safeParse(template);
      expect(parsed.success, `Template "${key}" should be valid`).toBe(true);
      expect(template.vfxVersion).toBe(VFX_VERSION);
      expect(template.layers.length).toBeLessThanOrEqual(3);
      for (const layer of template.layers) {
        expect(VFX_EMITTERS).toContain(layer.emitter);
      }
    }
  });

  it("rejects out-of-bounds VFX layers, particle counts, and duration", () => {
    const baseLayer = {
      emitter: "burst" as const,
      count: 20,
      speed: { min: 50, max: 120 },
      size: { min: 2, max: 6 },
      gravity: 0,
      lifetimeMs: 400,
      colorStart: "#ffffff",
      colorEnd: "#000000",
      glow: 0.5,
    };

    expect(
      vfxPresetV1Schema.safeParse({
        vfxVersion: 1,
        durationMs: 2600,
        screenShake: 0.2,
        layers: [baseLayer],
      }).success,
    ).toBe(false);

    expect(
      vfxPresetV1Schema.safeParse({
        vfxVersion: 1,
        durationMs: 600,
        screenShake: 0.2,
        layers: [{ ...baseLayer, count: 121 }],
      }).success,
    ).toBe(false);

    expect(
      vfxPresetV1Schema.safeParse({
        vfxVersion: 1,
        durationMs: 600,
        screenShake: 0.2,
        layers: [baseLayer, baseLayer, baseLayer, baseLayer],
      }).success,
    ).toBe(false);
  });
});

describe("強さの目安", () => {
  type Node = EffectGraphV1["nodes"][number];
  const graphOf = (...nodes: Node[]): EffectGraphV1 => ({
    irVersion: IR_VERSION,
    id: "sample",
    nodes: [
      { id: "start", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "enemy", type: "target.select", params: { mode: "selected" } },
      { id: "everyone", type: "target.select", params: { mode: "all_enemies" } },
      { id: "me", type: "target.select", params: { mode: "self" } },
      ...nodes,
    ],
    edges: nodes.map((node, i) => ({
      from: nodes[i - 1]?.id ?? "start",
      fromPort: "flow",
      to: node.id,
      toPort: "flow",
    })),
  });
  const aimedAt = (graph: EffectGraphV1, target: string, node = "hit"): EffectGraphV1 => ({
    ...graph,
    edges: [...graph.edges, { from: target, fromPort: "target", to: node, toPort: "target" }],
  });
  const hit = (amount: number, extra: object = {}): Node => ({
    id: "hit",
    type: "action.deal_damage",
    params: { amount, element: "none", kind: "flat", ...extra },
  });
  const evaluate = (
    effectGraph: EffectGraphV1,
    category: "weapon" | "miracle" | "armor" = "weapon",
    extra: object = {},
  ) => evaluateCardBalance({ effectGraph, category, ...extra }, DEFAULT_BALANCE_CONFIG);

  it("MPの目安は奇跡だけにつき、値段と引きやすさは強さで決まる", () => {
    const weapon = evaluate(graphOf(hit(12)));
    expect(weapon).toMatchObject({ tier: "standard", valid: true, netPower: 12 });
    expect(weapon).toMatchObject({ recommendedMp: 0, recommendedPrice: 14 });
    expect(weapon.recommendedDrawWeight).toBe(Math.round(100 - 12 * 3.2));
    expect(evaluate(graphOf(hit(12)), "miracle").recommendedMp).toBe(6);
    // 持てる上限より高いMPを薦めると、だれも使えなくなる
    expect(evaluate(graphOf(hit(99, { element: "dark" })), "miracle").recommendedMp).toBe(99);
  });

  it("防ぎにくい属性、全員への攻撃、当たる確率を強さに数える", () => {
    const power = (graph: EffectGraphV1) => evaluate(graph).netPower;
    expect(power(graphOf(hit(4, { element: "light" })))).toBeGreaterThan(power(graphOf(hit(4))));
    expect(power(graphOf(hit(4, { element: "dark" })))).toBe(14);
    // 闇は、小さくても通れば倒れるので、1 ダメージでも安くない
    expect(power(graphOf(hit(1, { element: "dark" })))).toBe(8);
    expect(power(aimedAt(graphOf(hit(10)), "everyone"))).toBe(18);
    expect(power(aimedAt(graphOf(hit(10, { hitRate: 0.5 })), "everyone"))).toBe(9);
  });

  it("一部だけが全員を狙うカードは、どの攻撃も全員に当たるものとして数える", () => {
    const more: Node = { ...hit(5), id: "more" };
    const mixed = aimedAt(aimedAt(graphOf(hit(10), more), "enemy"), "everyone", "more");
    expect(evaluate(mixed).netPower).toBe(evaluate(aimedAt(graphOf(hit(15)), "everyone")).netPower);
    // 使っていない対象は、強さを変えない
    expect(evaluate(aimedAt(graphOf(hit(10)), "enemy")).netPower).toBe(10);
  });

  it("目安より安くても、注意だけで作れる", () => {
    const cheap = evaluate(graphOf(hit(12)), "miracle", { costMp: 1 });
    expect(cheap).toMatchObject({ valid: true, costMp: 1, recommendedMp: 6 });
  });

  it("自分への反動は、強さの半分までしか割り引かない", () => {
    const recoil = graphOf(hit(10), {
      id: "recoil",
      type: "action.deal_damage",
      params: { amount: 30, element: "none", kind: "flat", selfDamage: true },
    });
    expect(evaluate(recoil)).toMatchObject({ positivePower: 10, drawbackDiscount: 5, netPower: 5 });
  });

  it("MPを減らすのは、相手からなら強み、自分からなら弱点に数える", () => {
    const drain = { id: "mp", type: "action.resource", params: { resource: "mp", amount: -10 } };
    const power = (target: string) =>
      evaluate(aimedAt(graphOf(hit(20), drain as EffectGraphV1["nodes"][number]), target, "mp"));
    expect(power("enemy").netPower).toBeGreaterThan(20);
    expect(power("me").netPower).toBeLessThan(20);
  });

  it("加護は自分か選んだ人に、災いは相手につけたときだけ強さに数える", () => {
    const status = (statusId: string, target: string) =>
      evaluate(
        aimedAt(graphOf({ id: "st", type: "status.apply", params: { statusId } }), target, "st"),
      ).netPower;
    expect(status("hell", "enemy")).toBe(15);
    expect(status("hell", "me")).toBe(0);
    expect(status("stealth", "me")).toBe(10);
    expect(status("stealth", "enemy")).toBe(10);
    expect(status("stealth", "everyone")).toBe(0);
  });

  it("だれも使えないカードは、止めずに注意する", () => {
    const warned = (graph: EffectGraphV1, category: Parameters<typeof evaluate>[1]) => {
      const { valid, violations } = evaluate(graph, category);
      expect(valid).toBe(true);
      return violations.some(({ code }) => code === "NEEDS_GUARD");
    };
    const block: Node = { id: "block", type: "action.mitigate", params: { amount: 4 } };
    const defending = (...nodes: Node[]): EffectGraphV1 => {
      const graph = graphOf(...nodes);
      const start = graph.nodes.map((node) =>
        node.type === "trigger.on_event"
          ? { ...node, params: { event: "defense.resolve" as const } }
          : node,
      );
      return { ...graph, nodes: start };
    };
    expect(warned(graphOf(hit(8)), "weapon")).toBe(false);
    expect(warned(graphOf(hit(8)), "armor")).toBe(true);
    expect(warned(defending(hit(8)), "armor")).toBe(true);
    expect(warned(defending(hit(8)), "weapon")).toBe(true);
    expect(warned(defending(block, hit(8)), "armor")).toBe(false);
    expect(warned(defending(block), "weapon")).toBe(false);
  });

  it("HPの8割を超えるダメージは例外枠になる", () => {
    expect(evaluate(graphOf(hit(32))).exceptionReasons).toEqual(["EXCEEDS_MAX_STANDARD_POWER"]);
    const over = evaluate(graphOf(hit(33)));
    expect(over.exceptionReasons).toContain("EXCEEDS_STANDARD_HP_CAP");
    expect(over.valid).toBe(false);
  });

  it("例外枠は、めったに決まらない奇跡でなければ作れない", () => {
    const gamble = (probability: number): EffectGraphV1 => ({
      irVersion: IR_VERSION,
      id: "gamble",
      nodes: [
        { id: "start", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "luck", type: "cond.chance", params: { probability } },
        { id: "end", type: "action.instant_defeat", params: { bypassDefense: false } },
      ],
      edges: [
        { from: "start", fromPort: "flow", to: "luck", toPort: "flow" },
        { from: "luck", fromPort: "true", to: "end", toPort: "flow" },
      ],
    });
    const good = evaluate(gamble(0.15), "miracle");
    expect(good).toMatchObject({ tier: "exception", valid: true, effectiveProcRate: 0.15 });
    expect(good.recommendedMp).toBeGreaterThanOrEqual(8);
    expect(good.recommendedDrawWeight).toBeLessThanOrEqual(10);

    const rejected = (...args: Parameters<typeof evaluate>) => {
      const { valid, violations } = evaluate(...args);
      expect(valid).toBe(false);
      return violations.find(({ severity }) => severity === "error")?.code;
    };
    expect(rejected(gamble(0.15), "weapon")).toBe("TOO_STRONG");
    expect(rejected(gamble(0.35), "miracle")).toBe("TOO_STRONG");
    expect(rejected(gamble(0.15), "miracle", { costMp: 4 })).toBe("COST_TOO_LOW");
    expect(rejected(gamble(0.15), "miracle", { drawWeight: 25 })).toBe("COST_TOO_LOW");
  });
});
