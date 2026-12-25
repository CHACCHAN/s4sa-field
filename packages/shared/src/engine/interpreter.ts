import {
  type CompareOp,
  type DamageKind,
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  type EventHook,
  type MathOp,
  type TargetSelectMode,
  validateEffectGraph,
} from "../ir";
import type { CardCategory, Element } from "../types";
import { nextFloat, nextInt, nextWeightedIndex } from "./prng";
import {
  currentStatusId,
  DEFAULT_BLESSING_TURNS,
  DISEASE_HP,
  DISEASE_WORSEN_RATE,
  diseaseOf,
  hasStatus,
  isBlessing,
  isDisease,
  nextDisease,
  withoutStatus,
} from "./statuses";
import type {
  BattleEvent,
  CardDefinition,
  EffectRegistry,
  HandCard,
  MatchState,
  PlayerSnapshot,
  PlayerState,
  TargetScope,
} from "./types";

export interface StepBudget {
  used: number;
  max: number;
  limitHit: boolean;
}

export interface DefenseEvalResult {
  mitigateFlat: number;
  mitigateRatio: number;
  negated: boolean;
  reflected: "attacker" | "random" | null;
}

export interface StagedDamageEffect {
  amount: number;
  element: Element;
  kind: DamageKind;
  ignoreDefense: boolean;
  isSelfDamage: boolean;
}

export interface ExecutionContext {
  state: MatchState;
  events: BattleEvent[];
  registry: EffectRegistry;
  hook: EventHook;
  /** 使った人。防いでいるときは、攻撃してきた人 */
  actorId: string;
  /** 効果の持ち主。防いでいるときは、防いだ人 */
  ownerId: string;
  cardDef: CardDefinition;
  targetIds: string[];
  targetScope: TargetScope;
  attackElement: Element;
  damageAmount: number;
  stepBudget: StepBudget;
  chainDepth: number;
  /** 攻撃を、相手が防いでから当てるために溜めておくか */
  stageOffensiveActions: boolean;
  stagedDamages: StagedDamageEffect[];
  stagedInstantDefeat: { bypassDefense: boolean } | null;
  stagedStatuses: Array<{ statusId: string; turns?: number }>;
  defenseResult: DefenseEvalResult;
  vfxEmitted: boolean;
}

export function createStepBudget(maxSteps: number): StepBudget {
  return { used: 0, max: Math.max(1, maxSteps), limitHit: false };
}

function snapshotOf(player: PlayerState): PlayerSnapshot {
  return {
    id: player.id,
    hp: player.hp,
    mp: player.mp,
    gold: player.gold,
    handCount: player.hand.length,
    alive: player.alive,
    statuses: player.statuses.map((status) => ({ ...status })),
    hand: player.hand.map((held) => ({ ...held })),
  };
}

export function pushEvent(
  state: MatchState,
  events: BattleEvent[],
  partial: Omit<BattleEvent, "seq" | "turn" | "players">,
): BattleEvent {
  state.lastEventSeq += 1;
  const event: BattleEvent = {
    seq: state.lastEventSeq,
    turn: state.turn,
    ...partial,
    players: state.players.map(snapshotOf),
  };
  events.push(event);
  return event;
}

function getPlayer(state: MatchState, id: string | undefined): PlayerState | undefined {
  return id ? state.players.find((p) => p.id === id) : undefined;
}

export function isAlly(a: PlayerState, b: PlayerState): boolean {
  return a.id === b.id || Boolean(a.teamId && a.teamId === b.teamId);
}

export function getEnemyPlayers(state: MatchState, actor: PlayerState): PlayerState[] {
  return state.players.filter((p) => p.alive && !isAlly(actor, p));
}

/** 乱数を 1 つ進めて、確率どおりに起きたかを返す */
export function rollChance(state: MatchState, probability: number): boolean {
  if (probability >= 1) return true;
  if (probability <= 0) return false;
  const sample = nextFloat(state);
  state.prngState = sample.prngState;
  return sample.value < probability;
}

/** 当たりはずれのある攻撃が、その人に当たるか */
export function rollHit(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  target: PlayerState,
  hitRate: number,
): boolean {
  // 暗雲の下では、必ず当たる
  if (hasStatus(target, "gloom") || rollChance(state, hitRate)) return true;
  pushEvent(state, events, {
    type: "attack.missed",
    actorId,
    targetId: target.id,
    message: `${target.name}には当たらなかった`,
  });
  return false;
}

