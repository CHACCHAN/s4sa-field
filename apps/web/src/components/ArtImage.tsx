import type { Art } from "../lib/art";
import { Stencil } from "./Stencil";

/** 絵 1 枚。枠いっぱいに出す。色刷りは大きさの合う版を選び、見えるところに来るまで読み込まない。 */
export function ArtImage({
  art,
  width = 160,
  at,
  className = "",
}: {
  art: Art;
  /** 見せる幅のめやす（px）。自分で測れないブラウザが、どちらの版を使うか決めるのに使う */
  width?: number;
  /** 枠からはみ出す絵の、どこを見せるか。既定はまん中 */
  at?: string;
  className?: string;
}) {
  if (art.dots) return <Stencil src={art.src} at={at} className={`h-full w-full ${className}`} />;
  return (
    <img
      alt=""
      loading="lazy"
      sizes={art.small ? `auto, ${width}px` : undefined}
      srcSet={art.small ? `${art.small} 256w, ${art.src} 512w` : undefined}
      src={art.src}
      className={`h-full w-full object-cover ${className}`}
    />
  );
}
