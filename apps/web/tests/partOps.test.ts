import { describe, expect, test } from "bun:test";
import {
  canUseOnTurn,
  chancesOf,
  createInitialMatchState,
  DEFAULT_BALANCE_CONFIG,
  DEFAULT_MATCH_CONFIG,
  evaluateCardBalance,
  isGuard,
  nextInt,
  OFFICIAL_CARDS,
  OFFICIAL_REGISTRY,
  step,
  type TargetSelectMode,
  validateEffectGraph,
} from "@s4sa-field/shared";
import { adviceOf } from "../src/editor/advice";
import { arrange, prepareGraph } from "../src/editor/layout";
import { changeKind } from "../src/editor/NodeParamEditor";
import {
  applyFix,
  changeCategory,
  describePart,
  duplicatePart,
  insertPart,
  MAX_DESCRIPTION,
  removePart,
  removeWire,
  rewire,
  setStacking,
  stackingOf,
  updatePart,
} from "../src/editor/partOps";
import { PART_GROUPS, partsFor } from "../src/editor/parts";
import { changeElement } from "../src/editor/quickEffects";
import {
  applyProposalToDraft,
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

  test("良い効果は、武器や攻めるカードでは使った人に、そうでなければ選んだ人に効く", () => {
    const aimed = (draft: ReturnType<typeof starter>, part: Parameters<typeof insertPart>[1]) => {
      const { effectGraph } = insertPart(draft, part, here).draft;
      const { nodes, edges } = effectGraph;
      const wires = edges.filter(({ to, toPort }) => toPort === "target" && to !== "dmg1");
      return wires.map(({ from }) => nodes.find(({ id }) => id === from)?.params);
    };
    const potion = removePart(changeCategory(starter(), "item"), "dmg1");
    for (const part of [
      partOf("gain", "heal"),
      partOf("status", "taunt"),
      partOf("status", "cure"),
    ]) {
      expect(aimed(starter(), part)).toEqual([{ mode: "self" }]);
      expect(aimed(changeCategory(starter(), "miracle"), part)).toEqual([{ mode: "self" }]);
      expect(aimed(potion, part)).toEqual([{ mode: "selected" }]);
    }
    expect(aimed(starter(), partOf("gain", "discard"))).toEqual([{ mode: "selected" }]);
  });

  test("武器の「守」に続けて足した部品は、攻撃した人への反撃になる", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("guard", "block"), here);
    const after = (part: Parameters<typeof insertPart>[1]) =>
      insertPart(draft, part, here, { from: { nodeId, port: "flow" } }).draft;
    const hit = after(partOf("attack", "hit"));
    expect(hit.description).toEndWith("攻撃した人に火の8ダメージを与える。");
    const [attacker, ...others] = guardWith(draft);
    if (!attacker) throw new Error("a");
    expect(guardWith(hit)).toEqual([{ ...attacker, hp: attacker.hp - 8 }, ...others]);
    expect(after(partOf("gain", "heal")).description).toEndWith("自分のHPが6回復する。");
    expect(after(partOf("branch", "status")).effectGraph.nodes.at(-1)?.params).toMatchObject({
      target: "attacker",
    });
  });

  test("よく似た文が並んでいても、直した部品の文だけが変わる", () => {
    const heal = partOf("gain", "heal");
    const { draft, nodeId } = insertPart(starter(), heal, here);
    const twice = insertPart({ ...draft, category: "item" }, heal, here, {
      from: { nodeId: "sel1", port: "target" },
    });
    expect(twice.draft.description).toBe(
      "火の8ダメージを与える。自分のHPが6回復する。HPが6回復する。",
    );
    expect(removePart(twice.draft, nodeId).description).toBe(
      "火の8ダメージを与える。HPが6回復する。",
    );
    expect(removePart(twice.draft, twice.nodeId).description).toBe(draft.description);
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

const cardNamed = (name: string) => {
  const card = OFFICIAL_CARDS.find((one) => one.name === name);
  if (!card) throw new Error(name);
  return card;
};
const copyOf = (card: (typeof OFFICIAL_CARDS)[number]) => {
  const draft = cardDefinitionToDraft(card);
  return { ...draft, effectGraph: prepareGraph(draft.effectGraph, false) };
};

/** その「対象」の部品で、狙う相手を選び直す */
const aimedAt = (draft: ReturnType<typeof starter>, id: string, mode: TargetSelectMode) => {
  const node = draft.effectGraph.nodes.find((one) => one.id === id);
  if (node?.type !== "target.select") throw new Error(id);
  return updatePart(draft, { ...node, params: { mode } });
};

/** 「攻める」の輪に、その部品が出るか */
const offers = (
  draft: ReturnType<typeof starter>,
  key: string,
  junction?: Parameters<typeof partsFor>[2],
) => PART_GROUPS.some((group) => partsFor(group, draft, junction).includes(partOf("attack", key)));

/** 風邪をひいた b が、a の攻撃をこの防具で受けたあとの、3 人のようす */
const guardWith = (draft: ReturnType<typeof starter>) => {
  const card = { ...draftToCandidateCard(draft), id: "custom" };
  const spare = cardNamed("革の頭巾").id;
  const registry = { ...OFFICIAL_REGISTRY, cards: { ...OFFICIAL_REGISTRY.cards, custom: card } };
  const state = createInitialMatchState({
    matchId: "test",
    seed: 7,
    config: DEFAULT_MATCH_CONFIG,
    registry,
    players: ["a", "b", "c"].map((id) => ({ id, name: id })),
  });
  for (const player of state.players) {
    const hand = { a: [cardNamed("青銅の棍棒").id, spare], b: ["custom"] }[player.id] ?? [spare];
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

/** a が b を狙って使い、だれも防がなかったあとの、4 人の HP と状態 */
const playedAt = (draft: ReturnType<typeof starter>, seed = 7) => {
  const card = { ...draftToCandidateCard(draft), id: "custom" };
  const registry = { ...OFFICIAL_REGISTRY, cards: { ...OFFICIAL_REGISTRY.cards, custom: card } };
  let state = createInitialMatchState({
    matchId: "test",
    seed,
    config: DEFAULT_MATCH_CONFIG,
    registry,
    players: ["a", "b", "c", "d"].map((id) => ({ id, name: id })),
  });
  for (const player of state.players) {
    Object.assign(player, { hp: 30, mp: 30, hand: player.id === "a" ? [{ id: "custom" }] : [] });
  }
  const command = { type: "play_card", playerId: "a", cardIndex: 0, targetPlayerId: "b" } as const;
  state = step(state, command, registry).nextState;
  while (state.phase === "defense_prompt") {
    const playerId = state.pendingAttack?.targetPlayerIds[state.pendingAttack.currentDefenseIndex];
    if (!playerId) throw new Error("defense_prompt");
    state = step(state, { type: "defend", playerId, cardIndexes: [] }, registry).nextState;
  }
  return state.players.map(({ hp, statuses }) =>
    [hp, ...statuses.map(({ statusId }) => statusId)].join(" "),
  );
};

describe("種類ごとに選べる部品", () => {
  const armor = copyOf(cardNamed("革の頭巾"));

  // 流れを組むだけの部品は、それだけでは何も起こさない
  for (const group of PART_GROUPS.filter(({ key }) => key !== "branch" && key !== "wire")) {
    for (const part of partsFor(group, armor)) {
      test(`防具に付けた「${group.label} / ${part.label}」は、攻撃を受けたときに働く`, () => {
        const { draft } = insertPart(armor, part, here);
        expect(guardWith(draft)).not.toEqual(guardWith(armor));
      });
    }
  }

  test("重ねるは武器でだけ、一撃必殺は防具のほかで選べる", () => {
    const choicesOf = (key: string) =>
      (["weapon", "armor", "miracle", "item"] as const).filter((category) =>
        offers({ ...starter(), category }, key),
      );
    expect(choicesOf("hit")).toEqual(["weapon", "armor", "miracle", "item"]);
    expect(choicesOf("plus")).toEqual(["weapon"]);
    expect(choicesOf("defeat")).toEqual(["weapon", "miracle", "item"]);
  });
});

describe("重ねる", () => {
  const plus = partOf("attack", "plus");
  const stacked = (draft = starter()) => insertPart(draft, plus, here).draft;
  /** 40 の相手に、1 枚で使ったときと、攻11の武器に重ねたときに届くダメージ */
  const damagesOf = (draft: ReturnType<typeof starter>) => {
    const card = { ...draftToCandidateCard(draft), id: "custom" };
    const club = cardNamed("青銅の棍棒").id;
    const registry = { ...OFFICIAL_REGISTRY, cards: { ...OFFICIAL_REGISTRY.cards, custom: card } };
    return [["custom"], [club, "custom"]].map((hand) => {
      const state = createInitialMatchState({
        matchId: "test",
        seed: 7,
        config: DEFAULT_MATCH_CONFIG,
        registry,
        players: ["a", "b"].map((id) => ({ id, name: id })),
      });
      for (const { id, hand: held } of state.players) {
        held.splice(0, held.length, ...(id === "a" ? hand : []).map((one) => ({ id: one })));
      }
      const extraCardIndexes = hand.slice(1).map((_, nth) => nth + 1);
      const command = { type: "play_card", playerId: "a", cardIndex: 0, extraCardIndexes } as const;
      return step(state, { ...command, targetPlayerId: "b" }, registry).nextState.pendingAttack
        ?.baseDamage;
    });
  };

  test("いまの攻撃が、そのままの大きさで重ねられるようになる。ダメージは増えない", () => {
    const before = starter();
    const { draft, nodeId } = insertPart(before, plus, here);
    expect(nodeId).toBe("dmg1");
    expect(draft.effectGraph.edges).toEqual(before.effectGraph.edges);
    expect(draft.effectGraph.nodes).toHaveLength(before.effectGraph.nodes.length);
    expect(draft.description).toBe("武器に重ねると、火の8ダメージが増える。");
    expect(draftToCandidateCard(draft)).toMatchObject({ isPlus: true, attack: 8 });
    expect(damagesOf(draft)).toEqual([8, 11 + 8]);
  });

  test("ひとりを狙うどの標準武器も、説明どおりの大きさで重ねられるようになる", () => {
    const weapons = OFFICIAL_CARDS.filter((card) => card.category === "weapon");
    for (const card of weapons) {
      const draft = copyOf(card);
      expect([card.name, offers(draft, "plus")]).toEqual([
        card.name,
        card.targetScope === "single" && !card.isPlus,
      ]);
      if (!offers(draft, "plus")) continue;
      const next = stacked(draft);
      expect(errorsOf(next)).toEqual([]);
      expect(draftToCandidateCard(next)).toMatchObject({ isPlus: true, attack: card.attack });
      expect(next.description).toContain(`武器に重ねると、`);
      expect(next.description).toContain(`${card.attack}ダメージ`);
    }
  });

  test("攻撃が無い武器には、重ねられる攻撃を足す", () => {
    const bare = removePart(starter(), "dmg1");
    const draft = stacked(bare);
    expect(draft.description).toBe("武器に重ねると、火の4ダメージが増える。");
    expect(draftToCandidateCard(draft)).toMatchObject({ isPlus: true, attack: 4 });
  });

  test("重ねられる武器に足した攻撃も、いっしょに重なる", () => {
    const { draft, nodeId } = insertPart(stacked(), partOf("attack", "hit"), here);
    const sentence = "武器に重ねると、火の8ダメージが増える。";
    expect(draft.description).toBe(sentence + sentence);
    expect(damagesOf(draft)).toEqual([16, 11 + 16]);
    // はじめの攻撃を消しても、残りは重ねられるまま
    const rest = removePart(draft, "dmg1");
    expect(rest.description).toBe(sentence);
    expect(draftToCandidateCard(rest).isPlus).toBe(true);
    // 反動は重ならない
    const recoil = insertPart(draft, partOf("attack", "recoil"), here);
    const nodes = recoil.draft.effectGraph.nodes;
    const stacking = [nodeId, recoil.nodeId].map((id) => {
      const node = nodes.find((one) => one.id === id);
      return node && stackingOf(recoil.draft, node);
    });
    expect(stacking).toEqual([true, null]);
  });

  test("前に作った、一部の攻撃だけに印のある武器も、まとめて重なるものとして扱う", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("attack", "hit"), here);
    const node = draft.effectGraph.nodes.find((one) => one.id === nodeId);
    if (node?.type !== "action.deal_damage") throw new Error(nodeId);
    const mixed = updatePart(draft, { ...node, params: { ...node.params, amount: 4, plus: true } });
    expect(mixed.description).toBe(
      "武器に重ねると、火の8ダメージが増える。武器に重ねると、火の4ダメージが増える。",
    );
    expect(damagesOf(mixed)).toEqual([12, 11 + 12]);
    // 足した部品を消して「重ねる」を選び直すと、いまの形になる
    const told = "火の8ダメージを与える。武器に重ねると、火の4ダメージが増える。";
    const plain = removePart({ ...mixed, description: told }, nodeId);
    expect(plain.description).toBe("火の8ダメージを与える。");
    expect(damagesOf(stacked(plain))).toEqual([8, 11 + 8]);
  });

  test("自分の言葉で書いた説明には、重ねられることを書き足す", () => {
    const draft = stacked({ ...starter(), description: "燃える剣。" });
    expect(draft.description).toBe("燃える剣。武器に重ねると、火の8ダメージが増える。");
  });

  test("当たりはずれは、1枚で使うときのこととして書く", () => {
    const base = starter();
    const node = base.effectGraph.nodes.find((one) => one.id === "dmg1");
    if (node?.type !== "action.deal_damage") throw new Error("dmg1");
    const unsure = updatePart(base, { ...node, params: { ...node.params, hitRate: 0.75 } });
    expect(unsure.description).toBe("火の8ダメージを与える。75%で当たる。");
    const draft = stacked(unsure);
    expect(draft.description).toBe(
      "武器に重ねると、火の8ダメージが増える。1枚で使うと、75%で当たる。",
    );
    expect(setStacking(draft, false)).toEqual(unsure);
  });

  test("印を外すと、ふつうの攻撃に戻る", () => {
    const before = starter();
    expect(setStacking(stacked(before), false)).toEqual(before);
  });

  test("全員に当たるようにすると重ならなくなり、ひとりに戻すとまた重なる", () => {
    const base = stacked();
    const { draft } = insertPart(base, partOf("attack", "sweep"), here);
    expect(draft.description).toBe("全員に火の8ダメージ。");
    expect(draftToCandidateCard(draft)).toMatchObject({ isPlus: false, attack: 8 });
    expect(draft.effectGraph.nodes.map((node) => stackingOf(draft, node)).filter(Boolean)).toEqual(
      [],
    );
    expect(aimedAt(draft, "sel1", "selected")).toEqual(base);
  });

  test("選んでも何も変わらないときは、輪に出さない", () => {
    expect(offers(starter(), "plus")).toBe(true);
    expect(offers(stacked(), "plus")).toBe(false);
    const sweep = insertPart(starter(), partOf("attack", "sweep"), here).draft;
    expect(offers(sweep, "plus")).toBe(false);
    // 線の先や間には、新しく置く攻撃があるときだけ
    const from = { nodeId: "t1", port: "flow" };
    expect(offers(starter(), "plus", { from })).toBe(false);
    expect(offers(removePart(starter(), "dmg1"), "plus", { from })).toBe(true);
  });

  test("種類を変えると説明文も変わり、武器に戻すと元どおりになる", () => {
    const draft = stacked();
    const miracle = changeCategory(draft, "miracle");
    expect(miracle.description).toBe("火の8ダメージを与える。");
    expect(draftToCandidateCard(miracle)).toMatchObject({ isPlus: false, attack: 8 });
    expect(changeCategory(miracle, "weapon")).toEqual(draft);
  });
});

describe("全員を攻撃", () => {
  const sweep = partOf("attack", "sweep");
  const swept = (draft = starter()) => insertPart(draft, sweep, here).draft;

  test("いまの攻撃が、そのままの大きさで全員に当たるようになる。ダメージは増えない", () => {
    const before = starter();
    const { draft, nodeId } = insertPart(before, sweep, here);
    expect(nodeId).toBe("dmg1");
    expect(draft).toEqual({
      ...aimedAt(before, "sel1", "all_enemies"),
      description: "全員に火の8ダメージ。",
    });
    expect(draftToCandidateCard(draft)).toMatchObject({ targetScope: "aoe", attack: 8 });
    expect(playedAt(before)).toEqual(["30", "22", "30", "30"]);
    expect(playedAt(draft)).toEqual(["30", "22", "22", "22"]);
  });

  test("いっしょに届く病も、先でも後でも全員に向く", () => {
    const cold = partOf("status", "cold");
    const told = "全員に火の8ダメージ。敵全員に風邪をつける。";
    for (const draft of [
      swept(insertPart(starter(), cold, here).draft),
      insertPart(swept(), cold, here).draft,
    ]) {
      expect(draft.description).toBe(told);
      expect(playedAt(draft)).toEqual(["30", "22 cold", "22 cold", "22 cold"]);
    }
  });

  test("標準カードのどの攻撃も全員に当たるようになり、ひとりに戻すと元どおりになる", () => {
    const attacks = OFFICIAL_CARDS.filter((card) => card.isAttack);
    expect(attacks.length).toBeGreaterThan(100);
    // 「ダメージ。」と言い切る文は、ひとりに戻すと「ダメージを与える。」になる
    const spelledOut = ({ description, ...rest }: ReturnType<typeof starter>) => ({
      ...rest,
      description: description.replaceAll("ダメージ。", "ダメージを与える。"),
    });
    for (const card of attacks) {
      const draft = copyOf(card);
      expect([card.name, offers(draft, "sweep")]).toEqual([card.name, card.targetScope !== "aoe"]);
      if (!offers(draft, "sweep")) continue;
      const next = swept(draft);
      const { attack, hitRate } = card;
      expect(errorsOf(next)).toEqual([]);
      expect(draftToCandidateCard(next)).toMatchObject({ targetScope: "aoe", attack, hitRate });
      // 文は増えず、全員に当たることだけが変わる
      const sentencesOf = (text: string) => text.split("。").length;
      expect(next.description).toContain("全員");
      expect(sentencesOf(next.description)).toBe(sentencesOf(draft.description));
      const aim = next.effectGraph.nodes.find(
        (node) => node.type === "target.select" && node.params.mode === "all_enemies",
      );
      expect(spelledOut(aimedAt(next, aim?.id ?? "", "selected"))).toEqual(spelledOut(draft));
    }
  });

  test("標準カードの言い回しのまま、だれに当たるかだけを書き直す", () => {
    const told = (name: string) => swept(copyOf(cardNamed(name))).description;
    expect(told("寒風の剣")).toBe("全員に6ダメージを与え、風邪をひかせる。");
    expect(told("火花の糸車")).toBe("全員に4ダメージを与え、目を閃光でくらませる。");
    expect(told("日蝕ノヴァ")).toBe("18%で全員に火の36ダメージ。外れると全員に火の5ダメージ。");
    expect(told("天罰の雷霆")).toBe("20%で全員を倒す。外れると全員に光の3ダメージ。");
    expect(told("死神の大鎌")).toStartWith("全員に闇の7ダメージ。防ぎきれなければ、相手は倒れる。");
  });

  test("自分の言葉で書いた説明には、全員に当たることを書き足す", () => {
    const told = (description: string) => swept({ ...starter(), description }).description;
    expect(told("燃える剣。")).toBe("燃える剣。全員に火の8ダメージ。");
    expect(told("相手の心を読む剣。火の8ダメージを与える。")).toBe(
      "相手の心を読む剣。全員に火の8ダメージ。",
    );
    expect(told("相手に火の粉を浴びせる。")).toBe("全員に火の粉を浴びせる。全員に火の8ダメージ。");
  });

  test("攻撃の無いカードには、全員への攻撃を足す。病は全員に、良い効果は自分に向ける", () => {
    const fog = swept(copyOf(cardNamed("白霧の帳")));
    expect(fog.description).toBe("全員を霧で包む。全員に5ダメージ。");
    expect(playedAt(fog)).toEqual(["30", "25 fog", "25 fog", "25 fog"]);
    const water = copyOf(cardNamed("生命の聖水瓶"));
    for (const [key, hurt] of [
      ["sweep", ["25", "25", "25"]],
      ["hit", ["22", "30", "30"]],
    ] as const) {
      const { draft } = insertPart(water, partOf("attack", key), here);
      expect(draft.description).toStartWith("自分のHPが10回復する。");
      expect(playedAt(draft)).toEqual(["40", ...hurt]);
    }
  });

  test("全員を攻めるカードに足した攻撃は、全員に当たる", () => {
    const { draft } = insertPart(swept(), partOf("attack", "hit"), here);
    expect(draft.description).toBe("全員に火の8ダメージ。全員に火の8ダメージ。");
    expect(playedAt(draft)).toEqual(["30", "14", "14", "14"]);
  });

  test("前に作った、一部の攻撃だけが全員を狙うカードも、足したほうを消せば作り直せる", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("attack", "hit"), here);
    const graph = draft.effectGraph;
    const everyone = {
      id: "everyone",
      type: "target.select",
      params: { mode: "all_enemies" },
    } as const;
    const mixed = {
      ...draft,
      description: "火の8ダメージを与える。全員に火の8ダメージ。",
      effectGraph: {
        ...graph,
        nodes: [...graph.nodes, everyone],
        edges: graph.edges.map((edge) =>
          edge.to === nodeId && edge.toPort === "target" ? { ...edge, from: everyone.id } : edge,
        ),
      },
    };
    // 対戦では、ひとりに向けたほうも全員に当たる
    expect(playedAt(mixed)).toEqual(["30", "14", "14", "14"]);
    expect(offers(mixed, "sweep")).toBe(false);
    const plain = removePart(mixed, nodeId);
    expect(plain.description).toBe("火の8ダメージを与える。");
    expect(playedAt(plain)).toEqual(["30", "22", "30", "30"]);
    expect(playedAt(swept(plain))).toEqual(["30", "22", "22", "22"]);
  });

  test("防ぐときの反撃としては、新しく足す", () => {
    const { draft, nodeId } = insertPart(starter(), partOf("guard", "block"), here);
    const from = { nodeId, port: "flow" };
    expect(offers(draft, "sweep", { from })).toBe(true);
    const weapon = insertPart(draft, sweep, here, { from }).draft;
    expect(weapon.description).toBe(`${draft.description}全員に火の5ダメージ。`);
    // 自分の番の攻撃は、ひとりに当たるまま
    expect(draftToCandidateCard(weapon)).toMatchObject({ targetScope: "single", attack: 8 });
    expect(playedAt(weapon)).toEqual(playedAt(starter()));
    const armor = copyOf(cardNamed("革の頭巾"));
    const hpOf = (one: typeof armor) => guardWith(one).map(({ hp }) => hp);
    expect(hpOf(swept(armor)).map((hp, nth) => hp - (hpOf(armor)[nth] ?? 0))).toEqual([-5, 0, -5]);
  });

  test("選んでも何も変わらないときは、輪に出さない", () => {
    expect(offers(starter(), "sweep")).toBe(true);
    expect(offers(swept(), "sweep")).toBe(false);
    // 線の先や間には、新しく置く攻撃があるときだけ
    const from = { nodeId: "t1", port: "flow" };
    expect(offers(starter(), "sweep", { from })).toBe(false);
    expect(offers(removePart(starter(), "dmg1"), "sweep", { from })).toBe(true);
  });

  test("対象の線を切ると、選んだ相手に当たる攻撃に戻る", () => {
    const wire = swept().effectGraph.edges.find((edge) => edge.toPort === "target");
    const draft = removeWire(swept(), wire?.id ?? "");
    expect(draft.description).toBe("火の8ダメージを与える。");
    expect(playedAt(draft)).toEqual(["30", "22", "30", "30"]);
  });
});

