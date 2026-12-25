import {
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  type Element,
  isBlessing,
  NODE_CATALOG,
  type NodeCatalogEntry,
  type NodeType,
  type TargetSelectMode,
} from "@s4sa-field/shared";
import { ELEMENT_META, getStatusMeta } from "../battle/labels";
import type { Part } from "./parts";
import { effectKnobs, syncDescription } from "./quickEffects";
import type { EditorCardDraft } from "./types";

/*
 * 台の上で部品を足す・消す・写すときの計算。
 * 足した部品は、流れの終わり（演出の手前）へ自動でつなぎ、説明文にもひとこと書き足す。
 */

type Position = { x: number; y: number };
type Draft = EditorCardDraft;

/** 部品 1 つが占める大きさのめやす */
const ROOM = { x: 190, y: 110 };

const ENTRIES = new Map<NodeType, NodeCatalogEntry>(NODE_CATALOG.map((e) => [e.type, e]));
const entryOf = (node: EffectNode | undefined) => (node ? ENTRIES.get(node.type) : undefined);
const nodeOf = (graph: EffectGraphV1, id: string) => graph.nodes.find((node) => node.id === id);

/** 流れの出口。分かれ道では「はい」のほう */
function flowOut(node: EffectNode | undefined): string | undefined {
  return entryOf(node)?.outputs.find((port) => port.type === "flow")?.name;
}
const hasInput = (node: EffectNode | undefined, name: string) =>
  Boolean(entryOf(node)?.inputs.some((port) => port.name === name));

export function isFlowEdge(graph: EffectGraphV1, edge: EffectEdge): boolean {
  const outputs = entryOf(nodeOf(graph, edge.from))?.outputs;
  return outputs?.find((port) => port.name === edge.fromPort)?.type === "flow";
}

function freshId(graph: EffectGraphV1, type: NodeType): string {
  const prefix = type.split(".").pop() ?? "node";
  let count = 1;
  while (graph.nodes.some((node) => node.id === `${prefix}_${count}`)) count += 1;
  return `${prefix}_${count}`;
}

/** ほかの部品と重ならないところまで、下へずらす */
function freeSpot(graph: EffectGraphV1, wanted: Position): Position {
  const spot = { x: Math.round(wanted.x), y: Math.round(wanted.y) };
  const taken = () =>
    graph.nodes.some(
      ({ position }) =>
        position &&
        Math.abs(position.x - spot.x) < ROOM.x &&
        Math.abs(position.y - spot.y) < ROOM.y,
    );
  while (taken()) spot.y += 30;
  return spot;
}

function place(
  graph: EffectGraphV1,
  type: NodeType,
  params: Record<string, unknown> | undefined,
  position: Position,
): EffectNode {
  const node = {
    id: freshId(graph, type),
    type,
    position: freeSpot(graph, position),
    params: { ...structuredClone(ENTRIES.get(type)?.defaultParams ?? {}), ...params },
  } as EffectNode;
  graph.nodes.push(node);
  return node;
}

function connect(graph: EffectGraphV1, from: string, fromPort: string, to: string, toPort: string) {
  const id = `e_${from}_${fromPort}_${to}_${toPort}`;
  if (graph.edges.some((edge) => edge.id === id)) return;
  graph.edges.push({ id, from, fromPort, to, toPort });
}

/** カードの説明の長さの上限。自動で書き足すときも、これを超えない */
export const MAX_DESCRIPTION = 400;

function addSentence(text: string, sentence: string): string {
  const next = `${text}${sentence}`;
  return next.length > MAX_DESCRIPTION ? text : next;
}

const GUARDS: ReadonlySet<NodeType> = new Set([
  "action.mitigate",
  "action.reflect",
  "action.negate",
]);

/** 受けた人が損をする部品か */
function isHarmful(node: EffectNode): boolean {
  switch (node.type) {
    case "action.deal_damage":
    case "action.instant_defeat":
    case "action.discard":
      return true;
    case "action.resource":
      return node.params.amount < 0;
    case "status.apply":
      return !isBlessing(node.params.statusId);
    default:
      return false;
  }
}

/** 新しい部品を、線の途中に割り込ませる */
function splice(graph: EffectGraphV1, edge: EffectEdge, node: EffectNode) {
  graph.edges = graph.edges.filter((one) => one !== edge);
  connect(graph, edge.from, edge.fromPort, node.id, "flow");
  const out = flowOut(node);
  if (out) connect(graph, node.id, out, edge.to, edge.toPort);
}

