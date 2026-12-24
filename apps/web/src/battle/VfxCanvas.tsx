import type { VfxEmitter, VfxPresetV1 } from "@s4sa-field/shared";
import { useEffect, useRef } from "react";

export interface QueuedVfxEvent {
  seq: number;
  preset: VfxPresetV1;
  sourceNorm?: { x: number; y: number };
  targetNorm?: { x: number; y: number };
  label?: string;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface ActiveParticle {
  emitter: VfxEmitter;
  x: number;
  y: number;
  vx: number;
  vy: number;
  sizeStart: number;
  sizeEnd: number;
  gravity: number;
  ageMs: number;
  lifetimeMs: number;
  colorStart: RgbColor;
  colorEnd: RgbColor;
  glow: number;
  angle: number;
  targetX: number;
  targetY: number;
  orbitRadius: number;
  orbitPhase: number;
}

function parseHexColor(hex: string | null | undefined, fallback: RgbColor): RgbColor {
  if (!hex || typeof hex !== "string") return fallback;
  const cleaned = hex.trim().replace(/^#/, "");
  if (cleaned.length === 3) {
    const r = Number.parseInt(`${cleaned[0]}${cleaned[0]}`, 16);
    const g = Number.parseInt(`${cleaned[1]}${cleaned[1]}`, 16);
    const b = Number.parseInt(`${cleaned[2]}${cleaned[2]}`, 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  }
  if (cleaned.length >= 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  }
  return fallback;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(a: RgbColor, b: RgbColor, t: number, alpha: number): string {
  const r = Math.round(lerp(a.r, b.r, t));
  const g = Math.round(lerp(a.g, b.g, t));
  const bl = Math.round(lerp(a.b, b.b, t));
  return `rgba(${r}, ${g}, ${bl}, ${alpha.toFixed(3)})`;
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function spawnParticlesForEvent(
  event: QueuedVfxEvent,
  width: number,
  height: number,
): ActiveParticle[] {
  const out: ActiveParticle[] = [];
  const srcX = (event.sourceNorm?.x ?? 0.25) * width;
  const srcY = (event.sourceNorm?.y ?? 0.72) * height;
  const dstX = (event.targetNorm?.x ?? 0.5) * width;
  const dstY = (event.targetNorm?.y ?? 0.36) * height;
  const beamAngle = Math.atan2(dstY - srcY, dstX - srcX);

  for (const layer of event.preset.layers) {
    const colorStart = parseHexColor(layer.colorStart, { r: 251, g: 191, b: 36 });
    const colorEnd = parseHexColor(layer.colorEnd, { r: 245, g: 158, b: 11 });
    const count = Math.max(1, Math.min(120, Math.floor(layer.count)));

    for (let i = 0; i < count; i++) {
      const speed = randomBetween(layer.speed.min, layer.speed.max);
      const sizeMin = Math.max(1, layer.size.min);
      const sizeMax = Math.max(sizeMin, layer.size.max);
      const lifetimeMs = Math.max(80, Math.min(2500, layer.lifetimeMs));

      if (layer.emitter === "burst") {
        const angle = (Math.PI * 2 * i) / count + randomBetween(-0.22, 0.22);
        out.push({
          emitter: "burst",
          x: dstX,
          y: dstY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          sizeStart: randomBetween(sizeMin, sizeMax),
          sizeEnd: Math.max(0.5, sizeMin * 0.2),
          gravity: layer.gravity,
          ageMs: 0,
          lifetimeMs: lifetimeMs * randomBetween(0.75, 1.15),
          colorStart,
          colorEnd,
          glow: layer.glow,
          angle,
          targetX: dstX,
          targetY: dstY,
          orbitRadius: 0,
          orbitPhase: 0,
        });
      } else if (layer.emitter === "ring") {
        out.push({
          emitter: "ring",
          x: dstX,
          y: dstY,
          vx: 0,
          vy: 0,
          sizeStart: sizeMin,
          sizeEnd: sizeMax,
          gravity: 0,
          ageMs: 0,
          lifetimeMs,
          colorStart,
          colorEnd,
          glow: layer.glow,
          angle: 0,
          targetX: dstX,
          targetY: dstY,
          orbitRadius: 0,
          orbitPhase: 0,
        });
      } else if (layer.emitter === "slash") {
        const slashAngle = count === 1 ? -0.65 : -0.75 + (i / Math.max(1, count - 1)) * 1.5;
        const spreadOffset = (i - (count - 1) / 2) * 8;
        out.push({
          emitter: "slash",
          x: dstX + spreadOffset,
          y: dstY + spreadOffset * 0.5,
          vx: Math.cos(slashAngle) * speed * 0.25,
          vy: Math.sin(slashAngle) * speed * 0.25,
          sizeStart: randomBetween(sizeMin, sizeMax),
          sizeEnd: Math.max(1, sizeMin * 0.25),
          gravity: 0,
          ageMs: i * 18,
          lifetimeMs,
          colorStart,
          colorEnd,
          glow: layer.glow,
          angle: slashAngle,
          targetX: dstX,
          targetY: dstY,
          orbitRadius: 0,
          orbitPhase: 0,
        });
      } else if (layer.emitter === "beam") {
        const jitter = randomBetween(-14, 14);
        const startRatio = randomBetween(0, 0.25);
        const startX = lerp(srcX, dstX, startRatio) + Math.cos(beamAngle + Math.PI / 2) * jitter;
        const startY = lerp(srcY, dstY, startRatio) + Math.sin(beamAngle + Math.PI / 2) * jitter;
        out.push({
          emitter: "beam",
          x: startX,
          y: startY,
          vx: Math.cos(beamAngle) * Math.max(120, speed),
          vy: Math.sin(beamAngle) * Math.max(120, speed),
          sizeStart: randomBetween(sizeMin, sizeMax),
          sizeEnd: Math.max(1, sizeMin * 0.3),
          gravity: 0,
          ageMs: 0,
          lifetimeMs,
          colorStart,
          colorEnd,
          glow: layer.glow,
          angle: beamAngle,
          targetX: dstX,
          targetY: dstY,
          orbitRadius: 0,
          orbitPhase: 0,
        });
      } else if (layer.emitter === "rain") {
        const x = randomBetween(width * 0.08, width * 0.92);
        const y = randomBetween(-height * 0.25, height * 0.2);
        const fallSpeed = Math.max(180, speed);
        out.push({
          emitter: "rain",
          x,
          y,
          vx: randomBetween(-30, 30),
          vy: fallSpeed,
          sizeStart: randomBetween(sizeMin, sizeMax),
          sizeEnd: randomBetween(sizeMin * 0.6, sizeMax * 0.8),
          gravity: Math.max(60, layer.gravity),
          ageMs: randomBetween(-120, 0),
          lifetimeMs,
          colorStart,
          colorEnd,
          glow: layer.glow,
          angle: Math.PI / 2,
          targetX: x,
          targetY: height,
          orbitRadius: 0,
          orbitPhase: 0,
        });
      } else {
        // aura
        const orbitPhase = (Math.PI * 2 * i) / count;
        const orbitRadius = randomBetween(24, 68);
        out.push({
          emitter: "aura",
          x: dstX + Math.cos(orbitPhase) * orbitRadius,
          y: dstY + Math.sin(orbitPhase) * orbitRadius * 0.55,
          vx: 0,
          vy: -Math.max(20, speed * 0.3),
          sizeStart: randomBetween(sizeMin, sizeMax),
          sizeEnd: Math.max(1, sizeMin * 0.15),
          gravity: -Math.abs(layer.gravity * 0.2),
          ageMs: randomBetween(-80, 0),
          lifetimeMs,
          colorStart,
          colorEnd,
          glow: layer.glow,
          angle: orbitPhase,
          targetX: dstX,
          targetY: dstY,
          orbitRadius,
          orbitPhase,
        });
      }
    }
  }

  return out;
}

/** 演出を 1 つずつ順に描く。見せるものが無い間は、描き直しも止めて休む。 */
export function VfxCanvas({
  events,
  className = "",
}: {
  events: QueuedVfxEvent[];
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const queueRef = useRef<QueuedVfxEvent[]>([]);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const wakeRef = useRef<() => void>(() => undefined);

  const activeRef = useRef<{
    event: QueuedVfxEvent | null;
    elapsedMs: number;
    particles: ActiveParticle[];
    flashRgb: RgbColor | null;
  }>({
    event: null,
    elapsedMs: 0,
    particles: [],
    flashRgb: null,
  });

  useEffect(() => {
    for (const ev of events) {
      if (!seenSeqsRef.current.has(ev.seq)) {
        seenSeqsRef.current.add(ev.seq);
        queueRef.current.push(ev);
      }
    }
    if (seenSeqsRef.current.size > 400) {
      const recent = Array.from(seenSeqsRef.current).slice(-200);
      seenSeqsRef.current = new Set(recent);
    }
    if (queueRef.current.length > 0) wakeRef.current();
  }, [events]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    /** 次の描き直しの予約。休んでいる間は 0 */
    let rafId = 0;
    let lastTime = 0;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
    };

    const tick = (now: number) => {
      const dtMs = Math.min(64, Math.max(0, now - lastTime));
      const dtSec = dtMs / 1000;
      lastTime = now;

      const { width, height } = syncSize();
      const active = activeRef.current;

      if (!active.event && queueRef.current.length > 0) {
        const next = queueRef.current.shift() ?? null;
        if (next) {
          active.event = next;
          active.elapsedMs = 0;
          active.particles = spawnParticlesForEvent(next, width, height);
          active.flashRgb = next.preset.flashColor
            ? parseHexColor(next.preset.flashColor, { r: 255, g: 245, b: 190 })
            : null;
        }
      }

      ctx.clearRect(0, 0, width, height);
      const hadEvent = active.event !== null;

      if (active.event) {
        active.elapsedMs += dtMs;
        const durationMs = Math.max(100, Math.min(2500, active.event.preset.durationMs));
        const overallT = Math.min(1, active.elapsedMs / durationMs);

        // Screen shake transform
        const shakeStrength =
          active.event.preset.screenShake > 0
            ? active.event.preset.screenShake * 10 * (1 - overallT)
            : 0;
        const shakeX = shakeStrength > 0 ? (Math.random() - 0.5) * 2 * shakeStrength : 0;
        const shakeY = shakeStrength > 0 ? (Math.random() - 0.5) * 2 * shakeStrength : 0;

        ctx.save();
        ctx.translate(shakeX, shakeY);

        // Flash overlay (peaks early and fades rapidly)
        if (active.flashRgb && overallT < 0.45) {
          const flashAlpha = (1 - overallT / 0.45) * 0.28;
          ctx.fillStyle = `rgba(${active.flashRgb.r}, ${active.flashRgb.g}, ${active.flashRgb.b}, ${flashAlpha.toFixed(3)})`;
          ctx.fillRect(-16, -16, width + 32, height + 32);
        }

        // Core beam line helper if beam emitter is present
        const hasBeam = active.event.preset.layers.some((l) => l.emitter === "beam");
        if (hasBeam) {
          const beamLayer = active.event.preset.layers.find((l) => l.emitter === "beam");
          if (beamLayer) {
            const sx = (active.event.sourceNorm?.x ?? 0.25) * width;
            const sy = (active.event.sourceNorm?.y ?? 0.72) * height;
            const tx = (active.event.targetNorm?.x ?? 0.5) * width;
            const ty = (active.event.targetNorm?.y ?? 0.36) * height;
            const beamAlpha = Math.max(0, 1 - overallT) * 0.85;
            const startRgb = parseHexColor(beamLayer.colorStart, { r: 253, g: 224, b: 71 });
            const endRgb = parseHexColor(beamLayer.colorEnd, { r: 59, g: 130, b: 246 });
            const grad = ctx.createLinearGradient(sx, sy, tx, ty);
            grad.addColorStop(0, lerpColor(startRgb, endRgb, 0, beamAlpha));
            grad.addColorStop(1, lerpColor(startRgb, endRgb, 1, beamAlpha));
            ctx.save();
            ctx.strokeStyle = grad;
            ctx.lineWidth = Math.max(3, beamLayer.size.max * (1 - overallT * 0.6));
            ctx.lineCap = "round";
            ctx.shadowBlur = beamLayer.glow * 24;
            ctx.shadowColor = beamLayer.colorStart;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Particles
        let aliveCount = 0;
        for (const p of active.particles) {
          p.ageMs += dtMs;
          if (p.ageMs < 0) {
            aliveCount++;
            continue;
          }
          if (p.ageMs >= p.lifetimeMs) {
            continue;
          }
          aliveCount++;

          const t = Math.min(1, p.ageMs / p.lifetimeMs);
          const alpha = 1 - t * t;
          const size = lerp(p.sizeStart, p.sizeEnd, t);
          const fill = lerpColor(p.colorStart, p.colorEnd, t, alpha);

          ctx.save();
          if (p.glow > 0) {
            ctx.shadowBlur = p.glow * 22;
            ctx.shadowColor = lerpColor(p.colorStart, p.colorEnd, t * 0.5, 0.9);
          }

          if (p.emitter === "ring") {
            ctx.strokeStyle = fill;
            ctx.lineWidth = Math.max(2, (1 - t) * 8);
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(2, size), 0, Math.PI * 2);
            ctx.stroke();
          } else if (p.emitter === "slash") {
            p.x += p.vx * dtSec;
            p.y += p.vy * dtSec;
            const halfLen = 42 + t * 88;
            ctx.translate(p.x, p.y);
            ctx.rotate(p.angle);
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.moveTo(-halfLen, 0);
            ctx.quadraticCurveTo(0, -Math.max(2, size * 1.4), halfLen, 0);
            ctx.quadraticCurveTo(0, Math.max(2, size * 0.7), -halfLen, 0);
            ctx.closePath();
            ctx.fill();
          } else if (p.emitter === "rain") {
            p.vy += p.gravity * dtSec;
            p.x += p.vx * dtSec;
            p.y += p.vy * dtSec;
            ctx.strokeStyle = fill;
            ctx.lineWidth = Math.max(1.5, size * 0.55);
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * 0.04, p.y - Math.max(12, p.vy * 0.055));
            ctx.stroke();
          } else if (p.emitter === "aura") {
            p.orbitPhase += dtSec * 3.4;
            p.targetY += p.vy * dtSec;
            p.x = p.targetX + Math.cos(p.orbitPhase) * (p.orbitRadius * (1 - t * 0.35));
            p.y = p.targetY + Math.sin(p.orbitPhase) * (p.orbitRadius * 0.42);
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(1, size), 0, Math.PI * 2);
            ctx.fill();
          } else {
            // burst & beam sparks
            p.vy += p.gravity * dtSec;
            p.x += p.vx * dtSec;
            p.y += p.vy * dtSec;
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(1, size), 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.restore();
        }

        // Floating label for VFX impact
        if (active.event.label && overallT < 0.9) {
          const textAlpha = overallT < 0.2 ? overallT / 0.2 : 1 - (overallT - 0.2) / 0.7;
          ctx.save();
          ctx.font = "600 20px 'EB Garamond', 'Shippori Mincho', serif";
          ctx.textAlign = "center";
          ctx.fillStyle = `rgba(239, 233, 217, ${Math.max(0, textAlpha).toFixed(3)})`;
          ctx.shadowBlur = 12;
          ctx.shadowColor = "rgba(0,0,0,0.9)";
          ctx.fillText(active.event.label, width / 2, height * 0.5 - overallT * 16);
          ctx.restore();
        }

        ctx.restore();

        if (active.elapsedMs >= durationMs && aliveCount === 0) {
          active.event = null;
          active.particles = [];
          active.flashRgb = null;
        }
      }

      // 終わった次の 1 枚で残りを消してから休む
      rafId = hadEvent || queueRef.current.length > 0 ? window.requestAnimationFrame(tick) : 0;
    };

    const wake = () => {
      if (rafId !== 0) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };
    wakeRef.current = wake;
    if (queueRef.current.length > 0) wake();

    return () => {
      wakeRef.current = () => undefined;
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
}
