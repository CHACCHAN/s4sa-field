import { useState } from "react";
import { Button, Dialog } from "../components/ui";

/** MP と¥の配分を、つまみ 1 つで決める。両替で合計は変わらない。 */
export function ExchangeDialog({
  mp,
  gold,
  maxMp,
  busy,
  onExchange,
  onClose,
}: {
  mp: number;
  gold: number;
  maxMp: number;
  busy: boolean;
  onExchange: (direction: "mp_to_gold" | "gold_to_mp", amount: number) => void;
  onClose: () => void;
}) {
  const total = mp + gold;
  const [nextMp, setNextMp] = useState(mp);
  const moved = nextMp - mp;

  return (
    <Dialog label="両替" className="w-[min(27rem,calc(100vw-2rem))]" onClose={onClose}>
      <h2 className="font-serif text-3xl font-medium">両替</h2>
      <p className="mt-2 text-[15px] text-ink-soft">
        MPと¥を同じ数だけ入れ替えます。両替すると、あなたの番は終わります。
      </p>
      <div className="mt-7 flex justify-between">
        <span className="text-sm">
          <span className="numerals mr-1 text-5xl font-semibold text-elem-water">{nextMp}</span>MP
        </span>
        <span className="text-sm">
          ¥
          <span className="numerals ml-1 text-5xl font-semibold text-elem-light">
            {total - nextMp}
          </span>
        </span>
      </div>
      <input
        type="range"
        aria-label="MPの量"
        min={0}
        max={Math.min(total, maxMp)}
        value={nextMp}
        onChange={(e) => setNextMp(Number(e.target.value))}
        className="mt-4 h-8 w-full accent-clay"
      />
      <Button
        variant="primary"
        size="lg"
        className="mt-6 w-full"
        disabled={busy || moved === 0}
        onClick={() => onExchange(moved > 0 ? "gold_to_mp" : "mp_to_gold", Math.abs(moved))}
      >
        {moved === 0
          ? "つまみを動かしてください"
          : moved > 0
            ? `¥${moved}をMPに替える`
            : `MP${-moved}を¥に替える`}
      </Button>
    </Dialog>
  );
}
