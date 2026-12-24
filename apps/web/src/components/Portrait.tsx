import type { CpuProfile } from "@s4sa-field/shared";
import { opponentArt } from "../lib/art";
import { ArtImage } from "./ArtImage";
import { CelestialChart, OpponentPlate } from "./emblems";

/** 肖像の版。コンピュータの相手は絵を、人は名前の頭文字を見せる。 */
export function Portrait({
  name,
  cpuProfile,
  className = "",
}: {
  name: string;
  cpuProfile?: CpuProfile;
  className?: string;
}) {
  const art = cpuProfile ? opponentArt(cpuProfile) : undefined;
  return (
    <span className={`@container relative block overflow-hidden bg-ink text-paper ${className}`}>
      {art ? (
        <ArtImage art={art} at="50% 20%" />
      ) : cpuProfile ? (
        <OpponentPlate profile={cpuProfile} />
      ) : (
        <>
          <CelestialChart className="absolute top-1/2 left-1/2 w-[190%] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-35" />
          <span className="absolute inset-0 flex items-center justify-center font-serif text-[46cqw] leading-none">
            {[...name][0] ?? "?"}
          </span>
        </>
      )}
    </span>
  );
}
