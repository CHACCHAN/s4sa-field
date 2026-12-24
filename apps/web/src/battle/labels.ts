import {
  type CardCategory,
  currentStatusId,
  type Element,
  OFFICIAL_STATUSES,
  type TargetScope,
} from "@s4sa-field/shared";

export interface ElementMeta {
  label: string;
  /** Tailwind の文字色クラス。印や罫線は currentColor で追従する。 */
  textClass: string;
  /** カードの地の色。中身は index.css の face-* で決める */
  faceClass: string;
}

export const ELEMENT_META: Record<Element, ElementMeta> = {
  none: { label: "無", textClass: "text-elem-none", faceClass: "face-none" },
  fire: { label: "火", textClass: "text-elem-fire", faceClass: "face-fire" },
  water: { label: "水", textClass: "text-elem-water", faceClass: "face-water" },
  wood: { label: "木", textClass: "text-elem-wood", faceClass: "face-wood" },
  earth: { label: "土", textClass: "text-elem-earth", faceClass: "face-earth" },
  light: { label: "光", textClass: "text-elem-light", faceClass: "face-light" },
  dark: { label: "闇", textClass: "text-elem-dark", faceClass: "face-dark" },
};

export const CATEGORY_LABELS: Record<CardCategory, string> = {
  weapon: "武器",
  armor: "防具",
  miracle: "奇跡",
  item: "雑貨",
  trade: "取引",
  status: "状態",
};

export const TARGET_LABELS: Record<TargetScope, string> = {
  single: "ひとり",
  any: "自分かだれか",
  aoe: "敵全員",
  self: "自分",
  none: "なし",
};

export interface StatusDisplayMeta {
  label: string;
  summary: string;
  /** 自分に付いて嬉しい効果か。色分けに使う。 */
  helpful: boolean;
}

const STATUS_META = new Map<string, StatusDisplayMeta>(
  OFFICIAL_STATUSES.map(({ id, name, description, kind }) => [
    id,
    { label: name, summary: description, helpful: kind === "blessing" },
  ]),
);

export function getStatusMeta(statusId: string): StatusDisplayMeta {
  return (
    STATUS_META.get(currentStatusId(statusId)) ?? { label: statusId, summary: "", helpful: false }
  );
}

export function formatTeamLabel(teamId: string): string {
  return `${teamId.replace(/^team/i, "")}チーム`;
}
