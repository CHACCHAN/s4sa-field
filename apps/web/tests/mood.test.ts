import { describe, expect, test } from "bun:test";
import { OFFICIAL_CARDS, OFFICIAL_STATUSES } from "@s4sa-field/shared";
import { AURAS, FIELDS, moodOfCards } from "../src/battle/mood";

const cards = (...names: string[]) =>
  names.map((name) => {
    const card = OFFICIAL_CARDS.find((c) => c.name === name);
    if (!card) throw new Error(`${name} がありません`);
    return card;
  });

describe("効果で変わる背景", () => {
  test("札の属性に合わせる。混ざって無属性になったら斬撃にする", () => {
    expect(moodOfCards(cards("紅蓮の刃"))).toBe("fire");
    expect(moodOfCards(cards("紅蓮の刃", "火種の杖"))).toBe("fire");
    expect(moodOfCards(cards("紅蓮の刃", "蒼氷の弓"))).toBe("strike");
    expect(moodOfCards(cards("鉄の剣"))).toBe("strike");
  });

  test("取引は金貨、攻めない無属性の札は静かなまま", () => {
    expect(moodOfCards(cards("売る", "鉄の剣"))).toBe("trade");
    expect(moodOfCards(cards("鋼の板金鎧"))).toBeUndefined();
    expect(moodOfCards([])).toBeUndefined();
  });

  test("どの模様も、点が出るところと出ないところがある", () => {
    for (const [mood, field] of Object.entries(FIELDS)) {
      const density = Array.from({ length: 1600 }, (_, i) =>
        field(((i % 40) / 40) * 1.6, Math.floor(i / 40) / 40, 2, 1.6),
      );
      expect(density.every(Number.isFinite), mood).toBe(true);
      expect(Math.max(...density), mood).toBeGreaterThan(0.3);
      expect(Math.min(...density), mood).toBeLessThan(0.1);
    }
  });

  test("どの効果にも、名札の上で動く模様がある", () => {
    for (const { id } of OFFICIAL_STATUSES) {
      const field = AURAS[id];
      if (!field) throw new Error(`${id} の模様がありません`);
      const points = Array.from({ length: 40 * 40 * 6 }, (_, i) =>
        field(
          ((i % 40) / 40) * 2.4,
          (Math.floor(i / 40) % 40) / 40,
          Math.floor(i / 1600) * 0.7,
          2.4,
        ),
      );
      expect(points.every(Number.isFinite), id).toBe(true);
      expect(Math.max(...points), id).toBeGreaterThan(0.3);
      expect(Math.min(...points), id).toBeLessThan(0.1);
    }
  });
});
