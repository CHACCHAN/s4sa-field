import type { CpuProfile } from "../engine/types";

const PROFILES: readonly CpuProfile[] = ["balanced", "aggressive", "tactical"];

/** コンピューターの相手を CPU01 から順に並べる。戦い方は、対戦ごとに違う順で割り当てる。 */
export function cpuSeats(count: number, seed: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `cpu-${i + 1}`,
    name: `CPU${String(i + 1).padStart(2, "0")}`,
    isCpu: true as const,
    cpuProfile: PROFILES[(seed + i) % PROFILES.length],
  }));
}
