/**
 * 生成した画像を、アプリに同梱する形へ整える。
 *
 *   bun run art:import          art-inbox/ の画像を取り込む
 *
 * art-inbox/ に docs/04-art-prompts.md の名前（例: iron-sword.png）で置くと、
 * 決まった比率に切り抜き、WebP にして apps/web/src/assets/art/ へ書き出す。
 * 元の画像には手を付けない。
 */
import { mkdir, readdir } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { cardArtSlug, OFFICIAL_CARDS } from "@s4sa-field/shared";
import sharp from "sharp";

interface ArtSlot {
  folder: "cards" | "opponents" | "scenes";
  label: string;
  width: number;
  height: number;
}

const ROOT = resolve(import.meta.dir, "../../..");
const INBOX = join(ROOT, "art-inbox");
const OUTPUT = join(ROOT, "apps/web/src/assets/art");
const SOURCE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);

const SLOTS = new Map<string, ArtSlot>([
  ...OFFICIAL_CARDS.map((card): [string, ArtSlot] => [
    cardArtSlug(card.id),
    { folder: "cards", label: card.name, width: 640, height: 800 },
  ]),
  ["balanced", { folder: "opponents", label: "天秤の賢者", width: 720, height: 1200 }],
  ["aggressive", { folder: "opponents", label: "焔の騎士", width: 720, height: 1200 }],
  ["tactical", { folder: "opponents", label: "霧の道化", width: 720, height: 1200 }],
  ["workshop", { folder: "scenes", label: "工房", width: 960, height: 1280 }],
  ["online", { folder: "scenes", label: "オンライン", width: 720, height: 1200 }],
  ["tournament", { folder: "scenes", label: "大会", width: 1024, height: 768 }],
  ["victory", { folder: "scenes", label: "勝利", width: 640, height: 800 }],
  ["defeat", { folder: "scenes", label: "敗北", width: 640, height: 800 }],
  ["table", { folder: "scenes", label: "対戦の盤面", width: 1600, height: 900 }],
]);

await mkdir(INBOX, { recursive: true });

const unknown: string[] = [];
const failed: string[] = [];
let imported = 0;

for (const file of (await readdir(INBOX)).sort()) {
  const extension = extname(file).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(extension)) continue;
  const name = basename(file, extname(file)).toLowerCase().replaceAll("_", "-");
  const slot = SLOTS.get(name);
  if (!slot) {
    unknown.push(file);
    continue;
  }
  try {
    const folder = join(OUTPUT, slot.folder);
    await mkdir(folder, { recursive: true });
    await sharp(join(INBOX, file))
      .rotate()
      .resize(slot.width, slot.height, { fit: "cover" })
      .webp({ quality: 82 })
      .toFile(join(folder, `${name}.webp`));
    imported += 1;
    console.log(`取り込み  ${file} → ${slot.folder}/${name}.webp（${slot.label}）`);
  } catch (err) {
    failed.push(`${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const missing: string[] = [];
for (const [name, slot] of SLOTS) {
  if (!(await Bun.file(join(OUTPUT, slot.folder, `${name}.webp`)).exists())) {
    missing.push(`${name}（${slot.label}）`);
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
