import { sceneArt } from "../lib/art";
import { ArtImage } from "./ArtImage";
import { CelestialChart } from "./emblems";

/** 夜の卓。暗い面の奥に、星図をうすく敷く。濃さは置く側で決める。 */
export function TableBackdrop({
  className,
  drift = false,
}: {
  className: string;
  /** 絵が無いときに見せる線画を、ゆっくり回す */
  drift?: boolean;
}) {
  const table = sceneArt("table");
  return (
    <div aria-hidden="true" className={`absolute inset-0 -z-10 overflow-hidden ${className}`}>
      {table ? (
        <ArtImage art={table} />
      ) : (
        <CelestialChart
          drift={drift}
          className="absolute top-1/2 left-1/2 w-[60rem] max-w-none -translate-x-1/2 -translate-y-1/2"
        />
      )}
    </div>
  );
}
