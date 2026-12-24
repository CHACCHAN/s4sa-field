import type { DamageKind, EffectGraphV1 } from "../ir";
import type { CardCategory, CardTier, Element } from "../types";
import type { VfxPresetV1 } from "../vfx";
import type { MatchPhase } from "../ws";

export type CpuProfile = "balanced" | "aggressive" | "tactical";

export type TargetScope = "single" | "aoe" | "self" | "none";

export interface CardDefinition {
  id: string;
  name: string;
  description: string;
  category: Exclude<CardCategory, "status">;
  element: Element;
  tier: CardTier;
  costMp: number;
  costGold: number;
  drawWeight: number;
  targetScope: TargetScope;
  /** True for cards that trigger a defense prompt on targeted enemies. */
  isAttack?: boolean;
  /** True for cards usable during defense_prompt. */
  isDefense?: boolean;
  /** Whether the card can be discarded/used multiple times (all standard cards are consumed). */
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  /** カード絵の URL。標準カードは画面側が id から同梱画像を引くため未設定でよい。 */
  imageUrl?: string | null;
  tags?: readonly string[];
}

export interface StatusDefinition {
  id: string;
  name: string;
  description: string;
  element: Element;
  effectGraph: EffectGraphV1;
  vfxPreset?: VfxPresetV1;
  maxStacks?: number;
}

export interface EffectRegistry {
  cards: Readonly<Record<string, CardDefinition>>;
  statuses: Readonly<Record<string, StatusDefinition>>;
}

export interface ActiveStatus {
  statusId: string;
  remainingTurns: number;
  stacks: number;
  ownerId: string;
}

export interface PlayerState {
  id: string;
  name: string;
  isCpu: boolean;
  cpuProfile?: CpuProfile;
  teamId?: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  gold: number;
  hand: string[];
  statuses: ActiveStatus[];
  alive: boolean;
  /** Primary affinity element for elemental interactions (optional). */
  element: Element;
}

export interface PendingStatusApplication {
  statusId: string;
  turns: number;
  stacks: number;
  ownerId: string;
}

export interface PendingAttack {
  sourcePlayerId: string;
  sourceCardId: string;
  /** 重ねて出した武器（最初の 1 枚は sourceCardId） */
  extraCardIds?: string[];
  targetPlayerIds: string[];
  currentDefenseIndex: number;
  element: Element;
  kind: DamageKind;
  baseDamage: number;
  isPercent?: boolean;
  targetScope: TargetScope;
  instantDefeat: boolean;
  bypassDefense: boolean;
  pendingStatuses: PendingStatusApplication[];
  /** Per-target defense decisions keyed by playerId. */
  defenseChoices: Record<
    string,
    {
      cardInstanceIndex?: number;
      cardId?: string;
      /** 重ねて出した防具（最初の 1 枚は cardId） */
      extraCardIds?: string[];
      mitigateFlat: number;
      mitigateRatio: number;
      negated: boolean;
      reflected: boolean;
      dodged: boolean;
    }
  >;
  /** Extra status applications / resource / draw intents queued during declaration. */
  fizzled?: boolean;
  chainDepth: number;
  vfxEmitted?: boolean;
}

export interface MatchConfig {
  defaultHp: number;
  maxHpCap: number;
  defaultMp: number;
  maxMpCap: number;
  defaultGold: number;
  initialHandSize: number;
  maxHandSize: number;
  /** 番のはじめに引く枚数 */
  turnDraw: number;
  /** 番のはじめに増える MP と¥ */
  turnIncome: number;
  engineMaxSteps: number;
  engineMaxChainDepth: number;
}

export interface MatchState {
  matchId: string;
  version: number;
  lastEventSeq: number;
  turn: number;
  activePlayerIndex: number;
  phase: MatchPhase;
  prngState: number;
  players: PlayerState[];
  pendingAttack: PendingAttack | null;
  winnerId: string | null;
  winnerTeamId: string | null;
  config: MatchConfig;
}

