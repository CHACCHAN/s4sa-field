import { doesDefenseCounter, getElementMultiplier } from "./elements";
import {
  applyDirectDamage,
  applyStatusToPlayer,
  createBaseContext,
  createStepBudget,
  drawCardsForPlayer,
  evaluateEffectGraph,
  markPlayerDefeated,
  pushEvent,
  runStatusesHookForPlayer,
} from "./interpreter";
import { nextInt, normalizeSeed } from "./prng";
import { isDefenseCard, isStackableWeapon, MAX_STACK_CARDS, stackElement } from "./stack";
import type {
  BattleEvent,
  CardDefinition,
  CreateInitialMatchStateInput,
  EffectRegistry,
  MaskedMatchView,
  MatchState,
  PendingAttack,
  PlayerCommand,
  PlayerState,
  StatusDefinition,
  StepResult,
} from "./types";

function cloneState(state: MatchState): MatchState {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      hand: [...p.hand],
      statuses: p.statuses.map((s) => ({ ...s })),
    })),
    pendingAttack: state.pendingAttack
      ? {
          ...state.pendingAttack,
          targetPlayerIds: [...state.pendingAttack.targetPlayerIds],
          pendingStatuses: state.pendingAttack.pendingStatuses.map((s) => ({ ...s })),
          defenseChoices: Object.fromEntries(
            Object.entries(state.pendingAttack.defenseChoices).map(([k, v]) => [k, { ...v }]),
          ),
        }
      : null,
    config: { ...state.config },
  };
}

function getAlivePlayers(state: MatchState): PlayerState[] {
  return state.players.filter((p) => p.alive);
}

function getActivePlayer(state: MatchState): PlayerState {
  const active = state.players[state.activePlayerIndex];
  if (active) return active;
  return state.players[0] as PlayerState;
}

/**
 * Checks whether the match has reached a winning condition.
 * Supports FFA (1 survivor) and team mode (all survivors share one teamId).
 */
function checkWinner(state: MatchState, events: BattleEvent[]): boolean {
  if (state.phase === "finished") return true;
  const alive = getAlivePlayers(state);
  if (alive.length === 0) {
    state.phase = "finished";
    state.winnerId = null;
    state.winnerTeamId = null;
    pushEvent(state, events, {
      type: "match.finished",
      message: "全員が倒れ、引き分けになった",
    });
    return true;
  }
  if (alive.length === 1) {
    const winner = alive[0];
    if (!winner) return false;
    state.phase = "finished";
    state.winnerId = winner.id;
    state.winnerTeamId = winner.teamId ?? null;
    pushEvent(state, events, {
      type: "match.finished",
      targetId: winner.id,
      message: `${winner.name}の勝利！`,
    });
    return true;
  }
  const firstTeam = alive[0]?.teamId;
  if (firstTeam && alive.every((p) => p.teamId === firstTeam)) {
    state.phase = "finished";
    state.winnerId = alive[0]?.id ?? null;
    state.winnerTeamId = firstTeam;
    pushEvent(state, events, {
      type: "match.finished",
      message: `チーム「${firstTeam}」の勝利！`,
    });
    return true;
  }
  return false;
}

/** 祈ったときに増える MP と¥ */
const PRAY_INCOME = 2;

/**
 * Returns valid target player IDs for a given card and actor.
 * Excludes `stealth_untargetable` targets for single-target cards while leaving AoE valid.
 */
export function getValidTargets(
  state: MatchState,
  actorId: string,
  cardDef: CardDefinition,
): string[] {
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor?.alive) return [];

  if (cardDef.targetScope === "self" || cardDef.targetScope === "none") {
    return [actorId];
  }

  const enemies = state.players.filter((p) => {
    if (!p.alive || p.id === actorId) return false;
    if (actor.teamId && p.teamId && actor.teamId === p.teamId) return false;
    return true;
  });

  if (cardDef.targetScope === "aoe") {
    return enemies.map((p) => p.id);
  }

  return enemies
    .filter(
      (p) => !p.statuses.some((s) => s.statusId === "stealth_untargetable" && s.remainingTurns > 0),
    )
    .map((p) => p.id);
}

/**
 * Creates a deterministic initial MatchState with weighted opening hands.
 */
export function createInitialMatchState(input: CreateInitialMatchStateInput): MatchState {
  const { matchId, seed, players: playerInputs, config, registry } = input;
  const players: PlayerState[] = playerInputs.map((p) => ({
    id: p.id,
    name: p.name,
    isCpu: p.isCpu ?? false,
    cpuProfile: p.cpuProfile,
    teamId: p.teamId,
    hp: config.defaultHp,
    maxHp: Math.min(config.defaultHp, config.maxHpCap),
    mp: config.defaultMp,
    maxMp: config.maxMpCap,
    gold: config.defaultGold,
    hand: [],
    statuses: [],
    alive: true,
    element: p.element ?? "none",
  }));

  const state: MatchState = {
    matchId,
    version: 1,
    lastEventSeq: 0,
    turn: 1,
    activePlayerIndex: 0,
    phase: "action_select",
    prngState: normalizeSeed(seed),
    players,
    pendingAttack: null,
    winnerId: null,
    winnerTeamId: null,
    config: { ...config },
  };

  const initEvents: BattleEvent[] = [];
  for (const player of state.players) {
    drawCardsForPlayer(state, initEvents, registry, player.id, config.initialHandSize, "initial");
  }

  return state;
}

