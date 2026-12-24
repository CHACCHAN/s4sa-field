import type { CardCategory, CpuProfile, Element } from "@s4sa-field/shared";
import type { ReactNode } from "react";
import type { Art } from "../lib/art";
import { ArtImage } from "./ArtImage";

/*
 * 錬金術・占星術の記号をもとにした線画。
 * 属性の印は四大元素の三角形（火△ 水▽ 土▽に横線）を、他は太陽・三日月・小枝・円を使う。
 */

const ELEMENT_PATHS: Record<Element, ReactNode> = {
  none: <circle cx="12" cy="12" r="7.5" />,
  fire: <path d="M12 3.5 21 19.5H3Z" />,
  water: <path d="M12 20.5 3 4.5h18Z" />,
  earth: <path d="M12 20.5 3 4.5h18ZM6 13.5h12" />,
  wood: (
    <path d="M12 21.5V5M12 17c-4 0-6-2-6.5-5 4 0 6 2 6.5 5ZM12 17c4 0 6-2 6.5-5-4 0-6 2-6.5 5ZM12 10c-2.2-1.5-2.2-5 0-7.5 2.2 2.5 2.2 6 0 7.500Z" />
  ),
  light: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.500v3M12 18.500v3M2.5 12h3M18.5 12h3M5.3 5.300l2.1 2.100M16.6 16.600l2.1 2.100M5.3 18.700l2.1-2.100M16.6 7.400l2.1-2.1" />
    </>
  ),
  dark: <path d="M15.5 3.500a9 9 0 1 0 5 12.700A7.3 7.3 0 0 1 15.5 3.500Z" />,
};

export function ElementGlyph({
  element,
  className = "h-4 w-4",
}: {
  element: Element;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      {ELEMENT_PATHS[element]}
    </svg>
  );
}

const point = (cx: number, cy: number, r: number, deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return [
    Math.round((cx + Math.cos(rad) * r) * 100) / 100,
    Math.round((cy + Math.sin(rad) * r) * 100) / 100,
  ] as const;
};

/** 中心から放射する線の束を 1 本のパスにまとめる。 */
function rayPath(
  cx: number,
  cy: number,
  count: number,
  length: (index: number) => readonly [inner: number, outer: number],
): string {
  return Array.from({ length: count }, (_, i) => {
    const [inner, outer] = length(i);
    const deg = (360 / count) * i - 90;
    return `M${point(cx, cy, inner, deg).join(" ")}L${point(cx, cy, outer, deg).join(" ")}`;
  }).join("");
}

const CATEGORY_SHAPES: Record<CardCategory, ReactNode> = {
  weapon: (
    <>
      <path d="M50 6 57 18V62H43V18Z" />
      <path d="M50 14V62M28 62h44v6H28ZM46 68h8v16h-8Z" />
      <circle cx="50" cy="89" r="5" />
    </>
  ),
  armor: (
    <>
      <path d="M50 10 82 21V50C82 71 67 84 50 92 33 84 18 71 18 50V21Z" />
      <path d="M50 20 73 28V50C73 65 62 75 50 81 38 75 27 65 27 50V28ZM50 20V81M27 45H73" />
    </>
  ),
  miracle: (
    <>
      <path d="M8 50Q50 12 92 50 50 88 8 50Z" />
      <circle cx="50" cy="50" r="17" />
      <circle cx="50" cy="50" r="6" fill="currentColor" />
      <path d="M50 20V6M27 27 20 15M73 27 80 15M50 80V94M27 73 20 85M73 73 80 85" />
    </>
  ),
  item: (
    <>
      <path d="M44 14V38L22 76a9 9 0 0 0 8 14H70a9 9 0 0 0 8-14L56 38V14Z" />
      <path d="M38 10H62V16H38ZM32 62H68" />
      <circle cx="45" cy="74" r="3" />
      <circle cx="57" cy="70" r="2" />
    </>
  ),
  trade: (
    <>
      <path d="M50 8V86M30 90H70M18 26H82M50 8a5 5 0 1 0 .1 0" />
      <path d="M18 26 6 58H30ZM82 26 70 58H94Z" />
      <path d="M6 58a12 10 0 0 0 24 0ZM70 58a12 10 0 0 0 24 0Z" />
    </>
  ),
  status: (
    <>
      <path d="M50 10 88 78H12Z" />
      <path d="M50 34V58M50 66V70" />
    </>
  ),
};

/** 絵がまだ無いカードに使う版画風の図版。色は親の card-print が決める。 */
export function CardPlate({ category }: { category: CardCategory }) {
  return (
    <svg
      viewBox="0 0 160 200"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="h-full w-full"
      aria-hidden="true"
    >
      <rect width="160" height="200" fill="currentColor" fillOpacity="0.1" stroke="none" />
      <path
        d={rayPath(80, 96, 96, (i) => [i % 2 ? 66 : 58, i % 4 === 0 ? 160 : i % 2 ? 78 : 104])}
        strokeWidth="0.6"
        opacity="0.65"
      />
      <circle cx="80" cy="96" r="54" fill="var(--print)" strokeWidth="1.2" />
      <circle cx="80" cy="96" r="50" strokeWidth="0.5" />
      <g transform="translate(44 60) scale(0.72)" strokeWidth="2">
        {CATEGORY_SHAPES[category]}
      </g>
    </svg>
  );
}

