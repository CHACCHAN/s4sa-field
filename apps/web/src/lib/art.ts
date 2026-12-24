import {
  artFile,
  artVariant,
  type CardDefinition,
  type CpuProfile,
  cardArtSlug,
} from "@s4sa-field/shared";

/*
 * 同梱画像の置き場所。`src/assets/art/` に決まった名前で置くだけで画面に反映される。
 * まだ無い画像は undefined を返し、呼び出し側が線画で補う。
 * 必要な画像とプロンプトの一覧は docs/04-art-prompts.md。
 */
const FILES = import.meta.glob<string>("../assets/art/**/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export type SceneName = "workshop" | "tournament" | "online" | "victory" | "defeat" | "table";

/** 絵 1 枚。もう 1 つの版があれば、画面に合うほうをブラウザが選ぶ。 */
export interface Art {
  src: string;
  /** 縦長の絵の、大きさ違い */
  srcSet?: string;
  /** 横長の絵の、縦に持ったスマートフォンのための切り抜き */
  tall?: string;
}

function bundled(path: string): Art | undefined {
  const urlOf = (file: string) => FILES[`../assets/art/${file}.webp`];
  const src = urlOf(path);
  if (!src) return undefined;
  const file = artFile(path);
  const variant = artVariant(file);
  const other = urlOf(variant.path);
  if (!other) return { src };
  return variant.kind === "tall"
    ? { src, tall: other }
    : { src, srcSet: `${other} ${variant.width}w, ${src} ${file.width}w` };
}

/** つくられたカードは保存された画像、標準カードは同梱画像を使う。 */
export function cardArt(card: Pick<CardDefinition, "id" | "imageUrl">): Art | undefined {
  return card.imageUrl ? { src: card.imageUrl } : bundled(`cards/${cardArtSlug(card.id)}`);
}

export function opponentArt(profile: CpuProfile): Art | undefined {
  return bundled(`opponents/${profile}`);
}

export function sceneArt(name: SceneName): Art | undefined {
  return bundled(`scenes/${name}`);
}
