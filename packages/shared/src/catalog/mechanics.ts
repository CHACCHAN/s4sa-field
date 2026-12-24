import type { TargetScope } from "../engine/types";
import type { EffectGraphV1 } from "../ir";
import type { CardCategory } from "../types";

export interface CardMechanics {
  targetScope: TargetScope;
  isAttack: boolean;
  isDefense: boolean;
}

/** 1 枚に複数の対象ノードがあるとき、どれをカード全体の対象とみなすか（大きいほど優先）。 */
const SCOPE_PRIORITY: Record<TargetScope, number> = { none: 0, self: 1, single: 2, aoe: 3 };

/**
 * 効果グラフからカードの使い方（対象範囲・攻撃/防御）を判定する。
 *
 * 反動ダメージや自己回復を伴う武器は「選んだ相手」と「自分」の両方を対象に持つため、
 * ノードの並び順ではなく優先度（全体 > 単体 > 自分）で決める。
 */
export function inferCardMechanics(
  effectGraph: EffectGraphV1,
  category: CardCategory,
): CardMechanics {
  if (category === "armor") {
    return { targetScope: "self", isAttack: false, isDefense: true };
  }

  let targetScope: TargetScope = "none";
  let isAttack = false;
  let isDefense = false;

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
        if (SCOPE_PRIORITY[scope] > SCOPE_PRIORITY[targetScope]) targetScope = scope;
        break;
      }
      case "action.deal_damage":
        if (!node.params.selfDamage) isAttack = true;
        break;
      case "action.instant_defeat":
        isAttack = true;
        break;
      case "action.mitigate":
      case "action.reflect":
      case "action.negate":
        isDefense = true;
        break;
    }
  }

  if (targetScope === "none" && isAttack) targetScope = "single";
  return { targetScope, isAttack, isDefense };
}
