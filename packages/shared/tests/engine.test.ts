import { describe, expect, test } from "bun:test";
import {
  type BattleEvent,
  createInitialMatchState,
  DEFAULT_MATCH_CONFIG,
  decideCpuCommand,
  type EffectGraphV1,
  getValidTargets,
  getWaitingPlayer,
  IR_VERSION,
  inferCardMechanics,
  type MatchState,
  maskEventsForPlayer,
  maskMatchStateForPlayer,
  OFFICIAL_REGISTRY,
  readReach,
  step,
  type TargetSelectMode,
} from "../src";
import { acceptAll, cardId, cardOf, defend, play, playerOf, setUp } from "./helpers";

/** a が武器で b を攻め、b が防ぐ */
function strike(weapons: string[], guards: string[], hand = guards) {
  const { nextState, events } = play(setUp([{ hand: weapons }, { hand }]), "a", weapons, {
    targetPlayerId: "b",
  });
  if (nextState.phase !== "defense_prompt") return { state: nextState, events, asked: false };
  const result = defend(nextState, "b", guards);
  return { state: result.nextState, events: [...events, ...result.events], asked: true };
}

const types = (events: BattleEvent[]) => events.map((event) => event.type);

describe("番の流れ", () => {
  test("はじめは手札9枚で、番のはじめに自動では増えない", () => {
    const state = setUp([{}, {}]);
    expect(DEFAULT_MATCH_CONFIG.initialHandSize).toBe(9);
    expect(state.players.map(({ hp, mp, gold }) => [hp, mp, gold])).toEqual([
      [40, 10, 20],
      [40, 10, 20],
    ]);
  });

  test("使った枚数だけ、番の終わりに授かる", () => {
    const start = setUp([
      { hand: ["鉄の剣", "吹き矢", "革の頭巾"] },
      { hand: ["鋼の板金鎧", "革の頭巾"] },
    ]);
    const attacked = play(start, "a", ["鉄の剣", "吹き矢"], { targetPlayerId: "b" }).nextState;
    expect(attacked.phase).toBe("defense_prompt");
    expect(attacked.pendingAttack?.baseDamage).toBe(11);
    // 攻撃が片づくまでは、減ったまま
    expect(playerOf(attacked, "a").hand).toHaveLength(1);
    const done = defend(attacked, "b", ["鋼の板金鎧", "革の頭巾"]).nextState;
    expect(playerOf(done, "a").hand).toHaveLength(3);
    expect(playerOf(done, "b").hand).toHaveLength(2);
    expect(playerOf(done, "b").hp).toBe(40);
    expect(getWaitingPlayer(done)?.id).toBe("b");
  });

  test("元の局面は書き換えない", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, {}]);
    const before = structuredClone(start);
    play(start, "a", ["鉄の剣"], { targetPlayerId: "b" });
    expect(start).toEqual(before);
  });

  test("祈ると、武器が無いときだけ1枚授かる", () => {
    const pray = (hand: string[]) =>
      playerOf(
        step(setUp([{ hand }, {}]), { type: "pray", playerId: "a" }, OFFICIAL_REGISTRY).nextState,
        "a",
      ).hand.length;
    expect(pray(["革の頭巾"])).toBe(2);
    expect(pray(["革の頭巾", "鉄の剣"])).toBe(2);
  });

  test("防具は自分の番に捨てて引き直せるが、武器は捨てられない", () => {
    const start = setUp([{ hand: ["革の頭巾", "鋼の板金鎧", "鉄の剣"] }, {}]);
    const discard = (cardIndexes: number[]) =>
      step(start, { type: "discard", playerId: "a", cardIndexes }, OFFICIAL_REGISTRY).nextState;
    const after = playerOf(discard([0, 1]), "a");
    expect(after.hand).toHaveLength(3);
    expect(after.hand[0]?.id).toBe(cardId("鉄の剣"));
    expect(() => discard([2])).toThrow();
    expect(() => discard([0, 0])).toThrow();
  });

  test("番でない人や、防いでいる途中の別の手は受け付けない", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, { hand: ["革の頭巾", "鉄の剣"] }]);
    expect(() => play(start, "b", ["鉄の剣"])).toThrow();
    expect(() => play(start, "a", ["革の頭巾"])).toThrow();
    const attacked = play(start, "a", ["鉄の剣"], { targetPlayerId: "b" }).nextState;
    expect(() => play(attacked, "b", ["鉄の剣"])).toThrow();
    expect(() => defend(attacked, "a")).toThrow();
  });
});