export type PlayerCommand =
  | {
      type: "play_card";
      playerId: string;
      cardIndex: number;
      /** 一緒に重ねて出す武器の手札番号 */
      extraCardIndexes?: number[];
      targetPlayerId?: string;
    }
  | {
      type: "pray";
      playerId: string;
    }
  | {
      type: "exchange";
      playerId: string;
      direction: "mp_to_gold" | "gold_to_mp";
      amount: number;
    }
  | {
      type: "defend";
      playerId: string;
      cardIndex?: number;
      /** 一緒に重ねて出す防具の手札番号 */
      extraCardIndexes?: number[];
    }
  | {
      type: "surrender";
      playerId: string;
    };

export type BattleEventType =
  | "match.started"
  | "turn.started"
  | "turn.ended"
  | "action.declared"
  | "action.fizzled"
  | "action.prayed"
  | "action.exchanged"
  | "action.surrendered"
  | "target.redirected"
  | "target.excluded"
  | "target.randomized"
  | "defense.prompted"
  | "defense.resolved"
  | "attack.dodged"
  | "attack.negated"
  | "attack.reflected"
  | "damage.split"
  | "damage.applied"
  | "damage.instant_defeat"
  | "heal.applied"
  | "heal.inverted"
  | "resource.changed"
  | "card.drawn"
  | "card.discarded"
  | "status.applied"
  | "status.removed"
  | "status.ticked"
  | "status.expired"
  | "vfx.emitted"
  | "player.defeated"
  | "match.finished"
  | "engine.limit_hit";

export interface BattleEvent {
  seq: number;
  type: BattleEventType;
  turn: number;
  actorId?: string;
  targetId?: string;
  cardId?: string;
  statusId?: string;
  amount?: number;
  element?: Element;
  reason?: string;
  vfxPreset?: VfxPresetV1;
  message: string;
  meta?: Record<string, unknown>;
  /** この出来事の直後の全員の状態。画面が結果を順に見せるために使う（公開情報だけを含む）。 */
  players?: PlayerSnapshot[];
}

export type PlayerSnapshot = Pick<
  MaskedPlayerView,
  "id" | "hp" | "maxHp" | "mp" | "gold" | "handCount" | "alive" | "statuses"
>;

export interface MaskedPlayerView {
  id: string;
  name: string;
  isCpu: boolean;
  cpuProfile?: CpuProfile;
  teamId?: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  gold: number;
  handCount: number;
  /** Only populated for the viewer themselves. */
  hand?: string[];
  statuses: ActiveStatus[];
  alive: boolean;
  element: Element;
}

export interface MaskedMatchView {
  matchId: string;
  version: number;
  lastEventSeq: number;
  turn: number;
  activePlayerId: string;
  waitingForPlayerId: string | null;
  phase: MatchPhase;
  players: MaskedPlayerView[];
  pendingAttack: {
    sourcePlayerId: string;
    sourceCardId: string;
    extraCardIds: string[];
    targetPlayerIds: string[];
    currentDefensePlayerId: string | null;
    element: Element;
    kind: DamageKind;
    baseDamage: number;
    instantDefeat: boolean;
    bypassDefense: boolean;
  } | null;
  validTargetsByCardIndex: Record<number, string[]>;
  winnerId: string | null;
  winnerTeamId: string | null;
  config: MatchConfig;
  viewerPlayerId: string;
  /** Card definitions referenced in viewer's hand, pending attack, or active statuses. */
  knownCards: Record<string, CardDefinition>;
  knownStatuses: Record<string, StatusDefinition>;
}

export interface StepResult {
  nextState: MatchState;
  events: BattleEvent[];
}

export interface InitialPlayerInput {
  id: string;
  name: string;
  isCpu?: boolean;
  cpuProfile?: CpuProfile;
  teamId?: string;
  element?: Element;
}

export interface CreateInitialMatchStateInput {
  matchId: string;
  seed: number;
  players: InitialPlayerInput[];
  config: MatchConfig;
  registry: EffectRegistry;
}