describe("防具に変える", () => {
  type Draft = ReturnType<typeof starter>;
  /** 画面と同じように、種類を変えてから並べる */
  const turned = (draft: Draft, category: Draft["category"]) => {
    const next = changeCategory(draft, category);
    return { ...next, effectGraph: prepareGraph(next.effectGraph, false) };
  };
  /** 種類を行き来するために覚えているものを除いた中身 */
  const shown = ({ sides: _sides, ...draft }: Draft) => draft;
  const nodeOf = (draft: Draft, type: string) => {
    const node = draft.effectGraph.nodes.find((one) => one.type === type);
    if (!node) throw new Error(type);
    return node;
  };
  const withAmount = (draft: Draft, type: string, amount: number) => {
    const node = nodeOf(draft, type);
    return updatePart(draft, { ...node, params: { ...node.params, amount } } as typeof node);
  };

  test("効果は攻撃した人への反撃になり、「守」が1つ付く", () => {
    const armor = turned(starter(), "armor");
    expect(armor.description).toBe("ダメージを4減らす。攻撃した人に火の8ダメージを与える。");
    expect(errorsOf(armor)).toEqual([]);
    expect(armor.effectGraph.nodes.every(({ position }) => position)).toBe(true);
    const card = draftToCandidateCard(armor);
    expect(card).toMatchObject({ guard: 4, attack: 0, guardStyle: "block" });
    expect(canUseOnTurn(card)).toBe(false);
    const plain = withAmount(copyOf(cardNamed("革の頭巾")), "action.mitigate", 4);
    const [attacker, ...others] = guardWith(plain);
    if (!attacker) throw new Error("a");
    expect(guardWith(armor)).toEqual([{ ...attacker, hp: attacker.hp - 8 }, ...others]);
  });

  test("運だめしのあるカードでも、守りは必ず働く", () => {
    const start = starter().effectGraph.edges.find(({ from }) => from === "t1");
    const luck = insertPart(starter(), partOf("branch", "chance"), here, { edgeId: start?.id });
    const { nodes, edges } = turned(luck.draft, "armor").effectGraph;
    const after = (id: string | undefined) =>
      nodes.find((node) => node.id === edges.find((edge) => edge.from === id)?.to);
    const guard = after("t1");
    expect([guard?.type, after(guard?.id)?.type]).toEqual(["action.mitigate", "cond.chance"]);
  });

  test("良い効果は自分に、調べる相手は攻撃した人に向く", () => {
    const { draft } = insertPart(starter(), partOf("branch", "status"), here);
    const potion = insertPart(draft, partOf("gain", "heal"), here, {
      from: { nodeId: "sel1", port: "target" },
    }).draft;
    const armor = turned(potion, "armor");
    expect(nodeOf(armor, "cond.has_status").params).toMatchObject({ target: "attacker" });
    const modes = armor.effectGraph.nodes.flatMap((node) =>
      node.type === "target.select" ? [node.params.mode] : [],
    );
    expect(modes.toSorted()).toEqual(["attacker", "self"]);
    expect(armor.description).toContain("自分のHPが6回復する。");
  });

  test("もう守る部品があれば、足さない", () => {
    const { draft } = insertPart(starter(), partOf("guard", "negate"), here);
    const armor = turned(draft, "armor");
    expect(armor.effectGraph.nodes.some(({ type }) => type === "action.mitigate")).toBe(false);
    expect(draftToCandidateCard(armor).guardStyle).toBe("stop");
  });

  test("どの標準カードも、防具として使える形になり、種類を戻せば元どおりになる", () => {
    for (const card of OFFICIAL_CARDS.filter(({ trade }) => !trade)) {
      const draft = copyOf(card);
      const armor = turned(draft, "armor");
      const made = draftToCandidateCard(armor);
      const starts = armor.effectGraph.nodes.flatMap((node) =>
        node.type === "trigger.on_event" ? [node.params.event] : [],
      );
      expect({
        name: card.name,
        errors: errorsOf(armor),
        starts: [...new Set(starts)],
        canGuard: made.guardStyle !== null,
        aimless: armor.effectGraph.nodes.some(
          (node) => node.type === "target.select" && node.params.mode === "selected",
        ),
      }).toEqual({
        name: card.name,
        errors: [],
        starts: ["defense.resolve"],
        canGuard: true,
        aimless: false,
      });
      if (card.category === "armor") expect(armor).toEqual(draft);
      else expect(shown(turned(armor, draft.category))).toEqual(draft);
    }
  });

  test("直したあとに種類を行き来しても、それぞれの直しが残る", () => {
    const armor = withAmount(turned(starter(), "armor"), "action.mitigate", 9);
    expect(armor.description).toStartWith("ダメージを9減らす。");
    const weapon = turned(armor, "weapon");
    expect(draftToCandidateCard(weapon)).toMatchObject({ attack: 8, guard: 0 });
    expect(shown(turned(weapon, "armor"))).toEqual(shown(armor));
    // 武器のほうを直したら、いまの武器から防具を作り直す
    const strong = withAmount(weapon, "action.deal_damage", 12);
    expect(turned(strong, "armor").description).toBe(
      "ダメージを4減らす。攻撃した人に火の12ダメージを与える。",
    );
  });

  test("防具の間に属性を変えても、戻した効果の属性がそろう", () => {
    const wet = changeElement(turned(starter(), "armor"), "water");
    const weapon = turned(wet, "weapon");
    expect(weapon).toMatchObject({ element: "water", description: "水の8ダメージを与える。" });
    expect(nodeOf(weapon, "action.deal_damage").params).toMatchObject({ element: "water" });
  });

  test("助手が種類だけを変えたときも直す。効果ごと渡されたら、そのまま使う", () => {
    const summary = "防具にする";
    const armor = applyProposalToDraft(starter(), { category: "armor", summary });
    expect(draftToCandidateCard(armor)).toMatchObject({ guard: 4, attack: 0 });
    const { effectGraph } = cardNamed("革の頭巾");
    const given = applyProposalToDraft(armor, { effectGraph, summary });
    expect(given.effectGraph.nodes).toEqual(effectGraph.nodes);
    expect(given.sides).toBeUndefined();
  });
});

