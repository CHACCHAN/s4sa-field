/* 文字の番号と、CSS や書体のファイルでの書き方とを行き来する。 */

export const codesOf = (text: string) => [...text].map((char) => char.codePointAt(0) ?? 0);

/** `U+3042,U+4e00-4e10` の形の範囲に入る、文字の番号をすべて並べる。 */
export function readRange(css: string): number[] {
  return [...css.matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi)].flatMap(
    ([, from = "", to = from]) => between(Number.parseInt(from, 16), Number.parseInt(to, 16)),
  );
}

/** 文字の番号を、続いているものはまとめて `U+3042,U+4e00-4e10` の形にする。 */
export function writeRange(codes: readonly number[]): string {
  const runs: { from: number; to: number }[] = [];
  for (const code of [...codes].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && code === last.to + 1) last.to = code;
    else runs.push({ from: code, to: code });
  }
  return runs
    .map(({ from, to }) => `U+${from.toString(16)}${to > from ? `-${to.toString(16)}` : ""}`)
    .join(",");
}

/** 書体のファイル（sfnt）の対応表から、字形のある文字の番号を読む。 */
export function readGlyphs(font: Buffer): Set<number> {
  const u16 = (at: number) => font.readUInt16BE(at);
  const u32 = (at: number) => font.readUInt32BE(at);
  const list = <T>(length: number, item: (i: number) => T) =>
    Array.from({ length }, (_, i) => item(i));

  const entry = list(u16(4), (i) => 12 + i * 16).find(
    (at) => font.toString("latin1", at, at + 4) === "cmap",
  );
  if (entry === undefined) return new Set();

  const cmap = u32(entry + 8);
  const segmented = list(u16(cmap + 2), (i) => cmap + u32(cmap + 8 + i * 8)).filter(
    (at) => u16(at) === 4,
  );
  // 番号の続く区間ごとに、終わりの番号と始まりの番号が、別々の列に並んでいる
  const ranges = segmented.flatMap((at) =>
    list(u16(at + 6) / 2, (i) => between(u16(at + 16 + u16(at + 6) + i * 2), u16(at + 14 + i * 2))),
  );
  return new Set(ranges.flat());
}

function between(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
