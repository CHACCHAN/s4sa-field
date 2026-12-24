import type {
  EffectGraphV1,
  EffectNode,
  NodeCatalogCategory,
  NodeCatalogEntry,
  StatusDefinition,
} from "@s4sa-field/shared";
import { NODE_CATALOG } from "@s4sa-field/shared";
import {
  addEdge,
  Background,
  type Connection,
  Controls,
  type Edge,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Notice } from "../components/ui";
import { api, type ValidateEditorResponse } from "../lib/api";
import { describeError } from "../lib/errors";
import {
  createNodeFromCatalogEntry,
  effectGraphToFlow,
  flowToEffectGraph,
  getCatalogEntry,
  type IrFlowEdge,
  type IrFlowNode,
} from "./flowConverter";
import { IrFlowNodeComponent } from "./IrFlowNode";
import { NodeParamEditor } from "./NodeParamEditor";
import { NODE_CATEGORY_META, NODE_CATEGORY_ORDER, PORT_TYPE_META } from "./types";

const NODE_TYPES: NodeTypes = {
  irNode: IrFlowNodeComponent,
};

const FIT_VIEW = { padding: "8%", maxZoom: 1 } as const;

export function NodeGraphEditor({
  graph,
  catalogEntries,
  statuses,
  onGraphChange,
}: {
  graph: EffectGraphV1;
  catalogEntries?: readonly NodeCatalogEntry[];
  statuses?: readonly StatusDefinition[];
  onGraphChange: (nextGraph: EffectGraphV1) => void;
}) {
  const entries = catalogEntries && catalogEntries.length > 0 ? catalogEntries : NODE_CATALOG;
  const [activeCategory, setActiveCategory] = useState<NodeCatalogCategory>("action");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [validation, setValidation] = useState<ValidateEditorResponse | null>(null);

  // Sync React Flow state with incoming graph prop
  const initialFlow = useMemo(() => effectGraphToFlow(graph, entries), [graph, entries]);
  const [nodes, setNodes] = useState<IrFlowNode[]>(initialFlow.nodes);
  const [edges, setEdges] = useState<IrFlowEdge[]>(initialFlow.edges);

  // Track last graph reference we emitted to avoid unnecessary re-sync loops
  const lastEmittedRef = useRef<EffectGraphV1 | null>(null);
  const graphIdRef = useRef(graph.id);
  graphIdRef.current = graph.id;
  const flowRef = useRef<ReactFlowInstance<IrFlowNode, IrFlowEdge> | null>(null);

  // 助手の案や取り消しで図がまるごと入れ替わったら、全体が見えるように合わせ直す
  useEffect(() => {
    if (lastEmittedRef.current === graph) return;
    const timer = window.setTimeout(() => void flowRef.current?.fitView(FIT_VIEW), 60);
    return () => window.clearTimeout(timer);
  }, [graph]);

  useEffect(() => {
    if (lastEmittedRef.current === graph) {
      return;
    }
    const nextFlow = effectGraphToFlow(graph, entries);
    setNodes(nextFlow.nodes);
    setEdges(nextFlow.edges);
    if (selectedNodeId && !graph.nodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [graph, entries, selectedNodeId]);

  const emitGraph = useCallback(
    (nextNodes: IrFlowNode[], nextEdges: IrFlowEdge[]) => {
      const nextGraph = flowToEffectGraph(graphIdRef.current, nextNodes, nextEdges);
      lastEmittedRef.current = nextGraph;
      onGraphChange(nextGraph);
    },
    [onGraphChange],
  );

  // Live DAG validation via POST /api/editor/validate (debounced)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.validateEffectGraph({ effectGraph: graph });
        if (!cancelled) {
          setValidation(res);
        }
      } catch (err) {
        if (!cancelled) {
          setValidation({
            valid: false,
            errors: [
              {
                code: "NETWORK_ERROR",
                message: describeError(err, "配線を確認できませんでした。"),
              },
            ],
          });
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [graph]);

  const onNodesChange = useCallback<OnNodesChange<IrFlowNode>>(
    (changes) => {
      const list = changes.toArray();
      setNodes((prev) => {
        const next = changes.applyTo(prev);
        const shouldCommit = list.some(
          (ch) => ch.type === "remove" || (ch.type === "position" && ch.dragging === false),
        );
        if (shouldCommit) {
          // Defer parent notification out of state updater
          queueMicrotask(() => emitGraph(next, edges));
        }
        return next;
      });
    },
    [edges, emitGraph],
  );

  const onEdgesChange = useCallback<OnEdgesChange<IrFlowEdge>>(
    (changes) => {
      const list = changes.toArray();
      setEdges((prev) => {
        const next = changes.applyTo(prev);
        const shouldCommit = list.some((ch) => ch.type === "remove");
        if (shouldCommit) {
          queueMicrotask(() => emitGraph(nodes, next));
        }
        return next;
      });
    },
    [nodes, emitGraph],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      if (connection.source === connection.target) return;
      const srcNode = nodes.find((n) => n.id === connection.source);
      const srcEntry = srcNode ? getCatalogEntry(srcNode.data.effectNode.type, entries) : undefined;
      const outPort = srcEntry?.outputs.find((p) => p.name === (connection.sourceHandle ?? "flow"));
      const stroke = PORT_TYPE_META[outPort?.type ?? "flow"].color;

      const newEdge: Edge = {
        ...connection,
        id: `e_${connection.source}_${connection.sourceHandle ?? "flow"}_${connection.target}_${connection.targetHandle ?? "flow"}_${Date.now().toString(36)}`,
        type: "smoothstep",
        animated: (outPort?.type ?? "flow") === "flow",
        style: { stroke, strokeWidth: 1.75 },
      };

      setEdges((prev) => {
        const next = addEdge(newEdge, prev);
        queueMicrotask(() => emitGraph(nodes, next));
        return next;
      });
    },
    [nodes, entries, emitGraph],
  );

  const handleAddNode = useCallback(
    (entry: NodeCatalogEntry) => {
      const currentNodes = flowToEffectGraph(graphIdRef.current, nodes, edges).nodes;
      const newEffectNode = createNodeFromCatalogEntry(entry, currentNodes);
      const newFlowNode: IrFlowNode = {
        id: newEffectNode.id,
        type: "irNode",
        position: newEffectNode.position ?? { x: 140, y: 140 },
        data: {
          effectNode: newEffectNode,
          catalogEntry: entry,
        },
        selected: true,
      };
      const nextNodes = [...nodes.map((n) => ({ ...n, selected: false })), newFlowNode];
      setNodes(nextNodes);
      setSelectedNodeId(newEffectNode.id);
      setSelectedEdgeId(null);
      emitGraph(nextNodes, edges);
    },
    [nodes, edges, emitGraph],
  );

  const handleUpdateNode = useCallback(
    (updated: EffectNode) => {
      const nextNodes = nodes.map((n) =>
        n.id === updated.id
          ? {
              ...n,
              data: {
                ...n.data,
                effectNode: updated,
              },
            }
          : n,
      );
      setNodes(nextNodes);
      emitGraph(nextNodes, edges);
    },
    [nodes, edges, emitGraph],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (nodes.length <= 1) return;
      const nextNodes = nodes.filter((n) => n.id !== nodeId);
      const nextEdges = edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
      setNodes(nextNodes);
      setEdges(nextEdges);
      if (selectedNodeId === nodeId) {
        setSelectedNodeId(null);
      }
      emitGraph(nextNodes, nextEdges);
    },
    [nodes, edges, selectedNodeId, emitGraph],
  );

  const handleDeleteSelectedEdge = useCallback(() => {
    if (!selectedEdgeId) return;
    const nextEdges = edges.filter((e) => e.id !== selectedEdgeId);
    setEdges(nextEdges);
    setSelectedEdgeId(null);
    emitGraph(nodes, nextEdges);
  }, [nodes, edges, selectedEdgeId, emitGraph]);

  const handleAutoLayout = useCallback(() => {
    const currentGraph = flowToEffectGraph(graphIdRef.current, nodes, edges);
    const laidOut = effectGraphToFlow(currentGraph, entries, { forceAutoLayout: true });
    setNodes(laidOut.nodes);
    setEdges(laidOut.edges);
    emitGraph(laidOut.nodes, laidOut.edges);
  }, [nodes, edges, entries, emitGraph]);

  const categoryEntries = useMemo(
    () => entries.filter((entry) => entry.category === activeCategory),
    [entries, activeCategory],
  );

  const selectedFlowNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const validationErrors = validation?.errors ?? [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <h2 className="font-serif text-xl">効果</h2>
        <div className="flex gap-1.5">
          {selectedEdgeId ? (
            <Button size="sm" variant="danger" onClick={handleDeleteSelectedEdge}>
              配線を消す
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" onClick={handleAutoLayout}>
            並びを整える
          </Button>
          <Button size="sm" aria-expanded={paletteOpen} onClick={() => setPaletteOpen((v) => !v)}>
            {paletteOpen ? "一覧を閉じる" : "部品を足す"}
          </Button>
        </div>
      </div>

      {paletteOpen ? (
        <div className="mb-3 bg-paper-deep p-3">
          <div className="mb-3 flex flex-wrap gap-1">
            {NODE_CATEGORY_ORDER.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={activeCategory === cat}
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 text-[13px] ${
                  activeCategory === cat ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-edge"
                }`}
              >
                {NODE_CATEGORY_META[cat].label}
              </button>
            ))}
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {categoryEntries.map((entry) => (
              <button
                key={entry.type}
                type="button"
                onClick={() => handleAddNode(entry)}
                className="border border-rule bg-field px-3 py-2 text-left hover:border-ink"
              >
                <span className="block text-sm">{entry.label}</span>
                <span className="block text-[12px] text-ink-soft">{entry.description}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {validationErrors.length > 0 ? (
        <Notice tone="error" className="mb-3">
          {validationErrors.slice(0, 3).map((err) => (
            <p key={`${err.code ?? "err"}_${err.path ?? ""}_${err.message}`}>{err.message}</p>
          ))}
        </Notice>
      ) : null}

      <div className="relative min-h-[380px] flex-1 overflow-hidden border border-ink/30 bg-paper">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_, node) => {
            setSelectedNodeId(node.id);
            setSelectedEdgeId(null);
          }}
          onEdgeClick={(_, edge) => {
            setSelectedEdgeId(edge.id);
            setSelectedNodeId(null);
          }}
          onPaneClick={() => {
            setSelectedNodeId(null);
            setSelectedEdgeId(null);
          }}
          fitView
          minZoom={0.3}
          fitViewOptions={FIT_VIEW}
          onInit={(instance) => {
            flowRef.current = instance;
          }}
          deleteKeyCode={["Backspace", "Delete"]}
          defaultEdgeOptions={{ type: "smoothstep" }}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="var(--color-rule)" gap={22} size={1.5} />
          <Controls
            showInteractive={false}
            className="[--xy-controls-button-background-color:var(--color-paper-deep)] [--xy-controls-button-background-color-hover:var(--color-paper-edge)] [--xy-controls-button-border-color:var(--color-rule)] [--xy-controls-button-color:var(--color-ink)] [--xy-controls-button-color-hover:var(--color-ink)]"
          />
        </ReactFlow>
        <div className="pointer-events-none absolute top-2 right-3 flex gap-3 text-[11px] text-ink-soft">
          {Object.values(PORT_TYPE_META).map((port) => (
            <span key={port.label} className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ background: port.color }} />
              {port.label}
            </span>
          ))}
        </div>
      </div>

      <div className="max-h-64 min-h-20 overflow-y-auto border border-t-0 border-ink/30 bg-paper-deep p-4">
        {selectedFlowNode ? (
          <NodeParamEditor
            node={selectedFlowNode.data.effectNode}
            catalogEntry={selectedFlowNode.data.catalogEntry}
            statuses={statuses}
            onChange={handleUpdateNode}
            onDelete={handleDeleteNode}
          />
        ) : (
          <p className="text-sm text-ink-soft">
            部品を選ぶと、ここで中身を変えられます。同じ色の丸どうしを線でつなぐと、順番に効果が起こります。
          </p>
        )}
      </div>
    </div>
  );
}
