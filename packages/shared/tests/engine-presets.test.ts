import { describe, expect, test } from "bun:test";
import { type BalanceConfig, evaluateCardBalance } from "../src/balance";
import {
  type BattleEvent,
  createInitialMatchState,
  decideCpuCommand,
  ELEMENT_ADVANTAGE_MULTIPLIER,
  ELEMENT_DISADVANTAGE_MULTIPLIER,
  getElementMultiplier,
  getValidTargets,
  LIGHT_DARK_MULTIPLIER,
  type MatchConfig,
  type MatchState,
  maskMatchStateForPlayer,
  NEUTRAL_MULTIPLIER,
  simulateCardTrials,
  step,
} from "../src/engine";
import { validateEffectGraph } from "../src/ir";
import {
  createOfficialRegistry,
  OFFICIAL_CARDS,
  OFFICIAL_REGISTRY,
  OFFICIAL_STATUSES,
} from "../src/presets";
import { vfxPresetV1Schema } from "../src/vfx";

const DEFAULT_MATCH_CONFIG: MatchConfig = {
  defaultHp: 40,
  maxHpCap: 99,
  defaultMp: 10,
  maxMpCap: 99,
  defaultGold: 20,
  initialHandSize: 6,
  maxHandSize: 9,
  turnDraw: 1,
  turnIncome: 1,
  engineMaxSteps: 64,
  engineMaxChainDepth: 8,
};

const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  baseMaxHp: 40,
  standardHpRatioCap: 0.8,
  maxStandardPower: 24,
  exceptionMaxProcRate: 0.2,
  exceptionMinCost: 12,
  exceptionMaxDrawWeight: 10,
};

function runCpuMatchToFinish(
  seed: number,
  playerCount: number,
  maxActions = 400,
): { finalState: MatchState; events: BattleEvent[]; actions: number } {
  const registry = createOfficialRegistry();
  const profiles = ["balanced", "aggressive", "tactical"] as const;
  const elements = ["fire", "water", "wood", "earth", "light", "dark"] as const;

  let state = createInitialMatchState({
    matchId: `cpu-match-${seed}-${playerCount}`,
    seed,
    players: Array.from({ length: playerCount }, (_, idx) => ({
      id: `p${idx + 1}`,
      name: `CPU ${idx + 1}`,
      isCpu: true,
      cpuProfile: profiles[idx % profiles.length],
      element: elements[idx % elements.length],
    })),
    config: DEFAULT_MATCH_CONFIG,
    registry,
  });

  const events: BattleEvent[] = [];
  let actions = 0;

  while (state.phase !== "finished" && actions < maxActions) {
    const actorId =
      state.phase === "defense_prompt" && state.pendingAttack
        ? state.pendingAttack.targetPlayerIds[state.pendingAttack.currentDefenseIndex]
        : state.players[state.activePlayerIndex]?.id;
    expect(actorId).toBeDefined();
    if (!actorId) break;

    const cmd = decideCpuCommand(state, actorId, registry);
    const result = step(state, cmd, registry);
    state = result.nextState;
    events.push(...result.events);
    actions += 1;
  }

  return { finalState: state, events, actions };
}

