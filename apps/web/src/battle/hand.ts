import {
  type BattleEvent,
  type CardDefinition,
  canCombineGuards,
  canCombineWeapons,
  canGuardWith,
  chooseBlocks,
  type IncomingAttack,
  type MaskedMatchView,
} from "@s4sa-field/shared";

/*
 * 手札の選び方。どれを押せるか、何と一緒に出せるかを決める。
 * 組み合わせの決まりは審判と同じ関数（shared の engine/rules）に任せる。
 */

export interface HandPick {
  index: number;
  card: CardDefinition;
  /** 起こしたことのある奇跡。売ることはできない */
  kept?: boolean;
}

/** 手札を選ぶときの、いまの場面 */
export type HandScene =
  | { phase: "action"; mp: number; targets: Record<number, string[]> }
  | { phase: "defense"; mp: number; attack: IncomingAttack; onlyOne: boolean };

export interface Usability {
  /** main はいま使う札、spare は捨てることだけできる札 */
  use: "main" | "spare" | null;
  /** 使えない理由。いまは出番のない札には付けない */
  reason?: string;
}

const NONE: Usability = { use: null };

/** その場面で、手札のカードを押せるか。 */
export function usabilityOf(
  slot: HandPick,
  scene: HandScene,
  picks: readonly HandPick[],
): Usability {
  const { card } = slot;
  if (scene.phase === "defense") {
    if (!canGuardWith(card, scene.attack)) return NONE;
    return card.costMp > scene.mp ? { use: null, reason: "MP不足" } : { use: "main" };
  }
  // 「売る」を選んでいる間は、どのカードも売り物になる
  if (picks[0]?.card.trade === "sell") return slot.kept ? NONE : { use: "main" };
  if (card.category === "armor") return { use: "spare" };
  if (card.costMp > scene.mp) return { use: null, reason: "MP不足" };
  if (!scene.targets[slot.index]?.length) return { use: null, reason: "狙えない" };
  return { use: "main" };
}

/** いまの選び方に、このカードも一緒に出せるか。 */
export function canJoin(picks: readonly HandPick[], card: CardDefinition, scene: HandScene) {
  const cards = [...picks.map((pick) => pick.card), card];
  if (cards.reduce((sum, c) => sum + c.costMp, 0) > scene.mp) return false;
  if (scene.phase === "defense") return !scene.onlyOne && canCombineGuards(cards);
  return cards.every((c) => c.category === "armor") || canCombineWeapons(cards);
}

/** 手札を押したあとの選び方。もう一度押すと外れ、一緒に出せないカードなら選び直す。 */
export function togglePick(
  picks: readonly HandPick[],
  pressed: HandPick,
  scene: HandScene,
): HandPick[] {
  const [lead] = picks;
  const isPicked = picks.some((pick) => pick.index === pressed.index);
  if (scene.phase === "action" && lead?.card.trade === "sell") {
    if (pressed.index === lead.index) return [];
    return isPicked ? [lead] : [lead, pressed];
  }
  if (isPicked) return picks.filter((pick) => pick.index !== pressed.index);
  return lead && canJoin(picks, pressed.card, scene) ? [...picks, pressed] : [pressed];
}

/**
 * 攻撃されたときに、はじめから選んでおく防具。
 * いちばん無駄なく防げる組を選び、守では間に合わないときだけ特別な防具をすすめる。
 */
export function suggestGuards(
  slots: readonly HandPick[],
  attack: IncomingAttack & { baseDamage: number },
  onlyOne: boolean,
): HandPick[] {
  const guards = slots.filter(({ card }) => card.costMp === 0 && canGuardWith(card, attack));
  const blocks = chooseBlocks(
    guards.filter(({ card }) => card.guardStyle === "block"),
    attack.baseDamage,
    onlyOne ? 1 : guards.length,
  );
  const total = blocks.reduce((sum, { card }) => sum + card.guard, 0);
  const saves = attack.element !== "dark" || total >= attack.baseDamage;
  if (blocks.length > 0 && saves) return blocks;
  const special = guards.find(({ card }) => card.guardStyle !== "block");
  return special ? [special] : [];
}

/** 守を引いたあとに受けるダメージ。条件つきの効果を持つカードが混ざるときは決められない。 */
export function damageAfter(cards: readonly CardDefinition[], damage: number): number | null {
  let rest = damage;
  let ratio = 1;
  for (const { effectGraph } of cards) {
    for (const node of effectGraph.nodes) {
      if (node.type.startsWith("cond.") || node.type.startsWith("logic.")) return null;
      if (node.type !== "action.mitigate") continue;
      rest -= node.params.amount ?? 0;
      ratio *= 1 - (node.params.ratio ?? 0);
    }
  }
  return Math.max(0, Math.round(rest * ratio));
}

/** 重ねて出されたカードの出来事を、最初の 1 枚から順に取り出す */
export function stackEventsFrom(
  events: readonly BattleEvent[],
  first: BattleEvent | undefined,
): BattleEvent[] {
  if (!first) return [];
  const rest = events.filter((event) => event.seq > first.seq);
  // 同じ人が同じ番にもう一度防ぐこともあるので、次の 1 枚目が来たらそこで区切る
  const end = rest.findIndex((event) => event.type === first.type && event.reason !== "stack");
  return [
    first,
    ...rest
      .slice(0, end < 0 ? undefined : end)
      .filter((event) => event.type === first.type && event.actorId === first.actorId),
  ];
}

/** 画面に並べる手札。知らないカードは出さない。 */
export function slotsOf(view: MaskedMatchView): HandPick[] {
  const hand = view.players.find((p) => p.id === view.viewerPlayerId)?.hand ?? [];
  return hand.flatMap(({ id, kept }, index) => {
    const card = view.knownCards[id];
    return card ? [{ index, card, kept }] : [];
  });
}
