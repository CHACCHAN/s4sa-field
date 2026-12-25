import type { Element } from "../types";
import { CATEGORY_RATE, isAlly, seenId } from "./interpreter";
import { nextFloat } from "./prng";
import { getValidTargets } from "./reducer";
import {
  canCombineWeapons,
  canGuardWith,
  chooseBlocks,
  combineElements,
  guardElementFor,
} from "./rules";
import { currentStatusId, diseaseOf, hasStatus, isBlessing, isDisease } from "./statuses";
import type {
  CardDefinition,
  CpuProfile,
  EffectRegistry,
  MatchState,
  PlayerCommand,
  PlayerState,
} from "./types";

/*
 * コンピューターの考え方。
 * 人と同じことしか知らない: 自分の手札（夢の中では見えているカード）と、全員の HP・MP・¥・枚数・状態だけを見る。
 */

interface Temper {
  /** 攻撃をどれだけ好むか */
  attack: number;
  /** 病や災いをどれだけ好むか */
  curse: number;
  /** 気まぐれの大きさ。大きいほど、いちばん良い手を外す */
  whim: number;
  /** 武器に＋攻を重ねることを思いつく割合 */
  stacking: number;
  /** 致命傷でない攻撃を、うっかり防がずに受ける割合 */
  careless: number;
  /** 売り買いや両替の使いどころが分かっているか */
  trades: boolean;
}

const TEMPERS: Record<CpuProfile, Temper> = {
  balanced: {
    attack: 1,
    curse: 0.4,
    whim: 14,
    stacking: 0.1,
    careless: 0.35,
    trades: false,
  },
  aggressive: {
    attack: 1.4,
    curse: 0.5,
    whim: 8,
    stacking: 0.6,
    careless: 0.25,
    trades: false,
  },
  // 病や災いと、取引で攻める。取引がよく効くので、守りと読みは甘くして強さをそろえる
  tactical: {
    attack: 1,
    curse: 1.6,
    whim: 14,
    stacking: 0.1,
    careless: 0.45,
    trades: true,
  },
};

interface Held {
  index: number;
  card: CardDefinition;
  kept: boolean;
}

interface Option {
  value: number;
  command: PlayerCommand;
}

/** 相手の手札 1 枚あたり、この属性を防げる守が平均でどれだけ見込めるか */
function expectedGuardPerCard(element: Element): number {
  const needed = guardElementFor(element);
  if (needed === null) return 0;
  const total = Object.values(CATEGORY_RATE).reduce((sum, rate) => sum + rate, 0);
  const armorRate = CATEGORY_RATE.armor / total;
  return armorRate * (needed === "any" ? 4.5 : 1.2);
}

/** この攻撃で、どれだけの HP を奪えそうか */
function expectedDamage(target: PlayerState, element: Element, damage: number): number {
  const cards = hasStatus(target, "flash") ? 1 : target.hand.length;
  const guard = expectedGuardPerCard(element) * cards;
  if (element === "dark") return target.hp * Math.max(0.05, 0.5 - (guard - damage) * 0.05);
  const through = Math.max(damage * 0.25, damage - guard * 0.6);
  return Math.min(hasStatus(target, "taunt") ? through / 2 : through, target.hp);
}

function sumOf(card: CardDefinition, type: "action.heal" | "action.draw"): number {
  return card.effectGraph.nodes.reduce((sum, node) => {
    if (node.type !== type) return sum;
    return sum + (node.type === "action.heal" ? node.params.amount : node.params.count);
  }, 0);
}

function curseValue(statusId: string, target: PlayerState): number {
  const id = currentStatusId(statusId);
  if (isDisease(id)) return id === "hell" ? 13 : diseaseOf(target) ? 5 : 4;
  if (hasStatus(target, id)) return 0;
  return id === "gloom" ? 2 : 4;
}

function blessingValue(statusId: string, actor: PlayerState, enemies: number): number {
  const id = currentStatusId(statusId);
  if (hasStatus(actor, id)) return 0;
  return id === "stealth" ? 6 : id === "split" ? 5 : enemies > 1 ? 3 : 5;
}

/** 攻撃ではないカードを、いま自分や相手に使う値打ち */
function supportValue(
  card: CardDefinition,
  actor: PlayerState,
  target: PlayerState | undefined,
  enemies: number,
  temper: Temper,
): number {
  let value = 0;
  const heal = sumOf(card, "action.heal");
  if (heal > 0) value += heal * (actor.hp <= 12 ? 1.6 : actor.hp <= 25 ? 0.8 : 0.15);
  value += sumOf(card, "action.draw") * (actor.hand.length < 9 ? 2.5 : 0.8);
  for (const node of card.effectGraph.nodes) {
    if (node.type === "action.resource") value += node.params.resource === "mp" ? 3.5 : 2;
    if (node.type === "status.remove") {
      const troubles = actor.statuses.filter(({ statusId }) => !isBlessing(statusId));
      if (troubles.length > 0) value += diseaseOf(actor) === "hell" ? 14 : 5 + troubles.length;
    }
    if (node.type === "status.apply") {
      const { statusId } = node.params;
      value += isBlessing(currentStatusId(statusId))
        ? blessingValue(statusId, actor, enemies)
        : target
          ? curseValue(statusId, target) * temper.curse
          : 0;
    }
  }
  return value;
}