describe("Official presets validation & balance", () => {
  test("contains exactly 8 statuses and 36 cards with expected category breakdown", () => {
    expect(OFFICIAL_STATUSES).toHaveLength(8);
    expect(OFFICIAL_CARDS).toHaveLength(36);

    const statusIds = OFFICIAL_STATUSES.map((s) => s.id);
    expect(statusIds).toEqual([
      "poison",
      "cold",
      "fog",
      "flash",
      "hell_disease",
      "taunt_redirect",
      "stealth_untargetable",
      "damage_split",
    ]);

    const weapons = OFFICIAL_CARDS.filter((c) => c.category === "weapon");
    const armors = OFFICIAL_CARDS.filter((c) => c.category === "armor");
    const miracles = OFFICIAL_CARDS.filter(
      (c) => c.category === "miracle" && c.tier === "standard",
    );
    const items = OFFICIAL_CARDS.filter((c) => c.category === "item");
    const exceptions = OFFICIAL_CARDS.filter((c) => c.tier === "exception");

    expect(weapons).toHaveLength(12);
    expect(armors).toHaveLength(8);
    expect(miracles).toHaveLength(8);
    expect(items).toHaveLength(5);
    expect(exceptions).toHaveLength(3);
    expect(exceptions.map((c) => c.id)).toEqual([
      "card_ascension_bow",
      "card_eclipse_nova",
      "card_divine_verdict",
    ]);
  });

  test("all 8 official statuses pass validateEffectGraph and vfxPresetV1Schema", () => {
    for (const status of OFFICIAL_STATUSES) {
      const irRes = validateEffectGraph(status.effectGraph);
      expect(irRes.ok, `Status ${status.id} failed IR validation`).toBe(true);
      if (status.vfxPreset) {
        const vfxRes = vfxPresetV1Schema.safeParse(status.vfxPreset);
        expect(vfxRes.success, `Status ${status.id} failed VFX validation`).toBe(true);
      }
    }
  });

  test("all 36 official cards pass validateEffectGraph, vfxPresetV1Schema, and evaluateCardBalance", () => {
    for (const card of OFFICIAL_CARDS) {
      const irRes = validateEffectGraph(card.effectGraph);
      expect(irRes.ok, `Card ${card.id} failed IR validation`).toBe(true);

      const vfxRes = vfxPresetV1Schema.safeParse(card.vfxPreset);
      expect(vfxRes.success, `Card ${card.id} failed VFX validation`).toBe(true);

      const report = evaluateCardBalance(
        {
          effectGraph: card.effectGraph,
          costMp: card.costMp,
          costGold: card.costGold,
          drawWeight: card.drawWeight,
          category: card.category,
        },
        DEFAULT_BALANCE_CONFIG,
      );

      expect(report.tier, `Card ${card.id} tier mismatch`).toBe(card.tier);
      expect(report.valid, `Card ${card.id} violations: ${JSON.stringify(report.violations)}`).toBe(
        true,
      );

      if (card.tier === "exception") {
        expect(report.effectiveProcRate).toBeLessThanOrEqual(
          DEFAULT_BALANCE_CONFIG.exceptionMaxProcRate,
        );
        expect(card.costMp + card.costGold).toBeGreaterThanOrEqual(
          DEFAULT_BALANCE_CONFIG.exceptionMinCost,
        );
        expect(card.drawWeight).toBeLessThanOrEqual(DEFAULT_BALANCE_CONFIG.exceptionMaxDrawWeight);
      }
    }
  });
});

describe("Elements matrix", () => {
  test("computes 7-element advantage multipliers", () => {
    expect(getElementMultiplier("fire", "wood")).toBe(ELEMENT_ADVANTAGE_MULTIPLIER);
    expect(getElementMultiplier("wood", "earth")).toBe(ELEMENT_ADVANTAGE_MULTIPLIER);
    expect(getElementMultiplier("earth", "water")).toBe(ELEMENT_ADVANTAGE_MULTIPLIER);
    expect(getElementMultiplier("water", "fire")).toBe(ELEMENT_ADVANTAGE_MULTIPLIER);

    expect(getElementMultiplier("wood", "fire")).toBe(ELEMENT_DISADVANTAGE_MULTIPLIER);
    expect(getElementMultiplier("fire", "water")).toBe(ELEMENT_DISADVANTAGE_MULTIPLIER);

    expect(getElementMultiplier("light", "dark")).toBe(LIGHT_DARK_MULTIPLIER);
    expect(getElementMultiplier("dark", "light")).toBe(LIGHT_DARK_MULTIPLIER);

    expect(getElementMultiplier("none", "fire")).toBe(NEUTRAL_MULTIPLIER);
    expect(getElementMultiplier("fire", "none")).toBe(NEUTRAL_MULTIPLIER);
    expect(getElementMultiplier("fire", "fire")).toBe(NEUTRAL_MULTIPLIER);
  });
});

