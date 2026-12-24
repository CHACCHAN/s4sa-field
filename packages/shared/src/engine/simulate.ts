import { decideCpuCommand } from "./cpu";
import { createInitialMatchState, step } from "./reducer";
import type { BattleEvent, CardDefinition, EffectRegistry, MatchConfig, MatchState } from "./types";

export interface SimulateCardTrialsInput {
  candidateCard: CardDefinition;
  registry: EffectRegistry;
  config: MatchConfig;
  trials: number;
  mode: "1v1" | "4p";
  seed?: number;
}

export interface SimulateCardTrialsResult {
  trials: number;
  mode: "1v1" | "4p";
  avgDamageDealt: number;
  procRateObserved: number;
  winRate: number;
  sampleLogs: string[];
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function getWaitingPlayerId(state: MatchState): string | undefined {
  if (state.phase === "defense_prompt" && state.pendingAttack) {
    return state.pendingAttack.targetPlayerIds[state.pendingAttack.currentDefenseIndex];
  }
  return state.players[state.activePlayerIndex]?.id;
}

/**
 * Runs deterministic headless CPU-assisted trials where player 0 starts with `candidateCard`
 * in hand (with sufficient initial MP/Gold to cast it when played) and measures average damage
 * dealt by `candidateCard`, observed trigger/proc rate, win rate, and concise sample logs.
 */
export function simulateCardTrials(input: SimulateCardTrialsInput): SimulateCardTrialsResult {
  const trialCount = Math.max(1, Math.min(200, Math.floor(input.trials)));
  const playerCount = input.mode === "4p" ? 4 : 2;
  const baseSeed = input.seed ?? 20260401;
  const maxActionsPerTrial = input.mode === "4p" ? 300 : 180;

  const candidateId = input.candidateCard.id;
  const mergedRegistry: EffectRegistry = {
    cards: {
      ...input.registry.cards,
      [candidateId]: input.candidateCard,
    },
    statuses: input.registry.statuses,
  };

  // Ensure the simulation config allows the candidate card if it is exception-tier.
  const simConfig: MatchConfig = {
    ...input.config,
    allowExceptionCards:
      input.config.allowExceptionCards || input.candidateCard.tier === "exception",
  };

  const hasInstantDefeat = input.candidateCard.effectGraph.nodes.some(
    (n) => n.type === "action.instant_defeat",
  );
  const hasChanceNode = input.candidateCard.effectGraph.nodes.some((n) => n.type === "cond.chance");
  const hasBigDamageNode = input.candidateCard.effectGraph.nodes.some((n) => {
    if (n.type !== "action.deal_damage" || n.params.selfDamage === true) return false;
    return n.params.amount >= 20;
  });

  const profiles = ["tactical", "balanced", "aggressive", "balanced"] as const;
  const elements = ["none", "fire", "water", "wood"] as const;

  let totalDamageDealt = 0;
  let totalProcs = 0;
  let totalPlays = 0;
  let wins = 0;
  const sampleLogs: string[] = [];

  for (let t = 0; t < trialCount; t++) {
    const trialSeed = (baseSeed + Math.imul(t + 1, 2654435761)) >>> 0;
    let state = createInitialMatchState({
      matchId: `sim-${trialSeed}`,
      seed: trialSeed,
      players: Array.from({ length: playerCount }, (_, idx) => ({
        id: `sim_p${idx}`,
        name: idx === 0 ? "検証プレイヤー" : `CPU ${idx}`,
        isCpu: true,
        cpuProfile: profiles[idx % profiles.length],
        element: elements[idx % elements.length],
      })),
      config: simConfig,
      registry: mergedRegistry,
    });

    const p0 = state.players[0];
    if (p0) {
      // Ensure player 0 holds the candidate card in slot 0 and can afford to cast it.
      if (p0.hand.length > 0) {
        p0.hand[0] = candidateId;
      } else {
        p0.hand.push(candidateId);
      }
      p0.mp = Math.min(p0.maxMp, Math.max(p0.mp, input.candidateCard.costMp));
      p0.gold = Math.max(p0.gold, input.candidateCard.costGold);
    }

    let trialDamage = 0;
    let trialPlayed = false;
    let trialProcced = false;
    let candidatePlayedThisTurn = false;
    let actions = 0;

    while (state.phase !== "finished" && actions < maxActionsPerTrial) {
      const actorId = getWaitingPlayerId(state);
      if (!actorId) break;

      const isP0Turn = actorId === "sim_p0" && state.phase === "action_select";
      const isP0Defense = actorId === "sim_p0" && state.phase === "defense_prompt";
      const activeP0 = state.players[0];
      const candidateIdx = activeP0 ? activeP0.hand.indexOf(candidateId) : -1;

      let command = decideCpuCommand(state, actorId, mergedRegistry);

      // Force player 0 to test the candidate card as soon as legally playable.
      if (
        !trialPlayed &&
        candidateIdx >= 0 &&
        activeP0 &&
        activeP0.mp >= input.candidateCard.costMp &&
        activeP0.gold >= input.candidateCard.costGold
      ) {
        if (isP0Turn && input.candidateCard.category !== "armor") {
          const enemies = state.players.filter((p) => p.alive && p.id !== "sim_p0");
          const nonStealthed = enemies.filter(
            (p) =>
              !p.statuses.some(
                (s) => s.statusId === "stealth_untargetable" && s.remainingTurns > 0,
              ),
          );
          const targetId =
            input.candidateCard.targetScope === "single"
              ? (nonStealthed[0]?.id ?? enemies[0]?.id)
              : undefined;
          if (
            input.candidateCard.targetScope !== "single" ||
            (targetId !== undefined && nonStealthed.length > 0)
          ) {
            command = {
              type: "play_card",
              playerId: "sim_p0",
              cardIndex: candidateIdx,
              targetPlayerId: targetId,
            };
            trialPlayed = true;
            candidatePlayedThisTurn = true;
          }
        } else if (
          isP0Defense &&
          (input.candidateCard.category === "armor" || input.candidateCard.isDefense) &&
          !state.pendingAttack?.bypassDefense
        ) {
          command = {
            type: "defend",
            playerId: "sim_p0",
            cardIndex: candidateIdx,
          };
          trialPlayed = true;
          candidatePlayedThisTurn = true;
        }
      }

      const result = step(state, command, mergedRegistry);
      state = result.nextState;
      actions += 1;

      if (candidatePlayedThisTurn) {
        collectEventsMetrics(result.events);
        if (state.phase !== "defense_prompt") {
          candidatePlayedThisTurn = false;
        }
      } else {
        // Also track delayed damage from the candidate card (e.g., pending attack resolved after defender acts).
        for (const ev of result.events) {
          if (
            ev.type === "damage.applied" &&
            ev.actorId === "sim_p0" &&
            ev.targetId !== "sim_p0" &&
            ev.reason === candidateId
          ) {
            trialDamage += ev.amount ?? 0;
            if (hasBigDamageNode && (ev.amount ?? 0) >= 20) {
              trialProcced = true;
            }
          }
          if (
            ev.type === "damage.instant_defeat" &&
            ev.actorId === "sim_p0" &&
            ev.cardId === candidateId
          ) {
            trialProcced = true;
          }
          if (
            ev.type === "status.applied" &&
            ev.actorId === "sim_p0" &&
            !hasInstantDefeat &&
            !hasBigDamageNode &&
            hasChanceNode
          ) {
            trialProcced = true;
          }
        }
      }

      if (t === 0 && sampleLogs.length < 12) {
        for (const ev of result.events) {
          if (sampleLogs.length >= 12) break;
          if (ev.type === "turn.started" || ev.type === "vfx.emitted") continue;
          sampleLogs.push(`[T${ev.turn}] ${ev.message}`);
        }
      }
    }

    function collectEventsMetrics(events: BattleEvent[]): void {
      for (const ev of events) {
        if (
          ev.type === "damage.applied" &&
          ev.actorId === "sim_p0" &&
          ev.targetId !== "sim_p0" &&
          (ev.reason === candidateId || ev.reason === "damage_split")
        ) {
          trialDamage += ev.amount ?? 0;
          if (hasBigDamageNode && (ev.amount ?? 0) >= 20) {
            trialProcced = true;
          }
        } else if (
          ev.type === "damage.instant_defeat" &&
          ev.actorId === "sim_p0" &&
          ev.cardId === candidateId
        ) {
          trialProcced = true;
        } else if (
          ev.type === "heal.applied" &&
          ev.actorId === "sim_p0" &&
          input.candidateCard.category !== "weapon"
        ) {
          trialProcced = true;
        } else if (
          (ev.type === "attack.negated" || ev.type === "attack.reflected") &&
          ev.actorId === "sim_p0" &&
          ev.cardId === candidateId
        ) {
          trialProcced = true;
        } else if (
          ev.type === "defense.resolved" &&
          ev.actorId === "sim_p0" &&
          ev.cardId === candidateId
        ) {
          trialProcced = true;
        } else if (
          ev.type === "status.applied" &&
          ev.actorId === "sim_p0" &&
          !hasInstantDefeat &&
          !hasBigDamageNode
        ) {
          trialProcced = true;
        } else if (
          (ev.type === "resource.changed" || ev.type === "card.drawn") &&
          ev.actorId === "sim_p0" &&
          !hasChanceNode
        ) {
          trialProcced = true;
        }
      }
    }

    if (trialPlayed) {
      totalPlays += 1;
      totalDamageDealt += trialDamage;
      if (trialProcced || (!hasChanceNode && trialDamage > 0)) {
        totalProcs += 1;
      }
    }
    if (state.winnerId === "sim_p0") {
      wins += 1;
    }
  }

  const denom = Math.max(1, totalPlays);
  return {
    trials: trialCount,
    mode: input.mode,
    avgDamageDealt: round3(totalDamageDealt / denom),
    procRateObserved: round3(totalProcs / denom),
    winRate: round3(wins / trialCount),
    sampleLogs,
  };
}
