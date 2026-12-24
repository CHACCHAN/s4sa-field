import type { CardCategory, CardTier, Element } from "@s4sa-field/shared";
import { Coins, Shield, Sparkles, Swords, Zap } from "lucide-react";
import { CATEGORY_BADGE_CLASS, CATEGORY_LABELS, ELEMENT_META } from "./labels";

export interface CardDisplayData {
  id: string;
  name: string;
  description: string;
  category: CardCategory;
  element: Element;
  tier: CardTier;
  costMp: number;
  costGold: number;
}

export function CardTile({
  card,
  selected = false,
  disabled = false,
  disabledReason,
  compact = false,
  onClick,
}: {
  card: CardDisplayData;
  selected?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  compact?: boolean;
  onClick?: () => void;
}) {
  const elem = ELEMENT_META[card.element];
  const isException = card.tier === "exception";

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={disabledReason ?? card.description}
      className={`group relative flex flex-col rounded-xl border text-left transition-all duration-150 ${
        compact ? "min-w-[144px] p-2.5" : "min-w-[162px] p-3"
      } ${
        selected
          ? isException
            ? "-translate-y-1 border-amber-300 bg-gradient-to-b from-amber-500/25 via-[#181523] to-[#0f141e] shadow-lg shadow-amber-500/25 ring-1 ring-amber-300/60"
            : "-translate-y-1 border-amber-400 bg-gradient-to-b from-amber-500/18 to-[#0f141e] shadow-lg shadow-amber-900/35 ring-1 ring-amber-400/50"
          : isException
            ? "border-amber-400/50 bg-gradient-to-b from-amber-950/35 via-[#171222] to-[#0f141e] hover:-translate-y-0.5 hover:border-amber-300"
            : `${elem.borderClass} bg-gradient-to-b ${elem.iconBgClass} hover:-translate-y-0.5 hover:border-amber-400/60`
      } ${disabled ? "cursor-not-allowed opacity-45 hover:translate-y-0" : "cursor-pointer"}`}
    >
      {/* Top Row: Category + Element + Exception badge */}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${CATEGORY_BADGE_CLASS[card.category]}`}
        >
          {card.category === "weapon" ? (
            <Swords className="h-2.5 w-2.5" />
          ) : card.category === "armor" ? (
            <Shield className="h-2.5 w-2.5" />
          ) : card.category === "miracle" ? (
            <Sparkles className="h-2.5 w-2.5" />
          ) : null}
          {CATEGORY_LABELS[card.category]}
        </span>

        <div className="flex items-center gap-1">
          {isException ? (
            <span className="inline-flex items-center gap-0.5 rounded border border-amber-300/60 bg-amber-500/25 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-amber-200">
              <Sparkles className="h-2.5 w-2.5" />
              例外枠
            </span>
          ) : null}
          <span
            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${elem.badgeClass}`}
          >
            {elem.label}
          </span>
        </div>
      </div>

      {/* Card Name */}
      <div
        className={`mt-2 line-clamp-1 font-bold leading-snug ${
          compact ? "text-xs" : "text-sm"
        } ${isException ? "text-amber-100" : "text-slate-100"}`}
      >
        {card.name}
      </div>

      {/* Description */}
      <p
        className={`mt-1 line-clamp-2 flex-1 leading-relaxed text-slate-300/90 ${
          compact ? "text-[10px]" : "text-[11px]"
        }`}
      >
        {card.description}
      </p>

      {/* Cost Footer */}
      <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2 text-[11px]">
        <div className="flex items-center gap-2 font-mono font-semibold">
          {card.costMp > 0 ? (
            <span className="inline-flex items-center gap-0.5 text-sky-300">
              <Zap className="h-3 w-3" />
              {card.costMp}
            </span>
          ) : null}
          {card.costGold > 0 ? (
            <span className="inline-flex items-center gap-0.5 text-amber-300">
              <Coins className="h-3 w-3" />¥{card.costGold}
            </span>
          ) : null}
          {card.costMp === 0 && card.costGold === 0 ? (
            <span className="text-slate-500">FREE</span>
          ) : null}
        </div>
        {selected ? (
          <span className="text-[10px] font-bold text-amber-300">選択中</span>
        ) : disabled && disabledReason ? (
          <span className="truncate text-[9px] text-rose-300/90">{disabledReason}</span>
        ) : null}
      </div>
    </button>
  );
}
