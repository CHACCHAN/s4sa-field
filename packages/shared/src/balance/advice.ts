import { isGuard } from "../catalog/mechanics";
import { canUseOnTurn } from "../engine/rules";
import { currentStatusId, DEFAULT_BLESSING_TURNS, isBlessing } from "../engine/statuses";
import { DEFAULT_GUARD, type EffectGraphV1, type EffectNode, NODE_CATALOG } from "../ir";
import { OFFICIAL_STATUSES } from "../presets/statuses";
import type { CardCategory } from "../types";
import {
  type BalanceConfig,
  type BalanceFix,
  type BalanceViolation,
  chancesOf,
  costsOf,
  flowInto,
  hpCapOf,
  type Strength,
} from ".";

/*
 * 作れないカードや、だれも使えないカードの直し方を、画面と同じ呼び名の 1 文にする。
 * どれも、直したあとの強さを測り直して、1 回で済むところを探したもの。
 */

/** 部品の並びを点数にする。つなぎ方は変えずに、変えたところだけを渡す */
type Measure = (
  nodes: readonly EffectNode[],
  change?: {
    /** 起こる確率 */
    chances?: ReadonlyMap<string, number>;
    /** 全員に届く効果を、ひとりだけに向けるか */
    isForOne?: boolean;
  },
) => Strength;

export interface Card {
  graph: EffectGraphV1;
  /** 流れの順に並べた部品 */
  nodes: readonly EffectNode[];
  category: CardCategory;
  costMp?: number;
  drawWeight?: number;
  measure: Measure;
  /** つなぎ方を変えたときの、点数のつけ方 */
  measureIn: (graph: EffectGraphV1) => Measure;
}

type IsFine = (strength: Strength) => boolean;
type Numbers = BalanceFix["numbers"];

const TOO_STRONG = "強すぎます。";
const FOR_DEFEAT = "即死を使うには、";

/** 文の途中での言い方と、終わりでの言い方 */
const VERBS = {
  足し: "足す",
  外し: "外す",
  にし: "にする",
  下げ: "下げる",
  上げ: "上げる",
} as const;
/** 直すためにすること。「ダメージを20まで」と「下げ」 */
type Act = readonly [what: string, verb: keyof typeof VERBS];

/** 「MPを8まで上げ、引きやすさを10まで下げる」 */
const actionOf = (acts: readonly Act[]) =>
  acts.map(([what, verb], i) => what + (i < acts.length - 1 ? verb : VERBS[verb])).join("、");
/** 「MPを8まで上げ、引きやすさを10まで下げてください。」 */
const requestOf = (acts: readonly Act[]) =>
  `${acts.map(([what, verb]) => what + verb).join("、")}てください。`;

/** 下げればカードが弱くなる数 */
interface Dial {
  nodeId: string;
  param: string;
  name: string;
  /** 部品に書いてある数 */
  value: number;
  /** 画面に出る大きさ。割合は百分率、減る量は正の数にする */
  size: number;
  unit: string;
  /** 部品に書いてある 1 が、画面ではいくつか */
  scale: number;
  /** HP を動かす量か。1 つの効果で動かせる大きさに上限がある */
  isHp: boolean;
}

const RESOURCE_NAMES = { mp: "MP", gold: "¥", max_hp: "最大HP" } as const;

/** 部品の、画面での呼び名 */
function nameOf(node: EffectNode): string {
  if (node.type === "status.apply") {
    const id = currentStatusId(node.params.statusId);
    return OFFICIAL_STATUSES.find((status) => status.id === id)?.name ?? id;
  }
  if (node.type === "action.reflect") return node.params.to === "random" ? "弾く" : "はね返す";
  return NODE_CATALOG.find((entry) => entry.type === node.type)?.label ?? node.type;
}

