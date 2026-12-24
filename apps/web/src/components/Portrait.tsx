import { CelestialChart } from "./emblems";

/** 人の札。名前の頭文字を、天球図に重ねて見せる。 */
export function Portrait({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span className={`@container relative block overflow-hidden bg-ink text-paper ${className}`}>
      <CelestialChart className="absolute top-1/2 left-1/2 w-[190%] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-35" />
      <span className="absolute inset-0 flex items-center justify-center font-serif text-[46cqw] leading-none">
        {[...name][0] ?? "?"}
      </span>
    </span>
  );
}