function advanceToNextTurn(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
): void {
  const stepBudget = createStepBudget(state.config.engineMaxSteps);
  const current = getActivePlayer(state);

  // turn.end phase for current active player
  state.phase = "turn_end";
  runStatusesHookForPlayer(state, events, registry, stepBudget, current.id, "turn.end");
  pushEvent(state, events, {
    type: "turn.ended",
    actorId: current.id,
    message: `${current.name}のターンが終了した`,
  });

  if (checkWinner(state, events)) {
    return;
  }

  // Advance to next alive player
  const count = state.players.length;
  for (let offset = 1; offset <= count; offset++) {
    const nextIdx = (state.activePlayerIndex + offset) % count;
    const candidate = state.players[nextIdx];
    if (candidate?.alive) {
      state.activePlayerIndex = nextIdx;
      break;
    }
  }
  state.turn += 1;

  // 番のはじめ。MP と¥が少し増え、1 枚引いてから、かかっている状態が働く
  const nextActive = getActivePlayer(state);
  state.phase = "turn_start";
  nextActive.mp = Math.min(nextActive.maxMp, nextActive.mp + state.config.turnIncome);
  nextActive.gold += state.config.turnIncome;
  pushEvent(state, events, {
    type: "turn.started",
    actorId: nextActive.id,
    message: `ターン ${state.turn}: ${nextActive.name}の番`,
  });
  drawCardsForPlayer(state, events, registry, nextActive.id, state.config.turnDraw, "turn");
  runStatusesHookForPlayer(state, events, registry, stepBudget, nextActive.id, "turn.start");

  if (checkWinner(state, events)) {
    return;
  }

  state.phase = "action_select";
}

function promptNextDefenderOrResolve(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
): void {
  const pending = state.pendingAttack;
  if (!pending) {
    advanceToNextTurn(state, events, registry);
    return;
  }

  // Bypass defense or instant defeat with bypass skips defense_prompt
  if (!pending.bypassDefense) {
    while (pending.currentDefenseIndex < pending.targetPlayerIds.length) {
      const targetId = pending.targetPlayerIds[pending.currentDefenseIndex];
      const target = state.players.find((p) => p.id === targetId);
      if (target?.alive) {
        state.phase = "defense_prompt";
        pushEvent(state, events, {
          type: "defense.prompted",
          actorId: pending.sourcePlayerId,
          targetId: target.id,
          cardId: pending.sourceCardId,
          element: pending.element,
          amount: pending.baseDamage,
          message: `${target.name}の防御選択`,
        });
        return;
      }
      pending.currentDefenseIndex += 1;
    }
  }

  resolvePendingAttack(state, events, registry);
}

function applyDamageWithSplit(
  state: MatchState,
  events: BattleEvent[],
  actorId: string,
  target: PlayerState,
  amount: number,
  element: PendingAttack["element"],
  kind: PendingAttack["kind"],
  reason: string,
): void {
  if (amount <= 0 || !target.alive) return;

  const hasSplit = target.statuses.some(
    (s) => s.statusId === "damage_split" && s.remainingTurns > 0,
  );
  if (hasSplit) {
    const splitRecipients = target.teamId
      ? state.players.filter((p) => p.alive && p.teamId === target.teamId)
      : getAlivePlayers(state);
    if (splitRecipients.length > 1) {
      const perPlayer = Math.floor(amount / splitRecipients.length);
      const remainder = amount - perPlayer * splitRecipients.length;
      pushEvent(state, events, {
        type: "damage.split",
        actorId,
        targetId: target.id,
        amount,
        statusId: "damage_split",
        message: target.teamId
          ? `${amount}ダメージを、味方${splitRecipients.length}人で分け合った！`
          : `${amount}ダメージを、残っている${splitRecipients.length}人で分け合った！`,
      });
      for (const recipient of splitRecipients) {
        const share = perPlayer + (recipient.id === target.id ? remainder : 0);
        if (share > 0) {
          applyDirectDamage(
            state,
            events,
            actorId,
            recipient.id,
            share,
            element,
            "flat",
            "damage_split",
          );
        }
      }
      return;
    }
  }

  applyDirectDamage(state, events, actorId, target.id, amount, element, kind, reason);
}