function dialsOf(node: EffectNode): Dial[] {
  const dial = (param: string, name: string, value = 0, unit = "", isHp = false): Dial => {
    const scale = (unit === "%" ? 100 : 1) * (value < 0 ? -1 : 1);
    // 0.56 を 100 倍すると、56 よりわずかに大きくなる
    const size = Math.round(value * scale * 100) / 100;
    return { nodeId: node.id, param, name, value, size, unit, scale, isHp };
  };
  switch (node.type) {
    case "action.deal_damage":
    case "action.heal": {
      const { amount, kind } = node.params;
      const name = nameOf(node);
      return kind === "percent"
        ? [dial("amount", `${name}の割合`, amount, "%", true)]
        : [dial("amount", name, amount, "", true)];
    }
    case "action.resource": {
      const { amount, resource } = node.params;
      const name = `${RESOURCE_NAMES[resource]}の${amount < 0 ? "減る" : "増える"}量`;
      return [dial("amount", name, amount, "", resource === "max_hp")];
    }
    case "action.draw":
      return [dial("count", "授かる枚数", node.params.count, "枚")];
    case "action.discard":
      return [dial("count", "失わせる枚数", node.params.count, "枚")];
    case "action.mitigate":
      return [
        dial("amount", "守", node.params.amount),
        dial("ratio", "守の割合", node.params.ratio, "%"),
      ];
    case "action.negate":
      return [dial("chance", "打ち消す確率", node.params.chance ?? 1, "%")];
    case "status.apply": {
      const { statusId, turns = DEFAULT_BLESSING_TURNS } = node.params;
      return isBlessing(currentStatusId(statusId))
        ? [dial("turns", `${nameOf(node)}の長さ`, turns, "回")]
        : [];
    }
    default:
      return [];
  }
}

/** 数だけを差し替えた部品 */
function replaced(nodes: readonly EffectNode[], numbers: Numbers): EffectNode[] {
  const changes = new Map<string | undefined, Record<string, number>>();
  for (const { nodeId, param, to } of numbers) {
    changes.set(nodeId, { ...changes.get(nodeId), [param]: to });
  }
  return nodes.map((node) => {
    const change = changes.get(node.id);
    return change ? ({ ...node, params: { ...node.params, ...change } } as EffectNode) : node;
  });
}

const numbersOf = (dials: readonly Dial[]): Numbers =>
  dials.map(({ nodeId, param, value, size, scale }) => ({
    nodeId,
    param,
    from: value,
    to: size / scale,
  }));
const turned = (nodes: readonly EffectNode[], dials: readonly Dial[]) =>
  replaced(nodes, numbersOf(dials));

/** 押すところに名前を挙げるのは、この数まで。多いときは、いくつ変わるかだけを言う */
const MAX_NAMED = 2;

/** 「ダメージを12まで、HP回復を13まで」。most より多ければ「数を6か所」と縮める */
function wantsOf(lowered: readonly Dial[], most = Number.POSITIVE_INFINITY): string {
  const wants = new Set(lowered.map(({ name, size, unit }) => `${name}を${size}${unit}まで`));
  return wants.size > most ? `数を${lowered.length}か所` : [...wants].join("、");
}

/**
 * 強い部品から順に、頭をそろえるように数を下げる。下げるだけでは足りなければ null。
 * 文には呼び名しか出ないので、同じ呼び名の数は、弱点の反動なども含めて、みんな同じところまで下げる。
 */
function lowerNumbers(
  nodes: readonly EffectNode[],
  measure: Measure,
  config: BalanceConfig,
  isFine: IsFine,
): Dial[] | null {
  const powerOf = (node: EffectNode, dials: readonly Dial[] = []) =>
    measure(turned([node], dials)).positivePower;
  const dials = nodes
    .flatMap((node) =>
      dialsOf(node).map((dial) => ({
        ...dial,
        power: powerOf(node) - powerOf(node, [{ ...dial, size: 0 }]),
      })),
    )
    .toSorted((a, b) => b.power - a.power);
  const mostOf = ({ isHp, unit }: Dial) => {
    if (!isHp) return Number.POSITIVE_INFINITY;
    return unit === "%" ? config.standardHpRatioCap * 100 : hpCapOf(config);
  };
  /** どの部品も 1 つで cap 点までになるように、呼び名ごとの上限を決める */
  const limitsAt = (cap: number) => {
    const limits = new Map<string, number>();
    for (const dial of dials) {
      if (dial.power <= 0) continue;
      const size = Math.min((dial.size * cap) / dial.power, mostOf(dial));
      if (size >= dial.size) continue;
      // 端数の誤差で、ちょうどの数から 1 つ下がらないようにする
      const whole = Math.max(1, Math.floor(size + 1e-6));
      limits.set(dial.name, Math.min(whole, limits.get(dial.name) ?? whole));
    }
    return limits;
  };
  const loweredAt = (cap: number) => {
    const limits = limitsAt(cap);
    return dials.flatMap((dial) => {
      const size = limits.get(dial.name) ?? dial.size;
      return size < dial.size ? { ...dial, size } : [];
    });
  };
  const fits = (cap: number) => isFine(measure(turned(nodes, loweredAt(cap))));

  let low = 0;
  let high = (dials[0]?.power ?? 0) * 2;
  if (!fits(low)) return null;
  for (let step = 0; step < 60; step += 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }

  return loweredAt(low);
}

