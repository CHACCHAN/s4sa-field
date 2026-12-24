import {
  createInitialMatchState,
  DEFAULT_MATCH_CONFIG,
  getWaitingPlayer,
  type HandCard,
  type MatchConfig,
  type MatchState,
  OFFICIAL_CARDS,
  OFFICIAL_REGISTRY,
  type PlayerCommand,
  type PlayerState,
  step,
} from "../src";

export function cardId(name: string): string {
  const card = OFFICIAL_CARDS.find((one) => one.name === name);
  if (!card) throw new Error(`「${name}」というカードはありません`);
  return card.id;
}

export function cardOf(name: string) {
  const card = OFFICIAL_REGISTRY.cards[cardId(name)];
  if (!card) throw new Error(name);
  return card;
}

type Setup = Partial<Omit<PlayerState, "hand" | "statuses">> & {
  hand?: Array<string | HandCard>;
  statuses?: Array<string | { statusId: string; remainingTurns: number | null }>;
};

/** a, b, c … の人が、決めた手札で向かい合っている局面をつくる。最初の番は a。 */
export function setUp(setups: Setup[], config: Partial<MatchConfig> = {}, seed = 7): MatchState {
  const state = createInitialMatchState({
    matchId: "test",
    seed,
    config: { ...DEFAULT_MATCH_CONFIG, ...config },
    registry: OFFICIAL_REGISTRY,
    players: setups.map((setup, i) => {
      const id = String.fromCharCode(97 + i);
      return { id, name: id.toUpperCase(), teamId: setup.teamId, isCpu: setup.isCpu };
    }),
  });
  for (const [i, setup] of setups.entries()) {
    const player = state.players[i];
    if (!player) continue;
    const { hand = [], statuses = [], ...rest } = setup;
    Object.assign(player, rest);
    player.hand = hand.map((held) => (typeof held === "string" ? { id: cardId(held) } : held));
    player.statuses = statuses.map((status) =>
      typeof status === "string" ? { statusId: status, remainingTurns: null } : status,
    );
  }
  return state;
}

export function playerOf(state: MatchState, id: string): PlayerState {
  const player = state.players.find((p) => p.id === id);
  if (!player) throw new Error(id);
  return player;
}

/** 名前で選んだ手札を使う */
export function play(
  state: MatchState,
  playerId: string,
  names: string[],
  extra: Partial<Extract<PlayerCommand, { type: "play_card" }>> = {},
) {
  const [cardIndex = -1, ...extraCardIndexes] = indexesOf(state, playerId, names);
  return step(
    state,
    { type: "play_card", playerId, cardIndex, extraCardIndexes, ...extra },
    OFFICIAL_REGISTRY,
  );
}

export function defend(state: MatchState, playerId: string, names: string[] = []) {
  return step(
    state,
    { type: "defend", playerId, cardIndexes: indexesOf(state, playerId, names) },
    OFFICIAL_REGISTRY,
  );
}

/** 飛んできた攻撃を、だれも防がずに受け止めたあとの局面 */
export function acceptAll(state: MatchState): MatchState {
  let current = state;
  while (current.phase === "defense_prompt") {
    const waiting = getWaitingPlayer(current);
    if (!waiting) break;
    current = defend(current, waiting.id).nextState;
  }
  return current;
}

function indexesOf(state: MatchState, playerId: string, names: string[]): number[] {
  const used = new Set<number>();
  return names.map((name) => {
    const index = playerOf(state, playerId).hand.findIndex(
      (held, i) => !used.has(i) && (held.seenAs ?? held.id) === cardId(name),
    );
    used.add(index);
    return index;
  });
}