function resolvePendingAttack(
  state: MatchState,
  events: BattleEvent[],
  registry: EffectRegistry,
): void {
  state.phase = "resolution";
  const stepBudget = createStepBudget(state.config.engineMaxSteps);
  const queue: PendingAttack[] = [];
  if (state.pendingAttack) {
    queue.push(state.pendingAttack);
    state.pendingAttack = null;
  }

  while (queue.length > 0) {
    const pending = queue.shift();
    if (!pending) break;
    const attacker = state.players.find((p) => p.id === pending.sourcePlayerId);
    const cardDef = registry.cards[pending.sourceCardId];

    // Emit attack VFX once for the originating attack
    if (!pending.vfxEmitted && cardDef?.vfxPreset) {
      pending.vfxEmitted = true;
      pushEvent(state, events, {
        type: "vfx.emitted",
        actorId: pending.sourcePlayerId,
        targetId: pending.targetPlayerIds[0],
        cardId: pending.sourceCardId,
        element: pending.element,
        vfxPreset: cardDef.vfxPreset,
        message: `${cardDef.name}のエフェクトが発動した`,
      });
    }

    for (const targetId of pending.targetPlayerIds) {
      const target = state.players.find((p) => p.id === targetId);
      if (!target?.alive) continue;

      const defense: PendingAttack["defenseChoices"][string] = pending.defenseChoices[targetId] ?? {
        cardId: undefined,
        mitigateFlat: 0,
        mitigateRatio: 0,
        negated: false,
        reflected: false,
        dodged: false,
      };

      // Check attacker's fog status for dodge chance on non-bypassed attacks
      if (!pending.bypassDefense && attacker?.alive) {
        const fogCtx = runStatusesHookForPlayer(
          state,
          events,
          registry,
          stepBudget,
          attacker.id,
          "defense.resolve",
          {
            actorId: attacker.id,
            selectedTargetId: target.id,
            attackElement: pending.element,
          },
        );
        if (fogCtx.defenseResult.dodged) {
          defense.dodged = true;
        }
      }

      if (defense.dodged) {
        pushEvent(state, events, {
          type: "attack.dodged",
          actorId: pending.sourcePlayerId,
          targetId: target.id,
          statusId: "fog",
          message: `霧にまぎれ、${target.name}は攻撃をかわした！`,
        });
        continue;
      }

      if (defense.reflected) {
        pushEvent(state, events, {
          type: "attack.reflected",
          actorId: target.id,
          targetId: pending.sourcePlayerId,
          cardId: defense.cardId,
          element: pending.element,
          message: `${target.name}は攻撃をはね返した！`,
        });

        const nextDepth = pending.chainDepth + 1;
        if (nextDepth >= state.config.engineMaxChainDepth) {
          pushEvent(state, events, {
            type: "engine.limit_hit",
            actorId: target.id,
            targetId: pending.sourcePlayerId,
            reason: "max_chain_depth",
            message: "はね返しは、ここで止まった",
          });
        } else if (attacker?.alive) {
          // Reflect attack back at the attacker.
          // If the attacker has a reflect-capable armor/status, simulate guard check to guarantee loop guard works.
          const attackerReflectCardIdx = attacker.hand.findIndex((cid) => {
            const c = registry.cards[cid];
            return c?.isDefense && c.effectGraph.nodes.some((n) => n.type === "action.reflect");
          });
          const reflected: PendingAttack = {
            sourcePlayerId: target.id,
            sourceCardId: pending.sourceCardId,
            extraCardIds: pending.extraCardIds,
            targetPlayerIds: [attacker.id],
            currentDefenseIndex: 0,
            element: pending.element,
            kind: pending.kind,
            baseDamage: pending.baseDamage,
            isPercent: pending.isPercent,
            targetScope: "single",
            instantDefeat: pending.instantDefeat,
            bypassDefense: false,
            pendingStatuses: pending.pendingStatuses.map((s) => ({
              ...s,
              ownerId: target.id,
            })),
            defenseChoices: {},
            chainDepth: nextDepth,
            vfxEmitted: true,
          };
          if (attackerReflectCardIdx >= 0) {
            const rcId = attacker.hand[attackerReflectCardIdx];
            const rcDef = rcId ? registry.cards[rcId] : undefined;
            if (rcDef) {
              const defCtx = createBaseContext(state, events, registry, stepBudget, {
                hook: "defense.resolve",
                actorId: target.id,
                ownerId: attacker.id,
                cardDef: rcDef,
                selectedTargetId: attacker.id,
                attackElement: pending.element,
                defenseElement: rcDef.element,
                chainDepth: nextDepth,
              });
              evaluateEffectGraph(rcDef.effectGraph, defCtx);
              if (defCtx.defenseResult.reflected) {
                reflected.defenseChoices[attacker.id] = {
                  cardId: rcDef.id,
                  mitigateFlat: defCtx.defenseResult.mitigateFlat,
                  mitigateRatio: defCtx.defenseResult.mitigateRatio,
                  negated: defCtx.defenseResult.negated,
                  reflected: true,
                  dodged: false,
                };
              }
            }
          }
          queue.push(reflected);
        }
        continue;
      }

      if (defense.negated) {
        pushEvent(state, events, {
          type: "attack.negated",
          actorId: target.id,
          targetId: pending.sourcePlayerId,
          cardId: defense.cardId,
          element: pending.element,
          message: `${target.name}は攻撃を弾いた！`,
        });
        continue;
      }

      if (pending.instantDefeat) {
        pushEvent(state, events, {
          type: "damage.instant_defeat",
          actorId: pending.sourcePlayerId,
          targetId: target.id,
          cardId: pending.sourceCardId,
          element: pending.element,
          message: `${target.name}に一撃必殺が決まった！`,
        });
        markPlayerDefeated(state, events, target, pending.sourcePlayerId, "instant_defeat");
        continue;
      }

      // Compute damage with elemental multiplier and defense mitigation
      let dmg = pending.isPercent ? target.maxHp * pending.baseDamage : pending.baseDamage;
      const elemMult = getElementMultiplier(pending.element, target.element);
      dmg *= elemMult;

      if (pending.kind !== "pierce" && !pending.bypassDefense) {
        const guards = [defense.cardId, ...(defense.extraCardIds ?? [])];
        const flat = defense.mitigateFlat;
        let ratio = defense.mitigateRatio;
        const counters = guards.some((id) => {
          const guard = id ? registry.cards[id] : undefined;
          return guard !== undefined && doesDefenseCounter(pending.element, guard.element);
        });
        if (counters) {
          ratio = Math.min(1, ratio + 0.15);
        }
        dmg = Math.max(0, (dmg - flat) * (1 - ratio));
      }

      const finalDamage = Math.max(0, Math.round(dmg));
      if (finalDamage > 0) {
        applyDamageWithSplit(
          state,
          events,
          pending.sourcePlayerId,
          target,
          finalDamage,
          pending.element,
          "flat",
          pending.sourceCardId,
        );
      } else {
        pushEvent(state, events, {
          type: "defense.resolved",
          actorId: target.id,
          targetId: pending.sourcePlayerId,
          cardId: defense.cardId,
          amount: 0,
          message: `${target.name}は攻撃を防ぎきった！`,
        });
      }

      if (target.alive) {
        for (const st of pending.pendingStatuses) {
          applyStatusToPlayer(
            state,
            events,
            registry,
            target.id,
            st.statusId,
            st.turns,
            st.ownerId,
            st.stacks,
          );
        }
      }
    }

    if (checkWinner(state, events)) {
      return;
    }
  }

  advanceToNextTurn(state, events, registry);
}