/** 弱め方。数を下げるだけで足りるなら、相手も部品もそのまま */
interface Weakening {
  isForOne: boolean;
  dropped: readonly EffectNode[];
  lowered: readonly Dial[];
}

/** 部品を外したあとのカード。前後の流れは、つながったままにする */
function without(card: Card, dropped: readonly EffectNode[]): Card {
  const ids = new Set(dropped.map(({ id }) => id));
  const { nodes, edges } = card.graph;
  const graph: EffectGraphV1 = {
    ...card.graph,
    nodes: nodes.map((node) =>
      ids.has(node.id) ? { id: node.id, type: "vfx.emit", params: { presetRef: "self" } } : node,
    ),
    edges: edges.filter(({ to, toPort }) => !ids.has(to) || toPort === "flow"),
  };
  const rest = card.nodes.filter(({ id }) => !ids.has(id));
  return { ...card, graph, nodes: rest, measure: card.measureIn(graph) };
}

/** 外せる部品を、数を下げきっても残る強さの順に並べる。同じ強さなら、あとから起こるほうを先にする */
function strongestFirst({ graph, nodes, category, measure }: Card): EffectNode[] {
  const powerOf = (node: EffectNode) => {
    const least = dialsOf(node).map((dial) => ({ ...dial, size: Math.min(1, dial.size) }));
    return measure(turned([node], least)).positivePower;
  };
  const strong = nodes
    .map((node) => ({ node, power: powerOf(node) }))
    .filter(({ power }) => power > 0)
    .toReversed()
    .toSorted((a, b) => b.power - a.power)
    .map(({ node }) => node);
  // 守りにしか使えないカードの、最後の守る部品は、いちばんあとに回す
  const needed = canUseOnTurn({ category, effectGraph: graph }) ? null : strong.findLast(isGuard);
  return strong.toSorted((a, b) => Number(a === needed) - Number(b === needed));
}

/**
 * なるべく数だけを下げて弱める。下げきっても強すぎるカードは、全員に届く効果をひとりだけに向け、
 * それでも足りなければ、足りるところまで強い部品から外す。
 */
function weaken(card: Card, config: BalanceConfig, isFine: IsFine): Weakening {
  const lower = (nodes: readonly EffectNode[]) => {
    const lowered = lowerNumbers(nodes, card.measure, config, isFine);
    if (lowered) return { isForOne: false, lowered };
    const measureForOne: Measure = (parts) => card.measure(parts, { isForOne: true });
    const forOne = lowerNumbers(nodes, measureForOne, config, isFine);
    return forOne && { isForOne: true, lowered: forOne };
  };
  const lowered = lower(card.nodes);
  if (lowered) return { ...lowered, dropped: [] };

  const strong = strongestFirst(card);
  let [few, enough] = [0, strong.length];
  while (few < enough) {
    const middle = Math.floor((few + enough) / 2);
    const out = new Set(strong.slice(0, middle));
    if (lower(card.nodes.filter((node) => !out.has(node)))) enough = middle;
    else few = middle + 1;
  }
  const dropped = strong.slice(0, enough);
  if (dropped.length === 0) return { isForOne: false, dropped, lowered: [] };
  // 部品を外すと、残りの部品がだれに届くかも変わることがあるので、測り直す
  const rest = weaken(without(card, dropped), config, isFine);
  return { ...rest, dropped: [...dropped, ...rest.dropped] };
}

/**
 * 「「地獄病」を2個」や「「はね返す」2個と「地獄病」を」。most より多ければ「部品を5個」と縮める。
 * 同じ呼び名の部品がほかにもあるときは、外す数も言う。
 */
