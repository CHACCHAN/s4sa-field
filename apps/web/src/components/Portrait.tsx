import type { CpuProfile } from "@s4sa-field/shared";
import { opponentArt } from "../lib/art";
import { ArtImage } from "./ArtImage";
import { CelestialChart, OpponentPlate } from "./emblems";

/** 肖像の地の色。人どうしの対戦では、名前から決めて毎回同じ色にする。 */
const GROUNDS = ["#4a6d86", "#8a5a3c", "#5f7350", "#6a5587", "#8d7336", "#7a4a56"] as const;

function groundOf(name: string): string {
  let sum = 0;
  for (const char of name) sum = (sum * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return GROUNDS[sum % GROUNDS.length] ?? GROUNDS[0];
}

/** アーチ形の肖像。コンピュータの相手は絵を、人は名前の頭文字を見せる。 */
export function Portrait({
  name,
  cpuProfile,
  first,
  className = "",
}: {
  name: string;
  cpuProfile?: CpuProfile;
  /** 開いてすぐ目に入る肖像 */
  first?: boolean;
  className?: string;
}) {
  const art = cpuProfile ? opponentArt(cpuProfile) : undefined;
  return (
    <span
      className={`arch @container relative block overflow-hidden text-vellum ${className}`}
      style={art ? undefined : { backgroundColor: groundOf(name) }}
    >
      {art ? (
        <ArtImage art={art} width={120} first={first} className="object-[50%_20%]" />
      ) : cpuProfile ? (
        <OpponentPlate profile={cpuProfile} />
      ) : (
        <>
          <CelestialChart className="absolute top-1/2 left-1/2 w-[190%] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-35" />
          <span className="absolute inset-0 flex items-center justify-center pt-[10cqw] font-serif text-[46cqw] leading-none font-medium">
            {[...name][0] ?? "?"}
          </span>
        </>
      )}
    </span>
  );
}