export function pickRandom<T>(state: MatchState, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  const pick = nextInt(state, items.length);
  state.prngState = pick.prngState;
  return items[pick.value];
}

/* ------------------------------------------------------------------ 手札 */

/**
 * 授かるカードの種類の割合。種類を先に決めるので、工房でどの種類のカードが増えても、
 * 武器と防具の釣り合いは変わらない。
 */
export const CATEGORY_RATE: Record<Exclude<CardCategory, "status">, number> = {
  weapon: 42,
  armor: 32,
  miracle: 8,
  item: 10,
  trade: 8,
};

/** 奇跡を授かるとき、それが例外枠である確率 */
export const EXCEPTION_RATE = 0.04;

/** 終末に、カードの代わりに悪魔が現れる確率 */
export const DOOM_DEMON_RATE = 0.25;

/** 終末の悪魔（弱い順）。id は、画面に出す絵の名前にもなる */
const DOOM_DEMONS = [
  { id: "crimson-imp", name: "紅蓮の小悪魔", damage: 10, weight: 2 },
  { id: "azure-imp", name: "蒼氷の小悪魔", damage: 10, weight: 2 },
  { id: "emerald-imp", name: "翡翠の小悪魔", damage: 10, weight: 2 },
  { id: "gilded-seraph", name: "偽光の堕天使", damage: 20, weight: 3 },
  { id: "eclipse-fiend", name: "黒翼の熾悪魔", damage: 30, weight: 1 },
] as const;

export function isDoom(state: Pick<MatchState, "turn" | "doomTurn">): boolean {
  return state.turn >= state.doomTurn;
}

function pickCard(state: MatchState, registry: EffectRegistry): CardDefinition | undefined {
  const cards = Object.values(registry.cards);
  const inDeck = (category: CardCategory) =>
    cards.filter((card) => card.category === category && card.drawWeight > 0);
  const kinds = (Object.keys(CATEGORY_RATE) as Array<keyof typeof CATEGORY_RATE>)
    // 終末は早く決着させるため、武器だけになる
    .filter((category) => !isDoom(state) || category === "weapon")
    .map((category) => ({ rate: CATEGORY_RATE[category], pool: inDeck(category) }))
    .filter((kind) => kind.pool.length > 0);
  if (kinds.length === 0) return pickRandom(state, cards);

  const kind = nextWeightedIndex(
    state,
    kinds.map(({ rate }) => rate),
  );
  state.prngState = kind.prngState;
  const pool = narrowByTier(state, kinds[kind.value]?.pool ?? []);
  const pick = nextWeightedIndex(
    state,
    pool.map((card) => card.drawWeight),
  );
  state.prngState = pick.prngState;
  return pool[pick.value];
}

/**
 * 例外枠が混ざる種類では、先に例外枠かどうかを決める。
 * カードの枚数が増えても、例外枠の出やすさは変わらない。
 */
function narrowByTier(state: MatchState, pool: CardDefinition[]): CardDefinition[] {
  const rare = pool.filter((card) => card.tier === "exception");
  if (rare.length === 0 || rare.length === pool.length) return pool;
  return rollChance(state, EXCEPTION_RATE) ? rare : pool.filter((card) => !rare.includes(card));
}

/** 夢の中では、同じ使い方の別のカードに見えることがある */
function dreamOf(
  state: MatchState,
  registry: EffectRegistry,
  card: CardDefinition,
): string | undefined {
  if (card.category === "miracle" || card.category === "trade") return undefined;
  if (!rollChance(state, 0.5)) return undefined;
  const lookalikes = Object.values(registry.cards).filter(
    (other) =>
      other.id !== card.id &&
      other.category === card.category &&
      other.tier === card.tier &&
      other.targetScope === card.targetScope &&
      other.isPlus === card.isPlus &&
      (other.guardStyle === "block") === (card.guardStyle === "block"),
  );
  return pickRandom(state, lookalikes)?.id;
}

/** 本人に見えているカード */
export function seenId(held: HandCard): string {
  return held.seenAs ?? held.id;
}

