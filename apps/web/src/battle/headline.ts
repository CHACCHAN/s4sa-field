import type { BattleEvent } from "@s4sa-field/shared";

/** 読み物として残す必要のない、進行上の細かな出来事 */
const HIDDEN_EVENTS: ReadonlySet<BattleEvent["type"]> = new Set([
  "vfx.emitted",
  "turn.ended",
  "defense.prompted",
]);

export function isReadable(event: BattleEvent): boolean {
  // HP が満ちているときの「0回復した」も、知らせる意味がない
  return !HIDDEN_EVENTS.has(event.type) && !(event.type === "heal.applied" && event.amount === 0);
}

/** 起こした側ではなく、受けた側が文の主語になる出来事 */
const TARGET_IS_SUBJECT: ReadonlySet<BattleEvent["type"]> = new Set([
  "damage.applied",
  "damage.instant_defeat",
  "heal.applied",
  "heal.inverted",
  "status.applied",
  "status.removed",
  "status.expired",
  "resource.changed",
  "player.defeated",
  "card.drawn",
  "card.discarded",
]);

export function subjectIdOf(event: BattleEvent): string | undefined {
  return TARGET_IS_SUBJECT.has(event.type) ? (event.targetId ?? event.actorId) : event.actorId;
}

/**
 * 盤面の大きな 1 行。数字はすぐ横の HP で分かるので、補足は省く。
 * 自分は「あなた」、自分と同じ名前の相手は「相手」と呼ぶ。
 */
export function headlineOf(
  event: BattleEvent,
  players: ReadonlyArray<{ id: string; name: string }>,
  viewerId: string,
): string {
  const text = event.message.replace(/^ターン\s*\d+:\s*/, "").replace(/（[^）]*）$/, "");

  const subject = players.find((p) => p.id === subjectIdOf(event));
  if (!subject || !text.startsWith(subject.name)) return text;
  const isSelf = subject.id === viewerId;
  const sharesName = players.some((p) => p.id === viewerId && p.name === subject.name);
  if (!isSelf && !sharesName) return text;
  return `${isSelf ? "あなた" : "相手"}${text.slice(subject.name.length)}`;
}