describe("攻撃と守り", () => {
  const hpAfter = (weapons: string[], guards: string[]) =>
    playerOf(strike(weapons, guards).state, "b").hp;

  test("攻撃から守を引いた分だけHPが減る", () => {
    expect(hpAfter(["青銅の棍棒"], ["革の頭巾"])).toBe(32);
    expect(hpAfter(["青銅の棍棒"], ["鋼の板金鎧", "鉄の鎖帷子"])).toBe(40);
    expect(hpAfter(["大地の槌"], ["古樹の盾"])).toBe(34);
  });

  test("合わない属性の防具は使えない", () => {
    const attacked = play(
      setUp([{ hand: ["紅蓮の刃"] }, { hand: ["革の頭巾", "氷河の大盾"] }]),
      "a",
      ["紅蓮の刃"],
    ).nextState;
    expect(() => defend(attacked, "b", ["革の頭巾"])).toThrow();
    expect(playerOf(defend(attacked, "b", ["氷河の大盾"]).nextState, "b").hp).toBe(38);
  });

  test("防げるカードが無くても、人には受け止める間があり、コンピューターにはそのまま当たる", () => {
    const { state, asked } = strike(["紅蓮の刃"], [], ["革の頭巾", "鋼の板金鎧"]);
    expect(asked).toBe(true);
    expect(playerOf(state, "b").hp).toBe(31);

    const start = setUp([{ hand: ["紅蓮の刃"] }, { hand: ["革の頭巾"], isCpu: true }]);
    const { nextState } = play(start, "a", ["紅蓮の刃"]);
    expect(nextState.phase).toBe("action_select");
    expect(playerOf(nextState, "b").hp).toBe(31);
  });

  test("光は守で防げないが、特別な防具なら防げる", () => {
    expect(() => strike(["星詠みの杖"], ["聖光の鏡盾"])).toThrow();
    const { state } = strike(["星詠みの杖"], ["鏡面の反射盾"]);
    expect(playerOf(state, "b").hp).toBe(40);
  });

  test("闇は、防ぎきれば無事で、少しでも通れば倒れる", () => {
    expect(hpAfter(["闇影の短剣"], ["革の頭巾"])).toBe(40);
    const { state, events } = strike(["闇影の短剣"], [], ["革の頭巾"]);
    expect(state.winnerId).toBe("a");
    expect(types(events)).toContain("damage.instant_defeat");
  });

  test("ダメージを受けた相手だけに、病や災いがつく", () => {
    expect(playerOf(strike(["蒼水の槍"], []).state, "b").statuses[0]?.statusId).toBe("cold");
    expect(playerOf(strike(["蒼水の槍"], ["紅蓮の羽織"]).state, "b").statuses).toEqual([]);
  });

  test("反動で自分のHPも減るが、反動では倒れない", () => {
    const start = setUp([{ hp: 3, hand: ["邪神の大剣"] }, { hp: 18 }]);
    const done = acceptAll(play(start, "a", ["邪神の大剣"]).nextState);
    expect(playerOf(done, "a").hp).toBe(1);
    expect(done.winnerId).toBe("a");
  });

  test("はね返した攻撃は攻撃した人に届き、その人も防げる", () => {
    const start = setUp([{ hand: ["青銅の棍棒", "革の頭巾"] }, { hand: ["鏡面の反射盾"] }]);
    const attacked = play(start, "a", ["青銅の棍棒"]).nextState;
    const returned = defend(attacked, "b", ["鏡面の反射盾"]).nextState;
    expect(getWaitingPlayer(returned)?.id).toBe("a");
    const done = defend(returned, "a", ["革の頭巾"]).nextState;
    expect(playerOf(done, "a").hp).toBe(32);
    expect(playerOf(done, "b").hp).toBe(40);
    expect(getWaitingPlayer(done)?.id).toBe("b");
  });

  test("はね返し合いは、決まった回数で止まる", () => {
    const mirrors = Array.from({ length: 12 }, () => "鏡面の反射盾");
    let state = play(setUp([{ hand: ["鉄の剣", ...mirrors.slice(1)] }, { hand: mirrors }]), "a", [
      "鉄の剣",
    ]).nextState;
    const seen: BattleEvent[] = [];
    while (state.phase === "defense_prompt") {
      const result = defend(state, getWaitingPlayer(state)?.id ?? "", ["鏡面の反射盾"]);
      state = result.nextState;
      seen.push(...result.events);
    }
    expect(types(seen)).toContain("engine.limit_hit");
    expect(state.players.every((p) => p.hp === 40)).toBe(true);
  });

  test("全員を狙う攻撃は1人ずつ当たりはずれが決まり、暗雲の下では必ず当たる", () => {
    const outcomes = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const start = setUp([{ hand: ["矢の雨"] }, {}, {}, { statuses: ["gloom"] }], {}, seed);
      const done = acceptAll(play(start, "a", ["矢の雨"]).nextState);
      expect(playerOf(done, "d").hp).toBe(34);
      outcomes.add(playerOf(done, "b").hp * 100 + playerOf(done, "c").hp);
    }
    expect(outcomes.size).toBe(4);
  });

  test("閃光をあびた人は、1枚でしか防げない", () => {
    const start = setUp([
      { hand: ["青銅の棍棒"] },
      { hand: ["革の頭巾", "鉄の鎖帷子"], statuses: ["flash"] },
    ]);
    const attacked = play(start, "a", ["青銅の棍棒"]).nextState;
    expect(() => defend(attacked, "b", ["革の頭巾", "鉄の鎖帷子"])).toThrow();
    expect(playerOf(defend(attacked, "b", ["鉄の鎖帷子"]).nextState, "b").hp).toBe(34);
  });
});

