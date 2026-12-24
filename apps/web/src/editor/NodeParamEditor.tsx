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
import { ELEMENT_META } from "../battle/labels";
import { Button, INPUT_CLASS, Notice } from "../components/ui";
import {
  COMPARE_OP_LABELS,
  EVENT_LABELS,
  MATH_OP_LABELS,
  REFERENCE_OPTIONS,
  targetLabel,
} from "./nodeLabels";
import { NODE_CATEGORY_META } from "./types";

const INPUT_CLS = `${INPUT_CLASS} !px-2.5 !py-1.5`;

function FieldLabel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block space-y-1">
      <div className="block text-[13px] text-ink-soft">{label}</div>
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
          {ELEMENT_META[el].label}
        </option>
      ))}
    </select>
  );

  const renderStatusSelect = (value: string, onSelect: (v: string) => void) => (
    <select value={value} onChange={(e) => onSelect(e.target.value)} className={INPUT_CLS}>
      {statusList.map((st) => (
        <option key={st.id} value={st.id}>
          {st.name}
        </option>
      ))}
    </select>
  );

  const renderParams = () => {
    switch (node.type) {
      case "trigger.on_event":
        return (
          <FieldLabel label="いつ始めるか">
            <select
              value={node.params.event}
              onChange={(e) => updateParams({ event: e.target.value as EventHook })}
              className={INPUT_CLS}
            >
              {EVENT_HOOKS.map((hook) => (
                <option key={hook} value={hook}>
                  {EVENT_LABELS[hook]}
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
                className="flex-1 accent-ink"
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
                className={`${INPUT_CLS} !w-20`}
              />
            </div>
          </FieldLabel>
        );

      case "cond.compare":
        return (
          <div className="grid grid-cols-3 gap-2">
            <FieldLabel label="左">
              <input
                type="text"
                list="effect-references"
                value={String(node.params.left)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const num = Number(raw);
                  updateParams({ left: raw !== "" && Number.isFinite(num) ? num : raw });
                }}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="くらべ方">
              <select
                value={node.params.op}
                onChange={(e) => updateParams({ op: e.target.value as CompareOp })}
                className={INPUT_CLS}
              >
                {COMPARE_OPS.map((op) => (
                  <option key={op} value={op}>
                    {COMPARE_OP_LABELS[op]}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel label="右">
              <input
                type="text"
                list="effect-references"
                value={String(node.params.right)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const num = Number(raw);
                  updateParams({ right: raw !== "" && Number.isFinite(num) ? num : raw });
                }}
                className={INPUT_CLS}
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
            <FieldLabel label="どの属性を見るか">
              <select
                value={node.params.source ?? "attack"}
                onChange={(e) => updateParams({ source: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="attack">攻撃</option>
                <option value="defense">防御</option>
                <option value="card">カード</option>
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
                <option value="self">自分</option>
                <option value="selected">選んだ相手</option>
                <option value="attacker">攻撃してきた相手</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "cond.alive_count":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="くらべ方">
              <select
                value={node.params.op}
                onChange={(e) => updateParams({ op: e.target.value as CompareOp })}
                className={INPUT_CLS}
              >
                {COMPARE_OPS.map((op) => (
                  <option key={op} value={op}>
                    {COMPARE_OP_LABELS[op]}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel label="残り人数">
              <input
                type="number"
                min={0}
                value={node.params.count}
                onChange={(e) => updateParams({ count: Math.max(0, Number(e.target.value) || 0) })}
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "math.op":
        return (
          <div className="grid grid-cols-3 gap-2">
            <FieldLabel label="計算">
              <select
                value={node.params.op}
                onChange={(e) => updateParams({ op: e.target.value as MathOp })}
                className={INPUT_CLS}
              >
                {MATH_OPS.map((op) => (
                  <option key={op} value={op}>
                    {MATH_OP_LABELS[op]}
                  </option>
                ))}
              </select>
            </FieldLabel>
            <FieldLabel label="A">
              <input
                type="text"
                list="effect-references"
                value={String(node.params.a ?? 0)}
                onChange={(e) => {
                  const num = Number(e.target.value);
                  updateParams({ a: Number.isFinite(num) ? num : e.target.value });
                }}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="B">
              <input
                type="text"
                list="effect-references"
                value={String(node.params.b ?? 0)}
                onChange={(e) => {
                  const num = Number(e.target.value);
                  updateParams({ b: Number.isFinite(num) ? num : e.target.value });
                }}
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "target.select":
        return (
          <FieldLabel label="誰に">
            <select
              value={node.params.mode}
              onChange={(e) => updateParams({ mode: e.target.value as TargetSelectMode })}
              className={INPUT_CLS}
            >
              {TARGET_SELECT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {targetLabel(mode)}
                </option>
              ))}
            </select>
          </FieldLabel>
        );

      case "target.redirect":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="新しい対象">
              <input
                type="text"
                value={node.params.newTarget}
                onChange={(e) => updateParams({ newTarget: e.target.value })}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="理由（記録用）">
              <input
                type="text"
                value={node.params.reason ?? ""}
                onChange={(e) => updateParams({ reason: e.target.value || undefined })}
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "target.exclude":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="外す人">
              <input
                type="text"
                value={node.params.target ?? ""}
                onChange={(e) => updateParams({ target: e.target.value || undefined })}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="理由（記録用）">
              <input
                type="text"
                value={node.params.reason ?? ""}
                onChange={(e) => updateParams({ reason: e.target.value || undefined })}
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "action.deal_damage":
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <FieldLabel label={node.params.kind === "percent" ? "割合（0〜1）" : "ダメージ量"}>
                <input
                  type="number"
                  min={0}
                  step={node.params.kind === "percent" ? 0.05 : 1}
                  value={node.params.amount}
                  onChange={(e) =>
                    updateParams({ amount: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className={INPUT_CLS}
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
                      {{ flat: "通常", pierce: "貫通", percent: "割合" }[k]}
                    </option>
                  ))}
                </select>
              </FieldLabel>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={node.params.selfDamage === true}
                  onChange={(e) => updateParams({ selfDamage: e.target.checked })}
                  className="accent-ink"
                />
                <span>自分が受ける（反動）</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={node.params.ignoreDefense === true}
                  onChange={(e) => updateParams({ ignoreDefense: e.target.checked })}
                  className="accent-ink"
                />
                <span>防御できない</span>
              </label>
            </div>
          </div>
        );

      case "action.heal":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label={node.params.kind === "percent" ? "回復する割合（0〜1）" : "回復量"}>
              <input
                type="number"
                min={0}
                step={node.params.kind === "percent" ? 0.05 : 1}
                value={node.params.amount}
                onChange={(e) => updateParams({ amount: Math.max(0, Number(e.target.value) || 0) })}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="種別">
              <select
                value={node.params.kind}
                onChange={(e) => updateParams({ kind: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="flat">決まった量</option>
                <option value="percent">最大HPの割合</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "action.resource":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="増減するもの">
              <select
                value={node.params.resource}
                onChange={(e) => updateParams({ resource: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="mp">MP</option>
                <option value="gold">¥</option>
                <option value="max_hp">最大HP</option>
              </select>
            </FieldLabel>
            <FieldLabel label="量（マイナスで減る）">
              <input
                type="number"
                value={node.params.amount}
                onChange={(e) => updateParams({ amount: Number(e.target.value) || 0 })}
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "action.draw":
        return (
          <FieldLabel label="枚数">
            <input
              type="number"
              min={1}
              value={node.params.count}
              onChange={(e) => updateParams({ count: Math.max(1, Number(e.target.value) || 1) })}
              className={INPUT_CLS}
            />
          </FieldLabel>
        );

      case "action.discard":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="枚数">
              <input
                type="number"
                min={1}
                value={node.params.count}
                onChange={(e) => updateParams({ count: Math.max(1, Number(e.target.value) || 1) })}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="対象">
              <select
                value={node.params.target ?? "selected"}
                onChange={(e) => updateParams({ target: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="self">自分</option>
                <option value="selected">選んだ相手</option>
                <option value="random">でたらめに</option>
              </select>
            </FieldLabel>
          </div>
        );

      case "action.mitigate":
        return (
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label="減らす量">
              <input
                type="number"
                min={0}
                value={node.params.amount ?? 0}
                onChange={(e) => updateParams({ amount: Math.max(0, Number(e.target.value) || 0) })}
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="減らす割合（0〜1）">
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
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "action.reflect":
        return (
          <FieldLabel label="返す倍率（0〜2）">
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={node.params.ratio}
              onChange={(e) =>
                updateParams({ ratio: Math.max(0, Math.min(2, Number(e.target.value) || 0)) })
              }
              className={INPUT_CLS}
            />
          </FieldLabel>
        );

      case "action.negate":
        return (
          <FieldLabel label={`弾く確率 (${Math.round((node.params.chance ?? 1) * 100)}%)`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={node.params.chance ?? 1}
              onChange={(e) => updateParams({ chance: Number(e.target.value) })}
              className="w-full accent-ink"
            />
          </FieldLabel>
        );

      case "action.instant_defeat":
        return (
          <div className="space-y-2">
            <Notice>この効果を使うと例外枠のカードになります。</Notice>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={node.params.bypassDefense}
                onChange={(e) => updateParams({ bypassDefense: e.target.checked })}
                className="accent-ink"
              />
              <span>防御できない</span>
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
                className={INPUT_CLS}
              />
            </FieldLabel>
            <FieldLabel label="重ねる数">
              <input
                type="number"
                min={1}
                value={node.params.stacks ?? 1}
                onChange={(e) => updateParams({ stacks: Math.max(1, Number(e.target.value) || 1) })}
                className={INPUT_CLS}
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
            <FieldLabel label="治し方">
              <select
                value={node.params.mode ?? "single"}
                onChange={(e) => updateParams({ mode: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="single">選んだ1つ</option>
                <option value="all_negative">悪い状態すべて</option>
                <option value="all">すべて</option>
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
            <FieldLabel label="減らすターン">
              <input
                type="number"
                min={1}
                value={node.params.amount}
                onChange={(e) => updateParams({ amount: Math.max(1, Number(e.target.value) || 1) })}
                className={INPUT_CLS}
              />
            </FieldLabel>
          </div>
        );

      case "vfx.emit":
        return (
          <div>
            <FieldLabel label="流す層">
              <select
                value={node.params.layerIndex === undefined ? "" : String(node.params.layerIndex)}
                onChange={(e) =>
                  updateParams({
                    layerIndex: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                className={INPUT_CLS}
              >
                <option value="">すべて</option>
                <option value="0">1層目</option>
                <option value="1">2層目</option>
                <option value="2">3層目</option>
              </select>
            </FieldLabel>
          </div>
        );

      default:
        return (
          <p className="text-sm text-ink-soft">
            設定する項目はありません。ほかの部品とつないで使います。
          </p>
        );
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-medium" style={{ color: visual.color }}>
            {catalogEntry?.label ?? node.type}
          </h3>
          {catalogEntry?.description ? (
            <p className="mt-0.5 text-[13px] text-ink-soft">{catalogEntry.description}</p>
          ) : null}
        </div>
        <Button size="sm" variant="danger" onClick={() => onDelete(node.id)}>
          削除
        </Button>
      </div>
      {renderParams()}
      <datalist id="effect-references">
        {REFERENCE_OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </datalist>
    </div>
  );
}
