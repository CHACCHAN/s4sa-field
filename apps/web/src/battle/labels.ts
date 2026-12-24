import type { CardCategory, Element, TargetScope } from "@s4sa-field/shared";

export interface ElementMeta {
  label: string;
  /** Tailwind の文字色クラス。印や罫線は currentColor で追従する。 */
  textClass: string;
  hex: string;
}

export const ELEMENT_META: Record<Element, ElementMeta> = {
  none: { label: "無", textClass: "text-elem-none", hex: "#6b6860" },
  fire: { label: "火", textClass: "text-elem-fire", hex: "#b8492b" },
  water: { label: "水", textClass: "text-elem-water", hex: "#386a8c" },
  wood: { label: "木", textClass: "text-elem-wood", hex: "#55753f" },
  earth: { label: "土", textClass: "text-elem-earth", hex: "#8a662f" },
  light: { label: "光", textClass: "text-elem-light", hex: "#a67c1c" },
  dark: { label: "闇", textClass: "text-elem-dark", hex: "#5d4a78" },
};

export const CATEGORY_LABELS: Record<CardCategory, string> = {
  weapon: "武器",
  armor: "防具",
  miracle: "奇跡",
  item: "雑貨",
  status: "状態異常",
};

export const TARGET_LABELS: Record<TargetScope, string> = {
  single: "相手1人",
  aoe: "相手全員",
  self: "自分",
  none: "なし",
};

export interface StatusDisplayMeta {
  label: string;
  summary: string;
  /** 自分に付いて嬉しい効果か。色分けに使う。 */
  helpful: boolean;
}

const STATUS_META: Record<string, StatusDisplayMeta> = {
  poison: { label: "毒", summary: "ターン終了時にダメージを受ける", helpful: false },
  cold: { label: "風邪", summary: "行動がときどき不発になる", helpful: false },
  fog: { label: "霧", summary: "攻撃が外れやすくなる", helpful: false },
  flash: { label: "閃光", summary: "狙う相手がでたらめになる", helpful: false },
  hell_disease: { label: "地獄病", summary: "回復がダメージに変わる", helpful: false },
  taunt_redirect: { label: "挑発", summary: "単体攻撃をすべて引き受ける", helpful: true },
  stealth_untargetable: { label: "隠密", summary: "単体攻撃の対象にならない", helpful: true },
  damage_split: { label: "分散", summary: "受けるダメージを全員で分け合う", helpful: true },
};

export function getStatusMeta(statusId: string): StatusDisplayMeta {
  return STATUS_META[statusId] ?? { label: statusId, summary: "特殊な状態", helpful: false };
}

export function formatTeamLabel(teamId: string): string {
  return `${teamId.replace(/^team/i, "")}チーム`;
}
