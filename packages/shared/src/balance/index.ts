import { inferCardMechanics } from "../catalog/mechanics";
import { canUseOnTurn } from "../engine/rules";
import { currentStatusId, DEFAULT_BLESSING_TURNS, isBlessing } from "../engine/statuses";
import {
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  type TargetSelectMode,
  validateEffectGraph,
} from "../ir";
import type { CardCategory, CardTier, Element } from "../types";

export interface BalanceConfig {
  baseMaxHp: number;
  standardHpRatioCap: number;
  maxStandardPower: number;
  exceptionMaxProcRate: number;
  exceptionMinMp: number;
  exceptionMaxDrawWeight: number;
}

/** 環境変数で上書きされない場合の既定値（docs/02 §4 と一致）。標準カードはこの基準で検証する。 */
export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  baseMaxHp: 40,
  standardHpRatioCap: 0.8,
  maxStandardPower: 24,
  exceptionMaxProcRate: 0.2,
  exceptionMinMp: 8,
  exceptionMaxDrawWeight: 10,
};

export interface BalanceEvaluationInput {
  effectGraph: EffectGraphV1;
  costMp?: number;
  price?: number;
  drawWeight?: number;
  category: CardCategory;
  /** 防具の守は、カードの属性で値打ちが変わる */
  element?: Element;
}

export type BalanceViolationCode =
  | "INVALID_IR"
  | "EXCEEDS_STANDARD_HP_CAP"
  | "CONTAINS_INSTANT_DEFEAT"
  | "NEEDS_GUARD"
  | "EXCEEDS_MAX_STANDARD_POWER"
  | "EXCEPTION_PROC_RATE_EXCEEDED"
  | "EXCEPTION_NOT_MIRACLE"
  | "EXCEPTION_MIN_MP_NOT_MET"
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
  costMp: number;
  /** 強さに見合う MP。奇跡でなければ 0 */
  recommendedMp: number;
  price: number;
  recommendedPrice: number;
  recommendedDrawWeight: number;
  effectiveDrawWeight: number;
  exceptionReasons: string[];
  violations: BalanceViolation[];
}

/** 状態ひとつの値打ち。加護は 1 回の番あたり */
const STATUS_WEIGHT: Record<string, number> = {
  cold: 4,
  fever: 6,
  hell: 15,
  heaven: 12,
  fog: 5,
  flash: 4,
  dream: 4,
  gloom: 3,
  taunt: 3,
  stealth: 5,
  split: 3,
};

const DEFAULT_STATUS_WEIGHT = 3;

/** 属性ごとの、1 ダメージの値打ち。光は守で防げない */
const ATTACK_WEIGHT: Record<Element, number> = {
  none: 1,
  fire: 1.2,
  water: 1.2,
  wood: 1.2,
  earth: 1.2,
  light: 1.7,
  dark: 2,
};

/** 闇は、わずかでも通れば相手が倒れる。大きさによらない値打ち */
const DARK_THREAT = 6;

/** 決まった属性の攻撃しか防げない札の、値打ちの割合 */
const FILTERED_GUARD_RATE = 0.5;

/** 属性ごとの守の値打ち。防げる攻撃が多いほど高い */
const GUARD_WEIGHT: Record<Element, number> = {
  none: 0.8,
  fire: 1,
  water: 1,
  wood: 1,
  earth: 1,
  light: 1.4,
  dark: 0.8,
};

const MAX_DRAWBACK_RATIO = 0.5;