/**
 * 手札がいっぱいなら、いちばん古い奇跡を手放す。
 * 使っても減らない奇跡だけで手札が埋まり、何も授かれなくなるのを防ぐ。
 */
function makeRoom(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  player: PlayerState,
): boolean {
  if (player.hand.length < state.config.maxHandSize) return true;
  // 終末は必ず決着がつくように、いっぱいでも武器か悪魔が届く
  const oldest = player.hand.find((held) => held.kept) ?? (isDoom(state) ? player.hand[0] : null);
  if (!oldest) return false;
  player.hand = player.hand.filter((held) => held !== oldest);
  pushEvent(state, events, {
    type: "card.discarded",
    actorId: player.id,
    targetId: player.id,
    cardId: seenId(oldest),
    message: `${player.name}の「${registry.cards[seenId(oldest)]?.name ?? "カード"}」は、力を失って消えた`,
  });
  return true;
}

export function drawCardsForPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  playerId: string,
  count: number,
  reason = "draw",
): void {
  const player = getPlayer(state, playerId);
  if (!player) return;

  for (let i = 0; i < count && player.alive; i++) {
    if (!makeRoom(state, events, registry, player)) return;
    if (isDoom(state) && rollChance(state, DOOM_DEMON_RATE)) {
      const roll = nextWeightedIndex(
        state,
        DOOM_DEMONS.map((demon) => demon.weight),
      );
      state.prngState = roll.prngState;
      const demon = DOOM_DEMONS[roll.value] ?? DOOM_DEMONS[0];
      pushEvent(state, events, {
        type: "doom.struck",
        targetId: player.id,
        amount: demon.damage,
        reason: demon.id,
        message: `${demon.name}が、${player.name}に襲いかかる！`,
      });
      applyDirectDamage(state, events, player.id, player.id, demon.damage, "none", "doom");
      continue;
    }
    const card = pickCard(state, registry);
    if (!card) return;
    const seenAs = hasStatus(player, "dream") ? dreamOf(state, registry, card) : undefined;
    const held: HandCard = { id: card.id, ...(seenAs ? { seenAs } : {}) };
    player.hand.push(held);
    const seen = registry.cards[seenId(held)] ?? card;
    pushEvent(state, events, {
      type: "card.drawn",
      actorId: player.id,
      targetId: player.id,
      cardId: seen.id,
      reason,
      message: `${player.name}は「${seen.name}」を授かった`,
    });
  }
}

/** 手札にカードを加える。いっぱいなら、ほかの 1 枚が押し出される。 */
export function giveCard(
  state: MatchState,
  events: BattleEvent[],
  player: PlayerState,
  cardId: string,
): void {
  if (player.hand.length >= state.config.maxHandSize) {
    if (player.hand.every((held) => held.kept)) dropOldestKept(state, events, player);
    else discardRandomCard(state, events, player);
  }
  player.hand.push({ id: cardId });
}

/** 起こした奇跡だけで手札が埋まっているときは、いちばん古いものを手放す */
function dropOldestKept(state: MatchState, events: BattleEvent[], player: PlayerState): void {
  const [oldest] = player.hand.splice(0, 1);
  if (oldest) pushLost(state, events, player, oldest);
}

export function discardRandomCard(
  state: MatchState,
  events: BattleEvent[],
  player: PlayerState,
): void {
  const loose = player.hand.filter((held) => !held.kept);
  const lost = pickRandom(state, loose);
  if (!lost) return;
  player.hand = player.hand.filter((held) => held !== lost);
  pushLost(state, events, player, lost);
}

function pushLost(
  state: MatchState,
  events: BattleEvent[],
  player: PlayerState,
  lost: HandCard,
): void {
  pushEvent(state, events, {
    type: "card.discarded",
    actorId: player.id,
    targetId: player.id,
    cardId: seenId(lost),
    message: `${player.name}は手札を1枚失った`,
  });
}

/* ------------------------------------------------------------------ 状態 */

