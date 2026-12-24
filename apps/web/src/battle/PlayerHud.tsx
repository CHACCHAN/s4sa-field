import type { MaskedPlayerView } from "@s4sa-field/shared";
import { formatTeamLabel, getStatusMeta } from "./labels";

function Gauge({
  label,
  value,
  max,
  barClass,
  trackClass,
}: {
  label: string;
  value: number;
  max: number;
  barClass: string;
  trackClass: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2">
      <span className="w-6 text-[11px]">{label}</span>
      <div className={`h-1.5 flex-1 overflow-hidden rounded-full ${trackClass}`}>
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${barClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="numerals w-7 text-right text-lg leading-none font-semibold">{value}</span>
    </div>
  );
}

/** いま起きたばかりの HP の増減 */
export interface HpImpact {
  seq: number;
  /** 負ならダメージ、正なら回復 */
  delta: number;
}

/** 1 人分の状態表示。夜の盤面（相手）と紙の手元（自分）の両方で使う。 */
export function PlayerHud({
  player,
  ground,
  impact,
  activeTurn = false,
  selectable = false,
  selected = false,
  onSelect,
}: {
  player: MaskedPlayerView;
  ground: "night" | "paper";
  impact?: HpImpact;
  activeTurn?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const night = ground === "night";
  const lowHp = player.maxHp > 0 && player.hp / player.maxHp <= 0.25;
  const faint = night ? "text-vellum-soft" : "text-ink-faint";
  const track = night ? "bg-vellum/15" : "bg-ink/10";

  const className = `relative w-full rounded-lg border p-3 text-left transition-colors ${
    night ? "bg-night/85 text-vellum" : "bg-paper text-ink"
  } ${
    selected
      ? "border-clay ring-2 ring-clay"
      : activeTurn
        ? night
          ? "border-vellum/70"
          : "border-ink"
        : night
          ? "border-night-rule"
          : "border-rule"
  } ${selectable && !selected ? "hover:border-clay" : ""} ${player.alive ? "" : "opacity-45"} ${
    impact && impact.delta < 0 ? (impact.seq % 2 === 0 ? "hud-hit-a" : "hud-hit-b") : ""
  }`;

  const content = (
    <>
      {impact ? (
        <span
          key={impact.seq}
          aria-hidden="true"
          className={`impact-rise numerals pointer-events-none absolute top-0 left-[68%] z-10 text-5xl font-semibold ${
            impact.delta < 0
              ? night
                ? "text-[#ff9b7a]"
                : "text-blood"
              : night
                ? "text-[#b9d3a2]"
                : "text-moss"
          }`}
        >
          {impact.delta < 0 ? `−${-impact.delta}` : `+${impact.delta}`}
        </span>
      ) : null}
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate font-serif text-base font-semibold">{player.name}</span>
        <span className={`shrink-0 text-[12px] ${selected ? "font-medium text-clay" : faint}`}>
          {!player.alive
            ? "脱落"
            : selected
              ? "狙う相手"
              : activeTurn
                ? "手番"
                : player.teamId
                  ? formatTeamLabel(player.teamId)
                  : ""}
        </span>
      </div>
      <div className="mt-2 space-y-1.5">
        <Gauge
          label="HP"
          value={player.hp}
          max={player.maxHp}
          barClass={lowHp ? "bg-clay" : night ? "bg-vellum" : "bg-ink"}
          trackClass={track}
        />
        <Gauge
          label="MP"
          value={player.mp}
          max={Math.max(20, player.mp)}
          barClass="bg-elem-water"
          trackClass={track}
        />
      </div>
      <div className={`mt-2 flex justify-between text-[13px] ${faint}`}>
        <span>¥{player.gold}</span>
        <span>手札 {player.handCount}枚</span>
      </div>
      {player.statuses.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1">
          {player.statuses.map((status) => {
            const meta = getStatusMeta(status.statusId);
            return (
              <li
                key={status.statusId}
                title={meta.summary}
                className={`rounded px-1.5 py-0.5 text-[12px] ${
                  meta.helpful ? "bg-moss-wash text-moss" : "bg-blood-wash text-blood"
                }`}
              >
                {meta.label} あと{status.remainingTurns}
                {status.stacks > 1 ? `（×${status.stacks}）` : ""}
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );

  return selectable ? (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={className}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}
