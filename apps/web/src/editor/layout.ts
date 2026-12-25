import type { EffectGraphV1, NodeType } from "@s4sa-field/shared";
import { getCatalogEntry } from "./flowConverter";

/** 部品の間隔。流れに沿う向きと、横に並ぶ向き */
const GAPS = { horizontal: { along: 260, across: 130 }, vertical: { along: 130, across: 235 } };

const isTrigger = (type: NodeType) => type === "trigger.on_event";

/** 流れに沿って、部品を段に分けて並べる。縦長の画面では上から下へ、横長では左から右へ。 */
export function arrange(graph: EffectGraphV1, vertical: boolean): EffectGraphV1 {
  const incoming = (id: string) => graph.edges.filter((edge) => edge.to === id);
  const outgoing = (id: string) => graph.edges.filter((edge) => edge.from === id);

  const depths = new Map<string, number>();
  const depthOf = (id: string, path: ReadonlySet<string>): number => {
    const known = depths.get(id);
    if (known !== undefined || path.has(id)) return known ?? 0;
    const below = new Set(path).add(id);
    const depth = Math.max(-1, ...incoming(id).map((edge) => depthOf(edge.from, below))) + 1;
    depths.set(id, depth);
    return depth;
  };
  for (const { id } of graph.nodes) depthOf(id, new Set());
  // 対象や計算のように流れの外にある部品は、使う部品のひとつ手前に置く
  for (const { id, type } of graph.nodes) {
    if (isTrigger(type) || incoming(id).length > 0) continue;
    const users = outgoing(id).map((edge) => depths.get(edge.to) ?? 0);
    if (users.length > 0) depths.set(id, Math.max(0, Math.min(...users) - 1));
  }

  const hasFlow = (type: NodeType) =>
    [...(getCatalogEntry(type)?.inputs ?? []), ...(getCatalogEntry(type)?.outputs ?? [])].some(
      (port) => port.type === "flow",
    );
  const steps = new Map<number, string[]>();
  for (const { id, type } of graph.nodes) {
    const depth = depths.get(id) ?? 0;
    const step = steps.get(depth) ?? [];
    // 流れの部品を、いつも同じ側にそろえる
    if (hasFlow(type)) step.unshift(id);
    else step.push(id);
    steps.set(depth, step);
  }

  // 線が交わらないように、流れの部品は、手前の部品とそろえる
  const rows = new Map<string, number>();
  const rowBefore = (id: string) => {
    const before = incoming(id).filter(({ toPort }) => toPort === "flow");
    if (before.length === 0) return undefined;
    return before.reduce((sum, { from }) => sum + (rows.get(from) ?? 0), 0) / before.length;
  };
  const last = graph.nodes.length;
  for (const [, step] of [...steps].toSorted(([a], [b]) => a - b)) {
    const wanted = new Map(step.map((id) => [id, rowBefore(id)]));
    let free = 0;
    for (const id of step.toSorted((a, b) => (wanted.get(a) ?? last) - (wanted.get(b) ?? last))) {
      const row = Math.max(free, Math.floor(wanted.get(id) ?? 0));
      rows.set(id, row);
      free = row + 1;
    }
  }

  const gap = vertical ? GAPS.vertical : GAPS.horizontal;
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      const depth = depths.get(node.id) ?? 0;
      const along = depth * gap.along;
      const across = (rows.get(node.id) ?? 0) * gap.across;
      return { ...node, position: vertical ? { x: across, y: along } : { x: along, y: across } };
    }),
  };
}

/** 台に載せる前の下ごしらえ。線に名前を付け、置き場所が無いか向きが画面と違うときは並べ直す。 */
export function prepareGraph(source: EffectGraphV1, vertical: boolean): EffectGraphV1 {
  const graph = {
    ...source,
    edges: source.edges.map((edge) =>
      edge.id ? edge : { ...edge, id: `e_${edge.from}_${edge.fromPort}_${edge.to}_${edge.toPort}` },
    ),
  };
  if (graph.nodes.some((node) => !node.position)) return arrange(graph, vertical);
  const flow = graph.nodes.filter((node) => isTrigger(node.type));
  const runs = flow.flatMap(({ id, position }) => {
    const next = graph.edges.find((edge) => edge.from === id)?.to;
    const to = graph.nodes.find((node) => node.id === next)?.position;
    return position && to
      ? [{ x: Math.abs(to.x - position.x), y: Math.abs(to.y - position.y) }]
      : [];
  });
  const [first] = runs;
  const fits = !first || (vertical ? first.y >= first.x : first.x >= first.y);
  return fits ? graph : arrange(graph, vertical);
}
