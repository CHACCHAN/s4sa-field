import { type BattleEvent, type MaskedMatchView, OFFICIAL_REGISTRY } from "@s4sa-field/shared";

/*
 * サーバーは行動の結果をまとめて返す。それを 1 つずつ見せるための計算をここに置く。
 * 画面に依存しない純粋な関数だけにして、テストできるようにする。
 */

/** 出来事を見せたあと、次へ進むまでの間（ミリ秒）。書いていないものは DEFAULT_BEAT。 */
const BEATS: Partial<Record<BattleEvent["type"], number>> = {
  "match.started": 500,
  "turn.started": 450,
  "defense.prompted": 0,
  "action.declared": 1300,
  "action.prayed": 700,
  "action.discarded": 700,
  "action.exchanged": 900,
  "trade.sold": 1300,
  "trade.bought": 1300,
  "trade.failed": 1100,
  "defense.resolved": 1000,
  "attack.missed": 900,
  "attack.blocked": 900,
  "attack.negated": 900,
  "attack.reflected": 1000,
  "damage.applied": 1100,
  "damage.instant_defeat": 1200,
  "heal.applied": 800,
  "status.applied": 900,
  "status.worsened": 900,
  "doom.started": 1600,
  "doom.struck": 800,
  "player.defeated": 1000,
  "card.drawn": 200,
  "match.finished": 800,
};

const DEFAULT_BEAT = 450;

/** 当たる前の演出を見せる時間の上限 */
const MAX_VFX_BEAT = 450;

/** 一度に届いた分を見せ終えるまでの上限。持ち時間のある対戦では、見ている間に減りすぎないようにする。 */
export const MAX_PLAYBACK_MS = { practice: 20_000, timed: 9_000 };

const FAST_RATE = 0.45;

/** 重ねて出した 2 枚目からは、続けて素早く見せる */
const STACK_BEAT = 450;

function beatOf(event: BattleEvent): number {
  if (event.reason === "stack") return STACK_BEAT;
  if (event.type === "vfx.emitted") {
    return Math.min(event.vfxPreset?.durationMs ?? 0, MAX_VFX_BEAT);
  }
  return BEATS[event.type] ?? DEFAULT_BEAT;
}

export interface PlaybackStep {
  event: BattleEvent;
  holdMs: number;
}

/** 出来事の列に、見せる時間を割り当てる。長くなりすぎるときは全体を均等に縮める。 */
export function planPlayback(
  events: readonly BattleEvent[],
  fast: boolean,
  maxMs: number,
): PlaybackStep[] {
  const total = events.reduce((sum, event) => sum + beatOf(event), 0);
  const rate = Math.min(1, maxMs / Math.max(1, total)) * (fast ? FAST_RATE : 1);
  return events.map((event) => ({ event, holdMs: Math.round(beatOf(event) * rate) }));
}

/** だれかの新しい一手が始まる出来事 */
const OPENINGS: ReadonlySet<BattleEvent["type"]> = new Set([
  "turn.started",
  "action.declared",
  "trade.sold",
  "trade.bought",
]);

/** ほかの人から自分が受けた、良くない出来事か */
function isBlowTo(viewerId: string, event: BattleEvent): boolean {
  if (event.targetId !== viewerId || event.actorId === viewerId) return false;
  switch (event.type) {
    case "damage.applied":
    case "damage.instant_defeat":
    case "status.worsened":
    case "trade.sold":
    case "trade.bought":
      return true;
    case "status.applied":
      return OFFICIAL_REGISTRY.statuses[event.statusId ?? ""]?.kind !== "blessing";
    default:
      return false;
  }
}

/**
 * 見せたあとに止まり、「受け入れる」を待つ出来事の番号。
 * 防ぐかどうかをたずねられた攻撃は、もう自分で受け止めているので止まらない。
 * `answered` は、この列の直前に自分が防御を答えていたか。
 */
export function blowsToAccept(
  events: readonly BattleEvent[],
  viewerId: string,
  answered: boolean,
): number[] {
  const seqs: number[] = [];
  let unasked = !answered;
  let blow: number | undefined;
  /** 取引は、払う前に、何を売られたか・買われたかを見せて止まる */
  let traded = false;
  const close = () => {
    if (blow !== undefined) seqs.push(blow);
    blow = undefined;
  };
  for (const event of events) {
    if (OPENINGS.has(event.type) && event.reason !== "stack") {
      close();
      unasked = true;
      traded = event.type === "trade.sold" || event.type === "trade.bought";
    }
    if (event.type === "defense.prompted") unasked = event.targetId !== viewerId;
    if (unasked && !(traded && blow !== undefined) && isBlowTo(viewerId, event)) blow = event.seq;
  }
  close();
  return seqs;
}

/** 1 つの出来事が起きた直後の画面を求める。`target` は最終的に行き着く画面。 */
export function applyEventToView(
  view: MaskedMatchView,
  event: BattleEvent,
  target: MaskedMatchView,
): MaskedMatchView {
  const snapshots = new Map(event.players?.map((p) => [p.id, p]));

  return {
    ...view,
    turn: event.turn,
    activePlayerId:
      event.type === "turn.started" && event.actorId ? event.actorId : view.activePlayerId,
    knownCards: { ...view.knownCards, ...target.knownCards },
    doom: view.doom || event.type === "doom.started",
    players: view.players.map((player) => ({
      ...player,
      hidden: undefined,
      ...snapshots.get(player.id),
    })),
  };
}

/** その出来事で動いた HP。画面に出す数字に使う。 */
export function hpChanges(
  before: MaskedMatchView,
  after: MaskedMatchView,
): Array<{ playerId: string; delta: number }> {
  return after.players.flatMap((player) => {
    const previous = before.players.find((p) => p.id === player.id);
    const delta = previous ? player.hp - previous.hp : 0;
    return delta === 0 ? [] : [{ playerId: player.id, delta }];
  });
}

export function didViewerWin(view: MaskedMatchView): boolean {
  const self = view.players.find((p) => p.id === view.viewerPlayerId);
  if (!self) return false;
  return (
    view.winnerId === self.id || Boolean(view.winnerTeamId && self.teamId === view.winnerTeamId)
  );
}
