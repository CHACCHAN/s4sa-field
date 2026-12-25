import type { StandardCardSource } from "../../catalog";
import { type EffectGraphV1, type EffectNode, IR_VERSION } from "../../ir";
import type { Element } from "../../types";
import { VFX_TEMPLATES, type VfxTemplateKey } from "../../vfx";

/*
 * 標準カードの書き方。
 * 1 枚は「短い名前・カード名・効果」の 1 行で書き、効果グラフも説明文も演出もここで作る。
 * 数字を 1 か所にしか書かないので、説明と実際の効果が食い違わない。
 */

type Graph = Omit<EffectGraphV1, "id">;
type Mode = "self" | "selected" | "all_enemies" | "attacker";
type Hook = "action.declared" | "defense.resolve";
interface Action {
  node: EffectNode;
  to?: Mode;
}

export interface Effects {
  /** 与えるダメージ */
  hit?: number;
  /** ほかの武器に重ねると増えるダメージ（＋攻） */
  plus?: number;
  /** 全員を狙う。攻撃では、1 人ごとに当たる確率 */
  everyone?: number;
  /** 相手につける病や災い。防具では、攻撃してきた人につける */
  curse?: string;
  /** もう 1 つ重ねてつける災い */
  curse2?: string;
  /** 自分も受けるダメージ */
  recoil?: number;

  /* ここから下は良い効果。攻撃や防具では自分に、そうでなければ選んだ人に働く */
  heal?: number;
  mp?: number;
  gold?: number;
  /** 病と災いをすべて治す */
  cure?: true;
  /** 授かる枚数 */
  draw?: number;
  /** 加護と、続く長さ（番の回数） */
  bless?: readonly [statusId: "taunt" | "stealth" | "split", turns: number];

  /** 攻撃されたときに減らすダメージ */
  guard?: number;
  /** はね返す先。攻撃した人か、ほかのだれか */
  reflect?: "attacker" | "random";
  /** 攻撃を打ち消す確率 */
  stop?: number;
  /** はね返す・打ち消すことのできる攻撃の属性。書かなければどんな攻撃でも */
  against?: readonly Element[];

  /** この確率でだけ大きな効果が起きる。外れたときの小さなダメージは `miss` */
  chance?: number;
  /** 当たると相手を倒す */
  defeat?: true;
  miss?: number;
}

interface Overrides {
  costMp?: number;
  price?: number;
  drawWeight?: number;
  vfx?: VfxTemplateKey;
}

type Entry = readonly [slug: string, name: string, effects: Effects, overrides?: Overrides];

/** 同じ種類のカードを、属性ごとに並べた棚 */
export function shelf(
  category: StandardCardSource["category"],
  entries: Partial<Record<Element, readonly Entry[]>>,
): StandardCardSource[] {
  return Object.entries(entries).flatMap(([key, cards]) =>
    cards.map(([slug, name, effects, { vfx, ...overrides } = {}]) => {
      const element = key as Element;
      return {
        id: `card_${slug}`,
        name,
        description: describe(element, effects),
        category,
        element,
        effectGraph: graphOf(element, effects),
        vfxPreset: VFX_TEMPLATES[vfx ?? vfxOf(element, effects)],
        ...overrides,
      };
    }),
  );
}

/* ---------------------------------------------------------------- 効果グラフ */

/** 効果を上から順に起こすだけの、枝分かれのない流れ */
function flow(
  event: Hook,
  actions: readonly Action[],
  prefix = "",
): Pick<Graph, "nodes" | "edges"> {
  const start = `${prefix}start`;
  const nodes: EffectNode[] = [{ id: start, type: "trigger.on_event", params: { event } }];
  const edges: EffectGraphV1["edges"] = [];
  let previous = start;
  const steps: Action[] = [
    ...actions,
    { node: { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } } },
  ];
  for (const { node, to } of steps) {
    const id = `${prefix}${node.id}`;
    if (to) {
      const targetId = `${prefix}to_${to}`;
      if (!nodes.some((other) => other.id === targetId)) {
        nodes.push({ id: targetId, type: "target.select", params: { mode: to } });
      }
      edges.push({ from: targetId, fromPort: "target", to: id, toPort: "target" });
    }
    nodes.push({ ...node, id });
    edges.push({ from: previous, fromPort: "flow", to: id, toPort: "flow" });
    previous = id;
  }
  return { nodes, edges };
}

