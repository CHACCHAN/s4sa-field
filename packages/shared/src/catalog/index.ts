import { DEFAULT_BALANCE_CONFIG, evaluateCardBalance } from "../balance";
import type { CardDefinition } from "../engine/types";
import { type EffectGraphV1, validateEffectGraph } from "../ir";
import type { CardTier, Element } from "../types";
import { type VfxPresetV1, vfxPresetV1Schema } from "../vfx";
import { inferCardMechanics } from "./mechanics";

export * from "./mechanics";

/**
 * カードを 1 枚つくるのに必要な最小限の情報。
 * 標準カードもプレイヤーの自作カードも、必ずこの形から `buildCard` を通して対戦用になる。
 */
export interface CardBlueprint {
  id: string;
  name: string;
  description: string;
  category: CardDefinition["category"];
  element: Element;
  costMp: number;
  price: number;
  drawWeight: number;
  tier: CardTier;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  imageUrl?: string | null;
  imageCardId?: string | null;
  tags?: readonly string[];
}

/** 設計情報に、効果グラフから読み取れる使い方を補って対戦用カードにする。 */
export function buildCard(blueprint: CardBlueprint): CardDefinition {
  return {
    ...blueprint,
    costMp: blueprint.category === "miracle" ? blueprint.costMp : 0,
    ...inferCardMechanics(blueprint.effectGraph, blueprint.category),
  };
}

/**
 * 標準カードの記述形式。id の重複記述や自動判定できる項目は書かない。
 * MP・値段・引きやすさは、書かなければ強さに見合った目安になる。
 */
export type StandardCardSource = Pick<
  CardBlueprint,
  "id" | "name" | "description" | "category" | "element" | "vfxPreset"
> &
  Partial<Pick<CardBlueprint, "costMp" | "price" | "drawWeight">> & {
    effectGraph: Omit<EffectGraphV1, "id">;
  };

export interface CardPack {
  id: string;
  name: string;
  cards: readonly CardDefinition[];
}

/**
 * カードパックを組み立てる。自作カードの保存時と同じ検証（配線・演出・バランス）を行い、
 * 違反があれば読み込み時点でカード名つきのエラーにする。
 */
export function defineCardPack(input: {
  id: string;
  name: string;
  cards: readonly StandardCardSource[];
}): CardPack {
  const seen = new Set<string>();
  const cards = input.cards.map((source) => {
    const fail = (reason: string): never => {
      throw new Error(`[${input.name}] ${source.name} (${source.id}): ${reason}`);
    };
    if (seen.has(source.id)) fail("id が重複しています");
    seen.add(source.id);

    const effectGraph: EffectGraphV1 = { ...source.effectGraph, id: source.id };
    const graphCheck = validateEffectGraph(effectGraph);
    if (!graphCheck.ok) fail(graphCheck.errors.map((e) => e.message).join(" / "));
    const vfxCheck = vfxPresetV1Schema.safeParse(source.vfxPreset);
    if (!vfxCheck.success) fail(vfxCheck.error.issues.map((i) => i.message).join(" / "));

    const report = evaluateCardBalance({ ...source, effectGraph }, DEFAULT_BALANCE_CONFIG);
    if (!report.valid) fail(report.violations.map((v) => v.message).join(" / "));

    return buildCard({
      ...source,
      effectGraph,
      tier: report.tier,
      costMp: source.costMp ?? report.recommendedMp,
      price: source.price ?? report.recommendedPrice,
      drawWeight: source.drawWeight ?? report.recommendedDrawWeight,
    });
  });
  return { id: input.id, name: input.name, cards };
}

/** 画像ファイル名に使う短い名前。例: `card_iron_sword` → `iron-sword` */
export function cardArtSlug(cardId: string): string {
  return cardId.replace(/^card_/, "").replaceAll("_", "-");
}
