import type { BattleEvent, Element } from "@s4sa-field/shared";

/*
 * 効果音の譜面。音声ファイルは使わず、ここに書いた音の組み合わせをその場で合成する。
 * 紙・木・鐘・弦を思わせる静かな音でそろえ、電子音らしい音は使わない。
 */

export type Voice =
  | {
      kind: "tone";
      /** 鳴り始めるまでの秒数 */
      at: number;
      seconds: number;
      gain: number;
      from: number;
      to?: number;
      wave?: "sine" | "triangle";
      attack?: number;
    }
  | {
      kind: "noise";
      at: number;
      seconds: number;
      gain: number;
      /** 通す高さ（Hz）。小さいほどこもった音になる */
      from: number;
      to?: number;
      q?: number;
      attack?: number;
    };

export interface Cue {
  voices: Voice[];
  /** 余韻の深さ（0〜1） */
  echo: number;
}

/** 鐘。整数倍から少し外れた倍音を重ねると金属らしく聞こえる。 */
function bell(at: number, pitch: number, gain: number, seconds: number): Voice[] {
  return [
    { ratio: 1, level: 1, length: 1 },
    { ratio: 2.01, level: 0.45, length: 0.6 },
    { ratio: 2.76, level: 0.28, length: 0.42 },
    { ratio: 5.4, level: 0.1, length: 0.18 },
  ].map(({ ratio, level, length }) => ({
    kind: "tone",
    at,
    seconds: seconds * length,
    gain: gain * level,
    from: pitch * ratio,
  }));
}

/** 竪琴。 */
function pluck(at: number, pitch: number, gain: number, seconds = 0.7): Voice[] {
  return [
    { kind: "tone", at, seconds, gain, from: pitch, wave: "triangle" },
    { kind: "tone", at, seconds: seconds * 0.4, gain: gain * 0.25, from: pitch * 3 },
  ];
}

function paper(at: number, gain: number, seconds: number, from: number, to: number): Voice {
  return { kind: "noise", at, seconds, gain, from, to, q: 0.8, attack: seconds * 0.3 };
}

/** 胴を打つ低い音。小さなスピーカーでも聞こえるよう、中くらいの高さの打撃音を重ねる。 */
function thud(at: number, gain: number, seconds: number, from: number): Voice[] {
  return [
    { kind: "tone", at, seconds, gain, from, to: from * 0.45 },
    { kind: "tone", at, seconds: seconds * 0.5, gain: gain * 0.5, from: from * 2.6, to: from },
    { kind: "noise", at, seconds: 0.12, gain: gain * 1.6, from: 900, to: 300 },
  ];
}

export const CUES = {
  select: { echo: 0, voices: [paper(0, 0.5, 0.07, 2200, 3000)] },
  card: {
    echo: 0.1,
    voices: [
      paper(0, 0.4, 0.17, 1300, 4200),
      { kind: "tone", at: 0.14, seconds: 0.12, gain: 0.3, from: 190, to: 110 },
      { kind: "noise", at: 0.14, seconds: 0.05, gain: 0.25, from: 900 },
    ],
  },
  draw: { echo: 0.05, voices: [paper(0, 0.5, 0.16, 2000, 4600)] },
  turn: { echo: 0.2, voices: [paper(0, 0.3, 0.3, 900, 2400)] },
  guard: {
    echo: 0.2,
    voices: [...thud(0, 0.55, 0.18, 260), ...bell(0.01, 740, 0.12, 0.5)],
  },
  dodge: { echo: 0.2, voices: [paper(0, 0.34, 0.28, 3200, 700)] },
  reflect: {
    echo: 0.4,
    voices: [...bell(0, 1180, 0.2, 0.7), ...bell(0.09, 1570, 0.18, 0.9)],
  },
  hitLight: { echo: 0.1, voices: thud(0, 0.8, 0.26, 170) },
  hitHeavy: {
    echo: 0.25,
    voices: [
      ...thud(0, 1.3, 0.5, 130),
      { kind: "noise", at: 0.02, seconds: 0.35, gain: 0.9, from: 520, to: 160 },
    ],
  },
  heal: {
    echo: 0.4,
    voices: [...pluck(0, 392, 0.2), ...pluck(0.09, 494, 0.2), ...pluck(0.18, 587, 0.22, 1)],
  },
  blessing: { echo: 0.4, voices: [...pluck(0, 587, 0.16), ...pluck(0.1, 880, 0.16, 0.9)] },
  curse: { echo: 0.4, voices: [...pluck(0, 311, 0.2), ...pluck(0.12, 220, 0.22, 0.9)] },
  coin: {
    echo: 0.1,
    voices: [...bell(0, 2090, 0.1, 0.25), ...bell(0.07, 2490, 0.1, 0.35)],
  },
  pray: { echo: 0.6, voices: bell(0, 523, 0.24, 1.5) },
  fizzle: { echo: 0.1, voices: [paper(0, 0.7, 0.35, 1400, 260)] },
  fall: { echo: 0.6, voices: [...thud(0, 0.6, 0.5, 100), ...bell(0.05, 147, 0.4, 2)] },
  yourTurn: { echo: 0.5, voices: bell(0, 784, 0.24, 1) },
  danger: {
    echo: 0.4,
    voices: [...bell(0, 370, 0.22, 0.6), ...bell(0.16, 370, 0.22, 0.9)],
  },
  win: {
    echo: 0.6,
    voices: [
      ...bell(0, 392, 0.2, 1.6),
      ...bell(0.2, 494, 0.2, 1.6),
      ...bell(0.4, 587, 0.2, 1.8),
      ...bell(0.65, 784, 0.24, 2.2),
    ],
  },
  lose: {
    echo: 0.6,
    voices: [
      ...bell(0, 294, 0.24, 1.6),
      ...bell(0.45, 233, 0.24, 1.8),
      ...bell(0.9, 147, 0.32, 2.4),
    ],
  },
} satisfies Record<string, Cue>;