function dropsOf(
  dropped: readonly EffectNode[],
  { nodes }: Card,
  most = Number.POSITIVE_INFINITY,
): string {
  const countIn = (parts: readonly EffectNode[], name: string) =>
    parts.filter((node) => nameOf(node) === name).length;
  const numberOf = (name: string) =>
    countIn(nodes, name) > 1 ? `${countIn(dropped, name)}個` : "";
  const names = [...new Set(dropped.map(nameOf))];
  const [only = ""] = names;
  if (names.length > most) return `部品を${dropped.length}個`;
  if (names.length === 1) return `「${only}」を${numberOf(only)}`;
  return `${names.map((name) => `「${name}」${numberOf(name)}`).join("と")}を`;
}

/** 弱めるためにすること。most は、名前を挙げる数の上限 */
function actsOf(card: Card, { isForOne, dropped, lowered }: Weakening, most?: number): Act[] {
  const acts: Array<Act | false> = [
    isForOne && ["相手をひとり", "にし"],
    dropped.length > 0 && [dropsOf(dropped, card, most), "外し"],
    lowered.length > 0 && [wantsOf(lowered, most), "下げ"],
  ];
  return acts.filter((act) => act !== false);
}

/** 弱めるために、カードのどこを変えるか */
const editsOf = ({ isForOne, dropped, lowered }: Weakening) => ({
  ...(dropped.length > 0 ? { removes: dropped.map(({ id }) => id) } : {}),
  ...(isForOne ? { isForOne } : {}),
  numbers: numbersOf(lowered),
});

type Luck = Extract<EffectNode, { type: "cond.chance" }>;

/** 流れをさかのぼって、いちばん近くにある運だめしを探す */
function luckBefore({ graph, nodes }: Card, start: EffectNode): Luck | undefined {
  const lucks = new Map(
    nodes.flatMap((node) => (node.type === "cond.chance" ? [[node.id, node] as const] : [])),
  );
  const into = flowInto(graph);
  const path = new Set([start.id]);
  for (const id of path) {
    const luck = lucks.get(id);
    if (luck) return luck;
    for (const { from } of into.get(id) ?? []) path.add(from);
  }
  return undefined;
}

/**
 * 即死がめったに起こらなくなるまで、運だめしの確率を変える。
 * それだけでは済まないときと、いっしょに起こるほかの効果まで起こりにくくなるときは undefined。
 */
function rarerLuck(
  { graph, nodes, measure }: Card,
  luck: Luck,
  defeat: EffectNode,
  maxChance: number,
): Numbers | undefined {
  const { probability: from } = luck.params;
  const changeTo = (to: number): Numbers => [{ nodeId: luck.id, param: "probability", from, to }];
  const chancesAt = (probability: number) =>
    chancesOf(graph, replaced(nodes, changeTo(probability)));
  const rateAt = (probability: number) => chancesAt(probability).get(defeat.id) ?? 0;
  const [never, always] = [rateAt(0), rateAt(1)];
  const limit = ((maxChance - never) / (always - never)) * 100;
  // 外れた先にあるなら、当たりやすくするほど起こりにくい。どちらも、画面に出る 1% きざみにする
  const to = (always > never ? Math.floor(limit + 1e-6) : Math.ceil(limit - 1e-6)) / 100;
  if (!(to > 0 && to < 1)) return undefined;
  const [before, after] = [chancesOf(graph, nodes), chancesAt(to)];
  const isRarer = ({ id }: EffectNode) => (before.get(id) ?? 0) - (after.get(id) ?? 0) > 1e-9;
  const isOther = ({ type }: EffectNode) => type !== defeat.type && /^(action|status)\./.test(type);
  if (nodes.some((node) => isOther(node) && isRarer(node))) return undefined;
  const defeats = nodes.filter(({ type }) => type === defeat.type);
  const { effectiveProcRate } = measure(defeats, { chances: after });
  return effectiveProcRate > maxChance ? undefined : changeTo(to);
}

const isStandard: IsFine = ({ exceptionReasons }) => exceptionReasons.length === 0;
const rareIn =
  ({ exceptionMaxProcRate }: BalanceConfig) =>
  ({ effectiveProcRate }: Strength) =>
    effectiveProcRate <= exceptionMaxProcRate;

/** 足りないMPと、高すぎる引きやすさ */
interface CostGaps {
  mp?: Numbers[number];
  weight?: Numbers[number];
}

