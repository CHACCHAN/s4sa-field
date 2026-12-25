import type { Element } from "../types";
import {
  applyDirectDamage,
  applyResourceChange,
  applyStatusToPlayer,
  createContext,
  createStepBudget,
  drawCardsForPlayer,
  evaluateEffectGraph,
  getEnemyPlayers,
  giveCard,
  isAlly,
  isDoom,
  markPlayerDefeated,
  pickRandom,
  pushEvent,
  rollChance,
  seenId,
  tickBlessings,
  tickDisease,
  toHp,
} from "./interpreter";
import { normalizeSeed } from "./prng";
import {
  canCombineGuards,
  canCombineWeapons,
  canGuardWith,
  canUseOnTurn,
  combineElements,
  type IncomingAttack,
} from "./rules";
import { hasStatus } from "./statuses";
import type {
  BattleEvent,
  CardDefinition,
  CreateInitialMatchStateInput,
  EffectRegistry,
  ExchangeSplit,
  HandCard,
  MaskedMatchView,
  MatchState,
  PendingAttack,
  PlayerCommand,
  PlayerSnapshot,
  PlayerState,
  StatusDefinition,
  StepResult,
} from "./types";

function cloneAttack(attack: PendingAttack): PendingAttack {
  return {
    ...attack,
    extraCardIds: [...attack.extraCardIds],
    targetPlayerIds: [...attack.targetPlayerIds],
    statuses: attack.statuses.map((status) => ({ ...status })),
  };
}

function cloneState(state: MatchState): MatchState {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      hand: p.hand.map((held) => ({ ...held })),
      statuses: p.statuses.map((status) => ({ ...status })),
    })),
    pendingAttack: state.pendingAttack ? cloneAttack(state.pendingAttack) : null,
    attackQueue: state.attackQueue.map(cloneAttack),
    config: { ...state.config },
  };
}

function getActivePlayer(state: MatchState): PlayerState {
  return (state.players[state.activePlayerIndex] ?? state.players[0]) as PlayerState;
}

/** いま選ぶのを待たれている人 */
export function getWaitingPlayer(state: MatchState): PlayerState | null {
  if (state.phase === "defense_prompt" && state.pendingAttack) {
    const { targetPlayerIds, currentDefenseIndex } = state.pendingAttack;
    return state.players.find((p) => p.id === targetPlayerIds[currentDefenseIndex]) ?? null;
  }
  return state.phase === "action_select" ? getActivePlayer(state) : null;
}

/** 決着がついたか。最後の 1 人か、最後の 1 チームが勝つ。 */
function checkWinner(state: MatchState, events: BattleEvent[]): boolean {
  if (state.phase === "finished") return true;
  const alive = state.players.filter((p) => p.alive);
  const [first] = alive;
  if (first && !alive.every((p) => isAlly(first, p))) return false;

  state.phase = "finished";
  state.pendingAttack = null;
  state.attackQueue = [];
  state.winnerId = first?.id ?? null;
  state.winnerTeamId = first?.teamId ?? null;
  pushEvent(state, events, {
    type: "match.finished",
    targetId: first?.id,
    message: !first
      ? "全員が倒れ、引き分けになった"
      : first.teamId && alive.length > 1
        ? `チーム「${first.teamId}」の勝利！`
        : `${first.name}の勝利！`,
  });
  return true;
}

/**
 * そのカードを使える相手。1 人を狙うカードは、隠れている人を狙えない。
 * だれにでも使えるカードでは、自分がいつも先頭に来る。
 */
export function getValidTargets(
  state: MatchState,
  actorId: string,
  card: CardDefinition,
): string[] {
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor?.alive || !canUseOnTurn(card)) return [];
  if (card.targetScope === "self" || card.targetScope === "none") return [actorId];
  const enemies = getEnemyPlayers(state, actor);
  const reachable =
    card.targetScope === "aoe" ? enemies : enemies.filter((p) => !hasStatus(p, "stealth"));
  if (card.targetScope === "any") {
    const allies = state.players.filter((p) => p.alive && p.id !== actorId && isAlly(actor, p));
    return [actor, ...allies, ...reachable].map((p) => p.id);
  }
  return reachable.map((p) => p.id);
}

