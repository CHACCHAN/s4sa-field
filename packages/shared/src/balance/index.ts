import {
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  type TargetSelectMode,
  validateEffectGraph,
} from "../ir";
import type { CardCategory, CardTier } from "../types";

export interface BalanceConfig {
  baseMaxHp: number;
  standardHpRatioCap: number;
  maxStandardPower: number;
  exceptionMaxProcRate: number;
  exceptionMinCost: number;
  exceptionMaxDrawWeight: number;
}

/** 環境変数で上書きされない場合の既定値（docs/02 §3 と一致）。標準カードはこの基準で検証する。 */
export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  baseMaxHp: 40,
  standardHpRatioCap: 0.8,
  maxStandardPower: 24,
  exceptionMaxProcRate: 0.2,
  exceptionMinCost: 12,
  exceptionMaxDrawWeight: 10,
};

export interface BalanceEvaluationInput {
  effectGraph: EffectGraphV1;
  costMp: number;
  costGold: number;
  drawWeight?: number;
  category: CardCategory;
}

export type BalanceViolationCode =
  | "INVALID_IR"
  | "EXCEEDS_STANDARD_HP_CAP"
  | "CONTAINS_INSTANT_DEFEAT"
  | "EXCEEDS_MAX_STANDARD_POWER"
  | "EXCEPTION_PROC_RATE_EXCEEDED"
  | "EXCEPTION_MIN_COST_NOT_MET"
  | "EXCEPTION_DRAW_WEIGHT_EXCEEDED";

export interface BalanceViolation {
  code: BalanceViolationCode;
  severity: "info" | "warning" | "error";
  message: string;
  nodeId?: string;
}

export interface BalanceReport {
  tier: CardTier;
  valid: boolean;
  netPower: number;
  positivePower: number;
  drawbackDiscount: number;
  hpCapValue: number;
  effectiveProcRate: number;
  hasInstantDefeat: boolean;
  exceedsHpCap: boolean;
  exceedsMaxStandardPower: boolean;
  totalCost: number;
  recommendedMinCost: number;
  recommendedDrawWeight: number;
  effectiveDrawWeight: number;
  exceptionReasons: string[];
  violations: BalanceViolation[];
}

const STATUS_WEIGHT_PER_TURN: Record<string, number> = {
  poison: 2.5,
  cold: 3.0,
  fog: 3.0,
  flash: 3.5,
  hell_disease: 4.5,
  taunt_redirect: 3.0,
  stealth_untargetable: 3.0,
  damage_split: 3.0,
};

const DEFAULT_STATUS_WEIGHT = 2.5;
const MAX_DRAWBACK_RATIO = 0.5;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function getScopeMultiplier(mode: TargetSelectMode): number {
  switch (mode) {
    case "all_enemies":
    case "all_alive":
      return 1.8;
    case "random_enemy":
      return 0.85;
    case "self":
    case "selected":
    case "attacker":
      return 1.0;
  }
}

function isFlowPort(port: string): boolean {
  return (
    port === "flow" || port === "true" || port === "false" || port === "then" || port === "else"
  );
}

function getChanceMultiplier(node: EffectNode, fromPort: string): number {
  if (node.type !== "cond.chance") return 1;
  const p = node.params.probability;
  if (fromPort === "false" || fromPort === "else") {
    return 1 - p;
  }
  return p;
}

/**
 * Evaluates a card's EffectGraphV1 power budget, 80% HP cap, tier classification,
 * recommended cost / drawWeight, and exception-tier constraints using injected BalanceConfig.
 */