export function applyStatusToPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  targetId: string,
  rawStatusId: string,
  turns: number | undefined,
  actorId: string,
): void {
  const target = getPlayer(state, targetId);
  const statusId = currentStatusId(rawStatusId);
  const def = registry.statuses[statusId];
  if (!target?.alive || !def) return;

  // 病にかかっている人が病を受けると、いまの病が 1 つ先へ進む
  if (isDisease(statusId) && diseaseOf(target)) {
    worsenDisease(state, events, registry, target, actorId);
    return;
  }

  const remainingTurns = isBlessing(statusId) ? (turns ?? DEFAULT_BLESSING_TURNS) : null;
  target.statuses = [...withoutStatus(target.statuses, statusId), { statusId, remainingTurns }];
  pushEvent(state, events, {
    type: "status.applied",
    actorId,
    targetId: target.id,
    statusId,
    element: def.element,
    vfxPreset: def.vfxPreset,
    message: `${target.name}に「${def.name}」がついた`,
  });
}

export function worsenDisease(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  target: PlayerState,
  actorId?: string,
): void {
  const stage = diseaseOf(target);
  if (!stage || !target.alive) return;
  const next = nextDisease(stage);
  const label = registry.statuses[next ?? stage]?.name ?? "病";
  if (!next) {
    pushEvent(state, events, {
      type: "status.worsened",
      actorId,
      targetId: target.id,
      statusId: stage,
      message: `${target.name}は「${label}」に召された`,
    });
    markPlayerDefeated(state, events, target, actorId, stage);
    return;
  }
  target.statuses = [
    ...withoutStatus(target.statuses, stage),
    { statusId: next, remainingTurns: null },
  ];
  pushEvent(state, events, {
    type: "status.worsened",
    actorId,
    targetId: target.id,
    statusId: next,
    vfxPreset: registry.statuses[next]?.vfxPreset,
    message: `${target.name}の病が「${label}」に進んだ`,
  });
}

export function removeStatusFromPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  targetId: string,
  statusId: string,
  mode: "single" | "all_negative" | "all" = "single",
): void {
  const target = getPlayer(state, targetId);
  if (!target) return;
  const wanted = currentStatusId(statusId);
  const matches = (id: string) =>
    mode === "all" ||
    (mode === "all_negative"
      ? !isBlessing(id)
      : // 病はどの段階でも、同じ薬で治る
        id === wanted || (isDisease(wanted) && isDisease(id)));

  const removed = target.statuses.filter((status) => matches(status.statusId));
  target.statuses = target.statuses.filter((status) => !matches(status.statusId));
  for (const { statusId: id } of removed) {
    // 夢から覚めると、手札が本当の姿に戻る
    if (id === "dream") target.hand = target.hand.map(({ seenAs: _seenAs, ...held }) => held);
    pushEvent(state, events, {
      type: "status.removed",
      targetId: target.id,
      statusId: id,
      message: `${target.name}の「${registry.statuses[id]?.name ?? id}」が消えた`,
    });
  }
}

/** 番のはじめに、加護の残りを 1 つ減らす。 */
export function tickBlessings(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  player: PlayerState,
): void {
  for (const status of [...player.statuses]) {
    if (status.remainingTurns === null) continue;
    status.remainingTurns -= 1;
    if (status.remainingTurns <= 0) {
      removeStatusFromPlayer(state, events, registry, player.id, status.statusId);
    }
  }
}

/** 番の終わりに、病で HP が動く。ときどき、ひとりでに悪化する。 */
export function tickDisease(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  player: PlayerState,
): void {
  const stage = diseaseOf(player);
  if (!stage || !player.alive) return;
  const delta = DISEASE_HP[stage];
  if (delta > 0) applyHealToPlayer(state, events, player.id, player.id, delta, "flat");
  else applyDirectDamage(state, events, player.id, player.id, -delta, "none", stage);
  if (player.alive && rollChance(state, DISEASE_WORSEN_RATE)) {
    worsenDisease(state, events, registry, player);
  }
}

/* ------------------------------------------------------------------ HP と資源 */

export function markPlayerDefeated(
  state: MatchState,
  events: BattleEvent[],
  target: PlayerState,
  actorId?: string,
  reason = "hp_zero",
): void {
  if (!target.alive) return;
  target.hp = 0;
  target.alive = false;
  target.statuses = [];
  pushEvent(state, events, {
    type: "player.defeated",
    actorId,
    targetId: target.id,
    reason,
    message: `${target.name}は倒れた！`,
  });
}

