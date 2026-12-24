import type { EffectGraphV1 } from "../ir";
import type { CardCategory, CardTier, Element } from "../types";
import type { VfxPresetV1 } from "../vfx";
import type { MatchPhase } from "../ws";

export type CpuProfile = "balanced" | "aggressive" | "tactical";

/** 使う相手。`any` は、自分も入れただれか 1 人（回復や加護のように、もらって嬉しいもの） */
export type TargetScope = "single" | "any" | "aoe" | "self" | "none";

export type TradeKind = "sell" | "buy" | "exchange";

/**
 * 防ぎ方。
 * - block: 攻撃から数字を引く（守）
 * - reflect: 攻撃した人へはね返す
 * - deflect: ほかのだれかへ弾く
 * - stop: 打ち消す
 */
export type GuardStyle = "block" | "reflect" | "deflect" | "stop";

/** 効果グラフから読み取る、カードの使い方。画面・コンピューター・審判が同じものを見る。 */
export interface CardMechanics {
  targetScope: TargetScope;
  /** 相手に防ぐ機会を与える攻撃か */
  isAttack: boolean;
  /** 攻撃されたときに使えるか */
  isDefense: boolean;
  /** 攻撃の大きさ */
  attack: number;
  /** ほかの武器に重ねられる「＋攻」か */
  isPlus: boolean;
  /** 当たる確率。相手 1 人ごとに決める */
  hitRate: number;
  guardStyle: GuardStyle | null;
  /** 守の大きさ */
  guard: number;
  trade: TradeKind | null;
}

export interface CardDefinition extends CardMechanics {
  id: string;
  name: string;
  description: string;
  category: Exclude<CardCategory, "status">;
  element: Element;
  tier: CardTier;
  /** 使うたびに払う MP。奇跡だけが持つ */
  costMp: number;
  /** 売り買いの値段（¥）。使うだけなら掛からない */
  price: number;
  drawWeight: number;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  /** カード絵の URL。標準カードは画面側が id から同梱画像を引くため未設定でよい。 */
  imageUrl?: string | null;
  /** 同梱の絵を借りている標準カードの id。写してつくったカードが持つ */
  imageCardId?: string | null;
  tags?: readonly string[];
}

/**
 * - disease: 病。重ねると悪化する
 * - trouble: そのほかの災い
 * - blessing: 加護。自分の番が何回か来ると切れる
 */
export type StatusKind = "disease" | "trouble" | "blessing";

export interface StatusDefinition {
  id: string;
  name: string;
  description: string;
  kind: StatusKind;
  element: Element;
  vfxPreset?: VfxPresetV1;
}

export interface EffectRegistry {
  cards: Readonly<Record<string, CardDefinition>>;
  statuses: Readonly<Record<string, StatusDefinition>>;
}

export interface ActiveStatus {
  statusId: string;
  /** 自分の番があと何回来るまで続くか。災いは治すまで続くので null */
  remainingTurns: number | null;
}

/** 手札の 1 枚 */
export interface HandCard {
  id: string;
  /** 夢を見ている間だけ、本人にはこのカードに見える */
  seenAs?: string;
  /** 一度起こした奇跡。使っても無くならず、売り買いもできない */
  kept?: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  isCpu: boolean;
  cpuProfile?: CpuProfile;
  teamId?: string;
  hp: number;
  mp: number;
  gold: number;
  hand: HandCard[];
  /** この番の終わりに授かる枚数 */
  owed: number;
  statuses: ActiveStatus[];
  alive: boolean;
}

export interface PendingAttack {
  sourcePlayerId: string;
  sourceCardId: string;
  /** 重ねて出した武器（主になる 1 枚は sourceCardId） */
  extraCardIds: string[];
  targetPlayerIds: string[];
  currentDefenseIndex: number;
  element: Element;
  baseDamage: number;
  /** 守では減らせない攻撃か */
  unblockable: boolean;
  instantDefeat: boolean;
  /** 防ぐ機会を与えないか */
  bypassDefense: boolean;
  /** ダメージを受けた人につく状態 */
  statuses: Array<{ statusId: string; turns?: number }>;
  /** はね返された回数 */
  chainDepth: number;
}