export function evaluateCardBalance(
  input: BalanceEvaluationInput,
  config: BalanceConfig,
): BalanceReport {
  const hpCapValue = round2(config.baseMaxHp * config.standardHpRatioCap);
  const totalCost = input.costMp + input.costGold;

  const validation = validateEffectGraph(input.effectGraph);
  if (!validation.ok) {
    return {
      tier: "standard",
      valid: false,
      netPower: 0,
      positivePower: 0,
      drawbackDiscount: 0,
      hpCapValue,
      effectiveProcRate: 0,
      hasInstantDefeat: false,
      exceedsHpCap: false,
      exceedsMaxStandardPower: false,
      totalCost,
      recommendedMinCost: 0,
      recommendedDrawWeight: 100,
      effectiveDrawWeight: input.drawWeight ?? 100,
      exceptionReasons: [],
      violations: validation.errors.map((err) => ({
        code: "INVALID_IR" as const,
        severity: "error" as const,
        message: err.message,
      })),
    };
  }

  const { graph, topologicalOrder } = validation;
  const nodeMap = new Map<string, EffectNode>();
  for (const node of graph.nodes) {
    nodeMap.set(node.id, node);
  }

  const incomingFlow = new Map<string, EffectEdge[]>();
  const incomingTarget = new Map<string, EffectEdge[]>();

  for (const edge of graph.edges) {
    if (edge.toPort === "target") {
      const list = incomingTarget.get(edge.to) ?? [];
      list.push(edge);
      incomingTarget.set(edge.to, list);
    } else if (isFlowPort(edge.toPort) || isFlowPort(edge.fromPort)) {
      const list = incomingFlow.get(edge.to) ?? [];
      list.push(edge);
      incomingFlow.set(edge.to, list);
    }
  }

  // Propagate execution probability along topological order
  const nodeProb = new Map<string, number>();
  for (const nodeId of topologicalOrder) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;

    if (node.type === "trigger.on_event") {
      nodeProb.set(nodeId, 1);
      continue;
    }

    const edges = incomingFlow.get(nodeId) ?? [];
    if (edges.length === 0) {
      // Unlinked action/target helper nodes are treated as probability 0 unless connected
      nodeProb.set(nodeId, 0);
      continue;
    }

    let probSum = 0;
    for (const edge of edges) {
      const srcNode = nodeMap.get(edge.from);
      const srcProb = nodeProb.get(edge.from) ?? 0;
      if (!srcNode) continue;
      probSum += srcProb * getChanceMultiplier(srcNode, edge.fromPort);
    }
    nodeProb.set(nodeId, clamp(probSum, 0, 1));
  }

  function resolveTargetMode(nodeId: string): TargetSelectMode {
    const targetEdges = incomingTarget.get(nodeId) ?? [];
    for (const edge of targetEdges) {
      const src = nodeMap.get(edge.from);
      if (src?.type === "target.select") {
        return src.params.mode;
      }
    }
    return "selected";
  }

  let positivePower = 0;
  let rawDrawbackDiscount = 0;
  let hasInstantDefeat = false;
  let exceedsHpCap = false;
  const exceptionReasons: string[] = [];
  const violations: BalanceViolation[] = [];
  const exceptionProcRates: number[] = [];
  const actionProcRates: number[] = [];

  for (const nodeId of topologicalOrder) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    const prob = nodeProb.get(nodeId) ?? 0;
    if (prob <= 0) continue;

    switch (node.type) {
      case "action.deal_damage": {
        actionProcRates.push(prob);
        const targetMode = resolveTargetMode(node.id);
        const isSelfDamage = node.params.selfDamage === true || targetMode === "self";

        if (isSelfDamage) {
          const selfPoints =
            node.params.kind === "percent"
              ? node.params.amount * config.baseMaxHp
              : node.params.amount;
          rawDrawbackDiscount += selfPoints * 0.8 * prob;
          break;
        }

        const scopeMult = getScopeMultiplier(targetMode);
        if (node.params.kind === "percent") {
          if (node.params.amount > config.standardHpRatioCap) {
            exceedsHpCap = true;
            exceptionProcRates.push(prob);
            violations.push({
              code: "EXCEEDS_STANDARD_HP_CAP",
              severity: "info",
              message: `割合ダメージ${round2(node.params.amount * 100)}%が、通常の上限${round2(config.standardHpRatioCap * 100)}%を超えています`,
              nodeId: node.id,
            });
          }
          positivePower += node.params.amount * config.baseMaxHp * scopeMult * prob;
        } else {
          if (node.params.amount > hpCapValue) {
            exceedsHpCap = true;
            exceptionProcRates.push(prob);
            violations.push({
              code: "EXCEEDS_STANDARD_HP_CAP",
              severity: "info",
              message: `ダメージ${node.params.amount}が、通常の上限${hpCapValue}を超えています`,
              nodeId: node.id,
            });
          }
          const pierceMult = node.params.kind === "pierce" ? 1.4 : 1.0;
          positivePower += node.params.amount * pierceMult * scopeMult * prob;
        }
        break;
      }

      case "action.heal": {
        actionProcRates.push(prob);
        const targetMode = resolveTargetMode(node.id);
        const scopeMult = targetMode === "all_alive" ? 1.8 : 1.0;
        if (node.params.kind === "percent") {
          if (node.params.amount > config.standardHpRatioCap) {
            exceedsHpCap = true;
            exceptionProcRates.push(prob);
            violations.push({
              code: "EXCEEDS_STANDARD_HP_CAP",
              severity: "info",
              message: `割合回復${round2(node.params.amount * 100)}%が、通常の上限${round2(config.standardHpRatioCap * 100)}%を超えています`,
              nodeId: node.id,
            });
          }
          positivePower += node.params.amount * config.baseMaxHp * 0.9 * scopeMult * prob;
        } else {
          if (node.params.amount > hpCapValue) {
            exceedsHpCap = true;
            exceptionProcRates.push(prob);
            violations.push({
              code: "EXCEEDS_STANDARD_HP_CAP",
              severity: "info",
              message: `回復量${node.params.amount}が、通常の上限${hpCapValue}を超えています`,
              nodeId: node.id,
            });
          }
          positivePower += node.params.amount * 0.9 * scopeMult * prob;
        }
        break;
      }

      case "action.resource": {
        actionProcRates.push(prob);
        const { resource, amount } = node.params;
        if (resource === "max_hp" && amount > hpCapValue) {
          exceedsHpCap = true;
          exceptionProcRates.push(prob);
          violations.push({
            code: "EXCEEDS_STANDARD_HP_CAP",
            severity: "info",
            message: `最大HPの増加${amount}が、通常の上限${hpCapValue}を超えています`,
            nodeId: node.id,
          });
        }
        const weight = resource === "max_hp" ? 1.0 : resource === "mp" ? 0.8 : 0.4;
        if (amount >= 0) {
          positivePower += amount * weight * prob;
        } else {
          rawDrawbackDiscount += Math.abs(amount) * weight * 0.75 * prob;
        }
        break;
      }

      case "action.draw": {
        actionProcRates.push(prob);
        positivePower += node.params.count * 2.5 * prob;
        break;
      }

      case "action.discard": {
        actionProcRates.push(prob);
        const targetMode = resolveTargetMode(node.id);
        if (node.params.target === "self" || targetMode === "self") {
          rawDrawbackDiscount += node.params.count * 1.5 * prob;
        } else {
          const scopeMult = getScopeMultiplier(targetMode);
          positivePower += node.params.count * 2.0 * scopeMult * prob;
        }
        break;
      }

      case "action.mitigate": {
        actionProcRates.push(prob);
        const flatEq =
          (node.params.amount ?? 0) + (node.params.ratio ?? 0) * config.baseMaxHp * 0.4;
        positivePower += flatEq * 0.6 * prob;
        break;
      }

      case "action.reflect": {
        actionProcRates.push(prob);
        positivePower += node.params.ratio * 6.0 * prob;
        break;
      }

      case "action.negate": {
        actionProcRates.push(prob);
        const chance = node.params.chance ?? 1;
        positivePower += chance * 5.0 * prob;
        break;
      }

      case "action.instant_defeat": {
        hasInstantDefeat = true;
        actionProcRates.push(prob);
        exceptionProcRates.push(prob);
        violations.push({
          code: "CONTAINS_INSTANT_DEFEAT",
          severity: "info",
          message: "即死の効果を含むため、例外枠になります",
          nodeId: node.id,
        });
        positivePower += config.baseMaxHp * 1.5 * prob;
        break;
      }

      case "status.apply": {
        actionProcRates.push(prob);
        const targetMode = resolveTargetMode(node.id);
        const isSelfBuff =
          targetMode === "self" &&
          (node.params.statusId === "taunt_redirect" ||
            node.params.statusId === "stealth_untargetable" ||
            node.params.statusId === "damage_split");
        const scopeMult = isSelfBuff ? 1.0 : getScopeMultiplier(targetMode);
        const baseWeight = STATUS_WEIGHT_PER_TURN[node.params.statusId] ?? DEFAULT_STATUS_WEIGHT;
        const stacks = node.params.stacks ?? 1;
        positivePower += baseWeight * node.params.turns * stacks * scopeMult * prob;
        break;
      }

      case "status.remove": {
        actionProcRates.push(prob);
        const value = node.params.mode === "all" || node.params.mode === "all_negative" ? 4.0 : 2.5;
        positivePower += value * prob;
        break;
      }

      default:
        break;
    }
  }

  // Cap drawback discount so drawbacks can never fully negate positive power
  const drawbackDiscount = round2(
    Math.min(rawDrawbackDiscount, positivePower * MAX_DRAWBACK_RATIO),
  );
  const positiveRounded = round2(positivePower);
  const netPower = round2(Math.max(0, positiveRounded - drawbackDiscount));
  const exceedsMaxStandardPower = netPower > config.maxStandardPower;

  if (hasInstantDefeat) {
    exceptionReasons.push("CONTAINS_INSTANT_DEFEAT");
  }
  if (exceedsHpCap) {
    exceptionReasons.push("EXCEEDS_STANDARD_HP_CAP");
  }
  if (exceedsMaxStandardPower) {
    exceptionReasons.push("EXCEEDS_MAX_STANDARD_POWER");
    violations.push({
      code: "EXCEEDS_MAX_STANDARD_POWER",
      severity: "info",
      message: `強さ${netPower}が、通常の上限${config.maxStandardPower}を超えています`,
    });
  }

  const tier: CardTier = exceptionReasons.length > 0 ? "exception" : "standard";
  const effectiveProcRate = round2(
    exceptionProcRates.length > 0
      ? Math.max(...exceptionProcRates)
      : actionProcRates.length > 0
        ? Math.max(...actionProcRates)
        : 1,
  );

  const baseRecommendedCost = Math.max(0, Math.ceil(netPower - 6));
  const rawWeight = clamp(Math.round(100 - netPower * 3.2), 15, 100);

  let recommendedMinCost = baseRecommendedCost;
  let recommendedDrawWeight = rawWeight;
  let effectiveDrawWeight = input.drawWeight ?? rawWeight;

  if (tier === "exception") {
    recommendedMinCost = Math.max(config.exceptionMinCost, baseRecommendedCost);
    recommendedDrawWeight = Math.min(
      config.exceptionMaxDrawWeight,
      clamp(Math.round(100 - netPower * 3.2), 1, config.exceptionMaxDrawWeight),
    );
    effectiveDrawWeight = input.drawWeight ?? recommendedDrawWeight;

    if (effectiveProcRate > config.exceptionMaxProcRate) {
      violations.push({
        code: "EXCEPTION_PROC_RATE_EXCEEDED",
        severity: "error",
        message: `例外枠の発動率は${round2(config.exceptionMaxProcRate * 100)}%までです（現在${round2(effectiveProcRate * 100)}%）`,
      });
    }
    if (totalCost < config.exceptionMinCost) {
      violations.push({
        code: "EXCEPTION_MIN_COST_NOT_MET",
        severity: "error",
        message: `例外枠のコストは合計${config.exceptionMinCost}以上にしてください（現在${totalCost}）`,
      });
    }
    if (effectiveDrawWeight > config.exceptionMaxDrawWeight) {
      violations.push({
        code: "EXCEPTION_DRAW_WEIGHT_EXCEEDED",
        severity: "error",
        message: `例外枠の引きやすさは${config.exceptionMaxDrawWeight}までです（現在${effectiveDrawWeight}）`,
      });
    }
  }

  const valid = violations.every((v) => v.severity !== "error");

  return {
    tier,
    valid,
    netPower,
    positivePower: positiveRounded,
    drawbackDiscount,
    hpCapValue,
    effectiveProcRate,
    hasInstantDefeat,
    exceedsHpCap,
    exceedsMaxStandardPower,
    totalCost,
    recommendedMinCost,
    recommendedDrawWeight,
    effectiveDrawWeight,
    exceptionReasons,
    violations,
  };
}
