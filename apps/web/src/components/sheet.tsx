import type { ReactNode } from "react";
import { sceneArt } from "../lib/art";
import { Caduceus, SceneArt } from "./emblems";

const SCENE_CROP = {
  // 絵は紙の余白ごと描かれているので、枠の中では余白を外へ出す
  online: "scale-[1.22]",
  tournament: "scale-[1.35]",
  workshop: "scale-[1.18]",
} as const;

/** 明るい版に刷った、情景の絵。 */
export function ScenePlate({
  name,
  className = "",
}: {
  name: keyof typeof SCENE_CROP;
  className?: string;
}) {
  return (
    <div className={`overflow-hidden ${className}`}>
      <SceneArt art={sceneArt(name)} className={`h-full w-full ${SCENE_CROP[name]}`} />
    </div>
  );
}

/** 各ページの入口。題と、その場でできることを 1 枚の図面にまとめる。 */
export function Hero({
  title,
  lead,
  art,
  children,
}: {
  title: string;
  lead?: ReactNode;
  /** 右下に立てる絵。狭い画面では題の横に小さく置く */
  art?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      className={`frame isolate grid overflow-hidden px-6 pt-8 sm:px-12 sm:pt-14 ${
        art
          ? "grid-cols-[minmax(0,1fr)_auto] gap-x-5 lg:min-h-[25rem] lg:grid-rows-[auto_1fr] lg:gap-x-14"
          : "grid-cols-1"
      }`}
    >
      {art ? null : (
        <Caduceus className="absolute top-10 right-10 -z-10 w-[26rem] opacity-15 max-lg:hidden" />
      )}
      <header className="max-w-2xl pb-6">
        <h1
          className={`font-serif leading-[1.15] break-words ${title.length > 6 ? "text-[1.8rem] sm:text-5xl" : "text-[2.5rem] sm:text-6xl"}`}
        >
          {title}
        </h1>
        {lead ? <p className="mt-4 leading-relaxed text-ink-soft sm:text-lg">{lead}</p> : null}
      </header>
      {art ? (
        <div className="col-start-2 row-start-1 w-24 self-end sm:w-44 lg:row-span-2 lg:w-72">
          {art}
        </div>
      ) : null}
      {children ? (
        <div
          className={`relative z-10 -mx-6 px-6 pt-2 pb-8 sm:-mx-12 sm:px-12 sm:pb-14 ${
            art ? "col-span-2 bg-paper lg:col-span-1 lg:mr-0 lg:pr-0" : ""
          }`}
        >
          {children}
        </div>
      ) : (
        <div className="pb-2 sm:pb-8 lg:col-span-1" />
      )}
    </section>
  );
}
