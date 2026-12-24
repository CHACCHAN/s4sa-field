import type { CardDefinition } from "@s4sa-field/shared";
import { CATEGORY_LABELS, getStatusMeta } from "../battle/labels";

export interface CardGist {
  /** 何をするカードか。ひとこと */
  label: string;
  /** 目安の数字。無ければひとことだけで伝わるカード */
  value?: string;
}

type Params = Record<string, unknown>;

const num = (value: unknown): number => (typeof value === "number" ? value : 0);

/** カードの効果を「攻撃 10」のような一目で分かる形に縮める。標準カードにも自作カードにも使う。 */
export function cardGist(
  card: Pick<CardDefinition, "category" | "effectGraph" | "isAttack" | "isDefense">,
): CardGist {
  const nodes = card.effectGraph.nodes.map((node) => ({
    type: node.type as string,
    params: node.params as Params,
  }));
  const find = (type: string) => nodes.find((node) => node.type === type)?.params;

  if (find("action.instant_defeat")) {
    const chance = find("cond.chance")?.probability;
    return { label: "即死", value: chance ? `${Math.round(num(chance) * 100)}%` : undefined };
  }

  const damages = nodes
    .filter((node) => node.type === "action.deal_damage" && !node.params.selfDamage)
    .map((node) => num(node.params.amount))
    .filter((amount) => amount > 0);
  if (damages.length > 0) {
    const low = Math.min(...damages);
    const high = Math.max(...damages);
    return { label: "攻撃", value: low === high ? `${low}` : `${low}〜${high}` };
  }

  if (find("action.reflect")) return { label: "反射" };
  const negate = find("action.negate");
  if (negate) {
    const chance = Math.round(num(negate.chance ?? 1) * 100);
    return { label: "無効", value: chance < 100 ? `${chance}%` : undefined };
  }
  const mitigate = find("action.mitigate");
  if (mitigate) {
    const amount = num(mitigate.amount);
    const ratio = Math.round(num(mitigate.ratio) * 100);
    return { label: "防御", value: amount > 0 ? `${amount}${ratio > 0 ? "+" : ""}` : `${ratio}%` };
  }

  const heal = find("action.heal");
  if (heal) return { label: "回復", value: `${num(heal.amount)}` };
  const resource = find("action.resource");
  if (resource) {
    const amount = num(resource.amount);
    return {
      label: resource.resource === "gold" ? "お金" : "MP",
      value: `${amount < 0 ? "−" : "+"}${Math.abs(amount)}`,
    };
  }
  const draw = find("action.draw");
  if (draw) return { label: "引く", value: `${num(draw.count)}枚` };
  const status = find("status.apply");
  if (typeof status?.statusId === "string") return { label: getStatusMeta(status.statusId).label };
  return { label: CATEGORY_LABELS[card.category] };
}

const HAND_GROUPS = ["攻撃", "即死", "防御", "無効", "反射"];

/**
 * 手札の並び。攻める札、守る札、その他の順で、同じ仲間は数字の小さい順。
 * 番が変わっても札の場所が動かないよう、いま使えるかどうかは見ない。
 */
export function compareInHand(a: CardDefinition, b: CardDefinition): number {
  const [x, y] = [cardGist(a), cardGist(b)];
  const group = (label: string) => {
    const index = HAND_GROUPS.indexOf(label);
    return index < 0 ? HAND_GROUPS.length : index;
  };
  return (
    group(x.label) - group(y.label) ||
    Number.parseInt(x.value ?? "0", 10) - Number.parseInt(y.value ?? "0", 10) ||
    a.name.localeCompare(b.name, "ja")
  );
}