export type CueName = keyof typeof CUES;

/** これ以上のダメージは重い音にする */
const HEAVY_DAMAGE = 10;

/** 属性ごとに、当たる音へ薄く重ねる音 */
const ELEMENT_TINT: Record<Element, Voice[]> = {
  none: [],
  fire: [{ kind: "noise", at: 0.03, seconds: 0.4, gain: 0.2, from: 1500, to: 500, q: 0.6 }],
  water: [{ kind: "tone", at: 0.02, seconds: 0.3, gain: 0.16, from: 420, to: 900 }],
  wood: [{ kind: "noise", at: 0.02, seconds: 0.22, gain: 0.22, from: 2400, to: 3600, q: 1.5 }],
  earth: [{ kind: "tone", at: 0.02, seconds: 0.5, gain: 0.4, from: 75, to: 45 }],
  light: bell(0.02, 1320, 0.1, 0.8),
  dark: [{ kind: "tone", at: 0.02, seconds: 0.7, gain: 0.22, from: 139, to: 98, wave: "triangle" }],
};

/** 出来事に合う音。静かに流すものは null。 */
export function cueForEvent(
  event: BattleEvent,
  isHelpfulStatus: (statusId: string) => boolean,
): Cue | null {
  switch (event.type) {
    case "action.declared":
      return CUES.card;
    case "action.prayed":
      return CUES.pray;
    case "action.exchanged":
    case "trade.sold":
    case "trade.bought":
      return CUES.coin;
    case "trade.failed":
      return CUES.fizzle;
    case "action.discarded":
    case "card.drawn":
      return CUES.draw;
    case "turn.started":
      return CUES.turn;
    case "defense.resolved":
      // カードなしで受けたときは、このあとの当たる音だけにする
      return event.cardId ? CUES.guard : null;
    case "attack.missed":
      return CUES.dodge;
    case "attack.blocked":
    case "attack.negated":
      return CUES.guard;
    case "attack.reflected":
      return CUES.reflect;
    case "damage.applied": {
      const amount = event.amount ?? 0;
      if (amount <= 0) return null;
      const base = amount >= HEAVY_DAMAGE ? CUES.hitHeavy : CUES.hitLight;
      const tint = event.element ? ELEMENT_TINT[event.element] : [];
      return { echo: base.echo, voices: [...base.voices, ...tint] };
    }
    case "damage.instant_defeat":
      return CUES.hitHeavy;
    case "heal.applied":
      return (event.amount ?? 0) > 0 ? CUES.heal : null;
    case "status.worsened":
    case "doom.struck":
      return CUES.curse;
    case "doom.started":
      return CUES.fall;
    case "status.applied":
      return event.statusId && isHelpfulStatus(event.statusId) ? CUES.blessing : CUES.curse;
    case "player.defeated":
      return CUES.fall;
    default:
      return null;
  }
}