describe("運だめしの書き方", () => {
  type Draft = ReturnType<typeof starter>;
  const luck = partOf("branch", "chance");
  /** その部品へつながる流れに、運だめしをはさむ */
  const luckBefore = (draft: Draft, id: string) => {
    const wire = draft.effectGraph.edges.find((edge) => edge.to === id && edge.toPort === "flow");
    return insertPart(draft, luck, here, { edgeId: wire?.id });
  };
  const withChance = (draft: Draft, id: string, probability: number) => {
    const node = draft.effectGraph.nodes.find((one) => one.id === id);
    if (node?.type !== "cond.chance") throw new Error(id);
    return updatePart(draft, { ...node, params: { probability } });
  };

  test("はさむと「50%で」と断り、確率を変えても、抜いても、文が合う", () => {
    const deadly = insertPart(starter(), partOf("attack", "defeat"), here);
    expect(deadly.draft.description).toBe("火の8ダメージを与える。相手を倒す。");
    const { draft, nodeId } = luckBefore(deadly.draft, deadly.nodeId);
    expect(draft.description).toBe("火の8ダメージを与える。50%で相手を倒す。");
    const rare = withChance(draft, nodeId, 0.2);
    expect(rare.description).toBe("火の8ダメージを与える。20%で相手を倒す。");
    expect(withChance(rare, nodeId, 1).description).toBe(deadly.draft.description);
    expect(removePart(rare, nodeId).description).toBe(deadly.draft.description);
  });

  test("外れた先には「外れると」と書き、どちらに進んでも起こることには何も付けない", () => {
    const { draft, nodeId } = luckBefore(starter(), "dmg1");
    const miss = { nodeId, port: "false" };
    expect(insertPart(draft, partOf("attack", "recoil"), here, { from: miss }).draft).toMatchObject(
      {
        description: "50%で火の8ダメージを与える。外れると自分も4ダメージを受ける。",
      },
    );
    const { effectGraph: graph } = draft;
    const wire = { from: nodeId, fromPort: "false", to: "dmg1", toPort: "flow" };
    expect(rewire(draft, { ...graph, edges: [...graph.edges, wire] }).description).toBe(
      "火の8ダメージを与える。",
    );
    // 運だめしが続くときは、確率を掛ける
    expect(duplicatePart(draft, nodeId).draft.description).toBe("25%で火の8ダメージを与える。");
  });

  test("標準カードの言い回しのまま、確率や部品の変化に合わせる", () => {
    const edited = (name: string) => {
      const draft = copyOf(cardNamed(name));
      const { nodes, edges } = draft.effectGraph;
      const id = nodes.find(({ type }) => type === "cond.chance")?.id ?? "";
      const after = (port: string) =>
        edges.find((edge) => edge.from === id && edge.fromPort === port)?.to ?? "";
      return [
        withChance(draft, id, 0.1),
        removePart(draft, after("true")),
        removePart(draft, after("false")),
      ].map(({ description }) => description);
    };
    expect(edited("日蝕ノヴァ")).toEqual([
      "10%で火の36ダメージ。外れると火の5ダメージ。",
      "外れると火の5ダメージ。",
      "18%で火の36ダメージ。",
    ]);
    expect(edited("熾天使の弓")).toEqual([
      "10%で相手を倒す。外れると光の4ダメージ。",
      "外れると光の4ダメージ。",
      "15%で相手を倒す。",
    ]);
    expect(edited("運命の涙")).toEqual([
      "10%で自分のHPが16回復する。外れると6ダメージを受ける。",
      "外れると6ダメージを受ける。",
      "50%で自分のHPが16回復する。",
    ]);
  });

  test("自分の言葉で書いた文は、数字だけを合わせる。先に何も無い運だめしには合わせない", () => {
    const { draft, nodeId } = luckBefore(starter(), "dmg1");
    const own = { ...draft, description: "50%の気まぐれで、炎がほとばしる。" };
    expect(withChance(own, nodeId, 0.2).description).toBe("20%の気まぐれで、炎がほとばしる。");
    const both = insertPart(draft, partOf("attack", "defeat"), here);
    const idle = insertPart(both.draft, luck, here);
    expect(withChance(idle.draft, idle.nodeId, 0.2).description).toBe(
      "50%で火の8ダメージを与える。50%で相手を倒す。",
    );
  });

  test("でたらめに足し引きしても、説明文はいつも、いまの部品のとおりになる", () => {
    let dice = { prngState: 20261225, value: 0 };
    const pick = <T>(items: readonly T[]): T | undefined => {
      if (items.length === 0) return undefined;
      dice = nextInt(dice, items.length);
      return items[dice.value];
    };
    const parts = [
      luck,
      ...["hit", "recoil", "defeat"].map((key) => partOf("attack", key)),
      ...["heal", "draw"].map((key) => partOf("gain", key)),
      partOf("status", "cold"),
    ];
    const sentencesOf = (text: string) => text.split("。").toSorted();
    let lucky = 0;
    for (let i = 0; i < 300; i += 1) {
      let { draft } = luckBefore(starter(), "dmg1");
      for (let step = 0; step < 7; step += 1) {
        const { nodes, edges } = draft.effectGraph;
        const chance = pick(nodes.filter(({ type }) => type === "cond.chance"));
        const acts = nodes.filter(({ type }) => /^(action|status|cond)/.test(type));
        const act = pick(acts);
        const wire = pick(edges.filter(({ toPort }) => toPort === "flow"));
        const isOpen = !edges.some((e) => e.from === chance?.id && e.fromPort === "false");
        const from = chance && isOpen ? { nodeId: chance.id, port: "false" } : undefined;
        const part = pick(parts) ?? luck;
        draft =
          pick([
            () => insertPart(draft, part, here).draft,
            () => insertPart(draft, part, here, { edgeId: wire?.id }).draft,
            () => insertPart(draft, part, here, { from }).draft,
            () => (chance ? withChance(draft, chance.id, pick([0.1, 0.35, 0.8]) ?? 1) : draft),
            () => (act ? duplicatePart(draft, act.id).draft : draft),
            () => (act && acts.length > 1 ? removePart(draft, act.id) : draft),
          ])?.() ?? draft;
        const told = draft.effectGraph.nodes.map((node) => describePart(draft, node)).join("");
        expect(sentencesOf(draft.description)).toEqual(sentencesOf(told));
        if (/%で/.test(told)) lucky += 1;
      }
    }
    expect(lucky).toBeGreaterThan(500);
  });
});

