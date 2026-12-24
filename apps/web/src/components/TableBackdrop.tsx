import type { ReactNode } from "react";
import { sceneArt } from "../lib/art";
import { ArtImage } from "./ArtImage";
import { CelestialChart } from "./emblems";

/** 夜の卓。暗い面のいちばん奥に、星図をうすく敷く。 */
export function TableBackdrop({
  opacityClass,
  drift = false,
  children,
}: {
  opacityClass: string;
  /** 絵が無いときに見せる線画を、ゆっくり回す */
  drift?: boolean;
  /** 星図の上に重ねる陰 */
  children?: ReactNode;
}) {
  const table = sceneArt("table");
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden">
      {table ? (
        <ArtImage first art={table} className={`candle ${opacityClass}`} />
      ) : (
        <CelestialChart
          drift={drift}
          className="absolute top-1/2 left-1/2 w-[60rem] max-w-none -translate-x-1/2 -translate-y-1/2 text-vellum/20"
        />
      )}
      {children}
    </div>
  );
}
