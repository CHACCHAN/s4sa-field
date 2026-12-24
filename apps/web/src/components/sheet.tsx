import type { ReactNode } from "react";
import { useApp } from "../context/AppContext";
import { sceneArtUrl } from "../lib/art";
import type { AppRoute } from "../lib/router";
import { SceneArt } from "./emblems";

/** 行き先ごとの色紙。夜 = 対戦、菫 = 友だち、黄土 = 大会、若草 = 図鑑、朱土 = 工房。 */
export type SheetTone = "night" | "plum" | "ochre" | "sage" | "clay";

const SHEETS: Record<SheetTone, string> = {
  night: "sheet-night",
  plum: "sheet-plum",
  ochre: "sheet-ochre",
  sage: "sheet-sage",
  clay: "sheet-clay",
};

export function sheetClass(tone: SheetTone): string {
  return `relative isolate overflow-hidden rounded-3xl sm:rounded-[2rem] ${SHEETS[tone]}`;
}

const SCENE_CROP = {
  // 夜空の絵は紙の余白ごと描かれているので、窓の中では余白を外へ出す
  online: "scale-[1.22]",
  tournament: "scale-[1.35]",
  workshop: "scale-[1.18]",
} as const;

/** 色紙の下辺に立つ、アーチ形の窓。中に情景の絵を見せる。 */
export function ArchScene({
  name,
  className = "",
}: {
  name: keyof typeof SCENE_CROP;
  className?: string;
}) {
  return (
    <div className={`overflow-hidden rounded-t-full ${className}`}>
      <SceneArt src={sceneArtUrl(name)} className={`h-full w-full ${SCENE_CROP[name]}`} />
    </div>
  );
}

/** 各ページの入口。題と、その場でできることを 1 枚の色紙にまとめる。 */
export function Hero({
  tone,
  title,
  lead,
  art,
  children,
}: {
  tone: SheetTone;
  title: string;
  lead?: ReactNode;
  /** 右下に立てる絵。狭い画面では題の横に小さく置く */
  art?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      className={`${sheetClass(tone)} grid px-6 pt-8 sm:px-12 sm:pt-14 ${
        art
          ? "grid-cols-[minmax(0,1fr)_auto] gap-x-5 lg:min-h-[25rem] lg:grid-rows-[auto_1fr] lg:gap-x-14"
          : "grid-cols-1"
      }`}
    >
      <header className="max-w-2xl pb-6">
        <h1
          className={`font-serif leading-[1.15] font-medium break-words ${title.length > 6 ? "text-[1.8rem] sm:text-5xl" : "text-[2.5rem] sm:text-6xl"}`}
        >
          {title}
        </h1>
        {lead ? <p className="mt-4 leading-relaxed text-ink-soft sm:text-lg">{lead}</p> : null}
      </header>
      {art ? (
        <div className="col-start-2 row-start-1 w-24 self-end sm:w-44 lg:row-span-2 lg:w-72 lg:pr-4">
          {art}
        </div>
      ) : null}
      {children ? (
        <div
          className={`relative z-10 -mx-6 bg-inherit px-6 pt-2 pb-8 sm:-mx-12 sm:px-12 sm:pb-14 ${
            art ? "col-span-2 lg:col-span-1 lg:mr-0 lg:pr-0" : ""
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

/** ホームに並べる行き先。面全体を押せる。 */
export function DoorTile({
  tone,
  to,
  title,
  text,
  children,
}: {
  tone: SheetTone;
  to: AppRoute;
  title: string;
  text: string;
  children: ReactNode;
}) {
  const { navigate } = useApp();
  return (
    <a
      href={to}
      onClick={(event) => {
        event.preventDefault();
        navigate(to);
      }}
      className={`${sheetClass(tone)} group flex h-56 flex-col px-4 pt-5 sm:h-72 sm:px-6 sm:pt-7 lg:h-96`}
    >
      <span className="font-serif text-2xl font-medium sm:text-3xl">{title}</span>
      <span className="mt-1.5 hidden text-[15px] leading-relaxed text-ink-soft sm:block">
        {text}
      </span>
      <span className="mt-4 flex min-h-0 flex-1 justify-center transition-transform duration-300 group-hover:-translate-y-1.5">
        {children}
      </span>
    </a>
  );
}