/** 割り込まれた部品を、新しい部品の先へ、もとの間隔で置き直す */
function pushAfter(graph: EffectGraphV1, pushed: EffectNode, before: EffectNode, node: EffectNode) {
  if (!pushed.position || !before.position || !node.position) return;
  const others = { ...graph, nodes: graph.nodes.filter((one) => one !== pushed) };
  const position = freeSpot(others, {
    x: node.position.x + pushed.position.x - before.position.x,
    y: node.position.y + pushed.position.y - before.position.y,
  });
  graph.nodes = graph.nodes.map((one) => (one === pushed ? { ...one, position } : one));
}

/** 流れの終わりにつなぐ。最後が演出なら、その手前に入れる */
function appendToFlow(graph: EffectGraphV1, node: EffectNode, category: Draft["category"]) {
  // 防具が働くのは、攻撃されたときだけ
  const event =
    category === "armor" || GUARDS.has(node.type) ? "defense.resolve" : "action.declared";
  const isStart = (one: EffectNode) =>
    one.type === "trigger.on_event" && one.params.event === event;
  let last =
    graph.nodes.find(isStart) ??
    place(graph, "trigger.on_event", { event }, { x: 0, y: (node.position?.y ?? 0) - ROOM.y });
  const seen = new Set([last.id]);
  while (true) {
    const port = flowOut(last);
    const edge = graph.edges.find((one) => one.from === last.id && one.fromPort === port);
    const next = edge && nodeOf(graph, edge.to);
    if (!edge || !next || seen.has(next.id)) {
      if (port) connect(graph, last.id, port, node.id, "flow");
      return;
    }
    if (next.type === "vfx.emit") {
      splice(graph, edge, node);
      pushAfter(graph, next, last, node);
      return;
    }
    seen.add(next.id);
    last = next;
  }
}

/** だれに効くかの部品をつなぐ。同じ対象がもうあれば、それを使う */
function aimAt(graph: EffectGraphV1, node: EffectNode, mode: TargetSelectMode) {
  const aim =
    graph.nodes.find((one) => one.type === "target.select" && one.params.mode === mode) ??
    place(
      graph,
      "target.select",
      { mode },
      { x: (node.position?.x ?? 0) - ROOM.x - 20, y: (node.position?.y ?? 0) + ROOM.y / 2 },
    );
  connect(graph, aim.id, "target", node.id, "target");
}

const editable = (graph: EffectGraphV1): EffectGraphV1 => ({
  ...graph,
  nodes: [...graph.nodes],
  edges: [...graph.edges],
});

/** どこにつなぐか。書かなければ、流れの終わりにつなぐ */
export interface Junction {
  /** 引き出した線の根元 */
  from?: { nodeId: string; port: string };
  /** 割り込む線 */
  edgeId?: string;
}

export function insertPart(
  draft: Draft,
  part: Part,
  position: Position,
  { from, edgeId }: Junction = {},
): { draft: Draft; nodeId: string } {
  const graph = editable(draft.effectGraph);
  const params =
    part.type === "action.deal_damage" ? { element: draft.element, ...part.params } : part.params;
  const node = place(graph, part.type, params, position);
  const edge = graph.edges.find((one) => one.id === edgeId);
  const pulled = from && nodeOf(graph, from.nodeId);
  const pulledType = entryOf(pulled)?.outputs.find((port) => port.name === from?.port)?.type;
  const socket = entryOf(node)?.inputs.find((port) => port.type === pulledType);

  if (edge && hasInput(node, "flow")) splice(graph, edge, node);
  else if (from && socket) connect(graph, from.nodeId, from.port, node.id, socket.name);
  if (hasInput(node, "flow") && !graph.edges.some((e) => e.to === node.id && e.toPort === "flow")) {
    appendToFlow(graph, node, draft.category);
  }
  if (part.aim && !graph.edges.some((e) => e.to === node.id && e.toPort === "target")) {
    // 守るときの「選んだ相手」は自分になるので、害のあるものは攻撃した人へ向ける
    const isCounter = draft.category === "armor" && part.aim === "selected" && isHarmful(node);
    aimAt(graph, node, isCounter ? "attacker" : part.aim);
  }
  const next = { ...draft, effectGraph: graph };
  return {
    draft: { ...next, description: addSentence(draft.description, describePart(next, node)) },
    nodeId: node.id,
  };
}

