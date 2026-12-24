import type { EffectNode } from "@s4sa-field/shared";
import { Handle, type NodeProps, Position } from "@xyflow/react";
import { AlertTriangle } from "lucide-react";
import { ELEMENT_META, getStatusMeta } from "../battle/labels";
import type { IrFlowNode } from "./flowConverter";
import { NODE_CATEGORY_META, PORT_TYPE_COLOR } from "./types";

function summarizeNodeParams(node: EffectNode): string {
  switch (node.type) {
    case "trigger.on_event":
      return node.params.event;
    case "cond.chance":
      return `${Math.round(node.params.probability * 100)}%`;
    case "cond.compare":
      return `${node.params.left} ${node.params.op} ${node.params.right}`;
    case "cond.element_is":
      return `${ELEMENT_META[node.params.element]?.label ?? node.params.element} (${node.params.source ?? "attack"})`;
    case "cond.has_status":
      return `${getStatusMeta(node.params.statusId).label} (${node.params.target ?? "selected"})`;
    case "cond.alive_count":
      return `生存 ${node.params.op} ${node.params.count}`;
    case "math.op":
      return `${node.params.op}(${node.params.a ?? "a"}, ${node.params.b ?? "b"})`;
    case "target.select":
      return node.params.mode;
    case "target.redirect":
      return `→ ${node.params.newTarget}`;
    case "target.exclude":
      return `除外: ${node.params.target ?? "self"}`;
    case "action.deal_damage": {
      const elem = ELEMENT_META[node.params.element]?.label ?? node.params.element;
      const suffix =
        node.params.kind === "percent"
          ? `${Math.round(node.params.amount * 100)}%`
          : `${node.params.amount}`;
      const selfTag = node.params.selfDamage ? " [自傷]" : "";
      return `${elem} ${suffix} (${node.params.kind})${selfTag}`;
    }
    case "action.heal":
      return node.params.kind === "percent"
        ? `HP +${Math.round(node.params.amount * 100)}%`
        : `HP +${node.params.amount}`;
    case "action.resource":
      return `${node.params.resource.toUpperCase()} ${node.params.amount >= 0 ? "+" : ""}${node.params.amount}`;
    case "action.draw":
      return `${node.params.count}枚ドロー`;
    case "action.discard":
      return `${node.params.count}枚捨札 (${node.params.target ?? "selected"})`;
    case "action.mitigate":
      return (
        [
          node.params.amount !== undefined ? `-${node.params.amount}` : null,
          node.params.ratio !== undefined ? `-${Math.round(node.params.ratio * 100)}%` : null,
        ]
          .filter(Boolean)
          .join(" / ") || "軽減"
      );
    case "action.reflect":
      return `反射 ×${node.params.ratio}`;
    case "action.negate":
      return `弾き ${Math.round((node.params.chance ?? 1) * 100)}%`;
    case "action.instant_defeat":
      return node.params.bypassDefense ? "即死 (防御貫通)" : "即死 (防御可)";
    case "status.apply":
      return `${getStatusMeta(node.params.statusId).label} ${node.params.turns}T`;
    case "status.remove":
      return `解除: ${node.params.mode === "all" ? "全部" : node.params.mode === "all_negative" ? "弱体全部" : getStatusMeta(node.params.statusId).label}`;
    case "status.decrement":
      return `${getStatusMeta(node.params.statusId).label} -${node.params.amount}T`;
    case "vfx.emit":
      return `preset: ${node.params.presetRef}`;
    default:
      return "論理ゲート";
  }
}

export function IrFlowNodeComponent({ data, selected }: NodeProps<IrFlowNode>) {
  const { effectNode, catalogEntry } = data;
  const category = catalogEntry?.category ?? "action";
  const visual = NODE_CATEGORY_META[category];
  const inputs = catalogEntry?.inputs ?? [];
  const outputs = catalogEntry?.outputs ?? [];
  const maxPorts = Math.max(inputs.length, outputs.length, 1);
  const summary = summarizeNodeParams(effectNode);

  return (
    <div
      className={`min-w-[205px] max-w-[250px] overflow-hidden rounded-xl border bg-[#0f141e]/95 shadow-xl shadow-black/50 transition ${
        selected ? visual.borderSelected : visual.border
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-1.5 ${visual.headerBg}`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${visual.accentDot}`} />
          <span className={`truncate text-[11px] font-bold ${visual.badgeText}`}>
            {effectNode.label ?? catalogEntry?.label ?? effectNode.type}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[9px] text-slate-400">{effectNode.id}</span>
      </div>

      {/* Body */}
      <div className="px-3 py-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate font-mono text-[10px] text-slate-500">{effectNode.type}</span>
          {catalogEntry?.exceptionOnly ? (
            <span className="inline-flex items-center gap-0.5 rounded border border-rose-400/50 bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold text-rose-200">
              <AlertTriangle className="h-2.5 w-2.5" />
              例外
            </span>
          ) : null}
        </div>
        <div className="mt-1 truncate rounded-md border border-slate-800 bg-[#090c12]/80 px-2 py-1 font-mono text-[11px] text-slate-100">
          {summary}
        </div>
      </div>

      {/* Ports */}
      <div
        className="relative flex justify-between border-t border-slate-800/70 bg-[#0b0f17]/80 px-2 py-1.5"
        style={{ minHeight: `${maxPorts * 22 + 12}px` }}
      >
        {/* Left Inputs */}
        <div className="flex flex-col gap-1.5">
          {inputs.map((port, idx) => {
            const color = PORT_TYPE_COLOR[port.type] ?? "#94a3b8";
            const topOffset = 14 + idx * 22;
            return (
              <div key={port.name} className="flex items-center gap-1 text-[10px] text-slate-400">
                <Handle
                  type="target"
                  position={Position.Left}
                  id={port.name}
                  style={{
                    top: `${topOffset}px`,
                    left: "-6px",
                    width: 10,
                    height: 10,
                    background: color,
                    border: "2px solid #090c12",
                  }}
                />
                <span className="font-mono" style={{ color }}>
                  {port.name}
                </span>
              </div>
            );
          })}
        </div>

        {/* Right Outputs */}
        <div className="flex flex-col items-end gap-1.5">
          {outputs.map((port, idx) => {
            const color = PORT_TYPE_COLOR[port.type] ?? "#94a3b8";
            const topOffset = 14 + idx * 22;
            return (
              <div key={port.name} className="flex items-center gap-1 text-[10px] text-slate-400">
                <span className="font-mono" style={{ color }}>
                  {port.name}
                </span>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={port.name}
                  style={{
                    top: `${topOffset}px`,
                    right: "-6px",
                    width: 10,
                    height: 10,
                    background: color,
                    border: "2px solid #090c12",
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
