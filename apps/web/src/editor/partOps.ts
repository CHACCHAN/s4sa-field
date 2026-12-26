import {
  aimOf,
  type BalanceFix,
  chancesOf,
  countersIn,
  DEFAULT_GUARD,
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  type Element,
  type EventHook,
  flowInto,
  inferCardMechanics,
  isBlessing,
  isForAll,
  isGuard,
  isHarmful,
  NODE_CATALOG,
  type NodeCatalogEntry,
  type NodeType,
  readReach,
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
/** カードが何をするかを読み取るのに要るところ */
type Effect = Pick<Draft, "effectGraph" | "category">;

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
  const isSame = (edge: EffectEdge) =>
    edge.from === from && edge.fromPort === fromPort && edge.to === to && edge.toPort === toPort;
  if (graph.edges.some(isSame)) return;
  graph.edges.push({ id: `e_${from}_${fromPort}_${to}_${toPort}`, from, fromPort, to, toPort });
}

/** カードの説明の長さの上限。自動で書き足すときも、これを超えない */
export const MAX_DESCRIPTION = 400;

function addSentence(text: string, sentence: string): string {
  const next = `${text}${sentence}`;
  return next.length > MAX_DESCRIPTION ? text : next;
}

/** だれかに働く部品か。だれのことを調べるかの部品は含めない */
const isAimed = (node: EffectNode) =>
  hasInput(node, "target") && entryOf(node)?.category !== "condition";

/** 新しい部品を、線の途中に割り込ませる */
function splice(graph: EffectGraphV1, edge: EffectEdge, node: EffectNode) {
  graph.edges = graph.edges.filter((one) => one !== edge);
  connect(graph, edge.from, edge.fromPort, node.id, "flow");
  const out = flowOut(node);
  if (out) connect(graph, node.id, out, edge.to, edge.toPort);
}

/** 次の部品へ進む線。枝分かれしているときは、いつも起こるほうを選ぶ */
function wayOn(graph: EffectGraphV1, node: EffectNode): EffectEdge | undefined {
  const port = flowOut(node);
  const ways = graph.edges.filter((edge) => edge.from === node.id && edge.fromPort === port);
  const isSure = ({ to }: EffectEdge) => entryOf(nodeOf(graph, to))?.category !== "condition";
  return ways.find(isSure) ?? ways[0];
}