describe("攻めにも守りにも使う札、相手を選べる札", () => {
  test("剣と盾は、自分の番には斬りつけ、攻撃されたときには防ぐ", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, { hand: ["剣と盾", "剣と盾"] }]);
    const guarded = defend(play(start, "a", ["鉄の剣"]).nextState, "b", ["剣と盾"]).nextState;
    expect(playerOf(guarded, "b").hp).toBe(38);
    const struck = acceptAll(play(guarded, "b", ["剣と盾"]).nextState);
    expect(playerOf(struck, "a").hp).toBe(32);
  });

  test("守りの奇跡はMPを払って防ぎ、手元に残る。自分の番には使えない", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, { hand: ["鉄壁の聖砦"], mp: 6 }]);
    const { nextState } = defend(play(start, "a", ["鉄の剣"]).nextState, "b", ["鉄壁の聖砦"]);
    const defender = playerOf(nextState, "b");
    expect([defender.hp, defender.mp]).toEqual([40, 1]);
    expect(defender.hand[0]).toMatchObject({ id: cardId("鉄壁の聖砦"), kept: true });
    expect(() => play(nextState, "b", ["鉄壁の聖砦"])).toThrow();
  });

  test("決まった属性だけを打ち消す盾は、ほかの攻撃には出せない", () => {
    expect(playerOf(strike(["星詠みの杖"], ["深淵の黒盾"]).state, "b").hp).toBe(40);
    expect(() => strike(["鉄の剣"], ["深淵の黒盾"])).toThrow();
  });

  test("回復や加護は、相手を選ばなければ自分に、選べばその人に届く", () => {
    const start = () =>
      setUp([
        { hand: ["生命の聖水瓶"], hp: 10, teamId: "x", statuses: ["fog"] },
        { hp: 10, teamId: "y" },
        { hp: 10, teamId: "x" },
      ]);
    expect(getValidTargets(start(), "a", cardOf("生命の聖水瓶"))).toEqual(["a", "c", "b"]);
    const hps = (targetPlayerId?: string) =>
      play(start(), "a", ["生命の聖水瓶"], { targetPlayerId }).nextState.players.map((p) => p.hp);
    expect(hps()).toEqual([20, 10, 10]);
    expect(hps("c")).toEqual([10, 10, 20]);
    expect(hps("b")).toEqual([10, 20, 10]);
  });
});

describe("奇跡と雑貨", () => {
  test("奇跡はMPを払い、使っても手元に残る", () => {
    const start = setUp([{ hand: ["癒しの霊泉"], hp: 20 }, {}]);
    const { nextState } = play(start, "a", ["癒しの霊泉"]);
    const actor = playerOf(nextState, "a");
    expect(actor.hp).toBe(30);
    expect(actor.mp).toBe(5);
    expect(actor.hand).toHaveLength(2);
    expect(actor.hand[0]).toEqual({ id: cardId("癒しの霊泉"), kept: true });
    const poor = setUp([{ hand: ["癒しの霊泉"], mp: 4 }, {}]);
    expect(() => play(poor, "a", ["癒しの霊泉"])).toThrow("MP");
  });

  test("手札がいっぱいなら、古い奇跡から手放す", () => {
    const kept = Array.from({ length: 12 }, () => ({ id: cardId("紅蓮の火球"), kept: true }));
    const start = setUp([{ hand: kept, mp: 3 }, {}]);
    const { hand } = playerOf(acceptAll(play(start, "a", ["紅蓮の火球"]).nextState), "a");
    expect(hand).toHaveLength(12);
    expect(hand.filter((held) => held.kept)).toHaveLength(11);
  });

  test("浄化の聖石鹸は病と災いを治し、加護は残す", () => {
    const start = setUp([
      {
        hand: ["浄化の聖石鹸"],
        statuses: ["hell", "fog", { statusId: "split", remainingTurns: 2 }],
      },
      {},
    ]);
    const { nextState } = play(start, "a", ["浄化の聖石鹸"]);
    expect(playerOf(nextState, "a").statuses.map((s) => s.statusId)).toEqual(["split"]);
  });
});

