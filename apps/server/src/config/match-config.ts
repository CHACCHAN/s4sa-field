import type { MatchConfig } from "@s4sa-field/shared";
import type { Env } from "./env";

/** 対戦のルールの数値。実戦と工房の試し打ちで同じものを使う。 */
export function buildMatchConfig(env: Env): MatchConfig {
  return {
    defaultHp: env.GAME_DEFAULT_HP,
    maxHpCap: env.GAME_MAX_HP_CAP,
    defaultMp: env.GAME_DEFAULT_MP,
    maxMpCap: env.GAME_MAX_MP_CAP,
    defaultGold: env.GAME_DEFAULT_GOLD,
    initialHandSize: env.GAME_INITIAL_HAND_SIZE,
    maxHandSize: env.GAME_MAX_HAND_SIZE,
    turnDraw: env.GAME_TURN_DRAW,
    turnIncome: env.GAME_TURN_INCOME,
    engineMaxSteps: env.GAME_ENGINE_MAX_STEPS,
    engineMaxChainDepth: env.GAME_ENGINE_MAX_CHAIN_DEPTH,
  };
}
