import { describe, expect, test } from "bun:test";
import { type Element, OFFICIAL_CARDS } from "@s4sa-field/shared";
import {
  damageAfter,
  describeGuards,
  type HandPick,
  type HandScene,
  suggestGuards,
  togglePick,
  usabilityOf,
} from "../src/battle/hand";
import { moveSplit, splitRange } from "../src/battle/split";
import { guardHint } from "../src/battle/stage";

const handOf = (...names: string[]): HandPick[] =>
  names.map((name, index) => {
    const card = OFFICIAL_CARDS.find((c) => c.name === name);
    if (!card) throw new Error(`${name} がありません`);
    return { index, card };
  });
const action = (hand: HandPick[], mp = 10): HandScene => ({
  phase: "action",
  mp,
  targets: Object.fromEntries(hand.map(({ index }) => [index, ["cpu"]])),
});
const attackOf = (element: Element, baseDamage: number) => ({
  element,
  baseDamage,
  unblockable: false,
  instantDefeat: false,
});
const namesOf = (picks: readonly HandPick[]) => picks.map(({ card }) => card.name);

/** 名前の順に手札を押していったあと、選ばれているカード */
function press(hand: HandPick[], scene: HandScene, ...names: string[]) {
  return namesOf(
    names.reduce<HandPick[]>((picks, name) => {
      const slot = hand.find(({ card }) => card.name === name);
      if (!slot) throw new Error(name);
      return togglePick(picks, slot, scene);
    }, []),
  );
}

describe("自分の番の選び方", () => {
  const hand = handOf(
    "鉄の剣",
    "大地の槌",
    "吹き矢",
    "クロスボウ",
    "革の頭巾",
    "鋼の板金鎧",
    "売る",
    "紅蓮の火球",
  );

  test("＋攻は重なり、ふつうの武器や別の種類を押すと選び直す", () => {
    const scene = action(hand);
    expect(press(hand, scene, "鉄の剣", "吹き矢", "クロスボウ")).toHaveLength(3);
    expect(press(hand, scene, "鉄の剣", "大地の槌")).toEqual(["大地の槌"]);
    expect(press(hand, scene, "鉄の剣", "紅蓮の火球")).toEqual(["紅蓮の火球"]);
    expect(press(hand, scene, "鉄の剣", "吹き矢", "鉄の剣")).toEqual(["吹き矢"]);
    expect(press(hand, scene, "革の頭巾", "鋼の板金鎧")).toEqual(["革の頭巾", "鋼の板金鎧"]);
    expect(press(hand, scene, "革の頭巾", "鉄の剣")).toEqual(["鉄の剣"]);
  });

  test("「売る」のあとに押したカードは売り物になり、押し直すと替わる", () => {
    const scene = action(hand);
    expect(press(hand, scene, "売る", "革の頭巾")).toEqual(["売る", "革の頭巾"]);
    expect(press(hand, scene, "売る", "革の頭巾", "鉄の剣")).toEqual(["売る", "鉄の剣"]);
    expect(press(hand, scene, "売る", "革の頭巾", "売る")).toEqual([]);
  });

  test("防具は控えめに、MPの足りない奇跡は理由つきで見せる", () => {
    const [sword, , , , helm, , sell, spark] = hand as Required<HandPick[]>;
    if (!sword || !helm || !spark || !sell) throw new Error("手札が足りません");
    expect(usabilityOf(sword, action(hand), []).use).toBe("main");
    expect(usabilityOf(helm, action(hand), []).use).toBe("spare");
    expect(usabilityOf(spark, action(hand, 2), [])).toMatchObject({ use: null, reason: "MP不足" });
    expect(usabilityOf(spark, action(hand, 2), [sell]).use).toBe("main");
    expect(usabilityOf({ ...spark, kept: true }, action(hand), [sell]).use).toBeNull();
  });
});

test("使えない札も、押せば理由が読める", () => {
  const [sword, helm, fort] = handOf("鉄の剣", "革の頭巾", "鉄壁の聖砦") as Required<HandPick[]>;
  if (!sword || !helm || !fort) throw new Error("手札が足りません");
  const struck: HandScene = {
    phase: "defense",
    mp: 10,
    attack: attackOf("fire", 5),
    onlyOne: false,
  };
  expect(usabilityOf(sword, struck, []).why).toContain("自分の番に");
  expect(usabilityOf(helm, struck, []).why).toContain("防げません");
  expect(usabilityOf(fort, action([fort]), []).why).toContain("攻撃されたときに");
  expect(usabilityOf(fort, { ...struck, attack: attackOf("wood", 5) }, []).use).toBe("main");
});

