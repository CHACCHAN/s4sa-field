import { useEffect, useRef } from "react";
import { AURAS } from "./mood";
import { DOT_ORDER, packColor } from "./Scenery";

/** 点 1 つの大きさ（px） */
const CELL = 2;
/** 絵を描き直す間隔。点描なので、ゆっくりでよい */
const FRAME_MS = 80;

/** かかっている病・災い・加護を、名札の上で動く点描にして重ねる。 */
export function Aura({ statusIds }: { statusIds: readonly string[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = statusIds.filter((id) => AURAS[id]).join(" ");

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !key) return;
    const styles = getComputedStyle(canvas);
    const layers = key.split(" ").flatMap((id) => {
      const field = AURAS[id];
      return field ? [{ field, color: packColor(styles.getPropertyValue(`--aura-${id}`)) }] : [];
    });
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const startedAt = performance.now();
    let image: ImageData | null = null;
    let pixels = new Uint32Array(0);
    let frame = 0;
    let paintedAt = 0;

    const paint = (now: number) => {
      if (!image) return;
      const { width, height } = image;
      const wide = width / height;
      const t = still.matches ? 1.5 : (now - startedAt) / 1000;
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          let best = DOT_ORDER[(py & 7) * 8 + (px & 7)] ?? 0;
          let color = 0;
          // いくつも重なっているときは、その点でいちばん濃いものを見せる
          for (const layer of layers) {
            const density = layer.field(px / height, py / height, t, wide);
            if (density <= best) continue;
            best = density;
            color = layer.color;
          }
          pixels[py * width + px] = color;
        }
      }
      context.putImageData(image, 0, 0);
      paintedAt = now;
    };
    const tick = (now: number) => {
      if (now - paintedAt >= FRAME_MS) paint(now);
      if (!still.matches) frame = requestAnimationFrame(tick);
    };
    const observer = new ResizeObserver(() => {
      canvas.width = Math.max(1, Math.ceil(canvas.clientWidth / CELL));
      canvas.height = Math.max(1, Math.ceil(canvas.clientHeight / CELL));
      image = context.createImageData(canvas.width, canvas.height);
      pixels = new Uint32Array(image.data.buffer);
      paint(performance.now());
    });
    observer.observe(canvas);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [key]);

  if (!key) return null;
  return (
    <canvas
      ref={canvasRef}
      data-aura={key}
      className="pointer-events-none absolute inset-0 h-full w-full [image-rendering:pixelated]"
    />
  );
}
