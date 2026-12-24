import type { CpuProfile } from "../engine/types";
import type { Element } from "../types";

export interface CpuCharacter {
  name: string;
  description: string;
  /** 体の属性。強い属性で攻めると、ダメージが増える */
  element: Element;
}

/** コンピュータの対戦相手。戦い方・名前・肖像・属性を 1 人ずつ決めておく。 */
export const CPU_CHARACTERS: Readonly<Record<CpuProfile, CpuCharacter>> = {
  balanced: {
    name: "天秤の賢者",
    description: "攻めと守りを等しく量る。はじめての相手に。",
    element: "water",
  },
  aggressive: {
    name: "焔の騎士",
    description: "守りを捨て、武器と炎でひたすら攻める。",
    element: "fire",
  },
  tactical: {
    name: "霧の道化",
    description: "状態異常と挑発、隠密でこちらを惑わせる。",
    element: "dark",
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
