import { doesDefenseCounter, getElementMultiplier } from "./elements";
import { nextInt } from "./prng";
import { isDefenseCard, isStackableWeapon, MAX_STACK_CARDS } from "./stack";
import type {
  CardDefinition,
  CpuProfile,
  EffectRegistry,
  MatchState,
  PendingAttack,
  PlayerCommand,
  PlayerState,
} from "./types";

/**
 * Returns valid target player IDs for a given actor and card.
 * Mirrors reducer.getValidTargets so cpu.ts stays decoupled from reducer.ts.
 */
function getCpuValidTargets(state: MatchState, actorId: string, cardDef: CardDefinition): string[] {
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor?.alive) {
    return [];
  }
  if (cardDef.targetScope === "self" || cardDef.targetScope === "none") {
    return [actorId];
  }
  const enemies = state.players.filter((p) => {
    if (!p.alive || p.id === actorId) {
      return false;
    }
    if (actor.teamId && p.teamId && actor.teamId === p.teamId) {
      return false;
    }
    return true;
  });
  if (cardDef.targetScope === "aoe") {
    return enemies.map((p) => p.id);
  }
  // Single-target excludes stealth_untargetable
  return enemies
    .filter(
      (p) => !p.statuses.some((s) => s.statusId === "stealth_untargetable" && s.remainingTurns > 0),
    )
    .map((p) => p.id);
}

function canAfford(player: PlayerState, cardDef: CardDefinition): boolean {
  return player.mp >= cardDef.costMp && player.gold >= cardDef.costGold;
}

function isPlayableActionCard(
  state: MatchState,
  player: PlayerState,
  cardDef: CardDefinition,
): boolean {
  if (cardDef.category === "armor") {
    return false;
  }
  if (!canAfford(player, cardDef)) {
    return false;
  }
  if (cardDef.targetScope === "single" || cardDef.targetScope === "aoe") {
    return getCpuValidTargets(state, player.id, cardDef).length > 0;
  }
  return true;
}

function estimateCardDamage(cardDef: CardDefinition): number {
  let total = 0;
  for (const node of cardDef.effectGraph.nodes) {
    if (node.type === "action.deal_damage") {
      const params = node.params as { amount?: number; kind?: string };
      const amt = typeof params.amount === "number" ? params.amount : 0;
      total += params.kind === "pierce" ? amt * 1.3 : amt;
    } else if (node.type === "action.instant_defeat") {
      total += 18;
    }
  }
  return total;
}

function estimateCardHeal(cardDef: CardDefinition): number {
  let total = 0;
  for (const node of cardDef.effectGraph.nodes) {
    if (node.type === "action.heal") {
      const params = node.params as { amount?: number };
      total += typeof params.amount === "number" ? params.amount : 0;
    }
  }
  return total;
}

function estimateDefenseValue(cardDef: CardDefinition, attackElement: string): number {
  let score = 0;
  for (const node of cardDef.effectGraph.nodes) {
    if (node.type === "action.negate") {
      score += 40;
    } else if (node.type === "action.reflect") {
      score += 55;
    } else if (node.type === "action.mitigate") {
      const params = node.params as { amount?: number; ratio?: number };
      score += (typeof params.amount === "number" ? params.amount : 0) * 2;
      score += (typeof params.ratio === "number" ? params.ratio : 0) * 30;
    }
  }
  if (doesDefenseCounter(attackElement as CardDefinition["element"], cardDef.element)) {
    score += 12;
  }
  return score;
}