describe("Determinism & core mechanics", () => {
  test("identical seed and commands produce identical final state and events", () => {
    const runA = runCpuMatchToFinish(42, 4);
    const runB = runCpuMatchToFinish(42, 4);

    expect(runA.finalState).toEqual(runB.finalState);
    expect(runA.events).toEqual(runB.events);
  });

  test("例外枠のカードも、設定なしでいつも引ける", () => {
    const registry = createOfficialRegistry();
    const drawn = new Set<string | undefined>();
    for (let seed = 1; seed <= 200; seed++) {
      const state = createInitialMatchState({
        matchId: `exc-${seed}`,
        seed,
        players: [
          { id: "p1", name: "A" },
          { id: "p2", name: "B" },
        ],
        config: DEFAULT_MATCH_CONFIG,
        registry,
      });
      for (const id of state.players.flatMap((p) => p.hand)) drawn.add(registry.cards[id]?.tier);
    }
    expect(drawn.has("exception")).toBe(true);
  });

  test("taunt_redirect redirects single-target attack to status owner in 3-player match", () => {
    const registry = createOfficialRegistry();
    const base = createInitialMatchState({
      matchId: "taunt-test",
      seed: 100,
      players: [
        { id: "p1", name: "Attacker" },
        { id: "p2", name: "Bystander" },
        { id: "p3", name: "Taunter" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const p1 = base.players[0];
    const p3 = base.players[2];
    if (!p1 || !p3) throw new Error("Missing players");
    p1.hand = ["card_iron_sword"];
    p3.statuses = [{ statusId: "taunt_redirect", remainingTurns: 2, stacks: 1, ownerId: "p3" }];

    const res = step(
      base,
      { type: "play_card", playerId: "p1", cardIndex: 0, targetPlayerId: "p2" },
      registry,
    );

    expect(res.nextState.phase).toBe("defense_prompt");
    expect(res.nextState.pendingAttack?.targetPlayerIds).toEqual(["p3"]);
    expect(res.events.some((e) => e.type === "target.redirected" && e.targetId === "p3")).toBe(
      true,
    );
  });

  test("stealth_untargetable excludes target from single-target while AoE still hits", () => {
    const registry = createOfficialRegistry();
    const base = createInitialMatchState({
      matchId: "stealth-test",
      seed: 200,
      players: [
        { id: "p1", name: "Attacker" },
        { id: "p2", name: "Visible" },
        { id: "p3", name: "Hidden" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const p1 = base.players[0];
    const p3 = base.players[2];
    if (!p1 || !p3) throw new Error("Missing players");
    p1.hand = ["card_iron_sword", "card_flare_storm"];
    p3.statuses = [
      { statusId: "stealth_untargetable", remainingTurns: 2, stacks: 1, ownerId: "p3" },
    ];

    const singleCard = registry.cards.card_iron_sword;
    const aoeCard = registry.cards.card_flare_storm;
    if (!singleCard || !aoeCard) throw new Error("Missing cards");

    expect(getValidTargets(base, "p1", singleCard)).toEqual(["p2"]);
    expect(getValidTargets(base, "p1", aoeCard)).toEqual(["p2", "p3"]);

    const aoeRes = step(base, { type: "play_card", playerId: "p1", cardIndex: 1 }, registry);
    expect(aoeRes.nextState.pendingAttack?.targetPlayerIds).toEqual(["p2", "p3"]);
  });

  test("damage_split divides incoming damage across all alive players", () => {
    const registry = createOfficialRegistry();
    const base = createInitialMatchState({
      matchId: "split-test",
      seed: 300,
      players: [
        { id: "p1", name: "Attacker" },
        { id: "p2", name: "SplitTarget" },
        { id: "p3", name: "Third" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const p1 = base.players[0];
    const p2 = base.players[1];
    if (!p1 || !p2) throw new Error("Missing players");
    p1.hand = ["card_iron_sword"]; // 6 damage
    p2.statuses = [{ statusId: "damage_split", remainingTurns: 2, stacks: 1, ownerId: "p2" }];

    const attack = step(
      base,
      { type: "play_card", playerId: "p1", cardIndex: 0, targetPlayerId: "p2" },
      registry,
    );
    const resolved = step(attack.nextState, { type: "defend", playerId: "p2" }, registry);

    expect(resolved.events.some((e) => e.type === "damage.split")).toBe(true);
    // 6 split across 3 alive players -> 2 each
    expect(resolved.nextState.players[0]?.hp).toBe(38);
    expect(resolved.nextState.players[1]?.hp).toBe(38);
    expect(resolved.nextState.players[2]?.hp).toBe(38);
  });

  test("hell_disease inverts healing into damage", () => {
    const registry = createOfficialRegistry();
    const base = createInitialMatchState({
      matchId: "hell-test",
      seed: 301,
      players: [
        { id: "p1", name: "Cursed" },
        { id: "p2", name: "Enemy" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const p1 = base.players[0];
    if (!p1) throw new Error("Missing player");
    p1.hand = ["card_potion"]; // heal 10
    p1.statuses = [{ statusId: "hell_disease", remainingTurns: 2, stacks: 1, ownerId: "p2" }];

    const res = step(base, { type: "play_card", playerId: "p1", cardIndex: 0 }, registry);
    expect(res.events.some((e) => e.type === "heal.inverted")).toBe(true);
    expect(res.nextState.players[0]?.hp).toBe(30);
  });

  test("armor mitigation, negate, reflect, and reflect x reflect loop guard", () => {
    const registry = createOfficialRegistry();

    // Mitigation test: 6 dmg - 5 wooden shield = 1 dmg
    const mitState = createInitialMatchState({
      matchId: "mit-test",
      seed: 400,
      players: [
        { id: "p1", name: "A" },
        { id: "p2", name: "B" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    if (!mitState.players[0] || !mitState.players[1]) throw new Error("Missing players");
    mitState.players[0].hand = ["card_iron_sword"];
    mitState.players[1].hand = ["card_wooden_shield"];
    const mitAtk = step(
      mitState,
      { type: "play_card", playerId: "p1", cardIndex: 0, targetPlayerId: "p2" },
      registry,
    );
    const mitDef = step(
      mitAtk.nextState,
      { type: "defend", playerId: "p2", cardIndex: 0 },
      registry,
    );
    expect(mitDef.nextState.players[1]?.hp).toBe(39);

    // Negate test
    const negState = createInitialMatchState({
      matchId: "neg-test",
      seed: 401,
      players: [
        { id: "p1", name: "A" },
        { id: "p2", name: "B" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    if (!negState.players[0] || !negState.players[1]) throw new Error("Missing players");
    negState.players[0].hand = ["card_iron_sword"];
    negState.players[1].hand = ["card_deflect_buckler"];
    const negAtk = step(
      negState,
      { type: "play_card", playerId: "p1", cardIndex: 0, targetPlayerId: "p2" },
      registry,
    );
    const negDef = step(
      negAtk.nextState,
      { type: "defend", playerId: "p2", cardIndex: 0 },
      registry,
    );
    expect(negDef.events.some((e) => e.type === "attack.negated")).toBe(true);
    expect(negDef.nextState.players[1]?.hp).toBe(40);

    // Reflect x Reflect infinite loop guard test
    const refState = createInitialMatchState({
      matchId: "reflect-loop-test",
      seed: 402,
      players: [
        { id: "p1", name: "A" },
        { id: "p2", name: "B" },
      ],
      config: { ...DEFAULT_MATCH_CONFIG, engineMaxChainDepth: 4 },
      registry,
    });
    if (!refState.players[0] || !refState.players[1]) throw new Error("Missing players");
    refState.players[0].hand = ["card_iron_sword", "card_mirror_cloak"];
    refState.players[1].hand = ["card_mirror_cloak", "card_mirror_cloak"];
    const refAtk = step(
      refState,
      { type: "play_card", playerId: "p1", cardIndex: 0, targetPlayerId: "p2" },
      registry,
    );
    const refRes = step(
      refAtk.nextState,
      { type: "defend", playerId: "p2", cardIndex: 0 },
      registry,
    );
    expect(refRes.events.some((e) => e.type === "attack.reflected")).toBe(true);
    expect(
      refRes.events.some((e) => e.type === "engine.limit_hit" && e.reason === "max_chain_depth"),
    ).toBe(true);
  });

  test("maskMatchStateForPlayer hides opponent hands while exposing handCount", () => {
    const registry = createOfficialRegistry();
    const state = createInitialMatchState({
      matchId: "mask-test",
      seed: 555,
      players: [
        { id: "p1", name: "Viewer" },
        { id: "p2", name: "Opponent" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });

    const view = maskMatchStateForPlayer(state, "p1", registry);
    expect(view.players[0]?.hand).toHaveLength(DEFAULT_MATCH_CONFIG.initialHandSize);
    expect(view.players[0]?.handCount).toBe(DEFAULT_MATCH_CONFIG.initialHandSize);
    expect(view.players[1]?.hand).toBeUndefined();
    expect(view.players[1]?.handCount).toBe(DEFAULT_MATCH_CONFIG.initialHandSize);
  });
});

describe("CPU-vs-CPU full matches", () => {
  test("1v1 CPU matches finish cleanly across multiple seeds", () => {
    for (const seed of [1, 7, 13, 99, 2026]) {
      const { finalState, events } = runCpuMatchToFinish(seed, 2);
      expect(finalState.phase).toBe("finished");
      if (finalState.winnerId === null) {
        expect(finalState.players.every((p) => !p.alive)).toBe(true);
      } else {
        expect(finalState.players.some((p) => p.id === finalState.winnerId && p.alive)).toBe(true);
      }
      expect(events.some((e) => e.type === "match.finished")).toBe(true);
    }
  });

  test("4-player CPU battles finish cleanly across multiple seeds", () => {
    for (const seed of [3, 19, 77, 1234]) {
      const { finalState, events } = runCpuMatchToFinish(seed, 4, 600);
      expect(finalState.phase).toBe("finished");
      if (finalState.winnerId === null) {
        expect(finalState.players.every((p) => !p.alive)).toBe(true);
      } else {
        expect(finalState.players.some((p) => p.id === finalState.winnerId && p.alive)).toBe(true);
      }
      expect(events.some((e) => e.type === "match.finished")).toBe(true);
    }
  });
});

describe("Team battle rules & simulateCardTrials", () => {
  test("team targeting excludes teammates and taunt_redirect only intercepts opposing teams", () => {
    const registry = createOfficialRegistry();
    const state = createInitialMatchState({
      matchId: "team-target-test",
      seed: 700,
      players: [
        { id: "a1", name: "A1", teamId: "teamA" },
        { id: "a2", name: "A2", teamId: "teamA" },
        { id: "b1", name: "B1", teamId: "teamB" },
        { id: "b2", name: "B2", teamId: "teamB" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const a1 = state.players[0];
    const a2 = state.players[1];
    const b2 = state.players[3];
    if (!a1 || !a2 || !b2) throw new Error("Missing players");

    a1.hand = ["card_iron_sword"];
    // Teammate a2 has taunt_redirect — must NOT redirect a1's attack!
    a2.statuses = [{ statusId: "taunt_redirect", remainingTurns: 2, stacks: 1, ownerId: "a2" }];

    const singleCard = registry.cards.card_iron_sword;
    const aoeCard = registry.cards.card_flare_storm;
    if (!singleCard || !aoeCard) throw new Error("Missing cards");

    expect(getValidTargets(state, "a1", singleCard)).toEqual(["b1", "b2"]);
    expect(getValidTargets(state, "a1", aoeCard)).toEqual(["b1", "b2"]);

    const noAllyTaunt = step(
      state,
      { type: "play_card", playerId: "a1", cardIndex: 0, targetPlayerId: "b1" },
      registry,
    );
    expect(noAllyTaunt.nextState.pendingAttack?.targetPlayerIds).toEqual(["b1"]);

    // Opposing team b2 has taunt_redirect — MUST redirect a1's attack from b1 to b2.
    b2.statuses = [{ statusId: "taunt_redirect", remainingTurns: 2, stacks: 1, ownerId: "b2" }];
    const enemyTaunt = step(
      state,
      { type: "play_card", playerId: "a1", cardIndex: 0, targetPlayerId: "b1" },
      registry,
    );
    expect(enemyTaunt.nextState.pendingAttack?.targetPlayerIds).toEqual(["b2"]);
    expect(
      enemyTaunt.events.some((e) => e.type === "target.redirected" && e.targetId === "b2"),
    ).toBe(true);
  });

  test("damage_split in team mode splits only among alive allies", () => {
    const registry = createOfficialRegistry();
    const state = createInitialMatchState({
      matchId: "team-split-test",
      seed: 701,
      players: [
        { id: "a1", name: "A1", teamId: "teamA" },
        { id: "a2", name: "A2", teamId: "teamA" },
        { id: "b1", name: "B1", teamId: "teamB" },
        { id: "b2", name: "B2", teamId: "teamB" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const a1 = state.players[0];
    const b1 = state.players[2];
    if (!a1 || !b1) throw new Error("Missing players");

    a1.hand = ["card_iron_sword"]; // 6 dmg
    b1.statuses = [{ statusId: "damage_split", remainingTurns: 2, stacks: 1, ownerId: "b1" }];

    const atk = step(
      state,
      { type: "play_card", playerId: "a1", cardIndex: 0, targetPlayerId: "b1" },
      registry,
    );
    const res = step(atk.nextState, { type: "defend", playerId: "b1" }, registry);

    expect(res.events.some((e) => e.type === "damage.split")).toBe(true);
    // 6 split across teamB (b1 & b2) -> 3 each; teamA untouched!
    expect(res.nextState.players[0]?.hp).toBe(40);
    expect(res.nextState.players[1]?.hp).toBe(40);
    expect(res.nextState.players[2]?.hp).toBe(37);
    expect(res.nextState.players[3]?.hp).toBe(37);
  });

  test("team victory sets winnerTeamId and winnerId to first alive teammate", () => {
    const registry = createOfficialRegistry();
    const state = createInitialMatchState({
      matchId: "team-win-test",
      seed: 702,
      players: [
        { id: "a1", name: "A1", teamId: "teamA" },
        { id: "a2", name: "A2", teamId: "teamA" },
        { id: "b1", name: "B1", teamId: "teamB" },
        { id: "b2", name: "B2", teamId: "teamB" },
      ],
      config: DEFAULT_MATCH_CONFIG,
      registry,
    });
    const b2 = state.players[3];
    if (!b2) throw new Error("Missing player");
    b2.alive = false;
    b2.hp = 0;

    const res = step(state, { type: "surrender", playerId: "b1" }, registry);
    expect(res.nextState.phase).toBe("finished");
    expect(res.nextState.winnerTeamId).toBe("teamA");
    expect(res.nextState.winnerId).toBe("a1");
  });

  test("simulateCardTrials is deterministic and returns bounded metrics", () => {
    const registry = createOfficialRegistry();
    const candidateCard = registry.cards.card_fire_blade;
    if (!candidateCard) throw new Error("Missing card_fire_blade");

    const run1 = simulateCardTrials({
      candidateCard,
      registry,
      config: DEFAULT_MATCH_CONFIG,
      trials: 12,
      mode: "1v1",
      seed: 1337,
    });
    const run2 = simulateCardTrials({
      candidateCard,
      registry,
      config: DEFAULT_MATCH_CONFIG,
      trials: 12,
      mode: "1v1",
      seed: 1337,
    });
    expect(run1).toEqual(run2);
    expect(run1.trials).toBe(12);
    expect(run1.mode).toBe("1v1");
    expect(run1.avgDamageDealt).toBeGreaterThanOrEqual(0);
    expect(run1.procRateObserved).toBeGreaterThanOrEqual(0);
    expect(run1.procRateObserved).toBeLessThanOrEqual(1);
    expect(run1.winRate).toBeGreaterThanOrEqual(0);
    expect(run1.winRate).toBeLessThanOrEqual(1);
    expect(run1.sampleLogs.length).toBeGreaterThan(0);

    const clamped = simulateCardTrials({
      candidateCard,
      registry,
      config: DEFAULT_MATCH_CONFIG,
      trials: 999,
      mode: "4p",
      seed: 9,
    });
    expect(clamped.trials).toBe(200);
    expect(clamped.mode).toBe("4p");
  });
});

describe("手札の流れ", () => {
  const start = (players = 2) =>
    createInitialMatchState({
      matchId: "flow",
      seed: 11,
      config: DEFAULT_MATCH_CONFIG,
      registry: OFFICIAL_REGISTRY,
      players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
    });

  test("番のはじめに1枚引き、MPと¥が1ずつ増える", () => {
    const { nextState } = step(start(), { type: "pray", playerId: "p0" }, OFFICIAL_REGISTRY);
    const next = nextState.players[1];
    expect(nextState.activePlayerIndex).toBe(1);
    expect(next?.hand).toHaveLength(7);
    expect(next?.mp).toBe(11);
    expect(next?.gold).toBe(21);
  });

  test("手札が上限のときに祈ると、いちばん古い札と取り替わる", () => {
    const state = start();
    const actor = state.players[0];
    if (!actor) throw new Error("missing player");
    actor.hand = ["card_iron_sword", ...Array(8).fill("card_iron_armor")];
    const { nextState, events } = step(state, { type: "pray", playerId: "p0" }, OFFICIAL_REGISTRY);
    expect(nextState.players[0]?.hand).toHaveLength(9);
    expect(nextState.players[0]?.hand.slice(0, 8)).toEqual(Array(8).fill("card_iron_armor"));
    expect(events.some((e) => e.type === "card.discarded" && e.cardId === "card_iron_sword")).toBe(
      true,
    );
  });

  test("攻撃を受けている途中で抜けても、残りの人で対戦が続く", () => {
    const state = start(3);
    const attacker = state.players[0];
    if (!attacker) throw new Error("missing player");
    attacker.hand = ["card_tidal_wave"];
    const attacked = step(
      state,
      { type: "play_card", playerId: "p0", cardIndex: 0 },
      OFFICIAL_REGISTRY,
    ).nextState;
    expect(attacked.phase).toBe("defense_prompt");
    const left = step(attacked, { type: "surrender", playerId: "p1" }, OFFICIAL_REGISTRY).nextState;
    expect(left.phase).toBe("defense_prompt");
    expect(left.pendingAttack?.targetPlayerIds[left.pendingAttack.currentDefenseIndex]).toBe("p2");
    const after = step(left, { type: "defend", playerId: "p2" }, OFFICIAL_REGISTRY).nextState;
    expect(after.phase).toBe("action_select");
    expect(after.players[after.activePlayerIndex]?.id).toBe("p2");
  });

  test("反動では倒れず、とどめを刺せば勝ちになる", () => {
    const state = start();
    const [attacker, target] = state.players;
    if (!attacker || !target) throw new Error("missing player");
    attacker.hand = ["card_cursed_axe"];
    attacker.hp = 3;
    target.hp = 5;
    const attacked = step(
      state,
      { type: "play_card", playerId: "p0", cardIndex: 0 },
      OFFICIAL_REGISTRY,
    ).nextState;
    expect(attacked.players[0]?.hp).toBe(1);
    const after = step(attacked, { type: "defend", playerId: "p1" }, OFFICIAL_REGISTRY).nextState;
    expect(after.phase).toBe("finished");
    expect(after.winnerId).toBe("p0");
  });
});
