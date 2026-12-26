import { describe, expect, it } from "bun:test";
import {
  type BalanceConfig,
  type BalanceFix,
  chancesOf,
  DEFAULT_BALANCE_CONFIG,
  evaluateCardBalance,
} from "../src/balance";
import { nextInt } from "../src/engine/prng";
import {
  type EffectEdge,
  type EffectGraphV1,
  type EffectNode,
  IR_VERSION,
  NODE_CATALOG,
  type TargetSelectMode,
} from "../src/ir";
import { OFFICIAL_STATUSES } from "../src/presets/statuses";
import type { CardCategory, Element } from "../src/types";

interface Part {
  type: EffectNode["type"];
  params: Record<string, unknown>;
  /** 手前にはさんだ運だめしの確率。外れても、次の部品は起こる */
  rare?: number;
}

interface Card {
  parts: Part[];
  category?: CardCategory;
  element?: Element;
  aim?: TargetSelectMode;
  costMp?: number;
  drawWeight?: number;
}

const hit = (amount: number, element: Element = "none", extra: object = {}): Part => ({
  type: "action.deal_damage",
  params: { amount, element, kind: "flat", ...extra },
});
const heal = (amount: number): Part => ({ type: "action.heal", params: { amount, kind: "flat" } });
const status = (statusId: string, turns?: number): Part => ({
  type: "status.apply",
  params: { statusId, turns },
});
const block = (amount: number): Part => ({ type: "action.mitigate", params: { amount } });
const luck = (probability: number): Part => ({ type: "cond.chance", params: { probability } });
const DEFEAT: Part = { type: "action.instant_defeat", params: { bypassDefense: false } };
const REFLECT: Part = { type: "action.reflect", params: { to: "attacker" } };
const DEFLECT: Part = { type: "action.reflect", params: { to: "random" } };
const NEGATE: Part = { type: "action.negate", params: {} };

/** 部品を p0, p1, … の順につなぐ。運だめしの先は、当たったときだけ起こる */
function graphOf({ parts, aim = "selected", category }: Card): EffectGraphV1 {
  const event = category === "armor" ? "defense.resolve" : "action.declared";
  const nodes: unknown[] = [
    { id: "start", type: "trigger.on_event", params: { event } },
    { id: "aim", type: "target.select", params: { mode: aim } },
  ];
  const edges: EffectEdge[] = [];
  let last = { from: "start", fromPort: "flow" };
  for (const [i, { rare, ...part }] of parts.entries()) {
    const [id, extra] = [`p${i}`, `luck${i}`];
    const isLuck = part.type === "cond.chance";
    nodes.push({ id, ...part });
    if (!isLuck) edges.push({ from: "aim", fromPort: "target", to: id, toPort: "target" });
    if (rare === undefined) {
      edges.push({ ...last, to: id, toPort: "flow" });
      last = { from: id, fromPort: isLuck ? "true" : "flow" };
      continue;
    }
    nodes.push({ id: extra, ...luck(rare) });
    edges.push({ ...last, to: extra, toPort: "flow" });
    edges.push({ from: extra, fromPort: "true", to: id, toPort: "flow" });
  }
  return { irVersion: IR_VERSION, id: "sample", nodes: nodes as EffectNode[], edges };
}

/** 強さを測り、作れないわけと直し方を読む */
function judge(card: Card, config: BalanceConfig = DEFAULT_BALANCE_CONFIG) {
  const { category = "weapon", element, costMp, drawWeight } = card;
  const report = evaluateCardBalance(
    { effectGraph: graphOf(card), category, element, costMp, drawWeight },
    config,
  );
  const errors = report.violations.filter(({ severity }) => severity === "error");
  // 作れないわけは、いつも 1 つだけ知らせる
  expect(errors).toHaveLength(report.valid ? 0 : 1);
  const { message, fix } = errors[0] ?? {};
  const warning = report.violations.find(({ severity }) => severity === "warning");
  return { valid: report.valid, message, fix, warning };
}

const titleOf = ({ type, params }: Part) => {
  if (type === "status.apply") {
    return OFFICIAL_STATUSES.find(({ id }) => id === params.statusId)?.name;
  }
  if (type === "action.reflect") return params.to === "random" ? "弾く" : "はね返す";
  return NODE_CATALOG.find((entry) => entry.type === type)?.label;
};

