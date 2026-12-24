import { type CardDefinition, combineElements, type Element } from "@s4sa-field/shared";

/** 背景に見せる場面。色は index.css の --scene-* で決め、ここでは模様だけを決める。 */
export type Mood =
  | Exclude<Element, "none">
  | "strike"
  | "heal"
  | "trade"
  | "cold"
  | "fever"
  | "hell"
  | "heaven"
  | "fog"
  | "flash"
  | "dream"
  | "gloom"
  | "doom";

/** その札が起こす場面。武器は属性が無くても斬撃を見せる。静かな札は背景を変えない。 */
export function moodOfCards(cards: readonly CardDefinition[]): Mood | undefined {
  const [lead] = cards;
  if (!lead) return undefined;
  const element = combineElements(cards);
  if (element !== "none") return element;
  if (lead.trade) return "trade";
  return lead.attack > 0 ? "strike" : undefined;
}

/**
 * 点の濃さ（0〜1）。x は左から、y は上から。どちらも画面の高さを 1 とする。
 * wide は画面の横幅、t は場面が始まってからの秒数。
 */
type Field = (x: number, y: number, t: number, wide: number) => number;

const TABLE = Float32Array.from({ length: 256 }, (_, i) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
});
const hash = (x: number, y: number) => TABLE[(x * 37 + y * 101) & 255] ?? 0;
const ease = (v: number) => v * v * (3 - 2 * v);

/** なめらかなむら */
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = ease(x - ix);
  const fy = ease(y - iy);
  const top = hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx;
  const bottom = hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx;
  return top * (1 - fy) + bottom * fy;
}

const wave = (v: number) => 0.5 + 0.5 * Math.sin(v);

/** 下から立ちのぼる炎 */
const flames =
  (speed: number, height: number): Field =>
  (x, y, t) =>
    (y - 1 + height) * 1.3 +
    (noise(x * 5, y * 4 + t * speed) * 0.65 +
      noise(x * 12, y * 9 + t * speed * 1.8) * 0.35 -
      0.55) *
      1.2;

/** 一点から広がる光の筋 */
const rays =
  (centerY: number, turn: number, reach: number): Field =>
  (x, y, t, wide) => {
    const dx = x - wide / 2;
    const dy = y - centerY;
    return wave(Math.atan2(dy, dx) * 24 + t * turn) ** 1.5 * (1 - Math.hypot(dx, dy) * reach);
  };

/** 欠けた日のまわりに、暗がりが渦を巻く */
const eclipse: Field = (x, y, t, wide) => {
  const dx = x - wide / 2;
  const dy = y - 0.4;
  const r = Math.hypot(dx, dy);
  const corona = Math.exp(-(((r - 0.36) / 0.022) ** 2)) * 0.9;
  const turn = Math.atan2(dy, dx) + r * 2.4 - t * 0.16;
  const swirl = noise(Math.cos(turn) * 2.6 + 9, Math.sin(turn) * 2.6 + 9);
  return Math.max(corona, (r - 0.42) * 0.7 + (swirl - 0.45) * 0.7);
};

/** 木の年輪や、水面の輪のように広がる円 */
const rings =
  (centerX: number, centerY: number, gap: number, speed: number, wobble: number): Field =>
  (x, y, t, wide) => {
    const r = Math.hypot(x - wide * centerX, y - centerY) + noise(x * 3 + 5, y * 3 + 5) * wobble;
    return wave(r * gap - t * speed) ** 2 * (0.75 - r * 0.3);
  };

/** 粒がゆっくり上る、または下る。shape は粒のかたち */
const drift =
  (
    columns: number,
    speed: number,
    size: number,
    shape: (dx: number, dy: number) => boolean,
    ground: (y: number) => number,
  ): Field =>
  (x, y, t) => {
    const column = Math.floor(x * columns);
    const seed = hash(column, 7);
    for (let i = 0; i < 2; i++) {
      const at = seed + i * 0.5 + t * speed * (0.6 + hash(column, 13 + i));
      const dy = (y - (at - Math.floor(at)) * 1.2 + 0.1) / size;
      const sway = Math.sin(t * 0.8 + seed * 20) * 0.15;
      const dx = (x * columns - column - 0.5 - sway) / columns / size;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && shape(dx, dy)) return 1;
    }
    return ground(y);
  };

const disc = (dx: number, dy: number) => dx * dx + dy * dy < 0.8;
const coin = (dx: number, dy: number) => {
  const r = dx * dx + dy * dy;
  return r < 0.95 && (r > 0.5 || Math.abs(dx) < 0.16);
};
const cross = (dx: number, dy: number) => Math.abs(dx) < 0.3 || Math.abs(dy) < 0.3;