/** 割合は、はじめの HP に対する大きさ */
export function toHp(state: MatchState, amount: number, kind: DamageKind): number {
  return Math.max(0, Math.round(kind === "percent" ? state.config.defaultHp * amount : amount));
}

export function applyHealToPlayer(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  targetId: string,
  rawAmount: number,
  kind: "flat" | "percent",
): void {
  const target = getPlayer(state, targetId);
  if (!target?.alive) return;
  const gained = Math.min(state.config.maxHpCap - target.hp, toHp(state, rawAmount, kind));
  if (gained <= 0) return;
  target.hp += gained;
  pushEvent(state, events, {
    type: "heal.applied",
    actorId,
    targetId: target.id,
    amount: gained,
    message: `${target.name}のHPが${gained}回復した`,
  });
}

export function applyResourceChange(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  targetId: string,
  resource: "mp" | "gold",
  delta: number,
): void {
  const target = getPlayer(state, targetId);
  if (!target?.alive) return;
  const before = target[resource];
  target[resource] = Math.max(0, Math.min(state.config.maxMpCap, before + Math.round(delta)));
  const moved = target[resource] - before;
  if (moved === 0) return;
  pushEvent(state, events, {
    type: "resource.changed",
    actorId,
    targetId: target.id,
    amount: moved,
    reason: resource,
    message: `${target.name}の${resource === "mp" ? "MP" : "¥"}が${Math.abs(moved)}${moved < 0 ? "減った" : "増えた"}`,
  });
}

export function applyDirectDamage(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  targetId: string,
  damage: number,
  element: Element,
  reason: string,
  /** これより下には HP を減らさない */
  minHp = 0,
): void {
  const target = getPlayer(state, targetId);
  if (!target?.alive) return;
  const full = Math.round(damage);
  const amount = minHp > 0 ? Math.min(full, target.hp - minHp) : full;
  if (amount <= 0) return;
  target.hp = Math.max(0, target.hp - amount);
  pushEvent(state, events, {
    type: "damage.applied",
    actorId,
    targetId: target.id,
    amount,
    element,
    reason,
    message: `${target.name}は${amount}ダメージを受けた`,
  });
  if (target.hp <= 0) markPlayerDefeated(state, events, target, actorId, reason);
}

/* ------------------------------------------------------------------ 効果グラフ */

function resolveRefValue(raw: number | string, ctx: ExecutionContext): number | string {
  if (typeof raw === "number") return raw;
  // 防いでいるときの actor は攻撃した人なので、「自分」と「相手」はカードを使った人から見て決める
  const own = getPlayer(ctx.state, ctx.ownerId);
  const target = getPlayer(
    ctx.state,
    ctx.hook === "defense.resolve" ? ctx.actorId : ctx.targetIds[0],
  );
  switch (raw) {
    case "$event.targetScope":
      return ctx.targetScope;
    case "$event.element":
      return ctx.attackElement;
    case "$event.damage":
      return ctx.damageAmount;
    case "$actor.id":
      return ctx.ownerId;
    case "$actor.hp":
      return own?.hp ?? 0;
    case "$actor.mp":
      return own?.mp ?? 0;
    case "$actor.gold":
      return own?.gold ?? 0;
    case "$target.hp":
      return target?.hp ?? 0;
    case "$target.mp":
      return target?.mp ?? 0;
    case "$aliveCount":
      return ctx.state.players.filter((p) => p.alive).length;
    default:
      return raw;
  }
}

function compareValues(op: CompareOp, left: number | string, right: number | string): boolean {
  const numeric = typeof left === "number" && typeof right === "number";
  switch (op) {
    case "==":
      return numeric ? left === right : String(left) === String(right);
    case "!=":
      return numeric ? left !== right : String(left) !== String(right);
    case "<":
      return Number(left) < Number(right);
    case "<=":
      return Number(left) <= Number(right);
    case ">":
      return Number(left) > Number(right);
    case ">=":
      return Number(left) >= Number(right);
  }
}

