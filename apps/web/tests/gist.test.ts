import { describe, expect, test } from "bun:test";
import { type BattleEvent, OFFICIAL_CARDS } from "@s4sa-field/shared";
import { headlineOf } from "../src/battle/headline";
import { cardGist, compareInHand } from "../src/cards/gist";

const cardOf = (name: string) => {
  const card = OFFICIAL_CARDS.find((c) => c.name === name);
  if (!card) throw new Error(`${name} がありません`);
  return card;
};
const gistOf = (name: string) => {
  const { label, value } = cardGist(cardOf(name));
  return value ? `${label} ${value}` : label;
};

describe("カードのひとこと表示", () => {
  test.each([
    ["鉄の剣", "攻 8"],
    ["呪いの戦斧", "攻 18"],
    ["磨き砥石", "＋攻 3"],
    ["矢の雨", "全員 6"],
    ["火花", "攻 4"],
    ["日蝕ノヴァ", "攻 36"],
    ["昇天弓", "即死 15%"],
    ["鉄の鎧", "守 8"],
    ["光の結界", "守 4"],
    ["鏡の羽衣", "はね返す"],
    ["弾きの円盾", "弾く"],
    ["闇の帳", "無効 70%"],
    ["癒しの雨", "回復 10"],
    ["魔力水", "MP +10"],
    ["金貨袋", "¥ +12"],
    ["偵察の巻物", "手札 +2"],
    ["万能薬", "治す"],
    ["冬の吐息", "風邪"],
    ["隠密の煙幕", "隠密"],
    ["両替", "両替"],
  ])("%s は「%s」", (name, expected) => {
    expect(gistOf(name)).toBe(expected);
  });

  test("どの標準カードも、カードの幅に収まる長さになる", () => {
    for (const card of OFFICIAL_CARDS) {
      const { label, value = "" } = cardGist(card);
      expect(label.length + value.length).toBeLessThanOrEqual(7);
    }
  });
});

describe("盤面の1行", () => {
  const players = [
    { id: "me", name: "ゲスト" },
    { id: "you", name: "ゲスト" },
    { id: "cpu", name: "天秤の賢者" },
  ];
  const of = (event: Partial<BattleEvent> & Pick<BattleEvent, "type" | "message">) =>
    headlineOf({ seq: 1, turn: 2, ...event }, players, "me");

  test("補足のかっこを省く", () => {
    expect(
      of({
        type: "action.exchanged",
        actorId: "cpu",
        message: "天秤の賢者は両替した（HP50・MP5・¥5）",
      }),
    ).toBe("天秤の賢者は両替した");
  });

  test("自分は「あなた」、同じ名前の相手は「相手」と呼び分ける", () => {
    const hit = { type: "damage.applied", message: "ゲストは6ダメージを受けた" } as const;
    expect(of({ ...hit, actorId: "you", targetId: "me" })).toBe("あなたは6ダメージを受けた");
    expect(of({ ...hit, actorId: "me", targetId: "you" })).toBe("相手は6ダメージを受けた");
  });
});

test("手札は攻める札、重ねる札、守る札、その他の順で、数字の小さい順に並ぶ", () => {
  const names = [
    "売る",
    "回復薬",
    "鉄の鎧",
    "火花",
    "大地の槌",
    "鏡の羽衣",
    "磨き砥石",
    "鉄の剣",
    "革の兜",
  ];
  expect(
    names
      .map(cardOf)
      .sort(compareInHand)
      .map((c) => c.name),
  ).toEqual([
    "鉄の剣",
    "大地の槌",
    "磨き砥石",
    "革の兜",
    "鉄の鎧",
    "鏡の羽衣",
    "火花",
    "回復薬",
    "売る",
  ]);
});
