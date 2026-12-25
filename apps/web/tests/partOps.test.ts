import { describe, expect, test } from "bun:test";
import {
  createInitialMatchState,
  DEFAULT_MATCH_CONFIG,
  OFFICIAL_CARDS,
  OFFICIAL_REGISTRY,
  step,
  validateEffectGraph,
} from "@s4sa-field/shared";
import { arrange, prepareGraph } from "../src/editor/layout";
import { changeKind } from "../src/editor/NodeParamEditor";
import {
  changeCategory,
  describePart,
  duplicatePart,
  insertPart,
  MAX_DESCRIPTION,
  removePart,
  removeWire,
  updatePart,
} from "../src/editor/partOps";
import { PART_GROUPS, partsFor } from "../src/editor/parts";
import {
  cardDefinitionToDraft,
  createStarterDraft,
  draftToCandidateCard,
  pushHistory,
  redoHistory,
  undoHistory,
} from "../src/editor/types";

const starter = () => {
  const draft = createStarterDraft();
  return { ...draft, effectGraph: prepareGraph(draft.effectGraph, false) };
};
const partOf = (group: string, key: string) => {
  const part = PART_GROUPS.find((g) => g.key === group)?.parts.find((p) => p.key === key);
  if (!part) throw new Error(`${group}/${key}`);
  return part;
};
const here = { x: 400, y: 200 };
const errorsOf = (draft: ReturnType<typeof starter>) =>
  validateEffectGraph(draft.effectGraph).errors ?? [];

describe("部品を足す", () => {
  const all = PART_GROUPS.flatMap((g) =>
    g.parts.map((p) => [`${g.label} / ${p.label}`, p] as const),
  );
  for (const [label, part] of all) {
    // 計算や両方ともなどは、線をつないで初めて使える
    if (["logic.and", "logic.or", "logic.not", "logic.if", "math.op"].includes(part.type)) continue;
    test(`${label} は、足しただけで正しい配線になる`, () => {
      const { draft, nodeId } = insertPart(starter(), part, here);
      expect(draft.effectGraph.nodes.some((n) => n.id === nodeId)).toBe(true);
      expect(errorsOf(draft)).toEqual([]);
    });
  }

  test("演出の手前に入り、説明文にも書き足される", () => {
    const before = starter();
    const { draft, nodeId } = insertPart(before, partOf("gain", "heal"), here);
    const vfx = draft.effectGraph.nodes.find((n) => n.type === "vfx.emit");
    const next = draft.effectGraph.edges.find((e) => e.from === nodeId && e.fromPort === "flow");
    expect(next?.to).toBe(vfx?.id as string);
    expect(draft.description.startsWith(before.description)).toBe(true);
    expect(draft.description).toContain("回復する。");
  });

  test("守る部品は、攻撃を受けたときの流れにつながる", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("guard", "block"), here);
    const wire = draft.effectGraph.edges.find((e) => e.to === nodeId && e.toPort === "flow");
    const start = draft.effectGraph.nodes.find((n) => n.id === wire?.from);
    expect(start?.type === "trigger.on_event" && start.params.event).toBe("defense.resolve");
  });

  test("線の間に割り込める", () => {
    const base = starter();
    const start = base.effectGraph.nodes.find((n) => n.type === "trigger.on_event");
    const wire = base.effectGraph.edges.find((e) => e.from === start?.id);
    const { draft, nodeId } = insertPart(base, partOf("branch", "chance"), here, {
      edgeId: wire?.id,
    });
    const { edges } = draft.effectGraph;
    expect(edges.some((e) => e.from === start?.id && e.to === nodeId)).toBe(true);
    expect(edges.some((e) => e.from === nodeId && e.to === wire?.to)).toBe(true);
    expect(edges.some((e) => e.id === wire?.id)).toBe(false);
    expect(errorsOf(draft)).toEqual([]);
  });

  test("ほかの部品には重ならない", () => {
    let draft = starter();
    for (let i = 0; i < 4; i += 1) draft = insertPart(draft, partOf("attack", "hit"), here).draft;
    const spots = draft.effectGraph.nodes.map((n) => n.position ?? { x: 0, y: 0 });
    for (const [i, a] of spots.entries()) {
      for (const b of spots.slice(i + 1)) {
        expect(Math.abs(a.x - b.x) >= 176 || Math.abs(a.y - b.y) >= 64).toBe(true);
      }
    }
  });
});