export function createInitialMatchState(input: CreateInitialMatchStateInput): MatchState {
  const { matchId, seed, config, registry } = input;
  const state: MatchState = {
    matchId,
    version: 1,
    lastEventSeq: 0,
    turn: 1,
    doomTurn: config.doomRound * input.players.length + 1,
    activePlayerIndex: 0,
    phase: "action_select",
    prngState: normalizeSeed(seed),
    players: input.players.map((p) => ({
      id: p.id,
      name: p.name,
      isCpu: p.isCpu ?? false,
      cpuProfile: p.cpuProfile,
      teamId: p.teamId,
      hp: config.defaultHp,
      mp: config.defaultMp,
      gold: config.defaultGold,
      hand: [],
      owed: 0,
      statuses: [],
      alive: true,
    })),
    pendingAttack: null,
    attackQueue: [],
    winnerId: null,
    winnerTeamId: null,
    config: { ...config },
  };
  for (const player of state.players) {
    drawCardsForPlayer(state, [], registry, player.id, config.initialHandSize, "initial");
  }
  return state;
}

/* ------------------------------------------------------------------ 番の進行 */

/** 使った分を授かり、病が働いて、次の人の番になる。 */
function finishTurn(state: MatchState, events: BattleEvent[], registry: EffectRegistry): void {
  const current = getActivePlayer(state);
  for (const player of state.players) {
    const count = player.owed;
    player.owed = 0;
    drawCardsForPlayer(state, events, registry, player.id, count, "refill");
  }
  tickDisease(state, events, registry, current);
  if (checkWinner(state, events)) return;

  const count = state.players.length;
  for (let offset = 1; offset <= count; offset++) {
    const index = (state.activePlayerIndex + offset) % count;
    if (state.players[index]?.alive) {
      state.activePlayerIndex = index;
      break;
    }
  }
  const wasDoom = isDoom(state);
  state.turn += 1;
  if (!wasDoom && isDoom(state)) {
    pushEvent(state, events, {
      type: "doom.started",
      message: "終末が訪れた。授かるのは武器だけになり、悪魔が忍び寄る…",
    });
  }
  const next = getActivePlayer(state);
  state.phase = "action_select";
  pushEvent(state, events, {
    type: "turn.started",
    actorId: next.id,
    message: `${next.name}の番`,
  });
  tickBlessings(state, events, registry, next);
}

/** 残っている攻撃を順に届け、だれかの選択が要るところで止まる。 */
function proceed(state: MatchState, events: BattleEvent[], registry: EffectRegistry): void {
  while (!checkWinner(state, events)) {
    const attack = state.pendingAttack;
    if (!attack) {
      state.pendingAttack = state.attackQueue.shift() ?? null;
      if (state.pendingAttack) continue;
      finishTurn(state, events, registry);
      return;
    }
    const targetId = attack.targetPlayerIds[attack.currentDefenseIndex];
    if (targetId === undefined) {
      state.pendingAttack = null;
      continue;
    }
    const target = state.players.find((p) => p.id === targetId);
    if (!target?.alive) {
      attack.currentDefenseIndex += 1;
      continue;
    }
    // 防げるカードが 1 枚も無くても、人には受け止める間を置く。何が来たのかを見てから進める
    if (attack.bypassDefense || (target.isCpu && !hasUsableGuard(target, attack, registry))) {
      strike(state, events, registry, attack, target, null);
      attack.currentDefenseIndex += 1;
      continue;
    }
    state.phase = "defense_prompt";
    pushEvent(state, events, {
      type: "defense.prompted",
      actorId: attack.sourcePlayerId,
      targetId: target.id,
      cardId: attack.sourceCardId,
      element: attack.element,
      amount: attack.baseDamage,
      message: `${target.name}は、どう防ぐか考えている`,
    });
    return;
  }
}

function hasUsableGuard(
  player: PlayerState,
  attack: IncomingAttack,
  registry: EffectRegistry,
): boolean {
  return player.hand.some((held) => {
    const card = registry.cards[seenId(held)];
    return card !== undefined && card.costMp <= player.mp && canGuardWith(card, attack);
  });
}

/* ------------------------------------------------------------------ 攻撃の結果 */

interface Guard {
  cardId?: string;
  flat: number;
  ratio: number;
  negated: boolean;
  reflected: "attacker" | "random" | null;
}