function graphOf(element: Element, effects: Effects): Graph {
  if (effects.chance !== undefined) return gamble(effects.chance, element, effects);
  const parts = [];
  const guards = guardActions(effects);
  const strikes = strikeActions(element, effects);
  if (strikes.length > 0) {
    parts.push(flow("action.declared", [...strikes, ...giftActions(effects, "self")]));
  } else if (guards.length === 0) {
    parts.push(flow("action.declared", giftActions(effects, "selected")));
  }
  if (guards.length > 0) {
    const gifts = strikes.length > 0 ? [] : giftActions(effects, "self");
    parts.push(
      flow("defense.resolve", [...guards, ...gifts], strikes.length > 0 ? "guard_" : undefined),
    );
  }
  return {
    irVersion: IR_VERSION,
    nodes: parts.flatMap((part) => part.nodes),
    edges: parts.flatMap((part) => part.edges),
  };
}

function strikeActions(element: Element, effects: Effects): Action[] {
  const { hit, plus, everyone, curse, curse2, recoil } = effects;
  const amount = hit ?? plus;
  if (amount === undefined && isGuard(effects)) return [];
  const to: Mode = everyone === undefined ? "selected" : "all_enemies";
  const actions: Action[] = [];
  if (amount !== undefined) {
    actions.push({
      to,
      node: {
        id: "damage",
        type: "action.deal_damage",
        params: {
          amount,
          element,
          kind: "flat",
          ...(plus === undefined ? {} : { plus: true }),
          ...(everyone === undefined || everyone === 1 ? {} : { hitRate: everyone }),
        },
      },
    });
  }
  if (curse) actions.push({ to, node: statusNode("status", curse) });
  if (curse2) actions.push({ to, node: statusNode("status2", curse2) });
  if (recoil) {
    actions.push({
      to: "self",
      node: {
        id: "recoil",
        type: "action.deal_damage",
        params: { amount: recoil, element: "none", kind: "flat", selfDamage: true },
      },
    });
  }
  return actions;
}

const statusNode = (id: string, statusId: string): EffectNode => ({
  id,
  type: "status.apply",
  params: { statusId },
});

function giftActions(effects: Effects, to: Mode): Action[] {
  const { heal, mp, gold, cure, draw, bless } = effects;
  const nodes: EffectNode[] = [];
  if (heal) nodes.push({ id: "heal", type: "action.heal", params: { amount: heal, kind: "flat" } });
  if (mp) nodes.push({ id: "mp", type: "action.resource", params: { resource: "mp", amount: mp } });
  if (gold) {
    nodes.push({ id: "gold", type: "action.resource", params: { resource: "gold", amount: gold } });
  }
  if (cure) {
    nodes.push({
      id: "cure",
      type: "status.remove",
      params: { statusId: "cold", mode: "all_negative" },
    });
  }
  if (draw) nodes.push({ id: "draw", type: "action.draw", params: { count: draw } });
  if (bless) {
    const [statusId, turns] = bless;
    nodes.push({ id: "status", type: "status.apply", params: { statusId, turns } });
  }
  return nodes.map((node) => ({ node, to }));
}

const isGuard = ({ guard, reflect, stop }: Effects) => Boolean(guard || reflect || stop);

function guardActions(effects: Effects): Action[] {
  const { guard, reflect, stop, against, curse, hit, plus } = effects;
  const elements = against ? { elements: [...against] } : {};
  const actions: Action[] = [];
  if (guard) {
    actions.push({ node: { id: "guard", type: "action.mitigate", params: { amount: guard } } });
  }
  if (reflect) {
    actions.push({
      node: { id: "reflect", type: "action.reflect", params: { to: reflect, ...elements } },
    });
  }
  if (stop) {
    actions.push({
      node: {
        id: "stop",
        type: "action.negate",
        params: { ...(stop < 1 ? { chance: stop } : {}), ...elements },
      },
    });
  }
  if (actions.length > 0 && curse && hit === undefined && plus === undefined) {
    actions.push({ to: "attacker", node: statusNode("status", curse) });
  }
  return actions;
}

