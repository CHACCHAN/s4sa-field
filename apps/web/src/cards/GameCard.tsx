import type { CardDefinition } from "@s4sa-field/shared";
import { ELEMENT_META } from "../battle/labels";
import { ArtImage } from "../components/ArtImage";
import { CardPlate, ElementGlyph } from "../components/emblems";
import { cardArt, type PicturedCard } from "../lib/art";
import { cardGist } from "./gist";

/* カードの見た目。標準カード・つくられたカード・編集中の下書きのどれも、同じ部品で描く。 */

/** 使うのに払う MP。払うのは奇跡だけ。 */
export function CardCost({ costMp }: Pick<CardDefinition, "costMp">) {
  if (costMp === 0) return null;
  return (
    <span className="whitespace-nowrap">
      MP <span className="numerals text-[1.2em]">{costMp}</span>
    </span>
  );
}

/** カードの絵。点だけの絵は属性の色で刷り、まだ無い絵は線画で補う。 */
export function CardArt({
  card,
  windowClass = "aspect-[4/5]",
  width,
}: {
  card: PicturedCard & Pick<CardDefinition, "element" | "category">;
  /** 絵の窓の縦横比 */
  windowClass?: string;
  /** 見せる幅のめやす（px） */
  width?: number;
}) {
  const art = cardArt(card);
  return (
    <span className={`card-print relative block ${windowClass} w-full overflow-hidden`}>
      {art ? <ArtImage art={art} width={width} /> : <CardPlate category={card.category} />}
    </span>
  );
}

/** 左上の属性の印。色が見分けにくい人にも、形で伝わる。 */
export function ElementSeal({
  card,
  className = "h-5 w-5 sm:h-6 sm:w-6 short:h-4 short:w-4",
}: {
  card: Pick<CardDefinition, "element">;
  className?: string;
}) {
  if (card.element === "none") return null;
  return (
    <span
      role="img"
      aria-label={`${ELEMENT_META[card.element].label}属性`}
      className={`card-seal absolute top-0 left-0 flex items-center justify-center ${className}`}
    >
      <ElementGlyph element={card.element} className="h-[72%] w-[72%]" />
    </span>
  );
}

/** 「攻 8」のひとこと。 */
export function CardGistLine({
  card,
  className = "",
}: {
  card: CardDefinition;
  className?: string;
}) {
  const { also, ...gist } = cardGist(card);
  return (
    <span className={`flex items-baseline gap-[0.25em] font-dot whitespace-nowrap ${className}`}>
      {(also ? [gist, also] : [gist]).map(({ label, value }, nth) => (
        <span
          key={label}
          className={`flex items-baseline ${also ? "gap-[0.1em]" : "gap-[0.25em]"} ${nth > 0 ? "ml-[0.15em]" : ""}`}
        >
          {label}
          {value ? (
            <span
              className={`numerals leading-none ${value.length > 2 || also ? "text-[1.3em]" : "text-[1.6em]"}`}
            >
              {value}
            </span>
          ) : null}
        </span>
      ))}
    </span>
  );
}

/** カードの地と縁。地は属性の色で、例外枠だけは外側をもう 1 本、金の線で囲む。 */
export function cardFrameClass(
  card: Pick<CardDefinition, "tier" | "element">,
  selected = false,
): string {
  const isException = card.tier === "exception";
  return `${ELEMENT_META[card.element].faceClass} card-face block w-full rounded-sm border text-left ${
    selected
      ? "border-ink outline-3 outline-offset-2 outline-gold"
      : isException
        ? "border-gold outline-1 outline-offset-2 outline-gold"
        : "border-ink/25"
  }`;
}

/** 効果まで読める大きなカード。図鑑で 1 枚を開いたときに使う。並べるときは HandCard を使う。 */
export function GameCard({ card }: { card: CardDefinition }) {
  return (
    <div className={cardFrameClass(card)}>
      <span className="flex h-full flex-col p-2 pb-3">
        <span className="relative block">
          <CardArt card={card} width={240} />
          <ElementSeal card={card} className="h-9 w-9" />
        </span>
        <span className="mt-3 block px-1 text-center font-serif text-lg leading-snug">
          {card.name}
        </span>
        <span className="mt-3 flex items-baseline justify-between gap-1 border-t border-current/30 px-1.5 pt-2 text-[13px]">
          <CardGistLine card={card} />
          <CardCost costMp={card.costMp} />
        </span>
      </span>
    </div>
  );
}