/** 攻撃を 1 人に当てる。 */
function strike(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  attack: PendingAttack,
  target: PlayerState,
  guard: Guard | null,
): void {
  if (guard?.reflected && bounce(state, events, attack, target, guard)) return;
  if (guard?.negated) {
    pushEvent(state, events, {
      type: "attack.negated",
      actorId: target.id,
      targetId: attack.sourcePlayerId,
      cardId: guard.cardId,
      element: attack.element,
      message: `${target.name}は攻撃を打ち消した！`,
    });
    return;
  }

  const mitigated = guard ? (attack.baseDamage - guard.flat) * (1 - guard.ratio) : null;
  let damage = Math.max(0, Math.round(mitigated ?? attack.baseDamage));
  if (!attack.instantDefeat && damage === 0) {
    pushEvent(state, events, {
      type: "attack.blocked",
      actorId: target.id,
      targetId: attack.sourcePlayerId,
      cardId: guard?.cardId,
      message: `${target.name}は攻撃を防ぎきった！`,
    });
    return;
  }

  // 闇の攻撃は、わずかでも通れば命を奪う
  if (attack.instantDefeat || attack.element === "dark") {
    pushEvent(state, events, {
      type: "damage.instant_defeat",
      actorId: attack.sourcePlayerId,
      targetId: target.id,
      cardId: attack.sourceCardId,
      element: attack.element,
      message:
        attack.element === "dark" && !attack.instantDefeat
          ? `${target.name}は闇に呑まれた！`
          : `${target.name}に一撃必殺が決まった！`,
    });
    markPlayerDefeated(state, events, target, attack.sourcePlayerId, "instant_defeat");
    return;
  }

  if (hasStatus(target, "taunt")) damage = Math.ceil(damage / 2);
  applyDamageWithSplit(state, events, attack, target, damage);
  for (const { statusId, turns } of attack.statuses) {
    applyStatusToPlayer(state, events, registry, target.id, statusId, turns, attack.sourcePlayerId);
  }
}

/** 攻撃をはね返す。届け先がないときや、何度もはね返ったときは false を返す。 */
function bounce(
  state: MatchState,
  events: BattleEvent[],
  attack: PendingAttack,
  defender: PlayerState,
  guard: Guard,
): boolean {
  const others = state.players.filter((p) => p.alive && !isAlly(defender, p));
  const next =
    guard.reflected === "random"
      ? pickRandom(state, others)
      : others.find((p) => p.id === attack.sourcePlayerId);
  if (!next) return false;
  if (attack.chainDepth + 1 >= state.config.engineMaxChainDepth) {
    pushEvent(state, events, {
      type: "engine.limit_hit",
      actorId: defender.id,
      reason: "max_chain_depth",
      message: "何度もはね返った攻撃は、力を失って消えた",
    });
    return true;
  }
  pushEvent(state, events, {
    type: "attack.reflected",
    actorId: defender.id,
    targetId: next.id,
    cardId: guard.cardId,
    element: attack.element,
    message:
      guard.reflected === "random"
        ? `${defender.name}が弾いた攻撃は、${next.name}へ飛んだ！`
        : `${defender.name}は攻撃をはね返した！`,
  });
  state.attackQueue.push({
    ...cloneAttack(attack),
    sourcePlayerId: defender.id,
    targetPlayerIds: [next.id],
    currentDefenseIndex: 0,
    chainDepth: attack.chainDepth + 1,
  });
  return true;
}

function applyDamageWithSplit(
  state: MatchState,
  events: BattleEvent[],
  attack: PendingAttack,
  target: PlayerState,
  amount: number,
): void {
  const { sourcePlayerId, sourceCardId, element } = attack;
  const sharers = !hasStatus(target, "split")
    ? []
    : state.players.filter((p) => p.alive && (!target.teamId || isAlly(target, p)));
  if (sharers.length < 2) {
    applyDirectDamage(state, events, sourcePlayerId, target.id, amount, element, sourceCardId);
    return;
  }
  pushEvent(state, events, {
    type: "damage.split",
    actorId: sourcePlayerId,
    targetId: target.id,
    amount,
    statusId: "split",
    message: `${amount}ダメージを、${target.teamId ? "味方" : "残っている"}${sharers.length}人で分け合った！`,
  });
  const share = Math.floor(amount / sharers.length);
  for (const sharer of sharers) {
    const extra = sharer.id === target.id ? amount - share * sharers.length : 0;
    applyDirectDamage(state, events, sourcePlayerId, sharer.id, share + extra, element, "split");
  }
}

/* ------------------------------------------------------------------ 手札を使う */

/** 手札から選んだ 1 枚。夢の中では、見えているカード（seen）と本当のカード（card）が違う */
interface Picked {
  held: HandCard;
  card: CardDefinition;
  seen: CardDefinition;
}