/** 画面での呼び名が指す値と、その倍率 */
const NUMBERS: Record<string, [type: string, param: string, scale: number]> = {
  ダメージ: ["action.deal_damage", "amount", 1],
  HP回復: ["action.heal", "amount", 1],
  守: ["action.mitigate", "amount", 1],
  打ち消す確率: ["action.negate", "chance", 100],
  隠密の長さ: ["status.apply", "turns", 1],
};

/** お知らせの文だけを読んで、言われたとおりにカードを直す。spare は、言われた数よりいくつ上にするか */
function follow(card: Card, message = "", spare = 0): Card {
  const next = structuredClone(card);
  const wants = message
    .replace(/^.*?(、|。)/, "")
    .replace(/てください。$/, "")
    .split("、");
  for (const want of wants) {
    const [, name = "", number] = want.match(/^(.+)を(\d+)(?:%|回)?まで(?:下げ)?$/) ?? [];
    const [type, param = "", scale = 1] = NUMBERS[name] ?? [];
    const chance = want.match(/^手前(に運だめしを入れて|の運だめしで)確率を(\d+)%までにし$/);
    if (type) {
      const limit = (Number(number) + spare) / scale;
      const lowered = next.parts.filter(
        (part) => part.type === type && name.startsWith(titleOf(part) ?? ""),
      );
      for (const { params } of lowered) {
        params[param] = Math.min(Number(params[param] ?? 1), limit);
      }
    } else if (chance) {
      const added = luck(Number(chance[2]) / 100);
      const end = next.parts.findIndex((part) => part.type === DEFEAT.type);
      const known = next.parts.findLastIndex((part, i) => i < end && part.type === added.type);
      const isKnown = chance[1] === "の運だめしで";
      if (isKnown) expect(known).toBeGreaterThanOrEqual(0);
      next.parts.splice(isKnown ? known : end, isKnown ? 1 : 0, added);
    } else if (want.endsWith("外し")) {
      for (const [, title, count = 1] of want.matchAll(/「(.+?)」を?(?:(\d+)個)?/g)) {
        for (let i = 0; i < Number(count); i += 1) {
          const nth = next.parts.findLastIndex((part) => titleOf(part) === title);
          expect(nth).toBeGreaterThanOrEqual(0);
          next.parts.splice(nth, 1);
        }
      }
    } else if (want === "種類を「奇跡」に" || want === "種類を「奇跡」にし") {
      next.category = "miracle";
    } else if (want === "相手をひとりにし") next.aim = "selected";
    else if (/^MPを\d+以上に/.test(want)) next.costMp = Number(want.match(/\d+/));
    else if (/^引きやすさを\d+までに/.test(want)) next.drawWeight = Number(want.match(/\d+/));
    else throw new Error(`読めないお知らせ: ${message}`);
  }
  return next;
}

/** お知らせを押したときと同じように、カードを直す */
function press(card: Card, fix: BalanceFix): Card {
  const { category, removes = [], isForOne, chances = [], numbers, guard } = fix;
  const next = structuredClone(card);
  if (category) next.category = category;
  if (isForOne) next.aim = "selected";
  const rates = chancesOf(graphOf(card));
  for (const { nodeId, to } of chances) {
    const rate = rates.get(nodeId) ?? 0;
    expect(rate).toBeGreaterThan(to);
    next.parts = next.parts.map((part, i) =>
      `p${i}` === nodeId ? { ...part, rare: ((part.rare ?? 1) * to) / rate } : part,
    );
  }
  for (const { nodeId, param, from, to } of numbers) {
    const params = nodeId && next.parts[Number(nodeId.slice(1))]?.params;
    if (params) {
      expect(params[param] ?? from).toBe(from);
      params[param] = to;
    } else Object.assign(next, { [param]: to });
  }
  next.parts = next.parts.filter((_, i) => !removes.includes(`p${i}`));
  if (guard !== undefined) next.parts.unshift(block(guard));
  return next;
}

/** お知らせを押したときに起こること、次のお知らせ、変わったあとのカード */
function pressed(card: Card): [action: string, next: string, card: Card] {
  const { message, fix } = judge(card);
  if (!fix) throw new Error(message ?? "作れるカード");
  expect(message).toStartWith(fix.reason);
  const next = press(card, fix);
  return [`${fix.reason}${fix.action}`, judge(next).message ?? "作れる", next];
}