/** 例外枠のカードとして、MPと引きやすさをいくつにするか。強さの欄の目安と、同じ数にする */
function costGaps(card: Card, strength: Strength, config: BalanceConfig): CostGaps {
  // 防具は、種類を変えると前の効果に戻ることがあるので、そのあとで測り直す
  if (card.category === "armor") return {};
  const costs = costsOf(strength, config);
  const { costMp = costs.mp, drawWeight = costs.drawWeight } = card;
  return {
    mp:
      costMp < config.exceptionMinMp ? { param: "costMp", from: costMp, to: costs.mp } : undefined,
    weight:
      drawWeight > config.exceptionMaxDrawWeight
        ? { param: "drawWeight", from: drawWeight, to: costs.drawWeight }
        : undefined,
  };
}

/** めったに決まらない奇跡として作れるように、大きすぎる数を下げ、MPと引きやすさを合わせる */
function settle(
  card: Card,
  config: BalanceConfig,
): { lowered: readonly Dial[]; gaps: CostGaps; numbers: Numbers } {
  const { nodes, measure } = card;
  const isRare = rareIn(config);
  // 即死がめったに起こらなくても、大きすぎる数がいつも決まるなら、そちらは下げる
  const dials = isRare(measure(nodes)) ? null : lowerNumbers(nodes, measure, config, isRare);
  const lowered = dials ?? [];
  const gaps = costGaps(card, measure(turned(nodes, lowered)), config);
  const numbers = [numbersOf(lowered), gaps.mp, gaps.weight].flatMap((one) => one ?? []);
  return { lowered, gaps, numbers };
}

/** 数を変えることを、「確率を20%まで下げ、MPを11まで上げ、引きやすさを10まで下げる」のようにつなぐ */
function changesOf({ mp, weight }: CostGaps, ...lowered: readonly string[]): string {
  const wants = lowered.filter(Boolean).join("、");
  const acts: Array<Act | false | undefined> = [
    wants !== "" && [wants, "下げ"],
    mp && [`MPを${mp.to}まで`, "上げ"],
    weight && [`引きやすさを${weight.to}まで`, "下げ"],
  ];
  return actionOf(acts.filter((act) => act !== false && act !== undefined));
}

/** 即死のあるカードを、めったに決まらない奇跡にする直し方。1回で済むように、残りの数も一緒に直す */
function intoMiracle(
  card: Card,
  defeats: readonly EffectNode[],
  rarer: Numbers | undefined,
  config: BalanceConfig,
): BalanceFix {
  const { graph, category } = card;
  const maxChance = config.exceptionMaxProcRate;
  const chances = rarer ? [] : defeats.map(({ id }) => ({ nodeId: id, to: maxChance }));
  const nodes = replaced(card.nodes, rarer ?? []);
  // 運だめしを入れるのは即死の手前だけなので、ほかの部品の確率は変わらない
  const rates = new Map(chancesOf(graph, nodes));
  for (const { nodeId, to } of chances) rates.set(nodeId, to);
  const measure: Measure = (parts) => card.measure(parts, { chances: rates });
  const settled = settle({ ...card, nodes, measure }, config);
  const { gaps } = settled;
  const numbers = [...(rarer ?? []), ...settled.numbers];

  const percent = `${Math.round(maxChance * 100)}%`;
  if (category === "miracle" && rarer) {
    const action = changesOf(gaps, `確率を${percent}まで`, wantsOf(settled.lowered));
    return { reason: FOR_DEFEAT, action, numbers };
  }
  // 形が変わるときは、変える数を並べずに、どんなカードになるかを言う
  const isTamed = rarer !== undefined || chances.length > 0;
  const traits = [
    isTamed && `${percent}で決まる`,
    gaps.weight && "めったに引けない",
    gaps.mp && `MP${gaps.mp.to}の`,
  ];
  const lowered = wantsOf(settled.lowered, MAX_NAMED);
  const before = lowered && `${lowered}下げ、`;
  return {
    reason: FOR_DEFEAT,
    action: `${before}${traits.filter(Boolean).join("、")}奇跡にする`,
    ...(category === "miracle" ? {} : { category: "miracle" }),
    ...(chances.length > 0 ? { chances } : {}),
    numbers,
  };
}

