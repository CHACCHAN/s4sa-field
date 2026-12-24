import { type CardDefinition, ELEMENTS, OFFICIAL_CARDS } from "@s4sa-field/shared";
import { useState } from "react";
import { HandCard } from "../cards/HandCard";

const COLUMNS = 5;
const PER_COLUMN = 5;

/** 色が片寄らないよう、属性を順に回りながら 1 枚ずつ引く。開くたびに顔ぶれが変わる。 */
function drawCards(count: number): CardDefinition[] {
  const piles = ELEMENTS.map((element) =>
    OFFICIAL_CARDS.filter((card) => card.element === element && card.category !== "trade")
      .map((card) => ({ card, order: Math.random() }))
      .sort((a, b) => a.order - b.order)
      .map(({ card }) => card),
  );
  return Array.from({ length: count }, (_, nth) => piles[nth % piles.length]?.pop()).filter(
    (card) => card !== undefined,
  );
}

/** ゆっくり流れ続ける、公式カードの壁。飾りなので読み上げず、押せもしない。 */
export function CardWall({ className = "" }: { className?: string }) {
  const [cards] = useState(() => drawCards(COLUMNS * PER_COLUMN));
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none flex justify-center gap-3 select-none sm:gap-4 ${className}`}
    >
      {Array.from({ length: COLUMNS }, (_, column) => {
        const pile = cards.slice(column * PER_COLUMN, (column + 1) * PER_COLUMN);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: 列は入れ替わらない
          <div key={column} className="w-28 shrink-0 sm:w-40 lg:w-44">
            <div
              className={`card-column ${column % 2 === 1 ? "[animation-direction:reverse]" : ""}`}
            >
              {/* 切れ目なく回るよう、同じ並びを 2 回つなげる */}
              {[...pile, ...pile].map((card, nth) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 同じカードが 2 回出る
                <div key={`${card.id}#${nth}`} className="pb-3 sm:pb-4">
                  <HandCard card={card} />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
