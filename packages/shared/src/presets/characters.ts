import type { CpuProfile } from "../engine/types";

export interface CpuCharacter {
  name: string;
  description: string;
}

/** コンピュータの対戦相手。戦い方・名前・肖像を 1 人ずつ決めておく。 */
export const CPU_CHARACTERS: Readonly<Record<CpuProfile, CpuCharacter>> = {
  balanced: {
    name: "天秤の賢者",
    description: "攻めと守りを等しく量る。はじめての相手に。",
  },
  aggressive: {
    name: "焔の騎士",
    description: "守りを捨て、武器と炎でひたすら攻める。",
  },
  tactical: {
    name: "霧の道化",
    description: "病と災い、売り買いでこちらを惑わせる。",
  },
};

export const CPU_PROFILES = Object.keys(CPU_CHARACTERS) as readonly CpuProfile[];

/** 選んだ相手を先頭に、残りの相手を順に並べる。 */
export function cpuLineup(first: CpuProfile, count: number): CpuProfile[] {
  const start = CPU_PROFILES.indexOf(first);
  return Array.from(
    { length: count },
    (_, i) => CPU_PROFILES[(start + i) % CPU_PROFILES.length] ?? first,
  );
}
