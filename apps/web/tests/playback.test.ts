import { describe, expect, test } from "bun:test";
import {
  type BattleEvent,
  createInitialMatchState,
  createOfficialRegistry,
  DEFAULT_MATCH_CONFIG,
  decideCpuCommand,
  getWaitingPlayer,
  type MaskedMatchView,
  maskEventsForPlayer,
  maskMatchStateForPlayer,
  step,
} from "@s4sa-field/shared";
import { isReadable, subjectIdOf } from "../src/battle/headline";
import { applyEventToView, blowsToAccept, planPlayback } from "../src/battle/playback";

const VIEWER = "p1";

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
    config: DEFAULT_MATCH_CONFIG,
    registry,
  });
  const initial = maskMatchStateForPlayer(state, VIEWER, registry);
  const turns: Array<{ view: MaskedMatchView; events: BattleEvent[] }> = [];
  for (let i = 0; i < 200 && state.phase !== "finished"; i++) {
    const waiting = getWaitingPlayer(state)?.id;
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
          v.players.map(({ id, hp, mp, gold, alive, handCount, hand, hidden, statuses }) => ({
            id,
            hp,
            mp,
            gold,
            alive,
            handCount,
            hand,
            hidden: Boolean(hidden),
            statuses: statuses.map((status) => status.statusId),
          }));
        expect(vitals(shown)).toEqual(vitals(view));
        shown = view;
      }
    }
  });

  test("長い出来事の列も上限の時間に収まり、速い設定ではさらに短くなる", () => {
    const events = playMatch(3, 4).turns.flatMap((t) => t.events);
    const total = (fast: boolean) =>
      planPlayback(events, fast, 9000).reduce((sum, s) => sum + s.holdMs, 0);
    expect(total(false)).toBeLessThanOrEqual(9000 + events.length);
    expect(total(true)).toBeLessThan(total(false) / 2 + events.length);
  });

  test("自分が受けたときだけ止まり、自分で答えた攻撃の続きでは止まらない", () => {
    const at = (seq: number, type: BattleEvent["type"], extra: Partial<BattleEvent> = {}) => ({
      seq,
      type,
      turn: 1,
      message: "",
      actorId: "p2",
      targetId: VIEWER,
      ...extra,
    });
    const blows = (...events: BattleEvent[]) => blowsToAccept(events, VIEWER, false);
    // 災いは、たずねられずに届く。続けて 2 つ付いても、止まるのは 1 回
    expect(
      blows(
        at(1, "action.declared"),
        at(2, "status.applied", { statusId: "fog" }),
        at(3, "status.applied", { statusId: "cold" }),
        at(4, "turn.started"),
      ),
    ).toEqual([3]);
    // 売りつけられて HP で払うときは、払う前に止まる
    expect(blows(at(1, "trade.sold"), at(2, "damage.applied"))).toEqual([1]);
    // 防ぐかどうかを答えた攻撃の続き
    const rest = [at(1, "defense.resolved"), at(2, "damage.applied")];
    expect(blowsToAccept(rest, VIEWER, true)).toEqual([]);
    // ほかの人が防いだあとに、分散で回ってきたダメージ
    expect(blowsToAccept(rest, VIEWER, false)).toEqual([2]);
    expect(
      blowsToAccept(
        [...rest, at(3, "defense.prompted", { targetId: "p3" }), at(4, "damage.applied")],
        VIEWER,
        true,
      ),
    ).toEqual([4]);
    expect(blows(at(1, "action.declared"), at(2, "defense.prompted"))).toEqual([]);
    // 加護や、ほかの人に起きたこと、自分の反動
    expect(
      blows(
        at(1, "action.declared"),
        at(2, "status.applied", { statusId: "split" }),
        at(3, "damage.applied", { targetId: "p3" }),
        at(4, "damage.applied", { actorId: VIEWER }),
      ),
    ).toEqual([]);
  });

  test("相手の手札の中身は、状態の写しにも含まれない", () => {
    for (const { events } of playMatch(5, 2).turns) {
      for (const event of events) {
        for (const player of event.players ?? []) {
          expect({ id: player.id, open: "hand" in player }).toEqual({
            id: player.id,
            open: player.id === VIEWER,
          });
        }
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
