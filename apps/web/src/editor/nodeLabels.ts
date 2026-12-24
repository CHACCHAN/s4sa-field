import type { CompareOp, EventHook, MathOp } from "@s4sa-field/shared";

/* 効果の部品に出てくる内部の値を、読める言葉に直す対応表。 */

export const EVENT_LABELS: Record<EventHook, string> = {
  "action.declared": "カードを使ったとき",
  "turn.start": "ターンの始め",
  "turn.end": "ターンの終わり",
  "target.resolve": "狙いが決まるとき",
  "damage.calculate": "ダメージを計算するとき",
  "defense.prompt": "防御を選ぶとき",
  "defense.resolve": "防御したとき",
  "damage.before_apply": "ダメージを受ける直前",
  "damage.after_apply": "ダメージを受けた後",
  "status.apply": "状態異常になったとき",
  "status.tick": "状態異常が進むとき",
  "resource.change": "MPや¥が変わったとき",
  "player.defeated": "誰かが倒れたとき",
};

export const COMPARE_OP_LABELS: Record<CompareOp, string> = {
  "==": "＝",
  "!=": "≠",
  "<": "＜",
  "<=": "≦",
  ">": "＞",
  ">=": "≧",
};

export const MATH_OP_LABELS: Record<MathOp, string> = {
  add: "＋",
  sub: "−",
  mul: "×",
  div: "÷",
  percent: "の%",
  min: "小さい方",
  max: "大きい方",
  clamp: "を上限に",
};

const TARGETS: Record<string, string> = {
  self: "自分",
  selected: "選んだ相手",
  attacker: "攻撃してきた相手",
  all_enemies: "相手全員",
  all_alive: "全員",
  random_enemy: "相手の誰か",
  random: "でたらめに",
};

export function targetLabel(target: string): string {
  return TARGETS[target] ?? target;
}

const REFERENCES: Record<string, string> = {
  "$event.targetScope": "攻撃の範囲",
  "$event.element": "攻撃の属性",
  "$event.damage": "ダメージ",
  "$status.ownerId": "状態の持ち主",
  "$actor.id": "使った人",
  "$actor.hp": "自分のHP",
  "$actor.mp": "自分のMP",
  "$actor.gold": "自分の¥",
  "$target.hp": "相手のHP",
  "$target.mp": "相手のMP",
  $aliveCount: "残り人数",
};

/** `$actor.hp` のような参照を含む値の表示名。 */
export function valueLabel(value: number | string): string {
  if (typeof value === "number") return String(value);
  return REFERENCES[value] ?? targetLabel(value);
}

export const REFERENCE_OPTIONS = Object.entries(REFERENCES);
