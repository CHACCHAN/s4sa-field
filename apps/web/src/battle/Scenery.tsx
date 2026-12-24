import { useEffect, useRef } from "react";
import { FIELDS, type Mood } from "./mood";

/** 場面が入れ替わる時間 */
const CHANGE_MS = 520;
/** 絵を描き直す間隔。点描なので、ゆっくりでよい */
const FRAME_MS = 70;

/** 点を打つ順番を決める 8×8 の升目 */
export const DOT_ORDER = Array.from({ length: 64 }, (_, i) => {
  const [x, y] = [i % 8, i >> 3];
  let order = 0;
  for (let bit = 0; bit < 3; bit++) {
    order = order * 4 + ((((x >> bit) & 1) ^ ((y >> bit) & 1)) * 2 + ((y >> bit) & 1));
  }
  return (order + 0.5) / 64;
});

interface Scene {
  mood: Mood | undefined;
  startedAt: number;
  ground: number;
  dot: number;
}

/** CSS の色を、画素 1 つ分の数にする */
export function packColor(css: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) =>
    Number.parseInt(css.trim().slice(i, i + 2), 16),
  );
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function createPainter(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const calm: Scene = { mood: undefined, startedAt: 0, ground: 0, dot: 0 };
  let before = calm;
  let current = calm;
  let image: ImageData | null = null;
  let pixels = new Uint32Array(0);
  let frame = 0;
  let paintedAt = 0;

  const colorAt = (
    scene: Scene,
    x: number,
    y: number,
    order: number,
    now: number,
    wide: number,
  ) => {
    if (!scene.mood) return 0;
    const t = still.matches ? 1.5 : (now - scene.startedAt) / 1000;
    return FIELDS[scene.mood](x, y, t, wide) > order ? scene.dot : scene.ground;
  };

  function paint(now: number) {
    if (!context || !image) return;
    const { width, height } = image;
    const wide = width / height;
    const passed = still.matches ? 1 : Math.min(1, (now - current.startedAt) / CHANGE_MS);
    for (let py = 0; py < height; py++) {
      const y = py / height;
      for (let px = 0; px < width; px++) {
        const x = px / height;
        const order = DOT_ORDER[(py & 7) * 8 + (px & 7)] ?? 0;
        // 新しい場面は、まん中から点で染み出す
        const spread = passed * 2 - Math.hypot(x - wide / 2, y - 0.45) / wide;
        const scene = passed >= 1 || spread > order ? current : before;
        pixels[py * width + px] = colorAt(scene, x, y, order, now, wide);
      }
    }
    context.putImageData(image, 0, 0);
    paintedAt = now;
  }

  function tick(now: number) {
    frame = 0;
    if (now - paintedAt >= FRAME_MS) paint(now);
    const settled = now - current.startedAt > CHANGE_MS + FRAME_MS;
    if (still.matches || (settled && !current.mood)) return;
    frame = requestAnimationFrame(tick);
  }
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const observer = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = canvas;
    // 広い画面でも、点の数はおよそ同じにする
    const cell = Math.max(4, Math.round(clientWidth / 340));
    canvas.width = Math.max(1, Math.ceil(clientWidth / cell));
    canvas.height = Math.max(1, Math.ceil(clientHeight / cell));
    image = context?.createImageData(canvas.width, canvas.height) ?? null;
    if (image) pixels = new Uint32Array(image.data.buffer);
    paint(performance.now());
  });
  observer.observe(canvas);

  return {
    show(mood: Mood | undefined) {
      if (mood === current.mood) return;
      const styles = getComputedStyle(canvas);
      before = current;
      current = {
        mood,
        startedAt: performance.now(),
        ground: mood ? packColor(styles.getPropertyValue(`--scene-${mood}`)) : 0,
        dot: mood ? packColor(styles.getPropertyValue(`--scene-${mood}-dot`)) : 0,
      };
      paintedAt = 0;
      wake();
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
    },
  };
}

/** 盤面のいちばん奥。起きている効果に合わせて、色と点描の模様が変わる。 */
export function Scenery({ mood }: { mood: Mood | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<ReturnType<typeof createPainter> | null>(null);

  useEffect(() => {
    if (!canvas.current) return;
    painter.current = createPainter(canvas.current);
    return () => painter.current?.dispose();
  }, []);

  useEffect(() => painter.current?.show(mood), [mood]);

  return (
    <div aria-hidden="true" data-mood={mood ?? "calm"} className="absolute inset-0 -z-10">
      <canvas ref={canvas} className="h-full w-full [image-rendering:pixelated]" />
    </div>
  );
}