function pickFromHand(
  player: PlayerState,
  indexes: readonly number[],
  registry: EffectRegistry,
): Picked[] {
  if (new Set(indexes).size !== indexes.length) {
    throw new Error("Cannot use the same hand card twice");
  }
  return indexes.map((index) => {
    const held = player.hand[index];
    const card = held && registry.cards[held.id];
    const seen = held && registry.cards[seenId(held)];
    if (!held || !card || !seen) throw new Error(`Invalid cardIndex: ${index}`);
    return { held, card, seen };
  });
}

/** MP を払い、使った手札を片づける。奇跡は手元に残る。使った分は、番の終わりに授かる。 */
function spend(player: PlayerState, picked: readonly Picked[]): void {
  const cost = picked.reduce((sum, { card }) => sum + card.costMp, 0);
  if (player.mp < cost) throw new Error("Not enough MP");
  player.mp -= cost;
  player.owed += picked.length;
  for (const { held, card } of picked) {
    if (card.category === "miracle") held.kept = true;
    else player.hand = player.hand.filter((other) => other !== held);
  }
}

function takeTurn(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  actor: PlayerState,
  command: Extract<PlayerCommand, { type: "play_card" }>,
): void {
  const picked = pickFromHand(
    actor,
    [command.cardIndex, ...(command.extraCardIndexes ?? [])],
    registry,
  );
  const [first, second] = picked;
  if (!first) throw new Error("No card selected");
  if (first.seen.trade) {
    trade(state, events, registry, actor, first, second, command);
    return;
  }
  if (!canUseOnTurn(first.seen)) {
    throw new Error("Guard cards can only be used during defense_prompt");
  }
  if (!canCombineWeapons(picked.map(({ seen }) => seen))) {
    throw new Error("These cards cannot be stacked together");
  }
  // ＋攻より先に、主になる武器を置く
  const ordered = [...picked].sort((a, b) => Number(a.seen.isPlus) - Number(b.seen.isPlus));
  const lead = ordered[0] ?? first;
  const targets = aim(state, events, actor, lead.seen, command.targetPlayerId);
  spend(actor, ordered);

  const cards = ordered.map(({ card }) => card);
  for (const [nth, card] of cards.entries()) {
    pushEvent(state, events, {
      type: "action.declared",
      actorId: actor.id,
      targetId: targets[0],
      cardId: card.id,
      element: card.element,
      ...(nth > 0 ? { reason: "stack" } : {}),
      message:
        nth > 0
          ? `${actor.name}は「${card.name}」を重ねた！`
          : `${actor.name}は「${card.name}」を使った！`,
    });
  }

  const reached = redirectAndRoll(state, events, actor, lead.card, targets);
  const stepBudget = createStepBudget(state.config.engineMaxSteps);
  const contexts = cards.map((card) => {
    const ctx = createContext({
      state,
      events,
      registry,
      stepBudget,
      hook: "action.declared",
      actorId: actor.id,
      ownerId: actor.id,
      cardDef: card,
      targetIds: reached,
      targetScope: card.targetScope,
      attackElement: card.element,
      stageOffensiveActions: card.isAttack,
    });
    evaluateEffectGraph(card.effectGraph, ctx);
    return ctx;
  });

  const damages = contexts.flatMap((ctx) => ctx.stagedDamages);
  // 反動は先に受ける。とどめの一撃が相打ちにならないよう、反動では倒れない
  for (const { amount, element, kind } of damages.filter((damage) => damage.isSelfDamage)) {
    const hp = toHp(state, amount, kind);
    applyDirectDamage(state, events, actor.id, actor.id, hp, element, "drawback", 1);
  }

  const hits = damages.filter((damage) => !damage.isSelfDamage);
  const instant = contexts.find((ctx) => ctx.stagedInstantDefeat)?.stagedInstantDefeat ?? null;
  if (reached.length === 0 || (hits.length === 0 && !instant)) return;
  const element: Element =
    cards.length > 1 ? combineElements(cards) : (hits[0]?.element ?? lead.card.element);
  state.pendingAttack = {
    sourcePlayerId: actor.id,
    sourceCardId: lead.card.id,
    extraCardIds: cards.slice(1).map((card) => card.id),
    targetPlayerIds: reached,
    currentDefenseIndex: 0,
    element,
    baseDamage: Math.round(
      hits.reduce(
        (sum, hit) =>
          sum + (hit.kind === "percent" ? state.config.defaultHp * hit.amount : hit.amount),
        0,
      ),
    ),
    unblockable: hits.length > 0 && hits.every((hit) => hit.kind === "pierce"),
    instantDefeat: instant !== null,
    bypassDefense: instant
      ? instant.bypassDefense
      : hits.length > 0 && hits.every((hit) => hit.ignoreDefense),
    statuses: contexts.flatMap((ctx) => ctx.stagedStatuses),
    chainDepth: 0,
  };
}

