import type { MatchConfig } from "./types";

/** 環境変数で上書きされない場合の、対戦の数値（docs/02 §1 と一致）。 */
export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  defaultHp: 40,
  maxHpCap: 99,
  defaultMp: 10,
  maxMpCap: 99,
  defaultGold: 20,
  initialHandSize: 9,
  maxHandSize: 12,
  doomRound: 20,
  engineMaxSteps: 64,
  engineMaxChainDepth: 8,
};
