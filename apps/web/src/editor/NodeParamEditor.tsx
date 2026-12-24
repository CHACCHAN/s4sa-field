import type {
  CompareOp,
  DamageKind,
  EffectNode,
  Element,
  EventHook,
  MathOp,
  NodeCatalogEntry,
  StatusDefinition,
  TargetSelectMode,
} from "@s4sa-field/shared";
import {
  COMPARE_OPS,
  DAMAGE_KINDS,
  ELEMENTS,
  EVENT_HOOKS,
  MATH_OPS,
  OFFICIAL_STATUSES,
  TARGET_SELECT_MODES,
} from "@s4sa-field/shared";
import { AlertTriangle, Trash2 } from "lucide-react";
import { ELEMENT_META } from "../battle/labels";
import { NODE_CATEGORY_META } from "./types";

const TARGET_MODE_LABELS: Record<TargetSelectMode, string> = {
  self: "self (自身)",
  selected: "selected (選択敵)",
  attacker: "attacker (攻撃者)",
  all_enemies: "all_enemies (敵全体)",
  all_alive: "all_alive (生存全員)",
  random_enemy: "random_enemy (敵ランダム)",
};

const INPUT_CLS =
  "w-full rounded-lg border border-slate-700/90 bg-[#090c12] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-amber-400/70";

function FieldLabel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block space-y-1">
      <div className="block text-[10px] font-semibold tracking-wide text-slate-400">{label}</div>
      {children}
    </div>
  );
}