/** 部品を消す。前後の流れはつなぎ直し、だれも使わなくなった対象も一緒に消す。 */
export function removePart(draft: Draft, nodeId: string): Draft {
  const graph = draft.effectGraph;
  const node = nodeOf(graph, nodeId);
  if (!node || graph.nodes.length <= 1) return draft;
  const next = editable(graph);
  next.nodes = next.nodes.filter((one) => one.id !== nodeId);
  next.edges = next.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId);
  const out = graph.edges.find((edge) => edge.from === nodeId && edge.fromPort === flowOut(node));
  if (out) {
    for (const edge of graph.edges) {
      if (edge.to !== nodeId || edge.toPort !== "flow" || edge.from === out.to) continue;
      connect(next, edge.from, edge.fromPort, out.to, out.toPort);
    }
  }
  const aims = new Set(graph.edges.filter((e) => e.to === nodeId).map((e) => e.from));
  next.nodes = next.nodes.filter(
    (one) =>
      one.type !== "target.select" ||
      !aims.has(one.id) ||
      next.edges.some((edge) => edge.from === one.id),
  );
  return {
    ...draft,
    effectGraph: next,
    description: swapSentence(draft.description, describePart(draft, node), ""),
  };
}

export function removeWire(draft: Draft, edgeId: string): Draft {
  const { effectGraph } = draft;
  return {
    ...draft,
    effectGraph: { ...effectGraph, edges: effectGraph.edges.filter((edge) => edge.id !== edgeId) },
  };
}

/** 同じ部品をもう 1 つ、すぐあとの流れに置く。 */
export function duplicatePart(draft: Draft, nodeId: string): { draft: Draft; nodeId: string } {
  const node = nodeOf(draft.effectGraph, nodeId);
  if (!node) return { draft, nodeId };
  const graph = editable(draft.effectGraph);
  const { x = 0, y = 0 } = node.position ?? {};
  const copy = place(graph, node.type, structuredClone(node.params), { x: x + 30, y: y + ROOM.y });
  const port = flowOut(node);
  const after = port && graph.edges.find((e) => e.from === nodeId && e.fromPort === port);
  if (after && hasInput(copy, "flow")) splice(graph, after, copy);
  else if (port && hasInput(copy, "flow")) connect(graph, nodeId, port, copy.id, "flow");
  for (const edge of draft.effectGraph.edges) {
    if (edge.to === nodeId && edge.toPort !== "flow") {
      connect(graph, edge.from, edge.fromPort, copy.id, edge.toPort);
    }
  }
  const next = { ...draft, effectGraph: graph };
  return {
    draft: { ...next, description: addSentence(draft.description, describePart(next, copy)) },
    nodeId: copy.id,
  };
}

/** カードの種類を変える。重ねられるかどうかで変わる説明文も、合わせて直す。 */
export function changeCategory(draft: Draft, category: Draft["category"]): Draft {
  const next = { ...draft, category };
  for (const node of draft.effectGraph.nodes) {
    const [was, now] = [describePart(draft, node), describePart(next, node)];
    next.description = swapSentence(next.description, was, now);
  }
  return next;
}

/** 部品の中身を差し替える。説明文の、その部品のことを書いたところも直す。 */
export function updatePart(draft: Draft, node: EffectNode): Draft {
  const { effectGraph: graph } = draft;
  const before = nodeOf(graph, node.id);
  if (!before) return draft;
  const effectGraph = {
    ...graph,
    nodes: graph.nodes.map((one) => (one.id === node.id ? node : one)),
  };
  // 対象を変えたときは、その対象を使う効果の文が変わる
  const touched = [
    node.id,
    ...graph.edges.filter((edge) => edge.from === node.id).map((edge) => edge.to),
  ];
  let { description } = draft;
  for (const id of touched) {
    const [was, now] = [nodeOf(graph, id), nodeOf(effectGraph, id)];
    if (!was || !now) continue;
    description = swapSentence(
      description,
      describePart(draft, was),
      describePart({ ...draft, effectGraph }, now),
    );
  }
  // 自分の言葉で書いた文でも、数字だけは合わせる
  if (description === draft.description) {
    const knobs = effectKnobs(draft);
    const nextKnobs = effectKnobs({ effectGraph });
    const changed = knobs.flatMap((knob) => {
      const next = nextKnobs.find((k) => k.nodeId === knob.nodeId && k.param === knob.param);
      return next && next.value !== knob.value ? [{ knob, value: next.value }] : [];
    });
    const [only] = changed;
    if (only) description = syncDescription(description, knobs, only.knob, only.value);
  }
  return { ...draft, effectGraph, description };
}

