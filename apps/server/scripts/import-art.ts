/**
 * 生成した画像を、アプリに同梱する軽い絵にする。
 *
 *   bun run art:import          art-inbox/ の画像を取り込み、足りない絵を作る
 *   bun run art:import --all    しまってある元絵から、すべて作り直す
 *
 * art-inbox/ に docs/04-art-prompts.md の名前で置く。`trade_04_sell.png` のような、
 * 種類と番号が付いた名前でもよい。元絵は apps/web/art/ にしまい、
 * 画面に配るほうを apps/web/src/assets/art/ に書き出す。刷り方は 2 つ。
 *
 * - 色刷り: 地の色ごと見せる絵。AVIF の大小 2 枚（`sell.avif` と `sell.small.avif`）
 * - 点刷り: 色を持たない点だけの絵。置いた場所の文字色で刷られる（`table.webp`）
 *
 * まだ使う場面の無い絵は waiting/ に置く。画面には配られない。
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { cardArtSlug, OFFICIAL_CARDS } from "@s4sa-field/shared";
import sharp from "sharp";

/** 点刷りの大きさ */
interface Dots {
  /** 元絵の大きさ（px） */
  width: number;
  height: number;
  /** 横に並べる点の数。縦は比率から決まる */
  dots: number;
  /** 暗い地に明るい線で描いた絵。明るいほうを点にする */
  lightOnDark?: boolean;
}

interface ArtSlot {
  /** 置き場所。`cards/iron-sword` のように書く */
  path: string;
  label: string;
  /** 書いてあれば点刷り、無ければ色刷り */
  dots?: Dots;
}

/** 色刷りの大きさ（px）。小さいほうは手札に使う */
const COLOR_SIZES = [
  { size: 512, suffix: "" },
  { size: 256, suffix: ".small" },
] as const;

const ENGRAVING: Dots = { width: 640, height: 800, dots: 240 };
const PORTRAIT: Dots = { width: 720, height: 1200, dots: 240 };

const ROOT = resolve(import.meta.dir, "../../..");
const INBOX = join(ROOT, "art-inbox");
const ORIGINALS = join(ROOT, "apps/web/art");
const OUTPUT = join(ROOT, "apps/web/src/assets/art");
const SOURCE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);

/**
 * 届いた画像の名前と、アプリの中での置き場所の名前が違うもの。1 枚を 2 か所で使うこともある。
 * 種類が違うだけで名前が同じ絵は、`armor-…` のように種類を付けて書く。
 */
const ALIASES: Record<string, string[]> = {
  afterglow: ["doom"],
  "solar-eclipse": ["eclipse-nova"],
  "hell-plague": ["hell", "hell-curse"],
  "heaven-plague": ["heaven"],
  "dark-cloud": ["gloom"],
  "dew-vial": ["moon-herb"],
  "nectar-flask": ["potion"],
  "incense-bloom": ["ether"],
  "golden-conch": ["gold-bag"],
  "purifying-soap": ["panacea"],
  "flame-orb": ["spark"],
  "frost-shard": ["ice-shard"],
  "world-bough": ["thorn-burst"],
  "monolith-fall": ["stone-fang"],
  "holy-ray": ["solar-burst"],
  "plague-wind": ["winter-breath"],
  "blinding-mist": ["white-whisper"],
  "prism-flash": ["blinding-star"],
  "lullaby-dream": ["dream-sand"],
  "ominous-cloud": ["storm-omen"],
  waterfall: ["tidal-wave"],
  "magma-eruption": ["flare-storm"],
  "healing-spring": ["healing-rain"],
  "leather-hood": ["leather-cap"],
  "iron-chainmail": ["chain-mail"],
  "steel-plate": ["iron-armor"],
  "fire-dragon-gauntlets": ["ember-gauntlet"],
  "fire-crimson-robe": ["flame-mantle"],
  "water-tidal-boots": ["tide-bracer"],
  "water-glacier-shield": ["fire-ward"],
  "wood-vine-gauntlets": ["root-boots"],
  "wood-ancient-tree-shield": ["wooden-shield"],
  "earth-granite-helm": ["clay-helm"],
  "earth-monolith-shield": ["earth-aegis"],
  "light-holy-prism-shield": ["light-barrier"],
  "mirror-shield": ["mirror-cloak"],
  "prism-barrier": ["deflect-buckler"],
  "dark-umbral-cloak": ["shadow-veil"],
  hatchet: ["hunting-knife"],
  "deflecting-blade": ["iron-sword"],
  "copper-club": ["bronze-mace"],
  "grand-spear": ["knight-lance"],
  "cursed-greatsword": ["cursed-axe"],
  "fire-blaze-blade": ["fire-blade"],
  "water-sacred-lance": ["aqua-lance"],
  "wood-verdant-blade": ["gale-whip"],
  "wood-dream-mallet": ["dream-sickle"],
  "earth-boulder-warhammer": ["terra-hammer"],
  "light-star-staff": ["holy-rapier"],
  "light-holy-cross-halberd": ["dawn-halberd"],
  "dark-serpent-blade": ["shadow-dagger"],
  blowgun: ["whetstone"],
  crossbow: ["war-drum"],
  "fire-ignition-wand": ["blaze-spear"],
  "water-frost-bow": ["frost-bow"],
  "wood-bishop-crosier": ["wood-staff"],
  "warrior-bow": ["arrow-rain"],
  "earth-adamant-chakram": ["catapult"],
  "psychic-card": ["scout-scroll"],
  "sun-amulet": ["taunt-banner"],
  "mirage-veil": ["stealth-mist"],
  "binding-cord": ["soul-link"],
  "light-seraph-bow": ["ascension-bow"],
  "divine-thunder": ["divine-verdict"],
  "armor-sanctuary-wall": ["sanctuary-stone"],
  "miracle-sanctuary-wall": ["miracle-wall"],
};