describe("強すぎるときのお知らせを押す", () => {
  type Draft = ReturnType<typeof starter>;
  const judged = (draft: Draft) =>
    evaluateCardBalance(draft, DEFAULT_BALANCE_CONFIG).violations.find(
      ({ severity }) => severity === "error",
    );
  const pressed = (draft: Draft) => {
    const fix = judged(draft)?.fix;
    if (!fix) throw new Error(judged(draft)?.message ?? "作れるカード");
    return applyFix(draft, fix);
  };
  const withAmount = (draft: Draft, amount: number) => {
    const node = draft.effectGraph.nodes.find(({ id }) => id === "dmg1");
    if (node?.type !== "action.deal_damage") throw new Error("dmg1");
    return updatePart(draft, { ...node, params: { ...node.params, amount } });
  };

  test("言われた数まで下がり、説明文の数字も変わる", () => {
    const base = starter();
    const strong = withAmount(base, 30);
    expect(judged(strong)?.fix?.action).toBe("ダメージを20まで下げる");
    expect(pressed(strong)).toEqual(withAmount(base, 20));
    expect(pressed(strong).description).toBe("火の20ダメージを与える。");
    expect(judged(pressed(strong))).toBeUndefined();
    const own = { ...strong, description: "30の炎で焼きつくす。" };
    expect(pressed(own).description).toBe("20の炎で焼きつくす。");
  });

  test("いくつもの数を、1度に下げる", () => {
    const heal = insertPart(withAmount(starter(), 30), partOf("gain", "heal"), here);
    const draft = pressed(heal.draft);
    const amounts = draft.effectGraph.nodes.flatMap(({ params }) =>
      "amount" in params ? [params.amount] : [],
    );
    expect(judged(draft)).toBeUndefined();
    const [damage, healed] = amounts;
    expect(draft.description).toBe(`火の${damage}ダメージを与える。自分のHPが${healed}回復する。`);
  });

  test("お知らせが出たあとに自分で直した数は、書き戻さない", () => {
    const base = starter();
    const fix = judged(withAmount(base, 30))?.fix;
    if (!fix) throw new Error("fix");
    const mended = withAmount(base, 12);
    // 変わらなければ同じものを返すので、「元に戻す」の回数も増えない
    expect(applyFix(mended, fix)).toBe(mended);
    expect(applyFix(withAmount(base, 44), fix)).toEqual(withAmount(base, 20));
    const removed = removePart(mended, "dmg1");
    expect(applyFix(removed, fix)).toBe(removed);
  });

  describe("一撃必殺", () => {
    const defeat = partOf("attack", "defeat");
    const deadly = (draft = starter()) => insertPart(draft, defeat, here).draft;
    const heal = partOf("gain", "heal");
    /** 起こるか分からない効果と、その確率 */
    const raresOf = ({ effectGraph }: Draft) =>
      effectGraph.nodes.flatMap(({ id, type }) => {
        const chance = chancesOf(effectGraph).get(id) ?? 0;
        const isEffect = /^(action|status)\./.test(type);
        return isEffect && chance < 1 ? [`${type} ${Math.round(chance * 100)}%`] : [];
      });

    test("1回押すと、20%で決まる奇跡になる。ほかの効果は、これまでどおりに必ず起こる", () => {
      const draft = insertPart(deadly(), heal, here).draft;
      expect(judged(draft)?.fix?.action).toBe("20%で決まる、めったに引けない、MP14の奇跡にする");
      const made = pressed(draft);
      expect(made).toMatchObject({
        category: "miracle",
        costMp: 14,
        drawWeight: 10,
        description: "火の8ダメージを与える。20%で相手を倒す。自分のHPが6回復する。",
      });
      expect([judged(made), errorsOf(made)]).toEqual([undefined, []]);
      expect(raresOf(made)).toEqual(["action.instant_defeat 20%"]);
    });

    test("対戦でも、ときどきだけ倒し、外れてもダメージは与える", () => {
      const made = pressed(deadly());
      const results = Array.from({ length: 400 }, (_, seed) => playedAt(made, seed).join("／"));
      const beaten = results.filter((result) => result !== "30／22／30／30");
      expect(new Set(beaten)).toEqual(new Set(["30／0／30／30"]));
      expect(beaten.length / results.length).toBeCloseTo(0.2, 1);
    });

    test("続けて押しても、2度は直さない", () => {
      const draft = deadly();
      const fix = judged(draft)?.fix;
      if (!fix) throw new Error("fix");
      const made = applyFix(draft, fix);
      expect(applyFix(made, fix)).toBe(made);
      expect(made.effectGraph.nodes.filter(({ type }) => type === "cond.chance")).toHaveLength(1);
    });

    test("直したあとに消しても足しても写しても、運だめしにかかるのは即死だけ", () => {
      const made = pressed(deadly());
      for (const draft of [
        removePart(made, "dmg1"),
        insertPart(made, heal, here).draft,
        duplicatePart(made, "dmg1").draft,
        duplicatePart(insertPart(made, heal, here).draft, "dmg1").draft,
      ]) {
        expect([raresOf(draft), errorsOf(draft)]).toEqual([["action.instant_defeat 20%"], []]);
      }
      expect(removePart(made, "dmg1").description).toBe("20%で相手を倒す。");
    });

    test("もう運だめしの先にあるときは、その確率を下げる", () => {
      const lucky = insertPart(starter(), partOf("branch", "chance"), here).draft;
      const made = pressed(deadly(lucky));
      expect(made.effectGraph.nodes).toHaveLength(lucky.effectGraph.nodes.length + 1);
      expect(made.description).toBe("火の8ダメージを与える。20%で相手を倒す。");
      expect(judged(made)).toBeUndefined();
      // 外れたときの効果は、即死が決まらないぶん、起こりやすくなる
      const bow = copyOf(cardNamed("熾天使の弓"));
      const often = { ...bow, effectGraph: structuredClone(bow.effectGraph) };
      for (const { type, params } of often.effectGraph.nodes) {
        if (type === "cond.chance") Object.assign(params, { probability: 0.5 });
      }
      expect(raresOf(pressed(often))).toEqual([
        "action.instant_defeat 20%",
        "action.deal_damage 80%",
      ]);
      expect(pressed(often).effectGraph.nodes).toHaveLength(bow.effectGraph.nodes.length);
    });

    test("ほかの効果もいっしょに起こる運だめしは変えずに、即死だけを起こりにくくする", () => {
      const tears = copyOf(cardNamed("運命の涙"));
      const made = pressed(deadly(tears));
      expect(made.description).toBe(`${tears.description}20%で相手を倒す。`);
      expect(raresOf(made)).toEqual([
        "action.heal 50%",
        "action.deal_damage 50%",
        "action.instant_defeat 20%",
      ]);
      expect(judged(made)).toBeUndefined();
    });

    test("防具にしてあったカードは、もとの効果に戻してから、MPと引きやすさを合わせる", () => {
      const draft = deadly();
      const back = pressed(changeCategory(draft, "armor"));
      expect(back).toMatchObject({
        category: "miracle",
        costMp: draft.costMp,
        description: "火の8ダメージを与える。20%で相手を倒す。",
      });
      expect(judged(back)?.code).toBe("COST_TOO_LOW");
      const { costMp, drawWeight } = pressed(draft);
      expect(pressed(back)).toEqual({ ...back, costMp, drawWeight });
      expect(judged(pressed(back))).toBeUndefined();
    });
  });

  describe("数を下げても足りないとき", () => {
    const grown = (draft: Draft, ...parts: Array<ReturnType<typeof partOf>>) =>
      parts.reduce((made, part) => insertPart(made, part, here).draft, draft);
    const sweep = partOf("attack", "sweep");
    const [hell, heaven] = [partOf("status", "hell"), partOf("status", "heaven")];
    const actionFor = (draft: Draft) => judged(draft)?.fix?.action;

    test("強すぎる部品だけが外れる。残りはつながったまま、並べ直しになる", () => {
      const draft = grown(starter(), hell, heaven);
      expect(actionFor(draft)).toBe("「地獄病」を外す");
      const made = pressed(draft);
      expect(made.description).toBe("火の8ダメージを与える。相手に天上病をつける。");
      expect([judged(made), errorsOf(made)]).toEqual([undefined, []]);
      expect(playedAt(made)).toEqual(["30", "22 heaven", "30", "30"]);
      expect(made.effectGraph.nodes.some(({ position }) => position)).toBe(false);
    });

    test("ひとりに向けるときは、いっしょに届く病も、説明文も合わせる", () => {
      const draft = grown(starter(), sweep, hell);
      expect(actionFor(draft)).toBe("相手をひとりにし、ダメージを7まで下げる");
      const made = pressed(draft);
      expect(made.description).toBe("火の7ダメージを与える。相手に地獄病をつける。");
      expect(playedAt(made)).toEqual(["30", "23 hell", "30", "30"]);
      for (const mode of ["all_enemies", "all_alive"] as const) {
        const own = { ...aimedAt(draft, "sel1", mode), description: "全員を8の炎で包む。" };
        expect(pressed(own).description).toBe("相手を7の炎で包む。");
      }
    });

    test("部品をいくつ足したカードも、1回押せば作れて、説明文もそのとおりになる", () => {
      let dice = { prngState: 20261226, value: 0 };
      const pick = <T>(items: readonly T[]): T => {
        dice = nextInt(dice, items.length);
        return items[dice.value] as T;
      };
      const parts = PART_GROUPS.slice(0, 4).flatMap((group) => group.parts);
      const effects = parts.filter(({ key }) => key !== "defeat");
      const fixFor = (draft: Draft) =>
        evaluateCardBalance(draft, DEFAULT_BALANCE_CONFIG).violations.find(
          ({ severity }) => severity !== "info",
        )?.fix;
      const sentencesOf = (text: string) => text.split("。").toSorted();
      const seen = { 外す: 0, ひとりに: 0, 守を足す: 0 };
      for (let i = 0; i < 400; i += 1) {
        const added = Array.from({ length: 2 + (i % 6) }, () => pick(effects));
        const category = pick(["weapon", "armor", "miracle", "item"] as const);
        let draft = grown(changeCategory(starter(), category), ...added);
        if (i % 2 === 0) {
          const guards = draft.effectGraph.nodes.filter(isGuard);
          draft = guards.reduce((rest, { id }) => removePart(rest, id), draft);
        }
        const answered = new Set<string>();
        for (let fix = fixFor(draft); fix; fix = fixFor(draft)) {
          expect(answered).not.toContain(fix.reason);
          answered.add(fix.reason);
          const made = applyFix(draft, fix);
          expect(applyFix(made, fix)).toBe(made);
          expect(errorsOf(made)).toEqual([]);
          const told = made.effectGraph.nodes.map((node) => describePart(made, node)).join("");
          expect(sentencesOf(made.description)).toEqual(sentencesOf(told));
          if (fix.removes) seen.外す += 1;
          if (fix.isForOne) seen.ひとりに += 1;
          if (fix.guard) seen.守を足す += 1;
          draft = made;
        }
      }
      for (const count of Object.values(seen)) expect(count).toBeGreaterThan(10);
    });
  });
});

