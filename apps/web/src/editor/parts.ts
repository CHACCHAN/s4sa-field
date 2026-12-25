import type { EffectNode, NodeType, TargetSelectMode } from "@s4sa-field/shared";
import { inferCardMechanics, isBlessing, OFFICIAL_STATUSES } from "@s4sa-field/shared";
import {
  ArrowDownUp,
  Ban,
  Calculator,
  CircleOff,
  Coins,
  Combine,
  Crosshair,
  Dices,
  Droplet,
  Flame,
  GitFork,
  Hand,
  HeartPulse,
  Layers,
  type LucideIcon,
  Play,
  Scale,
  Shield,
  Shuffle,
  Skull,
  Sparkles,
  Split,
  Swords,
  Undo2,
  Users,
  WandSparkles,
} from "lucide-react";
import { attacksOf, isGuarding, isStacking, isSweeping, type Junction } from "./partOps";
import type { EditorCardDraft } from "./types";

/** 輪から選んで足せる部品 1 つ */
export interface Part {
  key: string;
  label: string;
  icon: LucideIcon;
  /** 絵のある病・災い・加護。印の代わりに絵を出す */
  statusId?: string;
  type: NodeType;
  /** はじめから変えておく設定 */
  params?: Record<string, unknown>;
  /** だれに効くか。狙いの部品も一緒に置く */
  aim?: TargetSelectMode;
}

export interface PartGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  parts: readonly Part[];
}

const part = (
  key: string,
  label: string,
  icon: LucideIcon,
  type: NodeType,
  params?: Record<string, unknown>,
  aim?: TargetSelectMode,
): Part => ({ key, label, icon, type, params, aim });

/** 部品の一覧。効果の中身ではなく、カードにさせたいことで分ける。 */
export const PART_GROUPS: readonly PartGroup[] = [
  {
    key: "attack",
    label: "攻める",
    icon: Swords,
    parts: [
      part("hit", "攻撃", Swords, "action.deal_damage", { amount: 8 }, "selected"),
      part("sweep", "全員を攻撃", Users, "action.deal_damage", { amount: 5 }, "all_enemies"),
      part("plus", "重ねる", Combine, "action.deal_damage", { amount: 4, plus: true }, "selected"),
      part(
        "recoil",
        "反動",
        Undo2,
        "action.deal_damage",
        { amount: 4, element: "none", selfDamage: true },
        "self",
      ),
      part("defeat", "一撃必殺", Skull, "action.instant_defeat", undefined, "selected"),
    ],
  },
  {
    key: "guard",
    label: "守る",
    icon: Shield,
    parts: [
      part("block", "守", Shield, "action.mitigate"),
      part("reflect", "はね返す", Undo2, "action.reflect", { to: "attacker" }),
      part("deflect", "弾く", Shuffle, "action.reflect", { to: "random" }),
      part("negate", "打ち消す", Ban, "action.negate"),
    ],
  },
  {
    key: "gain",
    label: "増やす",
    icon: HeartPulse,
    parts: [
      part("heal", "HP", HeartPulse, "action.heal", undefined, "selected"),
      part("mp", "MP", Droplet, "action.resource", { resource: "mp", amount: 5 }, "selected"),
      part("gold", "¥", Coins, "action.resource", { resource: "gold", amount: 8 }, "selected"),
      part("draw", "授かる", Layers, "action.draw", undefined, "selected"),
      part("discard", "失わせる", Hand, "action.discard", undefined, "selected"),
    ],
  },
  {
    key: "status",
    label: "つける",
    icon: Sparkles,
    parts: [
      ...OFFICIAL_STATUSES.map(
        (status): Part => ({
          ...part(status.id, status.name, Sparkles, "status.apply", undefined, "selected"),
          params: { statusId: status.id, ...(isBlessing(status.id) ? { turns: 2 } : {}) },
          statusId: status.id,
        }),
      ),
      part("cure", "治す", HeartPulse, "status.remove", undefined, "selected"),
    ],
  },
  {
    key: "branch",
    label: "分ける",
    icon: GitFork,
    parts: [
      part("chance", "運だめし", Dices, "cond.chance"),
      part("compare", "くらべる", Scale, "cond.compare", {
        op: "<=",
        left: "$actor.hp",
        right: 10,
      }),
      part("element", "属性", Flame, "cond.element_is"),
      part("status", "病・災い", Sparkles, "cond.has_status", { statusId: "cold" }),
      part("alive", "残り人数", Users, "cond.alive_count"),
      part("if", "条件分岐", GitFork, "logic.if"),
    ],
  },
  {
    key: "wire",
    label: "組む",
    icon: Split,
    parts: [
      part("trigger", "きっかけ", Play, "trigger.on_event"),
      part("aim", "対象", Crosshair, "target.select"),
      part("math", "計算", Calculator, "math.op"),
      part("and", "両方とも", Combine, "logic.and"),
      part("or", "どちらか", ArrowDownUp, "logic.or"),
      part("not", "反対", CircleOff, "logic.not"),
      part("vfx", "演出", WandSparkles, "vfx.emit"),
    ],
  },
];

/** そのカードの、その場所で選べる部品。選んでも何も変わらないものを除く */
export function partsFor(
  group: PartGroup,
  draft: Pick<EditorCardDraft, "category" | "effectGraph">,
  junction?: Junction,
): readonly Part[] {
  const { isPlus, targetScope } = inferCardMechanics(draft.effectGraph, draft.category);
  const hitsAll = targetScope === "aoe";
  const guards = isGuarding(draft, junction);
  const hasAttack = attacksOf(draft).length > 0;
  return group.parts.filter((part) => {
    // もう攻撃があれば、その当たり方を変えるだけで、線の先に置くものは無い
    const isIdle = hasAttack && junction !== undefined;
    // 重ね出しができるのは、ひとりを狙う武器だけ
    if (isStacking(part)) {
      return draft.category === "weapon" && !guards && !hitsAll && !isPlus && !isIdle;
    }
    if (isSweeping(part)) return guards || (!(hasAttack && hitsAll) && !isIdle);
    // 一撃必殺は自分の攻撃に乗って届くので、防ぐときに付けても何も起きない
    return part.type !== "action.instant_defeat" || !guards;
  });
}

const ICONS = new Map<NodeType, LucideIcon>([
  ...PART_GROUPS.flatMap(({ parts }) => parts)
    // 同じ種類の部品が並ぶときは、はじめのものを代表にする
    .toReversed()
    .map(({ type, icon }): [NodeType, LucideIcon] => [type, icon]),
]);

/** 台に置いた部品の印 */
export function iconOfNode(node: EffectNode): LucideIcon {
  return ICONS.get(node.type) ?? Sparkles;
}
