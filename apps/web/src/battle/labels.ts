import type { CardCategory, Element } from "@s4sa-field/shared";

export interface ElementMeta {
  label: string;
  badgeClass: string;
  borderClass: string;
  accentHex: string;
  iconBgClass: string;
}

export const ELEMENT_META: Record<Element, ElementMeta> = {
  none: {
    label: "無",
    badgeClass: "bg-slate-700/60 text-slate-200 border-slate-500/40",
    borderClass: "border-slate-700/80",
    accentHex: "#94a3b8",
    iconBgClass: "from-slate-600/30 to-slate-900",
  },
  fire: {
    label: "火",
    badgeClass: "bg-orange-500/20 text-orange-200 border-orange-400/40",
    borderClass: "border-orange-500/35",
    accentHex: "#f97316",
    iconBgClass: "from-orange-500/30 to-slate-950",
  },
  water: {
    label: "水",
    badgeClass: "bg-sky-500/20 text-sky-200 border-sky-400/40",
    borderClass: "border-sky-500/35",
    accentHex: "#38bdf8",
    iconBgClass: "from-sky-500/30 to-slate-950",
  },
  wood: {
    label: "木",
    badgeClass: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
    borderClass: "border-emerald-500/35",
    accentHex: "#34d399",
    iconBgClass: "from-emerald-500/30 to-slate-950",
  },
  earth: {
    label: "土",
    badgeClass: "bg-amber-600/20 text-amber-200 border-amber-500/40",
    borderClass: "border-amber-600/35",
    accentHex: "#d97706",
    iconBgClass: "from-amber-600/30 to-slate-950",
  },
  light: {
    label: "光",
    badgeClass: "bg-yellow-400/20 text-yellow-100 border-yellow-300/45",
    borderClass: "border-yellow-400/35",
    accentHex: "#fde047",
    iconBgClass: "from-yellow-400/30 to-slate-950",
  },
  dark: {
    label: "闇",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-400/45",
    borderClass: "border-purple-500/35",
    accentHex: "#a855f7",
    iconBgClass: "from-purple-500/30 to-slate-950",
  },
};

export const CATEGORY_LABELS: Record<CardCategory, string> = {
  weapon: "武器",
  armor: "防具",
  miracle: "奇跡",
  item: "雑貨",
  status: "状態異常",
};

export const CATEGORY_BADGE_CLASS: Record<CardCategory, string> = {
  weapon: "bg-rose-500/15 text-rose-200 border-rose-400/30",
  armor: "bg-sky-500/15 text-sky-200 border-sky-400/30",
  miracle: "bg-violet-500/15 text-violet-200 border-violet-400/30",
  item: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30",
  status: "bg-amber-500/15 text-amber-200 border-amber-400/30",
};

export interface StatusDisplayMeta {
  label: string;
  chipClass: string;
  summary: string;
}

export const STATUS_META: Record<string, StatusDisplayMeta> = {
  poison: {
    label: "毒",
    chipClass: "bg-purple-500/20 text-purple-200 border-purple-400/40",
    summary: "ターン終了時にスリップダメージ",
  },
  cold: {
    label: "風邪",
    chipClass: "bg-cyan-500/20 text-cyan-200 border-cyan-400/40",
    summary: "一定確率で攻撃が不発",
  },
  fog: {
    label: "霧",
    chipClass: "bg-slate-400/20 text-slate-200 border-slate-300/40",
    summary: "攻撃が回避されやすい",
  },
  flash: {
    label: "閃光",
    chipClass: "bg-yellow-400/20 text-yellow-100 border-yellow-300/45",
    summary: "対象指定がランダム化",
  },
  hell_disease: {
    label: "地獄病",
    chipClass: "bg-rose-600/25 text-rose-200 border-rose-400/45",
    summary: "回復効果がダメージへ反転",
  },
  taunt_redirect: {
    label: "挑発",
    chipClass: "bg-amber-500/25 text-amber-200 border-amber-400/50",
    summary: "単体攻撃を付与者へ強制誘導",
  },
  stealth_untargetable: {
    label: "隠密",
    chipClass: "bg-indigo-500/25 text-indigo-200 border-indigo-400/45",
    summary: "単体攻撃の対象から除外",
  },
  damage_split: {
    label: "分散",
    chipClass: "bg-teal-500/20 text-teal-200 border-teal-400/45",
    summary: "被ダメージを生存者全員へ分配",
  },
};

export function getStatusMeta(statusId: string): StatusDisplayMeta {
  return (
    STATUS_META[statusId] ?? {
      label: statusId,
      chipClass: "bg-slate-700/50 text-slate-200 border-slate-500/40",
      summary: "状態異常効果",
    }
  );
}

export const PHASE_LABELS: Record<string, string> = {
  turn_start: "ターン開始",
  action_select: "行動選択",
  target_resolve: "対象解決",
  defense_prompt: "防御選択",
  resolution: "効果解決",
  turn_end: "ターン終了",
  finished: "決着",
};
