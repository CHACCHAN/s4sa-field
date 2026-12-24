import { describe, expect, test } from "bun:test";
import { createInitialMatchState, decideCpuCommand, type MatchState, step } from "../src/engine";
import { createOfficialRegistry } from "../src/presets";

const registry = createOfficialRegistry();

function duel(mine: string[], theirs: string[] = []): MatchState {
  const state = createInitialMatchState({
    matchId: "stack",
    seed: 1,
    players: [
      { id: "a", name: "A" },
      { id: "b", name: "B", isCpu: true, cpuProfile: "tactical" },
    ],
    config: {
      defaultHp: 40,
      maxHpCap: 99,
      defaultMp: 10,
      maxMpCap: 99,
      defaultGold: 20,
      initialHandSize: 6,
      maxHandSize: 9,
      turnDraw: 0,
      turnIncome: 0,
      engineMaxSteps: 64,
      engineMaxChainDepth: 8,
    },
    registry,
  });
  for (const [i, hand] of [mine, theirs].entries()) {
    const player = state.players[i];
    if (player) player.hand = [...hand];
  }
  return state;
}

const attack = (state: MatchState, cardIndex: number, ...extraCardIndexes: number[]) =>
  step(
    state,
    { type: "play_card", playerId: "a", cardIndex, extraCardIndexes, targetPlayerId: "b" },
    registry,
  );
const defend = (state: MatchState, cardIndex: number, ...extraCardIndexes: number[]) =>
  step(state, { type: "defend", playerId: "b", cardIndex, extraCardIndexes }, registry);

describe("重ね出し", () => {
  test("武器を重ねると、ダメージと費用が合計され、出した札だけが手札を離れる", () => {
    const { nextState, events } = attack(
      duel(["card_terra_hammer", "card_potion", "card_iron_sword"]),
      2,
      0,
    );
    expect(nextState.pendingAttack).toMatchObject({
      baseDamage: 19,
      element: "earth",
      sourceCardId: "card_iron_sword",
      extraCardIds: ["card_terra_hammer"],
    });
    expect(nextState.players[0]).toMatchObject({ mp: 6, gold: 17, hand: ["card_potion"] });
    expect(events.filter((e) => e.type === "action.declared").map((e) => e.reason)).toEqual([
      undefined,
      "stack",
    ]);
  });

  test("違う属性が混ざると無属性になる", () => {
    const { nextState } = attack(duel(["card_terra_hammer", "card_dawn_halberd"]), 0, 1);
    expect(nextState.pendingAttack).toMatchObject({ element: "none", baseDamage: 28 });
  });

  test("貫通は、全部が貫通のときだけ残る", () => {
    const mixed = attack(
      duel(["card_holy_rapier", "card_iron_sword"], ["card_wooden_shield"]),
      0,
      1,
    );
    expect(defend(mixed.nextState, 0).nextState.players[1]?.hp).toBe(30);
    const pure = attack(duel(["card_holy_rapier", "card_frost_bow"], ["card_wooden_shield"]), 0, 1);
    expect(defend(pure.nextState, 0).nextState.players[1]?.hp).toBe(24);
  });

  test("防具を重ねると、軽減が合わさる", () => {
    const hit = attack(
      duel(
        ["card_dawn_halberd", "card_iron_sword"],
        ["card_earth_aegis", "card_wooden_shield", "card_potion"],
      ),
      0,
      1,
    ).nextState;
    const { nextState } = defend(hit, 0, 1);
    // (21 - 5) の半分
    expect(nextState.players[1]).toMatchObject({ hp: 32, hand: ["card_potion"] });
  });

  test("重ねられない組み合わせ、4枚以上、同じ札の二重指定、費用不足は断る", () => {
    const sword = "card_iron_sword";
    expect(() => attack(duel([sword, "card_flare_storm"]), 0, 1)).toThrow();
    expect(() => attack(duel([sword, "card_wooden_shield"]), 0, 1)).toThrow();
    expect(() => attack(duel([sword, sword, sword, sword]), 0, 1, 2, 3)).toThrow();
    expect(() => attack(duel([sword, sword]), 0, 0)).toThrow();
    expect(() =>
      attack(duel(["card_cursed_axe", "card_terra_hammer", "card_blaze_spear"]), 0, 1, 2),
    ).toThrow();
  });

  test("コンピュータは、倒されそうなときに防具を重ねる", () => {
    const start = duel(
      ["card_dawn_halberd", "card_iron_sword"],
      ["card_wooden_shield", "card_iron_armor"],
    );
    const b = start.players[1];
    if (b) b.hp = 10;
    const hit = attack(start, 0, 1).nextState;
    const { nextState } = step(hit, decideCpuCommand(hit, "b", registry), registry);
    expect(nextState.players[1]).toMatchObject({ hp: 2, hand: [] });
  });
});
