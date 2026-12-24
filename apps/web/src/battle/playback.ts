import type { BattleEvent, MaskedMatchView } from "@s4sa-field/shared";

/*
 * サーバーは行動の結果をまとめて返す。それを 1 つずつ見せるための計算をここに置く。
 * 画面に依存しない純粋な関数だけにして、テストできるようにする。
 */

/** 出来事を見せたあと、次へ進むまでの間（ミリ秒）。書いていないものは DEFAULT_BEAT。 */
const BEATS: Partial<Record<BattleEvent["type"], number>> = {
  "match.started": 500,
  "turn.started": 450,
  "defense.prompted": 0,
  "action.declared": 1000,
  "action.prayed": 700,
  "action.discarded": 700,
  "action.exchanged": 900,
  "trade.sold": 1300,
  "trade.bought": 1300,
  "trade.failed": 1100,
  "defense.resolved": 800,
  "attack.missed": 600,
  "attack.blocked": 900,
  "attack.negated": 900,
  "attack.reflected": 1000,
  "damage.applied": 900,
  "damage.instant_defeat": 1200,
  "heal.applied": 800,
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

/** 一度に届いた分を見せ終えるまでの上限。4 人戦で待たされすぎず、持ち時間も減らしすぎないため。 */
export const MAX_PLAYBACK_MS = 7000;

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
export function planPlayback(events: readonly BattleEvent[], fast: boolean): PlaybackStep[] {
  const total = events.reduce((sum, event) => sum + beatOf(event), 0);
  const rate = Math.min(1, MAX_PLAYBACK_MS / Math.max(1, total)) * (fast ? FAST_RATE : 1);
  return events.map((event) => ({ event, holdMs: Math.round(beatOf(event) * rate) }));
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
