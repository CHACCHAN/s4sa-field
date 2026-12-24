import { decideCpuCommand } from "./cpu";
import { createInitialMatchState, getValidTargets, getWaitingPlayer, step } from "./reducer";
import { canGuardWith } from "./rules";
import type {
  BattleEvent,
  CardDefinition,
  CpuProfile,
  EffectRegistry,
  MatchConfig,
  MatchState,
  PlayerCommand,
} from "./types";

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

const TESTER = "sim_p0";
const PROFILES: readonly CpuProfile[] = ["tactical", "balanced", "aggressive", "balanced"];
const MAX_ACTIONS = { "1v1": 400, "4p": 800 } as const;
const SAMPLE_LOG_LINES = 12;

/** 本人が 1 枚目に持っている試作カードを、使えるようになったらすぐ使う。 */
function tryCandidate(state: MatchState, card: CardDefinition): PlayerCommand | null {
  const player = state.players[0];
  const cardIndex = player?.hand.findIndex((held) => held.id === card.id) ?? -1;
  if (!player || cardIndex < 0 || player.mp < card.costMp) return null;
  if (state.phase === "defense_prompt") {
    const attack = state.pendingAttack;
    return attack && canGuardWith(card, attack)
      ? { type: "defend", playerId: TESTER, cardIndexes: [cardIndex] }
      : null;
  }
  if (card.category === "armor" || card.trade) return null;
  const targets = getValidTargets(state, TESTER, card);
  if (targets.length === 0) return null;
  return { type: "play_card", playerId: TESTER, cardIndex, targetPlayerId: targets[0] };
}

/** その出来事が、試作カードのいちばんの見せ場か。確率で決まる効果は、当たりだけを数える。 */
function createProcCheck(card: CardDefinition): (event: BattleEvent) => boolean {
  const { nodes } = card.effectGraph;
  const has = (type: string) => nodes.some((node) => node.type === type);
  if (has("action.instant_defeat")) {
    return (event) => event.type === "damage.instant_defeat" && event.cardId === card.id;
  }
  if (has("cond.chance")) {
    const amounts = nodes.flatMap((node) =>
      node.type === "action.deal_damage" && !node.params.selfDamage ? [node.params.amount] : [],
    );
    if (amounts.length > 1) {
      const small = Math.min(...amounts);
      return (event) =>
        event.type === "damage.applied" && event.reason === card.id && (event.amount ?? 0) > small;
    }
    if (has("status.apply")) return (event) => event.type === "status.applied";
  }
  const effects = new Set<BattleEvent["type"]>([
    "damage.applied",
    "damage.instant_defeat",
    "defense.resolved",
    "heal.applied",
    "resource.changed",
    "status.applied",
    "status.worsened",
    "status.removed",
    "card.drawn",
    "card.discarded",
  ]);
  return (event) => effects.has(event.type) && event.actorId === TESTER;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/**
 * 試作カードを 1 枚目に持たせた対戦を、コンピューター同士で何度も行い、手ごたえを測る。
 * 同じ seed なら、いつも同じ結果になる。
 */
export function simulateCardTrials(input: SimulateCardTrialsInput): SimulateCardTrialsResult {
  const { candidateCard, mode, config } = input;
  const trials = Math.max(1, Math.min(200, Math.floor(input.trials)));
  const registry: EffectRegistry = {
    cards: { ...input.registry.cards, [candidateCard.id]: candidateCard },
    statuses: input.registry.statuses,
  };
  const isProc = createProcCheck(candidateCard);

  let damage = 0;
  let procs = 0;
  let plays = 0;
  let wins = 0;
  const sampleLogs: string[] = [];

  for (let trial = 0; trial < trials; trial++) {
    const seed = ((input.seed ?? 20260401) + Math.imul(trial + 1, 2654435761)) >>> 0;
    let state = createInitialMatchState({
      matchId: `sim-${seed}`,
      seed,
      players: Array.from({ length: mode === "4p" ? 4 : 2 }, (_, index) => ({
        id: `sim_p${index}`,
        name: index === 0 ? "試し手" : `相手${index}`,
        isCpu: true,
        cpuProfile: PROFILES[index],
      })),
      config,
      registry,
    });
    const tester = state.players[0];
    if (tester) {
      tester.hand[0] = { id: candidateCard.id };
      tester.mp = Math.max(tester.mp, candidateCard.costMp);
    }

    let played = false;
    let proc = false;
    for (let actions = 0; state.phase !== "finished" && actions < MAX_ACTIONS[mode]; actions++) {
      const waiting = getWaitingPlayer(state);
      if (!waiting) break;
      const forced = !played && waiting.id === TESTER ? tryCandidate(state, candidateCard) : null;
      if (forced) {
        played = true;
        plays += 1;
      }
      const { nextState, events } = step(
        state,
        forced ?? decideCpuCommand(state, waiting.id, registry),
        registry,
      );
      state = nextState;
      // 試作カードの攻撃は、相手が防いだあとで届く
      const fromCandidate = (event: BattleEvent) =>
        event.reason === candidateCard.id || event.cardId === candidateCard.id;
      for (const event of events) {
        if (
          event.type === "damage.applied" &&
          event.actorId === TESTER &&
          event.targetId !== TESTER &&
          fromCandidate(event)
        ) {
          damage += event.amount ?? 0;
        }
        if (played && !proc && (forced || fromCandidate(event)) && isProc(event)) proc = true;
        if (
          trial === 0 &&
          sampleLogs.length < SAMPLE_LOG_LINES &&
          event.type !== "vfx.emitted" &&
          event.type !== "card.drawn"
        ) {
          sampleLogs.push(event.message);
        }
      }
    }
    if (proc) procs += 1;
    if (state.winnerId === TESTER) wins += 1;
  }

  const perPlay = Math.max(1, plays);
  return {
    trials,
    mode,
    avgDamageDealt: round3(damage / perPlay),
    procRateObserved: round3(procs / perPlay),
    winRate: round3(wins / trials),
    sampleLogs,
  };
}