describe("作れるカードの目安", () => {
  type Draft = ReturnType<typeof starter>;
  const adviceFor = (draft: Draft) =>
    adviceOf(draft, evaluateCardBalance(draft, DEFAULT_BALANCE_CONFIG));
  const pressed = (draft: Draft) => {
    const fix = adviceFor(draft)?.fix;
    if (!fix) throw new Error(adviceFor(draft)?.message ?? "目安どおり");
    const made = applyFix(draft, fix);
    // 続けて2度押しても、「元に戻す」の回数は増えない
    expect(applyFix(made, fix)).toBe(made);
    return made;
  };
  const healing = insertPart(starter(), partOf("gain", "heal"), here).draft;

  test("値段は、押すと目安に合う", () => {
    expect(adviceFor(starter())).toBeUndefined();
    const { message, fix } = adviceFor(healing) ?? {};
    expect([message, fix?.action]).toEqual(["値段の目安は¥18", "合わせる"]);
    for (const price of [0, 17, 99]) {
      expect(pressed({ ...healing, price })).toEqual({ ...healing, price: 18 });
    }
    expect(adviceFor(pressed(healing))).toBeUndefined();
  });

  test("奇跡では、MPと値段のずれているほうだけを、1回で合わせる", () => {
    const miracle: Draft = { ...healing, category: "miracle", costMp: 8, price: 18 };
    expect(adviceFor(miracle)).toBeUndefined();
    for (const [costMp, price, message] of [
      [7, 18, "MPの目安は8以上"],
      [0, 12, "目安はMP8以上、値段¥18"],
      [8, 12, "値段の目安は¥18"],
    ] as const) {
      const draft = { ...miracle, costMp, price };
      expect(adviceFor(draft)?.message).toBe(message);
      expect(pressed(draft)).toEqual(miracle);
    }
    // 目安より高いMPは、そのままにする
    const heavy = { ...miracle, costMp: 30 };
    expect(adviceFor(heavy)).toBeUndefined();
    expect(pressed({ ...heavy, price: 12 })).toEqual(heavy);
  });

  test("公式カードの写しでも、変わるのはMPと値段だけで、お知らせは1回で消える", () => {
    const kinds = new Map<string, number>();
    for (const card of OFFICIAL_CARDS) {
      const draft = { ...copyOf(card), costMp: 0, price: 0 };
      if (!adviceFor(draft)?.fix) continue;
      const made = pressed(draft);
      expect(made).toEqual({ ...draft, costMp: made.costMp, price: made.price });
      expect(made.costMp > 0).toBe(card.category === "miracle");
      expect(adviceFor(made)).toBeUndefined();
      kinds.set(card.category, (kinds.get(card.category) ?? 0) + 1);
    }
    expect(kinds.get("miracle")).toBeGreaterThan(50);
    expect(kinds.get("weapon")).toBeGreaterThan(100);
  });

  test("守る部品の無い防具では、先にそのことを伝え、押すと「守」が付く", () => {
    const armor = changeCategory(healing, "armor");
    const guard = armor.effectGraph.nodes.find(({ type }) => type === "action.mitigate");
    const bare = removePart(armor, guard?.id ?? "");
    for (const draft of [bare, { ...healing, category: "armor" } as const]) {
      const { message, fix } = adviceFor(draft) ?? {};
      expect([message, fix?.action]).toEqual(["守る部品が無いと使えません", "「守」を足す"]);
      const made = pressed(draft);
      expect(made.description).toBe(`ダメージを4減らす。${draft.description}`);
      expect(draftToCandidateCard(made)).toMatchObject({ guard: 4, guardStyle: "block" });
      expect(errorsOf(made)).toEqual([]);
    }
    expect(guardWith(pressed(bare))).toEqual(guardWith(armor));
    expect(adviceFor(pressed(bare))?.fix?.action).toBe("合わせる");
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

    test(`枝分かれした先は、手前の部品にそろう（${vertical ? "縦" : "横"}）`, () => {
      const tears = copyOf(cardNamed("運命の涙"));
      const { draft, nodeId } = insertPart(tears, partOf("attack", "defeat"), here);
      const fix = { reason: "", action: "", chances: [{ nodeId, to: 0.2 }], numbers: [] };
      const { nodes } = arrange(applyFix(draft, fix).effectGraph, vertical);
      const linesOf = (...types: string[]) => {
        const spots = types.map((type) => nodes.findLast((node) => node.type === type)?.position);
        return [...new Set(spots.map((spot) => (vertical ? spot?.x : spot?.y)))];
      };
      const lucky = linesOf("action.heal", "cond.chance", "action.instant_defeat");
      const sure = linesOf("action.deal_damage", "vfx.emit");
      expect([lucky.length, sure.length]).toEqual([1, 1]);
      expect(lucky).not.toEqual(sure);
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
