import {
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  type Element,
  type EventHook,
  inferCardMechanics,
  isBlessing,
  NODE_CATALOG,
  type NodeCatalogEntry,
  type NodeType,
  type TargetSelectMode,
} from "@s4sa-field/shared";
import { ELEMENT_META, getStatusMeta } from "../battle/labels";
import type { Part } from "./parts";
import { changeElement, effectKnobs, syncDescription } from "./quickEffects";
import type { CardEffect, EditorCardDraft } from "./types";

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
const isStartOf = (node: EffectNode, event: EventHook) =>
  node.type === "trigger.on_event" && node.params.event === event;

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

/** だれかに働く部品か。だれのことを調べるかの部品は含めない */
const isAimed = (node: EffectNode) =>
  hasInput(node, "target") && entryOf(node)?.category !== "condition";

/** だれに効くか。対象をつないでいなければ、選んだ相手に効く */
function aimOf(graph: EffectGraphV1, node: EffectNode): TargetSelectMode {
  if (node.type === "action.deal_damage" && node.params.selfDamage) return "self";
  if (node.type === "action.discard" && node.params.target === "self") return "self";
  const wire = graph.edges.find((edge) => edge.to === node.id && edge.toPort === "target");
  const aim = wire && nodeOf(graph, wire.from);
  return aim?.type === "target.select" ? aim.params.mode : "selected";
}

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
  let last =
    graph.nodes.find((one) => isStartOf(one, event)) ??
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

/** だれも使わなくなった対象を片付ける */
function dropIdle(graph: EffectGraphV1, aims: ReadonlySet<string>) {
  graph.nodes = graph.nodes.filter(
    (one) =>
      one.type !== "target.select" ||
      !aims.has(one.id) ||
      graph.edges.some((edge) => edge.from === one.id),
  );
}

/** だれに効くかの部品をつなぐ。同じ対象がもうあれば、それを使う */
function aimAt(graph: EffectGraphV1, node: EffectNode, mode: TargetSelectMode) {
  const isOld = (edge: EffectEdge) => edge.to === node.id && edge.toPort === "target";
  const old = new Set(graph.edges.filter(isOld).map((edge) => edge.from));
  graph.edges = graph.edges.filter((edge) => !isOld(edge));
  const aim =
    graph.nodes.find((one) => one.type === "target.select" && one.params.mode === mode) ??
    place(
      graph,
      "target.select",
      { mode },
      { x: (node.position?.x ?? 0) - ROOM.x - 20, y: (node.position?.y ?? 0) + ROOM.y / 2 },
    );
  connect(graph, aim.id, "target", node.id, "target");
  dropIdle(graph, old);
}

/** 自分のほかのだれかに、害をあたえるカードか */
const isHostile = (graph: EffectGraphV1) =>
  graph.nodes.some((node) => isHarmful(node) && aimOf(graph, node) !== "self");

/** 攻撃を防いだときにだけ働く部品か。流れをさかのぼって、きっかけを調べる */
function isCounter(graph: EffectGraphV1, node: EffectNode): boolean {
  const passed = new Set([node.id]);
  // 見つけた部品も、続けてさかのぼる
  for (const id of passed) {
    for (const edge of graph.edges) {
      if (edge.to === id && edge.toPort === "flow") passed.add(edge.from);
    }
  }
  const starts = graph.nodes.filter((one) => one.type === "trigger.on_event" && passed.has(one.id));
  return starts.length > 0 && starts.every((one) => isStartOf(one, "defense.resolve"));
}

/** 自分の番に、相手を攻める部品か。反動や反撃は含めない */
const isStrike = (graph: EffectGraphV1, node: EffectNode) =>
  node.type === "action.deal_damage" && aimOf(graph, node) !== "self" && !isCounter(graph, node);

export const strikesOf = (graph: EffectGraphV1) =>
  graph.nodes.filter((node) => isStrike(graph, node));

/**
 * その部品の攻撃を、ほかの武器に重ねられるか。重ねようのない部品は null。
 * 対戦ではカードごとに決まるので、1つでも重ねられるなら、そのカードの攻撃はまとめて重なる。
 */
export function stackingOf(
  { effectGraph: graph, category }: Pick<Draft, "effectGraph" | "category">,
  node: EffectNode,
): boolean | null {
  const { isPlus, targetScope } = inferCardMechanics(graph, category);
  const canStack = category === "weapon" && targetScope !== "aoe" && isStrike(graph, node);
  return canStack ? isPlus : null;
}

