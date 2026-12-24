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
import type { Element } from "../types";
import { nextFloat, nextInt, nextWeightedIndex } from "./prng";
import type {
  BattleEvent,
  CardDefinition,
  EffectRegistry,
  MatchState,
  PendingStatusApplication,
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
  reflected: boolean;
  reflectRatio: number;
  dodged: boolean;
}

export interface StagedDamageEffect {
  amount: number;
  element: Element;
  kind: DamageKind;
  ignoreDefense: boolean;
  targetIds: string[];
  isSelfDamage: boolean;
}

export interface ExecutionContext {
  state: MatchState;
  events: BattleEvent[];
  registry: EffectRegistry;
  hook: EventHook;
  actorId: string;
  ownerId: string;
  statusId?: string;
  cardDef?: CardDefinition;
  selectedTargetId?: string;
  targetIds: string[];
  targetScope: TargetScope;
  attackElement: Element;
  defenseElement: Element;
  damageAmount: number;
  stepBudget: StepBudget;
  chainDepth: number;
  /** True when evaluating a card during action_select that may stage a PendingAttack. */
  stageOffensiveActions?: boolean;
  stagedDamages: StagedDamageEffect[];
  stagedInstantDefeat: { targetIds: string[]; bypassDefense: boolean } | null;
  stagedStatuses: Array<PendingStatusApplication & { targetIds: string[] }>;
  defenseResult: DefenseEvalResult;
  actionCanceled: boolean;
  actionFizzled: boolean;
  targetRandomized: boolean;
  damageSplitTriggered: boolean;
  vfxEmitted: boolean;
}

export function createStepBudget(maxSteps: number): StepBudget {
  return { used: 0, max: Math.max(1, maxSteps), limitHit: false };
}

export function pushEvent(
  state: MatchState,
  events: BattleEvent[],
  partial: Omit<BattleEvent, "seq" | "turn">,
): BattleEvent {
  state.lastEventSeq += 1;
  const event: BattleEvent = {
    seq: state.lastEventSeq,
    turn: state.turn,
    ...partial,
    players: state.players.map((p) => ({
      id: p.id,
      hp: p.hp,
      maxHp: p.maxHp,
      mp: p.mp,
      gold: p.gold,
      handCount: p.hand.length,
      alive: p.alive,
      statuses: p.statuses.map((status) => ({ ...status })),
    })),
  };
  events.push(event);
  return event;
}

function getPlayer(state: MatchState, id: string | undefined): PlayerState | undefined {
  if (!id) return undefined;
  return state.players.find((p) => p.id === id);
}

function getEnemyPlayers(state: MatchState, actor: PlayerState): PlayerState[] {
  return state.players.filter((p) => {
    if (!p.alive || p.id === actor.id) return false;
    if (actor.teamId && p.teamId && actor.teamId === p.teamId) return false;
    return true;
  });
}

function getCardPoolIds(state: MatchState, registry: EffectRegistry): string[] {
  return Object.values(registry.cards)
    .filter((card) => state.config.allowExceptionCards || card.tier !== "exception")
    .map((card) => card.id);
}

export function drawCardsForPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  playerId: string,
  count: number,
  reason = "draw",
): string[] {
  const player = getPlayer(state, playerId);
  if (!player?.alive || count <= 0) return [];
  const poolIds = getCardPoolIds(state, registry);
  if (poolIds.length === 0) return [];
  const weights = poolIds.map((id) => Math.max(0, registry.cards[id]?.drawWeight ?? 1));
  const drawn: string[] = [];

  for (let i = 0; i < count; i++) {
    if (player.hand.length >= state.config.maxHandSize) {
      break;
    }
    const pick = nextWeightedIndex(state, weights);
    state.prngState = pick.prngState;
    const cardId = poolIds[pick.value];
    if (!cardId) continue;
    player.hand.push(cardId);
    drawn.push(cardId);
    const cardName = registry.cards[cardId]?.name ?? cardId;
    pushEvent(state, events, {
      type: "card.drawn",
      actorId: player.id,
      targetId: player.id,
      cardId,
      reason,
      message: `${player.name}は「${cardName}」を引いた`,
    });
  }
  return drawn;
}

