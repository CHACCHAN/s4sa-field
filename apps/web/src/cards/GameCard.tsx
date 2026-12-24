import type { CardDefinition } from "@s4sa-field/shared";
import { ELEMENT_META } from "../battle/labels";
import { ArtImage } from "../components/ArtImage";
import { CardPlate, ElementGlyph } from "../components/emblems";
import { cardArt } from "../lib/art";
import { cardGist } from "./gist";

/* カードの見た目。標準カード・つくられたカード・編集中の下書きのどれも、同じ部品で描く。 */

export function CardCost({ costMp, costGold }: Pick<CardDefinition, "costMp" | "costGold">) {
  if (costMp === 0 && costGold === 0) return <span>無償</span>;
  return (
    <span className="flex gap-2">
      {costMp > 0 ? (
        <span>
          <span className="numerals text-[1.2em] font-semibold">{costMp}</span> MP
        </span>
      ) : null}
      {costGold > 0 ? (
        <span>
          ¥<span className="numerals text-[1.2em] font-semibold">{costGold}</span>
        </span>
      ) : null}
    </span>
  );
}

/** カードの絵。画像がまだ無いカードは線画で補う。 */
export function CardArt({
  card,
  windowClass = "aspect-[4/5]",
  phoneWidth,
  first,
}: {
  card: Pick<CardDefinition, "id" | "element" | "category" | "imageUrl">;
  /** 絵の窓の縦横比 */
  windowClass?: string;
  /** スマートフォンで大きく見せるときの幅（px） */
  phoneWidth?: number;
  /** 開いてすぐ目に入るカード */
  first?: boolean;
}) {
  const art = cardArt(card);
  return (
    <span
      className={`relative block ${windowClass} w-full overflow-hidden rounded-lg bg-field ${ELEMENT_META[card.element].textClass}`}
    >
      {art ? (
        <ArtImage art={art} phoneWidth={phoneWidth} first={first} />
      ) : (
        <CardPlate category={card.category} element={card.element} />
      )}
    </span>
  );
}

/** 「攻撃 10」のひとこと。属性の色で書く。 */
export function CardGistLine({
  card,
  className = "",
}: {
  card: CardDefinition;
  className?: string;
}) {
  const gist = cardGist(card);
  return (
    <span
      className={`flex items-baseline gap-[0.3em] font-medium whitespace-nowrap ${ELEMENT_META[card.element].textClass} ${className}`}
    >
      {gist.label}
      {gist.value ? (
        // 「5〜36」のような幅のある数字は、狭い札でもはみ出さない大きさにする
        <span
          className={`numerals leading-none font-semibold ${gist.value.length > 3 ? "text-[1.15em]" : "text-[1.55em]"}`}
        >
          {gist.value}
        </span>
      ) : null}
    </span>
  );
}

/** カードの縁。例外枠だけは金で縁取る。 */
export function cardFrameClass(card: Pick<CardDefinition, "tier">, selected = false): string {
  const isException = card.tier === "exception";
  return `on-paper block w-full rounded-2xl border text-left ${
    isException
      ? "bg-gold-wash outline outline-1 -outline-offset-[5px] outline-gold/45"
      : "bg-paper"
  } ${selected ? "border-clay ring-2 ring-clay" : isException ? "border-gold" : "border-ink/25"}`;
}

/** 効果まで読めるカード。図鑑と工房で使う。対戦中は簡潔な HandCard を使う。幅は親が決める。 */
export function GameCard({
  card,
  badge,
  first,
  onClick,
}: {
  card: CardDefinition;
  /** 絵の左上に重ねる短い印 */
  badge?: string;
  /** 開いてすぐ目に入るカード。絵をほかより先に読み込む */
  first?: boolean;
  onClick?: () => void;
}) {
  const element = ELEMENT_META[card.element];
  const face = (
    <span className="flex h-full flex-col p-2 pb-3">
      <span className="relative block">
        <CardArt card={card} phoneWidth={160} first={first} />
        {badge ? (
          <span className="absolute top-2 left-2 rounded-md bg-clay-deep px-2 py-0.5 text-xs font-medium text-paper">
            {badge}
          </span>
        ) : null}
        <span
          role="img"
          aria-label={`${element.label}属性`}
          className={`absolute -bottom-4 left-1/2 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border border-current bg-paper ${element.textClass}`}
        >
          <ElementGlyph element={card.element} />
        </span>
      </span>
      <span className="mt-6 block px-1 text-center font-serif text-lg leading-snug font-semibold">
        {card.name}
      </span>
      <span className="mt-1.5 line-clamp-5 flex-1 px-1.5 text-[13px] leading-relaxed text-ink-soft">
        {card.description}
      </span>
      <span className="mt-3 flex items-baseline justify-between gap-1 border-t border-rule px-1.5 pt-2 text-[13px]">
        <CardGistLine card={card} />
        <CardCost costMp={card.costMp} costGold={card.costGold} />
      </span>
    </span>
  );

  if (!onClick) return <div className={cardFrameClass(card)}>{face}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${cardFrameClass(card)} transition-[transform,border-color] duration-150 hover:-translate-y-1 hover:border-ink`}
    >
      {face}
    </button>
  );
}
