import { describe, expect, test } from "bun:test";
import { OFFICIAL_CARDS } from "@s4sa-field/shared";
import { changeElement, effectKnobs, turnKnob } from "../src/editor/quickEffects";
import { cardDefinitionToDraft, createStarterDraft } from "../src/editor/types";

const draftOf = (name: string) => {
  const card = OFFICIAL_CARDS.find((c) => c.name === name);
  if (!card) throw new Error(name);
  return cardDefinitionToDraft(card);
};
const turn = (draft: ReturnType<typeof draftOf>, label: string, value: number) => {
  const knob = effectKnobs(draft).find((k) => k.label === label);
  if (!knob) throw new Error(label);
  return turnKnob(draft, knob, value);
};

describe("かんたん編集", () => {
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
        const value = knob.value === knob.max ? knob.value - knob.step : knob.value + knob.step;
        if (turnKnob(draft, knob, value).description === draft.description) {
          stuck.push(`${card.name}: ${knob.label}`);
        }
      }
    }
    // 「次の自分の番まで」と書いたカードだけは、文に直す数字がない
    expect(stuck).toEqual(["蜃気楼の幻影: 隠密の長さ"]);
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