export function applyStatusToPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  targetId: string,
  statusId: string,
  turns: number,
  ownerId: string,
  stacks = 1,
): void {
  const target = getPlayer(state, targetId);
  if (!target?.alive || turns <= 0) return;

  const statusDef = registry.statuses[statusId];
  const maxStacks = statusDef?.maxStacks ?? 3;
  const existing = target.statuses.find((s) => s.statusId === statusId);
  if (existing) {
    existing.remainingTurns = Math.max(existing.remainingTurns, turns);
    existing.stacks = Math.min(maxStacks, existing.stacks + stacks);
    existing.ownerId = ownerId;
  } else {
    target.statuses.push({
      statusId,
      remainingTurns: turns,
      stacks: Math.min(maxStacks, stacks),
      ownerId,
    });
  }

  const label = statusDef?.name ?? statusId;
  pushEvent(state, events, {
    type: "status.applied",
    actorId: ownerId,
    targetId: target.id,
    statusId,
    amount: turns,
    element: statusDef?.element ?? "none",
    vfxPreset: statusDef?.vfxPreset,
    message: `${target.name}に「${label}」（${turns}ターン）が付与された`,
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
  if (!target || target.statuses.length === 0) return;

  const positiveIds = new Set(["taunt_redirect", "stealth_untargetable", "damage_split"]);
  const removedIds: string[] = [];

  if (mode === "all") {
    for (const s of target.statuses) removedIds.push(s.statusId);
    target.statuses = [];
  } else if (mode === "all_negative") {
    const keep: typeof target.statuses = [];
    for (const s of target.statuses) {
      if (positiveIds.has(s.statusId)) {
        keep.push(s);
      } else {
        removedIds.push(s.statusId);
      }
    }
    target.statuses = keep;
  } else {
    const keep: typeof target.statuses = [];
    let removedOne = false;
    for (const s of target.statuses) {
      if (!removedOne && s.statusId === statusId) {
        removedIds.push(s.statusId);
        removedOne = true;
      } else {
        keep.push(s);
      }
    }
    target.statuses = keep;
  }

  for (const id of removedIds) {
    const label = registry.statuses[id]?.name ?? id;
    pushEvent(state, events, {
      type: "status.removed",
      targetId: target.id,
      statusId: id,
      message: `${target.name}の「${label}」が解除された`,
    });
  }
}

export function decrementStatusOnPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  targetId: string,
  statusId: string,
  amount = 1,
): void {
  const target = getPlayer(state, targetId);
  if (!target) return;
  const idx = target.statuses.findIndex((s) => s.statusId === statusId);
  if (idx === -1) return;
  const status = target.statuses[idx];
  if (!status) return;
  status.remainingTurns -= amount;
  if (status.remainingTurns <= 0) {
    target.statuses.splice(idx, 1);
    const label = registry.statuses[statusId]?.name ?? statusId;
    pushEvent(state, events, {
      type: "status.expired",
      targetId: target.id,
      statusId,
      message: `${target.name}の「${label}」が切れた`,
    });
  }
}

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
  pushEvent(state, events, {
    type: "player.defeated",
    actorId,
    targetId: target.id,
    reason,
    message: `${target.name}は倒れた！`,
  });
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
  const amount = Math.max(0, Math.round(kind === "percent" ? target.maxHp * rawAmount : rawAmount));
  if (amount <= 0) return;

  const hasHellDisease = target.statuses.some(
    (s) => s.statusId === "hell_disease" && s.remainingTurns > 0,
  );
  if (hasHellDisease) {
    // Hell disease inverts healing into damage.
    target.hp = Math.max(0, target.hp - amount);
    pushEvent(state, events, {
      type: "heal.inverted",
      actorId,
      targetId: target.id,
      amount,
      reason: "hell_disease",
      message: `地獄病により${target.name}への回復が${amount}ダメージに反転した！`,
    });
    if (target.hp <= 0) {
      markPlayerDefeated(state, events, target, actorId, "hell_disease");
    }
    return;
  }

  const prev = target.hp;
  target.hp = Math.min(target.maxHp, target.hp + amount);
  const gained = target.hp - prev;
  pushEvent(state, events, {
    type: "heal.applied",
    actorId,
    targetId: target.id,
    amount: gained,
    message: `${target.name}のHPが${gained}回復した（${target.hp}/${target.maxHp}）`,
  });
}

