import type { ExchangeSplit } from "@s4sa-field/shared";

/** 両替で持てる上限。¥の上限は MP と同じ */
export interface SplitCaps {
  hp: number;
  mp: number;
}

const total = ({ hp, mp, gold }: ExchangeSplit) => hp + mp + gold;

/** つまみを動かせる範囲。HP は MP を巻き込んで動き、MP は HP を変えずに動く。 */
export function splitRange(
  split: ExchangeSplit,
  key: "hp" | "mp",
  caps: SplitCaps,
): { min: number; max: number } {
  const sum = total(split);
  return key === "hp"
    ? { min: Math.max(1, sum - caps.mp * 2), max: Math.min(caps.hp, sum) }
    : { min: Math.max(0, sum - split.hp - caps.mp), max: Math.min(caps.mp, sum - split.hp) };
}

/** 合計を保ったまま、HP か MP を動かす。残りは¥になる。 */
export function moveSplit(
  split: ExchangeSplit,
  key: "hp" | "mp",
  value: number,
  caps: SplitCaps,
): ExchangeSplit {
  const clamp = (n: number, { min, max }: { min: number; max: number }) =>
    Math.max(min, Math.min(max, Math.round(n)));
  const sum = total(split);
  const hp = key === "hp" ? clamp(value, splitRange(split, "hp", caps)) : split.hp;
  const rest = { hp, mp: split.mp, gold: sum - hp - split.mp };
  const mp = clamp(key === "mp" ? value : split.mp, splitRange(rest, "mp", caps));
  return { hp, mp, gold: sum - hp - mp };
}
