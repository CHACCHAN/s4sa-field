import { type CardDefinition, cardArtSlug } from "@s4sa-field/shared";

/*
 * 同梱する絵の置き場所。`bun run art:import` が決まった名前で書き出す。
 * まだ無い絵は undefined を返し、呼び出し側が線画で補う。
 * 入れ方は docs/04-art-prompts.md。
 */
const FILES = import.meta.glob<string>(
  "../assets/art/{cards,events,scenes,statuses}/*.{avif,webp}",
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

/** カードの絵を決めるのに要る項目 */
export type PicturedCard = Pick<CardDefinition, "id" | "imageUrl" | "imageCardId">;

/** 保存された画像、写した元の標準カードの絵、自分の id の同梱の絵、の順に探す。 */
export function cardArt({ id, imageUrl, imageCardId }: PicturedCard): Art | undefined {
  return imageUrl ? { src: imageUrl } : artAt(`cards/${cardArtSlug(imageCardId ?? id)}`);
}

/** 加護には自分の絵が無いので、その加護を授ける札の絵を使う */
const BLESSING_ART: Record<string, string> = {
  taunt: "cards/taunt-banner",
  stealth: "cards/stealth-mist",
  split: "cards/soul-link",
};

/** 病・災い・加護の絵 */
export function statusArt(statusId: string): Art | undefined {
  return artAt(BLESSING_ART[statusId] ?? `statuses/${statusId}`);
}

export function sceneArt(name: SceneName): Art | undefined {
  return artAt(`scenes/${name}`);
}