describe("強すぎるカードのお知らせ", () => {
  it("何をいくつまで下げればよいかを伝える。言われた数なら作れ、1つでも上なら作れない", () => {
    const cases: Array<[want: string, card: Card]> = [
      ["ダメージを24まで", { parts: [hit(30)] }],
      ["ダメージを20まで", { parts: [hit(30, "fire")] }],
      ["ダメージを14まで", { parts: [hit(99, "light")] }],
      ["ダメージを11まで", { parts: [hit(30, "fire")], aim: "all_enemies" }],
      ["ダメージを17まで", { parts: [hit(30, "none", { kind: "pierce" })] }],
      ["ダメージを18まで", { parts: [hit(30), heal(6)] }],
      ["HP回復を26まで", { parts: [heal(40)] }],
      ["守を24まで", { parts: [block(40)], category: "armor", element: "water" }],
      ["打ち消す確率を91%まで", { parts: [REFLECT, NEGATE], category: "armor" }],
      ["隠密の長さを4回まで", { parts: [status("stealth", 9)], aim: "self" }],
    ];
    for (const [want, card] of cases) {
      const { message } = judge(card);
      expect(message).toBe(`強すぎます。${want}下げてください。`);
      expect(judge(follow(card, message)).valid).toBe(true);
      expect(judge(follow(card, message, 1)).valid).toBe(false);
    }
  });

  it("いくつもの数は強いものから下げ、同じ呼び名の数はみんな同じところまで下げる", () => {
    const both = { parts: [heal(20), hit(20)] };
    expect(judge(both).message).toBe(
      "強すぎます。ダメージを12まで、HP回復を13まで下げてください。",
    );
    // 光の攻撃だけを下げればよいとは、文から読み取れない
    const twice = { parts: [hit(11), hit(17, "light")] };
    expect(judge(twice).message).toBe("強すぎます。ダメージを8まで下げてください。");
    for (const card of [both, twice]) {
      expect(judge(follow(card, judge(card).message)).valid).toBe(true);
    }
  });

  it("数を下げても足りないときは、相手をひとりにし、それでも足りなければ強い部品から外す", () => {
    const [fever, hell, heaven] = [status("fever"), status("hell"), status("heaven")];
    const aim = "all_enemies" as const;
    const armor = { category: "armor" as const };
    const cases: Array<[action: string, before: Card, after: Card]> = [
      ["相手をひとりにする", { parts: [hit(5), hell], aim }, { parts: [hit(5), hell] }],
      [
        "相手をひとりにし、ダメージを9まで下げる",
        { parts: [hit(30), hell], aim },
        { parts: [hit(9), hell] },
      ],
      [
        "「地獄病」を外す",
        { parts: [fever, hell, status("fog")] },
        { parts: [fever, status("fog")] },
      ],
      [
        "「地獄病」を外し、ダメージを12まで下げる",
        { parts: [hell, hit(20), heaven] },
        { parts: [hit(12), heaven] },
      ],
      // 外せば足りるなら、相手はみんなのままにする
      ["「地獄病」を外す", { parts: [hell, heaven], aim }, { parts: [heaven], aim }],
      [
        "相手をひとりにし、「地獄病」を2個外す",
        { parts: [hell, hell, hell], aim },
        { parts: [hell] },
      ],
      // 同じ強さなら、あとのほうを外す
      [
        "「はね返す」を1個外す",
        { ...armor, parts: [REFLECT, luck(1), REFLECT] },
        { ...armor, parts: [REFLECT, luck(1)] },
      ],
      [
        "「地獄病」と「はね返す」1個を外す",
        { parts: [REFLECT, hell, DEFLECT, REFLECT] },
        { parts: [REFLECT, DEFLECT] },
      ],
    ];
    for (const [action, before, after] of cases) {
      const made = { ...after, aim: after.aim ?? (before.aim && "selected") };
      expect(pressed(before)).toEqual([`強すぎます。${action}`, "作れる", made]);
      expect(judge(follow(before, judge(before).message)).valid).toBe(true);
    }
  });

  it("守りにしか使えないカードからは、守る部品をぜんぶは外さない", () => {
    const parts = [REFLECT, status("fever"), status("fever")];
    const armor: Card = { category: "armor", aim: "attacker", parts };
    expect(pressed(armor)[0]).toBe("強すぎます。「熱病」を1個外す");
    // 自分の番にも使えるなら、いちばん強いものを外す
    expect(pressed({ parts })[0]).toBe("強すぎます。「はね返す」を外す");
  });

  it("押すところでは、変わるものが多ければ数だけを言う。文では、ぜんぶ挙げる", () => {
    const [hell, heaven] = [status("hell"), status("heaven")];
    const cases: Array<[want: string, action: string, card: Card]> = [
      [
        "ダメージを6まで、HP回復を7まで、守を7まで下げ",
        "数を4か所下げる",
        { parts: [hit(30), heal(30), block(9), hit(30)] },
      ],
      [
        "「地獄病」と「はね返す」と「天上病」1個を外し",
        "部品を3個外す",
        { parts: [hell, heaven, REFLECT, heaven, DEFLECT] },
      ],
    ];
    for (const [want, action, card] of cases) {
      const { message, fix } = judge(card);
      expect([message, fix?.action]).toEqual([`強すぎます。${want}てください。`, action]);
      expect(pressed(card)[1]).toBe("作れる");
    }
  });

  it("即死は、めったに起こらない奇跡になるまで、次にすることを順に伝える", () => {
    let card: Card = { parts: [hit(8), DEFEAT], costMp: 0, drawWeight: 69 };
    const next = () => {
      const { message } = judge(card);
      card = follow(card, message);
      return message;
    };
    expect(judge({ ...card, category: "miracle" }).message).toBe(
      "即死を使うには、手前に運だめしを入れて確率を20%までにしてください。",
    );
    expect(judge({ category: "miracle", parts: [luck(0.5), DEFEAT] }).message).toBe(
      "即死を使うには、手前の運だめしで確率を20%までにしてください。",
    );
    expect(next()).toBe(
      "即死を使うには、種類を「奇跡」に、手前に運だめしを入れて確率を20%までにしてください。",
    );
    // MPと引きやすさは、強さの欄の目安と同じ数を言う
    expect(next()).toBe("即死を使うには、MPを10以上に、引きやすさを10までにしてください。");
    expect(judge(card).valid).toBe(true);
  });

  it("数を下げれば済むときは、お知らせを押すだけで直せる", () => {
    const strong: Card = { parts: [hit(30, "fire"), heal(4)] };
    expect(pressed(strong)).toEqual([
      "強すぎます。ダメージを17まで下げる",
      "作れる",
      { parts: [hit(17, "fire"), heal(4)] },
    ]);
    // 書いていない確率は 100% のこと
    const guard: Card = { parts: [REFLECT, NEGATE], category: "armor" };
    expect(pressed(guard)).toEqual([
      "強すぎます。打ち消す確率を91%まで下げる",
      "作れる",
      { ...guard, parts: [REFLECT, { ...NEGATE, params: { chance: 0.91 } }] },
    ]);
  });

  it("即死は、お知らせを1回押すだけで、めったに決まらない奇跡になる", () => {
    const rare = { ...DEFEAT, rare: 0.2 };
    const start = { costMp: 0, drawWeight: 69 };
    expect(pressed({ parts: [hit(8), DEFEAT, heal(6)], ...start })).toEqual([
      "即死を使うには、20%で決まる、めったに引けない、MP13の奇跡にする",
      "作れる",
      { category: "miracle", parts: [hit(8), rare, heal(6)], costMp: 13, drawWeight: 10 },
    ]);
    expect(pressed({ category: "miracle", parts: [DEFEAT], costMp: 12, drawWeight: 5 })).toEqual([
      "即死を使うには、20%で決まる奇跡にする",
      "作れる",
      { category: "miracle", parts: [rare], costMp: 12, drawWeight: 5 },
    ]);
    expect(pressed({ parts: [luck(0.2), DEFEAT] })).toEqual([
      "即死を使うには、奇跡にする",
      "作れる",
      { category: "miracle", parts: [luck(0.2), DEFEAT] },
    ]);
    // 大きすぎる数があれば、それも下げる
    expect(pressed({ parts: [hit(50), DEFEAT], ...start })).toEqual([
      "即死を使うには、ダメージを32まで下げ、20%で決まる、めったに引けない、MP22の奇跡にする",
      "作れる",
      { category: "miracle", parts: [hit(32), rare], costMp: 22, drawWeight: 10 },
    ]);
    // 防具は、種類を変えると前の効果に戻るかもしれないので、MPなどは次に合わせる
    const miracle = { category: "miracle" as const, parts: [rare] };
    expect(pressed({ category: "armor", parts: [DEFEAT], ...start })).toEqual([
      "即死を使うには、20%で決まる奇跡にする",
      "即死を使うには、MPを8以上に、引きやすさを10までにしてください。",
      { ...miracle, ...start },
    ]);
    expect(pressed({ ...miracle, ...start })).toEqual([
      "即死を使うには、MPを8まで上げ、引きやすさを10まで下げる",
      "作れる",
      { ...miracle, costMp: 8, drawWeight: 10 },
    ]);
  });

  it("即死の手前にもう運だめしがあるときは、その確率を下げる", () => {
    const deadly = (...parts: Part[]): Card => ({ category: "miracle", parts: [...parts, DEFEAT] });
    expect(pressed(deadly(luck(0.5)))).toEqual([
      "即死を使うには、確率を20%まで下げる",
      "作れる",
      deadly(luck(0.2)),
    ]);
    // 運だめしが続くときは、合わせて 20% になるところまで
    expect(pressed(deadly(luck(0.5), luck(0.9)))[2]).toEqual(deadly(luck(0.5), luck(0.4)));
    expect(pressed({ ...deadly(hit(50), luck(0.5)), costMp: 2, drawWeight: 60 })).toEqual([
      "即死を使うには、確率を20%まで、ダメージを32まで下げ、MPを22まで上げ、引きやすさを10まで下げる",
      "作れる",
      { ...deadly(hit(32), luck(0.2)), costMp: 22, drawWeight: 10 },
    ]);
    // いっしょに起こるほかの効果は、起こりにくくしない
    expect(pressed(deadly(luck(0.5), hit(8)))).toEqual([
      "即死を使うには、20%で決まる奇跡にする",
      "作れる",
      { category: "miracle", parts: [luck(0.5), hit(8), { ...DEFEAT, rare: 0.4 }] },
    ]);
    // 運だめしを通らない即死もあるなら、それぞれの手前に入れる
    const rare = { ...DEFEAT, rare: 0.2 };
    expect(pressed(deadly({ ...DEFEAT, rare: 0.5 }))).toEqual([
      "即死を使うには、20%で決まる奇跡にする",
      "作れる",
      { category: "miracle", parts: [rare, rare] },
    ]);
  });

  it("即死がめったに起こらなくても、いつも決まる大きすぎる数は下げてもらう", () => {
    const card: Card = { category: "miracle", parts: [hit(99), luck(0.2), DEFEAT] };
    expect(judge(card).message).toBe("強すぎます。ダメージを32まで下げてください。");
    expect(judge(follow(card, judge(card).message)).valid).toBe(true);
    // 押したときは、MPと引きやすさも一緒に合わせる
    expect(pressed({ ...card, costMp: 0, drawWeight: 69 })).toEqual([
      "強すぎます。ダメージを32まで下げ、MPを22まで上げ、引きやすさを10まで下げる",
      "作れる",
      { ...card, parts: [hit(32), luck(0.2), DEFEAT], costMp: 22, drawWeight: 10 },
    ]);
  });

  it("めったに決まらない奇跡なら、上限を超えていても弱めなくてよい", () => {
    const card: Card = { category: "miracle", parts: [luck(0.2), hit(99)], costMp: 3 };
    expect(judge(card).message).toBe("強すぎます。MPを10以上にしてください。");
    expect(judge({ ...card, costMp: 8 }).valid).toBe(true);
  });

  it("上限の設定を変えると、伝える数も変わる", () => {
    const config = { ...DEFAULT_BALANCE_CONFIG, maxStandardPower: 12, exceptionMaxProcRate: 0.05 };
    expect(judge({ parts: [hit(30)] }, config).message).toContain("ダメージを12まで");
    expect(judge({ parts: [DEFEAT] }, config).message).toContain("確率を5%まで");
    // 1つだけの守る部品も、それだけで強すぎるなら外す
    const armor: Card = { category: "armor", parts: [REFLECT] };
    expect(judge(armor, config).message).toBe("強すぎます。「はね返す」を外してください。");
  });

  it("でたらめに組んだカードも、お知らせを1回押せば必ず作れる", () => {
    let dice = { prngState: 20261225, value: 0 };
    const below = (max: number) => {
      dice = nextInt(dice, max);
      return dice.value;
    };
    const pick = <T>(items: readonly T[]) => items[below(items.length)] as T;
    const elements = ["none", "fire", "light", "dark"] as const;
    const anyPart = () =>
      pick([
        () => hit(1 + below(60), pick(elements), { kind: pick(["flat", "pierce"]) }),
        () => hit(1 + below(60), pick(elements), { selfDamage: true }),
        () => heal(1 + below(60)),
        () => block(1 + below(60)),
        () => status(pick(["hell", "fever", "fog", "cold"])),
        () => status("stealth", 1 + below(9)),
        () => luck(below(101) / 100),
        () => ({ ...NEGATE, params: { chance: below(21) / 20 } }),
        () => pick([REFLECT, DEFLECT]),
        () => DEFEAT,
      ])();
    const seen = new Map<string, number>();
    const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1);
    for (let i = 0; i < 1500; i += 1) {
      let card: Card = {
        parts: Array.from({ length: 1 + below(5) }, anyPart),
        category: pick(["weapon", "armor", "miracle", "item"]),
        element: pick(elements),
        aim: pick(["selected", "all_enemies", "all_alive", "self"]),
        costMp: below(12),
        drawWeight: 1 + below(100),
      };
      const { message = "", fix } = judge(card);
      if (fix) {
        const next = press(card, fix);
        const byHand = follow(card, message);
        // 数を下げるだけなら、押しても、文のとおりに手で直しても、同じ部品になる
        if (/^強すぎます。[^「]*下げてください。$/.test(message)) {
          expect(next.parts).toEqual(byHand.parts);
        }
        // 防具から奇跡に変えたときだけは、もとの効果に戻ることがあるので、MPなどを次に合わせる
        const rest = card.category === "armor" && fix.category ? judge(next).fix : undefined;
        card = rest ? press(next, rest) : next;
        if (fix.removes) count("外す");
        if (fix.isForOne) count("ひとり");
        count("直す");
      }
      expect(judge(card).message).toBeUndefined();
      const { warning } = judge(card);
      if (!warning?.fix) continue;
      expect(judge(press(card, warning.fix))).toMatchObject({ valid: true, warning: undefined });
      count("守");
    }
    for (const what of ["直す", "外す", "ひとり", "守"]) {
      expect(seen.get(what)).toBeGreaterThan(what === "直す" ? 500 : 30);
    }
  });
});

