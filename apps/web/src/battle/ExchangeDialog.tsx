import type { ExchangeSplit } from "@s4sa-field/shared";
import { useState } from "react";
import { Button, Dialog } from "../components/ui";
import { moveSplit, type SplitCaps, splitRange } from "./split";

/** HP・MP・¥を分けなおす。つまみは 2 つで、残りが¥になる。合計は変わらない。 */
export function ExchangeDialog({
  current,
  caps,
  busy,
  onExchange,
  onClose,
}: {
  current: ExchangeSplit;
  caps: SplitCaps;
  busy: boolean;
  onExchange: (split: ExchangeSplit) => void;
  onClose: () => void;
}) {
  const [split, setSplit] = useState(current);
  const changed = split.hp !== current.hp || split.mp !== current.mp;

  const slider = (key: "hp" | "mp", label: string, color: string) => {
    const { min, max } = splitRange(split, key, caps);
    return (
      <label className="block">
        <span className="flex items-baseline gap-2 text-sm">
          {label}
          <span className={`numerals text-4xl leading-none font-semibold ${color}`}>
            {split[key]}
          </span>
        </span>
        <input
          type="range"
          min={min}
          max={max}
          value={split[key]}
          onChange={(e) => setSplit(moveSplit(split, key, Number(e.target.value), caps))}
          className="mt-1 h-8 w-full accent-clay"
        />
      </label>
    );
  };

  return (
    <Dialog label="両替" className="w-[min(27rem,calc(100vw-2rem))]" onClose={onClose}>
      <h2 className="font-serif text-3xl font-medium">両替</h2>
      <p className="mt-2 text-[15px] text-ink-soft">つまみを動かすと、残りが¥になります。</p>
      <div className="mt-6 space-y-3">
        {slider("hp", "HP", "text-ink")}
        {slider("mp", "MP", "text-elem-water")}
        <p className="flex items-baseline gap-2 text-sm">
          ¥
          <span className="numerals text-4xl leading-none font-semibold text-elem-light">
            {split.gold}
          </span>
        </p>
      </div>
      <Button
        variant="primary"
        size="lg"
        className="mt-6 w-full"
        disabled={busy || !changed}
        onClick={() => onExchange(split)}
      >
        この分け方にする
      </Button>
    </Dialog>
  );
}
