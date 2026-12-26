import { isBlessing } from "../engine/statuses";
import type { CardMechanics, TargetScope } from "../engine/types";
import type { EffectGraphV1, EffectNode, EventHook, NodeType, TargetSelectMode } from "../ir";
import type { CardCategory } from "../types";

/** 1 枚に複数の対象があるとき、どれをカード全体の対象とみなすか（大きいほど優先）。 */
const SCOPE_PRIORITY: Record<TargetScope, number> = { none: 0, self: 1, any: 2, single: 2, aoe: 3 };

/** 部品の対象を、カード全体の対象に直す */
const SCOPE_OF: Record<TargetSelectMode, TargetScope> = {
  self: "self",
  selected: "single",
  attacker: "single",
  random_enemy: "single",
  all_enemies: "aoe",
  all_alive: "aoe",
};

/** 何人にも届く向け方か */
export const isForAll = (mode: TargetSelectMode) => SCOPE_OF[mode] === "aoe";

/** 攻撃を防ぐ部品か。これの無い防具は、だれも使えない */
export const isGuard = ({ type }: EffectNode) =>
  type === "action.mitigate" || type === "action.reflect" || type === "action.negate";

/** 受けた人が損をする効果か */
export function isHarmful(node: EffectNode): boolean {
  switch (node.type) {
    case "action.deal_damage":
    case "action.instant_defeat":
    case "action.discard":
      return true;
    case "action.resource":
      return node.params.amount < 0;
    case "status.apply":
      return !isBlessing(node.params.statusId);
    default:
      return false;
  }
}

/** もらって嬉しい効果か */
function isGift(node: EffectNode | undefined): boolean {
  switch (node?.type) {
    case "action.heal":
    case "action.draw":
    case "status.remove":
      return true;
    case "action.resource":
      return node.params.amount >= 0;
    case "status.apply":
      return isBlessing(node.params.statusId);
    default:
      return false;
  }
}

/** 選んだ人に届くのが、もらって嬉しい効果だけか。そういうカードは、自分にも使える */
function givesOnlyGifts({ nodes, edges }: EffectGraphV1): boolean {
  const chosen = new Set(
    nodes.flatMap((node) =>
      node.type === "target.select" && node.params.mode === "selected" ? [node.id] : [],
    ),
  );
  const reached = edges.filter((edge) => chosen.has(edge.from));
  return (
    reached.length > 0 && reached.every((edge) => isGift(nodes.find((node) => node.id === edge.to)))
  );
}

/** 条件の結果で分かれる、どちらか片方だけに進む出口 */
const BRANCHES = [
  ["true", "false"],
  ["then", "else"],
] as const;

const targetWireOf = ({ edges }: EffectGraphV1, id: string) =>
  edges.find((edge) => edge.to === id && edge.toPort === "target");

/** だれに向けた部品か。対象をつないでいなければ、選んだ相手に向ける */
export function aimOf(graph: EffectGraphV1, node: EffectNode): TargetSelectMode {
  if (node.type === "action.deal_damage" && node.params.selfDamage) return "self";
  if (node.type === "action.discard" && node.params.target === "self") return "self";
  const wire = targetWireOf(graph, node.id);
  const aim = graph.nodes.find((one) => one.id === wire?.from);
  return aim?.type === "target.select" ? aim.params.mode : "selected";
}

/** 攻撃を防いだときにだけ働く部品。きっかけから流れをたどって集める */
export function countersIn({ nodes, edges }: EffectGraphV1): ReadonlySet<string> {
  const after = new Map(nodes.map((node): [string, string[]] => [node.id, []]));
  for (const edge of edges) {
    if (edge.toPort === "flow") after.get(edge.from)?.push(edge.to);
  }
  const partsFrom = (isStart: (event: EventHook) => boolean) => {
    const found = new Set(
      nodes.flatMap((node) =>
        node.type === "trigger.on_event" && isStart(node.params.event) ? [node.id] : [],
      ),
    );
    // 見つけた部品の先も、続けてたどる
    for (const id of found) for (const next of after.get(id) ?? []) found.add(next);
    return found;
  };
  const counters = partsFrom((event) => event === "defense.resolve");
  for (const id of partsFrom((event) => event !== "defense.resolve")) counters.delete(id);
  return counters;
}

/**
 * 1 回使ったときに届く大きさ。順に起こることは足し、分かれ道では大きいほうだけを数える。
 * 対戦での合計のしかた（`takeTurn` と `defend`）にそろえてある。
 */
function largestTotal(
  { nodes, edges }: EffectGraphV1,
  hook: "action.declared" | "defense.resolve",
  sizeOf: (node: EffectNode) => number,
): number {
  const known = new Map<string, number>();
  const totalFrom = (id: string): number => {
    const seen = known.get(id);
    if (seen !== undefined) return seen;
    known.set(id, 0);
    const node = nodes.find((one) => one.id === id);
    if (!node) return 0;
    const after = (port: string) =>
      edges
        .filter((edge) => edge.from === id && edge.fromPort === port)
        .reduce((sum, edge) => sum + totalFrom(edge.to), 0);
    const total =
      sizeOf(node) +
      after("flow") +
      BRANCHES.reduce((sum, [yes, no]) => sum + Math.max(after(yes), after(no)), 0);
    known.set(id, total);
    return total;
  };
  return nodes
    .filter((node) => node.type === "trigger.on_event" && node.params.event === hook)
    .reduce((sum, node) => sum + totalFrom(node.id), 0);
}

