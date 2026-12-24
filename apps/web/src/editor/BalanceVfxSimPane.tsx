import type {
  BalanceReport,
  PublicConfig,
  SimulateCardResponse,
  SimulateMode,
  VfxEmitter,
  VfxLayer,
  VfxPresetV1,
  VfxTemplateKey,
} from "@s4sa-field/shared";
import { VFX_EMITTERS, VFX_TEMPLATE_KEYS, VFX_TEMPLATES, VFX_VERSION } from "@s4sa-field/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { type QueuedVfxEvent, VfxCanvas } from "../battle/VfxCanvas";
import { CelestialChart } from "../components/emblems";
import { Button, INPUT_CLASS, Notice, Segmented } from "../components/ui";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatPercent } from "../lib/format";
import { draftToCandidateCard, type EditorCardDraft } from "./types";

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
  status: "状態異常",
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

const INPUT_CLS = `${INPUT_CLASS} !px-2.5 !py-1.5`;
const COLOR_CLS = "h-9 w-full cursor-pointer rounded-lg border border-ink/25 bg-white p-1";
const LABEL_CLS = "mb-1 block text-[13px] text-ink-soft";

export function BalanceVfxSimPane({
  draft,
  balanceConfig,
  externalVfxEvent,
  onVfxChange,
  onApplyRecommendedCost,
  onBalanceChange,
}: {
  draft: EditorCardDraft;
  balanceConfig?: PublicConfig["balance"];
  externalVfxEvent: QueuedVfxEvent | null;
  onVfxChange: (nextVfx: VfxPresetV1) => void;
  onApplyRecommendedCost: (minCost: number, drawWeight: number) => void;
  onBalanceChange?: (report: BalanceReport | null) => void;
}) {
  const [balanceReport, setBalanceReport] = useState<BalanceReport | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  const [vfxEvents, setVfxEvents] = useState<QueuedVfxEvent[]>([]);
  const [vfxSeq, setVfxSeq] = useState(1);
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

  const [simMode, setSimMode] = useState<SimulateMode>("1v1");
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<SimulateCardResponse | null>(null);

  // Trigger external VFX preview (e.g. from AI Assistant proposal card)
  useEffect(() => {
    if (!externalVfxEvent) return;
    setVfxEvents((prev) => [...prev.slice(-10), externalVfxEvent]);
  }, [externalVfxEvent]);

  // Live Balance evaluation (debounced)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setBalanceError(null);
      try {
        const report = await api.evaluateCardBalance({
          effectGraph: {
            ...draft.effectGraph,
            id: draft.graphId,
          },
          category: draft.category,
          costMp: draft.costMp,
          costGold: draft.costGold,
          drawWeight: draft.drawWeight,
          element: draft.element,
        });
        if (!cancelled) {
          setBalanceReport(report);
          onBalanceChange?.(report);
        }
      } catch (err) {
        if (!cancelled) {
          setBalanceError(describeError(err, "強さを計算できませんでした。"));
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    draft.effectGraph,
    draft.graphId,
    draft.category,
    draft.costMp,
    draft.costGold,
    draft.drawWeight,
    draft.element,
    onBalanceChange,
  ]);

  const playVfxPreview = useCallback(
    (preset?: VfxPresetV1, label?: string) => {
      const targetPreset = preset ?? draft.vfxPreset;
      const nextSeq = vfxSeq + 1;
      setVfxSeq(nextSeq);
      setVfxEvents((prev) => [
        ...prev.slice(-8),
        {
          seq: nextSeq,
          preset: structuredClone(targetPreset),
          sourceNorm: { x: 0.18, y: 0.72 },
          targetNorm: { x: 0.62, y: 0.42 },
          label: label ?? draft.name,
        },
      ]);
    },
    [draft.vfxPreset, draft.name, vfxSeq],
  );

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

  const runSimulation = async () => {
    setSimLoading(true);
    setSimError(null);
    try {
      const candidate = draftToCandidateCard(draft, balanceReport?.tier ?? "standard");
      const res = await api.simulateCard({
        candidateCard: {
          id: candidate.id,
          name: candidate.name,
          description: candidate.description,
          category: draft.category,
          element: candidate.element,
          tier: candidate.tier,
          costMp: candidate.costMp,
          costGold: candidate.costGold,
          drawWeight: candidate.drawWeight,
          effectGraph: candidate.effectGraph,
          vfxPreset: candidate.vfxPreset,
        },
        mode: simMode,
        trials: 100,
      });
      setSimResult(res);
    } catch (err) {
      setSimError(describeError(err, "試し撃ちできませんでした。もう一度お試しください。"));
    } finally {
      setSimLoading(false);
    }
  };

  const maxPower = balanceConfig?.maxStandardPower;
  const isException = balanceReport?.tier === "exception";
  const costIsLow =
    balanceReport !== null && balanceReport.totalCost < balanceReport.recommendedMinCost;

  return (
    <div className="space-y-8">
      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-serif text-xl font-medium">強さの目安</h2>
          {balanceReport ? (
            <span className={`text-sm ${isException ? "text-clay-deep" : "text-ink-soft"}`}>
              {isException ? "例外枠" : "通常のカード"}
            </span>
          ) : null}
        </div>
        {balanceError ? (
          <Notice tone="error">{balanceError}</Notice>
        ) : balanceReport ? (
          <div className="space-y-3 text-sm">
            <div>
              <div className="flex items-baseline justify-between">
                <span className="numerals text-3xl font-semibold">{balanceReport.netPower}</span>
                {maxPower !== undefined ? (
                  <span className="text-[13px] text-ink-faint">通常の上限 {maxPower}</span>
                ) : null}
              </div>
              {maxPower ? (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-edge">
                  <div
                    className={`h-full ${balanceReport.valid ? "bg-ink" : "bg-blood"}`}
                    style={{
                      width: `${Math.max(0, Math.min(100, (balanceReport.netPower / maxPower) * 100))}%`,
                    }}
                  />
                </div>
              ) : null}
            </div>

            <dl>
              {(
                [
                  ["コスト", balanceReport.totalCost, `${balanceReport.recommendedMinCost}以上`],
                  [
                    "引きやすさ",
                    balanceReport.effectiveDrawWeight,
                    balanceReport.recommendedDrawWeight,
                  ],
                  ["発動率", formatPercent(balanceReport.effectiveProcRate), null],
                ] as const
              ).map(([label, value, advice]) => (
                <div key={label} className="flex justify-between border-t border-rule py-2">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd className="font-medium">
                    {value}
                    {advice !== null ? (
                      <span className="ml-2 font-normal text-ink-faint">目安 {advice}</span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>

            {balanceReport.violations.map((v) => (
              <Notice
                key={`${v.code}_${v.nodeId ?? "card"}_${v.message}`}
                tone={v.severity === "error" ? "error" : "info"}
              >
                {v.message}
              </Notice>
            ))}

            {costIsLow ||
            balanceReport.effectiveDrawWeight !== balanceReport.recommendedDrawWeight ? (
              <Button
                size="sm"
                className="w-full"
                onClick={() =>
                  onApplyRecommendedCost(
                    balanceReport.recommendedMinCost,
                    balanceReport.recommendedDrawWeight,
                  )
                }
              >
                目安に合わせる
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-ink-faint">計算しています…</p>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-serif text-xl font-medium">演出</h2>
          <Button size="sm" onClick={() => playVfxPreview()}>
            再生する
          </Button>
        </div>
        <div className="relative h-40 overflow-hidden rounded-lg bg-night text-vellum/25">
          <CelestialChart className="absolute inset-0 m-auto h-[150%] w-full -translate-y-[16%]" />
          <VfxCanvas events={vfxEvents} />
        </div>

        <div className="mt-3 flex flex-wrap gap-1">
          {VFX_TEMPLATE_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                const preset = structuredClone(VFX_TEMPLATES[key]);
                onVfxChange(preset);
                playVfxPreview(preset, TEMPLATE_LABELS[key]);
              }}
              className="rounded-md border border-rule bg-white px-2 py-1 text-[13px] hover:border-ink"
            >
              {TEMPLATE_LABELS[key]}
            </button>
          ))}
        </div>

        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium">細かく調整する</summary>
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
                className="mt-2 w-full accent-ink"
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
                <span className="font-medium">{idx + 1}層目</span>
                {draft.vfxPreset.layers.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => removeLayer(idx)}
                    className="text-[13px] text-blood hover:underline"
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

      <section>
        <h2 className="font-serif text-xl font-medium">試し撃ち</h2>
        <p className="mt-1 mb-3 text-[13px] text-ink-soft">
          このカードを入れた対戦を100回行い、手ごたえを測ります。
        </p>
        <div className="flex gap-2">
          <Segmented
            label="試す人数"
            size="sm"
            value={simMode}
            options={[
              { value: "1v1", label: "2人" },
              { value: "4p", label: "4人" },
            ]}
            onChange={setSimMode}
          />
          <Button
            size="sm"
            className="flex-1"
            disabled={simLoading}
            onClick={() => void runSimulation()}
          >
            {simLoading ? "試しています…" : "試し撃ちする"}
          </Button>
        </div>
        {simError ? (
          <Notice tone="error" className="mt-3">
            {simError}
          </Notice>
        ) : null}
        {simResult ? (
          <>
            <dl className="mt-3 text-sm">
              {(
                [
                  ["1回あたりのダメージ", simResult.avgDamageDealt.toFixed(1)],
                  ["発動率", formatPercent(simResult.procRateObserved)],
                  ["勝率", formatPercent(simResult.winRate)],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between border-t border-rule py-2">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            {simResult.sampleLogs.length > 0 ? (
              <details className="text-[13px]">
                <summary className="cursor-pointer text-ink-soft">1戦目の記録</summary>
                <ol className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg bg-paper-deep p-3 leading-relaxed">
                  {simResult.sampleLogs.map((line, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: 記録は追記も並べ替えもされない
                    <li key={i}>{line}</li>
                  ))}
                </ol>
              </details>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}