/** 狙う相手を決める。霧の中では、だれに当たるか分からない。 */
function aim(
  state: MatchState,
  events: BattleEvent[],
  actor: PlayerState,
  card: CardDefinition,
  wantedId: string | undefined,
): string[] {
  const valid = getValidTargets(state, actor.id, card);
  if (card.targetScope !== "single" && card.targetScope !== "any") return valid;
  const wanted = valid.find((id) => id === wantedId) ?? valid[0];
  if (!wanted) throw new Error("No valid target available for this card");
  // 霧で見失うのは敵だけ。自分や味方に使うものは、まちがえない
  if (card.targetScope === "any" || !hasStatus(actor, "fog")) return [wanted];

  const hit = pickRandom(state, valid) ?? wanted;
  if (hit !== wanted) {
    pushEvent(state, events, {
      type: "target.randomized",
      actorId: actor.id,
      targetId: hit,
      statusId: "fog",
      message: `霧で狙いが${state.players.find((p) => p.id === hit)?.name}にそれた！`,
    });
  }
  return [hit];
}

/** 挑発している人へ狙いを引き寄せ、当たるかどうかを 1 人ずつ決める。 */
function redirectAndRoll(
  state: MatchState,
  events: BattleEvent[],
  actor: PlayerState,
  card: CardDefinition,
  targets: readonly string[],
): string[] {
  let reached = [...targets];
  if (card.targetScope === "single") {
    const taunter = getEnemyPlayers(state, actor).find((p) => hasStatus(p, "taunt"));
    if (taunter && !reached.includes(taunter.id)) {
      reached = [taunter.id];
      pushEvent(state, events, {
        type: "target.redirected",
        actorId: actor.id,
        targetId: taunter.id,
        statusId: "taunt",
        message: `挑発で、狙いが${taunter.name}に引き寄せられた！`,
      });
    }
  }
  if (!card.isAttack || card.hitRate >= 1) return reached;
  return reached.filter((id) => {
    const target = state.players.find((p) => p.id === id);
    if (!target) return false;
    // 暗雲の下では、当たりはずれのある攻撃が必ず当たる
    if (hasStatus(target, "gloom") || rollChance(state, card.hitRate)) return true;
    pushEvent(state, events, {
      type: "attack.missed",
      actorId: actor.id,
      targetId: id,
      message: `${target.name}には当たらなかった`,
    });
    return false;
  });
}

/* ------------------------------------------------------------------ 取引 */

function trade(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  actor: PlayerState,
  tool: Picked,
  goods: Picked | undefined,
  command: Extract<PlayerCommand, { type: "play_card" }>,
): void {
  if (tool.card.trade === "exchange") {
    exchange(state, events, actor, tool, command.split);
    return;
  }
  if (tool.card.trade === "sell" && (!goods || goods.held.kept)) {
    throw new Error("Choose a card to sell");
  }
  const [partnerId] = aim(state, events, actor, tool.card, command.targetPlayerId);
  const partner = state.players.find((p) => p.id === partnerId);
  if (!partner) throw new Error("No valid target available for this card");
  spend(actor, [tool]);
  pushEvent(state, events, {
    type: "action.declared",
    actorId: actor.id,
    targetId: partner.id,
    cardId: tool.card.id,
    element: tool.card.element,
    message: `${actor.name}は「${tool.card.name}」を使った！`,
  });

  if (tool.card.trade === "sell" && goods) {
    actor.hand = actor.hand.filter((held) => held !== goods.held);
    giveCard(state, events, partner, goods.card.id);
    const { price } = goods.card;
    pushEvent(state, events, {
      type: "trade.sold",
      actorId: actor.id,
      targetId: partner.id,
      cardId: goods.card.id,
      amount: price,
      message: `${actor.name}は「${goods.card.name}」を¥${price}で${partner.name}に売りつけた！`,
    });
    collect(state, events, actor, partner, price);
    return;
  }

  const wanted = pickRandom(
    state,
    partner.hand.filter((held) => !held.kept),
  );
  const card = wanted && registry.cards[wanted.id];
  if (!wanted || !card || card.price > actor.gold) {
    pushEvent(state, events, {
      type: "trade.failed",
      actorId: actor.id,
      targetId: partner.id,
      cardId: card?.id,
      message: card
        ? `「${card.name}」は¥${card.price}。${actor.name}には買えなかった`
        : `${partner.name}は、売るものを持っていなかった`,
    });
    return;
  }
  partner.hand = partner.hand.filter((held) => held !== wanted);
  giveCard(state, events, actor, card.id);
  pushEvent(state, events, {
    type: "trade.bought",
    actorId: actor.id,
    targetId: partner.id,
    cardId: card.id,
    amount: card.price,
    message: `${actor.name}は${partner.name}の「${card.name}」を¥${card.price}で買った！`,
  });
  applyResourceChange(state, events, actor.id, actor.id, "gold", -card.price);
  applyResourceChange(state, events, actor.id, partner.id, "gold", card.price);
}

