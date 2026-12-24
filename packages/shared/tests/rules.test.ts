import { describe, expect, test } from "bun:test";
import {
  canCombineGuards,
  canCombineWeapons,
  canGuardAgainst,
  chooseBlocks,
  combineElements,
  type Element,
} from "../src";
import { cardOf } from "./helpers";

describe("属性", () => {
  test("火と水、木と土は、おたがいを防ぐ", () => {
    const pairs: Array<[Element, Element]> = [
      ["fire", "water"],
      ["water", "fire"],
      ["wood", "earth"],
      ["earth", "wood"],
    ];
    for (const [attack, guard] of pairs) {
      expect(canGuardAgainst(attack, guard)).toBe(true);
      expect(canGuardAgainst(attack, "light")).toBe(true);
      expect(canGuardAgainst(attack, attack)).toBe(false);
      expect(canGuardAgainst(attack, "none")).toBe(false);
    }
  });

  test("無と闇はどの防具でも防げ、光はどの防具でも防げない", () => {
    for (const guard of ["none", "fire", "water", "wood", "earth", "light", "dark"] as const) {
      expect(canGuardAgainst("none", guard)).toBe(true);
      expect(canGuardAgainst("dark", guard)).toBe(true);
      expect(canGuardAgainst("light", guard)).toBe(false);
    }
  });

  test("違う属性を重ねると無属性になり、光は火・水・木・土に合わせられる", () => {
    const of = (...elements: Element[]) =>
      combineElements(elements.map((element) => ({ element })));
    expect(of("fire", "fire")).toBe("fire");
    expect(of("fire", "none")).toBe("none");
    expect(of("fire", "water")).toBe("none");
    expect(of("light", "fire")).toBe("fire");
    expect(of("light", "light")).toBe("light");
    expect(of("light", "none")).toBe("none");
    expect(of("light", "dark")).toBe("none");
  });
});

describe("組み合わせ", () => {
  const cards = (...names: string[]) => names.map(cardOf);

  test("ふつうの武器は1枚まで、＋攻は何枚でも重ねられる", () => {
    expect(canCombineWeapons(cards("鉄の剣", "磨き砥石", "戦の太鼓", "炎熱の槍"))).toBe(true);
    expect(canCombineWeapons(cards("磨き砥石", "戦の太鼓"))).toBe(true);
    expect(canCombineWeapons(cards("鉄の剣", "青銅の戦棍"))).toBe(false);
    expect(canCombineWeapons(cards("矢の雨", "磨き砥石"))).toBe(false);
    expect(canCombineWeapons(cards("紅蓮の火球", "磨き砥石"))).toBe(false);
  });

  test("守は何枚でも足せるが、特別な防具は1枚で使う", () => {
    expect(canCombineGuards(cards("革の頭巾", "鋼の板金鎧", "古樹の盾"))).toBe(true);
    expect(canCombineGuards(cards("鏡面の反射盾"))).toBe(true);
    expect(canCombineGuards(cards("鏡面の反射盾", "革の頭巾"))).toBe(false);
  });

  test("おすすめの守は、無駄なく防ぎきる組になる", () => {
    const guards = [3, 5, 8, 4].map((guard) => ({ card: { guard } }));
    const total = (damage: number, limit = 9) =>
      chooseBlocks(guards, damage, limit).map(({ card }) => card.guard);
    expect(total(7)).toEqual([3, 4]);
    expect(total(9)).toEqual([5, 4]);
    expect(total(8)).toEqual([8]);
    expect(total(99)).toEqual([3, 5, 8, 4]);
    expect(total(12, 1)).toEqual([8]);
    expect(total(0)).toEqual([]);
  });
});
