import type { MaskedMatchView } from "@s4sa-field/shared";
import type { CSSProperties } from "react";

/* 数字を並べる代わりに、残りの長さで見せるもの。 */

/** 持ち時間。`endsAt` は締め切りの時刻（ミリ秒） */
export interface Clock {
  endsAt: number;
  totalSec: number;
}

/** 減っていく持ち時間の線。残りが少なくなると赤くなる。 */
export function TimeLine({ clock, className = "" }: { clock: Clock; className?: string }) {
  const elapsedSec = Math.max(0, clock.totalSec - (clock.endsAt - Date.now()) / 1000);
  return (
    <span aria-hidden="true" className={`block overflow-hidden bg-rule ${className}`}>
      <span
        key={clock.endsAt}
        className="time-line block h-full origin-left"
        style={{ "--total": `${clock.totalSec}s`, "--elapsed": `-${elapsedSec}s` } as CSSProperties}
      />
    </span>
  );
}

const RADIUS = 20;
const ROUND = 2 * Math.PI * RADIUS;

/** いま何ターン目か。まわりの輪は終末までの道のりで、満ちると終末が来る。 */
export function TurnDial({ view }: { view: MaskedMatchView }) {
  const doomTurn = view.config.doomRound * view.players.length + 1;
  const filled = view.doom ? 1 : Math.min(1, (view.turn - 1) / Math.max(1, doomTurn - 1));
  const label = view.doom
    ? `${view.turn}ターン目。終末が来ています。授かるのは武器だけになり、悪魔がHPを奪います`
    : `${view.turn}ターン目。あと${doomTurn - view.turn}ターンで終末が来ます`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`pointer-events-auto flex items-center gap-1.5 font-dot sm:gap-2 ${view.doom ? "text-blood" : "text-ink"}`}
    >
      <span className="relative block h-10 w-10 sm:h-16 sm:w-16 short:h-9 short:w-9">
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-full w-full -rotate-90">
          <circle cx="24" cy="24" r="23" className="fill-paper/90" />
          <circle
            cx="24"
            cy="24"
            r={RADIUS}
            fill="none"
            strokeWidth="4"
            strokeDasharray="1 4.24"
            className="stroke-ink-faint/70"
          />
          <circle
            cx="24"
            cy="24"
            r={RADIUS}
            fill="none"
            strokeWidth="4"
            strokeDasharray={`${ROUND * filled} ${ROUND}`}
            className={`transition-[stroke-dasharray] duration-500 ${view.doom || filled > 0.8 ? "stroke-blood" : "stroke-gold"}`}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-base leading-none sm:text-2xl">
          {view.turn}
        </span>
      </span>
      <span className="text-xs sm:text-sm">{view.doom ? "終末" : "ターン"}</span>
    </span>
  );
}
