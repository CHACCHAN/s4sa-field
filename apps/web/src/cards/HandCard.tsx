import type { CardDefinition } from "@s4sa-field/shared";
import type { CSSProperties } from "react";
import { CardArt, CardGistLine, cardFrameClass, ElementSeal } from "./GameCard";
import { cardGist } from "./gist";

/** 手札の明るさ。いま使う札だけを光らせる。 */
export type HandLight = "lit" | "soft" | "dim";

const LIGHTS: Record<HandLight, string> = {
  lit: "",
  soft: "brightness-[0.72]",
  dim: "brightness-[0.42] saturate-50",
};

/** 名前の長さ。全角を 1、半角を 0.65 と数える */
function nameWidth(name: string): number {
  return Array.from(name).reduce((sum, char) => sum + (char.charCodeAt(0) < 0x100 ? 0.65 : 1), 0);
}

/**
 * 対戦中のカード。属性の色の地に、絵・名前・「攻 8」だけを見せる。
 * 手札に並べるとき（small）、狭い画面では名前も省いて全部の札を一度に見せる。
 * 細かい効果と MP は、選んだときに盤面で伝える。
 */
export function HandCard({
  card,
  selected = false,
  disabled = false,
  light = "lit",
  note,
  small = false,
  onClick,
}: {
  card: CardDefinition;
  selected?: boolean;
  disabled?: boolean;
  light?: HandLight;
  /** 使えない理由など、ひとことの代わりに出す短い文 */
  note?: string;
  small?: boolean;
  onClick?: () => void;
}) {
  const gist = cardGist(card);
  const text = small ? "text-[11px] sm:text-sm short:text-[11px]" : "text-[13px] sm:text-sm";
  const nameShown = small ? "hidden sm:block short:hidden" : "block";
  const face = (
    <span className="block p-1 pb-1.5 sm:p-1.5 sm:pb-2 short:p-1 short:pb-1">
      <span className="relative block">
        <CardArt card={card} windowClass={small ? "aspect-square" : undefined} />
        <ElementSeal card={card} />
      </span>
      <span
        className={`card-name mt-1.5 text-center font-serif leading-tight ${nameShown}`}
        style={{ "--chars": nameWidth(card.name) } as CSSProperties}
      >
        <span className="block truncate">{card.name}</span>
      </span>
      {note ? (
        <span className={`mt-1 block text-center ${text}`}>{note}</span>
      ) : (
        <CardGistLine
          card={card}
          // 「売る」のように、名前とひとことが同じカードもある
          className={`mt-0.5 justify-center ${text} ${gist.label === card.name ? (small ? "sm:invisible short:visible" : "invisible") : ""}`}
        />
      )}
    </span>
  );

  if (!onClick) return <div className={cardFrameClass(card)}>{face}</div>;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      aria-label={[card.name, note ?? gist.label, note ? "" : (gist.value ?? "")]
        .concat(gist.also && !note ? [gist.also.label, gist.also.value ?? ""] : [])
        .filter(Boolean)
        .join(" ")}
      onClick={onClick}
      className={`${cardFrameClass(card, selected)} h-full transition-[transform,border-color,filter] duration-150 ${
        selected
          ? "-translate-y-2.5"
          : `${LIGHTS[light]} ${disabled ? "" : "hover:-translate-y-1.5"}`
      }`}
    >
      {face}
    </button>
  );
}
