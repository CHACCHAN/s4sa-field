import {
  artSize,
  type CardDefinition,
  type CpuProfile,
  cardArtSlug,
  smallArtPath,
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

/** 絵 1 枚。`srcSet` があれば、見せる大きさに合うほうをブラウザが選ぶ。 */
export interface Art {
  src: string;
  srcSet?: string;
}

function fileOf(path: string | null): string | undefined {
  return path ? FILES[`../assets/art/${path}.webp`] : undefined;
}

function bundled(path: string): Art | undefined {
  const src = fileOf(path);
  if (!src) return undefined;
  const small = fileOf(smallArtPath(path));
  const { width } = artSize(path);
  return { src, srcSet: small ? `${small} ${width / 2}w, ${src} ${width}w` : undefined };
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
