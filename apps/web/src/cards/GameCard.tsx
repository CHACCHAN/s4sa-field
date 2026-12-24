import type { CardCategory, CardDefinition } from "@s4sa-field/shared";
import { CATEGORY_LABELS, ELEMENT_META } from "../battle/labels";
import { CardPlate, ElementGlyph } from "../components/emblems";
import { cardArtUrl } from "../lib/art";

/** 表示に必要な項目だけ。標準カード・自作カード・編集中の下書きのどれでも渡せる。 */
export type CardFace = Pick<
  CardDefinition,
  "id" | "name" | "description" | "element" | "tier" | "costMp" | "costGold" | "imageUrl"
> & { category: CardCategory };

export function CardCost({ costMp, costGold }: Pick<CardFace, "costMp" | "costGold">) {
  if (costMp === 0 && costGold === 0) return <span>無償</span>;
  return (
    <span className="flex gap-2">
      {costMp > 0 ? (
        <span>
          <span className="numerals text-[1.15em] font-semibold">{costMp}</span> MP
        </span>
      ) : null}
      {costGold > 0 ? (
        <span>
          ¥<span className="numerals text-[1.15em] font-semibold">{costGold}</span>
        </span>
      ) : null}
    </span>
  );
}

/** カードの絵。画像がまだ無いカードは線画で補う。 */
export function CardArt({
  card,
  windowClass = "aspect-[4/5]",
}: {
  card: Pick<CardFace, "id" | "element" | "category" | "imageUrl">;
  /** 絵の窓の縦横比 */
  windowClass?: string;
}) {
  const art = cardArtUrl(card);
  return (
    <span
      className={`relative block ${windowClass} w-full overflow-hidden rounded-[5px] bg-white ${ELEMENT_META[card.element].textClass}`}
    >
      {art ? (
        <img src={art} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <CardPlate category={card.category} element={card.element} />
      )}
    </span>
  );
}

/**
 * 効果まで読めるカードの表面。図鑑と編集画面で使う。対戦中は簡潔な HandCard を使う。
 * 幅は親が決め、絵の窓は常に 4:5。
 */
export function GameCard({
  card,
  selected = false,
  disabled = false,
  note,
  badge,
  onClick,
}: {
  card: CardFace;
  selected?: boolean;
  disabled?: boolean;
  /** 使えない理由など、下端に出す短い文 */
  note?: string;
  /** 絵の左上に重ねる短い印 */
  badge?: string;
  onClick?: () => void;
}) {
  const element = ELEMENT_META[card.element];
  const isException = card.tier === "exception";

  const face = (
    <>
      <span className="relative block">
        <CardArt card={card} />
        {badge ? (
          <span className="absolute top-1.5 left-1.5 rounded bg-clay-deep px-1.5 py-0.5 text-[11px] font-medium text-paper">
            {badge}
          </span>
        ) : null}
      </span>

      <span
        role="img"
        aria-label={`${element.label}属性`}
        className={`relative z-10 mx-auto -mt-3.5 flex h-7 w-7 items-center justify-center rounded-full border border-current bg-paper ${element.textClass}`}
      >
        <ElementGlyph element={card.element} />
      </span>

      <span className="mt-1 block px-1 text-center font-serif text-[15px] leading-snug font-semibold">
        {card.name}
      </span>
      <span className="mt-1 line-clamp-5 flex-1 px-1 text-[11px] leading-[1.55] text-ink-soft">
        {card.description}
      </span>
      <span className="mt-2 flex items-center justify-between border-t border-rule px-1 pt-1.5 text-[11px]">
        <span className={isException ? "font-medium text-clay-deep" : "text-ink-faint"}>
          {isException ? "例外枠" : CATEGORY_LABELS[card.category]}
        </span>
        <CardCost costMp={card.costMp} costGold={card.costGold} />
      </span>
      {note ? <span className="px-1 pt-1 text-[11px] font-medium text-blood">{note}</span> : null}
    </>
  );

  const frame = `flex h-full w-full flex-col rounded-[10px] border p-1.5 pb-2 text-left ${
    isException ? "bg-gold-wash outline outline-1 -outline-offset-4 outline-gold/50" : "bg-paper"
  } ${selected ? "border-clay ring-2 ring-clay" : isException ? "border-gold" : "border-ink/35"}`;

  if (!onClick) return <div className={frame}>{face}</div>;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={`${frame} transition-[transform,border-color,opacity] duration-150 ${
        disabled
          ? "opacity-50 saturate-50"
          : `hover:-translate-y-1 ${selected ? "-translate-y-2" : "hover:border-ink"}`
      }`}
    >
      {face}
    </button>
  );
}
