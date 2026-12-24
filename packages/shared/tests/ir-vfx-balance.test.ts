import { describe, expect, it } from "bun:test";
import { type BalanceConfig, evaluateCardBalance } from "../src/balance";
import {
  type EffectGraphV1,
  IR_VERSION,
  NODE_CATALOG,
  NODE_TYPES,
  validateEffectGraph,
} from "../src/ir";
import { VFX_EMITTERS, VFX_TEMPLATES, VFX_VERSION, vfxPresetV1Schema } from "../src/vfx";

const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  baseMaxHp: 40,
  standardHpRatioCap: 0.8,
  maxStandardPower: 24,
  exceptionMaxProcRate: 0.2,
  exceptionMinCost: 12,
  exceptionMaxDrawWeight: 10,
};

describe("IR schema & DAG validation", () => {
  it("exposes catalog metadata for every node type", () => {
    const catalogTypes = NODE_CATALOG.map((entry) => entry.type);
    expect(catalogTypes.length).toBe(NODE_TYPES.length);
    for (const nodeType of NODE_TYPES) {
      expect(catalogTypes).toContain(nodeType);
    }
  });

  it("validates fire blade example from docs/02 Sec 2.4", () => {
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
        { id: "m1", type: "action.mitigate", params: { amount: 6, elements: ["fire"] } },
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

describe("Balance evaluator", () => {
  it("enforces the 80% HP cap (32 OK vs 33 exception at baseMaxHp=40)", () => {
    const makeDamageCard = (amount: number): EffectGraphV1 => ({
      irVersion: 1,
      id: `dmg_${amount}`,
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        { id: "d1", type: "action.deal_damage", params: { amount, element: "fire", kind: "flat" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "d1", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "d1", toPort: "target" },
      ],
    });

    const atCap = evaluateCardBalance(
      { effectGraph: makeDamageCard(32), costMp: 20, costGold: 0, category: "weapon" },
      DEFAULT_BALANCE_CONFIG,
    );
    expect(atCap.hpCapValue).toBe(32);
    expect(atCap.exceedsHpCap).toBe(false);
    // 32 > maxStandardPower(24), so tier is exception due to netPower, NOT hpCap
    expect(atCap.exceptionReasons).not.toContain("EXCEEDS_STANDARD_HP_CAP");
    expect(atCap.exceptionReasons).toContain("EXCEEDS_MAX_STANDARD_POWER");

    const overCap = evaluateCardBalance(
      { effectGraph: makeDamageCard(33), costMp: 20, costGold: 0, category: "weapon" },
      DEFAULT_BALANCE_CONFIG,
    );
    expect(overCap.exceedsHpCap).toBe(true);
    expect(overCap.tier).toBe("exception");
    expect(overCap.exceptionReasons).toContain("EXCEEDS_STANDARD_HP_CAP");
    expect(overCap.valid).toBe(false); // procRate is 100% > 20%
  });

  it("classifies a valid low-proc standard card (<= 24 power, <= 32 dmg)", () => {
    const graph: EffectGraphV1 = {
      irVersion: 1,
      id: "standard_blade",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 12, element: "none", kind: "flat" },
        },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "d1", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "d1", toPort: "target" },
      ],
    };

    const report = evaluateCardBalance(
      { effectGraph: graph, costMp: 0, costGold: 6, category: "weapon" },
      DEFAULT_BALANCE_CONFIG,
    );
    expect(report.tier).toBe("standard");
    expect(report.valid).toBe(true);
    expect(report.netPower).toBe(12);
    expect(report.recommendedMinCost).toBe(6);
    expect(report.recommendedDrawWeight).toBe(Math.round(100 - 12 * 3.2));
  });

  it("validates instant_defeat exception tier and catches constraint violations", () => {
    const makeInstantDefeat = (probability: number): EffectGraphV1 => ({
      irVersion: 1,
      id: "ascension_test",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        { id: "c1", type: "cond.chance", params: { probability } },
        { id: "k1", type: "action.instant_defeat", params: { bypassDefense: false } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 4, element: "light", kind: "flat" },
        },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "c1", toPort: "flow" },
        { from: "c1", fromPort: "true", to: "k1", toPort: "flow" },
        { from: "c1", fromPort: "false", to: "d1", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "k1", toPort: "target" },
        { from: "sel", fromPort: "target", to: "d1", toPort: "target" },
      ],
    });

    const validException = evaluateCardBalance(
      {
        effectGraph: makeInstantDefeat(0.15),
        costMp: 12,
        costGold: 0,
        drawWeight: 8,
        category: "weapon",
      },
      DEFAULT_BALANCE_CONFIG,
    );
    expect(validException.tier).toBe("exception");
    expect(validException.hasInstantDefeat).toBe(true);
    expect(validException.effectiveProcRate).toBe(0.15);
    expect(validException.valid).toBe(true);

    const invalidException = evaluateCardBalance(
      {
        effectGraph: makeInstantDefeat(0.35),
        costMp: 4,
        costGold: 2,
        drawWeight: 25,
        category: "weapon",
      },
      DEFAULT_BALANCE_CONFIG,
    );
    expect(invalidException.tier).toBe("exception");
    expect(invalidException.valid).toBe(false);
    const codes = invalidException.violations.map((v) => v.code);
    expect(codes).toContain("EXCEPTION_PROC_RATE_EXCEEDED");
    expect(codes).toContain("EXCEPTION_MIN_COST_NOT_MET");
    expect(codes).toContain("EXCEPTION_DRAW_WEIGHT_EXCEEDED");
  });

  it("applies AoE ×1.8 multiplier, chance expectation, and drawback discount cap", () => {
    const aoeGraph: EffectGraphV1 = {
      irVersion: 1,
      id: "aoe_fire",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "all_enemies" } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 10, element: "fire", kind: "flat" },
        },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "d1", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "d1", toPort: "target" },
      ],
    };
    const aoeReport = evaluateCardBalance(
      { effectGraph: aoeGraph, costMp: 12, costGold: 0, category: "miracle" },
      DEFAULT_BALANCE_CONFIG,
    );
    expect(aoeReport.netPower).toBe(18);

    const chanceGraph: EffectGraphV1 = {
      irVersion: 1,
      id: "chance_poison",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 10, element: "fire", kind: "flat" },
        },
        { id: "c1", type: "cond.chance", params: { probability: 0.3 } },
        { id: "s1", type: "status.apply", params: { statusId: "poison", turns: 2 } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "d1", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "d1", toPort: "target" },
        { from: "d1", fromPort: "flow", to: "c1", toPort: "flow" },
        { from: "c1", fromPort: "true", to: "s1", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "s1", toPort: "target" },
      ],
    };
    const chanceReport = evaluateCardBalance(
      { effectGraph: chanceGraph, costMp: 6, costGold: 0, category: "weapon" },
      DEFAULT_BALANCE_CONFIG,
    );
    // 10 + (2.5 * 2 * 0.3) = 11.5
    expect(chanceReport.netPower).toBe(11.5);

    const drawbackGraph: EffectGraphV1 = {
      irVersion: 1,
      id: "huge_self_harm",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "enemy", type: "target.select", params: { mode: "selected" } },
        { id: "self", type: "target.select", params: { mode: "self" } },
        {
          id: "d1",
          type: "action.deal_damage",
          params: { amount: 10, element: "dark", kind: "flat" },
        },
        {
          id: "d2",
          type: "action.deal_damage",
          params: { amount: 30, element: "none", kind: "flat", selfDamage: true },
        },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "d1", toPort: "flow" },
        { from: "enemy", fromPort: "target", to: "d1", toPort: "target" },
        { from: "d1", fromPort: "flow", to: "d2", toPort: "flow" },
        { from: "self", fromPort: "target", to: "d2", toPort: "target" },
      ],
    };
    const drawbackReport = evaluateCardBalance(
      { effectGraph: drawbackGraph, costMp: 2, costGold: 0, category: "weapon" },
      DEFAULT_BALANCE_CONFIG,
    );
    // Raw drawback = 30 * 0.8 = 24, capped at 50% of positivePower(10) = 5
    expect(drawbackReport.positivePower).toBe(10);
    expect(drawbackReport.drawbackDiscount).toBe(5);
    expect(drawbackReport.netPower).toBe(5);
  });
});
