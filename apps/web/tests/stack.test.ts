import { expect, test } from "bun:test";
import { OFFICIAL_REGISTRY } from "@s4sa-field/shared";
import { type HandPick, stackDamage, togglePick } from "../src/battle/stack";

const hand = [
  "card_iron_sword",
  "card_terra_hammer",
  "card_dawn_halberd",
  "card_flare_storm",
  "card_iron_armor",
  "card_wooden_shield",
].flatMap((id, index): HandPick[] => {
  const card = OFFICIAL_REGISTRY.cards[id];
  return card ? [{ index, card }] : [];
});
const press = (order: number[], phase: "action" | "defense", mp = 10) =>
  order
    .reduce<HandPick[]>((picks, i) => {
      const pressed = hand[i];
      return pressed ? togglePick(picks, pressed, { mp, gold: 20 }, phase) : picks;
    }, [])
    .map((pick) => pick.index);

test("武器を続けて押すと重なり、もう一度押すと外れる", () => {
  expect(press([0, 1], "action")).toEqual([0, 1]);
  expect(press([0, 1, 0], "action")).toEqual([1]);
});

test("重ねられない札や払えない札を押すと、選び直しになる", () => {
  expect(press([0, 3], "action")).toEqual([3]);
  expect(press([1, 2], "action", 5)).toEqual([2]);
});

test("防ぐときは防具が重なる", () => {
  expect(press([4, 5], "defense")).toEqual([4, 5]);
});

test("攻撃の合計を出す", () => {
  expect(stackDamage(hand.slice(0, 2).map((pick) => pick.card))).toBe(19);
});
