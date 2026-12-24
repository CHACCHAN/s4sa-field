import { describe, expect, test } from "bun:test";
import {
  type BattleEvent,
  createInitialMatchState,
  createOfficialRegistry,
  decideCpuCommand,
  type MaskedMatchView,
  type MatchState,
  maskEventsForPlayer,
  maskMatchStateForPlayer,
  step,
} from "@s4sa-field/shared";
import { isReadable, subjectIdOf } from "../src/battle/headline";
import { applyEventToView, MAX_PLAYBACK_MS, planPlayback } from "../src/battle/playback";

const VIEWER = "p1";

const CONFIG: MatchState["config"] = {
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

/** CPU どうしで 1 戦し、1 手ごとに見る側へ届く盤面と出来事を返す。 */
function playMatch(seed: number, playerCount: number) {
  const registry = createOfficialRegistry();
  let state = createInitialMatchState({
    matchId: `playback-${seed}`,
    seed,
    players: Array.from({ length: playerCount }, (_, i) => ({
      id: `p${i + 1}`,
      name: `P${i + 1}`,
    })),
    config: CONFIG,
    registry,
  });
  const initial = maskMatchStateForPlayer(state, VIEWER, registry);
  const turns: Array<{ view: MaskedMatchView; events: BattleEvent[] }> = [];
  for (let i = 0; i < 200 && state.phase !== "finished"; i++) {
    const waiting =
      state.phase === "defense_prompt" && state.pendingAttack
        ? state.pendingAttack.targetPlayerIds[state.pendingAttack.currentDefenseIndex]
        : state.players[state.activePlayerIndex]?.id;
    if (!waiting) break;
    const result = step(state, decideCpuCommand(state, waiting, registry), registry);
    state = result.nextState;
    turns.push({
      view: maskMatchStateForPlayer(state, VIEWER, registry),
      events: maskEventsForPlayer(result.events, VIEWER),
    });
  }
  return { initial, turns };
}

describe("対戦の順送り再生", () => {
  test.each([2, 4])("%i人戦で、順に適用した結果がサーバーの盤面と一致する", (playerCount) => {
    for (let seed = 1; seed <= 40; seed++) {
      const { initial, turns } = playMatch(seed, playerCount);
      expect(turns.length).toBeGreaterThan(0);
      let shown = initial;
      for (const { view, events } of turns) {
        for (const event of events) shown = applyEventToView(shown, event, view);
        const vitals = (v: MaskedMatchView) =>
          v.players.map(({ id, hp, mp, gold, alive, handCount, hand }) => ({
            id,
            hp,
            mp,
            gold,
            alive,
            handCount,
            hand: hand ? [...hand].sort() : undefined,
          }));
        expect(vitals(shown)).toEqual(vitals(view));
        shown = view;
      }
    }
  });

  test("長い出来事の列も上限の時間に収まり、速い設定ではさらに短くなる", () => {
    const events = playMatch(3, 4).turns.flatMap((t) => t.events);
    const total = (fast: boolean) =>
      planPlayback(events, fast).reduce((sum, s) => sum + s.holdMs, 0);
    expect(total(false)).toBeLessThanOrEqual(MAX_PLAYBACK_MS + events.length);
    expect(total(true)).toBeLessThan(total(false) / 2 + events.length);
  });

  test("相手の手札の中身は、状態の写しにも含まれない", () => {
    for (const { events } of playMatch(5, 2).turns) {
      for (const event of events) {
        for (const player of event.players ?? []) expect(player).not.toHaveProperty("hand");
      }
    }
  });

  test("名前で始まる出来事の主語を、取り違えない", () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const { events } of playMatch(seed, 4).turns) {
        for (const event of events) {
          const named = event.message.replace(/^ターン\s*\d+:\s*/, "").match(/^P(\d)/);
          if (!isReadable(event) || event.type === "match.finished" || !named) continue;
          expect(`${event.type}:${subjectIdOf(event)}`).toBe(`${event.type}:p${named[1]}`);
        }
      }
    }
  });
});