describe("部品を直す・消す・写す", () => {
  test("足して消すと、元の流れと説明文に戻る", () => {
    const before = starter();
    const { draft, nodeId } = insertPart(before, partOf("gain", "mp"), here);
    const after = removePart(draft, nodeId);
    const links = (d: typeof before) =>
      d.effectGraph.edges.map((e) => `${e.from}.${e.fromPort}>${e.to}.${e.toPort}`).sort();
    expect(after.description).toBe(before.description);
    expect(links(after)).toEqual(links(before));
    expect(after.effectGraph.nodes.length).toBe(before.effectGraph.nodes.length);
  });

  test("写した部品は、元の部品のあとに同じ相手へ効く", () => {
    const base = starter();
    const hit = base.effectGraph.nodes.find((n) => n.type === "action.deal_damage");
    const { draft, nodeId } = duplicatePart(base, hit?.id as string);
    const { edges } = draft.effectGraph;
    expect(edges.some((e) => e.from === hit?.id && e.to === nodeId)).toBe(true);
    const aims = edges.filter((e) => e.toPort === "target").map((e) => e.from);
    expect(new Set(aims).size).toBe(1);
    expect(errorsOf(draft)).toEqual([]);
  });

  test("数字を変えると、説明文の数字も変わる", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("gain", "gold"), here);
    const node = draft.effectGraph.nodes.find((n) => n.id === nodeId);
    if (node?.type !== "action.resource") throw new Error("gold");
    const next = updatePart(draft, { ...node, params: { ...node.params, amount: 13 } });
    expect(next.description).toContain("¥が13増える。");
    expect(next.description).not.toContain("¥が8増える。");
  });

  test("公式カードの説明文も、数字を合わせられる", () => {
    const card = OFFICIAL_CARDS.find((c) => c.name === "灼熱の短剣");
    if (!card) throw new Error("灼熱の短剣");
    const draft = cardDefinitionToDraft(card);
    const hit = draft.effectGraph.nodes.find((n) => n.type === "action.deal_damage");
    if (hit?.type !== "action.deal_damage") throw new Error("hit");
    const next = updatePart(draft, { ...hit, params: { ...hit.params, amount: 17 } });
    expect(next.description).toContain("17ダメージ");
  });

  test("線だけを切れる", () => {
    const base = starter();
    const [edge] = base.effectGraph.edges;
    const next = removeWire(base, edge?.id as string);
    expect(next.effectGraph.edges.length).toBe(base.effectGraph.edges.length - 1);
    expect(next.effectGraph.nodes).toEqual(base.effectGraph.nodes);
  });

  test("防具に足した部品は、攻撃されたときに働く", () => {
    const boots = OFFICIAL_CARDS.find((card) => card.name === "革の頭巾");
    if (!boots) throw new Error("革の頭巾");
    const base = cardDefinitionToDraft(boots);
    const armor = { ...base, effectGraph: prepareGraph(base.effectGraph, false) };
    for (const part of [partOf("gain", "heal"), partOf("status", "cold")]) {
      const { draft, nodeId } = insertPart(armor, part, here);
      const { nodes, edges } = draft.effectGraph;
      const starts = nodes.filter((node) => node.type === "trigger.on_event");
      expect(starts.map((node) => node.params)).toEqual([{ event: "defense.resolve" }]);
      expect(edges.some((edge) => edge.to === nodeId && edge.toPort === "flow")).toBe(true);
      expect(errorsOf(draft)).toEqual([]);
    }
    const healed = insertPart(armor, partOf("gain", "heal"), here).draft.effectGraph;
    const aims = healed.nodes.flatMap((n) => (n.type === "target.select" ? n.params.mode : []));
    expect(aims).not.toContain("attacker");
    expect(insertPart(armor, partOf("status", "cold"), here).draft.description).toContain(
      "攻撃した人に風邪をつける。",
    );
  });

  test("説明文は、上限を超えるところからは書き足さない", () => {
    let draft = starter();
    let nodeId = "dmg1";
    for (let i = 0; i < 60; i++) ({ draft, nodeId } = duplicatePart(draft, nodeId));
    expect(draft.description.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
  });

  test("流れを組むだけの部品は、説明文に何も足さない", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("branch", "chance"), here);
    const node = draft.effectGraph.nodes.find((n) => n.id === nodeId);
    expect(node && describePart(draft, node)).toBe("");
  });
});