describe("病と災い", () => {
  test("病は番の終わりにHPを動かし、重ねると悪化して、最後は召される", () => {
    const hpAfterTurn = (statusId: string) =>
      playerOf(
        step(
          setUp([{ statuses: [statusId], hand: ["鉄の剣"] }, {}]),
          { type: "pray", playerId: "a" },
          OFFICIAL_REGISTRY,
        ).nextState,
        "a",
      ).hp;
    expect(["cold", "fever", "hell", "heaven"].map(hpAfterTurn)).toEqual([39, 38, 35, 45]);

    const curse = (statusId: string) =>
      play(setUp([{ hand: ["疫病の風"] }, { statuses: [statusId] }]), "a", ["疫病の風"]).nextState;
    expect(playerOf(curse("cold"), "b").statuses[0]?.statusId).toBe("fever");
    expect(playerOf(curse("hell"), "b").statuses[0]?.statusId).toBe("heaven");
    expect(curse("heaven").winnerId).toBe("a");
  });

  test("霧の中では、狙った人と違う人に当たることがあり、数字も見えない", () => {
    const hit = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const start = setUp([{ hand: ["鉄の剣"], statuses: ["fog"] }, {}, {}], {}, seed);
      const { nextState } = play(start, "a", ["鉄の剣"], { targetPlayerId: "b" });
      hit.add(getWaitingPlayer(nextState)?.id ?? "");
    }
    expect([...hit].sort()).toEqual(["b", "c"]);

    const view = maskMatchStateForPlayer(
      setUp([{ statuses: ["fog"] }, { statuses: ["cold"] }]),
      "a",
      OFFICIAL_REGISTRY,
    );
    expect(view.players[0]?.hp).toBe(40);
    expect(view.players[1]).toMatchObject({ hidden: true, hp: 0, mp: 0, gold: 0, statuses: [] });
  });

  test("夢の中では、授かったカードが同じ種類の別のカードに見え、治ると本当の姿に戻る", () => {
    let dreamed = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const start = setUp(
        [{ hand: ["革の頭巾", "鋼の板金鎧"], statuses: ["dream"] }, {}],
        {},
        seed,
      );
      const { nextState } = step(
        start,
        { type: "discard", playerId: "a", cardIndexes: [0, 1] },
        OFFICIAL_REGISTRY,
      );
      for (const held of playerOf(nextState, "a").hand) {
        if (!held.seenAs) continue;
        dreamed += 1;
        const real = OFFICIAL_REGISTRY.cards[held.id];
        const seen = OFFICIAL_REGISTRY.cards[held.seenAs];
        expect(seen?.category).toBe(real?.category as never);
        expect(seen?.isPlus).toBe(real?.isPlus as never);
      }
      const view = maskMatchStateForPlayer(nextState, "a", OFFICIAL_REGISTRY);
      expect(JSON.stringify(view.players)).not.toContain("seenAs");
    }
    expect(dreamed).toBeGreaterThan(5);

    const start = setUp([
      {
        hand: ["浄化の聖石鹸", { id: cardId("鉄の剣"), seenAs: cardId("ハチェット") }],
        statuses: ["dream"],
      },
      {},
    ]);
    const cured = playerOf(play(start, "a", ["浄化の聖石鹸"]).nextState, "a");
    expect(cured.hand[0]).toEqual({ id: cardId("鉄の剣") });
  });
});

describe("加護", () => {
  const blessed = (statusId: string, remainingTurns = 2) => ({
    statuses: [{ statusId, remainingTurns }],
  });

  test("隠密の人はひとりを狙う攻撃を受けないが、全員への攻撃は受ける", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, blessed("stealth"), {}]);
    const view = maskMatchStateForPlayer(start, "a", OFFICIAL_REGISTRY);
    expect(view.validTargetsByCardIndex[0]).toEqual(["c"]);
    expect(playerOf(play(start, "a", ["鉄の剣"], { targetPlayerId: "b" }).nextState, "b").hp).toBe(
      40,
    );
    const alone = setUp([{ hand: ["鉄の剣"] }, blessed("stealth")]);
    expect(() => play(alone, "a", ["鉄の剣"], { targetPlayerId: "b" })).toThrow();
  });

  test("挑発の人が狙いを引き受け、ダメージは半分になる", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, blessed("taunt"), {}]);
    const done = acceptAll(play(start, "a", ["鉄の剣"], { targetPlayerId: "c" }).nextState);
    expect([playerOf(done, "b").hp, playerOf(done, "c").hp]).toEqual([36, 40]);
  });

  test("分散は残っている全員で、チーム戦では味方と分け合う", () => {
    const hps = (state: MatchState) => acceptAll(state).players.map((p) => p.hp);
    const alone = setUp([{ hand: ["青銅の棍棒"] }, blessed("split"), {}]);
    expect(hps(play(alone, "a", ["青銅の棍棒"], { targetPlayerId: "b" }).nextState)).toEqual([
      37, 35, 37,
    ]);
    const teams = setUp([
      { hand: ["青銅の棍棒"], teamId: "x" },
      { ...blessed("split"), teamId: "y" },
      { teamId: "x" },
      { teamId: "y" },
    ]);
    expect(hps(play(teams, "a", ["青銅の棍棒"], { targetPlayerId: "b" }).nextState)).toEqual([
      40, 34, 40, 35,
    ]);
  });

  test("加護は、自分の番が決まった回数来ると消える", () => {
    const pray = (state: MatchState) =>
      step(state, { type: "pray", playerId: getWaitingPlayer(state)?.id ?? "" }, OFFICIAL_REGISTRY)
        .nextState;
    let state = setUp([{ hand: ["蜃気楼の幻影"] }, {}]);
    state = play(state, "a", ["蜃気楼の幻影"]).nextState;
    expect(playerOf(state, "a").statuses).toHaveLength(1);
    state = pray(state);
    expect(playerOf(state, "a").statuses).toHaveLength(0);
  });
});