/** ＋攻を重ねた武器の組を、いくつか考える */
function weaponSets(weapons: readonly Held[], stacks: boolean): Held[][] {
  const pluses = weapons.filter(({ card }) => card.isPlus);
  const leads = weapons.filter(({ card }) => !card.isPlus);
  if (leads.length === 0) return pluses.length > 0 ? [pluses] : [];
  return leads.flatMap((lead) => {
    const { element } = lead.card;
    // 光と闇は、混ぜると強みが消えるので 1 枚で使う
    const same = pluses.filter(
      ({ card }) => combineElements([lead.card, card]) === element && element !== "light",
    );
    const sets = [[lead]];
    if (stacks && same.length > 0) sets.push([lead, ...same]);
    if (stacks && pluses.length > same.length && element !== "light" && element !== "dark") {
      sets.push([lead, ...pluses]);
    }
    return sets.filter((set) => canCombineWeapons(set.map(({ card }) => card)));
  });
}

function decideAction(
  state: MatchState,
  actor: PlayerState,
  held: readonly Held[],
  temper: Temper,
  roll: () => number,
): PlayerCommand {
  const playerId = actor.id;
  const playerOf = (id: string | undefined) => state.players.find((p) => p.id === id);
  const enemies = state.players.filter((p) => p.alive && !isAlly(actor, p));
  const options: Option[] = [];
  const consider = (value: number, command: PlayerCommand) => {
    if (value > 0) options.push({ value: value + roll() * temper.whim, command });
  };

  const attackValue = (target: PlayerState, element: Element, damage: number, hitRate: number) => {
    const expected = expectedDamage(target, element, damage) * hitRate;
    const finishing = damage >= target.hp ? 6 : 0;
    // 弱っている人を先に狙う
    return expected * temper.attack + finishing + (1 - target.hp / 99) * 1.5;
  };

  const plays: Held[][] = weaponSets(
    held.filter(({ card }) => card.category === "weapon" && card.tier !== "exception"),
    roll() < temper.stacking,
  );
  for (const one of held) {
    const { card } = one;
    if (card.category === "armor" || card.category === "trade") continue;
    if (card.category === "weapon" && card.tier !== "exception") continue;
    if (card.costMp <= actor.mp) plays.push([one]);
  }

  for (const set of plays) {
    const [lead] = set;
    if (!lead) continue;
    const { card } = lead;
    const targetIds = getValidTargets(state, playerId, card);
    const command = (targetPlayerId?: string): PlayerCommand => ({
      type: "play_card",
      playerId,
      cardIndex: lead.index,
      extraCardIndexes: set.slice(1).map(({ index }) => index),
      targetPlayerId,
    });
    const damage = set.reduce((sum, one) => sum + one.card.attack, 0);
    const element = combineElements(set.map((one) => one.card));
    const valueFor = (target: PlayerState | undefined) =>
      (card.isAttack && target ? attackValue(target, element, damage, card.hitRate) : 0) +
      supportValue(card, actor, target, enemies.length, temper) -
      card.costMp * 0.4;

    if (card.targetScope === "any") {
      // 良い効果は、自分か味方にだけ使う
      for (const id of targetIds) {
        const friend = playerOf(id);
        if (!friend || !isAlly(actor, friend)) continue;
        const value = supportValue(card, friend, undefined, enemies.length, temper);
        consider(value * (friend === actor ? 1 : 0.8) - card.costMp * 0.4, command(id));
      }
    } else if (card.targetScope === "single") {
      for (const id of targetIds) consider(valueFor(playerOf(id)), command(id));
    } else if (card.targetScope === "aoe") {
      const total = targetIds.reduce((sum, id) => sum + valueFor(playerOf(id)), 0);
      if (targetIds.length > 0) consider(total, command());
    } else {
      consider(valueFor(undefined), command());
    }
  }

  if (temper.trades) considerTrades(state, actor, held, consider);

  const hasWeapon = held.some(({ card }) => card.category === "weapon");
  const armors = held.filter(({ card }) => card.category === "armor");
  if (!hasWeapon && armors.length > 4) {
    consider(2, {
      type: "discard",
      playerId,
      cardIndexes: armors
        .sort((a, b) => a.card.guard - b.card.guard)
        .slice(0, armors.length - 3)
        .map(({ index }) => index),
    });
  }

  options.sort((a, b) => b.value - a.value);
  return options[0]?.command ?? { type: "pray", playerId };
}

