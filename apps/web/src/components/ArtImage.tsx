import type { Art } from "../lib/art";

/** 絵 1 枚。画面での大きさに合う版を選び、見えるところに来るまで読み込まない。 */
export function ArtImage({
  art,
  width = 160,
  className = "",
}: {
  art: Art;
  /** 見せる幅のめやす（px）。自分で測れないブラウザが、どちらの版を使うか決めるのに使う */
  width?: number;
  className?: string;
}) {
  return (
    <img
      alt=""
      loading="lazy"
      sizes={art.srcSet ? `auto, ${width}px` : undefined}
      srcSet={art.srcSet}
      src={art.src}
      className={`h-full w-full object-cover ${className}`}
    />
  );
}