/** 重ねて出す手札を確かめ、費用を払って手札から抜く。1 枚目が主になる。 */
function takeStackFromHand(
  player: PlayerState,
  indexes: readonly number[],
  registry: EffectRegistry,
  canStack: (card: CardDefinition) => boolean,
): CardDefinition[] {
  if (indexes.length > MAX_STACK_CARDS) {
    throw new Error(`Cannot stack more than ${MAX_STACK_CARDS} cards`);
  }
  if (new Set(indexes).size !== indexes.length) {
    throw new Error("Cannot stack the same hand card twice");
  }
  const cards = indexes.map((index) => {
    const cardId = player.hand[index];
    if (!cardId) throw new Error(`Invalid cardIndex: ${index}`);
    const card = registry.cards[cardId];
    if (!card) throw new Error(`Unknown cardId: ${cardId}`);
    return card;
  });
  if (cards.length > 1 && !cards.every(canStack)) {
    throw new Error("These cards cannot be stacked together");
  }
  const costMp = cards.reduce((sum, card) => sum + card.costMp, 0);
  const costGold = cards.reduce((sum, card) => sum + card.costGold, 0);
  if (player.mp < costMp || player.gold < costGold) {
    throw new Error(`Insufficient resources for card "${cards.map((c) => c.id).join('", "')}"`);
  }
  player.mp -= costMp;
  player.gold -= costGold;
  player.hand = player.hand.filter((_, index) => !indexes.includes(index));
  return cards;
}

/**
 * Pure deterministic match reducer implementing the full phase state machine.
 */