const SLOTS = new Map<string, ArtSlot>(
  [
    ...OFFICIAL_CARDS.map((card) => ({
      path: `cards/${cardArtSlug(card.id)}`,
      label: card.name,
    })),
    { path: "statuses/cold", label: "風邪" },
    { path: "statuses/fever", label: "熱病" },
    { path: "statuses/hell", label: "地獄病" },
    { path: "statuses/heaven", label: "天上病" },
    { path: "statuses/fog", label: "霧" },
    { path: "statuses/flash", label: "閃光" },
    { path: "statuses/dream", label: "夢" },
    { path: "statuses/gloom", label: "暗雲" },
    { path: "events/discard", label: "捨てる" },
    { path: "events/sacrifice", label: "ささげる" },
    { path: "events/doom", label: "終末の訪れ" },
    { path: "events/crimson-imp", label: "紅蓮の小悪魔" },
    { path: "events/azure-imp", label: "蒼氷の小悪魔" },
    { path: "events/emerald-imp", label: "翡翠の小悪魔" },
    { path: "events/gilded-seraph", label: "偽光の堕天使" },
    { path: "events/eclipse-fiend", label: "黒翼の熾悪魔" },
    { path: "scenes/workshop", label: "工房", dots: { width: 960, height: 1280, dots: 320 } },
    { path: "scenes/online", label: "オンライン", dots: { ...PORTRAIT, dots: 320 } },
    { path: "scenes/tournament", label: "大会", dots: { ...ENGRAVING, dots: 360 } },
    { path: "scenes/victory", label: "勝利", dots: ENGRAVING },
    { path: "scenes/defeat", label: "敗北", dots: ENGRAVING },
    {
      path: "scenes/table",
      label: "対戦の盤面",
      dots: { width: 1344, height: 756, dots: 896, lightOnDark: true },
    },
  ].map((slot): [string, ArtSlot] => [basename(slot.path), slot]),
);

/** 点を打つ順番を決める、8×8 の升目。値が小さい升から先に埋まる。 */
function thresholds(size: number): number[][] {
  if (size === 1) return [[0]];
  const half = size / 2;
  const inner = thresholds(half);
  const offsets = [
    [0, 2],
    [3, 1],
  ];
  return Array.from({ length: size }, (_, y) =>
    Array.from(
      { length: size },
      (_, x) =>
        4 * (inner[y % half]?.[x % half] ?? 0) +
        (offsets[Math.floor(y / half)]?.[Math.floor(x / half)] ?? 0),
    ),
  );
}
const GRID = thresholds(8);

const outputFile = (path: string, extension: string) => join(OUTPUT, `${path}${extension}`);
const exists = (file: string) => Bun.file(file).exists();