function pickBestTarget(
  state: MatchState,
  actor: PlayerState,
  cardDef: CardDefinition,
  targets: string[],
  profile: CpuProfile,
): string | undefined {
  if (targets.length === 0) {
    return undefined;
  }
  if (targets.length === 1) {
    return targets[0];
  }
  if (profile === "aggressive") {
    // Focus lowest HP enemy to secure eliminations.
    let bestId = targets[0];
    let lowestHp = Number.POSITIVE_INFINITY;
    for (const id of targets) {
      const p = state.players.find((pl) => pl.id === id);
      if (p && p.hp < lowestHp) {
        lowestHp = p.hp;
        bestId = id;
      }
    }
    return bestId;
  }
  if (profile === "tactical") {
    // Prefer elemental advantage, then highest threat (HP + MP).
    let bestId = targets[0];
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const id of targets) {
      const p = state.players.find((pl) => pl.id === id);
      if (!p) {
        continue;
      }
      const elemMult = getElementMultiplier(cardDef.element, p.element);
      const score = elemMult * 15 + p.hp * 0.4 + p.mp * 0.5 - (actor.id === p.id ? 100 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    return bestId;
  }
  // Balanced: deterministic pseudo-random pick weighted by current state.
  const idx = nextInt(state, targets.length).value;
  return targets[idx];
}

function scoreActionCard(
  state: MatchState,
  actor: PlayerState,
  cardDef: CardDefinition,
  profile: CpuProfile,
): number {
  const dmg = estimateCardDamage(cardDef);
  const heal = estimateCardHeal(cardDef);
  const hpRatio = actor.maxHp > 0 ? actor.hp / actor.maxHp : 1;
  const hasHellDisease = actor.statuses.some(
    (s) => s.statusId === "hell_disease" && s.remainingTurns > 0,
  );
  const hasStatusEffect = cardDef.effectGraph.nodes.some((n) => n.type === "status.apply");
  const isUtilityResource = cardDef.effectGraph.nodes.some(
    (n) => n.type === "action.resource" || n.type === "action.draw",
  );
  const costPenalty = cardDef.costMp * 0.6 + cardDef.costGold * 0.3;

  let score = 0;

  if (dmg > 0) {
    const aoeBonus =
      cardDef.targetScope === "aoe" && state.players.filter((p) => p.alive).length >= 3 ? 1.5 : 1;
    const weight = profile === "aggressive" ? 2.4 : profile === "tactical" ? 1.8 : 1.7;
    score += dmg * weight * aoeBonus;
  }

  if (heal > 0) {
    if (hasHellDisease) {
      // Never heal yourself while afflicted with hell_disease!
      score -= 100;
    } else if (hpRatio < 0.45) {
      score += heal * (profile === "tactical" ? 3.2 : profile === "balanced" ? 2.5 : 1.2);
    } else if (hpRatio < 0.75) {
      score += heal * (profile === "tactical" ? 1.6 : profile === "balanced" ? 1.1 : 0.4);
    } else {
      score -= 10;
    }
  }

  if (hasStatusEffect) {
    score += profile === "tactical" ? 14 : profile === "balanced" ? 8 : 5;
  }

  if (isUtilityResource) {
    const needResource = actor.mp < 4 || actor.hand.length <= 2;
    score += needResource ? 12 : 4;
  }

  if (cardDef.tier === "exception") {
    // Only use exception cards when affordable and high impact makes sense.
    score += profile === "aggressive" ? 8 : 2;
  }

  return score - costPenalty;
}

/** 手札から重ねる候補を選ぶ。払いきれるものだけを、値打ちの高い順に加える。 */
function pickExtras(
  actor: PlayerState,
  leadIndex: number,
  registry: EffectRegistry,
  canStack: (card: CardDefinition) => boolean,
  worthOf: (card: CardDefinition) => number,
  wantsMore: (cards: readonly CardDefinition[]) => boolean,
): number[] {
  const lead = registry.cards[actor.hand[leadIndex] ?? ""];
  if (!lead || !canStack(lead)) return [];
  const candidates = actor.hand
    .flatMap((cardId, index) => {
      const card = registry.cards[cardId];
      return card && index !== leadIndex && canStack(card) ? [{ card, index }] : [];
    })
    .sort((a, b) => worthOf(b.card) - worthOf(a.card) || a.index - b.index);

  const cards = [lead];
  const extras: number[] = [];
  let mp = actor.mp - lead.costMp;
  let gold = actor.gold - lead.costGold;
  for (const { card, index } of candidates) {
    if (cards.length >= MAX_STACK_CARDS || !wantsMore(cards)) break;
    if (card.costMp > mp || card.costGold > gold) continue;
    mp -= card.costMp;
    gold -= card.costGold;
    cards.push(card);
    extras.push(index);
  }
  return extras;
}

/** 武器を重ねるか。倒しきれるなら重ね、そうでなければ性格に応じて手札を残す。 */
function pickExtraWeapons(
  actor: PlayerState,
  leadIndex: number,
  targetHp: number,
  profile: CpuProfile,
  registry: EffectRegistry,
): number[] {
  const damageOf = (cards: readonly CardDefinition[]) =>
    cards.reduce((sum, card) => sum + estimateCardDamage(card), 0);
  const pick = (wantsMore: (cards: readonly CardDefinition[]) => boolean) =>
    pickExtras(
      actor,
      leadIndex,
      registry,
      isStackableWeapon,
      (c) => estimateCardDamage(c),
      wantsMore,
    );
  const toFinish = pick((cards) => damageOf(cards) < targetHp);
  const finishing = [leadIndex, ...toFinish].flatMap(
    (i) => registry.cards[actor.hand[i] ?? ""] ?? [],
  );
  if (damageOf(finishing) >= targetHp) return toFinish;

  const weapons = actor.hand.filter((id) => {
    const card = registry.cards[id];
    return card && isStackableWeapon(card);
  }).length;
  const spare = profile === "aggressive" ? 1 : profile === "balanced" ? 2 : 3;
  return pick((cards) => weapons - cards.length >= spare);
}

/** 防具を重ねるか。1 枚目で足りないぶんが大きいときだけ加える。 */
function pickExtraGuards(
  actor: PlayerState,
  leadIndex: number,
  attack: PendingAttack,
  profile: CpuProfile,
  registry: EffectRegistry,
): number[] {
  if (attack.isPercent) return [];
  const tolerable = profile === "aggressive" ? 14 : profile === "balanced" ? 10 : 8;
  return pickExtras(
    actor,
    leadIndex,
    registry,
    isDefenseCard,
    (card) => estimateDefenseValue(card, attack.element),
    (cards) => {
      let flat = 0;
      let left = 1;
      for (const node of cards.flatMap((card) => card.effectGraph.nodes)) {
        if (node.type === "action.negate" || node.type === "action.reflect") return false;
        if (node.type !== "action.mitigate") continue;
        const params = node.params as { amount?: number; ratio?: number };
        flat += params.amount ?? 0;
        left *= 1 - (params.ratio ?? 0);
      }
      const rest = Math.max(0, attack.baseDamage - flat) * left;
      return rest >= actor.hp || rest > tolerable;
    },
  );
}

/**
 * Pure CPU decision maker supporting "balanced", "aggressive", and "tactical" profiles
 * across both `action_select` and `defense_prompt` phases.
 */
export function decideCpuCommand(
  state: MatchState,
  cpuPlayerId: string,
  registry: EffectRegistry,
): PlayerCommand {
  const actor = state.players.find((p) => p.id === cpuPlayerId);
  if (!actor?.alive) {
    return { type: "pray", playerId: cpuPlayerId };
  }
  const profile: CpuProfile = actor.cpuProfile ?? "balanced";

  if (state.phase === "defense_prompt" && state.pendingAttack) {
    const pending = state.pendingAttack;
    if (pending.bypassDefense) {
      return { type: "defend", playerId: cpuPlayerId };
    }
    const isLethal = pending.instantDefeat || pending.baseDamage >= actor.hp;
    let bestIndex: number | undefined;
    let bestScore = isLethal ? 0 : 12;

    for (let i = 0; i < actor.hand.length; i++) {
      const cardId = actor.hand[i];
      if (!cardId) {
        continue;
      }
      const cardDef = registry.cards[cardId];
      if (!cardDef || (!cardDef.isDefense && cardDef.category !== "armor")) {
        continue;
      }
      if (!canAfford(actor, cardDef)) {
        continue;
      }
      const defScore = estimateDefenseValue(cardDef, pending.element);
      const efficiency =
        profile === "tactical"
          ? defScore - (cardDef.costMp * 1.2 + cardDef.costGold * 0.5)
          : profile === "aggressive"
            ? defScore - (isLethal ? 0 : 18)
            : defScore - cardDef.costMp * 0.7;

      // Aggressive CPUs conserve armor against weak hits unless lethal or reflect.
      const hasReflect = cardDef.effectGraph.nodes.some((n) => n.type === "action.reflect");
      if (profile === "aggressive" && !isLethal && !hasReflect && pending.baseDamage < 8) {
        continue;
      }
      if (efficiency > bestScore) {
        bestScore = efficiency;
        bestIndex = i;
      }
    }

    return bestIndex !== undefined
      ? {
          type: "defend",
          playerId: cpuPlayerId,
          cardIndex: bestIndex,
          extraCardIndexes: pickExtraGuards(actor, bestIndex, pending, profile, registry),
        }
      : { type: "defend", playerId: cpuPlayerId };
  }

  // action_select phase
  let bestIndex: number | undefined;
  let bestScore = -1;
  let bestCard: CardDefinition | undefined;

  for (let i = 0; i < actor.hand.length; i++) {
    const cardId = actor.hand[i];
    if (!cardId) {
      continue;
    }
    const cardDef = registry.cards[cardId];
    if (!cardDef || !isPlayableActionCard(state, actor, cardDef)) {
      continue;
    }
    const score = scoreActionCard(state, actor, cardDef, profile);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
      bestCard = cardDef;
    }
  }

  if (bestIndex !== undefined && bestCard) {
    const targets = getCpuValidTargets(state, cpuPlayerId, bestCard);
    const targetPlayerId =
      bestCard.targetScope === "single"
        ? pickBestTarget(state, actor, bestCard, targets, profile)
        : undefined;
    const target = state.players.find((p) => p.id === targetPlayerId);
    return {
      type: "play_card",
      playerId: cpuPlayerId,
      cardIndex: bestIndex,
      extraCardIndexes: target
        ? pickExtraWeapons(actor, bestIndex, target.hp, profile, registry)
        : [],
      targetPlayerId,
    };
  }

  // No playable card: exchange gold -> mp if low on MP and holding gold, otherwise pray.
  if (actor.mp < 4 && actor.gold >= 4) {
    return {
      type: "exchange",
      playerId: cpuPlayerId,
      direction: "gold_to_mp",
      amount: Math.min(6, actor.gold),
    };
  }
  if (actor.gold < 4 && actor.mp >= 8) {
    return {
      type: "exchange",
      playerId: cpuPlayerId,
      direction: "mp_to_gold",
      amount: 4,
    };
  }

  return { type: "pray", playerId: cpuPlayerId };
}