describe("取引", () => {
  test("売ると、相手は¥・MP・HPの順に払わされ、カードが移る", () => {
    const start = setUp([{ hand: ["売る", "騎士の大槍"] }, { gold: 10, mp: 4, hand: [] }]);
    const { nextState, events } = play(start, "a", ["売る", "騎士の大槍"], {
      targetPlayerId: "b",
    });
    const buyer = playerOf(nextState, "b");
    expect([buyer.gold, buyer.mp, buyer.hp]).toEqual([0, 0, 37]);
    expect(buyer.hand).toEqual([{ id: cardId("騎士の大槍") }]);
    expect(playerOf(nextState, "a").gold).toBe(37);
    // 補充されるのは「売る」の1枚だけ
    expect(playerOf(nextState, "a").hand).toHaveLength(1);
    expect(types(events)).toContain("trade.sold");
  });

  test("払いきれない相手は倒れ、起こした奇跡は売れない", () => {
    const start = setUp([{ hand: ["売る", "騎士の大槍"] }, { gold: 0, mp: 0, hp: 9 }]);
    expect(play(start, "a", ["売る", "騎士の大槍"]).nextState.winnerId).toBe("a");
    const kept = setUp([{ hand: ["売る", { id: cardId("紅蓮の火球"), kept: true }] }, {}]);
    expect(() => play(kept, "a", ["売る", "紅蓮の火球"])).toThrow();
    expect(() => play(start, "a", ["売る"])).toThrow();
  });

  test("買うと¥が動いてカードが移り、足りなければ買えない", () => {
    const start = setUp([{ hand: ["買う"] }, { hand: ["鉄の剣"] }]);
    const bought = play(start, "a", ["買う"]).nextState;
    expect(playerOf(bought, "a").hand[0]).toEqual({ id: cardId("鉄の剣") });
    expect([playerOf(bought, "a").gold, playerOf(bought, "b").gold]).toEqual([10, 30]);

    const poor = setUp([{ hand: ["買う"], gold: 3 }, { hand: ["鉄の剣"] }]);
    const { nextState, events } = play(poor, "a", ["買う"]);
    expect(types(events)).toContain("trade.failed");
    expect(playerOf(nextState, "b").hand).toEqual([{ id: cardId("鉄の剣") }]);
    expect(playerOf(nextState, "a").gold).toBe(3);
  });

  test("両替は合計が同じ分け方だけを受け付ける", () => {
    const start = setUp([{ hand: ["両替"] }, {}]);
    const split = (hp: number, mp: number, gold: number) =>
      playerOf(play(start, "a", ["両替"], { split: { hp, mp, gold } }).nextState, "a");
    expect(split(60, 5, 5)).toMatchObject({ hp: 60, mp: 5, gold: 5 });
    expect(() => split(61, 5, 5)).toThrow();
    expect(() => split(0, 35, 35)).toThrow();
    expect(() => split(72, -1, -1)).toThrow();
    expect(() => play(start, "a", ["両替"])).toThrow();
  });
});

describe("終末", () => {
  test("終末が来ると授かるのは武器だけになり、悪魔がHPを奪う", () => {
    const start = setUp([{}, {}], { initialHandSize: 1 });
    start.turn = start.doomTurn - 1;
    let state = start;
    const seen: BattleEvent[] = [];
    for (let i = 0; i < 40 && state.phase !== "finished"; i++) {
      const id = getWaitingPlayer(state)?.id ?? "";
      const player = playerOf(state, id);
      player.hand = [{ id: cardId("革の頭巾") }];
      const result = step(state, { type: "pray", playerId: id }, OFFICIAL_REGISTRY);
      state = result.nextState;
      seen.push(...result.events);
    }
    expect(types(seen).filter((type) => type === "doom.started")).toHaveLength(1);
    expect(types(seen)).toContain("doom.struck");
    const drawn = seen.filter((event) => event.type === "card.drawn").slice(1);
    for (const { cardId: id = "" } of drawn) {
      expect(OFFICIAL_REGISTRY.cards[id]?.category).toBe("weapon");
    }
    expect(state.phase).toBe("finished");
  });
});

describe("見せる範囲", () => {
  test("手札の中身と、授かったカードは本人にだけ見える", () => {
    const start = setUp([{ hand: ["鉄の剣", "朝露の聖瓶"], hp: 30 }, { hand: ["古樹の盾"] }]);
    const { nextState, events } = play(start, "a", ["朝露の聖瓶"]);
    const mine = maskEventsForPlayer(events, "a").find((e) => e.type === "card.drawn");
    const theirs = maskEventsForPlayer(events, "b").find((e) => e.type === "card.drawn");
    expect(mine?.cardId).toBeDefined();
    expect(theirs?.cardId).toBeUndefined();
    expect(theirs?.message).toBe("Aはカードを1枚授かった");
    for (const event of maskEventsForPlayer(events, "b")) {
      expect(event.players?.find((p) => p.id === "a")?.hand).toBeUndefined();
    }
    const view = maskMatchStateForPlayer(nextState, "b", OFFICIAL_REGISTRY);
    expect(view.players[0]?.hand).toBeUndefined();
    expect(view.players[0]?.handCount).toBe(2);
    expect(view.players[1]?.hand).toHaveLength(1);
  });
});

