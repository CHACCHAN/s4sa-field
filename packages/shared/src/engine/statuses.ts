import type { ActiveStatus, PlayerState } from "./types";

/** 病の進み方。病にかかった人がまた病を受けると、1 つ先へ進む */
export const DISEASE_STAGES = ["cold", "fever", "hell", "heaven"] as const;
export type DiseaseId = (typeof DISEASE_STAGES)[number];

/** 自分の番の終わりに動く HP */
export const DISEASE_HP: Record<DiseaseId, number> = { cold: -1, fever: -2, hell: -5, heaven: 5 };

/** 番の終わりごとに、病がひとりでに進む確率 */
export const DISEASE_WORSEN_RATE = 0.05;

export const TROUBLES = ["fog", "flash", "dream", "gloom"] as const;
export const BLESSINGS = ["taunt", "stealth", "split"] as const;
export type BlessingId = (typeof BLESSINGS)[number];

/** 加護が続く長さ（自分の番が来る回数）。カードで決めていないときの値 */
export const DEFAULT_BLESSING_TURNS = 2;

/** 以前の版でつくられたカードが使っている、いまは無い状態の読み替え */
const RENAMED: Record<string, string> = {
  poison: "cold",
  hell_disease: "hell",
  taunt_redirect: "taunt",
  stealth_untargetable: "stealth",
  damage_split: "split",
};

export function currentStatusId(statusId: string): string {
  return RENAMED[statusId] ?? statusId;
}

export function isDisease(statusId: string): statusId is DiseaseId {
  return (DISEASE_STAGES as readonly string[]).includes(statusId);
}

export function isBlessing(statusId: string): statusId is BlessingId {
  return (BLESSINGS as readonly string[]).includes(statusId);
}

export function hasStatus(player: Pick<PlayerState, "statuses">, statusId: string): boolean {
  return player.statuses.some((status) => status.statusId === statusId);
}

export function diseaseOf(player: Pick<PlayerState, "statuses">): DiseaseId | null {
  for (const { statusId } of player.statuses) if (isDisease(statusId)) return statusId;
  return null;
}

/** 次の段階。天国病の先は無い（昇天する） */
export function nextDisease(stage: DiseaseId): DiseaseId | null {
  return DISEASE_STAGES[DISEASE_STAGES.indexOf(stage) + 1] ?? null;
}

export function withoutStatus(statuses: readonly ActiveStatus[], statusId: string): ActiveStatus[] {
  return statuses.filter((status) => status.statusId !== statusId);
}