/** 部品を流れから抜き、前の部品を次の部品へつなぎ直す。抜いた部品に入っていた線を返す */
function bypass(graph: EffectGraphV1, node: EffectNode): EffectEdge[] {
  const out = flowOut(node);
  const before = graph.edges.filter(({ to, toPort }) => to === node.id && toPort === "flow");
  const after = graph.edges.filter(({ from, fromPort }) => from === node.id && fromPort === out);
  graph.edges = graph.edges.filter((edge) => !before.includes(edge) && !after.includes(edge));
  for (const { from, fromPort } of before) {
    for (const { to, toPort } of after) if (from !== to) connect(graph, from, fromPort, to, toPort);
  }
  return before;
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
  const event = category === "armor" || isGuard(node) ? "defense.resolve" : "action.declared";
  let last =
    graph.nodes.find((one) => isStartOf(one, event)) ??
    place(graph, "trigger.on_event", { event }, { x: 0, y: (node.position?.y ?? 0) - ROOM.y });
  const seen = new Set([last.id]);
  while (true) {
    const port = flowOut(last);
    const edge = wayOn(graph, last);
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

/** 部品を、同じ相手に向ける。その対象がもうあれば、それを使う */
function aimAt(graph: EffectGraphV1, nodes: readonly EffectNode[], mode: TargetSelectMode) {
  const [first] = nodes;
  if (!first) return;
  const ids = new Set(nodes.map(({ id }) => id));
  const isOld = (edge: EffectEdge) => ids.has(edge.to) && edge.toPort === "target";
  const old = new Set(graph.edges.filter(isOld).map((edge) => edge.from));
  const known = graph.nodes.find((one) => one.type === "target.select" && one.params.mode === mode);
  // つないだ部品がみな向きを変える対象は、置き直さずに書き換える
  const turned = graph.nodes.find(
    (one) => old.has(one.id) && graph.edges.every((edge) => edge.from !== one.id || isOld(edge)),
  );
  let aimId = known?.id ?? turned?.id;
  if (!known && turned) {
    const aim = { ...turned, params: { mode } } as EffectNode;
    graph.nodes = graph.nodes.map((one) => (one === turned ? aim : one));
  }
  graph.edges = graph.edges.filter((edge) => !isOld(edge) || edge.from === aimId);
  const { x = 0, y = 0 } = first.position ?? {};
  aimId ??= place(graph, "target.select", { mode }, { x: x - ROOM.x - 20, y: y + ROOM.y / 2 }).id;
  for (const id of ids) connect(graph, aimId, "target", id, "target");
  dropIdle(graph, old);
}

/** 自分の番に使ったとき、自分のほかのだれかに向ける部品。防具には無い */
function partsOnTurn({ effectGraph: graph, category }: Effect): EffectNode[] {
  if (category === "armor") return [];
  const counters = countersIn(graph);
  return graph.nodes.filter(
    (node) => isAimed(node) && !counters.has(node.id) && aimOf(graph, node) !== "self",
  );
}

/** 自分の番に、自分のほかのだれかに害をあたえるカードか */
const isHostile = (effect: Effect) => partsOnTurn(effect).some(isHarmful);

/** 自分の番に、相手を攻める部品。反動や反撃は含めない */
export const attacksOf = (effect: Effect) =>
  partsOnTurn(effect).filter(
    ({ type }) => type === "action.deal_damage" || type === "action.instant_defeat",
  );
const strikesOf = (effect: Effect) =>
  attacksOf(effect).filter((node) => node.type === "action.deal_damage");

/**
 * その部品の攻撃を、ほかの武器に重ねられるか。重ねようのない部品は null。
 * 対戦ではカードごとに決まるので、1つでも重ねられるなら、そのカードの攻撃はまとめて重なる。
 */
export function stackingOf(effect: Effect, { id }: EffectNode): boolean | null {
  const { isPlus, targetScope } = inferCardMechanics(effect.effectGraph, effect.category);
  const canStack = effect.category === "weapon" && targetScope !== "aoe";
  return canStack && strikesOf(effect).some((strike) => strike.id === id) ? isPlus : null;
}

/** カードの攻撃を、まとめて重ねられるようにする。または、重ねられなくする */
export function setStacking(draft: Draft, on: boolean): Draft {
  const { effectGraph: graph } = draft;
  const strikes = strikesOf(draft);
  const nodes = graph.nodes.map((node): EffectNode => {
    if (node.type !== "action.deal_damage") return node;
    const plus = (on && strikes.includes(node)) || undefined;
    return { ...node, params: { ...node.params, plus } };
  });
  return retold(draft, { ...draft, effectGraph: { ...graph, nodes } });
}

/** カードの攻撃を、まとめて全員に当たるようにする。攻撃といっしょに届く効果も、全員に向ける */
function aimAtAll(draft: Draft): Draft {
  const graph = editable(draft.effectGraph);
  const reachOf = readReach(graph, draft.category);
  const chosen = partsOnTurn(draft).filter((node) => reachOf(node) === "selected");
  aimAt(graph, chosen, "all_enemies");
  return retold(draft, { ...draft, effectGraph: graph });
}

/** 「選んだ相手」に効く部品を、そのカードではだれに向けるか。標準カードと同じ決まりにする */
function aimFor(
  graph: EffectGraphV1,
  node: EffectNode,
  category: Draft["category"],
): TargetSelectMode {
  const isDefending = category === "armor" || countersIn(graph).has(node.id);
  // 防ぐときに、選んだ相手はいない
  if (isHarmful(node)) return isDefending ? "attacker" : "selected";
  // 攻めるカードの良い効果や、防ぐときの良い効果は、使った人のもの
  const isGift =
    !isDefending && category !== "weapon" && !isHostile({ effectGraph: graph, category });
  return isGift ? "selected" : "self";
}

/** 全員に届く部品を、ひとりだけに向ける */
function aimAtOne(draft: Draft): Draft {
  const graph = editable(draft.effectGraph);
  const wide = graph.nodes.filter((node) => isForAll(aimOf(graph, node)));
  if (wide.length === 0) return draft;
  const aims = new Map(wide.map((node) => [node, aimFor(graph, node, draft.category)]));
  for (const aim of new Set(aims.values())) {
    aimAt(
      graph,
      wide.filter((node) => aims.get(node) === aim),
      aim,
    );
  }
  return retold(draft, { ...draft, effectGraph: graph });
}

/** 部品を足して変わったカードの狙いに、「選んだ相手」に向けた部品をそろえる */
function alignAims(before: Draft, graph: EffectGraphV1) {
  const after = { effectGraph: graph, category: before.category };
  const chosen = () => partsOnTurn(after).filter((node) => aimOf(graph, node) === "selected");
  // 攻めるカードになったら、良い効果は使った人のものにする
  if (!isHostile(before) && isHostile(after)) {
    const gifts = chosen().filter((node) => !isHarmful(node));
    aimAt(graph, gifts, "self");
  }
  // 自分の番の狙いはカードごとに1つなので、全員を狙う部品があれば、どれも全員に効く
  const toAll = partsOnTurn(after)
    .map((node) => aimOf(graph, node))
    .find(isForAll);
  if (toAll) aimAt(graph, chosen(), toAll);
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

/** そこに足した部品は、攻撃を防ぐときに働くか */
export function isGuarding({ effectGraph, category }: Effect, { from, edgeId }: Junction = {}) {
  const wire = effectGraph.edges.find((edge) => edgeId !== undefined && edge.id === edgeId);
  const root = from?.nodeId ?? wire?.from;
  return category === "armor" || (root !== undefined && countersIn(effectGraph).has(root));
}

/** 攻撃を、ほかの武器に重ねられるようにする部品か */
export const isStacking = (part: Part) => part.params?.plus === true;
/** 攻撃を、全員に当たるようにする部品か */
export const isSweeping = (part: Part) =>
  part.type === "action.deal_damage" && part.aim === "all_enemies";

/** 「重ねる」や「全員を攻撃」で、新しいダメージは足さずに、いまの攻撃の当たり方だけを変える */
function reshape(draft: Draft, part: Part): { draft: Draft; nodeId: string } | null {
  const attacks = isStacking(part) ? strikesOf(draft) : isSweeping(part) ? attacksOf(draft) : [];
  const [first] = attacks;
  if (!first) return null;
  const next = isStacking(part) ? setStacking(draft, true) : aimAtAll(draft);
  const wordingsOf = readWordings(next);
  const description = attacks
    .map(wordingsOf)
    .filter(({ wordings }) => wordings.every(({ text }) => placeOf(next.description, text) < 0))
    .reduce(
      (text, { wordings: [first] }) => addSentence(text, first?.text ?? ""),
      next.description,
    );
  return { draft: { ...next, description }, nodeId: first.id };
}

export function insertPart(
  draft: Draft,
  part: Part,
  position: Position,
  junction: Junction = {},
): { draft: Draft; nodeId: string } {
  const reshaped = isGuarding(draft, junction) ? null : reshape(draft, part);
  if (reshaped) return reshaped;
  const { from, edgeId } = junction;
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
    aimAt(graph, [node], part.aim === "selected" ? aimFor(graph, node, draft.category) : part.aim);
  }
  // 防ぐときに調べるのは、攻撃した人のこと
  if (
    node.type === "cond.has_status" &&
    (draft.category === "armor" || countersIn(graph).has(node.id))
  ) {
    node.params.target = "attacker";
  }
  alignAims(draft, graph);
  const added = { ...draft, effectGraph: graph };
  // 重ねられるカードに足した攻撃は、いっしょに重なる
  const isStacked = (one: EffectNode) => one.type === "action.deal_damage" && one.params.plus;
  if (
    node.type === "action.deal_damage" &&
    strikesOf(added).includes(node) &&
    strikesOf(draft).some(isStacked)
  ) {
    node.params.plus = true;
  }
  const next = retold(draft, added);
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
  bypass(next, node);
  next.nodes = next.nodes.filter((one) => one.id !== nodeId);
  next.edges = next.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId);
  dropIdle(next, new Set(graph.edges.filter((e) => e.to === nodeId).map((e) => e.from)));
  return retold(draft, { ...draft, effectGraph: next });
}

/** 効果の図を差し替える。つなぎ方で変わる狙いなどは、説明文にも合わせる */
export function rewire(draft: Draft, effectGraph: EffectGraphV1): Draft {
  return retold(draft, { ...draft, effectGraph });
}

export function removeWire(draft: Draft, edgeId: string): Draft {
  const { effectGraph } = draft;
  const edges = effectGraph.edges.filter((edge) => edge.id !== edgeId);
  return rewire(draft, { ...effectGraph, edges });
}

/** 同じ部品をもう 1 つ、すぐあとの流れに置く。 */
export function duplicatePart(draft: Draft, nodeId: string): { draft: Draft; nodeId: string } {
  const node = nodeOf(draft.effectGraph, nodeId);
  if (!node) return { draft, nodeId };
  const graph = editable(draft.effectGraph);
  const { x = 0, y = 0 } = node.position ?? {};
  const copy = place(graph, node.type, structuredClone(node.params), { x: x + 30, y: y + ROOM.y });
  const port = flowOut(node);
  const after = wayOn(graph, node);
  if (after && hasInput(copy, "flow")) splice(graph, after, copy);
  else if (port && hasInput(copy, "flow")) connect(graph, nodeId, port, copy.id, "flow");
  for (const edge of draft.effectGraph.edges) {
    if (edge.to === nodeId && edge.toPort !== "flow") {
      connect(graph, edge.from, edge.fromPort, copy.id, edge.toPort);
    }
  }
  const next = retold(draft, { ...draft, effectGraph: graph });
  return {
    draft: { ...next, description: addSentence(next.description, describePart(next, copy)) },
    nodeId: copy.id,
  };
}

/** 防具として使える形に直す。効果を攻撃されたときに働かせ、守る部品が無ければ「守」を足す。 */
function intoArmor(draft: Draft): Draft {
  const graph = editable(draft.effectGraph);
  const isCounter = isHostile(draft);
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
      aimAt(graph, [node], aimFor(graph, node, "armor"));
    }
  }
  if (graph.nodes.some(isGuard) && JSON.stringify(graph) === JSON.stringify(draft.effectGraph)) {
    return { ...draft, category: "armor" };
  }
  const next = retold(draft, { ...draft, category: "armor", effectGraph: graph });
  return unplaced(addGuard(next, DEFAULT_GUARD));
}