/** カードの攻撃を、まとめて重ねられるようにする。または、重ねられなくする */
export function setStacking(draft: Draft, on: boolean): Draft {
  const { effectGraph: graph } = draft;
  const nodes = graph.nodes.map((node): EffectNode => {
    if (node.type !== "action.deal_damage") return node;
    const plus = (on && isStrike(graph, node)) || undefined;
    return { ...node, params: { ...node.params, plus } };
  });
  return retold(draft, { ...draft, effectGraph: { ...graph, nodes } });
}

/** 「選んだ相手」に効く部品を、そのカードではだれに向けるか。標準カードと同じ決まりにする */
function aimFor(
  graph: EffectGraphV1,
  node: EffectNode,
  category: Draft["category"],
): TargetSelectMode {
  const isDefending = category === "armor" || isCounter(graph, node);
  // 防ぐときに、選んだ相手はいない
  if (isHarmful(node)) return isDefending ? "attacker" : "selected";
  // 攻めるカードの良い効果や、防ぐときの良い効果は、使った人のもの
  return isDefending || category === "weapon" || isHostile(graph) ? "self" : "selected";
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
  const strikes = strikesOf(draft.effectGraph);
  const [strike] = strikes;
  if (part.params?.plus && strike) {
    // 新しいダメージは足さず、いまの攻撃を重ねられるようにする
    const next = setStacking(draft, true);
    const untold = strikes
      .map((node) => describePart(next, node))
      .filter((sentence) => !next.description.includes(sentence));
    return {
      draft: { ...next, description: untold.reduce(addSentence, next.description) },
      nodeId: strike.id,
    };
  }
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
    aimAt(graph, node, part.aim === "selected" ? aimFor(graph, node, draft.category) : part.aim);
  }
  // 防ぐときに調べるのは、攻撃した人のこと
  if (node.type === "cond.has_status" && (draft.category === "armor" || isCounter(graph, node))) {
    node.params.target = "attacker";
  }
  // 重ねられるカードに足した攻撃は、いっしょに重なる
  const isStacked = (one: EffectNode) => one.type === "action.deal_damage" && one.params.plus;
  if (node.type === "action.deal_damage" && isStrike(graph, node) && strikes.some(isStacked)) {
    node.params.plus = true;
  }
  const next = retold(draft, { ...draft, effectGraph: graph });
  return {
    draft: { ...next, description: addSentence(next.description, describePart(next, node)) },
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
  dropIdle(next, new Set(graph.edges.filter((e) => e.to === nodeId).map((e) => e.from)));
  return retold(draft, { ...draft, effectGraph: next });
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

/** 防具として使える形に直す。効果を攻撃されたときに働かせ、守る部品が無ければ「守」を足す。 */
function intoArmor(draft: Draft): Draft {
  const graph = editable(draft.effectGraph);
  const isCounter = isHostile(graph);
  graph.nodes = graph.nodes.map((node): EffectNode => {
    if (node.type === "trigger.on_event" && node.params.event === "action.declared") {
      return { ...node, params: { event: "defense.resolve" } };
    }
    if (node.type === "cond.has_status" && (node.params.target ?? "selected") === "selected") {
      return { ...node, params: { ...node.params, target: isCounter ? "attacker" : "self" } };
    }
    return node;
  });
  for (const node of graph.nodes) {
    if (isAimed(node) && aimOf(graph, node) === "selected") {
      aimAt(graph, node, aimFor(graph, node, "armor"));
    }
  }
  const next = retold(draft, { ...draft, category: "armor", effectGraph: graph });
  if (!graph.nodes.some((node) => GUARDS.has(node.type))) {
    // 運だめしなどに左右されないよう、流れのはじめに入れる
    const guard = place(graph, "action.mitigate", undefined, { x: 0, y: 0 });
    const start = graph.nodes.find((node) => isStartOf(node, "defense.resolve"));
    const first = graph.edges.find((edge) => edge.from === start?.id);
    if (first) splice(graph, first, guard);
    else appendToFlow(graph, guard, "armor");
    const description = `${describePart(next, guard)}${next.description}`;
    if (description.length <= MAX_DESCRIPTION) next.description = description;
  }
  if (JSON.stringify(graph) === JSON.stringify(draft.effectGraph)) {
    return { ...draft, category: "armor" };
  }
  // 流れの形が変わるので、置き場所を決め直してもらう
  graph.nodes = graph.nodes.map((node) => ({ ...node, position: undefined }));
  return next;
}

const effectOf = ({ category, element, description, effectGraph }: Draft): CardEffect => ({
  category,
  element,
  description,
  effectGraph,
});

/** 置き場所のほかは同じ効果か */
function isSameEffect(a: CardEffect, b: CardEffect): boolean {
  const [one, other] = [a, b].map(({ description, effectGraph: { nodes, edges } }) =>
    JSON.stringify([description, nodes, edges], (key, value) =>
      key === "position" ? undefined : value,
    ),
  );
  return one === other;
}

/**
 * カードの種類を変える。防具に変えるときは、効果も防具として使える形に直す。
 * 直す前と後の効果を覚えておき、種類を戻せば、元の効果に戻す。
 */
export function changeCategory(draft: Draft, category: Draft["category"]): Draft {
  const { sides } = draft;
  const toArmor = category === "armor";
  const isCrossing = toArmor !== (draft.category === "armor");
  if (!isCrossing || (!toArmor && !sides)) return retold(draft, { ...draft, category });
  const left = effectOf(draft);
  let next: Draft;
  if (sides && (!toArmor || isSameEffect(sides.other, left))) {
    const known = { ...draft, ...(toArmor ? sides.armor : sides.other) };
    // 覚えている間に属性が変わっていれば、いまの属性にそろえる
    const synced = changeElement(known, draft.element);
    next = retold(synced, { ...synced, category });
  } else {
    next = intoArmor(draft);
  }
  const [armor, other] = toArmor ? [effectOf(next), left] : [left, effectOf(next)];
  return { ...next, sides: { armor, other } };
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
  let { description } = retold(draft, { ...draft, effectGraph });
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

/** 効果を変えたあとの説明文を直す。部品のことを書いた文だけを差し替え、ほかの文には触らない。 */
function retold(before: Draft, after: Draft): Draft {
  const changes = before.effectGraph.nodes
    .map((node) => {
      const kept = nodeOf(after.effectGraph, node.id);
      return { was: describePart(before, node), now: kept ? describePart(after, kept) : "" };
    })
    .filter(({ was }) => was)
    // 同じ文が並ぶときは後ろの部品から、似た文があるときは長い文から探す
    .toReversed()
    .toSorted((a, b) => b.was.length - a.was.length);
  const pieces: Array<string | { now: string }> = [before.description];
  for (const { was, now } of changes) {
    const at = pieces.findLastIndex((piece) => typeof piece === "string" && piece.includes(was));
    const piece = pieces[at];
    if (typeof piece !== "string") continue;
    const from = piece.lastIndexOf(was);
    pieces.splice(at, 1, piece.slice(0, from), { now }, piece.slice(from + was.length));
  }
  const description = pieces
    .map((piece) => (typeof piece === "string" ? piece : piece.now))
    .join("");
  const limit = Math.max(MAX_DESCRIPTION, before.description.length);
  return { ...after, description: description.length > limit ? before.description : description };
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
  const mode = aimOf(graph, node);
  const whose = WHOSE[mode] ?? "";
  switch (node.type) {
    case "action.deal_damage": {
      const { amount, element, kind, hitRate = 1 } = node.params;
      const size = kind === "percent" ? `HPの${percent(amount)}の` : `${amount}`;
      const of = ofElement(element);
      if (mode === "self") return `自分も${size}ダメージを受ける。`;
      const chance = hitRate < 1 ? `${percent(hitRate)}で当たる。` : "";
      if (stackingOf({ effectGraph: graph, category }, node)) {
        const grows = `${of}${size}ダメージ${of || kind === "percent" ? "が" : ""}増える。`;
        // 当たりはずれがあるのは、主になる武器だけ
        return `武器に重ねると、${grows}${chance && `1枚で使うと、${chance}`}`;
      }
      if (mode === "all_enemies") return `全員に${of}${size}ダメージ。${chance}`;
      const whom = mode === "attacker" ? "攻撃した人に" : "";
      return `${whom}${of}${size}ダメージを与える。${chance}`;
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
