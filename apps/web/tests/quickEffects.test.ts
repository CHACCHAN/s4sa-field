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
    const next = turn(draftOf("紅蓮の刃"), "起こる確率", 45);
    expect(next.description).toContain("45%");
    expect(next.description).toContain("10ダメージ");
    expect(effectKnobs(next).find((k) => k.unit === "%")?.value).toBe(45);
  });

  test("同じ数字が並んでも、変えたほうだけが動く", () => {
    let draft = draftOf("呪いの戦斧");
    draft = turn(draft, "与えるダメージ", 4);
    draft = turn(draft, "与えるダメージ", 3);
    expect(draft.description).toBe("闇属性の3ダメージ。反動で自身に4ダメージ。");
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
    // 説明文に割合を書いていないカードだけは、文に直す数字がない
    expect(stuck).toEqual(["鏡の羽衣: はね返す割合", "弾きの円盾: 防ぎきる確率"]);
  });

  test("属性を変えるとダメージと説明文と演出もそろう", () => {
    const next = changeElement(createStarterDraft(), "water");
    expect(next.description).toBe("相手1人に水の8ダメージ。");
    const damage = next.effectGraph.nodes.find((n) => n.type === "action.deal_damage");
    expect(damage?.params).toMatchObject({ element: "water" });
    const shield = draftOf("水紋の護り");
    expect(changeElement(shield, "light").description).toBe(shield.description);
    expect(next.vfxPreset).not.toEqual(createStarterDraft().vfxPreset);
  });
});