/** 通常の上限を超えたカードが作れないとき、何をいくつにすればよいかを知らせる。作れるなら null */
export function adviseFix(card: Card, config: BalanceConfig): BalanceViolation | null {
  const { nodes, category, measure } = card;
  const isMiracle = category === "miracle";
  const strength = measure(nodes);
  const isRare = rareIn(config);
  const tooStrong = (message: string, fix: BalanceFix): BalanceViolation => ({
    code: "TOO_STRONG",
    severity: "error",
    message,
    fix,
  });

  // めったに起こらない奇跡のほかは、通常のカードになるところまで弱める
  if (!strength.hasInstantDefeat && !(isMiracle && isRare(strength))) {
    const weakening = weaken(card, config, isStandard);
    return tooStrong(TOO_STRONG + requestOf(actsOf(card, weakening)), {
      reason: TOO_STRONG,
      action: actionOf(actsOf(card, weakening, MAX_NAMED)),
      ...editsOf(weakening),
    });
  }

  const lead = strength.hasInstantDefeat ? FOR_DEFEAT : TOO_STRONG;
  const ask = (wants: ReadonlyArray<string | false | undefined>) => {
    const missing = wants.filter(Boolean);
    return missing.length > 0 ? `${lead}${missing.join("、")}してください。` : null;
  };
  const defeats = nodes.filter((node) => {
    const alone = measure([node]);
    return alone.hasInstantDefeat && !isRare(alone);
  });
  const [defeat] = defeats;
  const luck = defeat && luckBefore(card, defeat);
  const maxChance = config.exceptionMaxProcRate;
  const rarer = luck && rarerLuck(card, luck, defeat, maxChance);
  const rarity = ask([
    !isMiracle && "種類を「奇跡」に",
    defeat &&
      `手前${rarer ? "の運だめしで" : "に運だめしを入れて"}確率を${Math.round(maxChance * 100)}%までに`,
  ]);
  if (rarity) return tooStrong(rarity, intoMiracle(card, defeats, rarer, config));

  const { lowered, gaps, numbers } = settle(card, config);
  if (lowered.length > 0) {
    return tooStrong(TOO_STRONG + requestOf([[wantsOf(lowered), "下げ"]]), {
      reason: TOO_STRONG,
      action: changesOf(gaps, wantsOf(lowered, MAX_NAMED)),
      numbers,
    });
  }
  const { mp, weight } = gaps;
  const cost = ask([mp && `MPを${mp.to}以上に`, weight && `引きやすさを${weight.to}までに`]);
  if (!cost) return null;
  return {
    code: "COST_TOO_LOW",
    severity: "error",
    message: cost,
    fix: { reason: lead, action: changesOf(gaps), numbers },
  };
}

/**
 * 守る部品が無くて、だれも使えないカードへの注意。止めはしない。
 * 「守」を足すと強すぎるカードになるなら、ほかの部品を弱める。
 */
export function adviseGuard(card: Card, config: BalanceConfig): BalanceViolation {
  const start: EffectNode = {
    id: "+start",
    type: "trigger.on_event",
    params: { event: "defense.resolve" },
  };
  const guard: EffectNode = {
    id: "+guard",
    type: "action.mitigate",
    params: { amount: DEFAULT_GUARD },
  };
  const graph = {
    ...card.graph,
    nodes: [...card.graph.nodes, start, guard],
    edges: [
      ...card.graph.edges,
      { from: start.id, fromPort: "flow", to: guard.id, toPort: "flow" },
    ],
  };
  const guarded: Card = {
    ...card,
    graph,
    nodes: [...card.nodes, guard],
    measure: card.measureIn(graph),
  };
  const isRare = rareIn(config);
  const weakening = weaken(
    guarded,
    config,
    (strength) => isStandard(strength) || (card.category === "miracle" && isRare(strength)),
  );
  const isGuardDial = ({ nodeId }: Dial) => nodeId === guard.id;
  // 足す「守」の大きさは、言わなくても台に出る
  const others = {
    ...weakening,
    lowered: weakening.lowered.filter((dial) => !isGuardDial(dial)),
  };
  const reason = "守る部品が無いと使えません";
  return {
    code: "NEEDS_GUARD",
    severity: "warning",
    message: reason,
    fix: {
      reason,
      action: actionOf([["「守」を", "足し"], ...actsOf(guarded, others, MAX_NAMED)]),
      ...editsOf(others),
      guard: weakening.lowered.find(isGuardDial)?.size ?? DEFAULT_GUARD,
    },
  };
}