describe("降参", () => {
  test("防いでいる途中で抜けても、対戦は先へ進む", () => {
    const start = setUp([{ hand: ["鉄の剣"] }, { hand: ["革の頭巾"] }, {}]);
    const attacked = play(start, "a", ["鉄の剣"], { targetPlayerId: "b" }).nextState;
    const { nextState } = step(attacked, { type: "surrender", playerId: "b" }, OFFICIAL_REGISTRY);
    expect(nextState.phase).toBe("action_select");
    expect(getWaitingPlayer(nextState)?.id).toBe("c");
  });

  test("最後のひとりになったら勝ち", () => {
    const { nextState } = step(
      setUp([{}, {}]),
      { type: "surrender", playerId: "a" },
      OFFICIAL_REGISTRY,
    );
    expect(nextState.winnerId).toBe("b");
  });
});

describe("コンピューター", () => {
  test("どの人数でも、出す手はいつも正しく、対戦は必ず終わる", () => {
    const profiles = ["balanced", "aggressive", "tactical"] as const;
    for (const count of [2, 3, 4, 8]) {
      for (let seed = 1; seed <= 12; seed++) {
        let state = setUp(
          Array.from({ length: count }, () => ({})),
          {},
          seed * 31,
        );
        for (const [i, player] of state.players.entries()) {
          player.isCpu = true;
          player.cpuProfile = profiles[(i + seed) % 3];
          player.hand = FIRST_HAND.map((name) => ({ id: cardId(name) }));
        }
        let steps = 0;
        while (state.phase !== "finished" && steps < 4000) {
          const id = getWaitingPlayer(state)?.id ?? "";
          const command = decideCpuCommand(state, id, OFFICIAL_REGISTRY);
          expect(decideCpuCommand(state, id, OFFICIAL_REGISTRY)).toEqual(command);
          state = step(state, command, OFFICIAL_REGISTRY).nextState;
          for (const p of state.players) {
            expect(p.hand.length).toBeLessThanOrEqual(state.config.maxHandSize);
            expect(p.hp).toBeGreaterThanOrEqual(0);
          }
          steps += 1;
        }
        expect(state.phase).toBe("finished");
      }
    }
  });

  test("どの戦い方も、ほかの戦い方と大きな差がつかない", () => {
    const pairs = [
      ["tactical", "balanced"],
      ["tactical", "aggressive"],
      ["aggressive", "balanced"],
    ] as const;
    const matches = 200;
    for (const [one, other] of pairs) {
      let wins = 0;
      for (let seed = 0; seed < matches; seed++) {
        // 同じ手札で席を入れ替え、先手の有利を打ち消す
        const seats = seed % 2 ? [one, other] : [other, one];
        let state = createInitialMatchState({
          matchId: "m",
          seed: Math.floor(seed / 2) * 7919 + 1,
          config: DEFAULT_MATCH_CONFIG,
          registry: OFFICIAL_REGISTRY,
          players: seats.map((cpuProfile, i) => ({
            id: `cpu-${i}`,
            name: `CPU${i}`,
            isCpu: true,
            cpuProfile,
          })),
        });
        while (state.phase !== "finished") {
          const id = getWaitingPlayer(state)?.id ?? "";
          const command = decideCpuCommand(state, id, OFFICIAL_REGISTRY);
          state = step(state, command, OFFICIAL_REGISTRY).nextState;
        }
        if (state.players.find(({ id }) => id === state.winnerId)?.cpuProfile === one) wins += 1;
      }
      expect(wins / matches).toBeGreaterThan(0.33);
      expect(wins / matches).toBeLessThan(0.67);
    }
  });
});

const FIRST_HAND = [
  "鉄の剣",
  "紅蓮の刃",
  "吹き矢",
  "革の頭巾",
  "氷河の大盾",
  "鏡面の反射盾",
  "売る",
  "両替",
  "紅蓮の火球",
];