describe("防ぎ方のおすすめ", () => {
  const suggest = (names: string[], element: Element, damage: number, onlyOne = false) =>
    namesOf(suggestGuards(handOf(...names), attackOf(element, damage), onlyOne));

  test("属性の合う防具から、無駄なく防げる組を選ぶ", () => {
    expect(suggest(["革の頭巾", "鉄の鎖帷子", "鋼の板金鎧"], "none", 8)).toEqual(["鋼の板金鎧"]);
    expect(suggest(["革の頭巾", "海流のブーツ", "紅蓮の羽織"], "fire", 9)).toEqual([
      "海流のブーツ",
    ]);
    expect(suggest(["革の頭巾", "鉄の鎖帷子"], "none", 8, true)).toEqual(["鉄の鎖帷子"]);
  });

  test("攻めにも使える武器は、防具だけでは足りないときに足す", () => {
    expect(suggest(["剣と盾", "鋼の板金鎧"], "none", 6)).toEqual(["鋼の板金鎧"]);
    expect(suggest(["剣と盾", "革の頭巾"], "none", 9)).toEqual(["剣と盾", "革の頭巾"]);
  });

  test("守で助からないときだけ、特別な防具をすすめる", () => {
    expect(suggest(["革の頭巾", "鏡面の反射盾"], "light", 4)).toEqual(["鏡面の反射盾"]);
    expect(suggest(["革の頭巾", "鏡面の反射盾"], "dark", 3)).toEqual(["革の頭巾"]);
    expect(suggest(["革の頭巾", "鏡面の反射盾"], "dark", 9)).toEqual(["鏡面の反射盾"]);
    expect(suggest(["革の頭巾"], "dark", 9)).toEqual([]);
    expect(suggest(["革の頭巾", "鏡面の反射盾"], "none", 6)).toEqual(["革の頭巾"]);
  });

  test("何で防げるかを、属性ごとに言葉で示す", () => {
    expect(guardHint(attackOf("fire", 9))).toBe("水か光の防具で防げます。");
    expect(guardHint(attackOf("wood", 9))).toBe("土か光の防具で防げます。");
    expect(guardHint(attackOf("none", 9))).toBe("どの防具でも防げます。");
    expect(guardHint(attackOf("light", 9))).toBe("光は、守では防げません。");
    expect(guardHint(attackOf("dark", 3))).toContain("少しでも通ると倒れます。");
  });

  test("受けるダメージを先に見せる", () => {
    const cards = handOf("革の頭巾", "鉄の鎖帷子").map(({ card }) => card);
    expect(damageAfter(cards, 11)).toBe(3);
    expect(damageAfter(cards, 5)).toBe(0);
    expect(damageAfter([], 5)).toBe(5);
  });

  test("重ねた守は、合わせていくつ減らせるかを伝える", () => {
    const cards = handOf("革の頭巾", "鋼の板金鎧").map(({ card }) => card);
    const total = 50 - (damageAfter(cards, 50) ?? 0);
    expect(describeGuards(cards)).toBe(`合わせてダメージを${total}減らす。`);
    expect(describeGuards(cards.slice(0, 1))).toBe(cards[0]?.description as string);
  });
});

describe("両替の分け方", () => {
  const caps = { hp: 99, mp: 99 };

  test("どう動かしても、合計は変わらず、範囲をはみ出さない", () => {
    for (const start of [
      { hp: 40, mp: 10, gold: 20 },
      { hp: 1, mp: 0, gold: 0 },
      { hp: 99, mp: 99, gold: 99 },
      { hp: 5, mp: 99, gold: 80 },
    ]) {
      const sum = start.hp + start.mp + start.gold;
      for (const key of ["hp", "mp"] as const) {
        for (let value = -5; value <= 120; value += 1) {
          const next = moveSplit(start, key, value, caps);
          expect(next.hp + next.mp + next.gold).toBe(sum);
          expect(next.hp).toBeGreaterThanOrEqual(1);
          expect(Math.min(next.mp, next.gold)).toBeGreaterThanOrEqual(0);
          expect(Math.max(next.hp, next.mp, next.gold)).toBeLessThanOrEqual(99);
        }
      }
    }
  });

  test("MPを動かしてもHPは変わらない", () => {
    const start = { hp: 40, mp: 10, gold: 20 };
    expect(splitRange(start, "mp", caps)).toEqual({ min: 0, max: 30 });
    expect(moveSplit(start, "mp", 25, caps)).toEqual({ hp: 40, mp: 25, gold: 5 });
    expect(moveSplit(start, "hp", 60, caps)).toEqual({ hp: 60, mp: 10, gold: 0 });
    expect(moveSplit(start, "hp", 65, caps)).toEqual({ hp: 65, mp: 5, gold: 0 });
  });
});