/** 元絵の濃淡を、同じ大きさの点の密度に置き換える。色は持たず、点のところだけが不透明になる。 */
async function writeDots(source: string, path: string, shape: Dots): Promise<void> {
  const { width, height, dots, lightOnDark = false } = shape;
  const rows = Math.round((dots * height) / width);
  const { data, info } = await sharp(source)
    .resize(dots, rows, { fit: "cover" })
    .greyscale()
    .normalise({ lower: 2, upper: 98 })
    // 紙のざらつきが点にならないよう、地の側へ少し寄せる
    .linear(lightOnDark ? 1.6 : 1.2, lightOnDark ? -64 : 4)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = Buffer.alloc(dots * rows * 4);
  for (let i = 0; i < dots * rows; i++) {
    const level = GRID[Math.floor(i / dots) % 8]?.[(i % dots) % 8] ?? 0;
    const isLight = (data[i * info.channels] ?? 0) > (level + 0.5) * 4;
    if (isLight === lightOnDark) pixels[i * 4 + 3] = 255;
  }
  await sharp(pixels, { raw: { width: dots, height: rows, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toFile(outputFile(path, ".webp"));
}

async function writeColor(source: string, path: string): Promise<void> {
  await Promise.all(
    COLOR_SIZES.map(({ size, suffix }) =>
      sharp(source)
        .resize(size, size, { fit: "cover" })
        .avif({ quality: 50, effort: 4 })
        .toFile(outputFile(path, `${suffix}.avif`)),
    ),
  );
}

/** 置き場所に合う絵を書き出す。元絵がまだ無ければ false を返す。 */
async function print({ path, dots }: ArtSlot, redo: boolean): Promise<boolean> {
  const original = join(ORIGINALS, `${path}.webp`);
  // 新しい絵が届くまでは、はじめの銅版画を点刷りにして使う
  const engraving = join(ORIGINALS, path.replace(/^cards\//, "engravings/")).concat(".webp");
  const hasOriginal = await exists(original);
  if (!hasOriginal && !(await exists(engraving))) return false;

  const shape = hasOriginal ? dots : ENGRAVING;
  await mkdir(dirname(outputFile(path, "")), { recursive: true });
  if (!redo && (await exists(outputFile(path, shape ? ".webp" : ".avif")))) return true;
  if (shape) {
    await writeDots(hasOriginal ? original : engraving, path, shape);
  } else {
    await writeColor(original, path);
    await rm(outputFile(path, ".webp"), { force: true });
  }
  return true;
}

await mkdir(INBOX, { recursive: true });

const redoAll = process.argv.includes("--all");
const arrived = new Set<ArtSlot>();
const unknown: string[] = [];
const failed: string[] = [];

for (const file of (await readdir(INBOX)).sort()) {
  const extension = extname(file).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(extension)) continue;
  const [, kind, delivered = ""] =
    basename(file, extname(file))
      .toLowerCase()
      .match(/^(?:([a-z]+)_\d+_)?(.+)$/) ?? [];
  const name = delivered.replaceAll("_", "-");
  const slots = (ALIASES[`${kind}-${name}`] ?? ALIASES[name] ?? [name]).flatMap(
    (target) => SLOTS.get(target) ?? [],
  );
  // 種類の付いた名前なら、まだ使う場面が無くても軽くして控えに置く
  if (slots.length === 0 && kind) slots.push({ path: `waiting/${kind}-${name}`, label: "控え" });
  if (slots.length === 0) {
    unknown.push(file);
    continue;
  }
  for (const slot of slots) {
    try {
      const original = join(ORIGINALS, `${slot.path}.webp`);
      const { width, height } = slot.dots ?? { width: 512, height: 512 };
      await mkdir(dirname(original), { recursive: true });
      await sharp(join(INBOX, file))
        .rotate()
        .resize(width, height, { fit: "cover" })
        .webp({ quality: 90, effort: 6 })
        .toFile(original);
      arrived.add(slot);
      console.log(`取り込み  ${file} → ${slot.path}（${slot.label}）`);
    } catch (err) {
      failed.push(`${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

const missing: string[] = [];
await Promise.all(
  [...new Set([...SLOTS.values(), ...arrived])].map(async (slot) => {
    if (await print(slot, redoAll || arrived.has(slot))) return;
    missing.push(`${basename(slot.path)}（${slot.label}）`);
  }),
);

console.log(
  `\n${arrived.size}枚を取り込みました。そろった画像: ${SLOTS.size - missing.length}/${SLOTS.size}`,
);
if (missing.length > 0) console.log(`まだ無い画像: ${missing.join("、")}`);
if (unknown.length > 0) console.log(`名前が合わず飛ばしたファイル: ${unknown.join("、")}`);
if (failed.length > 0) {
  console.error(`読み込めなかったファイル:\n  ${failed.join("\n  ")}`);
  process.exit(1);
}