describe("守る部品が無いカードのお知らせ", () => {
  const adviceFor = (card: Card) => {
    const { valid, warning } = judge(card);
    expect(valid).toBe(true);
    if (!warning?.fix) return undefined;
    expect(warning.fix.reason).toBe(warning.message);
    const next = press(card, warning.fix);
    expect(judge(next)).toMatchObject({ valid: true, warning: undefined });
    return [`${warning.message}｜${warning.fix.action}`, next.parts];
  };
  const lead = "守る部品が無いと使えません｜「守」を足";
  const [hell, heaven] = [status("hell"), status("heaven")];

  const armor = { category: "armor", aim: "attacker" } as const;

  it("守りにしか使えないカードに守る部品が無ければ、「守」を足す", () => {
    const parts = [heal(6)];
    expect(adviceFor({ ...armor, parts })).toEqual([`${lead}す`, [block(4), ...parts]]);
    expect(adviceFor({ ...armor, parts: [REFLECT] })).toBeUndefined();
    expect(adviceFor({ parts })).toBeUndefined();
  });

  it("足すと強すぎるときは、作れるところまで弱める", () => {
    const cases: Array<[action: string, parts: Part[], left: Part[]]> = [
      ["し、ダメージを20まで下げる", [hit(24)], [block(4), hit(20)]],
      // 足す「守」だけを小さくすれば済むなら、ほかは変えない
      ["す", [hell, status("fever")], [block(3), hell, status("fever")]],
      ["し、「天上病」を1個外す", [heaven, heaven], [block(4), heaven]],
    ];
    for (const [action, parts, left] of cases) {
      expect(adviceFor({ ...armor, parts })).toEqual([lead + action, left]);
    }
  });
});
