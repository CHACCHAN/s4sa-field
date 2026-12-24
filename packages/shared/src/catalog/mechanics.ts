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
        if (node.params.selfDamage) break;
        mechanics.isAttack = true;
        if (node.params.kind !== "percent") {
          mechanics.attack = Math.max(mechanics.attack, node.params.amount);
        }
        mechanics.hitRate = Math.min(mechanics.hitRate, node.params.hitRate ?? 1);
        mechanics.isPlus ||= node.params.plus === true;
        break;
      }
      case "action.instant_defeat":
        mechanics.isAttack = true;
        break;
      case "action.mitigate":
        mechanics.isDefense = true;
        mechanics.guard += node.params.amount ?? 0;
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
