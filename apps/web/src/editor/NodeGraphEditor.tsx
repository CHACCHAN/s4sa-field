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
  MiniMap,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AlertCircle, CheckCircle2, GitBranch, LayoutGrid, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatusBadge } from "../components/StatusBadge";
import { api, type ValidateEditorResponse } from "../lib/api";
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
import { NODE_CATEGORY_META, NODE_CATEGORY_ORDER, PORT_TYPE_COLOR } from "./types";

const NODE_TYPES: NodeTypes = {
  irNode: IrFlowNodeComponent,
};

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
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [validation, setValidation] = useState<ValidateEditorResponse | null>(null);
  const [validating, setValidating] = useState(false);

  // Sync React Flow state with incoming graph prop
  const initialFlow = useMemo(() => effectGraphToFlow(graph, entries), [graph, entries]);
  const [nodes, setNodes] = useState<IrFlowNode[]>(initialFlow.nodes);
  const [edges, setEdges] = useState<IrFlowEdge[]>(initialFlow.edges);

  // Track last graph reference we emitted to avoid unnecessary re-sync loops
  const lastEmittedRef = useRef<EffectGraphV1 | null>(null);
  const graphIdRef = useRef(graph.id);
  graphIdRef.current = graph.id;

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
      setValidating(true);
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
                message: err instanceof Error ? err.message : "DAG検証に失敗しました",
              },
            ],
          });
        }
      } finally {
        if (!cancelled) {
          setValidating(false);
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
      const stroke = PORT_TYPE_COLOR[outPort?.type ?? "flow"] ?? "#94a3b8";

      const newEdge: Edge = {
        ...connection,
        id: `e_${connection.source}_${connection.sourceHandle ?? "flow"}_${connection.target}_${connection.targetHandle ?? "flow"}_${Date.now().toString(36)}`,
        type: "smoothstep",
        animated: (outPort?.type ?? "flow") === "flow",
        style: { stroke, strokeWidth: 2.2 },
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
    <div className="flex h-full min-h-[560px] flex-col overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f141e]/95 shadow-lg shadow-black/30">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#141b28]/90 px-3 py-2">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-amber-300" />
          <h3 className="text-xs font-bold text-slate-100">ノードグラフ IR</h3>
          <StatusBadge tone="slate">
            {nodes.length}N / {edges.length}E
          </StatusBadge>
          {validating ? (
            <StatusBadge tone="cyan">検証中...</StatusBadge>
          ) : validation?.valid ? (
            <StatusBadge tone="emerald">
              <CheckCircle2 className="h-3 w-3" />
              DAG OK
            </StatusBadge>
          ) : (
            <StatusBadge tone="rose">
              <AlertCircle className="h-3 w-3" />
              {validationErrors.length} エラー
            </StatusBadge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {selectedEdgeId ? (
            <button
              type="button"
              onClick={handleDeleteSelectedEdge}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/25"
            >
              <Trash2 className="h-3 w-3" />
              <span>配線削除</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleAutoLayout}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-amber-400/50"
            title="トポロジカル順に自動整列"
          >
            <LayoutGrid className="h-3 w-3" />
            <span>整列</span>
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              paletteOpen
                ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
            }`}
          >
            {paletteOpen ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            <span>ノード追加</span>
          </button>
        </div>
      </div>

      {/* Add-Node Palette (Category Tabs) */}
      {paletteOpen ? (
        <div className="border-b border-slate-800 bg-[#0b0f17]/95 px-2.5 py-2">
          <div className="flex flex-wrap gap-1 pb-1.5">
            {NODE_CATEGORY_ORDER.map((cat) => {
              const visual = NODE_CATEGORY_META[cat];
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                    active
                      ? `${visual.headerBg} ${visual.border} ${visual.badgeText}`
                      : "border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${visual.accentDot}`} />
                  <span>{visual.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categoryEntries.map((entry) => (
              <button
                key={entry.type}
                type="button"
                onClick={() => handleAddNode(entry)}
                title={entry.description}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-[#141b28] px-2 py-1 text-[11px] text-slate-200 transition hover:border-amber-400/50 hover:bg-slate-800"
              >
                <Plus className="h-3 w-3 text-amber-300" />
                <span>{entry.label}</span>
                {entry.exceptionOnly ? (
                  <span className="rounded bg-rose-500/20 px-1 text-[9px] text-rose-300">例外</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Validation Error Banner */}
      {validationErrors.length > 0 ? (
        <div className="border-b border-rose-500/30 bg-rose-950/35 px-3 py-1.5 text-[11px] text-rose-200">
          {validationErrors.slice(0, 3).map((err) => (
            <div
              key={`${err.code ?? "err"}_${err.path ?? ""}_${err.message}`}
              className="flex items-center gap-1.5"
            >
              <AlertCircle className="h-3 w-3 shrink-0 text-rose-400" />
              <span className="truncate">
                {err.path ? `[${err.path}] ` : ""}
                {err.message}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {/* React Flow Interactive Canvas */}
      <div className="relative min-h-[340px] flex-1 bg-[#090c12]">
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
          fitViewOptions={{ padding: 0.25 }}
          className="dark"
          deleteKeyCode={["Backspace", "Delete"]}
          defaultEdgeOptions={{
            type: "smoothstep",
          }}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#1e293b" gap={22} size={1} />
          <Controls className="!border-slate-700 !bg-[#0f141e]" />
          <MiniMap
            className="!border-slate-800 !bg-[#0b0f17]"
            nodeColor={(node) => {
              const entry = (node.data as IrFlowNode["data"])?.catalogEntry;
              if (!entry) return "#64748b";
              const map: Record<NodeCatalogCategory, string> = {
                trigger: "#fbbf24",
                condition: "#38bdf8",
                logic: "#a78bfa",
                math: "#22d3ee",
                target: "#2dd4bf",
                action: "#fb7185",
                status: "#c084fc",
                vfx: "#f472b6",
              };
              return map[entry.category] ?? "#64748b";
            }}
            maskColor="rgba(9, 12, 18, 0.72)"
          />
        </ReactFlow>

        {/* Port color legend */}
        <div className="pointer-events-none absolute top-2 right-2 flex flex-wrap gap-1.5 rounded-lg border border-slate-800/80 bg-[#090c12]/80 px-2 py-1 text-[9px] font-mono backdrop-blur-xs">
          {Object.entries(PORT_TYPE_COLOR).map(([portType, color]) => (
            <span key={portType} className="inline-flex items-center gap-1 text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
              {portType}
            </span>
          ))}
        </div>
      </div>

      {/* Selected Node Parameter Editor */}
      <div className="max-h-[260px] overflow-y-auto border-t border-slate-800 bg-[#0f141e] p-2.5">
        {selectedFlowNode ? (
          <NodeParamEditor
            node={selectedFlowNode.data.effectNode}
            catalogEntry={selectedFlowNode.data.catalogEntry}
            statuses={statuses}
            onChange={handleUpdateNode}
            onDelete={handleDeleteNode}
          />
        ) : (
          <div className="rounded-xl border border-dashed border-slate-800 bg-[#0b0f17]/60 px-3 py-2.5 text-center text-[11px] text-slate-400">
            ノードをクリックするとパラメータを編集できます。ポート間をドラッグして配線、Delete
            キーで選択要素を削除します。
          </div>
        )}
      </div>
    </div>
  );
}
