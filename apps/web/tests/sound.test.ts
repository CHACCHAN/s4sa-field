import { describe, expect, test } from "bun:test";
import type { BattleEvent } from "@s4sa-field/shared";
import { CUES, type Cue, cueForEvent } from "../src/sound/score";

const event = (partial: Partial<BattleEvent> & Pick<BattleEvent, "type">): BattleEvent => ({
  seq: 1,
  turn: 1,
  message: "",
  ...partial,
});
const cueOf = (partial: Partial<BattleEvent> & Pick<BattleEvent, "type">) =>
  cueForEvent(event(partial), (id) => id === "stealth");

describe("効果音", () => {
  test("どの音も、合成できる範囲の値だけでできている", () => {
    for (const cue of Object.values(CUES) as Cue[]) {
      expect(cue.voices.length).toBeGreaterThan(0);
      for (const voice of cue.voices) {
        expect(voice.gain).toBeGreaterThan(0);
        expect(voice.from).toBeGreaterThan(0);
        expect(voice.to ?? 1).toBeGreaterThan(0);
        expect(voice.attack ?? 0.004).toBeLessThan(voice.seconds);
      }
    }
  });

  test("ダメージの大きさと属性で当たる音が変わり、0なら鳴らない", () => {
    const light = cueOf({ type: "damage.applied", amount: 3, element: "none" });
    const heavy = cueOf({ type: "damage.applied", amount: 20, element: "none" });
    const fire = cueOf({ type: "damage.applied", amount: 3, element: "fire" });
    expect(heavy).not.toEqual(light);
    expect(fire?.voices.length).toBeGreaterThan(light?.voices.length ?? 0);
    expect(cueOf({ type: "damage.applied", amount: 0 })).toBeNull();
    expect(cueOf({ type: "heal.applied", amount: 0 })).toBeNull();
  });

  test("よい状態と悪い状態、防いだときと無防備で受けたときを鳴らし分ける", () => {
    expect(cueOf({ type: "status.applied", statusId: "stealth" })).toBe(CUES.blessing);
    expect(cueOf({ type: "status.applied", statusId: "poison" })).toBe(CUES.curse);
    expect(cueOf({ type: "defense.resolved", cardId: "shield" })).toBe(CUES.guard);
    expect(cueOf({ type: "defense.resolved" })).toBeNull();
  });
});
