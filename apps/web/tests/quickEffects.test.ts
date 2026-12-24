import { describe, expect, test } from "bun:test";
import { type EffectNode, OFFICIAL_CARDS } from "@s4sa-field/shared";
import { updatePart } from "../src/editor/partOps";
import { changeElement, type EffectKnob, effectKnobs } from "../src/editor/quickEffects";
import {
  cardDefinitionToDraft,
  createStarterDraft,
  draftToCandidateCard,
  pictureOf,
} from "../src/editor/types";

const draftOf = (name: string) => {
  const card = OFFICIAL_CARDS.find((c) => c.name === name);
  if (!card) throw new Error(name);
  return cardDefinitionToDraft(card);
};
const turn = (draft: ReturnType<typeof draftOf>, label: string, value: number) => {
  const knob = effectKnobs(draft).find((k) => k.label === label);
  if (!knob) throw new Error(label);
  return setKnob(draft, knob, value);
};
const setKnob = (draft: ReturnType<typeof draftOf>, knob: EffectKnob, value: number) => {
  const node = draft.effectGraph.nodes.find((n) => n.id === knob.nodeId);
  const params = { ...node?.params, [knob.param]: knob.unit === "%" ? value / 100 : value };
  return updatePart(draft, { ...node, params } as EffectNode);
};

describe("部品の数字と説明文", () => {
  test("数字を変えると効果と説明文がそろって変わる", () => {
    const next = turn(draftOf("矢の雨"), "当たる確率", 45);
    expect(next.description).toBe("全員に6ダメージ。45%で当たる。");
    expect(effectKnobs(next).find((k) => k.unit === "%")?.value).toBe(45);
  });

  test("同じ数字が並んでも、変えたほうだけが動く", () => {
    let draft = draftOf("邪神の大剣");
    draft = turn(draft, "攻撃", 4);
    draft = turn(draft, "攻撃", 3);
    expect(draft.description).toBe("3ダメージを与える。自分も4ダメージを受ける。");
  });

  test("標準カードのどの数字も、説明文と食い違わずに変えられる", () => {
    const stuck: string[] = [];
    for (const card of OFFICIAL_CARDS) {
      const draft = cardDefinitionToDraft(card);
      for (const knob of effectKnobs(draft)) {
        const value = knob.value === 100 ? 95 : knob.value + 1;
        if (setKnob(draft, knob, value).description === draft.description) {
          stuck.push(`${card.name}: ${knob.label}`);
        }
      }
    }
    // 「次の自分の番まで」と書いたカードだけは、文に直す数字がない
    expect(stuck).toEqual(["熾天使の光輪: 隠密の長さ", "蜃気楼の幻影: 隠密の長さ"]);
  });

  test("属性を変えるとダメージと説明文と演出もそろう", () => {
    const next = changeElement(createStarterDraft(), "water");
    expect(next.description).toBe("水の8ダメージを与える。");
    const damage = next.effectGraph.nodes.find((n) => n.type === "action.deal_damage");
    expect(damage?.params).toMatchObject({ element: "water" });
    const shield = draftOf("氷河の大盾");
    expect(changeElement(shield, "light").description).toBe(shield.description);
    expect(next.vfxPreset).not.toEqual(createStarterDraft().vfxPreset);
  });
});

describe("写したカードの絵", () => {
  test("標準カードを写すと、その絵を借りる", () => {
    for (const card of OFFICIAL_CARDS) {
      expect(draftToCandidateCard(cardDefinitionToDraft(card)).imageCardId).toBe(card.id);
    }
  });

  test("写したカードをさらに写しても、元の絵のまま", () => {
    const [source] = OFFICIAL_CARDS;
    if (!source) throw new Error("標準カードがありません");
    const copy = { ...source, id: "7d0c", imageCardId: source.id };
    expect(cardDefinitionToDraft(copy).imageCardId).toBe(source.id);
  });

  test("絵を入れてあるカードは、その絵を引き継ぐ", () => {
    const picture = pictureOf({ id: "7d0c", imageAssetId: "a1" });
    expect(picture).toEqual({ imageAssetId: "a1", imageUrl: "/api/assets/a1", imageCardId: null });
  });

  test("新しくつくるカードには、絵が無い", () => {
    const { imageUrl, imageCardId } = createStarterDraft();
    expect([imageUrl, imageCardId]).toEqual([null, null]);
  });
});
