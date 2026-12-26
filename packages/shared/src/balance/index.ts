import { isForAll, isGuard, readReach } from "../catalog/mechanics";
import { DEFAULT_MATCH_CONFIG } from "../engine/config";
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
import { adviseFix, adviseGuard, type Card } from "./advice";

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
  | "TOO_STRONG"
  | "COST_TOO_LOW";

/** お知らせを押したときの直し方 */
export interface BalanceFix {
  /** 知らせるわけ。「強すぎます。」 */
  reason: string;
  /** 直すと起こること。「ダメージを20まで下げる」 */
  action: string;
  /** 変える先の種類 */
  category?: "miracle";
  /** 外す部品 */
  removes?: string[];
  /** 全員に届く効果を、ひとりだけに向ける */
  isForOne?: true;
  /** 流れのはじめに足す「守」の大きさ */
  guard?: number;
  /** 手前に運だめしを入れて、起こる確率をここまで下げる部品 */
  chances?: Array<{ nodeId: string; to: number }>;
  numbers: Array<{
    /** 無ければ、MP など、カードそのものの数 */
    nodeId?: string;
    param: string;
    from: number;
    to: number;
  }>;
}

export interface BalanceViolation {
  code: BalanceViolationCode;
  severity: "info" | "warning" | "error";
  message: string;
  /** わけになった部品 */
  nodeId?: string;
  fix?: BalanceFix;
}

/** 効果を点数にした結果 */
export interface Strength {
  netPower: number;
  positivePower: number;
  drawbackDiscount: number;
  effectiveProcRate: number;
  hasInstantDefeat: boolean;
  exceedsHpCap: boolean;
  exceedsMaxStandardPower: boolean;
  /** 例外枠になるわけ。空なら通常のカード */
  exceptionReasons: string[];
  violations: BalanceViolation[];
}

