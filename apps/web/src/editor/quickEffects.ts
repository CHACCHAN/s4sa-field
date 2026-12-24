import type { EffectNode, Element } from "@s4sa-field/shared";
import { VFX_TEMPLATES } from "@s4sa-field/shared";
import { ELEMENT_META, getStatusMeta } from "../battle/labels";
import type { EditorCardDraft } from "./types";

/** 効果の配線を見せずに、かんたん編集で増減できる数字。 */
export interface EffectKnob {
  nodeId: string;
  param: string;
  label: string;
  /** 画面に出す値。割合は百分率 */
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
}

type Spec = Omit<EffectKnob, "nodeId" | "value">;

const amount = (param: string, label: string, max: number, unit = ""): Spec => ({
  param,
  label,
  unit,
  min: 1,
  max,
  step: 1,
});
const percent = (param: string, label: string): Spec => ({
  param,
  label,
  unit: "%",
  min: 5,
  max: 100,
  step: 5,
});

function specsOf(node: EffectNode): Spec[] {
  switch (node.type) {
    case "action.deal_damage":
      return [
        amount(
          "amount",
          node.params.selfDamage ? "自分が受ける反動" : node.params.plus ? "＋攻" : "攻撃",
          40,
        ),
        percent("hitRate", "当たる確率"),
      ];
    case "action.heal":
      return [amount("amount", "HPの回復", 40)];
    case "action.resource":
      return [amount("amount", node.params.resource === "gold" ? "増えるお金" : "MPの回復", 40)];
    case "action.draw":
      return [amount("count", "授かる枚数", 5, "枚")];
    case "action.mitigate":
      return [amount("amount", "守", 40), percent("ratio", "さらに減らす割合")];
    case "action.negate":
      return [percent("chance", "打ち消す確率")];
    case "cond.chance":
      return [percent("probability", "起こる確率")];
    case "status.apply":
      return [amount("turns", `${getStatusMeta(node.params.statusId).label}の長さ`, 5, "回")];
    default:
      return [];
  }
}

export function effectKnobs(draft: Pick<EditorCardDraft, "effectGraph">): EffectKnob[] {
  return draft.effectGraph.nodes.flatMap((node) =>
    specsOf(node).flatMap((spec) => {
      const raw = (node.params as Record<string, unknown>)[spec.param];
      // 計算式で決まる値や負の値は、数字の増減だけでは扱えない
      if (typeof raw !== "number" || raw <= 0) return [];
      const value = spec.unit === "%" ? Math.round(raw * 100) : raw;
      return [{ ...spec, nodeId: node.id, value }];
    }),
  );
}

/** 説明文の中の数字も一緒に直す。どの数字のことか決められないときは文を変えない。 */
function syncDescription(
  description: string,
  knobs: readonly EffectKnob[],
  knob: EffectKnob,
  next: number,
): string {
  const isPercent = knob.unit === "%";
  const pattern = new RegExp(
    `(?<![\\d.])${knob.value}(?![\\d.])${isPercent ? "(?=%)" : "(?!%)"}`,
    "g",
  );
  const twins = knobs.filter((k) => k.value === knob.value && (k.unit === "%") === isPercent);
  const order = twins.findIndex((k) => k.nodeId === knob.nodeId && k.param === knob.param);
  if ([...description.matchAll(pattern)].length !== twins.length) return description;
  let seen = -1;
  return description.replace(pattern, (found) => {
    seen += 1;
    return seen === order ? String(next) : found;
  });
}

export function turnKnob(draft: EditorCardDraft, knob: EffectKnob, value: number): EditorCardDraft {
  const next = Math.max(knob.min, Math.min(knob.max, value));
  return {
    ...draft,
    description: syncDescription(draft.description, effectKnobs(draft), knob, next),
    effectGraph: {
      ...draft.effectGraph,
      nodes: draft.effectGraph.nodes.map((node) =>
        node.id === knob.nodeId
          ? ({
              ...node,
              params: { ...node.params, [knob.param]: knob.unit === "%" ? next / 100 : next },
            } as EffectNode)
          : node,
      ),
    },
  };
}

/** カードの属性を変え、ダメージ・説明文・標準の演出も同じ属性にそろえる。 */
export function changeElement(draft: EditorCardDraft, element: Element): EditorCardDraft {
  const from = ELEMENT_META[draft.element].label;
  const to = ELEMENT_META[element].label;
  const dealsElement = draft.effectGraph.nodes.some(
    (node) => node.type === "action.deal_damage" && node.params.element === draft.element,
  );
  const usesStockVfx =
    JSON.stringify(draft.vfxPreset) === JSON.stringify(VFX_TEMPLATES[draft.element]);
  return {
    ...draft,
    element,
    // 防ぐ属性などを書いた文は、ダメージの属性とは別の話なので触らない
    description: dealsElement
      ? draft.description
          .replaceAll(`${from}属性`, `${to}属性`)
          .replace(new RegExp(`${from}の(?=\\d)`, "g"), `${to}の`)
      : draft.description,
    vfxPreset: usesStockVfx ? structuredClone(VFX_TEMPLATES[element]) : draft.vfxPreset,
    effectGraph: {
      ...draft.effectGraph,
      nodes: draft.effectGraph.nodes.map((node) =>
        node.type === "action.deal_damage" && node.params.element === draft.element
          ? { ...node, params: { ...node.params, element } }
          : node,
      ),
    },
  };
}
