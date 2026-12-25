import { isBlessing } from "../engine/statuses";
import type { CardMechanics, TargetScope } from "../engine/types";
import type { EffectGraphV1, EffectNode } from "../ir";
import type { CardCategory } from "../types";

/** 1 枚に複数の対象ノードがあるとき、どれをカード全体の対象とみなすか（大きいほど優先）。 */
const SCOPE_PRIORITY: Record<TargetScope, number> = { none: 0, self: 1, any: 2, single: 2, aoe: 3 };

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

/** 対象の部品がつながっていれば、だれに効くか */
function aimOf({ nodes, edges }: EffectGraphV1, id: string) {
  const wire = edges.find((edge) => edge.to === id && edge.toPort === "target");
  const aim = nodes.find((node) => node.id === wire?.from);
  return aim?.type === "target.select" ? aim.params.mode : undefined;
}

/** 使った人だけが受けるダメージか */
function isRecoil(graph: EffectGraphV1, node: EffectNode): boolean {
  return (
    node.type === "action.deal_damage" &&
    (node.params.selfDamage === true || aimOf(graph, node.id) === "self")
  );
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

  for (const node of effectGraph.nodes) {
    switch (node.type) {
      case "target.select": {
        const { mode } = node.params;
        const scope: TargetScope =
          mode === "all_enemies" || mode === "all_alive"
            ? "aoe"
            : mode === "self"
              ? "self"
              : "single";
        if (SCOPE_PRIORITY[scope] > SCOPE_PRIORITY[mechanics.targetScope]) {
          mechanics.targetScope = scope;
        }
        break;
      }
      case "action.deal_damage": {
        if (isRecoil(effectGraph, node)) break;
        mechanics.isAttack = true;
        mechanics.hitRate = Math.min(mechanics.hitRate, node.params.hitRate ?? 1);
        mechanics.isPlus ||= node.params.plus === true;
        break;
      }
      case "action.instant_defeat":
        mechanics.isAttack = true;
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
    !isRecoil(effectGraph, node)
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
  if (mechanics.targetScope === "none" && mechanics.isAttack) mechanics.targetScope = "single";
  if (mechanics.targetScope === "single" && !mechanics.isAttack && givesOnlyGifts(effectGraph)) {
    mechanics.targetScope = "any";
  }
  return mechanics;
}
