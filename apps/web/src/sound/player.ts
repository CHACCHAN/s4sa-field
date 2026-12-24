import { readPref, writePref } from "../lib/prefs";
import { CUES, type Cue, type CueName, type Voice } from "./score";

export type SoundLevel = "normal" | "quiet" | "off";

export const SOUND_LEVELS: ReadonlyArray<{ id: SoundLevel; label: string }> = [
  { id: "normal", label: "ふつう" },
  { id: "quiet", label: "小さめ" },
  { id: "off", label: "なし" },
];

const LEVEL_GAIN: Record<SoundLevel, number> = { normal: 0.7, quiet: 0.28, off: 0 };
const LEVEL_KEY = "s4sa.sound";
/** 音を出せるようになるまでにこれ以上かかったら、ずれて鳴るより鳴らさない */
const MAX_LATE_MS = 250;
const SILENCE = 0.0001;

let level: SoundLevel | null = null;
let context: AudioContext | null = null;
let desk: Desk | null = null;

interface Desk {
  master: GainNode;
  dry: AudioNode;
  hall: AudioNode;
  noise: AudioBuffer;
}

function fillNoise(buffer: AudioBuffer, shape: (progress: number) => number): AudioBuffer {
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * shape(i / data.length);
    }
  }
  return buffer;
}

/** 音量・余韻・音割れ防止をまとめた出口をつくる。 */
export function createDesk(ctx: BaseAudioContext, volume: number): Desk {
  const master = ctx.createGain();
  master.gain.value = volume;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -5;
  limiter.knee.value = 6;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.002;
  limiter.connect(master).connect(ctx.destination);

  const hall = ctx.createConvolver();
  hall.buffer = fillNoise(
    ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.6), ctx.sampleRate),
    (progress) => (1 - progress) ** 4,
  );
  hall.connect(limiter);

  const noise = fillNoise(ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), () => 1);
  return { master, dry: limiter, hall, noise };
}

function playVoice(
  ctx: BaseAudioContext,
  out: AudioNode,
  noise: AudioBuffer,
  voice: Voice,
  t: number,
) {
  const start = t + voice.at;
  const end = start + voice.seconds;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(SILENCE, start);
  envelope.gain.exponentialRampToValueAtTime(voice.gain, start + (voice.attack ?? 0.004));
  envelope.gain.exponentialRampToValueAtTime(SILENCE, end);
  envelope.connect(out);

  const glide = (param: AudioParam) => {
    param.setValueAtTime(voice.from, start);
    if (voice.to) param.exponentialRampToValueAtTime(voice.to, end);
  };

  if (voice.kind === "tone") {
    const osc = ctx.createOscillator();
    osc.type = voice.wave ?? "sine";
    glide(osc.frequency);
    osc.connect(envelope);
    osc.start(start);
    osc.stop(end);
    return;
  }
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = voice.q ?? 0.7;
  glide(filter.frequency);
  source.connect(filter).connect(envelope);
  // 毎回ちがう場所から読み、同じ音の繰り返しに聞こえないようにする
  source.start(start, Math.random() * noise.duration);
  source.stop(end);
}

export function playCueOn(ctx: BaseAudioContext, target: Desk, cue: Cue, at: number): void {
  const bus = ctx.createGain();
  bus.connect(target.dry);
  if (cue.echo > 0) {
    const send = ctx.createGain();
    send.gain.value = cue.echo * 0.3;
    bus.connect(send).connect(target.hall);
  }
  for (const voice of cue.voices) playVoice(ctx, bus, target.noise, voice, at);
}

export function getSoundLevel(): SoundLevel {
  if (level === null) {
    const saved = readPref(LEVEL_KEY);
    level = SOUND_LEVELS.find((entry) => entry.id === saved)?.id ?? "normal";
  }
  return level;
}

export function setSoundLevel(next: SoundLevel): void {
  level = next;
  writePref(LEVEL_KEY, next);
  if (desk) desk.master.gain.value = LEVEL_GAIN[next];
}

/** 音を鳴らす。鳴らせない環境でも対戦は止めない。 */
export function playSound(sound: CueName | Cue): void {
  if (getSoundLevel() === "off" || typeof AudioContext === "undefined") return;
  try {
    context ??= new AudioContext();
    desk ??= createDesk(context, LEVEL_GAIN[getSoundLevel()]);
    const ctx = context;
    const target = desk;
    const cue: Cue = typeof sound === "string" ? CUES[sound] : sound;
    if (ctx.state === "running") {
      playCueOn(ctx, target, cue, ctx.currentTime);
      return;
    }
    // ブラウザは、人が画面に触れるまで音を止めている
    const askedAt = performance.now();
    ctx.resume().then(
      () => {
        if (performance.now() - askedAt < MAX_LATE_MS) {
          playCueOn(ctx, target, cue, ctx.currentTime);
        }
      },
      () => {},
    );
  } catch {
    // 音の出せない端末
  }
}
