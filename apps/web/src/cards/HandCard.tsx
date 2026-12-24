import type { CardDefinition } from "@s4sa-field/shared";
import { CardArt, CardGistLine, cardFrameClass } from "./GameCard";
import { cardGist } from "./gist";

/**
 * 対戦中のカード。絵・名前・「攻撃 10」だけを見せる。
 * 手札に並べるとき（small）、狭い画面では名前も省いて全部の札を一度に見せる。
 * 細かい効果と費用は、選んだときに盤面で伝える。
 */
export function HandCard({
  card,
  selected = false,
  disabled = false,
  note,
  small = false,
  onClick,
}: {
  card: CardDefinition;
  selected?: boolean;
  disabled?: boolean;
  /** 使えない理由など、ひとことの代わりに出す短い文 */
  note?: string;
  small?: boolean;
  onClick?: () => void;
}) {
  const text = small ? "text-[11px] sm:text-sm short:text-[11px]" : "text-[13px] sm:text-sm";
  const face = (
    <span className="block p-1 pb-1.5 sm:p-1.5 sm:pb-2 short:p-1 short:pb-1">
      <CardArt
        card={card}
        windowClass={small ? "aspect-square sm:aspect-[4/5] short:aspect-[5/4]" : undefined}
      />
      <span
        className={`mt-1.5 truncate text-center font-serif text-[13px] leading-tight font-semibold sm:text-[15px] ${small ? "hidden sm:block short:hidden" : "block"}`}
      >
        {card.name}
      </span>
      {note ? (
        <span className={`mt-1 block text-center font-medium text-blood ${text}`}>{note}</span>
      ) : (
        <CardGistLine card={card} className={`mt-0.5 justify-center ${text}`} />
      )}
    </span>
  );

  if (!onClick) return <div className={cardFrameClass(card)}>{face}</div>;
  const gist = cardGist(card);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      aria-label={[card.name, note ?? gist.label, note ? "" : (gist.value ?? "")]
        .filter(Boolean)
        .join(" ")}
      onClick={onClick}
      className={`${cardFrameClass(card, selected)} transition-[transform,border-color,filter] duration-150 ${
        disabled
          ? "brightness-[0.42] saturate-50"
          : selected
            ? "-translate-y-2.5"
            : "hover:-translate-y-1.5"
      }`}
    >
      {face}
    </button>
  );
}
