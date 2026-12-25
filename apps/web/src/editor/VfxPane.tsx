import type { VfxEmitter, VfxLayer, VfxPresetV1, VfxTemplateKey } from "@s4sa-field/shared";
import { VFX_EMITTERS, VFX_TEMPLATE_KEYS, VFX_TEMPLATES, VFX_VERSION } from "@s4sa-field/shared";
import { useEffect, useRef, useState } from "react";
import { Button, INPUT_CLASS } from "../components/ui";
import type { EditorCardDraft } from "./types";

const TEMPLATE_LABELS: Record<VfxTemplateKey, string> = {
  fire: "火",
  water: "水",
  wood: "木",
  earth: "土",
  light: "光",
  dark: "闇",
  none: "無",
  heal: "回復",
  shield: "防御",
  taunt: "挑発",
  stealth: "隠密",
  split: "分散",
  status: "災い",
  exception: "例外枠",
};

const EMITTER_LABELS: Record<VfxEmitter, string> = {
  burst: "はじける",
  beam: "光線",
  slash: "斬撃",
  ring: "輪",
  rain: "降りそそぐ",
  aura: "まとう",
};

const INPUT_CLS = `${INPUT_CLASS} !px-2.5 !py-2`;
const COLOR_CLS = "h-10 w-full cursor-pointer border border-ink/25 bg-field p-1";
const LABEL_CLS = "mb-1 block text-[13px] text-ink-soft";

/** 使ったときの演出。ひな形を押すと、台の上でそのまま流れる。 */
export function VfxPane({
  draft,
  onVfxChange,
  onPlay,
}: {
  draft: EditorCardDraft;
  onVfxChange: (nextVfx: VfxPresetV1) => void;
  onPlay: (preset: VfxPresetV1, label: string) => void;
}) {
  const layerIdSeqRef = useRef(3);
  const [layerKeys, setLayerKeys] = useState<string[]>(() =>
    draft.vfxPreset.layers.map((_, i) => `vfx-layer-init-${i}`),
  );
  // Keep layerKeys length in sync when template/undo/AI replaces vfxPreset
  useEffect(() => {
    setLayerKeys((prev) => {
      if (prev.length === draft.vfxPreset.layers.length) return prev;
      const next = prev.slice(0, draft.vfxPreset.layers.length);
      while (next.length < draft.vfxPreset.layers.length) {
        layerIdSeqRef.current += 1;
        next.push(`vfx-layer-${layerIdSeqRef.current}`);
      }
      return next;
    });
  }, [draft.vfxPreset.layers.length]);

  const updateLayer = (index: number, patch: Partial<VfxLayer>) => {
    const layers = draft.vfxPreset.layers.map((layer, idx) =>
      idx === index ? { ...layer, ...patch } : layer,
    );
    onVfxChange({ ...draft.vfxPreset, layers });
  };

  const addLayer = () => {
    if (draft.vfxPreset.layers.length >= 3) return;
    const newLayer: VfxLayer = {
      emitter: "burst",
      count: 20,
      speed: { min: 90, max: 240 },
      size: { min: 3, max: 8 },
      gravity: 80,
      lifetimeMs: 500,
      colorStart: "#fef08a",
      colorEnd: "#f97316",
      glow: 0.75,
    };
    layerIdSeqRef.current += 1;
    setLayerKeys((prev) => [...prev, `vfx-layer-${layerIdSeqRef.current}`]);
    onVfxChange({
      ...draft.vfxPreset,
      vfxVersion: VFX_VERSION,
      layers: [...draft.vfxPreset.layers, newLayer],
    });
  };

  const removeLayer = (index: number) => {
    if (draft.vfxPreset.layers.length <= 1) return;
    setLayerKeys((prev) => prev.filter((_, idx) => idx !== index));
    onVfxChange({
      ...draft.vfxPreset,
      layers: draft.vfxPreset.layers.filter((_, idx) => idx !== index),
    });
  };

  return (
    <section>
      <Button className="w-full" onClick={() => onPlay(draft.vfxPreset, draft.name)}>
        流してみる
      </Button>
      <div className="mt-3 flex flex-wrap gap-1">
        {VFX_TEMPLATE_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              const preset = structuredClone(VFX_TEMPLATES[key]);
              onVfxChange(preset);
              onPlay(preset, TEMPLATE_LABELS[key]);
            }}
            className="border border-rule bg-field px-3 py-2.5 text-sm hover:border-ink"
          >
            {TEMPLATE_LABELS[key]}
          </button>
        ))}
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer">細かく調整する</summary>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <label>
            <span className={LABEL_CLS}>長さ（ミリ秒）</span>
            <input
              type="number"
              min={100}
              max={2500}
              step={50}
              value={draft.vfxPreset.durationMs}
              onChange={(e) =>
                onVfxChange({
                  ...draft.vfxPreset,
                  durationMs: Math.max(100, Math.min(2500, Number(e.target.value) || 600)),
                })
              }
              className={INPUT_CLS}
            />
          </label>
          <label>
            <span className={LABEL_CLS}>揺れ</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={draft.vfxPreset.screenShake}
              onChange={(e) =>
                onVfxChange({ ...draft.vfxPreset, screenShake: Number(e.target.value) })
              }
              className="h-10 w-full accent-ink"
            />
          </label>
          <label>
            <span className={LABEL_CLS}>閃きの色</span>
            <input
              type="color"
              value={draft.vfxPreset.flashColor ?? "#fef08a"}
              onChange={(e) => onVfxChange({ ...draft.vfxPreset, flashColor: e.target.value })}
              className={COLOR_CLS}
            />
          </label>
        </div>

        {draft.vfxPreset.layers.map((layer, idx) => (
          <div
            key={layerKeys[idx] ?? `vfx-slot-${layer.emitter}-${idx}`}
            className="mt-3 border-t border-rule pt-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <span>{idx + 1}層目</span>
              {draft.vfxPreset.layers.length > 1 ? (
                <button
                  type="button"
                  onClick={() => removeLayer(idx)}
                  className="px-3 py-2.5 text-[13px] text-blood hover:underline"
                >
                  消す
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className={LABEL_CLS}>動き</span>
                <select
                  value={layer.emitter}
                  onChange={(e) => updateLayer(idx, { emitter: e.target.value as VfxEmitter })}
                  className={INPUT_CLS}
                >
                  {VFX_EMITTERS.map((em) => (
                    <option key={em} value={em}>
                      {EMITTER_LABELS[em]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={LABEL_CLS}>粒の数</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={layer.count}
                  onChange={(e) =>
                    updateLayer(idx, {
                      count: Math.max(1, Math.min(120, Number(e.target.value) || 1)),
                    })
                  }
                  className={INPUT_CLS}
                />
              </label>
              <label>
                <span className={LABEL_CLS}>はじめの色</span>
                <input
                  type="color"
                  value={layer.colorStart}
                  onChange={(e) => updateLayer(idx, { colorStart: e.target.value })}
                  className={COLOR_CLS}
                />
              </label>
              <label>
                <span className={LABEL_CLS}>終わりの色</span>
                <input
                  type="color"
                  value={layer.colorEnd}
                  onChange={(e) => updateLayer(idx, { colorEnd: e.target.value })}
                  className={COLOR_CLS}
                />
              </label>
            </div>
          </div>
        ))}
        {draft.vfxPreset.layers.length < 3 ? (
          <Button size="sm" className="mt-3 w-full" onClick={addLayer}>
            層を重ねる
          </Button>
        ) : null}
      </details>
    </section>
  );
}
