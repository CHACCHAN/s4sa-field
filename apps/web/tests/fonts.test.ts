import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFICIAL_CARDS } from "@s4sa-field/shared";
import subsetFont from "subset-font";
import { fonts, groupText } from "../vite/fonts";
import { codesOf, readGlyphs, readRange, writeRange } from "../vite/glyphs";

describe("文字の範囲", () => {
  test("続いた番号はまとめて書き、読むと元に戻る", () => {
    expect(writeRange([0x33, 0x31, 0x32, 0x3042])).toBe("U+31-33,U+3042");
    expect(readRange("unicode-range: U+31-33, U+3042;")).toEqual([0x31, 0x32, 0x33, 0x3042]);
  });
});

describe("字のまとめ方", () => {
  const groupsOf = groupText({ 見出し: ["火剣", "剣盾"], 本文: ["火水"] }, "火剣盾水新a");

  test("同じ字は、先に書いたほうにだけ入る", () => {
    expect(groupsOf("見出し")).toEqual(["火剣新", "盾"]);
  });

  test("どの一覧にも無い新しい字は、どの書体でも最初のまとまりに入る", () => {
    expect(groupsOf("本文")).toEqual(["火水新"]);
  });

  test("一覧の無い書体には、使う字をすべて 1 つにまとめる", () => {
    const [all = "", ...rest] = groupsOf("ほかの書体");
    expect(rest).toEqual([]);
    expect([..."火剣盾水新aZ0"].filter((char) => !all.includes(char))).toEqual([]);
  });
});

describe("書体の分け方", () => {
  const weights = { dotgothic16: 400, "shippori-mincho": 500, "zen-kaku-gothic-new": 400 };
  type Font = keyof typeof weights;
  let temporary = "";

  beforeAll(async () => {
    temporary = await mkdtemp(join(tmpdir(), "fonts-"));
  });
  afterAll(() => rm(temporary, { recursive: true }));

  /** root のソースに合わせて、まとまり（shown）と、もとの断片（rest）の CSS を作る。 */
  const split = async (name: Font, root = resolve(import.meta.dir, "..")) => {
    const plugin = fonts() as unknown as {
      configResolved: (config: { root: string; cacheDir: string }) => void;
      transform: (css: string, id: string) => Promise<string>;
    };
    plugin.configResolved({ root, cacheDir: join(temporary, "cache") });
    const path = fileURLToPath(import.meta.resolve(`@fontsource/${name}/${weights[name]}.css`));
    const css = await readFile(path, "utf8");
    const [shown, rest] = await Promise.all([
      plugin.transform(css, `${path}?shown`),
      plugin.transform(css, path),
    ]);
    return { path, css, shown, rest };
  };

  test.each(Object.keys(weights) as Font[])(
    "%s の字は、どれも 1 か所だけが受け持つ",
    async (name) => {
      const { path, css, shown, rest } = await split(name);
      const [inShown, inRest] = [shown, rest].map((text) => new Set(readRange(text)));
      const lost = readRange(css).filter((code) => !inShown?.has(code) && !inRest?.has(code));
      const doubled = [...(inShown ?? [])].filter((code) => inRest?.has(code));
      expect({ lost, doubled }).toEqual({ lost: [], doubled: [] });

      for (const face of shown.split("@font-face").slice(1)) {
        const file = join(dirname(path), face.match(/url\("([^"]+)"\)/)?.[1] ?? "");
        const codes = readRange(face);
        const text = String.fromCodePoint(...codes);
        const glyphs = readGlyphs(
          await subsetFont(await readFile(file), text, { targetFormat: "sfnt" }),
        );
        expect(codes.filter((code) => !glyphs.has(code))).toEqual([]);
      }
    },
  );

  test("標準カードの名前は、まとまりの字だけで書ける", async () => {
    const shown = new Set(readRange((await split("shippori-mincho")).shown));
    const names = OFFICIAL_CARDS.map((card) => card.name).join("");
    expect(codesOf(names).filter((code) => !shown.has(code))).toEqual([]);
  });

  test("文言やカードを足すと、その字もまとまりに入る", async () => {
    const root = join(temporary, "apps/web");
    const presets = join(temporary, "packages/shared/src/presets/standard");
    await Promise.all([join(root, "src"), presets].map((dir) => mkdir(dir, { recursive: true })));
    await writeFile(join(root, "src/New.tsx"), 'export const text = "薔薇"; // 鯨');
    await writeFile(join(presets, "new.ts"), 'export const card = ["麒麟", "蝶が舞う。"];');

    const added = async (name: Font) => {
      const shown = new Set(readRange((await split(name, root)).shown));
      return [..."薔薇麒麟蝶舞鯨"].filter((char) => shown.has(char.codePointAt(0) ?? 0)).join("");
    };
    // カードの名前は明朝で出る。ボタンの書体には要らない
    expect(await added("shippori-mincho")).toBe("薔薇麒麟蝶舞");
    expect(await added("dotgothic16")).toBe("薔薇蝶舞");
  });
});