/** 守る部品が無ければ、「守」を足す。運だめしなどに左右されないよう、流れのはじめに入れる */
function addGuard(draft: Draft, amount: number): Draft {
  if (draft.effectGraph.nodes.some(isGuard)) return draft;
  const graph = editable(draft.effectGraph);
  const guard = place(graph, "action.mitigate", { amount }, { x: 0, y: 0 });
  const start = graph.nodes.find((node) => isStartOf(node, "defense.resolve"));
  const first = graph.edges.find((edge) => edge.from === start?.id);
  if (first) splice(graph, first, guard);
  else appendToFlow(graph, guard, draft.category);
  const next = { ...draft, effectGraph: graph };
  const description = `${describePart(next, guard)}${draft.description}`;
  return unplaced(description.length > MAX_DESCRIPTION ? next : { ...next, description });
}

/** 流れの形が変わったときに、置き場所を決め直してもらう */
const unplaced = (draft: Draft): Draft => ({
  ...draft,
  effectGraph: {
    ...draft.effectGraph,
    nodes: draft.effectGraph.nodes.map((node) => ({ ...node, position: undefined })),
  },
});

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
  // 運だめしの確率は、決まった言い方の文なら、もう合っている
  const isTold = node.type === "cond.chance" && isSpelledOut(draft);
  // 自分の言葉で書いた文でも、数字だけは合わせる
  if (description === draft.description && !isTold) {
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

/**
 * 部品の手前に運だめしを入れて、起こる確率を下げる。もうそこまで低ければ変えない。
 * 前後の部品はつなぎ直すので、これまでどおりに起こる。
 */
function putBehindLuck(draft: Draft, nodeId: string, to: number): Draft {
  const node = nodeOf(draft.effectGraph, nodeId);
  const rate = chancesOf(draft.effectGraph).get(nodeId) ?? 0;
  if (!node || Math.round(rate * 100) <= Math.round(to * 100)) return draft;
  const graph = editable(draft.effectGraph);
  const before = bypass(graph, node);
  // 画面に出る 1% きざみにする
  const probability = Math.floor((to / rate) * 100 + 1e-6) / 100;
  const luck = place(graph, "cond.chance", { probability }, { x: 0, y: 0 });
  for (const { from, fromPort } of before) connect(graph, from, fromPort, luck.id, "flow");
  connect(graph, luck.id, "true", nodeId, "flow");
  return unplaced(retold(draft, { ...draft, effectGraph: graph }));
}

/** お知らせのとおりに直す。もう直っているところは変えない */
export function applyFix(
  draft: Draft,
  { category, removes = [], isForOne, chances = [], numbers, guard }: BalanceFix,
): Draft {
  let next = category && category !== draft.category ? changeCategory(draft, category) : draft;
  if (removes.some((nodeId) => nodeOf(next.effectGraph, nodeId))) {
    next = unplaced(removes.reduce((rest, nodeId) => removePart(rest, nodeId), next));
  }
  if (isForOne) next = aimAtOne(next);
  for (const { nodeId, to } of chances) next = putBehindLuck(next, nodeId, to);
  for (const { nodeId, param, from, to } of numbers) {
    const node = nodeId === undefined ? undefined : nodeOf(next.effectGraph, nodeId);
    const owner = nodeId === undefined ? next : node?.params;
    if (!owner) continue;
    const now = Reflect.get(owner, param) ?? from;
    if (from > to ? now <= to : now >= to) continue;
    next = node
      ? updatePart(next, { ...node, params: { ...node.params, [param]: to } } as EffectNode)
      : { ...next, [param]: to };
  }
  return guard === undefined ? next : addGuard(next, guard);
}

/** どの部品のことも、決まった言い方で説明文に書いてあるか */
function isSpelledOut(draft: Draft): boolean {
  const wordingsOf = readWordings(draft);
  return draft.effectGraph.nodes.every((node) => {
    const text = wordingsOf(node).wordings[0]?.text;
    return !text || placeOf(draft.description, text) >= 0;
  });
}

/** 言葉が最後に出てくるところ。「16ダメージ」の中の「6ダメージ」や、「自分のHP」の中の「HP」は数えない */
function placeOf(text: string, words: string): number {
  // 「無属性の攻撃を、打ち消す。」のような、効く属性の書き足しは、その部品のこと
  const other = words.startsWith("攻撃を") ? /\d/ : /[\d.の]/;
  let at = text.lastIndexOf(words);
  while (at > 0 && other.test(text[at - 1] ?? "")) at = text.lastIndexOf(words, at - 1);
  return at;
}

/** 効果を変えたあとの説明文を直す。部品のことを書いた文だけを差し替え、ほかの文には触らない。 */
function retold(before: Draft, after: Draft): Draft {
  const [wasOf, nowOf] = [readWordings(before), readWordings(after)];
  let changes = before.effectGraph.nodes
    .map((node) => {
      const kept = nodeOf(after.effectGraph, node.id);
      return { was: wasOf(node), now: kept && nowOf(kept) };
    })
    .filter(({ was }) => was.wordings[0]?.text)
    // 同じ文が並ぶときは、後ろの部品から探す
    .toReversed();
  const pieces: Array<string | { now: string }> = [before.description];
  const replace = (was = "", now?: string) => {
    if (!was || now === undefined) return false;
    const nth = pieces.findLastIndex((one) => typeof one === "string" && placeOf(one, was) >= 0);
    const piece = pieces[nth];
    if (typeof piece !== "string") return false;
    const at = placeOf(piece, was);
    pieces.splice(nth, 1, piece.slice(0, at), { now }, piece.slice(at + was.length));
    return true;
  };
  const ways = Math.max(0, ...changes.map(({ was }) => was.wordings.length));
  for (let nth = 0; nth < ways; nth += 1) {
    const lengthOf = ({ was }: (typeof changes)[number]) => was.wordings[nth]?.text.length ?? 0;
    // 似た文があるときは、長い文から探す
    const found = changes
      .toSorted((a, b) => lengthOf(b) - lengthOf(a))
      .filter(({ was: { wordings }, now }) =>
        replace(wordings[nth]?.text, now ? now.wordings[nth]?.text : wordings[nth]?.rest),
      );
    changes = changes.filter((change) => !found.includes(change));
  }
  // 自分の言葉で書いた文でも、だれに効くかだけは合わせる
  const isTurned = (from: TargetSelectMode, to: TargetSelectMode) =>
    changes.some(({ was, now }) => was.mode === from && now?.mode === to);
  const recall = (text: string) =>
    isTurned("selected", "all_enemies")
      ? text.replace(/相手(?=[をにの])/g, "全員")
      : isTurned("all_enemies", "selected") || isTurned("all_alive", "selected")
        ? text.replace(/敵?全員(?=[をにの])/g, "相手")
        : text;
  const description = pieces
    .map((piece) => (typeof piece === "string" ? recall(piece) : piece.now))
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
const whomOf = (mode: TargetSelectMode) => WHOSE[mode]?.replace(/の$/, "に") ?? "";
type DamageParams = Extract<EffectNode, { type: "action.deal_damage" }>["params"];

/** 部品 1 つがすることを、カードの説明文と同じ調子の 1 文にする。流れを組むだけの部品は空。 */
export const describePart = (effect: Effect, node: EffectNode) =>
  readWordings(effect)(node).wordings[0]?.text ?? "";

interface Wording {
  text: string;
  /** 部品を消したあとに残す言葉。前後とつながっていて消せない文には無い */
  rest?: string;
}

/** それぞれの部品がだれに効き、それを説明文でどう言うか。はじめの言い方を、書き足すときに使う */
function readWordings(effect: Effect) {
  const reachOf = readReach(effect.effectGraph, effect.category);
  const { isPlus } = inferCardMechanics(effect.effectGraph, effect.category);
  const stacked = new Set(isPlus ? strikesOf(effect).map(({ id }) => id) : []);
  const luckOf = readLuck(effect.effectGraph);
  return (node: EffectNode) => {
    const mode = reachOf(node);
    const wordingsWith = (luck: string): Wording[] => {
      if (node.type === "action.deal_damage") {
        return damageWordings(node.params, mode, stacked.has(node.id), luck);
      }
      const sentence = sentenceOf(node, mode);
      return [{ text: sentence && `${luck}${sentence}`, rest: "" }];
    };
    // 運だめしのことを、自分の言葉で書いた文もある
    return { mode, wordings: [...wordingsWith(luckOf(node.id)), ...wordingsWith("")] };
  };
}

/** 運だめしの先にある部品の前置き。当たれば「20%で」、外れれば「外れると」。必ず起こるなら空 */
function readLuck(graph: EffectGraphV1) {
  const into = flowInto(graph);
  const known = new Map<string, { rate: number; isMiss: boolean }>();
  const read = (id: string): { rate: number; isMiss: boolean } => {
    const before = known.get(id);
    if (before) return before;
    // 線が輪になっていても止まるように、先に覚えておく
    known.set(id, { rate: 1, isMiss: false });
    const ways = (into.get(id) ?? []).map(({ from, fromPort }) => {
      const way = read(from);
      const node = nodeOf(graph, from);
      if (node?.type !== "cond.chance") return way;
      const isMiss = fromPort === "false";
      const { probability } = node.params;
      return { rate: way.rate * (isMiss ? 1 - probability : probability), isMiss };
    });
    const [only = { rate: 1, isMiss: false }] = ways;
    const luck =
      ways.length > 1
        ? { rate: ways.reduce((sum, { rate }) => sum + rate, 0), isMiss: false }
        : only;
    known.set(id, luck);
    return luck;
  };
  return (id: string): string => {
    const { rate, isMiss } = read(id);
    return Math.round(rate * 100) >= 100 ? "" : isMiss ? "外れると" : `${percent(rate)}で`;
  };
}

/** ダメージの言い方。当たりはずれまで、ダメージだけ、文の途中（「与え、」）、言い切り（「ダメージ。」）の順 */
function damageWordings(
  { amount, element, kind, hitRate = 1 }: DamageParams,
  mode: TargetSelectMode,
  isStacked: boolean,
  luck: string,
): Wording[] {
  const size = kind === "percent" ? `HPの${percent(amount)}の` : `${amount}`;
  const ways = (full: string, sentence: string, joined: string, closed: string): Wording[] => [
    { text: full, rest: "" },
    { text: sentence, rest: "" },
    // 続きの文にも、運だめしの前置きは要る
    { text: joined, rest: luck },
    // 「36ダメージ。」だけでは、前後とつながっているので、部品を消しても残す
    { text: closed, rest: luck ? "" : undefined },
  ];
  if (mode === "self") {
    const taken = `${luck}自分も${size}ダメージを受け`;
    return ways(`${taken}る。`, `${taken}る。`, `${taken}、`, `${luck}${size}ダメージを受ける。`);
  }
  const of = ofElement(element);
  const chance = hitRate < 1 ? `${percent(hitRate)}で当たる。` : "";
  if (isStacked) {
    const grown = `武器に重ねると、${luck}${of}${size}ダメージ${of || kind === "percent" ? "が" : ""}増え`;
    // 当たりはずれがあるのは、主になる武器だけ
    const alone = chance && `1枚で使うと、${chance}`;
    return ways(`${grown}る。${alone}`, `${grown}る。`, `${grown}、`, `${grown}る。`);
  }
  const isForAll = mode === "all_enemies" || mode === "all_alive";
  const damage = `${luck}${isForAll ? "全員に" : whomOf(mode)}${of}${size}ダメージ`;
  const sentence = isForAll ? `${damage}。` : `${damage}を与える。`;
  return ways(`${sentence}${chance}`, sentence, `${damage}を与え、`, `${damage}。`);
}

function sentenceOf(node: EffectNode, mode: TargetSelectMode): string {
  const whose = WHOSE[mode] ?? "";
  switch (node.type) {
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
      return `${mode === "all_enemies" ? "全員" : "相手"}を倒す。`;
    case "status.apply": {
      const { label } = getStatusMeta(node.params.statusId);
      if (isBlessing(node.params.statusId)) return `${label}の加護がつく。`;
      return `${whomOf(mode) || "相手に"}${label}をつける。`;
    }
    case "status.remove":
      return node.params.mode === "all_negative"
        ? `${whose}病と災いが、すべて治る。`
        : `${whose}${getStatusMeta(node.params.statusId).label}が治る。`;
    default:
      return "";
  }
}