describe("工房のカードでも、札の数字と結果が合う", () => {
  type Node = EffectGraphV1["nodes"][number];
  const flow = (from: string, to: string, fromPort = "flow") => ({
    from,
    fromPort,
    to,
    toPort: "flow",
  });
  const hit = (id: string, amount: number, extra = {}): Node => ({
    id,
    type: "action.deal_damage",
    params: { amount, element: "none", kind: "flat", ...extra },
  });
  const start: Node = { id: "t", type: "trigger.on_event", params: { event: "action.declared" } };
  const graphOf = (nodes: Node[], edges: EffectGraphV1["edges"]): EffectGraphV1 => ({
    irVersion: IR_VERSION,
    id: "g",
    nodes: [start, ...nodes],
    edges,
  });
  const attackOf = (graph: EffectGraphV1) => inferCardMechanics(graph, "weapon");

  test("続けて当たるダメージは足し、分かれ道では大きいほうを取る", () => {
    const twice = graphOf([hit("a", 8), hit("b", 8)], [flow("t", "a"), flow("a", "b")]);
    expect(attackOf(twice).attack).toBe(16);
    const either = graphOf(
      [{ id: "c", type: "cond.chance", params: { probability: 0.5 } }, hit("a", 8), hit("b", 3)],
      [flow("t", "c"), flow("c", "a", "true"), flow("c", "b", "false")],
    );
    expect(attackOf(either).attack).toBe(8);
  });

  test("自分だけが受けるダメージは、攻撃に数えない", () => {
    const graph = graphOf(
      [hit("a", 8), { id: "s", type: "target.select", params: { mode: "self" } }],
      [flow("t", "a"), { from: "s", fromPort: "target", to: "a", toPort: "target" }],
    );
    expect(attackOf(graph)).toMatchObject({ isAttack: false, attack: 0, targetScope: "self" });
  });

  const aimNode = (id: string, mode: TargetSelectMode): Node => ({
    id,
    type: "target.select",
    params: { mode },
  });
  const aim = (from: string, to: string) => ({ from, fromPort: "target", to, toPort: "target" });

  test("狙いは、つないだ対象だけで決まる。対象の無い攻撃は、選んだ相手に向ける", () => {
    const heal: Node = { id: "h", type: "action.heal", params: { amount: 5, kind: "flat" } };
    const nodes = [hit("a", 8), heal, aimNode("s", "self"), aimNode("e", "all_enemies")];
    const wires = [flow("t", "a"), flow("a", "h"), aim("s", "h")];
    const graph = graphOf(nodes, wires);
    expect(attackOf(graph)).toMatchObject({ targetScope: "single", attack: 8 });
    const reachOf = readReach(graph, "weapon");
    expect(nodes.slice(0, 2).map(reachOf)).toEqual(["selected", "self"]);
    const swept = graphOf(nodes, [...wires, aim("e", "a")]);
    expect(attackOf(swept)).toMatchObject({ targetScope: "aoe", attack: 8 });
  });

  test("防いだときの反撃は、自分の番の攻撃や狙いに数えない", () => {
    const guard: Node = {
      id: "d",
      type: "trigger.on_event",
      params: { event: "defense.resolve" },
    };
    const back = hit("b", 5, { hitRate: 0.3 });
    const graph = graphOf(
      [hit("a", 8), aimNode("s", "selected"), guard, back, aimNode("e", "all_enemies")],
      [flow("t", "a"), aim("s", "a"), flow("d", "b"), aim("e", "b")],
    );
    expect(attackOf(graph)).toMatchObject({ targetScope: "single", attack: 8, hitRate: 1 });
    expect(readReach(graph, "weapon")(back)).toBe("all_enemies");
  });

  test("全員を狙う部品が1つあれば、ひとりに向けた攻撃も病も全員に届き、足した大きさで当たる", () => {
    const cold: Node = { id: "c", type: "status.apply", params: { statusId: "cold" } };
    const nodes = [hit("a", 8), hit("b", 5), cold, aimNode("s", "selected")];
    const graph = graphOf(
      [...nodes, aimNode("e", "all_enemies")],
      [
        ...[flow("t", "a"), flow("a", "b"), flow("b", "c")],
        ...[aim("s", "a"), aim("e", "b"), aim("s", "c")],
      ],
    );
    expect(nodes.slice(0, 3).map(readReach(graph, "weapon"))).toEqual([
      "all_enemies",
      "all_enemies",
      "all_enemies",
    ]);
    const sword = cardOf("鉄の剣");
    const card = { ...sword, effectGraph: graph, ...attackOf(graph) };
    const registry = {
      ...OFFICIAL_REGISTRY,
      cards: { ...OFFICIAL_REGISTRY.cards, [sword.id]: card },
    };
    const command = { type: "play_card", playerId: "a", cardIndex: 0 } as const;
    let state = step(setUp([{ hand: ["鉄の剣"] }, {}, {}]), command, registry).nextState;
    expect(state.pendingAttack).toMatchObject({ baseDamage: 13, targetPlayerIds: ["b", "c"] });
    for (const playerId of ["b", "c"]) {
      state = step(state, { type: "defend", playerId, cardIndexes: [] }, registry).nextState;
    }
    expect(state.players.map(({ hp }) => hp)).toEqual([40, 27, 27]);
    expect(state.players.map(({ statuses }) => statuses.length)).toEqual([0, 1, 1]);
  });

  test("割合の反動は、はじめの HP に対する大きさで受ける", () => {
    const state = setUp([{ hand: ["鉄の剣"], hp: 40 }, {}]);
    const sword = cardOf("鉄の剣");
    const effectGraph = graphOf(
      [hit("a", 8), hit("r", 0.2, { kind: "percent", selfDamage: true })],
      [flow("t", "a"), flow("a", "r")],
    );
    const registry = {
      ...OFFICIAL_REGISTRY,
      cards: { ...OFFICIAL_REGISTRY.cards, [sword.id]: { ...sword, effectGraph } },
    };
    const command = {
      type: "play_card",
      playerId: "a",
      cardIndex: 0,
      targetPlayerId: "b",
    } as const;
    expect(playerOf(step(state, command, registry).nextState, "a").hp).toBe(32);
  });

  /** a が攻め、b が守 30 と `nodes` の付いた防具で防ぐ */
  const counter = (
    setups: Parameters<typeof setUp>[0],
    mode: TargetSelectMode,
    nodes: Node[],
    edges: EffectGraphV1["edges"],
    seed?: number,
  ) => {
    const hood = cardOf("革の頭巾");
    const [a, b, ...rest] = setups;
    const hands = [{ ...a, hand: ["鉄の剣"] }, { ...b, hand: ["革の頭巾"] }, ...rest];
    const effectGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "g",
      nodes: [
        { id: "t", type: "trigger.on_event", params: { event: "defense.resolve" } },
        { id: "m", type: "action.mitigate", params: { amount: 30 } },
        { id: "s", type: "target.select", params: { mode } },
        ...nodes,
      ],
      edges: [
        flow("t", "m"),
        { from: "s", fromPort: "target", to: "a", toPort: "target" },
        ...edges,
      ],
    };
    const registry = {
      ...OFFICIAL_REGISTRY,
      cards: { ...OFFICIAL_REGISTRY.cards, [hood.id]: { ...hood, effectGraph } },
    };
    const state = setUp(hands, {}, seed);
    const attacked = play(state, "a", ["鉄の剣"], { targetPlayerId: "b" }).nextState;
    return step(attacked, { type: "defend", playerId: "b", cardIndexes: [0] }, registry);
  };

  test("防具の「敵全員」は、攻撃した人に当たり、防いだ人と味方には当たらない", () => {
    const teams = ["x", "y", "x", "y"].map((teamId) => ({ hp: 40, teamId }));
    const { players } = counter(teams, "all_enemies", [hit("a", 5)], [flow("m", "a")]).nextState;
    expect(players.map(({ hp }) => hp)).toEqual([35, 40, 35, 40]);
  });

  test("防具の「自分のHP」は防いだ人の、「相手のHP」は攻撃した人のHPを見る", () => {
    const isHurt = (left: string, hpOfA: number, hpOfB: number) => {
      const low: Node = { id: "c", type: "cond.compare", params: { op: "<=", left, right: 10 } };
      const edges = [flow("m", "c"), flow("c", "a", "true")];
      const setups = [{ hp: hpOfA }, { hp: hpOfB }];
      const { nextState } = counter(setups, "attacker", [low, hit("a", 5)], edges);
      return playerOf(nextState, "a").hp < hpOfA;
    };
    expect(isHurt("$actor.hp", 30, 8)).toBe(true);
    expect(isHurt("$actor.hp", 8, 30)).toBe(false);
    expect(isHurt("$target.hp", 8, 30)).toBe(true);
    expect(isHurt("$target.hp", 30, 8)).toBe(false);
  });

  test("防具の反撃にも、当たりはずれがある。暗雲の下では必ず当たる", () => {
    const hits = (statuses: string[]) =>
      Array.from({ length: 100 }, (_, seed) => {
        const setups = [{ hp: 40, statuses }, { hp: 40 }];
        const nodes = [hit("a", 5, { hitRate: 0.3 })];
        const result = counter(setups, "attacker", nodes, [flow("m", "a")], seed + 1);
        const isHit = playerOf(result.nextState, "a").hp < 40;
        expect(types(result.events).includes("attack.missed")).toBe(!isHit);
        return isHit;
      }).filter(Boolean).length;
    expect(hits([])).toBeGreaterThan(15);
    expect(hits([])).toBeLessThan(45);
    expect(hits(["gloom"])).toBe(100);
  });
});