export function applyResourceChange(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  targetId: string,
  resource: "mp" | "gold" | "max_hp",
  delta: number,
): void {
  const target = getPlayer(state, targetId);
  if (!target?.alive) return;
  const rounded = Math.round(delta);
  if (rounded === 0) return;

  if (resource === "mp") {
    target.mp = Math.max(0, Math.min(target.maxMp, target.mp + rounded));
  } else if (resource === "gold") {
    target.gold = Math.max(0, target.gold + rounded);
  } else {
    target.maxHp = Math.max(1, Math.min(state.config.maxHpCap, target.maxHp + rounded));
    if (rounded > 0) {
      target.hp = Math.min(target.maxHp, target.hp + rounded);
    } else {
      target.hp = Math.min(target.hp, target.maxHp);
    }
  }

  const label = resource === "mp" ? "MP" : resource === "gold" ? "¥" : "最大HP";
  const sign = rounded > 0 ? `+${rounded}` : `${rounded}`;
  pushEvent(state, events, {
    type: "resource.changed",
    actorId,
    targetId: target.id,
    amount: rounded,
    reason: resource,
    message: `${target.name}の${label}が${sign}変化した`,
    meta: { resource, mp: target.mp, gold: target.gold, maxHp: target.maxHp },
  });
}

export function applyDirectDamage(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  targetId: string,
  rawAmount: number,
  element: Element,
  kind: DamageKind,
  reason = "damage",
): number {
  const target = getPlayer(state, targetId);
  if (!target?.alive) return 0;
  const amount = Math.max(0, Math.round(kind === "percent" ? target.maxHp * rawAmount : rawAmount));
  if (amount <= 0) return 0;

  target.hp = Math.max(0, target.hp - amount);
  pushEvent(state, events, {
    type: "damage.applied",
    actorId,
    targetId: target.id,
    amount,
    element,
    reason,
    message: `${target.name}は${amount}ダメージを受けた（残りHP: ${target.hp}）`,
  });
  if (target.hp <= 0) {
    markPlayerDefeated(state, events, target, actorId, reason);
  }
  return amount;
}

function resolveRefValue(raw: number | string, ctx: ExecutionContext): number | string {
  if (typeof raw === "number") return raw;
  switch (raw) {
    case "$event.targetScope":
      return ctx.targetScope;
    case "$event.element":
      return ctx.attackElement;
    case "$event.damage":
      return ctx.damageAmount;
    case "$status.ownerId":
      return ctx.ownerId;
    case "$actor.id":
      return ctx.actorId;
    case "$actor.hp":
      return getPlayer(ctx.state, ctx.actorId)?.hp ?? 0;
    case "$actor.mp":
      return getPlayer(ctx.state, ctx.actorId)?.mp ?? 0;
    case "$actor.gold":
      return getPlayer(ctx.state, ctx.actorId)?.gold ?? 0;
    case "$target.hp":
      return getPlayer(ctx.state, ctx.selectedTargetId ?? ctx.targetIds[0])?.hp ?? 0;
    case "$target.mp":
      return getPlayer(ctx.state, ctx.selectedTargetId ?? ctx.targetIds[0])?.mp ?? 0;
    case "$aliveCount":
      return ctx.state.players.filter((p) => p.alive).length;
    default:
      return raw;
  }
}

function compareValues(op: CompareOp, left: number | string, right: number | string): boolean {
  if (typeof left === "number" && typeof right === "number") {
    switch (op) {
      case "==":
        return left === right;
      case "!=":
        return left !== right;
      case "<":
        return left < right;
      case "<=":
        return left <= right;
      case ">":
        return left > right;
      case ">=":
        return left >= right;
    }
  }
  switch (op) {
    case "==":
      return String(left) === String(right);
    case "!=":
      return String(left) !== String(right);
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
    case "clamp": {
      const lo = min ?? 0;
      const hi = max ?? b;
      return Math.max(lo, Math.min(hi, a));
    }
  }
}

