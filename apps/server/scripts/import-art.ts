/**
 * 生成した画像を、アプリに同梱する形へ整える。
 *
 *   bun run art:import          art-inbox/ の画像を取り込む
 *
 * art-inbox/ に docs/04-art-prompts.md の名前（例: iron-sword.png）で置くと、
 * 決まった比率に切り抜き、WebP にして apps/web/src/assets/art/ へ書き出す。
 * 小さく見せるときのための半分の大きさ（iron-sword.small.webp）も一緒に作る。
 * 元の画像には手を付けない。
 */
import { mkdir, readdir } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { artSize, cardArtSlug, OFFICIAL_CARDS, smallArtPath } from "@s4sa-field/shared";
import sharp from "sharp";

interface ArtSlot {
  /** 置き場所。`cards/iron-sword` のように書く */
  path: string;
  label: string;
}

const ROOT = resolve(import.meta.dir, "../../..");
const INBOX = join(ROOT, "art-inbox");
const OUTPUT = join(ROOT, "apps/web/src/assets/art");
const SOURCE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);

const SLOTS = new Map<string, ArtSlot>(
  [
    ...OFFICIAL_CARDS.map((card) => ({
      path: `cards/${cardArtSlug(card.id)}`,
      label: card.name,
    })),
    { path: "opponents/balanced", label: "天秤の賢者" },
    { path: "opponents/aggressive", label: "焔の騎士" },
    { path: "opponents/tactical", label: "霧の道化" },
    { path: "scenes/workshop", label: "工房" },
    { path: "scenes/online", label: "オンライン" },
    { path: "scenes/tournament", label: "大会" },
    { path: "scenes/victory", label: "勝利" },
    { path: "scenes/defeat", label: "敗北" },
    { path: "scenes/table", label: "対戦の盤面" },
  ].map((slot) => [basename(slot.path), slot]),
);

const outputFile = (path: string) => join(OUTPUT, `${path}.webp`);

/** 小さい版を作る。取り込み済みの画像に小さい版が無いときも、ここで補う。 */
async function writeSmall(path: string): Promise<void> {
  const smallPath = smallArtPath(path);
  if (!smallPath) return;
  const { width, height } = artSize(path);
  await sharp(outputFile(path))
    .resize(width / 2, height / 2)
    .webp({ quality: 82 })
    .toFile(outputFile(smallPath));
}

await mkdir(INBOX, { recursive: true });

const unknown: string[] = [];
const failed: string[] = [];
let imported = 0;

for (const file of (await readdir(INBOX)).sort()) {
  const extension = extname(file).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(extension)) continue;
  const slot = SLOTS.get(basename(file, extname(file)).toLowerCase().replaceAll("_", "-"));
  if (!slot) {
    unknown.push(file);
    continue;
  }
  try {
    const { width, height } = artSize(slot.path);
    await mkdir(dirname(outputFile(slot.path)), { recursive: true });
    await sharp(join(INBOX, file))
      .rotate()
      .resize(width, height, { fit: "cover" })
      .webp({ quality: 82 })
      .toFile(outputFile(slot.path));
    await writeSmall(slot.path);
    imported += 1;
    console.log(`取り込み  ${file} → ${slot.path}.webp（${slot.label}）`);
  } catch (err) {
    failed.push(`${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const missing: string[] = [];
for (const [name, { path, label }] of SLOTS) {
  if (!(await Bun.file(outputFile(path)).exists())) {
    missing.push(`${name}（${label}）`);
    continue;
  }
  const smallPath = smallArtPath(path);
  if (smallPath && !(await Bun.file(outputFile(smallPath)).exists())) await writeSmall(path);
}

console.log(
  `\n${imported}枚を取り込みました。そろった画像: ${SLOTS.size - missing.length}/${SLOTS.size}`,
);
if (missing.length > 0) console.log(`まだ無い画像: ${missing.join("、")}`);
if (unknown.length > 0) console.log(`名前が合わず飛ばしたファイル: ${unknown.join("、")}`);
if (failed.length > 0) {
  console.error(`読み込めなかったファイル:\n  ${failed.join("\n  ")}`);
  process.exit(1);
}