export interface BalanceReport extends Strength {
  tier: CardTier;
  valid: boolean;
  hpCapValue: number;
  costMp: number;
  /** 強さに見合う MP。奇跡でなければ 0 */
  recommendedMp: number;
  price: number;
  recommendedPrice: number;
  recommendedDrawWeight: number;
  effectiveDrawWeight: number;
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

/** 通常のカードが、1 つの効果で動かせる HP の上限 */
export function hpCapOf(config: BalanceConfig): number {
  return round2(config.baseMaxHp * config.standardHpRatioCap);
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
  const hpCapValue = hpCapOf(config);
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
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodes = topologicalOrder.flatMap((id) => nodeMap.get(id) ?? []);
  const measureIn: Card["measureIn"] = (wiring) => {
    const reachOf = readReach(wiring, input.category);
    const reach = new Map(wiring.nodes.map((node) => [node.id, reachOf(node)]));
    const known = chancesOf(wiring);
    return (parts, { chances = known, isForOne = false } = {}) => {
      const whom = (id: string) => {
        const mode = reach.get(id) ?? "selected";
        return isForOne && isForAll(mode) ? "selected" : mode;
      };
      return tally(parts, chances, whom, input, config);
    };
  };
  const card: Card = { ...input, graph, nodes, measure: measureIn(graph), measureIn };
  const strength = card.measure(nodes);
  const { violations } = strength;

  const isException = strength.exceptionReasons.length > 0;
  const costs = costsOf(strength, config);
  const recommendedMp = isMiracle ? costs.mp : 0;
  const { price: recommendedPrice, drawWeight: recommendedDrawWeight } = costs;
  const costMp = isMiracle ? (input.costMp ?? recommendedMp) : 0;
  const price = input.price ?? recommendedPrice;
  const effectiveDrawWeight = input.drawWeight ?? recommendedDrawWeight;

  if (isException) {
    const advice = adviseFix(card, config);
    if (advice) violations.push(advice);
  }
  if (!canUseOnTurn(input) && !nodes.some(isGuard)) {
    violations.push(adviseGuard(card, config));
  }

  return {
    ...strength,
    tier: isException ? "exception" : "standard",
    valid: violations.every((v) => v.severity !== "error"),
    hpCapValue,
    costMp,
    recommendedMp,
    price,
    recommendedPrice,
    recommendedDrawWeight,
    effectiveDrawWeight,
  };
}

/** 部品ごとの、流れが入ってくる線 */
export function flowInto(graph: EffectGraphV1): ReadonlyMap<string, EffectEdge[]> {
  const into = new Map<string, EffectEdge[]>();
  for (const edge of graph.edges) {
    if (!isFlowPort(edge.toPort) && !isFlowPort(edge.fromPort)) continue;
    const edges = into.get(edge.to);
    if (edges) edges.push(edge);
    else into.set(edge.to, [edge]);
  }
  return into;
}

/** 部品ごとの、起こる確率。きっかけからつながっていない部品は 0 */
export function chancesOf(
  graph: EffectGraphV1,
  nodes: readonly EffectNode[] = graph.nodes,
): ReadonlyMap<string, number> {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const into = flowInto(graph);
  const chances = new Map<string, number>();
  const read = (id: string): number => {
    const known = chances.get(id);
    if (known !== undefined) return known;
    // 線が輪になっていても止まるように、先に覚えておく
    chances.set(id, 0);
    let chance = 0;
    for (const { from, fromPort } of into.get(id) ?? []) {
      const node = nodeMap.get(from);
      if (node) chance += read(from) * getChanceMultiplier(node, fromPort);
    }
    const isStart = nodeMap.get(id)?.type === "trigger.on_event";
    chance = isStart ? 1 : Math.min(1, chance);
    chances.set(id, chance);
    return chance;
  };
  for (const { id } of nodes) read(id);
  return chances;
}

/** 強さに見合う、MP と値段と引きやすさ */
export function costsOf(
  { netPower, exceptionReasons }: Strength,
  config: BalanceConfig,
): { mp: number; price: number; drawWeight: number } {
  // 持てる上限より高いと、だれも使えない
  const mp = clamp(Math.ceil(netPower / 2), 1, DEFAULT_MATCH_CONFIG.maxMpCap);
  const drawWeight = clamp(Math.round(100 - netPower * 3.2), 20, 100);
  if (exceptionReasons.length === 0) {
    return { mp, price: clamp(Math.round(netPower * 1.2), 1, EXCEPTION_PRICE), drawWeight };
  }
  return {
    mp: Math.max(config.exceptionMinMp, mp),
    price: EXCEPTION_PRICE,
    drawWeight: Math.min(config.exceptionMaxDrawWeight, drawWeight),
  };
}

/** 部品を点数にして、合計する */
function tally(
  nodes: readonly EffectNode[],
  nodeProb: ReadonlyMap<string, number>,
  whom: (id: string) => TargetSelectMode,
  input: BalanceEvaluationInput,
  config: BalanceConfig,
): Strength {
  const hpCapValue = hpCapOf(config);
  let positivePower = 0;
  let rawDrawbackDiscount = 0;
  let hasInstantDefeat = false;
  let exceedsHpCap = false;
  const exceptionReasons: string[] = [];
  const violations: BalanceViolation[] = [];
  const exceptionProcRates: number[] = [];
  const actionProcRates: number[] = [];

  for (const node of nodes) {
    const prob = nodeProb.get(node.id) ?? 0;
    if (prob <= 0) continue;
    const targetMode = whom(node.id);

    switch (node.type) {
      case "action.deal_damage": {
        actionProcRates.push(prob);

        if (targetMode === "self") {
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
        const value = Math.abs(amount) * weight * prob;
        // 自分から減るのは弱点、相手から減らすのは強み
        if (amount >= 0) positivePower += value;
        else if (targetMode === "self") rawDrawbackDiscount += value * 0.75;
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
        if (targetMode === "self") {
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

  const effectiveProcRate = round2(
    exceptionProcRates.length > 0
      ? Math.max(...exceptionProcRates)
      : actionProcRates.length > 0
        ? Math.max(...actionProcRates)
        : 1,
  );

  return {
    netPower,
    positivePower: positiveRounded,
    drawbackDiscount,
    effectiveProcRate,
    hasInstantDefeat,
    exceedsHpCap,
    exceedsMaxStandardPower,
    exceptionReasons,
    violations,
  };
}