function swapSentence(text: string, from: string, to: string): string {
  if (!from || from === to) return text;
  const at = text.lastIndexOf(from);
  if (at < 0) return text;
  const next = text.slice(0, at) + to + text.slice(at + from.length);
  return next.length > Math.max(MAX_DESCRIPTION, text.length) ? text : next;
}

const percent = (rate: number) => `${Math.round(rate * 100)}%`;
const ofElement = (element: Element) =>
  element === "none" ? "" : `${ELEMENT_META[element].label}の`;
const WHOSE: Partial<Record<TargetSelectMode, string>> = {
  self: "自分の",
  attacker: "攻撃した人の",
  all_enemies: "敵全員の",
  all_alive: "全員の",
  random_enemy: "敵のだれかの",
};

/** 部品 1 つがすることを、カードの説明文と同じ調子の 1 文にする。流れを組むだけの部品は空。 */
export function describePart(
  { effectGraph: graph, category }: Pick<Draft, "effectGraph" | "category">,
  node: EffectNode,
): string {
  const wire = graph.edges.find((edge) => edge.to === node.id && edge.toPort === "target");
  const aim = wire && nodeOf(graph, wire.from);
  const mode = aim?.type === "target.select" ? aim.params.mode : "selected";
  const whose = WHOSE[mode] ?? "";
  switch (node.type) {
    case "action.deal_damage": {
      const { amount, element, kind, plus, selfDamage, hitRate = 1 } = node.params;
      const size = kind === "percent" ? `HPの${percent(amount)}の` : `${amount}`;
      const of = ofElement(element);
      if (selfDamage || mode === "self") return `自分も${size}ダメージを受ける。`;
      if (plus && category === "weapon") {
        return `武器に重ねると、${of}${size}ダメージ${of ? "が" : ""}増える。`;
      }
      const chance = hitRate < 1 ? `${percent(hitRate)}で当たる。` : "";
      if (mode === "all_enemies") return `全員に${of}${size}ダメージ。${chance}`;
      return `${of}${size}ダメージを与える。${chance}`;
    }
    case "action.heal": {
      const { amount, kind } = node.params;
      return `${whose}HPが${kind === "percent" ? percent(amount) : amount}回復する。`;
    }
    case "action.resource": {
      const { resource, amount } = node.params;
      const name = { mp: "MP", gold: "¥", max_hp: "最大HP" }[resource];
      return `${whose}${name}が${Math.abs(amount)}${amount < 0 ? "減る" : "増える"}。`;
    }
    case "action.draw":
      return `カードを${node.params.count}枚授かる。`;
    case "action.discard":
      return `${whose || "相手の"}手札を${node.params.count}枚失わせる。`;
    case "action.mitigate": {
      const { amount, ratio } = node.params;
      return `ダメージを${[amount, ratio && percent(ratio)].filter(Boolean).join("と")}減らす。`;
    }
    case "action.reflect":
      return node.params.to === "random"
        ? "攻撃を、ほかのだれかへ弾く。"
        : "攻撃を、攻撃した人へはね返す。";
    case "action.negate": {
      const { chance = 1 } = node.params;
      return `攻撃を、${chance < 1 ? `${percent(chance)}で` : ""}打ち消す。`;
    }
    case "action.instant_defeat":
      return "相手を倒す。";
    case "status.apply": {
      const { label } = getStatusMeta(node.params.statusId);
      if (isBlessing(node.params.statusId)) return `${label}の加護がつく。`;
      return `${whose.replace(/の$/, "") || "相手"}に${label}をつける。`;
    }
    case "status.remove":
      return node.params.mode === "all_negative"
        ? `${whose}病と災いが、すべて治る。`
        : `${whose}${getStatusMeta(node.params.statusId).label}が治る。`;
    default:
      return "";
  }
}