export function NodeParamEditor({
  node,
  catalogEntry,
  statuses,
  onChange,
  onDelete,
}: {
  node: EffectNode;
  catalogEntry?: NodeCatalogEntry;
  statuses?: readonly StatusDefinition[];
  onChange: (updated: EffectNode) => void;
  onDelete: (nodeId: string) => void;
}) {
  const statusList = statuses && statuses.length > 0 ? statuses : OFFICIAL_STATUSES;
  const visual = NODE_CATEGORY_META[catalogEntry?.category ?? "action"];

  const updateParams = (patch: Record<string, unknown>) => {
    onChange({
      ...node,
      params: {
        ...node.params,
        ...patch,
      },
    } as EffectNode);
  };

  const renderElementSelect = (value: Element, onSelect: (v: Element) => void) => (
    <select
      value={value}
      onChange={(e) => onSelect(e.target.value as Element)}
      className={INPUT_CLS}
    >
      {ELEMENTS.map((el) => (
        <option key={el} value={el}>
          {ELEMENT_META[el]?.label ?? el} ({el})
        </option>
      ))}
    </select>
  );

  const renderStatusSelect = (value: string, onSelect: (v: string) => void) => (
    <select value={value} onChange={(e) => onSelect(e.target.value)} className={INPUT_CLS}>
      {statusList.map((st) => (
        <option key={st.id} value={st.id}>
          {st.name} ({st.id})
        </option>
      ))}
    </select>
  );

  const renderParams = () => {
    switch (node.type) {
      case "trigger.on_event":
        return (
          <FieldLabel label="イベントフック">
            <select
              value={node.params.event}
              onChange={(e) => updateParams({ event: e.target.value as EventHook })}
              className={INPUT_CLS}
            >
              {EVENT_HOOKS.map((hook) => (
                <option key={hook} value={hook}>
                  {hook}
                </option>
              ))}
            </select>
          </FieldLabel>
        );

      case "cond.chance":
        return (
          <FieldLabel label={`発動確率 (${Math.round(node.params.probability * 100)}%)`}>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={node.params.probability}
                onChange={(e) => updateParams({ probability: Number(e.target.value) })}
                className="flex-1 accent-sky-400"
              />
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={node.params.probability}
                onChange={(e) =>
                  updateParams({
                    probability: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                  })
                }
                className="w-16 rounded-lg border border-slate-700 bg-[#090c12] px-2 py-1 font-mono text-xs text-slate-100"
              />
            </div>
          </FieldLabel>
        );

      case "cond.compare":
        return (
          <div className="grid grid-cols-3 gap-2">
            <FieldLabel label="左辺">
              <input
                type="text"
                value={String(node.params.left)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const num = Number(raw);
                  updateParams({ left: raw !== "" && Number.isFinite(num) ? num : raw });
                }}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="演算子">
              <select
                value={node.params.op}
                onChange={(e) => updateParams({ op: e.target.value as CompareOp })}
                className={`${INPUT_CLS} font-mono`}
              >
                {COMPARE_OPS.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel label="右辺">
              <input
                type="text"
                value={String(node.params.right)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const num = Number(raw);
                  updateParams({ right: raw !== "" && Number.isFinite(num) ? num : raw });
                }}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "cond.element_is":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="属性">
              {renderElementSelect(node.params.element, (element) => updateParams({ element }))}
            </FieldLabel>
            <FieldLabel label="参照元">
              <select
                value={node.params.source ?? "attack"}
                onChange={(e) => updateParams({ source: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="attack">attack (攻撃)</option>
                <option value="defense">defense (防御)</option>
                <option value="card">card (カード)</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "cond.has_status":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="状態異常">
              {renderStatusSelect(node.params.statusId, (statusId) => updateParams({ statusId }))}
            </FieldLabel>
            <FieldLabel label="対象">
              <select
                value={node.params.target ?? "selected"}
                onChange={(e) => updateParams({ target: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="self">self</option>
                <option value="selected">selected</option>
                <option value="attacker">attacker</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "cond.alive_count":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="演算子">
              <select
                value={node.params.op}
                onChange={(e) => updateParams({ op: e.target.value as CompareOp })}
                className={`${INPUT_CLS} font-mono`}
              >
                {COMPARE_OPS.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel label="生存人数">
              <input
                type="number"
                min={0}
                value={node.params.count}
                onChange={(e) => updateParams({ count: Math.max(0, Number(e.target.value) || 0) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "math.op":
        return (
          <div className="grid grid-cols-3 gap-2">
            <FieldLabel label="演算">
              <select
                value={node.params.op}
                onChange={(e) => updateParams({ op: e.target.value as MathOp })}
                className={`${INPUT_CLS} font-mono`}
              >
                {MATH_OPS.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel label="a">
              <input
                type="text"
                value={String(node.params.a ?? 0)}
                onChange={(e) => {
                  const num = Number(e.target.value);
                  updateParams({ a: Number.isFinite(num) ? num : e.target.value });
                }}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="b">
              <input
                type="text"
                value={String(node.params.b ?? 0)}
                onChange={(e) => {
                  const num = Number(e.target.value);
                  updateParams({ b: Number.isFinite(num) ? num : e.target.value });
                }}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "target.select":
        return (
          <FieldLabel label="対象選択モード">
            <select
              value={node.params.mode}
              onChange={(e) => updateParams({ mode: e.target.value as TargetSelectMode })}
              className={INPUT_CLS}
            >
              {TARGET_SELECT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {TARGET_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </FieldLabel>
        );

      case "target.redirect":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="差し替え先">
              <input
                type="text"
                value={node.params.newTarget}
                onChange={(e) => updateParams({ newTarget: e.target.value })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="理由ID">
              <input
                type="text"
                value={node.params.reason ?? ""}
                onChange={(e) => updateParams({ reason: e.target.value || undefined })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "target.exclude":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="除外対象">
              <input
                type="text"
                value={node.params.target ?? ""}
                onChange={(e) => updateParams({ target: e.target.value || undefined })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="理由ID">
              <input
                type="text"
                value={node.params.reason ?? ""}
                onChange={(e) => updateParams({ reason: e.target.value || undefined })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "action.deal_damage":
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <FieldLabel label={node.params.kind === "percent" ? "割合 (0〜1)" : "ダメージ量"}>
                <input
                  type="number"
                  min={0}
                  step={node.params.kind === "percent" ? 0.05 : 1}
                  value={node.params.amount}
                  onChange={(e) =>
                    updateParams({ amount: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className={`${INPUT_CLS} font-mono`}
                />
              </FieldLabel>
              <FieldLabel label="属性">
                {renderElementSelect(node.params.element, (element) => updateParams({ element }))}
              </FieldLabel>
              <FieldLabel label="種別">
                <select
                  value={node.params.kind}
                  onChange={(e) => updateParams({ kind: e.target.value as DamageKind })}
                  className={INPUT_CLS}
                >
                  {DAMAGE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </FieldLabel>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={node.params.selfDamage === true}
                  onChange={(e) => updateParams({ selfDamage: e.target.checked })}
                  className="accent-amber-400"
                />
                <span>自傷デメリット (selfDamage)</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={node.params.ignoreDefense === true}
                  onChange={(e) => updateParams({ ignoreDefense: e.target.checked })}
                  className="accent-rose-400"
                />
                <span>防御無視 (ignoreDefense)</span>
              </label>
            </div>
          </div>
        );

      case "action.heal":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label={node.params.kind === "percent" ? "回復割合 (0〜1)" : "回復量"}>
              <input
                type="number"
                min={0}
                step={node.params.kind === "percent" ? 0.05 : 1}
                value={node.params.amount}
                onChange={(e) => updateParams({ amount: Math.max(0, Number(e.target.value) || 0) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="種別">
              <select
                value={node.params.kind}
                onChange={(e) => updateParams({ kind: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="flat">flat (固定値)</option>
                <option value="percent">percent (割合)</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "action.resource":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="リソース">
              <select
                value={node.params.resource}
                onChange={(e) => updateParams({ resource: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="mp">MP</option>
                <option value="gold">¥ (Gold)</option>
                <option value="max_hp">最大 HP</option>
              </select>
            </FieldLabel>
            <FieldLabel label="増減量 (負値で減少)">
              <input
                type="number"
                value={node.params.amount}
                onChange={(e) => updateParams({ amount: Number(e.target.value) || 0 })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "action.draw":
        return (
          <FieldLabel label="ドロー枚数">
            <input
              type="number"
              min={1}
              value={node.params.count}
              onChange={(e) => updateParams({ count: Math.max(1, Number(e.target.value) || 1) })}
              className={`${INPUT_CLS} font-mono`}
            />
          </FieldLabel>
        );

      case "action.discard":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="捨札枚数">
              <input
                type="number"
                min={1}
                value={node.params.count}
                onChange={(e) => updateParams({ count: Math.max(1, Number(e.target.value) || 1) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="対象">
              <select
                value={node.params.target ?? "selected"}
                onChange={(e) => updateParams({ target: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="self">self</option>
                <option value="selected">selected</option>
                <option value="random">random</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "action.mitigate":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="固定軽減量">
              <input
                type="number"
                min={0}
                value={node.params.amount ?? 0}
                onChange={(e) => updateParams({ amount: Math.max(0, Number(e.target.value) || 0) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="割合軽減 (0〜1)">
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={node.params.ratio ?? 0}
                onChange={(e) =>
                  updateParams({
                    ratio: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                  })
                }
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "action.reflect":
        return (
          <FieldLabel label="反射倍率 (0〜2)">
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={node.params.ratio}
              onChange={(e) =>
                updateParams({ ratio: Math.max(0, Math.min(2, Number(e.target.value) || 0)) })
              }
              className={`${INPUT_CLS} font-mono`}
            />
          </FieldLabel>
        );

      case "action.negate":
        return (
          <FieldLabel label={`無効化確率 (${Math.round((node.params.chance ?? 1) * 100)}%)`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={node.params.chance ?? 1}
              onChange={(e) => updateParams({ chance: Number(e.target.value) })}
              className="w-full accent-sky-400"
            />
          </FieldLabel>
        );

      case "action.instant_defeat":
        return (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>例外枠 (tier: exception) 必須ノードです</span>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={node.params.bypassDefense}
                onChange={(e) => updateParams({ bypassDefense: e.target.checked })}
                className="accent-rose-400"
              />
              <span>防御を貫通する (bypassDefense)</span>
            </label>
          </div>
        );

      case "status.apply":
        return (
          <div className="grid grid-cols-3 gap-2">
            <FieldLabel label="状態異常">
              {renderStatusSelect(node.params.statusId, (statusId) => updateParams({ statusId }))}
            </FieldLabel>
            <FieldLabel label="ターン数">
              <input
                type="number"
                min={1}
                value={node.params.turns}
                onChange={(e) => updateParams({ turns: Math.max(1, Number(e.target.value) || 1) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="スタック">
              <input
                type="number"
                min={1}
                value={node.params.stacks ?? 1}
                onChange={(e) => updateParams({ stacks: Math.max(1, Number(e.target.value) || 1) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "status.remove":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="状態異常">
              {renderStatusSelect(node.params.statusId, (statusId) => updateParams({ statusId }))}
            </FieldLabel>
            <FieldLabel label="解除モード">
              <select
                value={node.params.mode ?? "single"}
                onChange={(e) => updateParams({ mode: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="single">single (指定1種)</option>
                <option value="all_negative">all_negative (弱体全解除)</option>
                <option value="all">all (全解除)</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "status.decrement":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="状態異常">
              {renderStatusSelect(node.params.statusId, (statusId) => updateParams({ statusId }))}
            </FieldLabel>
            <FieldLabel label="減少ターン">
              <input
                type="number"
                min={1}
                value={node.params.amount}
                onChange={(e) => updateParams({ amount: Math.max(1, Number(e.target.value) || 1) })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
          </div>
        );

      case "vfx.emit":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="プリセット参照">
              <input
                type="text"
                value={node.params.presetRef}
                onChange={(e) => updateParams({ presetRef: e.target.value || "self" })}
                className={`${INPUT_CLS} font-mono`}
              />
            </FieldLabel>
            <FieldLabel label="レイヤー指定 (任意)">
              <select
                value={node.params.layerIndex === undefined ? "" : String(node.params.layerIndex)}
                onChange={(e) =>
                  updateParams({
                    layerIndex: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                className={INPUT_CLS}
              >
                <option value="">全レイヤー</option>
                <option value="0">Layer 1</option>
                <option value="1">Layer 2</option>
                <option value="2">Layer 3</option>
              </select>
            </FieldLabel>
          </div>
        );

      default:
        return (
          <p className="text-[11px] text-slate-400">
            このノード ({node.type})
            には編集可能なパラメータがありません。ポート配線で接続してください。
          </p>
        );
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#0b0f17]/90 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${visual.accentDot}`} />
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-slate-100">
              {catalogEntry?.label ?? node.type}
            </div>
            <div className="truncate font-mono text-[10px] text-slate-500">
              {node.id} · {node.type}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/25"
        >
          <Trash2 className="h-3 w-3" />
          <span>削除</span>
        </button>
      </div>

      {catalogEntry?.description ? (
        <p className="text-[11px] leading-relaxed text-slate-400">{catalogEntry.description}</p>
      ) : null}

      <FieldLabel label="カスタムラベル (任意)">
        <input
          type="text"
          value={node.label ?? ""}
          placeholder={catalogEntry?.label ?? node.type}
          onChange={(e) => onChange({ ...node, label: e.target.value || undefined })}
          className={INPUT_CLS}
        />
      </FieldLabel>

      {renderParams()}
    </div>
  );
}