describe("上限を超えない", () => {
  test("CPU の両替は、入りきらない分を MP に残す", () => {
    const state = setUp([{ hand: ["両替"], hp: 22, mp: 90, gold: 99, isCpu: true }, {}]);
    const { nextState } = step(
      state,
      decideCpuCommand(state, "a", OFFICIAL_REGISTRY),
      OFFICIAL_REGISTRY,
    );
    const { hp, mp, gold } = playerOf(nextState, "a");
    expect(hp + mp + gold).toBe(211);
    expect(Math.max(mp, gold)).toBeLessThanOrEqual(99);
  });

  test("奇跡だけで手札がいっぱいの人に売ると、いちばん古い奇跡が消える", () => {
    const kept = Array.from({ length: DEFAULT_MATCH_CONFIG.maxHandSize }, () => ({
      id: cardId("紅蓮の火球"),
      kept: true,
    }));
    const state = setUp([{ hand: ["売る", "鉄の剣"] }, { hand: kept }]);
    const { hand } = playerOf(
      play(state, "a", ["売る", "鉄の剣"], { targetPlayerId: "b" }).nextState,
      "b",
    );
    expect(hand).toHaveLength(DEFAULT_MATCH_CONFIG.maxHandSize);
    expect(hand.at(-1)?.id).toBe(cardId("鉄の剣"));
  });

  test("関係のない人が抜けても、防御をたずね直さない", () => {
    const state = play(setUp([{ hand: ["鉄の剣"] }, {}, {}]), "a", ["鉄の剣"], {
      targetPlayerId: "b",
    }).nextState;
    expect(state.phase).toBe("defense_prompt");
    const { nextState, events } = step(
      state,
      { type: "surrender", playerId: "c" },
      OFFICIAL_REGISTRY,
    );
    expect(nextState.phase).toBe("defense_prompt");
    expect(events.some((event) => event.type === "defense.prompted")).toBe(false);
  });
});
