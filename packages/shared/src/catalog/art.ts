/** 同梱画像 1 枚の置き場所と大きさ（px）。取り込みと表示で同じ値を使う。 */
export interface ArtFile {
  /** `cards/iron-sword` のような、拡張子のない置き場所 */
  path: string;
  width: number;
  height: number;
}

const ART_SIZES: Record<string, { width: number; height: number }> = {
  cards: { width: 640, height: 800 },
  opponents: { width: 720, height: 1200 },
  "scenes/workshop": { width: 960, height: 1280 },
  "scenes/online": { width: 720, height: 1200 },
  "scenes/tournament": { width: 640, height: 800 },
  "scenes/victory": { width: 640, height: 800 },
  "scenes/defeat": { width: 640, height: 800 },
  "scenes/table": { width: 1344, height: 756 },
};

export function artFile(path: string): ArtFile {
  const size = ART_SIZES[path] ?? ART_SIZES[path.split("/")[0] ?? ""];
  if (!size) throw new Error(`Unknown art path: ${path}`);
  return { path, ...size };
}

/** スマートフォンの縦の画面いっぱいに敷いても足りる、横長の絵の切り抜き方（幅 ÷ 高さ） */
const TALL_RATIO = 3 / 4;

/**
 * 画面に合わせて使い分ける、もう 1 つの版。
 * 縦長の絵には半分の大きさ（`.small`）、横長の絵には中央を縦長に切り抜いたもの（`.tall`）を用意する。
 */
export function artVariant({ path, width, height }: ArtFile): ArtFile & { kind: "small" | "tall" } {
  return height > width
    ? { kind: "small", path: `${path}.small`, width: width / 2, height: height / 2 }
    : { kind: "tall", path: `${path}.tall`, width: height * TALL_RATIO, height };
}