export interface MatchConfig {
  defaultHp: number;
  maxHpCap: number;
  defaultMp: number;
  maxMpCap: number;
  defaultGold: number;
  initialHandSize: number;
  maxHandSize: number;
  /** 全員の番が何回まわると終末が来るか */
  doomRound: number;
  engineMaxSteps: number;
  engineMaxChainDepth: number;
}

export interface MatchState {
  matchId: string;
  version: number;
  lastEventSeq: number;
  turn: number;
  /** 終末が始まる番 */
  doomTurn: number;
  activePlayerIndex: number;
  phase: MatchPhase;
  prngState: number;
  players: PlayerState[];
  pendingAttack: PendingAttack | null;
  /** はね返されて、このあと順に届く攻撃 */
  attackQueue: PendingAttack[];
  winnerId: string | null;
  winnerTeamId: string | null;
  config: MatchConfig;
}

/** 両替のあとの配分 */
export interface ExchangeSplit {
  hp: number;
  mp: number;
  gold: number;
}

export type PlayerCommand =
  | {
      type: "play_card";
      playerId: string;
      cardIndex: number;
      /** 一緒に出す手札の番号。武器なら重ねる＋攻、「売る」なら売るカード */
      extraCardIndexes?: number[];
      targetPlayerId?: string;
      /** 「両替」のときの配分 */
      split?: ExchangeSplit;
    }
  | {
      /** いらない防具を捨てて引き直す */
      type: "discard";
      playerId: string;
      cardIndexes: number[];
    }
  | {
      type: "pray";
      playerId: string;
    }
  | {
      type: "defend";
      playerId: string;
      cardIndexes: number[];
    }
  | {
      type: "surrender";
      playerId: string;
    };

export type BattleEventType =
  | "match.started"
  | "turn.started"
  | "action.declared"
  | "action.prayed"
  | "action.discarded"
  | "action.exchanged"
  | "action.surrendered"
  | "trade.sold"
  | "trade.bought"
  | "trade.failed"
  | "target.redirected"
  | "target.randomized"
  | "defense.prompted"
  | "defense.resolved"
  | "attack.missed"
  | "attack.blocked"
  | "attack.negated"
  | "attack.reflected"
  | "damage.split"
  | "damage.applied"
  | "damage.instant_defeat"
  | "heal.applied"
  | "resource.changed"
  | "card.drawn"
  | "card.discarded"
  | "status.applied"
  | "status.worsened"
  | "status.removed"
  | "doom.started"
  | "doom.struck"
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
  /** この出来事の直後の全員の状態。画面が結果を順に見せるために使う。 */
  players?: PlayerSnapshot[];
}

export interface PlayerSnapshot {
  id: string;
  hp: number;
  mp: number;
  gold: number;
  handCount: number;
  alive: boolean;
  statuses: ActiveStatus[];
  /** 本人に届けるときだけ残す */
  hand?: HandCard[];
  /** 霧の中では、ほかの人の数字が見えない */
  hidden?: boolean;
}

export interface MaskedPlayerView extends PlayerSnapshot {
  name: string;
  isCpu: boolean;
  cpuProfile?: CpuProfile;
  teamId?: string;
}

export interface MaskedMatchView {
  matchId: string;
  version: number;
  lastEventSeq: number;
  turn: number;
  /** 終末が来ているか */
  doom: boolean;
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
    baseDamage: number;
    unblockable: boolean;
    instantDefeat: boolean;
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
}

export interface CreateInitialMatchStateInput {
  matchId: string;
  seed: number;
  players: InitialPlayerInput[];
  config: MatchConfig;
  registry: EffectRegistry;
}