export function step(
  state: MatchState,
  command: PlayerCommand,
  registry: EffectRegistry,
): StepResult {
  const nextState = cloneState(state);
  const events: BattleEvent[] = [];

  if (nextState.phase === "finished") {
    throw new Error("Match is already finished");
  }

  // Surrender is valid in any active phase for an alive player
  if (command.type === "surrender") {
    const player = nextState.players.find((p) => p.id === command.playerId);
    if (!player?.alive) {
      throw new Error(`Player "${command.playerId}" cannot surrender`);
    }
    pushEvent(nextState, events, {
      type: "action.surrendered",
      actorId: player.id,
      message: `${player.name}は降参した`,
    });
    markPlayerDefeated(nextState, events, player, player.id, "surrender");
    if (checkWinner(nextState, events)) {
      nextState.pendingAttack = null;
    } else if (getActivePlayer(nextState).id === player.id) {
      nextState.pendingAttack = null;
      advanceToNextTurn(nextState, events, registry);
    } else if (nextState.phase === "defense_prompt") {
      // 攻撃を受けている途中で抜けた人をとばし、残りの人の防御と結果へ進める
      promptNextDefenderOrResolve(nextState, events, registry);
    }
    nextState.version += 1;
    return { nextState, events };
  }

  if (command.type === "defend") {
    if (nextState.phase !== "defense_prompt" || !nextState.pendingAttack) {
      throw new Error("Cannot defend outside defense_prompt phase");
    }
    const pending = nextState.pendingAttack;
    const expectedDefenderId = pending.targetPlayerIds[pending.currentDefenseIndex];
    if (command.playerId !== expectedDefenderId) {
      throw new Error(`Expected defense from "${expectedDefenderId}", got "${command.playerId}"`);
    }
    const defender = nextState.players.find((p) => p.id === command.playerId);
    if (!defender?.alive) {
      throw new Error(`Defender "${command.playerId}" not found or defeated`);
    }

    const stepBudget = createStepBudget(nextState.config.engineMaxSteps);
    let mitigateFlat = 0;
    let mitigateRatio = 0;
    let negated = false;
    let reflected = false;
    let usedCardId: string | undefined;

    let extraCardIds: string[] = [];

    if (command.cardIndex !== undefined) {
      const lead = registry.cards[defender.hand[command.cardIndex] ?? ""];
      if (lead && !isDefenseCard(lead)) {
        throw new Error(`Card "${lead.id}" cannot be used for defense`);
      }
      const cards = takeStackFromHand(
        defender,
        [command.cardIndex, ...(command.extraCardIndexes ?? [])],
        registry,
        isDefenseCard,
      );
      usedCardId = cards[0]?.id;
      extraCardIds = cards.slice(1).map((card) => card.id);

      for (const [nth, card] of cards.entries()) {
        const ctx = createBaseContext(nextState, events, registry, stepBudget, {
          hook: "defense.resolve",
          actorId: pending.sourcePlayerId,
          ownerId: defender.id,
          cardDef: card,
          selectedTargetId: defender.id,
          targetIds: [defender.id],
          attackElement: pending.element,
          defenseElement: card.element,
          damageAmount: pending.baseDamage,
          chainDepth: pending.chainDepth,
        });
        evaluateEffectGraph(card.effectGraph, ctx);

        // 軽減は足し、割合は残ったダメージに順に掛ける
        mitigateFlat += ctx.defenseResult.mitigateFlat;
        mitigateRatio = 1 - (1 - mitigateRatio) * (1 - ctx.defenseResult.mitigateRatio);
        negated ||= ctx.defenseResult.negated;
        reflected ||= ctx.defenseResult.reflected;

        pushEvent(nextState, events, {
          type: "defense.resolved",
          actorId: defender.id,
          targetId: pending.sourcePlayerId,
          cardId: card.id,
          element: card.element,
          ...(nth > 0 ? { reason: "stack" } : {}),
          message:
            nth > 0
              ? `${defender.name}は「${card.name}」を重ねた`
              : `${defender.name}は「${card.name}」で防いだ`,
        });
      }
    } else {
      pushEvent(nextState, events, {
        type: "defense.resolved",
        actorId: defender.id,
        targetId: pending.sourcePlayerId,
        message: `${defender.name}はそのまま受けた`,
      });
    }

    pending.defenseChoices[defender.id] = {
      cardInstanceIndex: command.cardIndex,
      cardId: usedCardId,
      extraCardIds,
      mitigateFlat,
      mitigateRatio,
      negated,
      reflected,
      dodged: false,
    };
    pending.currentDefenseIndex += 1;
    promptNextDefenderOrResolve(nextState, events, registry);
    nextState.version += 1;
    return { nextState, events };
  }

  // Remaining commands require action_select phase and active player
  if (nextState.phase !== "action_select") {
    throw new Error(`Cannot perform "${command.type}" during phase "${nextState.phase}"`);
  }
  const actor = getActivePlayer(nextState);
  if (command.playerId !== actor.id) {
    throw new Error(`Not "${command.playerId}"'s turn (active: "${actor.id}")`);
  }

  if (command.type === "pray") {
    actor.mp = Math.min(actor.maxMp, actor.mp + PRAY_INCOME);
    actor.gold += PRAY_INCOME;
    pushEvent(nextState, events, {
      type: "action.prayed",
      actorId: actor.id,
      amount: PRAY_INCOME,
      message: `${actor.name}は祈った（MP+${PRAY_INCOME}・¥+${PRAY_INCOME}）`,
    });
    // 防具だけで手札が埋まると、攻める札を引けず対戦が終わらない。古い札と取り替えて流れを保つ
    if (actor.hand.length >= nextState.config.maxHandSize) {
      const oldest = actor.hand.shift();
      if (oldest) {
        pushEvent(nextState, events, {
          type: "card.discarded",
          actorId: actor.id,
          targetId: actor.id,
          cardId: oldest,
          reason: "pray",
          message: `${actor.name}は手札を1枚捨てた`,
        });
      }
    }
    drawCardsForPlayer(nextState, events, registry, actor.id, 1, "pray");
    advanceToNextTurn(nextState, events, registry);
    nextState.version += 1;
    return { nextState, events };
  }

  if (command.type === "exchange") {
    const amt = Math.floor(command.amount);
    if (amt <= 0) {
      throw new Error("Exchange amount must be positive");
    }
    if (command.direction === "mp_to_gold") {
      if (actor.mp < amt) {
        throw new Error("Not enough MP to exchange");
      }
      actor.mp -= amt;
      actor.gold += amt;
      pushEvent(nextState, events, {
        type: "action.exchanged",
        actorId: actor.id,
        amount: amt,
        message: `${actor.name}はMP${amt}を¥${amt}に両替した`,
      });
    } else {
      if (actor.gold < amt) {
        throw new Error("Not enough Gold to exchange");
      }
      actor.gold -= amt;
      actor.mp = Math.min(actor.maxMp, actor.mp + amt);
      pushEvent(nextState, events, {
        type: "action.exchanged",
        actorId: actor.id,
        amount: amt,
        message: `${actor.name}は¥${amt}をMP${amt}に両替した`,
      });
    }
    advanceToNextTurn(nextState, events, registry);
    nextState.version += 1;
    return { nextState, events };
  }

  if (command.type === "play_card") {
    const cardId = actor.hand[command.cardIndex];
    if (!cardId) {
      throw new Error(`Invalid cardIndex: ${command.cardIndex}`);
    }
    const cardDef = registry.cards[cardId];
    if (!cardDef) {
      throw new Error(`Unknown cardId: ${cardId}`);
    }
    if (cardDef.category === "armor") {
      throw new Error("Armor cards can only be used during defense_prompt");
    }
    if (actor.mp < cardDef.costMp || actor.gold < cardDef.costGold) {
      throw new Error(`Insufficient resources for card "${cardId}"`);
    }

    const validTargets = getValidTargets(nextState, actor.id, cardDef);
    let initialTargets: string[] = [];
    if (cardDef.targetScope === "self" || cardDef.targetScope === "none") {
      initialTargets = [actor.id];
    } else if (cardDef.targetScope === "aoe") {
      initialTargets = validTargets;
    } else {
      if (validTargets.length === 0) {
        throw new Error("No valid target available for this card");
      }
      if (command.targetPlayerId && validTargets.includes(command.targetPlayerId)) {
        initialTargets = [command.targetPlayerId];
      } else {
        initialTargets = [validTargets[0] as string];
      }
    }

    // Consume cost and cards from hand
    const cards = takeStackFromHand(
      actor,
      [command.cardIndex, ...(command.extraCardIndexes ?? [])],
      registry,
      isStackableWeapon,
    );
    const isStack = cards.length > 1;
    const attackElement = isStack ? stackElement(cards) : cardDef.element;

    const stepBudget = createStepBudget(nextState.config.engineMaxSteps);
    pushEvent(nextState, events, {
      type: "action.declared",
      actorId: actor.id,
      targetId: initialTargets[0],
      cardId: cardDef.id,
      element: cardDef.element,
      message: `${actor.name}は「${cardDef.name}」を使った！`,
    });
    for (const extra of cards.slice(1)) {
      pushEvent(nextState, events, {
        type: "action.declared",
        actorId: actor.id,
        targetId: initialTargets[0],
        cardId: extra.id,
        element: extra.element,
        reason: "stack",
        message: `${actor.name}は「${extra.name}」を重ねた！`,
      });
    }

    // Check actor status hooks on action.declared (e.g., cold fizzle)
    const preCtx = runStatusesHookForPlayer(
      nextState,
      events,
      registry,
      stepBudget,
      actor.id,
      "action.declared",
      {
        actorId: actor.id,
        selectedTargetId: initialTargets[0],
        targetIds: [...initialTargets],
        targetScope: cardDef.targetScope,
        attackElement,
        cardDef,
      },
    );
    if (preCtx.actionCanceled || preCtx.actionFizzled) {
      advanceToNextTurn(nextState, events, registry);
      nextState.version += 1;
      return { nextState, events };
    }

    // target_resolve phase: evaluate taunt_redirect, stealth_untargetable, flash
    nextState.phase = "target_resolve";
    let resolvedTargets = [...initialTargets];
    if (cardDef.targetScope === "single") {
      // Flash status on actor randomizes single target
      const hasFlash = actor.statuses.some((s) => s.statusId === "flash" && s.remainingTurns > 0);
      if (hasFlash) {
        const enemies = nextState.players.filter((p) => {
          if (!p.alive || p.id === actor.id) return false;
          if (actor.teamId && p.teamId && actor.teamId === p.teamId) return false;
          return true;
        });
        if (enemies.length > 0) {
          const pick = nextInt(nextState, enemies.length);
          nextState.prngState = pick.prngState;
          const chosen = enemies[pick.value];
          if (chosen && chosen.id !== resolvedTargets[0]) {
            resolvedTargets = [chosen.id];
            pushEvent(nextState, events, {
              type: "target.randomized",
              actorId: actor.id,
              targetId: chosen.id,
              statusId: "flash",
              reason: "flash",
              message: `閃光で目がくらみ、狙いが${chosen.name}にそれた！`,
            });
          }
        }
      }

      // Stealth untargetable check on current targets
      for (const tid of [...resolvedTargets]) {
        const stealthCtx = runStatusesHookForPlayer(
          nextState,
          events,
          registry,
          stepBudget,
          tid,
          "target.resolve",
          {
            actorId: actor.id,
            selectedTargetId: tid,
            targetIds: [...resolvedTargets],
            targetScope: "single",
            attackElement,
            cardDef,
          },
        );
        resolvedTargets = stealthCtx.targetIds;
      }

      // Taunt redirect check on alive non-actor enemies
      const potentialTaunters = nextState.players.filter((p) => {
        if (!p.alive || p.id === actor.id) return false;
        if (actor.teamId && p.teamId && actor.teamId === p.teamId) return false;
        return p.statuses.some((s) => s.statusId === "taunt_redirect" && s.remainingTurns > 0);
      });
      for (const taunter of potentialTaunters) {
        const tauntCtx = runStatusesHookForPlayer(
          nextState,
          events,
          registry,
          stepBudget,
          taunter.id,
          "target.resolve",
          {
            actorId: actor.id,
            selectedTargetId: resolvedTargets[0],
            targetIds: [...resolvedTargets],
            targetScope: "single",
            attackElement,
            cardDef,
          },
        );
        if (tauntCtx.targetIds.length > 0 && tauntCtx.targetIds[0] === taunter.id) {
          resolvedTargets = [taunter.id];
          break;
        }
      }
    }

    // Evaluate card effectGraph
    const shouldStageAttack =
      Boolean(cardDef.isAttack) ||
      cardDef.category === "weapon" ||
      (cardDef.targetScope !== "self" &&
        cardDef.effectGraph.nodes.some(
          (n) =>
            (n.type === "action.deal_damage" && n.params.selfDamage !== true) ||
            n.type === "action.instant_defeat",
        ));

    const contexts = cards.map((card) => {
      const ctx = createBaseContext(nextState, events, registry, stepBudget, {
        hook: "action.declared",
        actorId: actor.id,
        ownerId: actor.id,
        cardDef: card,
        selectedTargetId: resolvedTargets[0],
        targetIds: [...resolvedTargets],
        targetScope: card.targetScope,
        attackElement: card.element,
        stageOffensiveActions: shouldStageAttack,
      });
      evaluateEffectGraph(card.effectGraph, ctx);
      return ctx;
    });
    const stagedDamages = contexts.flatMap((ctx) => ctx.stagedDamages);
    const stagedStatuses = contexts.flatMap((ctx) => ctx.stagedStatuses);
    const stagedInstantDefeat = contexts[0]?.stagedInstantDefeat ?? null;

    // 反動は先に受ける。とどめの一撃が相打ちにならないよう、反動では倒れない
    for (const dmg of stagedDamages) {
      if (dmg.isSelfDamage) {
        for (const tid of dmg.targetIds) {
          applyDirectDamage(
            nextState,
            events,
            actor.id,
            tid,
            dmg.amount,
            dmg.element,
            dmg.kind,
            "drawback",
            1,
          );
        }
      }
    }

    const offensiveDamages = stagedDamages.filter((d) => !d.isSelfDamage);
    const hasInstantDefeat = stagedInstantDefeat !== null;
    const hasStagedAttack = offensiveDamages.length > 0 || hasInstantDefeat;

    if (shouldStageAttack && hasStagedAttack && resolvedTargets.length > 0) {
      const primary = offensiveDamages[0];
      const totalFlat = offensiveDamages.reduce(
        (sum, d) => (d.kind === "percent" ? sum : sum + d.amount),
        0,
      );
      const isPercent = !hasInstantDefeat && primary?.kind === "percent";
      const baseDamage = isPercent ? primary.amount : totalFlat;
      const pendingTargets = hasInstantDefeat
        ? (stagedInstantDefeat?.targetIds ?? resolvedTargets)
        : resolvedTargets;
      const bypassDefense = hasInstantDefeat
        ? Boolean(stagedInstantDefeat?.bypassDefense)
        : offensiveDamages.length > 0 &&
          (isStack
            ? offensiveDamages.every((d) => d.ignoreDefense)
            : Boolean(primary?.ignoreDefense));

      nextState.pendingAttack = {
        sourcePlayerId: actor.id,
        sourceCardId: cardDef.id,
        extraCardIds: cards.slice(1).map((card) => card.id),
        targetPlayerIds: pendingTargets.filter((id) =>
          nextState.players.some((p) => p.id === id && p.alive),
        ),
        currentDefenseIndex: 0,
        element: isStack ? attackElement : (primary?.element ?? cardDef.element),
        // 重ねたときは、全部が貫通のときだけ貫通する
        kind:
          isStack && offensiveDamages.some((d) => d.kind !== "pierce")
            ? "flat"
            : (primary?.kind ?? "flat"),
        baseDamage,
        isPercent,
        targetScope: cardDef.targetScope,
        instantDefeat: hasInstantDefeat,
        bypassDefense,
        pendingStatuses: stagedStatuses.map((s) => ({
          statusId: s.statusId,
          turns: s.turns,
          stacks: s.stacks,
          ownerId: s.ownerId,
        })),
        defenseChoices: {},
        chainDepth: 0,
        vfxEmitted: contexts.some((ctx) => ctx.vfxEmitted),
      };

      if (nextState.pendingAttack.targetPlayerIds.length === 0) {
        nextState.pendingAttack = null;
        advanceToNextTurn(nextState, events, registry);
      } else {
        promptNextDefenderOrResolve(nextState, events, registry);
      }
      nextState.version += 1;
      return { nextState, events };
    }

    // Non-attack card: apply any staged statuses & skip defense_prompt
    for (const st of stagedStatuses) {
      for (const tid of st.targetIds) {
        applyStatusToPlayer(
          nextState,
          events,
          registry,
          tid,
          st.statusId,
          st.turns,
          st.ownerId,
          st.stacks,
        );
      }
    }

    if (!checkWinner(nextState, events)) {
      advanceToNextTurn(nextState, events, registry);
    }
    nextState.version += 1;
    return { nextState, events };
  }

  throw new Error(`Unsupported command type`);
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
  const currentDefensePlayerId =
    state.phase === "defense_prompt" && state.pendingAttack
      ? (state.pendingAttack.targetPlayerIds[state.pendingAttack.currentDefenseIndex] ?? null)
      : null;

  const waitingForPlayerId =
    state.phase === "finished"
      ? null
      : state.phase === "defense_prompt"
        ? currentDefensePlayerId
        : activePlayer.id;

  const knownCards: Record<string, CardDefinition> = {};
  const knownStatuses: Record<string, StatusDefinition> = {};

  const viewer = state.players.find((p) => p.id === viewerPlayerId);
  if (viewer) {
    for (const cardId of viewer.hand) {
      const def = registry.cards[cardId];
      if (def) knownCards[cardId] = def;
    }
  }
  if (state.pendingAttack) {
    const { sourceCardId, extraCardIds = [] } = state.pendingAttack;
    for (const cardId of [sourceCardId, ...extraCardIds]) {
      const def = registry.cards[cardId];
      if (def) knownCards[def.id] = def;
    }
  }
  for (const p of state.players) {
    for (const s of p.statuses) {
      const def = registry.statuses[s.statusId];
      if (def) knownStatuses[s.statusId] = def;
    }
  }

  const validTargetsByCardIndex: Record<number, string[]> = {};
  if (viewer?.alive && state.phase === "action_select" && activePlayer.id === viewerPlayerId) {
    for (let i = 0; i < viewer.hand.length; i++) {
      const cardId = viewer.hand[i];
      const def = cardId ? registry.cards[cardId] : undefined;
      if (!def || def.category === "armor") continue;
      validTargetsByCardIndex[i] = getValidTargets(state, viewer.id, def);
    }
  }

  return {
    matchId: state.matchId,
    version: state.version,
    lastEventSeq: state.lastEventSeq,
    turn: state.turn,
    activePlayerId: activePlayer.id,
    waitingForPlayerId,
    phase: state.phase,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      isCpu: p.isCpu,
      cpuProfile: p.cpuProfile,
      teamId: p.teamId,
      hp: p.hp,
      maxHp: p.maxHp,
      mp: p.mp,
      maxMp: p.maxMp,
      gold: p.gold,
      handCount: p.hand.length,
      hand: p.id === viewerPlayerId ? [...p.hand] : undefined,
      statuses: p.statuses.map((s) => ({ ...s })),
      alive: p.alive,
      element: p.element,
    })),
    pendingAttack: state.pendingAttack
      ? {
          sourcePlayerId: state.pendingAttack.sourcePlayerId,
          sourceCardId: state.pendingAttack.sourceCardId,
          extraCardIds: [...(state.pendingAttack.extraCardIds ?? [])],
          targetPlayerIds: [...state.pendingAttack.targetPlayerIds],
          currentDefensePlayerId,
          element: state.pendingAttack.element,
          kind: state.pendingAttack.kind,
          baseDamage: state.pendingAttack.baseDamage,
          instantDefeat: state.pendingAttack.instantDefeat,
          bypassDefense: state.pendingAttack.bypassDefense,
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
 * ドローと捨札は「何枚か」は公開情報だが「どのカードか」は本人だけが知ってよい。
 */
export function maskEventsForPlayer(
  events: readonly BattleEvent[],
  viewerPlayerId: string,
): BattleEvent[] {
  return events.map((event) => {
    if (event.type !== "card.drawn" && event.type !== "card.discarded") return event;
    const handOwnerId = event.targetId ?? event.actorId;
    if (handOwnerId === viewerPlayerId) return event;

    const { cardId: _cardId, meta: _meta, ...visible } = event;
    return event.type === "card.drawn"
      ? { ...visible, message: event.message.replace(/「[^」]*」を引いた$/, "カードを1枚引いた") }
      : visible;
  });
}