function computeMath(op: MathOp, a: number, b: number, min?: number, max?: number): number {
  switch (op) {
    case "add":
      return a + b;
    case "sub":
      return a - b;
    case "mul":
      return a * b;
    case "div":
      return b === 0 ? 0 : a / b;
    case "percent":
      return (a * b) / 100;
    case "min":
      return Math.min(a, b);
    case "max":
      return Math.max(a, b);
    case "clamp":
      return Math.max(min ?? 0, Math.min(max ?? b, a));
  }
}

function selectTargets(mode: TargetSelectMode, ctx: ExecutionContext): string[] {
  // 防いでいるときの actor は攻撃した人なので、敵はカードを使った人から見て決める
  const owner = getPlayer(ctx.state, ctx.ownerId);
  if (!owner) return [];
  switch (mode) {
    case "self":
      return [ctx.ownerId];
    case "attacker":
      return [ctx.actorId];
    case "selected":
      return [...ctx.targetIds];
    case "all_enemies":
      return getEnemyPlayers(ctx.state, owner).map((p) => p.id);
    case "all_alive":
      return ctx.state.players.filter((p) => p.alive).map((p) => p.id);
    case "random_enemy": {
      const chosen = pickRandom(ctx.state, getEnemyPlayers(ctx.state, owner));
      return chosen ? [chosen.id] : [];
    }
  }
}

function elementMatchesFilter(element: Element, filter?: Element[]): boolean {
  return !filter || filter.length === 0 || filter.includes(element);
}

/**
 * Pure DAG interpreter for EffectGraphV1.
 * Evaluates all nodes reachable from `trigger.on_event` matching `ctx.hook`,
 * enforcing `ctx.stepBudget`.
 */