export const FIELDS: Record<Mood, Field> = {
  fire: flames(1.1, 0.7),
  hell: flames(0.7, 0.95),
  fever: (x, y, t) => wave(y * 34 + Math.sin(x * 9 + t * 2) * 2 + t * 4) * (0.15 + y * 0.45),
  water: (x, y, t) => {
    const surface = 0.42 + 0.03 * Math.sin(x * 6 + t * 1.6) + 0.018 * Math.sin(x * 14 - t * 2.2);
    if (y < surface) return y > surface - 0.012 ? 0.9 : 0;
    const ripple = wave(y * 58 + 2.2 * Math.sin(x * 5 + t) - t * 1.8) ** 3;
    return 0.16 + ripple * 0.5 + (y - surface) * 0.25;
  },
  wood: rings(0.12, 0.95, 46, 0.7, 0.16),
  earth: (x, y, t) => {
    const shake = Math.sin(t * 46) * Math.exp(-t * 5) * 0.012;
    let density = 0;
    for (let layer = 0; layer < 4; layer++) {
      const step = Math.floor((x + layer * 0.37) * (9 - layer)) / (9 - layer);
      const top = 0.36 + layer * 0.17 + (noise(step * 4 + layer * 9, layer * 3 + 2) - 0.5) * 0.26;
      if (y + shake > top) density = 0.16 + layer * 0.16;
    }
    return density;
  },
  light: rays(-0.12, 0.3, 0.55),
  heaven: (x, y, t, wide) =>
    Math.max(
      rays(-0.3, 0.12, 0.6)(x, y, t, wide),
      (y - 0.72) * 2 + (noise(x * 4 - t * 0.12, 5) - 0.5) * 0.9,
    ),
  flash: rays(0.42, 1.2, 0.75),
  dark: eclipse,
  doom: eclipse,
  strike: (x, y, t) => noise((x * 0.55 + y) * 30, (x - y) * 1.1 - t * 2.4) ** 4 * 1.1,
  heal: drift(11, -0.13, 0.028, cross, (y) => (y - 0.62) * 0.9),
  trade: drift(8, 0.2, 0.045, coin, (y) => (y - 0.7) * 0.8),
  cold: drift(22, 0.12, 0.011, disc, (y) => Math.max((y - 0.7) * 1.1, (0.12 - y) * 2)),
  fog: (x, y, t) =>
    noise(x * 1.5 - t * 0.16, y * 6) * 0.6 + noise(x * 3 + t * 0.1, y * 12) * 0.3 - 0.12,
  dream: rings(0.5, 0.42, 30, 1.1, 0.05),
  gloom: (x, y, t) =>
    Math.max((0.34 - y) * 1.6 + (noise(x * 4 + t * 0.15, y * 6) - 0.5) * 0.9, 0) +
    noise(x * 70, y * 2.4 - t * 3.2) ** 6 * 1.3,
};

/** 名札の上で動く、かかっている効果の模様。背景より小さいので、粒を大きくする。 */
export const AURAS: Record<string, Field> = {
  cold: drift(9, 0.16, 0.05, disc, (y) => (y - 0.82) * 1.6),
  fever: (x, y, t) => wave(y * 16 + Math.sin(x * 5 + t * 2) * 1.6 + t * 3) ** 2 * y * 0.75,
  hell: (x, y, t) => flames(0.8, 0.8)(x * 0.7, y, t, 1),
  heaven: (x, y, t, wide) => rays(1.3, 0.25, 0.55)(x, y, t, wide),
  fog: (x, y, t) =>
    noise(x * 1.4 - t * 0.3, y * 4) * 0.7 + noise(x * 2.6 + t * 0.2, y * 8) * 0.35 - 0.2,
  flash: (x, y, t, wide) => {
    // 光の帯が、ときどき札の上を走る
    const at = ((t * 0.45) % 1.6) * (wide + 1) - 0.5;
    return Math.max(0, 1 - Math.abs(x + y * 0.5 - at) * 4) * 0.9 + 0.02;
  },
  dream: (x, y, t, wide) => rings(0.5, 0.5, 15, 1.4, 0.12)(x, y, t, wide) * 0.9,
  gloom: (x, y, t) =>
    Math.max((0.42 - y) * 1.5 + (noise(x * 3 + t * 0.3, y * 4) - 0.5) * 0.9, 0) +
    noise(x * 22, y * 1.6 - t * 2.4) ** 6 * 1.6,
  // 挑発は、まわりの狙いを引き寄せる
  taunt: (x, y, t, wide) => rings(0.5, 0.5, 13, -2.2, 0)(x, y, t, wide) * 0.8,
  // 隠密は、影が札を横切って隠す
  stealth: (x, y, t) => (wave(x * 5 - y * 3 - t * 1.3) - 0.45) * 1.1,
  // 分散は、みんなと結ばれた糸
  split: (x, y, t) => {
    for (let strand = 0; strand < 3; strand++) {
      const at = 0.5 + 0.34 * Math.sin(x * 5 + t * 1.5 + strand * 2.1);
      if (Math.abs(y - at) < 0.035) return 0.95;
    }
    return 0;
  },
};