function selectTargets(mode: TargetSelectMode, ctx: ExecutionContext): string[] {
  const actor = getPlayer(ctx.state, ctx.actorId);
  if (!actor) return [];

  switch (mode) {
    case "self":
      return [actor.id];
    case "attacker":
      return ctx.actorId ? [ctx.actorId] : [];
    case "selected":
      if (ctx.selectedTargetId) return [ctx.selectedTargetId];
      if (ctx.targetIds.length > 0) return [...ctx.targetIds];
      return [];
    case "all_enemies":
      return getEnemyPlayers(ctx.state, actor).map((p) => p.id);
    case "all_alive":
      return ctx.state.players.filter((p) => p.alive).map((p) => p.id);
    case "random_enemy": {
      const enemies = getEnemyPlayers(ctx.state, actor);
      if (enemies.length === 0) return [];
      const pick = nextInt(ctx.state, enemies.length);
      ctx.state.prngState = pick.prngState;
      const chosen = enemies[pick.value];
      return chosen ? [chosen.id] : [];
    }
  }
}

function elementMatchesFilter(element: Element, filter?: Element[]): boolean {
  if (!filter || filter.length === 0) return true;
  return filter.includes(element);
}

/**
 * Pure DAG interpreter for EffectGraphV1.
 * Evaluates all nodes reachable from `trigger.on_event` matching `ctx.hook`,
 * enforcing `ctx.stepBudget` and `config.engineMaxChainDepth`.
 */
