import { MAX_STACK_CARDS } from "@s4sa-field/shared";
import { Dialog } from "../components/ui";
import { getStatusMeta } from "./labels";

const RULES: Array<[string, string]> = [
  ["勝ち方", "相手のHPを0にすれば勝ちです。武器の反動で、自分が倒れることはありません。"],
  [
    "自分の番",
    "番のはじめに1枚引き、MPと¥が1ずつ増えます。それからカードを使うか、祈るかを選びます。",
  ],
  ["祈る", "もう1枚引き、MPと¥が2ずつ増えます。手札が9枚のときは、いちばん古い1枚と取り替えます。"],
  ["攻撃されたら", "防具で防ぐか、そのまま受けるかを選びます。"],
  [
    "重ねる",
    `武器どうし、防具どうしは${MAX_STACK_CARDS}枚まで一度に出せます。費用は全部の分がかかり、違う属性の武器を混ぜると無属性になります。`,
  ],
  [
    "属性",
    "火は木に、木は土に、土は水に、水は火に強く、光と闇は互いに強く当たります。相手の属性は、名前の横の印で分かります。",
  ],
  ["両替", "MPと¥を同じ数だけ入れ替えられます。それで自分の番は終わります。"],
];

const STATUSES = [
  "poison",
  "cold",
  "fog",
  "flash",
  "hell_disease",
  "taunt_redirect",
  "stealth_untargetable",
  "damage_split",
].map(getStatusMeta);

/** 遊び方。対戦のメニューと、練習の入口から開く。 */
export function HowToPlay({
  remainingSec = null,
  onClose,
}: {
  /** 開いている間も進む持ち時間 */
  remainingSec?: number | null;
  onClose: () => void;
}) {
  return (
    <Dialog label="遊び方" className="w-[min(38rem,calc(100vw-2rem))]" onClose={onClose}>
      <h2 className="font-serif text-4xl font-medium">遊び方</h2>
      {remainingSec !== null ? (
        <p className="mt-2 text-sm text-blood">
          持ち時間は進んでいます。あと<span className="numerals px-0.5">{remainingSec}</span>秒
        </p>
      ) : null}
      <dl className="mt-5 text-[15px] leading-relaxed">
        {RULES.map(([term, text]) => (
          <div key={term} className="border-t border-rule py-3 sm:grid sm:grid-cols-[8rem_1fr]">
            <dt className="font-serif text-lg leading-relaxed font-semibold">{term}</dt>
            <dd className="text-ink-soft">{text}</dd>
          </div>
        ))}
      </dl>
      <details className="border-t border-rule pt-3">
        <summary className="cursor-pointer font-serif font-semibold">状態の意味</summary>
        <dl className="mt-2 space-y-1.5 text-sm">
          {STATUSES.map(({ label, summary, helpful }) => (
            <div key={label} className="grid grid-cols-[4.5rem_1fr]">
              <dt className={helpful ? "text-moss" : "text-blood"}>{label}</dt>
              <dd className="text-ink-soft">{summary}</dd>
            </div>
          ))}
        </dl>
      </details>
    </Dialog>
  );
}
