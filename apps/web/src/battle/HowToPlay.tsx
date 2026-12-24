import { type Element, OFFICIAL_STATUSES } from "@s4sa-field/shared";
import { ArrowLeftRight } from "lucide-react";
import { ArtImage } from "../components/ArtImage";
import { ElementGlyph } from "../components/emblems";
import { Dialog } from "../components/ui";
import { statusArt } from "../lib/art";
import { ELEMENT_META } from "./labels";

const RULES: Array<[string, string]> = [
  ["勝ち方", "ほかの人のHPを0にして、最後まで残れば勝ちです。"],
  [
    "自分の番",
    "カードを押すと、効果が読めます。よければ、まん中のボタンで決めます。使った分だけ、番の終わりに新しいカードを授かります。武器が1枚も無いときは、祈ると1枚授かります。",
  ],
  ["だれに使うか", "上に並ぶ名札を押して選びます。回復や加護は、自分にも、ほかの人にも使えます。"],
  ["重ねる", "「＋攻」のカードは、武器に何枚でも重ねられます。"],
  [
    "攻撃されたら",
    "防具を押して「防ぐ」か、そのまま「受け入れる」かを決めます。「守」の数だけダメージが減り、守は何枚でも足せます。いらない防具は、自分の番に捨てて引き直せます。",
  ],
  [
    "名札",
    "帯は残りのHPです。病・災い・加護にかかると、名前の下に絵が並び、札の上でも動きます。絵のまわりの輪は、あとどれだけ続くかです。",
  ],
  ["奇跡", "MPを払って起こします。使っても無くならず、何度でも起こせます。"],
  [
    "取引",
    "「売る」はカードを売りつけ、「買う」は相手の手札を買い、「両替」はHP・MP・¥を分けなおします。売りつけられた人は、¥が足りなければMPとHPで払います。",
  ],
  ["終末", "左上の輪が満ちると、終末が訪れます。授かるのは武器だけになり、悪魔がHPを奪います。"],
];

const GUARDS: Array<{ elements: [Element, Element?]; text: string }> = [
  { elements: ["fire", "water"], text: "火は水の防具で、水は火の防具で防ぐ" },
  { elements: ["wood", "earth"], text: "木は土の防具で、土は木の防具で防ぐ" },
  { elements: ["light"], text: "攻撃は守で防げない。防具なら火・水・木・土を防ぐ" },
  { elements: ["dark"], text: "攻撃が少しでも通ると倒れる。どの防具でも防げる" },
  { elements: ["none"], text: "攻撃はどの防具でも防げる" },
];

function ElementChip({ element }: { element: Element }) {
  const { label, faceClass } = ELEMENT_META[element];
  return (
    <span
      className={`${faceClass} card-face inline-flex items-center gap-1.5 px-2.5 py-1 font-dot`}
    >
      <ElementGlyph element={element} />
      {label}
    </span>
  );
}

/** 効果の絵。まだ無いものは空けておく */
function StatusPicture({ statusId }: { statusId: string }) {
  const art = statusArt(statusId);
  return art ? <ArtImage art={art} width={40} /> : null;
}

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
      <h2 className="font-serif text-4xl">遊び方</h2>
      {remainingSec !== null ? (
        <p className="mt-2 text-sm text-blood">
          持ち時間は進んでいます。あと<span className="numerals px-0.5">{remainingSec}</span>秒
        </p>
      ) : null}
      <dl className="mt-5 text-[15px] leading-relaxed">
        {RULES.map(([term, text]) => (
          <div key={term} className="border-t border-rule py-3 sm:grid sm:grid-cols-[8rem_1fr]">
            <dt className="font-serif text-lg leading-relaxed">{term}</dt>
            <dd className="text-ink-soft">{text}</dd>
          </div>
        ))}
      </dl>
      <section className="border-t border-rule py-3">
        <h3 className="font-serif text-lg">属性と防具</h3>
        <ul className="mt-2 space-y-2 text-sm">
          {GUARDS.map(({ elements: [first, second], text }) => (
            <li key={first} className="grid grid-cols-[9rem_1fr] items-center gap-3">
              <span className="flex items-center gap-1.5">
                <ElementChip element={first} />
                {second ? (
                  <>
                    <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5 text-ink-faint" />
                    <ElementChip element={second} />
                  </>
                ) : null}
              </span>
              <span className="text-ink-soft">{text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-ink-soft">違う属性の武器を重ねると、無属性になります。</p>
      </section>
      <details className="border-t border-rule pt-3">
        <summary className="cursor-pointer font-serif text-lg">病・災い・加護の意味</summary>
        <dl className="mt-2 space-y-1.5 text-sm">
          {OFFICIAL_STATUSES.map(({ id, name, description, kind }) => (
            <div key={id} className="grid grid-cols-[2.5rem_4.5rem_1fr] items-center gap-x-3">
              <span className="block h-10">
                <StatusPicture statusId={id} />
              </span>
              <dt className={`font-dot ${kind === "blessing" ? "text-moss" : "text-blood"}`}>
                {name}
              </dt>
              <dd className="text-ink-soft">{description}</dd>
            </div>
          ))}
        </dl>
      </details>
    </Dialog>
  );
}
