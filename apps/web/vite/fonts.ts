import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import subsetFont from "subset-font";
import { type Plugin, transformWithEsbuild } from "vite";

/** 画面に出る文字が書いてある場所 */
const TEXT_SOURCES = ["src", "../../packages/shared/src"];

/** 対戦と工房に入るまで要らない文字の置き場所。カードの名前と説明も、こちらに入る */
const INNER_SOURCES = /^(src\/(battle|editor)|\.\.\/\.\.\/packages)\//;

/** コメントを除いた、プログラムの中の日本語などの文字を集める。 */
async function charsIn(files: string[]): Promise<Set<string>> {
  const codes = await Promise.all(
    files.map(async (file) => {
      const source = await readFile(file, "utf8");
      const options = { minify: true, charset: "utf8", sourcemap: false } as const;
      return (await transformWithEsbuild(source, file, options)).code;
    }),
  );
  return new Set(codes.join("").match(/\P{ASCII}/gu));
}

/** 使う文字を、早く要る順に 2 つのまとまりに分ける。 */
async function collectGroups(root: string): Promise<string[][]> {
  const files = (
    await Promise.all(
      TEXT_SOURCES.map(async (dir) =>
        (await readdir(join(root, dir), { recursive: true })).map((name) => join(dir, name)),
      ),
    )
  )
    .flat()
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".d.ts"));
  const paths = (inner: boolean) =>
    files.filter((file) => INNER_SOURCES.test(file) === inner).map((file) => join(root, file));

  const [entry, inner] = await Promise.all([charsIn(paths(false)), charsIn(paths(true))]);
  return [[...entry], [...inner].filter((char) => !entry.has(char))];
}

/** `U+3042,U+4e00-4e10` の形の範囲に入っているかを調べる関数を返す。 */
function rangeTester(unicodeRange: string): (char: string) => boolean {
  const ranges = [...unicodeRange.matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi)].map(
    ([, from = "", to = from]) => [Number.parseInt(from, 16), Number.parseInt(to, 16)] as const,
  );
  return (char) => {
    const code = char.codePointAt(0) ?? 0;
    return ranges.some(([from, to]) => from <= code && code <= to);
  };
}

/**
 * 書体の配り方を決める。
 *
 * - 古い .woff は、いまのブラウザには要らないので外す。
 * - 日本語の書体は 120 ほどの断片に分かれていて、1 画面で何十個も届く。
 *   画面で使うと分かっている文字は、ビルドのときに 2 つのまとまりにして先に使う。
 *   人が入力した珍しい漢字のように、まとまりに無い文字だけ、もとの断片から届く。
 */
export function fonts(): Plugin {
  let root = "";
  let cacheDir = "";
  let isBuild = false;
  let groups: Promise<string[][]> | undefined;

  async function groupFaces(cssPath: string, css: string): Promise<string> {
    const [, name = "", weight = ""] = cssPath.match(/@fontsource\/([\w-]+)\/(\d+)\.css$/) ?? [];
    const whole = join(dirname(cssPath), `files/${name}-japanese-${weight}-normal.woff2`);
    if (!existsSync(whole)) return "";

    const family = css.match(/font-family:\s*([^;]+);/)?.[1];
    // 番号のついた断片が受け持つ文字だけを扱う。英数字と記号は、別の小さなファイルのままにする
    const inSlices = rangeTester(
      css
        .split("@font-face")
        .filter((face) => /-\d+-\d+-normal\.woff2/.test(face))
        .map((face) => face.match(/unicode-range:([^;]+);/)?.[1] ?? "")
        .join(","),
    );
    const font = await readFile(whole);
    await mkdir(cacheDir, { recursive: true });

    groups ??= collectGroups(root);
    const faces = await Promise.all(
      (await groups).map(async (group, i) => {
        const chars = group.filter(inSlices).sort();
        const file = join(cacheDir, `${name}-${weight}-${i === 0 ? "entry" : "inner"}.woff2`);
        await writeFile(file, await subsetFont(font, chars.join(""), { targetFormat: "woff2" }));
        const url = relative(dirname(cssPath), file).replaceAll("\\", "/");
        const range = chars.map((char) => `U+${char.codePointAt(0)?.toString(16)}`).join(",");
        return `@font-face{font-family:${family};font-style:normal;font-display:swap;font-weight:${weight};src:url("${url}") format("woff2");unicode-range:${range}}`;
      }),
    );
    // 同じ名前の書体は、あとに書いたものから順に使われる
    return faces.join("\n");
  }

  return {
    name: "fonts",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
      cacheDir = resolve(config.cacheDir, "fonts");
      isBuild = config.command === "build";
    },
    async transform(code, id) {
      if (!/@fontsource\/[\w-]+\/\d+\.css$/.test(id)) return;
      const css = code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, "");
      return isBuild ? `${css}\n${await groupFaces(id, css)}` : css;
    },
  };
}