export function evaluateEffectGraph(graph: EffectGraphV1, ctx: ExecutionContext): void {
  if (ctx.chainDepth > ctx.state.config.engineMaxChainDepth) {
    pushEvent(ctx.state, ctx.events, {
      type: "engine.limit_hit",
      actorId: ctx.actorId,
      reason: "max_chain_depth",
      message: "イベント連鎖深度の上限に達したため処理を中断した",
    });
    return;
  }

  const validation = validateEffectGraph(graph);
  if (!validation.ok) {
    return;
  }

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
    if (ctx.stepBudget.used > ctx.stepBudget.max) {
      if (!ctx.stepBudget.limitHit) {
        ctx.stepBudget.limitHit = true;
        pushEvent(ctx.state, ctx.events, {
          type: "engine.limit_hit",
          actorId: ctx.actorId,
          reason: "max_steps",
          message: "ノード評価ステップ数の上限に達したため処理を中断した",
        });
      }
      return false;
    }
    return true;
  }

  function resolveTargetsForNode(nodeId: string): { ids: string[]; mode: TargetSelectMode | null } {
    const incoming = incomingByNode.get(nodeId) ?? [];
    for (const edge of incoming) {
      if (edge.toPort !== "target") continue;
      const src = nodeMap.get(edge.from);
      if (src?.type === "target.select") {
        return { ids: selectTargets(src.params.mode, ctx), mode: src.params.mode };
      }
    }
    return {
      ids:
        ctx.targetIds.length > 0
          ? [...ctx.targetIds]
          : ctx.selectedTargetId
            ? [ctx.selectedTargetId]
            : [ctx.actorId],
      mode: null,
    };
  }

  function evalNumberPort(nodeId: string, portName: string, fallback: number): number {
    const incoming = incomingByNode.get(nodeId) ?? [];
    const edge = incoming.find((e) => e.toPort === portName);
    if (!edge) return fallback;
    const cached = numMemo.get(edge.from);
    if (cached !== undefined) return cached;
    const src = nodeMap.get(edge.from);
    if (!src || !consumeStep()) return fallback;

    if (src.type === "math.op") {
      const aRaw =
        src.params.a !== undefined
          ? resolveRefValue(src.params.a, ctx)
          : evalNumberPort(src.id, "a", 0);
      const bRaw =
        src.params.b !== undefined
          ? resolveRefValue(src.params.b, ctx)
          : evalNumberPort(src.id, "b", 0);
      const result = computeMath(
        src.params.op,
        typeof aRaw === "number" ? aRaw : Number(aRaw) || 0,
        typeof bRaw === "number" ? bRaw : Number(bRaw) || 0,
        src.params.min,
        src.params.max,
      );
      numMemo.set(src.id, result);
      return result;
    }
    return fallback;
  }

  function evalBooleanNode(nodeId: string): boolean {
    const cached = boolMemo.get(nodeId);
    if (cached !== undefined) return cached;
    const node = nodeMap.get(nodeId);
    if (!node || !consumeStep()) return false;

    let result = false;
    switch (node.type) {
      case "cond.chance": {
        const sample = nextFloat(ctx.state);
        ctx.state.prngState = sample.prngState;
        result = sample.value < node.params.probability;
        break;
      }
      case "cond.compare": {
        const left = resolveRefValue(node.params.left, ctx);
        const right = resolveRefValue(node.params.right, ctx);
        result = compareValues(node.params.op, left, right);
        break;
      }
      case "cond.element_is": {
        const el =
          node.params.source === "defense"
            ? ctx.defenseElement
            : node.params.source === "card"
              ? (ctx.cardDef?.element ?? ctx.attackElement)
              : ctx.attackElement;
        result = el === node.params.element;
        break;
      }
      case "cond.has_status": {
        const targetId =
          node.params.target === "self"
            ? ctx.ownerId
            : node.params.target === "attacker"
              ? ctx.actorId
              : (ctx.selectedTargetId ?? ctx.targetIds[0] ?? ctx.ownerId);
        const target = getPlayer(ctx.state, targetId);
        result = Boolean(
          target?.statuses.some((s) => s.statusId === node.params.statusId && s.remainingTurns > 0),
        );
        break;
      }
      case "cond.alive_count": {
        const alive = ctx.state.players.filter((p) => p.alive).length;
        result = compareValues(node.params.op, alive, node.params.count);
        break;
      }
      case "logic.and": {
        const incoming = incomingByNode.get(node.id) ?? [];
        const aEdge = incoming.find((e) => e.toPort === "a");
        const bEdge = incoming.find((e) => e.toPort === "b");
        result =
          (aEdge ? evalBooleanNode(aEdge.from) : false) &&
          (bEdge ? evalBooleanNode(bEdge.from) : false);
        break;
      }
      case "logic.or": {
        const incoming = incomingByNode.get(node.id) ?? [];
        const aEdge = incoming.find((e) => e.toPort === "a");
        const bEdge = incoming.find((e) => e.toPort === "b");
        result =
          (aEdge ? evalBooleanNode(aEdge.from) : false) ||
          (bEdge ? evalBooleanNode(bEdge.from) : false);
        break;
      }
      case "logic.not": {
        const incoming = incomingByNode.get(node.id) ?? [];
        const aEdge = incoming.find((e) => e.toPort === "a");
        result = aEdge ? !evalBooleanNode(aEdge.from) : true;
        break;
      }
      default:
        result = false;
    }

    boolMemo.set(nodeId, result);
    return result;
  }

  function followFlow(nodeId: string, portName: string): void {
    const outgoing = outgoingByNode.get(nodeId) ?? [];
    for (const edge of outgoing) {
      if (edge.fromPort === portName) {
        execFlowNode(edge.to);
        if (ctx.stepBudget.limitHit) return;
      }
    }
  }

  function execFlowNode(nodeId: string): void {
    if (ctx.stepBudget.limitHit) return;
    const node = nodeMap.get(nodeId);
    if (!node || !consumeStep()) return;

    switch (node.type) {
      case "trigger.on_event": {
        followFlow(node.id, "flow");
        break;
      }
      case "cond.chance":
      case "cond.compare":
      case "cond.element_is":
      case "cond.has_status":
      case "cond.alive_count": {
        const passed = evalBooleanNode(node.id);
        followFlow(node.id, passed ? "true" : "false");
        break;
      }
      case "logic.if": {
        const incoming = incomingByNode.get(node.id) ?? [];
        const condEdge = incoming.find((e) => e.toPort === "condition");
        const passed = condEdge ? evalBooleanNode(condEdge.from) : false;
        followFlow(node.id, passed ? "then" : "else");
        break;
      }
      case "target.redirect": {
        if (ctx.hook === "target.resolve" && ctx.targetScope === "single") {
          const newTargetId = String(resolveRefValue(node.params.newTarget, ctx));
          const reason = node.params.reason ?? "target_redirect";
          const actor = getPlayer(ctx.state, ctx.actorId);
          const newTarget = getPlayer(ctx.state, newTargetId);
          const isTeammate =
            Boolean(actor?.teamId) &&
            Boolean(newTarget?.teamId) &&
            actor?.teamId === newTarget?.teamId;
          if (newTarget?.alive && newTarget.id !== ctx.actorId && !isTeammate) {
            const oldTarget = ctx.targetIds[0];
            if (oldTarget !== newTarget.id) {
              ctx.targetIds = [newTarget.id];
              ctx.selectedTargetId = newTarget.id;
              if (reason === "flash") {
                ctx.targetRandomized = true;
                pushEvent(ctx.state, ctx.events, {
                  type: "target.randomized",
                  actorId: ctx.actorId,
                  targetId: newTarget.id,
                  statusId: "flash",
                  reason,
                  message: `閃光により攻撃対象が${newTarget.name}へランダム変更された！`,
                });
              } else {
                pushEvent(ctx.state, ctx.events, {
                  type: "target.redirected",
                  actorId: ctx.actorId,
                  targetId: newTarget.id,
                  statusId: reason,
                  reason,
                  message: `挑発により攻撃対象が${newTarget.name}へ引き寄せられた！`,
                  meta: { previousTargetId: oldTarget },
                });
              }
            }
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "target.exclude": {
        if (ctx.hook === "target.resolve" && ctx.targetScope === "single") {
          const excludeId = node.params.target
            ? String(resolveRefValue(node.params.target, ctx))
            : ctx.ownerId;
          const reason = node.params.reason ?? "stealth_untargetable";
          if (ctx.targetIds.includes(excludeId)) {
            ctx.targetIds = ctx.targetIds.filter((id) => id !== excludeId);
            const excludedPlayer = getPlayer(ctx.state, excludeId);
            pushEvent(ctx.state, ctx.events, {
              type: "target.excluded",
              actorId: ctx.actorId,
              targetId: excludeId,
              statusId: reason,
              reason,
              message: `${excludedPlayer?.name ?? excludeId}は隠密により単体対象から除外された`,
            });
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.deal_damage": {
        const amount = evalNumberPort(node.id, "amount", node.params.amount);
        const resolved = resolveTargetsForNode(node.id);
        const isSelfDamage = node.params.selfDamage === true || resolved.mode === "self";
        const targets = isSelfDamage ? [ctx.ownerId] : resolved.ids;

        if (ctx.stageOffensiveActions) {
          ctx.stagedDamages.push({
            amount,
            element: node.params.element,
            kind: node.params.kind,
            ignoreDefense: node.params.ignoreDefense === true,
            targetIds: targets,
            isSelfDamage,
          });
        } else if (ctx.hook === "action.declared" && ctx.statusId === "cold") {
          // Cold status cancels the declared action (fizzle).
          ctx.actionCanceled = true;
          ctx.actionFizzled = true;
          pushEvent(ctx.state, ctx.events, {
            type: "action.fizzled",
            actorId: ctx.actorId,
            statusId: "cold",
            reason: "cold",
            message: `${getPlayer(ctx.state, ctx.actorId)?.name ?? ctx.actorId}は風邪で行動が不発になった！`,
          });
        } else {
          for (const tid of targets) {
            applyDirectDamage(
              ctx.state,
              ctx.events,
              ctx.ownerId,
              tid,
              amount,
              node.params.element,
              node.params.kind,
              ctx.statusId ?? ctx.cardDef?.id ?? "effect",
            );
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.heal": {
        const amount = evalNumberPort(node.id, "amount", node.params.amount);
        const resolved = resolveTargetsForNode(node.id);
        for (const tid of resolved.ids) {
          applyHealToPlayer(ctx.state, ctx.events, ctx.ownerId, tid, amount, node.params.kind);
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.resource": {
        const resolved = resolveTargetsForNode(node.id);
        for (const tid of resolved.ids) {
          applyResourceChange(
            ctx.state,
            ctx.events,
            ctx.ownerId,
            tid,
            node.params.resource,
            node.params.amount,
          );
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.draw": {
        const resolved = resolveTargetsForNode(node.id);
        for (const tid of resolved.ids) {
          drawCardsForPlayer(
            ctx.state,
            ctx.events,
            ctx.registry,
            tid,
            node.params.count,
            ctx.cardDef?.id ?? "effect",
          );
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.discard": {
        const resolved =
          node.params.target === "self"
            ? { ids: [ctx.ownerId] }
            : node.params.target === "random"
              ? { ids: ctx.targetIds }
              : resolveTargetsForNode(node.id);
        for (const tid of resolved.ids) {
          const target = getPlayer(ctx.state, tid);
          if (!target || target.hand.length === 0) continue;
          for (let i = 0; i < node.params.count; i++) {
            if (target.hand.length === 0) break;
            const pick = nextInt(ctx.state, target.hand.length);
            ctx.state.prngState = pick.prngState;
            const [discarded] = target.hand.splice(pick.value, 1);
            if (discarded) {
              ctx.state.discardPile.push(discarded);
              pushEvent(ctx.state, ctx.events, {
                type: "card.discarded",
                actorId: ctx.ownerId,
                targetId: target.id,
                cardId: discarded,
                message: `${target.name}は手札を1枚捨てた`,
              });
            }
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.mitigate": {
        if (elementMatchesFilter(ctx.attackElement, node.params.elements)) {
          if (node.params.amount !== undefined) {
            ctx.defenseResult.mitigateFlat += node.params.amount;
          }
          if (node.params.ratio !== undefined) {
            ctx.defenseResult.mitigateRatio = Math.min(
              1,
              ctx.defenseResult.mitigateRatio + node.params.ratio,
            );
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.reflect": {
        if (elementMatchesFilter(ctx.attackElement, node.params.elements)) {
          ctx.defenseResult.reflected = true;
          ctx.defenseResult.reflectRatio = Math.max(
            ctx.defenseResult.reflectRatio,
            node.params.ratio,
          );
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.negate": {
        if (elementMatchesFilter(ctx.attackElement, node.params.elements)) {
          const chance = node.params.chance ?? 1;
          let success = chance >= 1;
          if (!success) {
            const sample = nextFloat(ctx.state);
            ctx.state.prngState = sample.prngState;
            success = sample.value < chance;
          }
          if (success) {
            if (ctx.statusId === "fog") {
              ctx.defenseResult.dodged = true;
            } else {
              ctx.defenseResult.negated = true;
            }
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "action.instant_defeat": {
        const resolved = resolveTargetsForNode(node.id);
        if (ctx.stageOffensiveActions) {
          ctx.stagedInstantDefeat = {
            targetIds: resolved.ids,
            bypassDefense: node.params.bypassDefense,
          };
        } else {
          for (const tid of resolved.ids) {
            const target = getPlayer(ctx.state, tid);
            if (!target?.alive) continue;
            pushEvent(ctx.state, ctx.events, {
              type: "damage.instant_defeat",
              actorId: ctx.ownerId,
              targetId: target.id,
              cardId: ctx.cardDef?.id,
              message: `${target.name}は即死効果を受けた！`,
            });
            markPlayerDefeated(ctx.state, ctx.events, target, ctx.ownerId, "instant_defeat");
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "status.apply": {
        const resolved = resolveTargetsForNode(node.id);
        if (ctx.stageOffensiveActions && resolved.mode !== "self") {
          ctx.stagedStatuses.push({
            statusId: node.params.statusId,
            turns: node.params.turns,
            stacks: node.params.stacks ?? 1,
            ownerId: ctx.ownerId,
            targetIds: resolved.ids,
          });
        } else {
          for (const tid of resolved.ids) {
            applyStatusToPlayer(
              ctx.state,
              ctx.events,
              ctx.registry,
              tid,
              node.params.statusId,
              node.params.turns,
              ctx.ownerId,
              node.params.stacks ?? 1,
            );
          }
        }
        followFlow(node.id, "flow");
        break;
      }
      case "status.remove": {
        const resolved = resolveTargetsForNode(node.id);
        for (const tid of resolved.ids) {
          removeStatusFromPlayer(
            ctx.state,
            ctx.events,
            ctx.registry,
            tid,
            node.params.statusId,
            node.params.mode ?? "single",
          );
        }
        followFlow(node.id, "flow");
        break;
      }
      case "status.decrement": {
        decrementStatusOnPlayer(
          ctx.state,
          ctx.events,
          ctx.registry,
          ctx.ownerId,
          node.params.statusId,
          node.params.amount,
        );
        followFlow(node.id, "flow");
        break;
      }
      case "vfx.emit": {
        const vfxPreset =
          ctx.cardDef?.vfxPreset ??
          (ctx.statusId ? ctx.registry.statuses[ctx.statusId]?.vfxPreset : undefined);
        if (vfxPreset) {
          pushEvent(ctx.state, ctx.events, {
            type: "vfx.emitted",
            actorId: ctx.actorId,
            targetId: ctx.targetIds[0] ?? ctx.selectedTargetId ?? ctx.ownerId,
            cardId: ctx.cardDef?.id,
            statusId: ctx.statusId,
            element: ctx.cardDef?.element ?? ctx.attackElement,
            vfxPreset,
            message: `${ctx.cardDef?.name ?? ctx.statusId ?? "演出"}のエフェクトが発動した`,
          });
          ctx.vfxEmitted = true;
        }
        followFlow(node.id, "flow");
        break;
      }
      default: {
        followFlow(node.id, "flow");
        break;
      }
    }
  }

  for (const node of validation.graph.nodes) {
    if (node.type === "trigger.on_event" && node.params.event === ctx.hook) {
      execFlowNode(node.id);
      if (ctx.stepBudget.limitHit) return;
    }
  }
}

export function createBaseContext(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  stepBudget: StepBudget,
  overrides: Partial<ExecutionContext> & {
    hook: EventHook;
    actorId: string;
    ownerId: string;
  },
): ExecutionContext {
  return {
    state,
    events,
    registry,
    targetIds: [],
    targetScope: "none",
    attackElement: "none",
    defenseElement: "none",
    damageAmount: 0,
    stepBudget,
    chainDepth: 0,
    stagedDamages: [],
    stagedInstantDefeat: null,
    stagedStatuses: [],
    defenseResult: {
      mitigateFlat: 0,
      mitigateRatio: 0,
      negated: false,
      reflected: false,
      reflectRatio: 1,
      dodged: false,
    },
    actionCanceled: false,
    actionFizzled: false,
    targetRandomized: false,
    damageSplitTriggered: false,
    vfxEmitted: false,
    ...overrides,
  };
}

/**
 * Triggers all active status plugins on a specific player for the given hook.
 */
export function runStatusesHookForPlayer(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  stepBudget: StepBudget,
  playerId: string,
  hook: EventHook,
  extra?: Partial<ExecutionContext>,
): ExecutionContext {
  const ctx = createBaseContext(state, events, registry, stepBudget, {
    hook,
    actorId: extra?.actorId ?? playerId,
    ownerId: playerId,
    ...extra,
  });

  const player = getPlayer(state, playerId);
  if (!player?.alive) return ctx;

  // Snapshot statuses so decrement/remove during iteration is safe.
  const snapshot = [...player.statuses];
  for (const active of snapshot) {
    const def = registry.statuses[active.statusId];
    if (!def) continue;
    ctx.statusId = active.statusId;
    ctx.ownerId = player.id;
    evaluateEffectGraph(def.effectGraph, ctx);
    if (stepBudget.limitHit) break;
  }
  return ctx;
}
