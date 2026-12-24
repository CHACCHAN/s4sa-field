import { describe, expect, test } from "bun:test";
import { type BattleEvent, OFFICIAL_CARDS } from "@s4sa-field/shared";
import { headlineOf } from "../src/battle/headline";
import { cardGist, compareInHand } from "../src/cards/gist";

const gistOf = (name: string) => {
  const card = OFFICIAL_CARDS.find((c) => c.name === name);
  if (!card) throw new Error(`${name} がありません`);
  const { label, value } = cardGist(card);
  return value ? `${label} ${value}` : label;
};

describe("カードのひとこと表示", () => {
  test.each([
    ["鉄の剣", "攻撃 6"],
    ["呪いの戦斧", "攻撃 16"],
    ["日蝕ノヴァ", "攻撃 5〜36"],
    ["昇天弓", "即死 15%"],
    ["鉄の鎧", "防御 8"],
    ["岩盤の盾", "防御 50%"],
    ["光の結界", "防御 4+"],
    ["鏡の羽衣", "反射"],
    ["弾きの円盾", "無効"],
    ["闇の帳", "無効 70%"],
    ["癒しの雨", "回復 14"],
    ["魔力水", "MP +8"],
    ["金貨袋", "お金 +12"],
    ["偵察の巻物", "引く 2枚"],
    ["隠密の煙幕", "隠密"],
  ])("%s は「%s」", (name, expected) => {
    expect(gistOf(name)).toBe(expected);
  });

  test("どの標準カードも、カードの幅に収まる長さになる", () => {
    for (const card of OFFICIAL_CARDS) {
      const { label, value = "" } = cardGist(card);
      expect(label.length + value.length).toBeLessThanOrEqual(8);
    }
  });
});

describe("盤面の1行", () => {
  const players = [
    { id: "me", name: "ゲスト" },
    { id: "you", name: "ゲスト" },
    { id: "cpu", name: "ベアトリーチェ" },
  ];
  const of = (event: Partial<BattleEvent> & Pick<BattleEvent, "type" | "message">) =>
    headlineOf({ seq: 1, turn: 2, ...event }, players, "me");

  test("ターン番号と補足のかっこを省く", () => {
    expect(
      of({ type: "turn.started", actorId: "cpu", message: "ターン 2: ベアトリーチェの手番" }),
    ).toBe("ベアトリーチェの番");
    expect(
      of({
        type: "status.applied",
        targetId: "cpu",
        message: "ベアトリーチェに「隠密」（2ターン）が付与された",
      }),
    ).toBe("ベアトリーチェに「隠密」が付与された");
  });

  test("自分は「あなた」、同じ名前の相手は「相手」と呼び分ける", () => {
    const message = "ゲストは6ダメージを受けた（残りHP: 34）";
    const hit = { type: "damage.applied", message } as const;
    expect(of({ ...hit, actorId: "you", targetId: "me" })).toBe("あなたは6ダメージを受けた");
    expect(of({ ...hit, actorId: "me", targetId: "you" })).toBe("相手は6ダメージを受けた");
  });
});

test("手札は攻める札、守る札、その他の順で、数字の小さい順に並ぶ", () => {
  const names = ["回復薬", "鉄の鎧", "大地の槌", "鏡の羽衣", "鉄の剣", "木の盾"];
  const hand = names.flatMap((name) => OFFICIAL_CARDS.filter((c) => c.name === name));
  const sorted = [...hand].sort(compareInHand).map((c) => c.name);
  expect(sorted).toEqual(["鉄の剣", "大地の槌", "木の盾", "鉄の鎧", "鏡の羽衣", "回復薬"]);
});
