import { currentStatusId, DEFAULT_BLESSING_TURNS, isBlessing } from "../engine/statuses";
import { type EffectGraphV1, type EffectNode, NODE_CATALOG, type TargetSelectMode } from "../ir";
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
 * 強すぎて作れないカードの直し方を、画面と同じ呼び名の 1 文にする。
 * 数はどれも、つなぎ方を変えずに測り直して、作れるところを探したもの。
 */

interface Card {
  graph: EffectGraphV1;
  nodes: readonly EffectNode[];
  reachOf: (node: EffectNode) => TargetSelectMode;
  category: CardCategory;
  costMp?: number;
  drawWeight?: number;
}

/** 部品の並びを点数にする。つなぎ方は、もとのカードのまま。起こる確率は、変えたときにだけ渡す */
type Measure = (nodes: readonly EffectNode[], chances?: ReadonlyMap<string, number>) => Strength;
type Advice = Pick<BalanceViolation, "message" | "nodeId" | "fix">;
type Numbers = BalanceFix["numbers"];

const TOO_STRONG = "強すぎます。";
const FOR_DEFEAT = "即死を使うには、";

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

/** 数の下げ方 */
interface Lowering {
  /** 「ダメージを20まで」 */
  wants: string;
  /** いちばん強い部品 */
  nodeId?: string;
  numbers: Numbers;
}

/**
 * 強い部品から順に、頭をそろえるように数を下げる。下げるだけでは足りなければ null。
 * 文には呼び名しか出ないので、同じ呼び名の数は、弱点の反動なども含めて、みんな同じところまで下げる。
 */
function lowerNumbers(
  nodes: readonly EffectNode[],
  measure: Measure,
  config: BalanceConfig,
  isFine: (strength: Strength) => boolean,
): Lowering | null {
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

  const lowered = loweredAt(low);
  const sizes = new Set(lowered.map(({ name, size, unit }) => `${name}を${size}${unit}まで`));
  return {
    wants: [...sizes].join("、"),
    nodeId: lowered[0]?.nodeId,
    numbers: numbersOf(lowered),
  };
}

const askToLower = ({ wants, nodeId, numbers }: Lowering): Advice => ({
  message: `${TOO_STRONG}${wants}下げてください。`,
  nodeId,
  fix: { reason: TOO_STRONG, action: `${wants}下げる`, numbers },
});

const isForAll = (mode: TargetSelectMode) => mode === "all_enemies" || mode === "all_alive";

/** 数を下げきってもまだ強すぎるときに、いちばん強い部品をどうするか */
function dropStrongest({ graph, nodes, reachOf }: Card, measure: Measure): Advice {
  const powerOf = (node: EffectNode) => {
    const least = dialsOf(node).map((dial) => ({ ...dial, size: Math.min(1, dial.size) }));
    return measure(turned([node], least)).positivePower;
  };
  const strongest = nodes.reduce((best, node) => (powerOf(node) > powerOf(best) ? node : best));
  const everyone = graph.nodes.find(
    (node) =>
      node.type === "target.select" &&
      isForAll(node.params.mode) &&
      graph.edges.some(({ from }) => from === node.id),
  );
  // 病や災いは、何人につくかで強さが変わる
  if (everyone && strongest.type === "status.apply" && isForAll(reachOf(strongest))) {
    return { message: `${TOO_STRONG}相手をひとりにしてください。`, nodeId: everyone.id };
  }
  return {
    message: `${TOO_STRONG}「${nameOf(strongest)}」を外してください。`,
    nodeId: strongest.id,
  };
}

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
  { graph, nodes }: Card,
  luck: Luck,
  defeat: EffectNode,
  measure: Measure,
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
  return measure(defeats, after).effectiveProcRate > maxChance ? undefined : changeTo(to);
}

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
  nodes: readonly EffectNode[],
  measure: Measure,
  config: BalanceConfig,
): { lowered: Lowering | null; gaps: CostGaps; numbers: Numbers } {
  const isRare = rareIn(config);
  // 即死がめったに起こらなくても、大きすぎる数がいつも決まるなら、そちらは下げる
  const lowered = isRare(measure(nodes)) ? null : lowerNumbers(nodes, measure, config, isRare);
  const gaps = costGaps(card, measure(replaced(nodes, lowered?.numbers ?? [])), config);
  const numbers = [lowered?.numbers, gaps.mp, gaps.weight].flatMap((one) => one ?? []);
  return { lowered, gaps, numbers };
}

