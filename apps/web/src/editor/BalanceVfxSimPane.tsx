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
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Gauge,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type QueuedVfxEvent, VfxCanvas } from "../battle/VfxCanvas";
import { formatPercent, StatusBadge } from "../components/StatusBadge";
import { api } from "../lib/api";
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
  exception: "例外ロマン",
};

const INPUT_CLS =
  "w-full rounded-lg border border-slate-700/90 bg-[#090c12] px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-amber-400/70";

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
  const [balanceLoading, setBalanceLoading] = useState(false);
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
      setBalanceLoading(true);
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
          setBalanceError(err instanceof Error ? err.message : "バランス評価に失敗しました");
        }
      } finally {
        if (!cancelled) {
          setBalanceLoading(false);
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
          category: candidate.category,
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
      setSimError(err instanceof Error ? err.message : "シミュレーションに失敗しました");
    } finally {
      setSimLoading(false);
    }
  };

  const maxStdPower = balanceConfig?.maxStandardPower;
  const powerBarPct =
    balanceReport && maxStdPower && maxStdPower > 0
      ? Math.min(100, Math.round((balanceReport.netPower / maxStdPower) * 100))
      : 0;

  return (
    <div className="flex h-full min-h-[560px] flex-col gap-3 overflow-y-auto pr-0.5">
      {/* Section 1: Live Balance Meter */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0f141e]/95 p-3.5 shadow-lg shadow-black/25">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-emerald-300" />
            <h3 className="text-xs font-bold text-slate-100">バランス評価メーター</h3>
          </div>
          {balanceLoading ? (
            <StatusBadge tone="cyan">評価中...</StatusBadge>
          ) : balanceReport ? (
            <StatusBadge tone={balanceReport.tier === "exception" ? "violet" : "emerald"}>
              {balanceReport.tier === "exception" ? "例外ロマン枠" : "通常枠"}
            </StatusBadge>
          ) : null}
        </div>

        {balanceError ? (
          <div className="mt-2 rounded-lg border border-rose-500/35 bg-rose-950/35 px-2.5 py-1.5 text-[11px] text-rose-200">
            {balanceError}
          </div>
        ) : balanceReport ? (
          <div className="mt-3 space-y-2.5 text-[11px]">
            {/* NetPower bar */}
            <div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">NetPower</span>
                <span className="font-mono font-bold text-slate-100">
                  {balanceReport.netPower}
                  {maxStdPower !== undefined ? ` / ${maxStdPower}` : ""}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    balanceReport.tier === "exception"
                      ? "bg-gradient-to-r from-violet-500 to-fuchsia-400"
                      : balanceReport.valid
                        ? "bg-gradient-to-r from-emerald-500 to-amber-400"
                        : "bg-rose-500"
                  }`}
                  style={{ width: `${powerBarPct}%` }}
                />
              </div>
            </div>

            {/* Key Metrics Grid */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-lg border border-slate-800 bg-[#141b28]/70 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-400">
                  {formatPercent(balanceConfig?.standardHpRatioCap)} HP上限
                </div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-xs font-bold">
                  <span
                    className={balanceReport.exceedsHpCap ? "text-amber-300" : "text-emerald-300"}
                  >
                    {balanceReport.hpCapValue}
                  </span>
                  <span className="text-[10px] font-normal text-slate-400">
                    {balanceReport.exceedsHpCap ? "超過" : "以内"}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#141b28]/70 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-400">実効発動率</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-sky-300">
                  {formatPercent(balanceReport.effectiveProcRate)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#141b28]/70 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-400">推奨最低コスト</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-amber-300">
                  {balanceReport.recommendedMinCost}
                  <span className="ml-1 text-[10px] font-normal text-slate-400">
                    (現 {balanceReport.totalCost})
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#141b28]/70 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-400">推奨 drawWeight</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-100">
                  {balanceReport.recommendedDrawWeight}
                  <span className="ml-1 text-[10px] font-normal text-slate-400">
                    (現 {balanceReport.effectiveDrawWeight})
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onApplyRecommendedCost(
                  balanceReport.recommendedMinCost,
                  balanceReport.recommendedDrawWeight,
                )
              }
              className="w-full rounded-lg border border-amber-400/35 bg-amber-500/10 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
            >
              推奨コスト / 重みを適用
            </button>

            {/* Violations */}
            {balanceReport.violations.length > 0 ? (
              <div className="space-y-1">
                {balanceReport.violations.map((v) => (
                  <div
                    key={`${v.code}_${v.nodeId ?? "card"}_${v.message}`}
                    className={`flex items-start gap-1.5 rounded-lg border px-2 py-1 text-[10px] ${
                      v.severity === "error"
                        ? "border-rose-500/40 bg-rose-950/35 text-rose-200"
                        : "border-amber-500/30 bg-amber-950/25 text-amber-200"
                    }`}
                  >
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>
                      [{v.code}] {v.message}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-2.5 py-1.5 text-[10px] text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>バランス規約違反なし</span>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* Section 2: VFX Layer Editor + Live VfxCanvas */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0f141e]/95 p-3.5 shadow-lg shadow-black/25">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-pink-300" />
            <h3 className="text-xs font-bold text-slate-100">VFX レイヤー編集</h3>
          </div>
          <button
            type="button"
            onClick={() => playVfxPreview()}
            className="inline-flex items-center gap-1 rounded-lg bg-pink-500/20 px-2.5 py-1 text-[11px] font-bold text-pink-200 border border-pink-400/40 transition hover:bg-pink-500/30"
          >
            <Play className="h-3 w-3" />
            <span>演出テスト再生</span>
          </button>
        </div>

        {/* Live VfxCanvas Preview Stage */}
        <div className="tactical-grid relative mt-2.5 h-32 overflow-hidden rounded-xl border border-slate-800 bg-[#090c12]">
          <VfxCanvas events={vfxEvents} />
          <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center text-[10px] text-slate-500">
            Canvas プレビュー ({draft.vfxPreset.layers.length} レイヤー /{" "}
            {draft.vfxPreset.durationMs}ms)
          </div>
        </div>

        {/* Quick Template Loader */}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {VFX_TEMPLATE_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                const preset = structuredClone(VFX_TEMPLATES[key]);
                onVfxChange(preset);
                playVfxPreview(preset, TEMPLATE_LABELS[key]);
              }}
              className="rounded border border-slate-700/80 bg-[#141b28] px-1.5 py-0.5 text-[10px] text-slate-300 transition hover:border-pink-400/50 hover:text-pink-200"
            >
              {TEMPLATE_LABELS[key]}
            </button>
          ))}
        </div>

        {/* Global VFX Controls */}
        <div className="mt-2.5 grid grid-cols-3 gap-2 text-[10px]">
          <label className="space-y-0.5">
            <span className="text-slate-400">再生時間 (ms)</span>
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
              className={`${INPUT_CLS} font-mono`}
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-400">
              画面揺れ ({draft.vfxPreset.screenShake.toFixed(2)})
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={draft.vfxPreset.screenShake}
              onChange={(e) =>
                onVfxChange({ ...draft.vfxPreset, screenShake: Number(e.target.value) })
              }
              className="mt-1.5 w-full accent-pink-400"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-400">フラッシュ色</span>
            <input
              type="color"
              value={draft.vfxPreset.flashColor ?? "#fef08a"}
              onChange={(e) => onVfxChange({ ...draft.vfxPreset, flashColor: e.target.value })}
              className="h-[26px] w-full cursor-pointer rounded-lg border border-slate-700 bg-[#090c12] p-0.5"
            />
          </label>
        </div>

        {/* Layers */}
        <div className="mt-2.5 space-y-2">
          {draft.vfxPreset.layers.map((layer, idx) => (
            <div
              key={layerKeys[idx] ?? `vfx-slot-${layer.emitter}-${idx}`}
              className="rounded-xl border border-slate-800 bg-[#0b0f17]/90 p-2 text-[10px]"
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono font-bold text-slate-300">Layer {idx + 1}</span>
                {draft.vfxPreset.layers.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => removeLayer(idx)}
                    className="text-rose-300 hover:text-rose-200"
                    title="レイヤー削除"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="text-slate-500">Emitter</span>
                  <select
                    value={layer.emitter}
                    onChange={(e) => updateLayer(idx, { emitter: e.target.value as VfxEmitter })}
                    className={INPUT_CLS}
                  >
                    {VFX_EMITTERS.map((em) => (
                      <option key={em} value={em}>
                        {em}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-500">粒数 (1〜120)</span>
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
                    className={`${INPUT_CLS} font-mono`}
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-500">開始色</span>
                  <input
                    type="color"
                    value={layer.colorStart}
                    onChange={(e) => updateLayer(idx, { colorStart: e.target.value })}
                    className="h-6 w-full cursor-pointer rounded border border-slate-700 bg-[#090c12]"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-500">終了色</span>
                  <input
                    type="color"
                    value={layer.colorEnd}
                    onChange={(e) => updateLayer(idx, { colorEnd: e.target.value })}
                    className="h-6 w-full cursor-pointer rounded border border-slate-700 bg-[#090c12]"
                  />
                </label>
              </div>
            </div>
          ))}

          {draft.vfxPreset.layers.length < 3 ? (
            <button
              type="button"
              onClick={addLayer}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-slate-700 py-1.5 text-[11px] text-slate-300 transition hover:border-pink-400/50 hover:text-pink-200"
            >
              <Plus className="h-3 w-3" />
              <span>レイヤー追加 ({draft.vfxPreset.layers.length}/3)</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* Section 3: 100-trial Simulation */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0f141e]/95 p-3.5 shadow-lg shadow-black/25">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-sky-300" />
            <h3 className="text-xs font-bold text-slate-100">試運転シミュレーション</h3>
          </div>
          <div className="flex rounded-lg border border-slate-700 bg-[#090c12] p-0.5 text-[10px]">
            {(["1v1", "4p"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSimMode(mode)}
                className={`rounded px-2 py-0.5 font-mono font-semibold transition ${
                  simMode === mode ? "bg-sky-500/25 text-sky-200" : "text-slate-400"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={simLoading}
          onClick={() => void runSimulation()}
          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500/20 border border-sky-400/40 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/30 disabled:opacity-50"
        >
          <Activity className={`h-3.5 w-3.5 ${simLoading ? "animate-pulse" : ""}`} />
          <span>{simLoading ? "100回試運転中..." : "100回試運転シミュレーション"}</span>
        </button>

        {simError ? (
          <div className="mt-2 rounded-lg border border-rose-500/35 bg-rose-950/35 px-2.5 py-1.5 text-[11px] text-rose-200">
            {simError}
          </div>
        ) : null}

        {simResult ? (
          <div className="mt-2.5 space-y-2">
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg border border-slate-800 bg-[#141b28] p-2">
                <div className="text-[9px] text-slate-400">平均与ダメ</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-rose-300">
                  {simResult.avgDamageDealt.toFixed(1)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#141b28] p-2">
                <div className="text-[9px] text-slate-400">発動率</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-amber-300">
                  {formatPercent(simResult.procRateObserved)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#141b28] p-2">
                <div className="text-[9px] text-slate-400">勝率</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                  {formatPercent(simResult.winRate)}
                </div>
              </div>
            </div>

            {simResult.sampleLogs.length > 0 ? (
              <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-[#090c12] p-2 font-mono text-[10px] text-slate-300">
                {simResult.sampleLogs.map((line) => (
                  <div key={line} className="leading-relaxed">
                    {line}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