describe("種類ごとに選べる部品", () => {
  const cardNamed = (name: string) => {
    const card = OFFICIAL_CARDS.find((one) => one.name === name);
    if (!card) throw new Error(name);
    return card;
  };
  const base = cardDefinitionToDraft(cardNamed("革の頭巾"));
  const armor = { ...base, effectGraph: prepareGraph(base.effectGraph, false) };

  /** 風邪をひいた b が、a の攻撃をこの防具で受けたあとの、3 人のようす */
  const guardWith = (draft: typeof armor) => {
    const card = { ...draftToCandidateCard(draft), id: "custom" };
    const club = cardNamed("青銅の棍棒");
    const registry = { ...OFFICIAL_REGISTRY, cards: { ...OFFICIAL_REGISTRY.cards, custom: card } };
    const state = createInitialMatchState({
      matchId: "test",
      seed: 7,
      config: DEFAULT_MATCH_CONFIG,
      registry,
      players: ["a", "b", "c"].map((id) => ({ id, name: id })),
    });
    for (const player of state.players) {
      const hand = { a: [club.id, base.id], b: ["custom"] }[player.id] ?? [base.id];
      Object.assign(player, { hp: 30, hand: hand.map((id) => ({ id })) });
      if (player.id === "b") player.statuses = [{ statusId: "cold", remainingTurns: null }];
    }
    const { nextState } = step(
      state,
      { type: "play_card", playerId: "a", cardIndex: 0, targetPlayerId: "b" },
      registry,
    );
    const guard = { type: "defend", playerId: "b", cardIndexes: [0] } as const;
    return step(nextState, guard, registry).nextState.players.map(
      ({ hp, mp, gold, hand, statuses }) => ({ hp, mp, gold, hand: hand.length, statuses }),
    );
  };

  // 流れを組むだけの部品は、それだけでは何も起こさない
  for (const group of PART_GROUPS.filter(({ key }) => key !== "branch" && key !== "wire")) {
    for (const part of partsFor(group, "armor")) {
      test(`防具に付けた「${group.label} / ${part.label}」は、攻撃を受けたときに働く`, () => {
        const { draft } = insertPart(armor, part, here);
        expect(guardWith(draft)).not.toEqual(guardWith(armor));
      });
    }
  }

  test("重ねるは武器でだけ、一撃必殺は防具のほかで選べる", () => {
    const choicesOf = (key: string) =>
      (["weapon", "armor", "miracle", "item"] as const).filter((category) =>
        PART_GROUPS.some((group) => partsFor(group, category).includes(partOf("attack", key))),
      );
    expect(choicesOf("hit")).toEqual(["weapon", "armor", "miracle", "item"]);
    expect(choicesOf("plus")).toEqual(["weapon"]);
    expect(choicesOf("defeat")).toEqual(["weapon", "miracle", "item"]);
  });

  test("重ねるを付けてから種類を変えると、説明文も変わり、武器に戻すと元どおりになる", () => {
    const { draft } = insertPart(starter(), partOf("attack", "plus"), here);
    expect(draft.description).toBe(
      "火の8ダメージを与える。武器に重ねると、火の4ダメージが増える。",
    );
    const miracle = changeCategory(draft, "miracle");
    expect(miracle.description).toBe("火の8ダメージを与える。火の4ダメージを与える。");
    expect(draftToCandidateCard(miracle)).toMatchObject({ isPlus: false, attack: 12 });
    expect(changeCategory(miracle, "weapon")).toEqual(draft);
  });
});

describe("並べ方", () => {
  for (const vertical of [true, false]) {
    test(`公式カードはどれも重ならずに並ぶ（${vertical ? "縦" : "横"}）`, () => {
      for (const card of OFFICIAL_CARDS) {
        const spots = arrange(card.effectGraph, vertical).nodes.map((n) => n.position);
        expect(new Set(spots.map((p) => `${p?.x},${p?.y}`)).size).toBe(spots.length);
      }
    });
  }
});

test("保存したあとに戻しても、同じカードのまま中身だけが戻る", () => {
  const first = createStarterDraft();
  const edited = pushHistory({ past: [], present: first, future: [] }, { ...first, price: 20 });
  const saved = { persistedId: "c1", graphId: "g1", revision: 1, status: "published" } as const;
  const undone = undoHistory({ ...edited, present: { ...edited.present, ...saved } });
  expect(undone.present).toMatchObject({ ...saved, price: first.price });
  expect(redoHistory(undone).present).toMatchObject({ ...saved, price: 20 });
});

test("量と割合を切り替えると、同じくらいの大きさに直る", () => {
  expect(changeKind({ amount: 8, kind: "flat" }, "percent")).toEqual({
    kind: "percent",
    amount: 0.2,
  });
  expect(changeKind({ amount: 0.2, kind: "percent" }, "flat")).toEqual({ kind: "flat", amount: 8 });
  expect(changeKind({ amount: 8, kind: "flat" }, "pierce")).toEqual({ kind: "pierce" });
});
