import type { EffectEdge, EffectGraphV1, EffectNode, NodeCatalogEntry } from "@s4sa-field/shared";
import { IR_VERSION, NODE_CATALOG } from "@s4sa-field/shared";
import type { Edge, Node } from "@xyflow/react";
import { stackingOf } from "./partOps";
import { type EditorCardDraft, PORT_TYPE_META } from "./types";

export interface IrFlowNodeData extends Record<string, unknown> {
  effectNode: EffectNode;
  /** ほかの武器に重ねられる攻撃か */
  stacks: boolean;
  catalogEntry?: NodeCatalogEntry;
  /** 縦長の画面では、流れを上から下へ見せる */
  vertical: boolean;
}

export type IrFlowNode = Node<IrFlowNodeData, "irNode">;
export type IrFlowEdge = Edge;

const CATALOG_MAP: Map<string, NodeCatalogEntry> = new Map(
  NODE_CATALOG.map((entry) => [entry.type, entry]),
);

export function getCatalogEntry(nodeType: string): NodeCatalogEntry | undefined {
  return CATALOG_MAP.get(nodeType);
}

/** 効果の図を、台に置く部品と線に直す。 */
export function effectGraphToFlow(
  draft: Pick<EditorCardDraft, "effectGraph" | "category">,
  vertical: boolean,
): { nodes: IrFlowNode[]; edges: IrFlowEdge[] } {
  const { effectGraph: graph } = draft;
  const nodes: IrFlowNode[] = graph.nodes.map((effectNode) => ({
    id: effectNode.id,
    type: "irNode",
    position: effectNode.position ?? { x: 0, y: 0 },
    data: {
      effectNode,
      stacks: stackingOf(draft, effectNode) === true,
      catalogEntry: getCatalogEntry(effectNode.type),
      vertical,
    },
  }));

  const types = new Map(graph.nodes.map((node) => [node.id, node.type]));
  const edges: IrFlowEdge[] = graph.edges.map((edge, idx) => {
    const outputs = getCatalogEntry(types.get(edge.from) ?? "")?.outputs;
    const portType = outputs?.find((port) => port.name === edge.fromPort)?.type ?? "flow";
    return {
      id: edge.id ?? `e_${edge.from}_${edge.fromPort}_${edge.to}_${edge.toPort}_${idx}`,
      source: edge.from,
      sourceHandle: edge.fromPort,
      target: edge.to,
      targetHandle: edge.toPort,
      type: "smoothstep",
      animated: portType === "flow",
      style: { stroke: PORT_TYPE_META[portType].color, strokeWidth: 2 },
    };
  });
  return { nodes, edges };
}

/** 台の部品と線を、効果の図に戻す。 */
export function flowToEffectGraph(
  graphId: string,
  nodes: readonly IrFlowNode[],
  edges: readonly IrFlowEdge[],
): EffectGraphV1 {
  const irNodes: EffectNode[] = nodes.map((node) => ({
    ...node.data.effectNode,
    id: node.id,
    position: {
      x: Math.round(node.position.x),
      y: Math.round(node.position.y),
    },
  }));

  const irEdges: EffectEdge[] = edges.map((edge) => ({
    id: edge.id,
    from: edge.source,
    fromPort: edge.sourceHandle ?? "flow",
    to: edge.target,
    toPort: edge.targetHandle ?? "flow",
  }));

  return {
    irVersion: IR_VERSION,
    id: graphId,
    nodes: irNodes,
    edges: irEdges,
  };
}