/** 代金を取り立てる。¥が足りなければ MP から、それも足りなければ HP から払わせる。 */
function collect(
  state: MatchState,
  events: BattleEvent[],
  seller: PlayerState,
  buyer: PlayerState,
  price: number,
): void {
  const fromGold = Math.min(buyer.gold, price);
  const fromMp = Math.min(buyer.mp, price - fromGold);
  const fromHp = price - fromGold - fromMp;
  applyResourceChange(state, events, seller.id, buyer.id, "gold", -fromGold);
  applyResourceChange(state, events, seller.id, buyer.id, "mp", -fromMp);
  applyResourceChange(state, events, seller.id, seller.id, "gold", price);
  applyDirectDamage(state, events, seller.id, buyer.id, fromHp, "none", "sold");
}

function exchange(
  state: MatchState,
  events: BattleEvent[],
  actor: PlayerState,
  tool: Picked,
  split: ExchangeSplit | undefined,
): void {
  if (!split) throw new Error("Exchange needs a split");
  const { hp, mp, gold } = split;
  const valid =
    [hp, mp, gold].every((value) => Number.isInteger(value) && value >= 0) &&
    hp >= 1 &&
    hp <= state.config.maxHpCap &&
    Math.max(mp, gold) <= state.config.maxMpCap &&
    hp + mp + gold === actor.hp + actor.mp + actor.gold;
  if (!valid) throw new Error("Invalid exchange split");
  spend(actor, [tool]);
  Object.assign(actor, { hp, mp, gold });
  pushEvent(state, events, {
    type: "action.exchanged",
    actorId: actor.id,
    cardId: tool.card.id,
    message: `${actor.name}は両替した（HP${hp}・MP${mp}・¥${gold}）`,
  });
}

/* ------------------------------------------------------------------ 防ぐ */

function defend(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  defender: PlayerState,
  attack: PendingAttack,
  cardIndexes: readonly number[],
): void {
  const picked = pickFromHand(defender, cardIndexes, registry);
  const seen = picked.map((pick) => pick.seen);
  if (!seen.every((card) => canGuardWith(card, attack)) || !canCombineGuards(seen)) {
    throw new Error("These cards cannot be used for this defense");
  }
  if (picked.length > 1 && hasStatus(defender, "flash")) {
    throw new Error("Only one card can be used while dazzled");
  }

  const guard: Guard = {
    cardId: picked[0]?.card.id,
    flat: 0,
    ratio: 0,
    negated: false,
    reflected: null,
  };
  if (picked.length === 0) {
    pushEvent(state, events, {
      type: "defense.resolved",
      actorId: defender.id,
      targetId: attack.sourcePlayerId,
      message: `${defender.name}はそのまま受けた`,
    });
  } else {
    spend(defender, picked);
  }

  const stepBudget = createStepBudget(state.config.engineMaxSteps);
  for (const [nth, { card }] of picked.entries()) {
    pushEvent(state, events, {
      type: "defense.resolved",
      actorId: defender.id,
      targetId: attack.sourcePlayerId,
      cardId: card.id,
      element: card.element,
      ...(nth > 0 ? { reason: "stack" } : {}),
      message:
        nth > 0
          ? `${defender.name}は「${card.name}」を重ねた`
          : `${defender.name}は「${card.name}」で防いだ`,
    });
    // 夢で見まちがえた防具は、属性が合わなければ役に立たない
    if (!canGuardWith(card, attack)) continue;
    const ctx = createContext({
      state,
      events,
      registry,
      stepBudget,
      hook: "defense.resolve",
      actorId: attack.sourcePlayerId,
      ownerId: defender.id,
      cardDef: card,
      targetIds: [defender.id],
      attackElement: attack.element,
      damageAmount: attack.baseDamage,
      chainDepth: attack.chainDepth,
    });
    evaluateEffectGraph(card.effectGraph, ctx);
    const { mitigateFlat, mitigateRatio, negated, reflected } = ctx.defenseResult;
    guard.flat += mitigateFlat;
    guard.ratio = 1 - (1 - guard.ratio) * (1 - mitigateRatio);
    guard.negated ||= negated;
    guard.reflected ??= reflected;
  }

  if (defender.alive) strike(state, events, registry, attack, defender, guard);
  attack.currentDefenseIndex += 1;
}

