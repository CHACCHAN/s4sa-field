import { type CardDefinition, chancesOf, type EffectNode } from "@s4sa-field/shared";
import { CATEGORY_LABELS, getStatusMeta } from "../battle/labels";

export interface CardGist {
  /** 何をするカードか。ひとこと */
  label: string;
  /** 目安の数字。無ければひとことだけで伝わるカード */
  value?: string;
  /** 攻めにも守りにも使うカードの、守るときのひとこと */
  also?: { label: string; value?: string };
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

const SPECIAL_GUARDS = { reflect: "はね返す", deflect: "弾く", stop: "無効" } as const;
/** 攻と並べるときの、ひと文字の形 */
const SHORT_GUARDS = { reflect: "返", deflect: "弾", stop: "無効" } as const;

type GistCard = Pick<
  CardDefinition,
  | "name"
  | "category"
  | "effectGraph"
  | "isAttack"
  | "attack"
  | "isPlus"
  | "targetScope"
  | "guard"
  | "guardStyle"
  | "trade"
>;

/** カードの効果を「攻 8」のような一目で分かる形に縮める。標準カードにも自作カードにも使う。 */
export function cardGist(card: GistCard): CardGist {
  /** その種類の部品があれば、設定を取り出す */
  const find = <T extends EffectNode["type"]>(type: T) =>
    card.effectGraph.nodes.find((node) => node.type === type)?.params as
      | Extract<EffectNode, { type: T }>["params"]
      | undefined;

  if (card.trade) return { label: card.name };

  const defeat = card.effectGraph.nodes.find(({ type }) => type === "action.instant_defeat");
  if (defeat) {
    const chance = chancesOf(card.effectGraph).get(defeat.id) ?? 0;
    return { label: "即死", value: chance > 0 && chance < 1 ? percent(chance) : undefined };
  }
  const hit = find("action.deal_damage");
  const ratio = hit?.kind === "percent" && !hit.selfDamage ? hit.amount : 0;
  if (card.attack > 0 || (card.isAttack && ratio > 0)) {
    // 当たり外れで大きさが変わる攻撃は、いちばん大きいときの確率も添えられないので最大だけを出す
    const label = card.isPlus ? "＋攻" : card.targetScope === "aoe" ? "全員" : "攻";
    const also = !card.guardStyle
      ? undefined
      : card.guardStyle === "block"
        ? { label: "守", value: `${card.guard}` }
        : { label: SHORT_GUARDS[card.guardStyle] };
    return { label, value: card.attack > 0 ? `${card.attack}` : percent(ratio), also };
  }

  if (card.guardStyle && card.guardStyle !== "block") {
    const rate = find("action.negate")?.chance ?? 1;
    const value = card.guardStyle === "stop" && rate < 1 ? percent(rate) : undefined;
    return { label: SPECIAL_GUARDS[card.guardStyle], value };
  }
  if (card.guardStyle === "block") {
    const ratio = find("action.mitigate")?.ratio ?? 0;
    return { label: "守", value: card.guard > 0 ? `${card.guard}` : percent(ratio) };
  }

  const heal = find("action.heal");
  if (heal) {
    return {
      label: "回復",
      value: heal.kind === "percent" ? percent(heal.amount) : `${heal.amount}`,
    };
  }
  const resource = find("action.resource");
  if (resource) {
    return {
      label: resource.resource === "gold" ? "¥" : "MP",
      value: `${resource.amount < 0 ? "−" : "+"}${Math.abs(resource.amount)}`,
    };
  }
  const draw = find("action.draw");
  if (draw) return { label: "手札", value: `+${draw.count}` };
  if (find("status.remove")) return { label: "治す" };
  const status = find("status.apply");
  if (status) return { label: getStatusMeta(status.statusId).label };
  return { label: CATEGORY_LABELS[card.category] };
}

/** 手札で並べる組。攻める札、重ねる札、守る札、その他の順 */
function groupOf(card: CardDefinition): number {
  if (card.category === "weapon") return card.isPlus ? 1 : card.targetScope === "aoe" ? 2 : 0;
  if (card.category === "armor") return card.guardStyle === "block" ? 3 : 4;
  return { miracle: 5, item: 6, trade: 7, status: 8 }[card.category];
}

/**
 * 手札の並び。同じ仲間は数字の小さい順。
 * 番が変わっても札の場所が動かないよう、いま使えるかどうかは見ない。
 */
export function compareInHand(a: CardDefinition, b: CardDefinition): number {
  return (
    groupOf(a) - groupOf(b) ||
    a.attack - b.attack ||
    a.guard - b.guard ||
    a.name.localeCompare(b.name, "ja")
  );
}
