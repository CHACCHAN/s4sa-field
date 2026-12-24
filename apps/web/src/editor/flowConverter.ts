import type { EffectEdge, EffectGraphV1, EffectNode, NodeCatalogEntry } from "@s4sa-field/shared";
import { IR_VERSION, NODE_CATALOG } from "@s4sa-field/shared";
import type { Edge, Node } from "@xyflow/react";
import { PORT_TYPE_COLOR } from "./types";

export interface IrFlowNodeData extends Record<string, unknown> {
  effectNode: EffectNode;
  catalogEntry?: NodeCatalogEntry;
}

export type IrFlowNode = Node<IrFlowNodeData, "irNode">;
export type IrFlowEdge = Edge;

const CATALOG_MAP: Map<string, NodeCatalogEntry> = new Map(
  NODE_CATALOG.map((entry) => [entry.type, entry]),
);

export function getCatalogEntry(
  nodeType: string,
  catalogEntries?: readonly NodeCatalogEntry[],
): NodeCatalogEntry | undefined {
  if (catalogEntries && catalogEntries.length > 0) {
    const found = catalogEntries.find((entry) => entry.type === nodeType);
    if (found) return found;
  }
  return CATALOG_MAP.get(nodeType);
}

/**
 * Computes clean layered auto-layout positions for EffectGraphV1 nodes
 * using topological depth so triggers appear on the left and actions/VFX flow right.
 */
export function computeAutoLayoutPositions(
  graph: EffectGraphV1,
): Map<string, { x: number; y: number }> {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  const depth = new Map<string, number>();

  for (const node of graph.nodes) {
    inDegree.set(node.id, 0);
    adjacency.set(node.id, []);
    depth.set(node.id, 0);
  }

  for (const edge of graph.edges) {
    if (!inDegree.has(edge.from) || !inDegree.has(edge.to)) continue;
    adjacency.get(edge.from)?.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }

  const visited = new Set<string>();
  while (queue.length > 0) {
    const curr = queue.shift();
    if (!curr || visited.has(curr)) continue;
    visited.add(curr);
    const currDepth = depth.get(curr) ?? 0;
    for (const next of adjacency.get(curr) ?? []) {
      const nextDepth = Math.max(depth.get(next) ?? 0, currDepth + 1);
      depth.set(next, nextDepth);
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg <= 0) {
        queue.push(next);
      }
    }
  }

  // Group nodes by depth column
  const columns = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const d = depth.get(node.id) ?? 0;
    const list = columns.get(d) ?? [];
    list.push(node.id);
    columns.set(d, list);
  }

  const positions = new Map<string, { x: number; y: number }>();
  const colWidth = 300;
  const rowHeight = 165;

  for (const [col, ids] of columns) {
    ids.forEach((id, rowIdx) => {
      positions.set(id, {
        x: 40 + col * colWidth,
        y: 60 + rowIdx * rowHeight,
      });
    });
  }

  return positions;
}

/**
 * Bi-directional converter: EffectGraphV1 -> React Flow nodes & edges.
 */
export function effectGraphToFlow(
  graph: EffectGraphV1,
  catalogEntries?: readonly NodeCatalogEntry[],
  options?: { forceAutoLayout?: boolean },
): { nodes: IrFlowNode[]; edges: IrFlowEdge[] } {
  const autoPositions = computeAutoLayoutPositions(graph);

  const nodes: IrFlowNode[] = graph.nodes.map((effectNode) => {
    const entry = getCatalogEntry(effectNode.type, catalogEntries);
    const fallbackPos = autoPositions.get(effectNode.id) ?? { x: 80, y: 80 };
    const position = options?.forceAutoLayout
      ? fallbackPos
      : effectNode.position
        ? { x: effectNode.position.x, y: effectNode.position.y }
        : fallbackPos;

    return {
      id: effectNode.id,
      type: "irNode",
      position,
      data: {
        effectNode,
        catalogEntry: entry,
      },
    };
  });

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));

  const edges: IrFlowEdge[] = graph.edges.map((edge, idx) => {
    const srcNode = nodeMap.get(edge.from);
    const srcEntry = srcNode ? getCatalogEntry(srcNode.type, catalogEntries) : undefined;
    const outPort = srcEntry?.outputs.find((p) => p.name === edge.fromPort);
    const stroke = PORT_TYPE_COLOR[outPort?.type ?? "flow"] ?? "#94a3b8";

    return {
      id: edge.id ?? `e_${edge.from}_${edge.fromPort}_${edge.to}_${edge.toPort}_${idx}`,
      source: edge.from,
      sourceHandle: edge.fromPort,
      target: edge.to,
      targetHandle: edge.toPort,
      type: "smoothstep",
      animated: (outPort?.type ?? "flow") === "flow",
      style: {
        stroke,
        strokeWidth: 2.2,
      },
    };
  });

  return { nodes, edges };
}

/**
 * Bi-directional converter: React Flow nodes & edges -> EffectGraphV1.
 */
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

/**
 * Creates a fresh EffectNode with a unique ID from a catalog entry.
 */
export function createNodeFromCatalogEntry(
  entry: NodeCatalogEntry,
  existingNodes: readonly EffectNode[],
  position?: { x: number; y: number },
): EffectNode {
  const existingIds = new Set(existingNodes.map((n) => n.id));
  const prefix = entry.type.split(".").pop() ?? "node";
  let counter = 1;
  while (existingIds.has(`${prefix}_${counter}`)) {
    counter += 1;
  }
  const id = `${prefix}_${counter}`;

  const defaultPos = position ?? {
    x: 120 + (existingNodes.length % 4) * 60,
    y: 120 + (existingNodes.length % 5) * 55,
  };

  return {
    id,
    type: entry.type,
    position: defaultPos,
    params: structuredClone(entry.defaultParams),
  } as EffectNode;
}