/* ------------------------------------------------------------------ 1 手 */

/**
 * Pure deterministic match reducer implementing the full phase state machine.
 */
export function step(
  state: MatchState,
  command: PlayerCommand,
  registry: EffectRegistry,
): StepResult {
  if (state.phase === "finished") throw new Error("Match is already finished");
  const nextState = cloneState(state);
  const events: BattleEvent[] = [];
  const player = nextState.players.find((p) => p.id === command.playerId);
  if (!player?.alive) throw new Error(`Player "${command.playerId}" is not in this match`);

  if (command.type === "surrender") {
    surrender(nextState, events, registry, player);
  } else {
    if (getWaitingPlayer(nextState)?.id !== player.id) {
      throw new Error(`Not "${command.playerId}"'s turn`);
    }
    const attack = nextState.phase === "defense_prompt" ? nextState.pendingAttack : null;
    if (attack) {
      if (command.type !== "defend") throw new Error(`Cannot "${command.type}" while defending`);
      defend(nextState, events, registry, player, attack, command.cardIndexes);
    } else {
      act(nextState, events, registry, player, command);
    }
    proceed(nextState, events, registry);
  }
  nextState.version += 1;
  return { nextState, events };
}

function act(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  actor: PlayerState,
  command: Exclude<PlayerCommand, { type: "surrender" }>,
): void {
  switch (command.type) {
    case "play_card":
      takeTurn(state, events, registry, actor, command);
      return;
    case "discard": {
      const picked = pickFromHand(actor, command.cardIndexes, registry);
      if (picked.length === 0 || !picked.every(({ seen }) => seen.category === "armor")) {
        throw new Error("Only armor cards can be discarded");
      }
      const dropped = new Set(picked.map(({ held }) => held));
      actor.hand = actor.hand.filter((held) => !dropped.has(held));
      actor.owed += picked.length;
      pushEvent(state, events, {
        type: "action.discarded",
        actorId: actor.id,
        amount: picked.length,
        message: `${actor.name}は防具を${picked.length}枚捨てた`,
      });
      return;
    }
    case "pray": {
      const hasWeapon = actor.hand.some((held) => registry.cards[held.id]?.category === "weapon");
      if (!hasWeapon) actor.owed += 1;
      pushEvent(state, events, {
        type: "action.prayed",
        actorId: actor.id,
        message: hasWeapon ? `${actor.name}は、なにもしなかった` : `${actor.name}は祈った`,
      });
      return;
    }
    case "defend":
      throw new Error("Cannot defend outside defense_prompt phase");
  }
}

function surrender(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
  player: PlayerState,
): void {
  const wasActive = getActivePlayer(state).id === player.id;
  const wasWaited = getWaitingPlayer(state)?.id === player.id;
  pushEvent(state, events, {
    type: "action.surrendered",
    actorId: player.id,
    message: `${player.name}は降参した`,
  });
  markPlayerDefeated(state, events, player, player.id, "surrender");
  if (checkWinner(state, events)) return;
  if (wasActive) {
    state.pendingAttack = null;
    state.attackQueue = [];
    proceed(state, events, registry);
  } else if (wasWaited) {
    // 防御を選んでいた本人が抜けたときだけ、次の人の防御へ進める
    proceed(state, events, registry);
  }
}

/* ------------------------------------------------------------------ 見せる範囲 */

/** 本人にだけ手札を残し、霧の中では、ほかの人の数字を隠す。 */
function maskSnapshots<T extends PlayerSnapshot>(players: readonly T[], viewerId: string): T[] {
  const viewer = players.find((p) => p.id === viewerId);
  const foggy = viewer ? viewer.alive && hasStatus(viewer, "fog") : false;
  return players.map((p) => {
    if (p.id === viewerId) {
      return {
        ...p,
        hand: p.hand?.map((held) => ({
          id: seenId(held),
          ...(held.kept ? { kept: true } : {}),
        })),
      };
    }
    const { hand: _hand, ...open } = p;
    return (
      foggy ? { ...open, hp: 0, mp: 0, gold: 0, handCount: 0, statuses: [], hidden: true } : open
    ) as T;
  });
}