export function evaluateEffectGraph(graph: EffectGraphV1, ctx: ExecutionContext): void {
  const validation = validateEffectGraph(graph);
  if (!validation.ok) return;

  const nodeMap = new Map<string, EffectNode>();
  const outgoingByNode = new Map<string, EffectEdge[]>();
  const incomingByNode = new Map<string, EffectEdge[]>();

  for (const node of validation.graph.nodes) {
    nodeMap.set(node.id, node);
    outgoingByNode.set(node.id, []);
    incomingByNode.set(node.id, []);
  }
  for (const edge of validation.graph.edges) {
    outgoingByNode.get(edge.from)?.push(edge);
    incomingByNode.get(edge.to)?.push(edge);
  }

  const boolMemo = new Map<string, boolean>();
  const numMemo = new Map<string, number>();

  function consumeStep(): boolean {
    ctx.stepBudget.used += 1;
    if (ctx.stepBudget.used <= ctx.stepBudget.max) return true;
    if (!ctx.stepBudget.limitHit) {
      ctx.stepBudget.limitHit = true;
      pushEvent(ctx.state, ctx.events, {
        type: "engine.limit_hit",
        actorId: ctx.actorId,
        reason: "max_steps",
        message: "効果が長すぎるため、ここで止まった",
      });
    }
    return false;
  }

  function resolveTargetsForNode(nodeId: string): { ids: string[]; mode: TargetSelectMode | null } {
    for (const edge of incomingByNode.get(nodeId) ?? []) {
      const src = edge.toPort === "target" ? nodeMap.get(edge.from) : undefined;
      if (src?.type === "target.select") {
        return { ids: selectTargets(src.params.mode, ctx), mode: src.params.mode };
      }
    }
    return { ids: ctx.targetIds.length > 0 ? [...ctx.targetIds] : [ctx.ownerId], mode: null };
  }

  function evalNumberPort(nodeId: string, portName: string, fallback: number): number {
    const edge = incomingByNode.get(nodeId)?.find((e) => e.toPort === portName);
    if (!edge) return fallback;
    const cached = numMemo.get(edge.from);
    if (cached !== undefined) return cached;
    const src = nodeMap.get(edge.from);
    if (src?.type !== "math.op" || !consumeStep()) return fallback;

    const read = (raw: number | string | undefined, port: string) => {
      const value = raw === undefined ? evalNumberPort(src.id, port, 0) : resolveRefValue(raw, ctx);
      return Number(value) || 0;
    };
    const { op, a, b, min, max } = src.params;
    const result = computeMath(op, read(a, "a"), read(b, "b"), min, max);
    numMemo.set(src.id, result);
    return result;
  }

  function evalPort(nodeId: string, port: string): boolean | undefined {
    const edge = incomingByNode.get(nodeId)?.find((e) => e.toPort === port);
    return edge ? evalBooleanNode(edge.from) : undefined;
  }

  function evalBooleanNode(nodeId: string): boolean {
    const cached = boolMemo.get(nodeId);
    if (cached !== undefined) return cached;
    const node = nodeMap.get(nodeId);
    if (!node || !consumeStep()) return false;

    let result = false;
    switch (node.type) {
      case "cond.chance":
        result = rollChance(ctx.state, node.params.probability);
        break;
      case "cond.compare":
        result = compareValues(
          node.params.op,
          resolveRefValue(node.params.left, ctx),
          resolveRefValue(node.params.right, ctx),
        );
        break;
      case "cond.element_is":
        result =
          (node.params.source === "attack" || node.params.source === undefined
            ? ctx.attackElement
            : ctx.cardDef.element) === node.params.element;
        break;
      case "cond.has_status": {
        const id =
          node.params.target === "self"
            ? ctx.ownerId
            : node.params.target === "attacker"
              ? ctx.actorId
              : (ctx.targetIds[0] ?? ctx.ownerId);
        const player = getPlayer(ctx.state, id);
        result = player ? hasStatus(player, currentStatusId(node.params.statusId)) : false;
        break;
      }
      case "cond.alive_count":
        result = compareValues(
          node.params.op,
          ctx.state.players.filter((p) => p.alive).length,
          node.params.count,
        );
        break;
      case "logic.and":
        result = (evalPort(node.id, "a") ?? false) && (evalPort(node.id, "b") ?? false);
        break;
      case "logic.or":
        result = (evalPort(node.id, "a") ?? false) || (evalPort(node.id, "b") ?? false);
        break;
      case "logic.not":
        result = !(evalPort(node.id, "a") ?? false);
        break;
      default:
        result = false;
    }
    boolMemo.set(nodeId, result);
    return result;
  }

  function followFlow(nodeId: string, portName: string): void {
    for (const edge of outgoingByNode.get(nodeId) ?? []) {
      if (edge.fromPort !== portName) continue;
      execFlowNode(edge.to);
      if (ctx.stepBudget.limitHit) return;
    }
  }

  function execFlowNode(nodeId: string): void {
    if (ctx.stepBudget.limitHit) return;
    const node = nodeMap.get(nodeId);
    if (!node || !consumeStep()) return;

    switch (node.type) {
      case "cond.chance":
      case "cond.compare":
      case "cond.element_is":
      case "cond.has_status":
      case "cond.alive_count":
        followFlow(node.id, evalBooleanNode(node.id) ? "true" : "false");
        return;
      case "logic.if":
        followFlow(node.id, evalPort(node.id, "condition") ? "then" : "else");
        return;
      case "action.deal_damage": {
        const amount = evalNumberPort(node.id, "amount", node.params.amount);
        const { ids, mode } = resolveTargetsForNode(node.id);
        const isSelfDamage = node.params.selfDamage === true || mode === "self";
        if (ctx.stageOffensiveActions) {
          ctx.stagedDamages.push({
            amount,
            element: node.params.element,
            kind: node.params.kind,
            ignoreDefense: node.params.ignoreDefense === true,
            isSelfDamage,
          });
        } else {
          for (const id of isSelfDamage ? [ctx.ownerId] : ids) {
            const target = isSelfDamage ? undefined : getPlayer(ctx.state, id);
            const { hitRate = 1 } = node.params;
            if (target?.alive && !rollHit(ctx.state, ctx.events, ctx.ownerId, target, hitRate)) {
              continue;
            }
            applyDirectDamage(
              ctx.state,
              ctx.events,
              ctx.ownerId,
              id,
              toHp(ctx.state, amount, node.params.kind),
              node.params.element,
              ctx.cardDef.id,
            );
          }
        }
        break;
      }
      case "action.heal": {
        const amount = evalNumberPort(node.id, "amount", node.params.amount);
        for (const id of resolveTargetsForNode(node.id).ids) {
          applyHealToPlayer(ctx.state, ctx.events, ctx.ownerId, id, amount, node.params.kind);
        }
        break;
      }
      case "action.resource": {
        const { resource, amount } = node.params;
        for (const id of resolveTargetsForNode(node.id).ids) {
          // HP の上限は全員同じなので、最大 HP を増やす古いカードは回復として扱う
          if (resource === "max_hp") {
            applyHealToPlayer(ctx.state, ctx.events, ctx.ownerId, id, amount, "flat");
          } else {
            applyResourceChange(ctx.state, ctx.events, ctx.ownerId, id, resource, amount);
          }
        }
        break;
      }
      case "action.draw":
        for (const id of resolveTargetsForNode(node.id).ids) {
          drawCardsForPlayer(ctx.state, ctx.events, ctx.registry, id, node.params.count, "effect");
        }
        break;
      case "action.discard": {
        const ids =
          node.params.target === "self" ? [ctx.ownerId] : resolveTargetsForNode(node.id).ids;
        for (const id of ids) {
          const target = getPlayer(ctx.state, id);
          for (let i = 0; target && i < node.params.count; i++) {
            discardRandomCard(ctx.state, ctx.events, target);
          }
        }
        break;
      }
      case "action.mitigate":
        ctx.defenseResult.mitigateFlat += node.params.amount ?? 0;
        ctx.defenseResult.mitigateRatio = Math.min(
          1,
          ctx.defenseResult.mitigateRatio + (node.params.ratio ?? 0),
        );
        break;
      case "action.reflect":
        if (elementMatchesFilter(ctx.attackElement, node.params.elements)) {
          ctx.defenseResult.reflected = node.params.to;
        }
        break;
      case "action.negate":
        if (
          elementMatchesFilter(ctx.attackElement, node.params.elements) &&
          rollChance(ctx.state, node.params.chance ?? 1)
        ) {
          ctx.defenseResult.negated = true;
        }
        break;
      case "action.instant_defeat":
        if (ctx.stageOffensiveActions) {
          ctx.stagedInstantDefeat = { bypassDefense: node.params.bypassDefense };
        }
        break;
      case "status.apply": {
        const { ids, mode } = resolveTargetsForNode(node.id);
        const { statusId, turns } = node.params;
        if (ctx.stageOffensiveActions && mode !== "self") {
          ctx.stagedStatuses.push({ statusId, turns });
        } else {
          for (const id of ids) {
            applyStatusToPlayer(
              ctx.state,
              ctx.events,
              ctx.registry,
              id,
              statusId,
              turns,
              ctx.ownerId,
            );
          }
        }
        break;
      }
      case "status.remove":
        for (const id of resolveTargetsForNode(node.id).ids) {
          removeStatusFromPlayer(
            ctx.state,
            ctx.events,
            ctx.registry,
            id,
            node.params.statusId,
            node.params.mode ?? "single",
          );
        }
        break;
      case "vfx.emit":
        pushEvent(ctx.state, ctx.events, {
          type: "vfx.emitted",
          actorId: ctx.hook === "defense.resolve" ? ctx.ownerId : ctx.actorId,
          targetId: ctx.targetIds[0] ?? ctx.ownerId,
          cardId: ctx.cardDef.id,
          element: ctx.cardDef.element,
          vfxPreset: ctx.cardDef.vfxPreset,
          message: `「${ctx.cardDef.name}」が光った`,
        });
        ctx.vfxEmitted = true;
        break;
      default:
        break;
    }
    followFlow(node.id, "flow");
  }

  for (const node of validation.graph.nodes) {
    if (node.type === "trigger.on_event" && node.params.event === ctx.hook) {
      execFlowNode(node.id);
      if (ctx.stepBudget.limitHit) return;
    }
  }
}

export function createContext(
  base: Pick<
    ExecutionContext,
    "state" | "events" | "registry" | "stepBudget" | "hook" | "actorId" | "ownerId" | "cardDef"
  > &
    Partial<ExecutionContext>,
): ExecutionContext {
  return {
    targetIds: [],
    targetScope: "none",
    attackElement: "none",
    damageAmount: 0,
    chainDepth: 0,
    stageOffensiveActions: false,
    stagedDamages: [],
    stagedInstantDefeat: null,
    stagedStatuses: [],
    defenseResult: { mitigateFlat: 0, mitigateRatio: 0, negated: false, reflected: null },
    vfxEmitted: false,
    ...base,
  };
}