const STARS = Array.from({ length: 70 }, (_, i) => {
  // 黄金角で散らし、毎回同じ配置にする
  const [x, y] = point(300, 300, 40 + Math.sqrt(i / 70) * 330, i * 137.508);
  return { x, y, r: i % 9 === 0 ? 1.8 : i % 4 === 0 ? 1.1 : 0.7 };
});

const TICKS = rayPath(300, 300, 180, (i) => [i % 15 === 0 ? 262 : i % 5 === 0 ? 270 : 275, 280]);
const HOUSES = rayPath(300, 300, 12, () => [118, 236]);
const SUN_RAYS = rayPath(300, 300, 32, (i) => [44, i % 2 ? 56 : 70]);
const SIGNS: readonly Element[] = ["fire", "light", "water", "none", "earth", "dark", "wood"];

/** 天球図。盤面や、まだ絵の無い情景の下地に使う。色は currentColor。 */
export function CelestialChart({
  className = "",
  drift = false,
}: {
  className?: string;
  drift?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 600 600"
      fill="none"
      stroke="currentColor"
      className={className}
      aria-hidden="true"
    >
      {STARS.map((s) => (
        <circle key={`${s.x}-${s.y}`} cx={s.x} cy={s.y} r={s.r} fill="currentColor" stroke="none" />
      ))}
      <g className={drift ? "chart-drift" : ""}>
        <circle cx="300" cy="300" r="280" />
        <circle cx="300" cy="300" r="236" strokeWidth="0.7" />
        <path d={TICKS} strokeWidth="0.8" />
        <path d={HOUSES} strokeWidth="0.5" />
        {SIGNS.map((sign, i) => {
          const [x, y] = point(300, 300, 253, (360 / SIGNS.length) * i - 90);
          return (
            <g
              key={sign}
              transform={`translate(${x - 10} ${y - 10}) scale(0.833)`}
              strokeWidth="1.5"
            >
              {ELEMENT_PATHS[sign]}
            </g>
          );
        })}
      </g>
      <circle cx="300" cy="300" r="118" strokeWidth="0.7" />
      <ellipse
        cx="300"
        cy="300"
        rx="206"
        ry="84"
        strokeWidth="0.8"
        transform="rotate(-24 300 300)"
      />
      <ellipse
        cx="300"
        cy="300"
        rx="172"
        ry="62"
        strokeWidth="0.8"
        transform="rotate(38 300 300)"
      />
      <circle cx="112" cy="384" r="6" fill="currentColor" stroke="none" />
      <circle cx="435" cy="406" r="9" fill="currentColor" stroke="none" />
      <circle cx="300" cy="300" r="38" />
      <path d={SUN_RAYS} />
    </svg>
  );
}

const OPPONENT_SHAPES: Record<CpuProfile, ReactNode> = {
  balanced: (
    <path d="M50 12V84M36 88H64M50 22 18 30M50 22 82 14M18 30 7 56H29ZM82 14 71 40H93ZM7 56a11 8 0 0 0 22 0M71 40a11 8 0 0 0 22 0" />
  ),
  aggressive: (
    <path d="M50 8C54 26 78 38 78 62A28 28 0 0 1 22 62C22 48 32 42 34 28 42 34 46 40 46 48 52 38 53 22 50 8ZM50 88C40 84 38 74 44 66 47 72 50 70 51 60 60 68 62 82 50 88Z" />
  ),
  tactical: (
    <>
      <path d="M18 22Q50 34 82 22V50Q80 78 50 92 20 78 18 50Z" />
      <path d="M28 46Q36 38 44 46 36 52 28 46ZM56 46Q64 38 72 46 64 52 56 46ZM34 66Q50 78 66 66 50 72 34 66Z" />
      <path d="M36 54V64M34 59h4" />
    </>
  ),
};

/** 対戦相手の肖像がまだ無いときの図版。 */
export function OpponentPlate({ profile }: { profile: CpuProfile }) {
  return (
    <svg
      viewBox="0 0 150 200"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="h-full w-full"
      aria-hidden="true"
    >
      <path
        d={rayPath(75, 100, 72, (i) => [52, i % 3 === 0 ? 150 : i % 3 === 1 ? 62 : 84])}
        strokeWidth="0.7"
        opacity="0.6"
      />
      <circle cx="75" cy="100" r="48" strokeWidth="1" />
      <circle cx="75" cy="100" r="45" strokeWidth="0.5" />
      <g transform="translate(45 70) scale(0.6)" strokeWidth="2.6">
        {OPPONENT_SHAPES[profile]}
      </g>
    </svg>
  );
}

/** ヘルメスの杖。旅と交換と術の神のしるしを、点で刷る。 */
export function Caduceus({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`caduceus block ${className}`} />;
}

/** 情景の絵。明るい版に、地の色のインクで刷る。まだ絵が無ければ天球図を描く。 */
export function SceneArt({ art, className = "" }: { art: Art | undefined; className?: string }) {
  return (
    <div className={`overflow-hidden bg-ink text-paper ${className}`}>
      {art ? (
        <ArtImage art={art} width={320} />
      ) : (
        <CelestialChart className="h-full w-full scale-125" />
      )}
    </div>
  );
}
