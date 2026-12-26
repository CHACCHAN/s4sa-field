import {
  addEdge,
  Background,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type Node,
  type NodeProps,
  type NodeTypes,
  type OnNodesChange,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { CardDefinition } from "@s4sa-field/shared";
import { Copy, Plus, Scissors, SlidersHorizontal, Trash2, Wrench } from "lucide-react";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { HandCard } from "../cards/HandCard";
import { readPref, writePref } from "../lib/prefs";
import {
  effectGraphToFlow,
  flowToEffectGraph,
  getCatalogEntry,
  type IrFlowNode,
} from "./flowConverter";
import { IrFlowNodeComponent } from "./IrFlowNode";
import {
  duplicatePart,
  insertPart,
  type Junction,
  removePart,
  removeWire,
  rewire,
} from "./partOps";
import { PART_GROUPS, partsFor } from "./parts";
import { type RadialItem, RadialMenu } from "./RadialMenu";
import type { EditorCardDraft } from "./types";

/** これだけ押し続けると、輪のメニューが開く */
const LONG_PRESS_MS = 420;
/** 押している間にこれより動いたら、長押しではなく移動とみなす（px） */
const SLIP = 9;

const HINT_KEY = "s4sa.editor.hinted";
const CARD_ID = "__card";
const NODE_SIZE = { width: 208, height: 64 };
/** 上のボタンと、下の「＋」にかからないように収める */
const FIT = {
  padding: { top: "72px", right: "20px", bottom: "76px", left: "20px" },
  maxZoom: 1.1,
  minZoom: 0.45,
} as const;

type CardNode = Node<{ card: CardDefinition }, "cardNode">;
type CanvasNode = IrFlowNode | CardNode;

/** 台の上に載っている、つくりかけのカード。押すと名前や絵を変えられる。 */
function CardNodeComponent({ data, selected }: NodeProps<CardNode>) {
  return (
    <div className={`w-34 ${selected ? "outline-3 outline-offset-2 outline-gold" : ""}`}>
      <HandCard card={data.card} />
    </div>
  );
}

const NODE_TYPES: NodeTypes = { irNode: IrFlowNodeComponent, cardNode: CardNodeComponent };

const isPart = (node: CanvasNode): node is IrFlowNode => node.type === "irNode";

interface Menu {
  /** 開いた場所（画面の座標） */
  at: { x: number; y: number };
  /** 開いている組。無ければ、はじめの輪 */
  group?: string;
  /** 部品や線の上で開いたとき */
  nodeId?: string;
  edgeId?: string;
  /** 部品を足すとき、どこにつなぐか */
  junction?: Junction;
}

/**
 * 工房の台。画面いっぱいに効果の流れを広げる。
 * 足す・消す・写すなどの操作は、長押し（右クリック）で開く輪にまとめる。
 */
export function EditorCanvas({
  draft,
  card,
  vertical,
  layoutKey,
  openId,
  sheetOpen,
  tools,
  onChange,
  onOpen,
}: {
  draft: EditorCardDraft;
  /** 台に載せる見本 */
  card: CardDefinition;
  vertical: boolean;
  /** 変わったら、全体が収まるように見せ直す合図 */
  layoutKey: string;
  /** 引き出しで開いている部品。カードなら "card" */
  openId: string | null;
  /** 引き出しが出ているか。狭い画面では、下の「足す」をしまう */
  sheetOpen: boolean;
  tools: readonly RadialItem[];
  onChange: (next: EditorCardDraft) => void;
  onOpen: (id: string | "card" | null) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<ReactFlowInstance<CanvasNode> | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [hinted, setHinted] = useState(() => readPref(HINT_KEY) === "1");
  const { effectGraph: graph, category } = draft;

  const [nodes, setNodes] = useState<CanvasNode[]>([]);
  const [edges, setEdges] = useState(() => effectGraphToFlow(draft, vertical).edges);
  const cardAt = useRef({ x: 0, y: 0 });

  // 並べ直したときは、カードを流れの始まりの手前に置く
  const placedFor = useRef("");
  if (placedFor.current !== layoutKey) {
    placedFor.current = layoutKey;
    const xs = graph.nodes.map((node) => node.position?.x ?? 0);
    const ys = graph.nodes.map((node) => node.position?.y ?? 0);
    cardAt.current = vertical
      ? { x: Math.min(...xs) + 20, y: Math.min(...ys) - 250 }
      : { x: Math.min(...xs) - 200, y: Math.min(...ys) - 40 };
  }

  useEffect(() => {
    const flow = effectGraphToFlow({ effectGraph: graph, category }, vertical);
    setEdges(flow.edges);
    setNodes((prev) => {
      // 測り終えた大きさを引き継ぎ、描き直しでちらつかせない
      const measured = new Map(prev.map((node) => [node.id, node.measured]));
      const all: CanvasNode[] = [
        {
          id: CARD_ID,
          type: "cardNode",
          position: prev.find((node) => node.id === CARD_ID)?.position ?? cardAt.current,
          data: { card },
          selected: openId === "card",
        },
        ...flow.nodes.map((node) => ({ ...node, selected: node.id === openId })),
      ];
      return all.map((node) => ({ ...node, measured: measured.get(node.id) }));
    });
  }, [graph, category, vertical, card, openId]);

  /** 全体が収まるように、台を見せ直す */
  const showAll = useCallback(() => {
    const timer = window.setTimeout(() => void flowRef.current?.fitView(FIT), 80);
    return () => window.clearTimeout(timer);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 並べ直した合図のときだけ、見せ直す
  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => (node.id === CARD_ID ? { ...node, position: cardAt.current } : node)),
    );
    return showAll();
  }, [layoutKey]);

  // 「元に戻す」で前の並べ方に戻ったときも、見せ直す。引きずって動かせるのは1つずつ
  const lastGraph = useRef(graph);
  useEffect(() => {
    const spots = new Map(lastGraph.current.nodes.map(({ id, position }) => [id, position]));
    lastGraph.current = graph;
    const moved = graph.nodes.filter(({ id, position }) => {
      const from = spots.get(id);
      return from && position && (from.x !== position.x || from.y !== position.y);
    });
    if (moved.length > 1) return showAll();
  }, [graph, showAll]);

  // 引き出しに隠れた部品は、見えるところまで台を動かす
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたときだけ動かす。引きずっている間は動かさない
  useEffect(() => {
    const flow = flowRef.current;
    const frame = frameRef.current?.getBoundingClientRect();
    const node =
      openId === "card"
        ? { position: flow?.getNode(CARD_ID)?.position, width: 136, height: 218 }
        : { position: graph.nodes.find(({ id }) => id === openId)?.position, ...NODE_SIZE };
    if (!flow || !frame || !node.position) return;
    const fromBelow = frame.width < 640 && frame.height > frame.width;
    const seen = {
      // 狭い画面では、ボタンの下の段にお知らせが出る
      top: fromBelow ? 116 : 64,
      right: frame.width - (fromBelow ? 0 : Math.min(400, frame.width * 0.5)) - 12,
      bottom: frame.height * (fromBelow ? 0.42 : 1) - 12,
    };
    const { zoom, x, y } = flow.getViewport();
    const width = node.width * zoom;
    const height = node.height * zoom;
    const left = node.position.x * zoom + x;
    const top = node.position.y * zoom + y;
    const shift = (start: number, size: number, from: number, to: number) =>
      start + size > to ? to - start - size : start < from ? from - start : 0;
    const dx = shift(left, width, 12, seen.right);
    const dy = shift(top, height, seen.top, Math.max(seen.bottom, seen.top + height));
    if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 260 });
  }, [openId]);

  const commitFlow = useCallback(
    (nextNodes: CanvasNode[], nextEdges: typeof edges) => {
      const graph = flowToEffectGraph(draft.graphId, nextNodes.filter(isPart), nextEdges);
      onChange(rewire(draft, graph));
    },
    [draft, onChange],
  );

  const onNodesChange: OnNodesChange<CanvasNode> = (changes) => {
    setNodes((prev) => changes.applyTo(prev));
  };

  const portTypeOf = (
    nodeId: string | null,
    side: "inputs" | "outputs",
    name: string | null | undefined,
  ) => {
    const type = graph.nodes.find((node) => node.id === nodeId)?.type ?? "";
    return getCatalogEntry(type)?.[side].find((port) => port.name === name)?.type;
  };

  /** 同じ種類の口どうしだけをつなげる */
  const canConnect = ({ source, sourceHandle, target, targetHandle }: Connection | Edge) => {
    const type = portTypeOf(source, "outputs", sourceHandle);
    return (
      source !== target && type !== undefined && type === portTypeOf(target, "inputs", targetHandle)
    );
  };

  const onConnect = (connection: Connection) => {
    if (!canConnect(connection)) return;
    const { target, targetHandle } = connection;
    // 流れのほかの口は 1 本しか使わないので、前の線と置き換える
    const kept =
      portTypeOf(target, "inputs", targetHandle) === "flow"
        ? edges
        : edges.filter((edge) => edge.target !== target || edge.targetHandle !== targetHandle);
    const id = `e_${connection.source}_${connection.sourceHandle}_${connection.target}_${connection.targetHandle}`;
    commitFlow(nodes, addEdge({ ...connection, id }, kept));
  };

  const openMenu = (next: Menu) => {
    setMenu(next);
    if (!hinted) {
      setHinted(true);
      writePref(HINT_KEY, "1");
    }
  };

  /** 押されたものに合った輪を開く */
  const openMenuOn = (target: EventTarget | null, at: { x: number; y: number }) => {
    if (menu || !(target instanceof Element)) return;
    const nodeId = target.closest(".react-flow__node")?.getAttribute("data-id") ?? undefined;
    const edgeId = target.closest(".react-flow__edge")?.getAttribute("data-id") ?? undefined;
    if (nodeId === CARD_ID) onOpen("card");
    else openMenu({ at, nodeId, edgeId: nodeId ? undefined : edgeId });
  };

  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const release = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  const startPress = (event: PointerEvent) => {
    const again = press.current !== null;
    release();
    const { target, clientX: x, clientY: y } = event;
    // 2 本目の指は拡大・縮小なので、長押しとみなさない
    if (again || event.button !== 0) return;
    if (!(target instanceof Element) || target.closest(".react-flow__handle, button")) return;
    press.current = {
      x,
      y,
      timer: window.setTimeout(() => {
        press.current = null;
        openMenuOn(target, { x, y });
      }, LONG_PRESS_MS),
    };
  };
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  /** 線を引っぱって何もない所で離したら、そこに足す部品を選ばせる */
  const onConnectEnd = (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    const { fromNode, fromHandle } = state;
    if (state.toHandle || !fromNode || fromHandle?.type !== "source" || !fromHandle.id) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point) return;
    openMenu({
      at: { x: point.clientX, y: point.clientY },
      junction: { from: { nodeId: fromNode.id, port: fromHandle.id } },
    });
  };

  const apply = (result: { draft: EditorCardDraft; nodeId?: string }) => {
    setMenu(null);
    onChange(result.draft);
    onOpen(result.nodeId ?? null);
  };

  const groupItems = (at: Menu["at"], junction?: Junction): RadialItem[] => [
    ...PART_GROUPS.map(({ key, label, icon }) => ({
      key,
      label,
      icon,
      onSelect: () => setMenu({ at, junction, group: key }),
    })),
    ...(junction
      ? []
      : [
          {
            key: "tools",
            label: "道具",
            icon: Wrench,
            onSelect: () => setMenu({ at, group: "tools" }),
          },
        ]),
  ];

  /** いま開いている輪の中身 */
  const describeMenu = ({ at, group, nodeId, edgeId, junction }: Menu) => {
    if (group === "tools") {
      const items = tools.map((tool) => ({
        ...tool,
        onSelect: () => {
          setMenu(null);
          tool.onSelect();
        },
      }));
      return { label: "道具", items };
    }
    const parts = PART_GROUPS.find(({ key }) => key === group);
    if (parts) {
      const drop = flowRef.current?.screenToFlowPosition(at) ?? { x: 0, y: 0 };
      const position = { x: drop.x - NODE_SIZE.width / 2, y: drop.y - NODE_SIZE.height / 2 };
      const items = partsFor(parts, draft, junction).map((part) => ({
        ...part,
        onSelect: () => apply(insertPart(draft, part, position, junction)),
      }));
      return { label: parts.label, items };
    }
    if (nodeId) {
      return {
        label: "部品",
        items: [
          {
            key: "open",
            label: "中身",
            icon: SlidersHorizontal,
            onSelect: () => {
              setMenu(null);
              onOpen(nodeId);
            },
          },
          {
            key: "copy",
            label: "写す",
            icon: Copy,
            onSelect: () => apply(duplicatePart(draft, nodeId)),
          },
          {
            key: "remove",
            label: "消す",
            icon: Trash2,
            danger: true,
            disabled: graph.nodes.length <= 1,
            onSelect: () => apply({ draft: removePart(draft, nodeId) }),
          },
        ],
      };
    }
    if (edgeId) {
      return {
        label: "線",
        items: [
          {
            key: "insert",
            label: "間に足す",
            icon: Plus,
            onSelect: () => setMenu({ at, junction: { edgeId } }),
          },
          {
            key: "cut",
            label: "線を切る",
            icon: Scissors,
            danger: true,
            onSelect: () => apply({ draft: removeWire(draft, edgeId) }),
          },
        ],
      };
    }
    return { label: "足す", items: groupItems(at, junction) };
  };

  const shown = menu ? describeMenu(menu) : null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 長押しと同じ輪は、下の「＋」からも開ける
    <div
      ref={frameRef}
      className="absolute inset-0 touch-none select-none [-webkit-touch-callout:none]"
      onPointerDownCapture={startPress}
      onPointerMoveCapture={(event) => {
        const start = press.current;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLIP) release();
      }}
      onPointerUpCapture={release}
      onPointerCancelCapture={release}
      onContextMenu={(event) => {
        event.preventDefault();
        release();
        openMenuOn(event.target, { x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        const isRemove = event.key === "Delete" || event.key === "Backspace";
        if (!isRemove || !openId || openId === "card") return;
        event.preventDefault();
        apply({ draft: removePart(draft, openId) });
      }}
    >
      <ReactFlow<CanvasNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_, moved) => {
          if (moved.id !== CARD_ID) commitFlow(nodes, edges);
        }}
        onConnect={onConnect}
        isValidConnection={canConnect}
        onConnectEnd={onConnectEnd}
        onNodeClick={(_, node) => {
          if (!menu) onOpen(node.id === CARD_ID ? "card" : node.id);
        }}
        onEdgeClick={(event, edge) => {
          if (!menu) openMenu({ at: { x: event.clientX, y: event.clientY }, edgeId: edge.id });
        }}
        onPaneClick={() => {
          if (!menu) onOpen(null);
        }}
        fitView
        fitViewOptions={FIT}
        minZoom={0.3}
        maxZoom={1.8}
        connectionRadius={36}
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        onInit={(instance) => {
          flowRef.current = instance;
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="var(--color-rule)" gap={24} size={1.5} />
      </ReactFlow>

      <button
        type="button"
        aria-label="部品を足す"
        onClick={() => {
          const frame = frameRef.current?.getBoundingClientRect();
          if (frame) openMenu({ at: { x: frame.width / 2, y: frame.height * 0.45 } });
        }}
        className={`absolute bottom-4 left-1/2 z-10 flex min-h-12 min-w-12 -translate-x-1/2 items-center justify-center gap-2 rounded-full border border-ink/50 bg-paper/90 whitespace-nowrap hover:border-ink ${hinted ? "" : "px-4"} ${sheetOpen ? "max-lg:hidden" : ""}`}
      >
        <Plus aria-hidden="true" className="h-5 w-5" />
        {hinted ? null : <span className="text-sm">何もない所を長押しして足す</span>}
      </button>

      {menu && shown ? (
        <RadialMenu
          label={shown.label}
          at={menu.at}
          items={shown.items}
          onBack={menu.group ? () => setMenu({ at: menu.at, junction: menu.junction }) : undefined}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