function considerTrades(
  state: MatchState,
  actor: PlayerState,
  held: readonly Held[],
  consider: (value: number, command: PlayerCommand) => void,
): void {
  const playerId = actor.id;
  const tool = (kind: CardDefinition["trade"]) => held.find(({ card }) => card.trade === kind);

  const sell = tool("sell");
  const [goods] = held
    .filter((one) => one !== sell && !one.kept)
    .sort((a, b) => b.card.price - a.card.price);
  if (sell && goods) {
    for (const id of getValidTargets(state, playerId, sell.card)) {
      const buyer = state.players.find((p) => p.id === id);
      if (!buyer) continue;
      const { price } = goods.card;
      const fromHp = Math.max(0, price - buyer.gold - buyer.mp);
      const value = fromHp >= buyer.hp ? 60 : fromHp * 1.2 + price * 0.2;
      consider(value, {
        type: "play_card",
        playerId,
        cardIndex: sell.index,
        extraCardIndexes: [goods.index],
        targetPlayerId: id,
      });
    }
  }

  const buy = tool("buy");
  if (buy && actor.gold >= 12) {
    const [seller] = getValidTargets(state, playerId, buy.card)
      .flatMap((id) => state.players.find((p) => p.id === id) ?? [])
      .sort((a, b) => b.hand.length - a.hand.length);
    if (seller) {
      consider(3, {
        type: "play_card",
        playerId,
        cardIndex: buy.index,
        targetPlayerId: seller.id,
      });
    }
  }

  const exchange = tool("exchange");
  const spare = actor.mp + actor.gold;
  if (exchange && actor.hp <= 22 && spare >= 8) {
    const hp = Math.min(state.config.maxHpCap, actor.hp + spare);
    const gold = Math.min(state.config.maxMpCap, actor.hp + spare - hp);
    consider((hp - actor.hp) * (actor.hp <= 12 ? 1 : 0.5), {
      type: "play_card",
      playerId,
      cardIndex: exchange.index,
      split: { hp, mp: actor.hp + spare - hp - gold, gold },
    });
  }
}

/** 守りに使うのが惜しい度合い */
const thrift = (card: CardDefinition) => Number(card.isAttack) + (card.costMp > 0 ? 2 : 0);

function decideDefense(
  state: MatchState,
  actor: PlayerState,
  held: readonly Held[],
  temper: Temper,
  roll: () => number,
): PlayerCommand {
  const attack = state.pendingAttack;
  const answer = (picked: readonly Held[]): PlayerCommand => ({
    type: "defend",
    playerId: actor.id,
    cardIndexes: picked.map(({ index }) => index),
  });
  if (!attack) return answer([]);

  const usable = held
    .filter(({ card }) => card.costMp <= actor.mp && canGuardWith(card, attack))
    // 攻めにも使える札と、MP の要る奇跡は、なるべく取っておく
    .sort((a, b) => thrift(a.card) - thrift(b.card));
  const guards = usable.filter(
    ({ card }, nth) =>
      card.guardStyle === "block" &&
      // MP の要るものは 1 枚まで。重ねると払いきれないことがある
      (card.costMp === 0 ||
        !usable
          .slice(0, nth)
          .some((one) => one.card.guardStyle === "block" && one.card.costMp > 0)),
  );
  const special = usable.find(({ card }) => card.guardStyle !== "block");
  // 重ねて守るのは人だけの強み。コンピューターは、防具を 1 枚しか使わない
  const blocks = chooseBlocks(guards, attack.baseDamage, 1);
  const rest = Math.max(
    0,
    attack.baseDamage - blocks.reduce((sum, { card }) => sum + card.guard, 0),
  );
  const isDark = attack.element === "dark";
  const isDeadly = attack.instantDefeat || rest >= actor.hp || (isDark && rest > 0);
  const wouldDie = attack.instantDefeat || isDark || attack.baseDamage >= actor.hp;
  if (!wouldDie && roll() < temper.careless) return answer([]);
  if (special && (isDeadly || rest >= 8)) return answer([special]);
  // 闇は、防ぎきれなければ少しでも通った時点で終わり
  if (isDeadly && isDark) return answer([]);
  return answer(blocks);
}

/** いまの局面で、コンピューターが選ぶ手。同じ局面なら、いつも同じ手になる。 */
export function decideCpuCommand(
  state: MatchState,
  cpuPlayerId: string,
  registry: EffectRegistry,
): PlayerCommand {
  const actor = state.players.find((p) => p.id === cpuPlayerId);
  if (!actor?.alive) return { type: "pray", playerId: cpuPlayerId };

  // 対戦の乱数を進めずに、気まぐれだけを別に作る
  const dice = { prngState: (state.prngState ^ 0x5bd1e995) >>> 0 };
  const roll = () => {
    const sample = nextFloat(dice);
    dice.prngState = sample.prngState;
    return sample.value;
  };
  const held = actor.hand.flatMap((one, index): Held[] => {
    const card = registry.cards[seenId(one)];
    return card ? [{ index, card, kept: one.kept === true }] : [];
  });
  const temper = TEMPERS[actor.cpuProfile ?? "balanced"];
  return state.phase === "defense_prompt"
    ? decideDefense(state, actor, held, temper, roll)
    : decideAction(state, actor, held, temper, roll);
}
