import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import subsetFont from "subset-font";
import { type Plugin, transformWithEsbuild } from "vite";
import { codesOf, readGlyphs, readRange, writeRange } from "./glyphs";
import { ASCII, shownText } from "./shownText";

/** 画面に出る文字が書いてある場所 */
const TEXT_SOURCES = ["src", "../../packages/shared/src"];

/** 標準カードの名前が書いてある場所 */
const CARD_SOURCES = /\/presets\/standard\/(?!index|recipes)/;

/** 書体の働きのうち、横書きで効くもの。縦書き用の字形は使わないので持ち込まない */
const KEEP_FEATURES = ["ccmp", "halt", "kern", "liga", "mark", "mkmk"];

/** プログラムの中身を、コメントを除いてつなげる。 */
async function readCode(files: string[]): Promise<string> {
  const codes = await Promise.all(
    files.map(async (file) => {
      const source = await readFile(file, "utf8");
      const options = { minify: true, charset: "utf8", sourcemap: false } as const;
      return (await transformWithEsbuild(source, file, options)).code;
    }),
  );
  return codes.join("");
}

/** 書体の名前から、字のまとまりを引けるようにする。 */
async function collectGroups(root: string): Promise<(font: string) => string[]> {
  const names = await Promise.all(
    TEXT_SOURCES.map(async (dir) =>
      (await readdir(join(root, dir), { recursive: true })).map((name) => join(root, dir, name)),
    ),
  );
  const files = names
    .flat()
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".d.ts"));

  const [code, cards] = await Promise.all([
    readCode(files),
    readCode(files.filter((file) => CARD_SOURCES.test(file))),
  ]);
  // 「。」のあるものは説明なので外す。英字の番号も、名前ではない
  const cardNames = (cards.match(/"(?:[^"\\]|\\.)*"/g) ?? [])
    .filter((text) => !text.includes("。"))
    .join("")
    .replace(/\p{ASCII}/gu, "");
  return groupText(shownText(cardNames), code);
}

/**
 * 一覧の字を、同じ字が 2 度入らないように分ける。
 * どの書体の一覧にも無い字は、あとから加わった文言の字なので、どの書体でも最初のまとまりに入れる。
 */
export function groupText(
  lists: Record<string, readonly string[]>,
  used: string,
): (font: string) => string[] {
  const known = new Set(ASCII + Object.values(lists).flat().join(""));
  const fresh = [...new Set(used.match(/\P{ASCII}/gu))].filter((char) => !known.has(char)).join("");
  return (font) => {
    const [first = ASCII + used, ...rest] = lists[font] ?? [];
    const taken = new Set<string>();
    return [first + fresh, ...rest].map((list) => {
      const group = [...new Set(list)].filter((char) => !taken.has(char));
      for (const char of group) taken.add(char);
      return group.join("");
    });
  };
}

const withRange = (face: string, codes: readonly number[]) =>
  face.replace(/unicode-range:[^;}]+/, `unicode-range: ${writeRange(codes)}`);

/**
 * 書体の配り方を決める。
 *
 * もとの日本語の書体は 120 ほどの断片に分かれていて、1 画面で何十個も届く。そこで 2 つに分ける。
 *
 * - `400.css?shown`: 画面に出ると分かっている字だけを、書体ごとに数個のファイルにまとめたもの。
 * - `400.css`: もとの断片。人が入力した珍しい漢字など、まとまりに無い字だけを受け持つ。
 */
export function fonts(): Plugin {
  let root = "";
  let cacheDir = "";
  let groups: ReturnType<typeof collectGroups> | undefined;

  /** 書体から、使う字だけを抜き出したファイルを作る。前に作った同じものがあれば、それを使う。 */
  async function extract(font: Buffer, name: string, codes: number[]): Promise<string> {
    const text = String.fromCodePoint(...codes);
    const hash = createHash("sha256").update(font).update(`${KEEP_FEATURES}${text}`).digest("hex");
    const file = join(cacheDir, `${name}-${hash.slice(0, 12)}.woff2`);
    if (!existsSync(file)) {
      await mkdir(cacheDir, { recursive: true });
      const options = { targetFormat: "woff2", keepFeatures: KEEP_FEATURES } as const;
      // 途中で止まっても、壊れたファイルを残さない
      const temporary = `${file}.${process.pid}`;
      await writeFile(temporary, await subsetFont(font, text, options));
      await rename(temporary, file);
    }
    return file;
  }

  return {
    name: "fonts",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
      cacheDir = resolve(config.cacheDir, "fonts");
    },
    async transform(css, id) {
      const [path = "", query] = id.split("?");
      const [, name = "", weight] = path.match(/@fontsource\/([\w-]+)\/(\d+)\.css$/) ?? [];
      if (!name) return;

      const whole = join(dirname(path), `files/${name}-japanese-${weight}-normal.woff2`);
      // 日本語の字が無い書体は、もとのまま配る
      if (!existsSync(whole)) return;

      const font = await readFile(whole);
      groups ??= collectGroups(root);
      const lists = (await groups)(name);
      // CSS の範囲に入っていても、ファイルに字形の無い字がある。それは、もとの断片に任せる
      const drawn = readGlyphs(await subsetFont(font, lists.join(""), { targetFormat: "sfnt" }));
      const parts = lists
        .map((list) => codesOf(list).filter((code) => drawn.has(code)))
        .filter((codes) => codes.length > 0);
      const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];

      if (new URLSearchParams(query).has("shown")) {
        const made = await Promise.all(
          parts.map(async (codes) => {
            const file = await extract(font, `${name}-${weight}`, codes);
            const url = relative(dirname(path), file).replaceAll("\\", "/");
            const face = (faces[0] ?? "").replace(
              /src:[^;]+/,
              `src: url("${url}") format("woff2")`,
            );
            return withRange(face, codes);
          }),
        );
        return made.join("\n");
      }

      const shown = new Set(parts.flat());
      return faces
        .map((face) => ({ face, codes: readRange(face).filter((code) => !shown.has(code)) }))
        .filter(({ codes }) => codes.length > 0)
        .map(({ face, codes }) =>
          // 古い .woff は、いまのブラウザには要らない
          withRange(face.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/, ""), codes),
        )
        .join("\n");
    },
  };
}
