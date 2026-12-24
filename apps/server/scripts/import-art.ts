/**
 * 生成した画像を、アプリに同梱する形へ整える。
 *
 *   bun run art:import          art-inbox/ の画像を取り込む
 *
 * art-inbox/ に docs/04-art-prompts.md の名前（例: iron-sword.png）で置くと、
 * 決まった比率に切り抜き、WebP にして apps/web/src/assets/art/ へ書き出す。
 * 画面に合わせて使い分ける、もう 1 つの版（iron-sword.small.webp など）も一緒に作る。
 * 元の画像には手を付けない。
 */
import { mkdir, readdir } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { type ArtFile, artFile, artVariant, cardArtSlug, OFFICIAL_CARDS } from "@s4sa-field/shared";
import sharp from "sharp";

interface ArtSlot {
  /** 置き場所。`cards/iron-sword` のように書く */
  path: string;
  label: string;
  /** WebP の画質。何も書かなければ QUALITY */
  quality?: number;
}

/** 銅版画の細い線が、いちばん大きく見せても崩れない画質 */
const QUALITY = 75;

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
    // 暗い面にうすく敷くだけなので、強く縮めても見た目は変わらない
    { path: "scenes/table", label: "対戦の盤面", quality: 50 },
  ].map((slot) => [basename(slot.path), slot]),
);

const outputFile = (path: string) => join(OUTPUT, `${path}.webp`);

async function writeArt(source: string, file: ArtFile, quality = QUALITY): Promise<void> {
  await sharp(source)
    .rotate()
    .resize(file.width, file.height, { fit: "cover" })
    .webp({ quality, effort: 6 })
    .toFile(outputFile(file.path));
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
    const source = join(INBOX, file);
    const art = artFile(slot.path);
    await mkdir(dirname(outputFile(slot.path)), { recursive: true });
    await writeArt(source, art, slot.quality);
    await writeArt(source, artVariant(art), slot.quality);
    imported += 1;
    console.log(`取り込み  ${file} → ${slot.path}.webp（${slot.label}）`);
  } catch (err) {
    failed.push(`${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const missing: string[] = [];
for (const [name, { path, label, quality }] of SLOTS) {
  if (!(await Bun.file(outputFile(path)).exists())) {
    missing.push(`${name}（${label}）`);
    continue;
  }
  // 手で直接置いた画像には、もう 1 つの版をここで補う
  const variant = artVariant(artFile(path));
  if (!(await Bun.file(outputFile(variant.path)).exists())) {
    await writeArt(outputFile(path), variant, quality);
  }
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