/**
 * Masks opponent hands for a specific viewer while keeping their handCount visible.
 * Also supplies card/status definitions referenced by the viewer's hand, pending attack, and active statuses.
 */
export function maskMatchStateForPlayer(
  state: MatchState,
  viewerPlayerId: string,
  registry: EffectRegistry,
): MaskedMatchView {
  const activePlayer = getActivePlayer(state);
  const waiting = getWaitingPlayer(state);
  const attack = state.pendingAttack;
  const viewer = state.players.find((p) => p.id === viewerPlayerId);

  const knownCards: Record<string, CardDefinition> = {};
  const cardIds = [
    ...(viewer?.hand.map(seenId) ?? []),
    ...(attack ? [attack.sourceCardId, ...attack.extraCardIds] : []),
  ];
  for (const id of cardIds) {
    const card = registry.cards[id];
    if (card) knownCards[id] = card;
  }
  const knownStatuses: Record<string, StatusDefinition> = {};
  for (const { statusId } of state.players.flatMap((p) => p.statuses)) {
    const def = registry.statuses[statusId];
    if (def) knownStatuses[statusId] = def;
  }

  const validTargetsByCardIndex: Record<number, string[]> = {};
  if (viewer && state.phase === "action_select" && waiting?.id === viewerPlayerId) {
    for (const [index, held] of viewer.hand.entries()) {
      const card = registry.cards[seenId(held)];
      if (card && card.category !== "armor") {
        validTargetsByCardIndex[index] = getValidTargets(state, viewer.id, card);
      }
    }
  }

  return {
    matchId: state.matchId,
    version: state.version,
    lastEventSeq: state.lastEventSeq,
    turn: state.turn,
    doom: isDoom(state),
    activePlayerId: activePlayer.id,
    waitingForPlayerId: waiting?.id ?? null,
    phase: state.phase,
    players: maskSnapshots(
      state.players.map((p) => ({
        id: p.id,
        name: p.name,
        isCpu: p.isCpu,
        cpuProfile: p.cpuProfile,
        teamId: p.teamId,
        hp: p.hp,
        mp: p.mp,
        gold: p.gold,
        handCount: p.hand.length,
        hand: p.hand,
        statuses: p.statuses.map((status) => ({ ...status })),
        alive: p.alive,
      })),
      viewerPlayerId,
    ),
    pendingAttack: attack
      ? {
          sourcePlayerId: attack.sourcePlayerId,
          sourceCardId: attack.sourceCardId,
          extraCardIds: [...attack.extraCardIds],
          targetPlayerIds: [...attack.targetPlayerIds],
          currentDefensePlayerId: state.phase === "defense_prompt" ? (waiting?.id ?? null) : null,
          element: attack.element,
          baseDamage: attack.baseDamage,
          unblockable: attack.unblockable,
          instantDefeat: attack.instantDefeat,
        }
      : null,
    validTargetsByCardIndex,
    winnerId: state.winnerId,
    winnerTeamId: state.winnerTeamId,
    config: { ...state.config },
    viewerPlayerId,
    knownCards,
    knownStatuses,
  };
}

/**
 * 相手の手札が分かる情報をイベントから取り除く。
 * 授かった・失ったのが「何枚か」は公開情報だが、「どのカードか」は本人だけが知ってよい。
 */
export function maskEventsForPlayer(
  events: readonly BattleEvent[],
  viewerPlayerId: string,
): BattleEvent[] {
  return events.map((event) => {
    const players = event.players && maskSnapshots(event.players, viewerPlayerId);
    const isSecret = event.type === "card.drawn" || event.type === "card.discarded";
    if (!isSecret || event.targetId === viewerPlayerId) return { ...event, players };
    const { cardId: _cardId, meta: _meta, ...visible } = event;
    return {
      ...visible,
      players,
      // カードの名前に「」が入っていても残らないよう、いちばん外側で切る
      message: event.message
        .replace(/「.*」を授かった$/, "カードを1枚授かった")
        .replace(/「.*」は、力を失って消えた$/, "カードが1枚、力を失って消えた"),
    };
  });
}
