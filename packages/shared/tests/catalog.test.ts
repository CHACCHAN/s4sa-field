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
  const { id, name, description, category, element, costMp, costGold, drawWeight, vfxPreset } =
    standardCard("card_iron_sword");
  const { irVersion, nodes, edges } = standardCard("card_iron_sword").effectGraph;
  return {
    id,
    name,
    description,
    category,
    element,
    costMp,
    costGold,
    drawWeight,
    vfxPreset,
    effectGraph: { irVersion, nodes, edges },
  };
})();

describe("card catalog", () => {
  test("cards that also affect their user still target the chosen enemy", () => {
    // 反動つき・自己回復つきの武器は「自分」の対象ノードも持つ
    for (const id of ["card_cursed_axe", "card_blaze_spear", "card_wood_staff"]) {
      const { targetScope, isAttack } = standardCard(id);
      expect({ id, targetScope, isAttack }).toEqual({ id, targetScope: "single", isAttack: true });
    }
  });

  test("a player card copied from a standard card plays identically", () => {
    for (const card of STANDARD_PACK.cards) {
      const copy = buildCard({ ...card, id: "player-card", tags: ["custom"] });
      expect(copy.targetScope).toBe(card.targetScope);
      expect(copy.isAttack).toBe(card.isAttack);
      expect(copy.isDefense).toBe(card.isDefense);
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
    message: "相手は「鉄の剣」を引いた",
  };
  const discarded: BattleEvent = {
    seq: 2,
    turn: 1,
    type: "card.discarded",
    actorId: "p1",
    targetId: "p2",
    cardId: "card_potion",
    message: "相手は手札を1枚捨てた",
  };

  test("hides which card an opponent drew or discarded", () => {
    const masked = maskEventsForPlayer([drawn, discarded], "p1");
    expect(masked[0]?.message).toBe("相手はカードを1枚引いた");
    expect(masked.every((e) => e.cardId === undefined)).toBe(true);
  });

  test("keeps the details for the player who owns the hand", () => {
    expect(maskEventsForPlayer([drawn, discarded], "p2")).toEqual([drawn, discarded]);
  });
});
