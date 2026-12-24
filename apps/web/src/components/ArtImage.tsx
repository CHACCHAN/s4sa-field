import type { Art } from "../lib/art";

/** 縦に持ったスマートフォン。横長の絵は、ここでは縦長に切り抜いた版で足りる */
const TALL_SCREEN = "(max-width: 480px) and (max-aspect-ratio: 3/4)";

/** 縦に持っても横に持ってもスマートフォンに当てはまる条件 */
const PHONE = ["(max-width: 640px)", "(max-height: 500px)"];

/** 絵 1 枚。画面に合う版を選び、見えるところに来るまで読み込まない。 */
export function ArtImage({
  art,
  width = 160,
  phoneWidth = 100,
  first = false,
  className = "",
}: {
  art: Art;
  /** 見せる幅のめやす（px）。自分で測れないブラウザが、どちらの版を使うか決めるのに使う */
  width?: number;
  /** 同じく、スマートフォンでの幅のめやす */
  phoneWidth?: number;
  /** 開いてすぐ目に入る絵。ほかの絵より先に読み込む */
  first?: boolean;
  className?: string;
}) {
  const sizes = [
    // 見せる大きさを自分で測れるブラウザは、これだけを使う
    ...(first ? [] : ["auto"]),
    ...PHONE.map((screen) => `${screen} ${phoneWidth}px`),
    `${width}px`,
  ].join(", ");
  const image = (
    <img
      alt=""
      loading={first ? "eager" : "lazy"}
      fetchPriority={first ? "high" : undefined}
      sizes={art.srcSet ? sizes : undefined}
      srcSet={art.srcSet}
      src={art.src}
      className={`h-full w-full object-cover ${className}`}
    />
  );
  if (!art.tall) return image;
  return (
    <picture className="contents">
      <source media={TALL_SCREEN} srcSet={art.tall} />
      {image}
    </picture>
  );
}
