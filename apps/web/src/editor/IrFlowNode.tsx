import type { EffectNode } from "@s4sa-field/shared";
import { Handle, type NodeProps, Position } from "@xyflow/react";
import { ELEMENT_META, getStatusMeta } from "../battle/labels";
import { ArtImage } from "../components/ArtImage";
import { statusArt } from "../lib/art";
import type { IrFlowNode, IrFlowNodeData } from "./flowConverter";
import {
  COMPARE_OP_LABELS,
  EVENT_LABELS,
  MATH_OP_LABELS,
  targetLabel,
  valueLabel,
} from "./nodeLabels";
import { iconOfNode } from "./parts";
import { NODE_CATEGORY_META, PORT_TYPE_META, portLabel } from "./types";

function summarizeNodeParams(node: EffectNode, category: IrFlowNodeData["category"]): string {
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
    case "action.deal_damage": {
      const elem = ELEMENT_META[node.params.element]?.label ?? node.params.element;
      const suffix =
        node.params.kind === "percent"
          ? `${Math.round(node.params.amount * 100)}%`
          : `${node.params.amount}`;
      const tags = [
        node.params.plus && category === "weapon" ? "・重ねる" : "",
        node.params.hitRate !== undefined && node.params.hitRate < 1
          ? `・${Math.round(node.params.hitRate * 100)}%で当たる`
          : "",
        node.params.selfDamage ? "（自分に）" : "",
      ].join("");
      const pierce = node.params.kind === "pierce" || node.params.ignoreDefense ? "・貫通" : "";
      return `${elem} ${suffix}${pierce}${tags}`;
    }
    case "action.heal":
      return node.params.kind === "percent"
        ? `HP +${Math.round(node.params.amount * 100)}%`
        : `HP +${node.params.amount}`;
    case "action.resource":
      return `${{ mp: "MP", gold: "¥", max_hp: "HP" }[node.params.resource]} ${node.params.amount >= 0 ? "+" : ""}${node.params.amount}`;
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
      return node.params.to === "random" ? "ほかのだれかへ弾く" : "攻撃した人へはね返す";
    case "action.negate":
      return `${Math.round((node.params.chance ?? 1) * 100)}%`;
    case "action.instant_defeat":
      return node.params.bypassDefense ? "防御できない" : "防御できる";
    case "status.apply":
      return getStatusMeta(node.params.statusId).label;
    case "status.remove":
      return `${node.params.mode === "all" ? "すべて" : node.params.mode === "all_negative" ? "病と災いすべて" : getStatusMeta(node.params.statusId).label}`;
    case "vfx.emit":
      return "このカードの演出";
    default:
      return "";
  }
}

const PORT_CLASS =
  "!flex !h-3.5 !w-3.5 !items-center !justify-center !border-2 !border-paper after:absolute after:-inset-2.5 after:rounded-full after:content-['']";

/** 台に置いた部品 1 つ。印とひとことだけを見せ、中身は押したときに開く。 */
export function IrFlowNodeComponent({ data, selected }: NodeProps<IrFlowNode>) {
  const { effectNode, category, catalogEntry, vertical } = data;
  const visual = NODE_CATEGORY_META[catalogEntry?.category ?? "action"];
  const Icon = iconOfNode(effectNode);
  const art =
    effectNode.type === "status.apply" ? statusArt(effectNode.params.statusId) : undefined;

  const renderPorts = (side: "in" | "out") => {
    const ports = (side === "in" ? catalogEntry?.inputs : catalogEntry?.outputs) ?? [];
    return ports.map((port, nth) => {
      const at = `${((nth + 0.5) / ports.length) * 100}%`;
      return (
        <Handle
          key={port.name}
          id={port.name}
          type={side === "in" ? "target" : "source"}
          position={
            side === "in"
              ? vertical
                ? Position.Top
                : Position.Left
              : vertical
                ? Position.Bottom
                : Position.Right
          }
          title={portLabel(port.name)}
          className={PORT_CLASS}
          style={{
            background: PORT_TYPE_META[port.type].color,
            ...(vertical ? { left: at } : { top: at }),
          }}
        >
          {/* 名前は、分かれ道の行き先と、いま開いている部品にだけ出す */}
          {port.name === "flow" || !(selected || (side === "out" && ports.length > 1)) ? null : (
            <span
              className={`pointer-events-none absolute bg-paper/85 px-1 text-[11px] leading-tight whitespace-nowrap text-ink-soft ${
                vertical
                  ? side === "in"
                    ? "bottom-full mb-0.5"
                    : "top-full mt-0.5"
                  : side === "in"
                    ? "right-full mr-0.5"
                    : "left-full ml-0.5"
              }`}
            >
              {portLabel(port.name)}
            </span>
          )}
        </Handle>
      );
    });
  };

  return (
    <div
      className={`flex h-16 w-52 items-center gap-2.5 border bg-field px-2.5 text-ink transition-colors ${
        selected ? "border-gold outline-2 outline-gold" : "border-ink/40"
      }`}
    >
      {renderPorts("in")}
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border"
        style={{ color: visual.color, borderColor: visual.color }}
      >
        {art ? <ArtImage art={art} width={40} /> : <Icon className="h-5 w-5" strokeWidth={1.6} />}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[11px]" style={{ color: visual.color }}>
          {effectNode.label ?? catalogEntry?.label ?? effectNode.type}
        </span>
        <span className="block truncate font-serif text-[15px] leading-snug">
          {summarizeNodeParams(effectNode, category) || "―"}
        </span>
      </span>
      {renderPorts("out")}
    </div>
  );
}