const EXCEPTION_PRICE = 40;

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
  const isMiracle = input.category === "miracle";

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
      costMp: input.costMp ?? 0,
      recommendedMp: 0,
      price: input.price ?? 1,
      recommendedPrice: 1,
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

        const reachMult = getScopeMultiplier(targetMode) * (node.params.hitRate ?? 1);
        const scopeMult = reachMult * ATTACK_WEIGHT[node.params.element];
        if (node.params.element === "dark") positivePower += DARK_THREAT * reachMult * prob;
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
            message: `回復量${amount}が、通常の上限${hpCapValue}を超えています`,
            nodeId: node.id,
          });
        }
        const weight = resource === "max_hp" ? 0.9 : resource === "mp" ? 0.8 : 0.4;
        const targetMode = resolveTargetMode(node.id);
        const value = Math.abs(amount) * weight * prob;
        // 自分から減るのは弱点、相手から減らすのは強み
        const isOwn =
          targetMode === "self" || (input.category === "armor" && targetMode === "selected");
        if (amount >= 0) positivePower += value;
        else if (isOwn) rawDrawbackDiscount += value * 0.75;
        else positivePower += value * getScopeMultiplier(targetMode);
        break;
      }

      case "action.draw": {
        actionProcRates.push(prob);
        positivePower += node.params.count * 3 * prob;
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
        positivePower += flatEq * GUARD_WEIGHT[input.element ?? "none"] * prob;
        break;
      }

      case "action.reflect": {
        actionProcRates.push(prob);
        const filterMult = node.params.elements?.length ? FILTERED_GUARD_RATE : 1;
        positivePower += (node.params.to === "random" ? 11 : 13) * filterMult * prob;
        break;
      }

      case "action.negate": {
        actionProcRates.push(prob);
        const chance = node.params.chance ?? 1;
        const filterMult = node.params.elements?.length ? FILTERED_GUARD_RATE : 1;
        positivePower += chance * 12 * filterMult * prob;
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
        const statusId = currentStatusId(node.params.statusId);
        const weight = STATUS_WEIGHT[statusId] ?? DEFAULT_STATUS_WEIGHT;
        const isBlessed = isBlessing(statusId);
        const value = weight * (isBlessed ? (node.params.turns ?? DEFAULT_BLESSING_TURNS) : 1);
        // 災いを自分に、加護を敵みんなにつけるのは、損になる
        const isGood = isBlessed
          ? targetMode === "self" || targetMode === "selected"
          : targetMode !== "self";
        if (!isGood) rawDrawbackDiscount += value * 0.5 * prob;
        else positivePower += value * getScopeMultiplier(targetMode) * prob;
        break;
      }

      case "status.remove": {
        actionProcRates.push(prob);
        const value = node.params.mode === "all" || node.params.mode === "all_negative" ? 7 : 4;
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

  const isException = tier === "exception";
  const rawMp = Math.max(1, Math.ceil(netPower / 2));
  const recommendedMp = !isMiracle
    ? 0
    : isException
      ? Math.max(config.exceptionMinMp, rawMp)
      : rawMp;
  const recommendedPrice = isException
    ? EXCEPTION_PRICE
    : clamp(Math.round(netPower * 1.2), 1, EXCEPTION_PRICE);
  const rawWeight = clamp(Math.round(100 - netPower * 3.2), 20, 100);
  const recommendedDrawWeight = isException
    ? Math.min(config.exceptionMaxDrawWeight, rawWeight)
    : rawWeight;
  const costMp = isMiracle ? (input.costMp ?? recommendedMp) : 0;
  const price = input.price ?? recommendedPrice;
  const effectiveDrawWeight = input.drawWeight ?? recommendedDrawWeight;

  if (isException) {
    if (effectiveProcRate > config.exceptionMaxProcRate) {
      violations.push({
        code: "EXCEPTION_PROC_RATE_EXCEEDED",
        severity: "error",
        message: `例外枠の発動率は${round2(config.exceptionMaxProcRate * 100)}%までです（現在${round2(effectiveProcRate * 100)}%）`,
      });
    }
    if (!isMiracle) {
      violations.push({
        code: "EXCEPTION_NOT_MIRACLE",
        severity: "error",
        message: "例外枠のカードは、分類を「奇跡」にしてください",
      });
    } else if (costMp < config.exceptionMinMp) {
      violations.push({
        code: "EXCEPTION_MIN_MP_NOT_MET",
        severity: "error",
        message: `例外枠のMPは${config.exceptionMinMp}以上にしてください（現在${costMp}）`,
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

  // 止めはしない。守る部品を足すまで、だれも使えないことだけを知らせる
  if (!canUseOnTurn(input) && !inferCardMechanics(graph, input.category).guardStyle) {
    violations.push({
      code: "NEEDS_GUARD",
      severity: "warning",
      message: "守る部品が無いと使えません",
    });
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
    costMp,
    recommendedMp,
    price,
    recommendedPrice,
    recommendedDrawWeight,
    effectiveDrawWeight,
    exceptionReasons,
    violations,
  };
}
