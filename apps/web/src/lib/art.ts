import { type CardDefinition, type CpuProfile, cardArtSlug } from "@s4sa-field/shared";

/*
 * 同梱する絵の置き場所。`bun run art:import` が決まった名前で書き出す。
 * まだ無い絵は undefined を返し、呼び出し側が線画で補う。
 * 必要な画像とプロンプトの一覧は docs/04-art-prompts.md。
 */
const FILES = import.meta.glob<string>(
  "../assets/art/{cards,events,opponents,scenes,statuses}/*.{avif,webp}",
  { eager: true, query: "?url", import: "default" },
);

export interface Art {
  src: string;
  /** 半分の大きさの版。色刷りの絵だけにある */
  small?: string;
  /** 色を持たない点だけの絵か。置いた場所の文字色で刷る */
  dots?: boolean;
}

export type SceneName = "workshop" | "tournament" | "online" | "victory" | "defeat" | "table";

/** 置き場所の名前から絵を探す。`statuses/cold` のように書く。 */
export function artAt(path: string): Art | undefined {
  const file = (extension: string) => FILES[`../assets/art/${path}${extension}`];
  const color = file(".avif");
  if (color) return { src: color, small: file(".small.avif") };
  const dots = file(".webp");
  return dots ? { src: dots, dots: true } : undefined;
}

/** つくられたカードは保存された画像、標準カードは同梱の絵を使う。 */
export function cardArt(card: Pick<CardDefinition, "id" | "imageUrl">): Art | undefined {
  return card.imageUrl ? { src: card.imageUrl } : artAt(`cards/${cardArtSlug(card.id)}`);
}

export function opponentArt(profile: CpuProfile): Art | undefined {
  return artAt(`opponents/${profile}`);
}

export function sceneArt(name: SceneName): Art | undefined {
  return artAt(`scenes/${name}`);
}
