import type { CardDefinition } from "@s4sa-field/shared";
import { ELEMENT_META } from "../battle/labels";
import { CardArt } from "./GameCard";
import { cardGist } from "./gist";

/**
 * 対戦中のカード。絵・名前・「攻撃 10」だけを見せる。
 * 手札に並べるとき（small）、狭い画面では名前も省いて全部の札を一度に見せる。
 * 細かい効果と費用は、選んだときに盤面で伝える。図鑑や工房では GameCard を使う。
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
  note?: string;
  small?: boolean;
  onClick?: () => void;
}) {
  const gist = cardGist(card);
  const face = (
    <>
      <CardArt
        card={card}
        windowClass={small ? "aspect-square sm:aspect-[4/5] short:aspect-[5/4]" : undefined}
      />
      <span
        className={`mt-1.5 truncate text-center font-serif text-[13px] leading-tight font-semibold ${small ? "hidden sm:block short:hidden" : "block"}`}
      >
        {card.name}
      </span>
      <span
        className={`mt-0.5 flex items-baseline justify-center gap-1 whitespace-nowrap font-medium ${small ? "text-[11px] sm:text-[13px] short:text-[11px]" : "text-[13px]"} ${ELEMENT_META[card.element].textClass}`}
      >
        {note ? (
          <span className="text-blood">{note}</span>
        ) : (
          <>
            {gist.label}
            {gist.value ? (
              <span className="numerals text-lg leading-none font-semibold sm:text-xl short:text-base">
                {gist.value}
              </span>
            ) : null}
          </>
        )}
      </span>
    </>
  );
  const frame = `block w-full rounded-[10px] border bg-paper p-1 pb-1.5 text-ink ${
    selected ? "border-clay ring-2 ring-clay" : "border-ink/30"
  }`;

  if (!onClick) return <div className={frame}>{face}</div>;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      aria-label={[card.name, note ?? gist.label, note ? "" : (gist.value ?? "")]
        .filter(Boolean)
        .join(" ")}
      onClick={onClick}
      className={`${frame} transition-[transform,border-color,opacity] duration-150 ${
        disabled
          ? "opacity-35 saturate-50"
          : selected
            ? "-translate-y-2"
            : "hover:-translate-y-1 hover:border-ink"
      }`}
    >
      {face}
    </button>
  );
}
