import { type CardDefinition, type CpuProfile, cardArtSlug } from "@s4sa-field/shared";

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

function bundled(path: string): string | undefined {
  return FILES[`../assets/art/${path}.webp`];
}

/** 自作カードは保存された画像、標準カードは同梱画像を使う。 */
export function cardArtUrl(card: Pick<CardDefinition, "id" | "imageUrl">): string | undefined {
  return card.imageUrl ?? bundled(`cards/${cardArtSlug(card.id)}`);
}

export function opponentArtUrl(profile: CpuProfile): string | undefined {
  return bundled(`opponents/${profile}`);
}

export function sceneArtUrl(name: SceneName): string | undefined {
  return bundled(`scenes/${name}`);
}