/** 闇はわずかでも通れば相手が倒れるので、外れたときの小さなダメージは無属性にする */
const missElementOf = (element: Element, { heal }: Effects): Element =>
  heal || element === "dark" ? "none" : element;

/** 低い確率で起きる大きな効果と、外れたときの小さなダメージ */
function gamble(probability: number, element: Element, effects: Effects): Graph {
  const { defeat, hit, heal, miss = 1 } = effects;
  // 自分の運をためすカードは、当たりも外れも、使った人に起きる
  const to: Mode = heal ? "self" : "selected";
  const missElement = missElementOf(element, effects);
  const big: EffectNode = defeat
    ? { id: "big", type: "action.instant_defeat", params: { bypassDefense: false } }
    : heal
      ? { id: "big", type: "action.heal", params: { amount: heal, kind: "flat" } }
      : {
          id: "big",
          type: "action.deal_damage",
          params: { amount: hit ?? 1, element, kind: "flat" },
        };
  return {
    irVersion: IR_VERSION,
    nodes: [
      { id: "start", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: `to_${to}`, type: "target.select", params: { mode: to } },
      { id: "chance", type: "cond.chance", params: { probability } },
      big,
      {
        id: "small",
        type: "action.deal_damage",
        params: {
          amount: miss,
          element: missElement,
          kind: "flat",
          ...(heal ? { selfDamage: true } : {}),
        },
      },
      { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
    ],
    edges: [
      { from: "start", fromPort: "flow", to: "chance", toPort: "flow" },
      { from: "chance", fromPort: "true", to: "big", toPort: "flow" },
      { from: "chance", fromPort: "false", to: "small", toPort: "flow" },
      { from: `to_${to}`, fromPort: "target", to: "big", toPort: "target" },
      { from: `to_${to}`, fromPort: "target", to: "small", toPort: "target" },
      { from: "big", fromPort: "flow", to: "vfx", toPort: "flow" },
      { from: "small", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

/* -------------------------------------------------------------------- 説明文 */

const ELEMENT_NAMES: Record<Element, string> = {
  none: "無属性",
  fire: "火",
  water: "水",
  wood: "木",
  earth: "土",
  light: "光",
  dark: "闇",
};

/** その属性の防具が、無属性のほかに防げる攻撃 */
const ALSO_GUARDS: Partial<Record<Element, string>> = {
  fire: "水の攻撃も防げる。",
  water: "火の攻撃も防げる。",
  wood: "土の攻撃も防げる。",
  earth: "木の攻撃も防げる。",
  light: "火・水・木・土のどれでも防げる。",
};

/** 病や災いをかけることの言い方。`（だれ）` に続ける */
const CURSES: Record<string, readonly [particle: string, words: string]> = {
  cold: ["に", "風邪をひかせる。"],
  fever: ["を", "熱病にかける。"],
  hell: ["を", "地獄病にかける。"],
  fog: ["を", "霧で包む。"],
  flash: ["の", "目を閃光でくらませる。"],
  dream: ["に", "夢を見せる。"],
  gloom: ["の", "頭上に暗雲を呼ぶ。"],
};

const cursePhrase = (statusId: string) => CURSES[statusId] ?? ["に", "状態をつける。"];
const percent = (rate: number) => `${Math.round(rate * 100)}%`;

function describe(element: Element, effects: Effects): string {
  if (effects.chance !== undefined) return describeGamble(element, effects);
  const isAttack = effects.hit !== undefined || effects.plus !== undefined;
  const guards = isGuard(effects);
  const lines = isAttack ? describeStrike(element, effects) : [];
  if (guards) {
    const text = describeGuard(element, effects);
    lines.push(isAttack ? `攻撃されたときは、${text}` : text);
  }
  if (!isAttack && effects.curse) {
    const whom = guards ? "攻撃した人" : effects.everyone === undefined ? "相手" : "全員";
    for (const curse of [effects.curse, effects.curse2]) {
      if (!curse) continue;
      const [particle, words] = cursePhrase(curse);
      lines.push(`${whom}${particle}${words}`);
    }
  }
  lines.push(...describeGifts(effects, isAttack || guards || effects.curse ? "自分の" : ""));
  if (effects.recoil) lines.push(`自分も${effects.recoil}ダメージを受ける。`);
  return lines.join("");
}

function describeStrike(element: Element, effects: Effects): string[] {
  const { hit, plus, everyone, curse, heal } = effects;
  const of = ofElement(element);
  if (plus !== undefined) {
    const grows = `武器に重ねると、${of}${plus}ダメージ${of ? "が" : ""}`;
    const also = heal ? `自分のHPが${heal}回復する。` : curse && cursePhrase(curse)[1];
    return [also ? `${grows}増え、${also}` : `${grows}増える。`];
  }
  if (everyone !== undefined) {
    return [`全員に${of}${hit}ダメージ。`, everyone < 1 ? `${percent(everyone)}で当たる。` : ""];
  }
  if (element === "dark") return [`${of}${hit}ダメージ。防ぎきれなければ、相手は倒れる。`];
  const words = curse && cursePhrase(curse)[1].replace(/。$/, "");
  const lines = [words ? `${of}${hit}ダメージを与え、${words}。` : `${of}${hit}ダメージを与える。`];
  if (element === "light") lines.push("守では防げない。");
  return lines;
}

function describeGuard(element: Element, { guard, reflect, stop, against }: Effects): string {
  if (guard) return `ダメージを${guard}減らす。${ALSO_GUARDS[element] ?? ""}`;
  const attack = against
    ? `${against.map((one) => ELEMENT_NAMES[one]).join("と")}の攻撃を、`
    : "どんな攻撃も、";
  if (reflect)
    return `${attack}${reflect === "attacker" ? "攻撃した人へはね返す" : "ほかのだれかへ弾く"}。`;
  return `${attack}${stop && stop < 1 ? `${percent(stop)}で` : ""}打ち消す。`;
}

function describeGifts(effects: Effects, whose: string): string[] {
  const { heal, mp, gold, cure, draw, bless, plus } = effects;
  const lines: string[] = [];
  if (heal && plus === undefined) lines.push(`${whose}HPが${heal}回復する。`);
  if (mp) lines.push(`${whose}MPが${mp}増える。`);
  if (gold) lines.push(`${whose}¥が${gold}増える。`);
  if (cure) lines.push(`${whose}病と災いが、すべて治る。`);
  if (draw) lines.push(`カードを${draw}枚授かる。`);
  if (bless) {
    const [statusId, turns] = bless;
    const until = turns === 1 ? "次の番まで" : `番が${turns}回来るまで`;
    lines.push(
      {
        taunt: `${until}、攻撃を引き受け、ダメージは半分になる。`,
        stealth: `${until}、ひとりを狙う攻撃を受けない。`,
        split: `${until}、受けるダメージを全員で分ける。`,
      }[statusId],
    );
  }
  return lines;
}

const ofElement = (element: Element) => (element === "none" ? "" : `${ELEMENT_NAMES[element]}の`);

function describeGamble(element: Element, effects: Effects): string {
  const { chance = 0, defeat, hit, heal, miss } = effects;
  if (heal) {
    return `${percent(chance)}で自分のHPが${heal}回復する。外れると${miss}ダメージを受ける。`;
  }
  const big = defeat ? "相手を倒す" : `${ofElement(element)}${hit}ダメージ`;
  return `${percent(chance)}で${big}。外れると${ofElement(missElementOf(element, effects))}${miss}ダメージ。`;
}

/* ---------------------------------------------------------------------- 演出 */

const CURSE_VFX: Record<string, VfxTemplateKey> = {
  cold: "water",
  fever: "fire",
  hell: "status",
  fog: "stealth",
  flash: "light",
  dream: "stealth",
  gloom: "dark",
};

function vfxOf(element: Element, effects: Effects): VfxTemplateKey {
  const { hit, plus, curse, bless, heal, cure, mp, gold } = effects;
  if (effects.chance !== undefined) return heal ? "heal" : "exception";
  if (hit !== undefined || plus !== undefined) return element;
  if (isGuard(effects)) return element === "none" ? "shield" : element;
  if (curse) return CURSE_VFX[curse] ?? "status";
  if (bless) return bless[0];
  if (heal || cure) return "heal";
  if (mp) return "water";
  return gold ? "earth" : "wood";
}
