import { useState } from "react";
import { INPUT_CLASS } from "../components/ui";

/**
 * 数字の欄。打っている間は空や途中の数を許し、離れたときに範囲へそろえる。
 * `percent` では 0.5 を 50 と見せる。
 */
export function NumberInput({
  id,
  value,
  onChange,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  percent = false,
  className = INPUT_CLASS,
}: {
  id?: string;
  value: number;
  onChange: (value: number) => void;
  /** 見えている単位での、いちばん小さい数と大きい数 */
  min?: number;
  max?: number;
  percent?: boolean;
  className?: string;
}) {
  const [typing, setTyping] = useState<{ text: string; value: number } | null>(null);
  const shown = percent ? Math.round(value * 100) : value;
  return (
    <input
      id={id}
      type="number"
      inputMode={min < 0 ? undefined : "numeric"}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      // 打っている間に、お知らせから直されることもある
      value={typing?.value === shown ? typing.text : shown}
      onChange={(e) => {
        const text = e.target.value;
        const typed = Math.round(Number(text));
        const isNumber = text !== "" && Number.isFinite(typed);
        const next = isNumber ? Math.max(min, Math.min(max, typed)) : shown;
        setTyping({ text, value: next });
        if (next !== shown) onChange(percent ? next / 100 : next);
      }}
      onBlur={() => setTyping(null)}
      className={className}
    />
  );
}
