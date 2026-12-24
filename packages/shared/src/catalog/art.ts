/** 同梱画像 1 枚の置き場所と大きさ（px）。取り込みと表示で同じ値を使う。 */
export interface ArtSize {
  width: number;
  height: number;
}

const ART_SIZES: Record<string, ArtSize> = {
  cards: { width: 640, height: 800 },
  opponents: { width: 720, height: 1200 },
  "scenes/workshop": { width: 960, height: 1280 },
  "scenes/online": { width: 720, height: 1200 },
  "scenes/tournament": { width: 1024, height: 768 },
  "scenes/victory": { width: 640, height: 800 },
  "scenes/defeat": { width: 640, height: 800 },
  "scenes/table": { width: 1600, height: 900 },
};

/** `cards/iron-sword` のような置き場所から、その画像の大きさを求める。 */
export function artSize(path: string): ArtSize {
  const size = ART_SIZES[path] ?? ART_SIZES[path.split("/")[0] ?? ""];
  if (!size) throw new Error(`Unknown art path: ${path}`);
  return size;
}

/**
 * 小さく見せるときのための、縦横とも半分の画像の置き場所。
 * 横長の絵は縦長の枠に切り抜いて使い、幅だけでは足りる大きさを決められないので、用意しない。
 */
export function smallArtPath(path: string): string | null {
  const { width, height } = artSize(path);
  return height > width ? `${path}.small` : null;
}
