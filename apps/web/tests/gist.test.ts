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
  const { also, ...gist } = cardGist(cardOf(name));
  return (also ? [gist, also] : [gist])
    .map(({ label, value }) => (value ? `${label} ${value}` : label))
    .join("・");
};

describe("カードのひとこと表示", () => {
  test.each([
    ["鉄の剣", "攻 8"],
    ["邪神の大剣", "攻 18"],
    ["吹き矢", "＋攻 3"],
    ["矢の雨", "全員 6"],
    ["剣と盾", "攻 8・守 6"],
    ["鏡の剣", "攻 6・返"],
    ["鉄壁の聖砦", "守 9"],
    ["紅蓮の火球", "攻 4"],
    ["日蝕ノヴァ", "攻 36"],
    ["熾天使の弓", "即死 15%"],
    ["鋼の板金鎧", "守 8"],
    ["聖光の鏡盾", "守 4"],
    ["鏡面の反射盾", "はね返す"],
    ["万象の守護結界", "弾く"],
    ["常闇のマント", "無効 70%"],
    ["癒しの霊泉", "回復 10"],
    ["薫香の霊花", "MP +10"],
    ["黄金の法螺貝", "¥ +12"],
    ["占いの札", "手札 +2"],
    ["浄化の聖石鹸", "治す"],
    ["疫病の風", "風邪"],
    ["蜃気楼の幻影", "隠密"],
    ["両替", "両替"],
  ])("%s は「%s」", (name, expected) => {
    expect(gistOf(name)).toBe(expected);
  });

  test("割合で効くカードは、％で出す", () => {
    const withRate = (name: string, type: string) => {
      const card = cardOf(name);
      const nodes = card.effectGraph.nodes.map((node) =>
        node.type === type
          ? { ...node, params: { ...node.params, kind: "percent", amount: 0.5 } }
          : node,
      );
      return { ...card, attack: 0, effectGraph: { ...card.effectGraph, nodes } } as typeof card;
    };
    expect(cardGist(withRate("癒しの霊泉", "action.heal"))).toEqual({
      label: "回復",
      value: "50%",
    });
    expect(cardGist(withRate("鉄の剣", "action.deal_damage"))).toMatchObject({
      label: "攻",
      value: "50%",
    });
  });

  test("即死の確率は、ほかの運だめしに左右されない", () => {
    const { effectGraph: graph, ...card } = cardOf("熾天使の弓");
    const other = { id: "other", type: "cond.chance", params: { probability: 0.5 } } as const;
    const wire = { from: graph.nodes[0]?.id ?? "", fromPort: "flow", to: "other", toPort: "flow" };
    const effectGraph = {
      ...graph,
      nodes: [other, ...graph.nodes],
      edges: [...graph.edges, wire],
    };
    expect(cardGist({ ...card, effectGraph })).toEqual({ label: "即死", value: "15%" });
  });

  test("どの標準カードも、カードの幅に収まる長さになる", () => {
    for (const card of OFFICIAL_CARDS) {
      const { label, value = "", also } = cardGist(card);
      const { label: second = "", value: amount = "" } = also ?? {};
      expect((label + value + second + amount).length).toBeLessThanOrEqual(7);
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
    expect(
      of({
        type: "trade.sold",
        actorId: "cpu",
        targetId: "me",
        message: "天秤の賢者は「革の頭巾」を¥3でゲストに売りつけた！",
      }),
    ).toBe("天秤の賢者は「革の頭巾」を¥3であなたに売りつけた！");
  });
});

test("手札は攻める札、重ねる札、守る札、その他の順で、数字の小さい順に並ぶ", () => {
  const names = [
    "売る",
    "生命の聖水瓶",
    "鋼の板金鎧",
    "紅蓮の火球",
    "大地の槌",
    "鏡面の反射盾",
    "吹き矢",
    "鉄の剣",
    "革の頭巾",
  ];
  expect(
    names
      .map(cardOf)
      .sort(compareInHand)
      .map((c) => c.name),
  ).toEqual([
    "鉄の剣",
    "大地の槌",
    "吹き矢",
    "革の頭巾",
    "鋼の板金鎧",
    "鏡面の反射盾",
    "紅蓮の火球",
    "生命の聖水瓶",
    "売る",
  ]);
});
