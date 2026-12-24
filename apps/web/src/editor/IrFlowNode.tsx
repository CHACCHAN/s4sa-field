import type { EffectNode } from "@s4sa-field/shared";
import { Handle, type NodeProps, Position } from "@xyflow/react";
import { ELEMENT_META, getStatusMeta } from "../battle/labels";
import type { IrFlowNode } from "./flowConverter";
import {
  COMPARE_OP_LABELS,
  EVENT_LABELS,
  MATH_OP_LABELS,
  targetLabel,
  valueLabel,
} from "./nodeLabels";
import { NODE_CATEGORY_META, PORT_TYPE_META, portLabel } from "./types";

function summarizeNodeParams(node: EffectNode): string {
  switch (node.type) {
    case "trigger.on_event":
      return EVENT_LABELS[node.params.event];
    case "cond.chance":
      return `${Math.round(node.params.probability * 100)}%`;
    case "cond.compare":
      return `${valueLabel(node.params.left)} ${COMPARE_OP_LABELS[node.params.op]} ${valueLabel(node.params.right)}`;
    case "cond.element_is":
      return `${ELEMENT_META[node.params.element]?.label ?? node.params.element}属性か`;
    case "cond.has_status":
      return `${getStatusMeta(node.params.statusId).label}か（${targetLabel(node.params.target ?? "selected")}）`;
    case "cond.alive_count":
      return `残り人数 ${COMPARE_OP_LABELS[node.params.op]} ${node.params.count}`;
    case "math.op":
      return `${valueLabel(node.params.a ?? "A")} ${MATH_OP_LABELS[node.params.op]} ${valueLabel(node.params.b ?? "B")}`;
    case "target.select":
      return targetLabel(node.params.mode);
    case "target.redirect":
      return `${valueLabel(node.params.newTarget)}へ`;
    case "target.exclude":
      return `${valueLabel(node.params.target ?? "self")}を外す`;
    case "action.deal_damage": {
      const elem = ELEMENT_META[node.params.element]?.label ?? node.params.element;
      const suffix =
        node.params.kind === "percent"
          ? `${Math.round(node.params.amount * 100)}%`
          : `${node.params.amount}`;
      const selfTag = node.params.selfDamage ? "（自分に）" : "";
      const pierce = node.params.kind === "pierce" || node.params.ignoreDefense ? "・貫通" : "";
      return `${elem} ${suffix}${pierce}${selfTag}`;
    }
    case "action.heal":
      return node.params.kind === "percent"
        ? `HP +${Math.round(node.params.amount * 100)}%`
        : `HP +${node.params.amount}`;
    case "action.resource":
      return `${{ mp: "MP", gold: "¥", max_hp: "最大HP" }[node.params.resource]} ${node.params.amount >= 0 ? "+" : ""}${node.params.amount}`;
    case "action.draw":
      return `${node.params.count}枚`;
    case "action.discard":
      return `${node.params.count}枚（${targetLabel(node.params.target ?? "selected")}）`;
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
      return `${node.params.ratio}倍にして返す`;
    case "action.negate":
      return `${Math.round((node.params.chance ?? 1) * 100)}%`;
    case "action.instant_defeat":
      return node.params.bypassDefense ? "防御できない" : "防御できる";
    case "status.apply":
      return `${getStatusMeta(node.params.statusId).label} ${node.params.turns}ターン`;
    case "status.remove":
      return `${node.params.mode === "all" ? "すべて" : node.params.mode === "all_negative" ? "悪い状態すべて" : getStatusMeta(node.params.statusId).label}`;
    case "status.decrement":
      return `${getStatusMeta(node.params.statusId).label} −${node.params.amount}ターン`;
    case "vfx.emit":
      return "このカードの演出";
    default:
      return "";
  }
}

const PORT_ROW = 22;

export function IrFlowNodeComponent({ data, selected }: NodeProps<IrFlowNode>) {
  const { effectNode, catalogEntry } = data;
  const visual = NODE_CATEGORY_META[catalogEntry?.category ?? "action"];
  const inputs = catalogEntry?.inputs ?? [];
  const outputs = catalogEntry?.outputs ?? [];
  const summary = summarizeNodeParams(effectNode);

  const renderPort = (port: (typeof inputs)[number], index: number, side: "in" | "out") => (
    <div
      key={port.name}
      className={`flex items-center px-3 ${side === "out" ? "justify-end" : ""}`}
      style={{ height: PORT_ROW }}
    >
      <Handle
        type={side === "in" ? "target" : "source"}
        position={side === "in" ? Position.Left : Position.Right}
        id={port.name}
        style={{
          top: 6 + PORT_ROW * index + PORT_ROW / 2,
          width: 11,
          height: 11,
          background: PORT_TYPE_META[port.type].color,
          border: "2px solid #ffffff",
        }}
      />
      {portLabel(port.name)}
    </div>
  );

  return (
    <div
      className={`max-w-60 min-w-44 rounded-lg border bg-field text-ink ${
        selected ? "border-clay ring-2 ring-clay" : "border-ink/35"
      }`}
    >
      <div className="px-3 pt-2 pb-1.5">
        <div className="text-[13px] font-medium" style={{ color: visual.color }}>
          {effectNode.label ?? catalogEntry?.label ?? effectNode.type}
        </div>
        {summary ? (
          <div className="truncate font-serif text-[15px] font-semibold">{summary}</div>
        ) : null}
      </div>
      <div className="relative grid grid-cols-2 border-t border-rule py-1.5 text-[11px] text-ink-soft">
        <div>{inputs.map((port, i) => renderPort(port, i, "in"))}</div>
        <div>{outputs.map((port, i) => renderPort(port, i, "out"))}</div>
      </div>
    </div>
  );
}
