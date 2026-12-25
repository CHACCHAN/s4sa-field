import { describe, expect, test } from "bun:test";
import {
  type BattleEvent,
  buildCard,
  cardArtSlug,
  defineCardPack,
  maskEventsForPlayer,
  OFFICIAL_CARDS,
  STANDARD_PACK,
  type StandardCardSource,
} from "../src";

function standardCard(id: string) {
  const card = OFFICIAL_CARDS.find((c) => c.id === id);
  if (!card) throw new Error(`missing ${id}`);
  return card;
}

const SAMPLE: StandardCardSource = (() => {
  const { id, name, description, category, element, vfxPreset } = standardCard("card_iron_sword");
  const { irVersion, nodes, edges } = standardCard("card_iron_sword").effectGraph;
  return {
    id,
    name,
    description,
    category,
    element,
    vfxPreset,
    effectGraph: { irVersion, nodes, edges },
  };
})();

describe("card catalog", () => {
  test("cards that also affect their user still target the chosen enemy", () => {
    // 反動つき・自己回復つきの武器は「自分」の対象ノードも持つ
    for (const id of ["card_cursed_axe", "card_wood_staff"]) {
      const { targetScope, isAttack } = standardCard(id);
      expect({ id, targetScope, isAttack }).toEqual({ id, targetScope: "single", isAttack: true });
    }
  });

  test("a player card copied from a standard card plays identically", () => {
    for (const card of STANDARD_PACK.cards) {
      const copy = buildCard({ ...card, id: "player-card", tags: ["custom"] });
      expect(copy).toEqual({ ...card, id: "player-card", tags: ["custom"] });
    }
  });

  test("defineCardPack names the offending card when it breaks the balance rules", () => {
    const tooStrong: StandardCardSource = {
      ...SAMPLE,
      id: "card_too_strong",
      name: "強すぎる剣",
      effectGraph: {
        ...SAMPLE.effectGraph,
        nodes: SAMPLE.effectGraph.nodes.map((node) =>
          node.type === "action.deal_damage"
            ? { ...node, params: { ...node.params, amount: 90 } }
            : node,
        ),
      },
    };
    expect(() => defineCardPack({ id: "t", name: "テスト", cards: [tooStrong] })).toThrow(
      "強すぎる剣",
    );
  });

  test("defineCardPack rejects duplicate ids", () => {
    expect(() => defineCardPack({ id: "t", name: "テスト", cards: [SAMPLE, SAMPLE] })).toThrow(
      "重複",
    );
  });

  test("使うのにMPが要るのは奇跡だけで、どのカードにも値段がある", () => {
    for (const card of OFFICIAL_CARDS) {
      expect({ name: card.name, paid: card.costMp > 0 }).toEqual({
        name: card.name,
        paid: card.category === "miracle",
      });
      expect(card.price).toBeGreaterThan(0);
      expect(card.drawWeight).toBeGreaterThan(0);
    }
    expect(buildCard({ ...standardCard("card_iron_sword"), costMp: 9 }).costMp).toBe(0);
  });

  test("カードの説明の数字は、実際の効果と同じ", () => {
    for (const { name, description, attack, guard, tier } of OFFICIAL_CARDS) {
      if (tier === "exception") continue;
      if (attack > 0) expect(`${name} ${description}`).toContain(`${attack}ダメージ`);
      if (guard > 0) expect(`${name} ${description}`).toContain(`ダメージを${guard}減らす`);
    }
  });

  test("カードの説明には、つける病・災い・加護がどれも書いてある", () => {
    const words: Record<string, string> = {
      cold: "風邪",
      fever: "熱病",
      hell: "地獄病",
      fog: "霧",
      flash: "閃光",
      dream: "夢",
      gloom: "暗雲",
      taunt: "攻撃を引き受け",
      stealth: "ひとりを狙う攻撃を受けない",
      split: "全員で分ける",
    };
    for (const { name, description, effectGraph } of OFFICIAL_CARDS) {
      for (const node of effectGraph.nodes) {
        if (node.type !== "status.apply") continue;
        expect(`${name} ${description}`).toContain(words[node.params.statusId] ?? "？");
      }
    }
  });

  test("art slugs are unique across the standard pack", () => {
    const slugs = STANDARD_PACK.cards.map((c) => cardArtSlug(c.id));
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(cardArtSlug("card_iron_sword")).toBe("iron-sword");
  });
});

describe("maskEventsForPlayer", () => {
  const drawn: BattleEvent = {
    seq: 1,
    turn: 1,
    type: "card.drawn",
    actorId: "p2",
    targetId: "p2",
    cardId: "card_iron_sword",
    message: "相手は「鉄の剣」を授かった",
  };
  const discarded: BattleEvent = {
    seq: 2,
    turn: 1,
    type: "card.discarded",
    actorId: "p1",
    targetId: "p2",
    cardId: "card_potion",
    message: "相手は手札を1枚失った",
  };

  test("hides which card an opponent drew or discarded", () => {
    const masked = maskEventsForPlayer([drawn, discarded], "p1");
    expect(masked[0]?.message).toBe("相手はカードを1枚授かった");
    expect(masked.every((e) => e.cardId === undefined)).toBe(true);
  });

  test("hides the name of a card an opponent lost to a full hand", () => {
    const lost = { ...discarded, message: "相手の「鉄の剣」は、力を失って消えた" };
    expect(maskEventsForPlayer([lost], "p1")[0]?.message).toBe(
      "相手のカードが1枚、力を失って消えた",
    );
  });

  test("keeps the details for the player who owns the hand", () => {
    expect(maskEventsForPlayer([drawn, discarded], "p2")).toEqual([drawn, discarded]);
  });
});
