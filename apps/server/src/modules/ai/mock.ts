import { type CardPatchProposal, OFFICIAL_CARDS } from "@s4sa-field/shared";

/**
 * 開発中に、外の AI につながず返事をつくるための見本。
 * 実在する標準カードを土台にするので、強さの制約に引っかかることがない。
 */
const SAMPLES: ReadonlyArray<{ words: RegExp; base: string; name: string }> = [
  { words: /即死|例外|一撃|instant/i, base: "昇天弓", name: "審判の槍" },
  { words: /回復|癒|治|heal/i, base: "癒しの雨", name: "清泉の祝福" },
  { words: /挑発|かばう|守る|taunt/i, base: "挑発の旗印", name: "守護者の咆哮" },
  { words: /隠密|隠れ|stealth/i, base: "隠密の煙幕", name: "夜霧の帳" },
  { words: /水|氷|water/i, base: "蒼水の槍", name: "氷潮の槍" },
];
const DEFAULT_SAMPLE = { base: "紅蓮の刃", name: "残り火の剣" };

export function mockProposal(prompt: string): {
  proposal: CardPatchProposal;
  reply: string;
} {
  const sample = SAMPLES.find(({ words }) => words.test(prompt)) ?? DEFAULT_SAMPLE;
  const base = OFFICIAL_CARDS.find((card) => card.name === sample.base);
  if (!base) throw new Error(`見本のもとになるカード「${sample.base}」がありません`);
  return {
    proposal: {
      name: sample.name,
      description: base.description,
      category: base.category,
      element: base.element,
      costMp: base.costMp,
      costGold: base.costGold,
      effectGraph: structuredClone(base.effectGraph),
      vfxPreset: base.vfxPreset ? structuredClone(base.vfxPreset) : null,
      summary: base.description,
    },
    reply: `「${sample.name}」を考えました。よければ「この案を使う」を押してください。名前や数字は、あとから変えられます。`,
  };
}