/**
 * 効果グラフから、カードの使い方（対象・攻撃の大きさ・防ぎ方など）を読み取る。
 *
 * 反動ダメージや自己回復を伴う武器は「選んだ相手」と「自分」の両方を対象に持つため、
 * ノードの並び順ではなく優先度（全体 > 単体 > 自分）で決める。
 * 狙いと攻撃は、自分の番に使うときのもの。防いだときの反撃は数えない。
 */
export function inferCardMechanics(
  effectGraph: EffectGraphV1,
  category: CardCategory,
): CardMechanics {
  const mechanics: CardMechanics = {
    targetScope: "none",
    isAttack: false,
    isDefense: false,
    attack: 0,
    isPlus: false,
    hitRate: 1,
    guardStyle: null,
    guard: 0,
    trade: null,
  };

  const counters = countersIn(effectGraph);
  for (const node of effectGraph.nodes) {
    const onTurn = !counters.has(node.id);
    // 対象をつないでいない攻撃や病は、選んだ相手に向ける。良い効果なら、狙いは決めない
    if (onTurn && (targetWireOf(effectGraph, node.id) || isHarmful(node))) {
      const scope = SCOPE_OF[aimOf(effectGraph, node)];
      if (SCOPE_PRIORITY[scope] > SCOPE_PRIORITY[mechanics.targetScope]) {
        mechanics.targetScope = scope;
      }
    }
    switch (node.type) {
      case "action.deal_damage":
        if (!onTurn || aimOf(effectGraph, node) === "self") break;
        mechanics.isAttack = true;
        mechanics.hitRate = Math.min(mechanics.hitRate, node.params.hitRate ?? 1);
        mechanics.isPlus ||= node.params.plus === true;
        break;
      case "action.instant_defeat":
        mechanics.isAttack ||= onTurn;
        break;
      case "action.mitigate":
        mechanics.isDefense = true;
        mechanics.guardStyle ??= "block";
        break;
      case "action.reflect":
        mechanics.isDefense = true;
        mechanics.guardStyle = node.params.to === "random" ? "deflect" : "reflect";
        break;
      case "action.negate":
        mechanics.isDefense = true;
        // はね返せなかったときの備えとして打ち消しを持つカードは、はね返すほうを代表にする
        if (mechanics.guardStyle === null || mechanics.guardStyle === "block") {
          mechanics.guardStyle = "stop";
        }
        break;
      case "action.trade":
        mechanics.trade = node.params.kind;
        if (node.params.kind === "exchange") mechanics.targetScope = "self";
        else mechanics.targetScope = "single";
        break;
    }
  }

  mechanics.attack = largestTotal(effectGraph, "action.declared", (node) =>
    node.type === "action.deal_damage" &&
    node.params.kind !== "percent" &&
    aimOf(effectGraph, node) !== "self"
      ? node.params.amount
      : 0,
  );
  mechanics.guard = largestTotal(effectGraph, "defense.resolve", (node) =>
    node.type === "action.mitigate" ? (node.params.amount ?? 0) : 0,
  );

  // ＋攻は、1 人を狙う武器だけの性質
  mechanics.isPlus &&= category === "weapon" && mechanics.targetScope !== "aoe";
  if (category === "armor") {
    return { ...mechanics, targetScope: "self", isAttack: false, isPlus: false, isDefense: true };
  }
  if (mechanics.targetScope === "single" && !mechanics.isAttack && givesOnlyGifts(effectGraph)) {
    mechanics.targetScope = "any";
  }
  return mechanics;
}

/** 攻撃に乗って届く部品。だれに届くかは部品ごとではなく、カードの狙いで決まる */
const CARRIED: ReadonlySet<NodeType> = new Set([
  "action.deal_damage",
  "action.instant_defeat",
  "status.apply",
]);

/** カードの狙いに従う部品が、だれに効くか */
const REACH_OF: Record<TargetScope, TargetSelectMode> = {
  none: "self",
  self: "self",
  any: "selected",
  single: "selected",
  aoe: "all_enemies",
};

/**
 * それぞれの部品が、対戦で実際にだれに効くかを読み取る。
 * 自分の番の狙いはカードごとに1つなので、全員を狙う部品が1つあれば、選んだ相手に向けた部品も全員に効く。
 */
export function readReach(
  graph: EffectGraphV1,
  category: CardCategory,
): (node: EffectNode) => TargetSelectMode {
  const { isAttack, targetScope } = inferCardMechanics(graph, category);
  const counters = countersIn(graph);
  return (node) => {
    const aim = aimOf(graph, node);
    if (aim === "self") return aim;
    // 防ぐときの「選んだ相手」は、防いだ本人のこと
    if (category === "armor" || counters.has(node.id)) return aim === "selected" ? "self" : aim;
    if (aim === "selected" || (isAttack && CARRIED.has(node.type))) return REACH_OF[targetScope];
    // 自分の番に「攻撃した人」は、使った本人のこと
    return aim === "attacker" ? "self" : aim;
  };
}