/** 数を変えることを、「確率を20%まで下げ、MPを11まで上げ、引きやすさを10まで下げる」のようにつなぐ */
function changesOf(
  { mp, weight }: CostGaps,
  ...lowered: ReadonlyArray<string | undefined>
): string {
  const wants = lowered.filter(Boolean).join("、");
  const acts = [
    wants && `${wants}下げ`,
    mp && `MPを${mp.to}まで上げ`,
    weight && `引きやすさを${weight.to}まで下げ`,
  ];
  return `${acts.filter(Boolean).join("、")}る`;
}

/** 即死のあるカードを、めったに決まらない奇跡にする直し方。1回で済むように、残りの数も一緒に直す */
function intoMiracle(
  card: Card,
  defeats: readonly EffectNode[],
  rarer: Numbers | undefined,
  measure: Measure,
  config: BalanceConfig,
): BalanceFix {
  const { graph, category } = card;
  const maxChance = config.exceptionMaxProcRate;
  const chances = rarer ? [] : defeats.map(({ id }) => ({ nodeId: id, to: maxChance }));
  const nodes = replaced(card.nodes, rarer ?? []);
  // 運だめしを入れるのは即死の手前だけなので、ほかの部品の確率は変わらない
  const rates = new Map(chancesOf(graph, nodes));
  for (const { nodeId, to } of chances) rates.set(nodeId, to);
  const settled = settle(card, nodes, (parts) => measure(parts, rates), config);
  const { lowered, gaps } = settled;
  const numbers = [...(rarer ?? []), ...settled.numbers];

  const percent = `${Math.round(maxChance * 100)}%`;
  if (category === "miracle" && rarer) {
    const action = changesOf(gaps, `確率を${percent}まで`, lowered?.wants);
    return { reason: FOR_DEFEAT, action, numbers };
  }
  // 形が変わるときは、変える数を並べずに、どんなカードになるかを言う
  const isTamed = rarer !== undefined || chances.length > 0;
  const traits = [
    isTamed && `${percent}で決まる`,
    gaps.weight && "めったに引けない",
    gaps.mp && `MP${gaps.mp.to}の`,
  ];
  const before = lowered ? `${lowered.wants}下げ、` : "";
  return {
    reason: FOR_DEFEAT,
    action: `${before}${traits.filter(Boolean).join("、")}奇跡にする`,
    ...(category === "miracle" ? {} : { category: "miracle" }),
    ...(chances.length > 0 ? { chances } : {}),
    numbers,
  };
}

/** 通常の上限を超えたカードが作れないとき、何をいくつにすればよいかを知らせる。作れるなら null */
export function adviseFix(
  card: Card,
  measure: Measure,
  config: BalanceConfig,
): BalanceViolation | null {
  const { nodes, category } = card;
  const isMiracle = category === "miracle";
  const strength = measure(nodes);
  const isRare = rareIn(config);
  const tooStrong = (advice: Advice): BalanceViolation => ({
    code: "TOO_STRONG",
    severity: "error",
    ...advice,
  });

  // めったに起こらない奇跡のほかは、通常のカードになるところまで弱める
  if (!strength.hasInstantDefeat && !(isMiracle && isRare(strength))) {
    const isStandard = ({ exceptionReasons }: Strength) => exceptionReasons.length === 0;
    const lowered = lowerNumbers(nodes, measure, config, isStandard);
    return tooStrong(lowered ? askToLower(lowered) : dropStrongest(card, measure));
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
  const rarer = luck && rarerLuck(card, luck, defeat, measure, maxChance);
  const rarity = ask([
    !isMiracle && "種類を「奇跡」に",
    defeat &&
      `手前${rarer ? "の運だめしで" : "に運だめしを入れて"}確率を${Math.round(maxChance * 100)}%までに`,
  ]);
  if (rarity) {
    return tooStrong({
      message: rarity,
      // 種類はカードのほうで変えるので、部品は名指ししない
      nodeId: isMiracle ? (rarer ? luck : defeat)?.id : undefined,
      fix: intoMiracle(card, defeats, rarer, measure, config),
    });
  }

  const { lowered, gaps, numbers } = settle(card, nodes, measure, config);
  if (lowered) {
    const action = changesOf(gaps, lowered.wants);
    return tooStrong({ ...askToLower(lowered), fix: { reason: TOO_STRONG, action, numbers } });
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
