import type { CSSProperties } from "react";

/** 型紙の絵 1 枚。色は持たず、置いた場所の文字色で刷られる。 */
export function Stencil({
  src,
  at,
  className = "",
}: {
  src: string;
  /** 枠からはみ出す絵の、どこを見せるか。既定はまん中 */
  at?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`stencil block ${className}`}
      style={{ "--art": `url("${src}")`, "--art-at": at } as CSSProperties}
    >
      <span />
    </span>
  );
}
