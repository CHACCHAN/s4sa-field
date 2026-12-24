import type { MaskedPlayerView } from "@s4sa-field/shared";
import { formatTeamLabel, getStatusMeta } from "./labels";

/** いま起きたばかりの HP の増減 */
export interface HpImpact {
  seq: number;
  /** 負ならダメージ、正なら回復 */
  delta: number;
}

/**
 * 1 人分の状態。見せるのは名前・HP・かかっている状態だけ。
 * 自分のときだけ、カードに払う MP とお金も出す。
 */
export function PlayerHud({
  player,
  self = false,
  showTeam = false,
  portrait,
  impact,
  activeTurn = false,
  selected = false,
  onSelect,
}: {
  player: MaskedPlayerView;
  self?: boolean;
  showTeam?: boolean;
  portrait?: string;
  impact?: HpImpact;
  activeTurn?: boolean;
  selected?: boolean;
  /** 渡すと、狙う相手として選べるようになる */
  onSelect?: () => void;
}) {
  const pct = player.maxHp > 0 ? Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100)) : 0;
  const border = selected
    ? "border-clay ring-2 ring-clay"
    : activeTurn
      ? self
        ? "border-ink"
        : "border-vellum/70"
      : self
        ? "border-rule"
        : "border-night-rule";

  const className = `relative flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left short:py-1.5 transition-colors ${
    self ? "bg-paper text-ink" : "bg-night/85 text-vellum"
  } ${border} ${onSelect && !selected ? "hover:border-clay" : ""} ${player.alive ? "" : "opacity-40"} ${
    impact && impact.delta < 0 ? (impact.seq % 2 === 0 ? "hud-hit-a" : "hud-hit-b") : ""
  }`;

  const content = (
    <>
      {impact ? (
        <span
          key={impact.seq}
          aria-hidden="true"
          className={`impact-rise numerals pointer-events-none absolute -top-1 z-10 text-5xl font-semibold ${self ? "left-[36%]" : "left-[70%]"} ${
            impact.delta < 0
              ? self
                ? "text-blood"
                : "text-[#ff9b7a]"
              : self
                ? "text-moss"
                : "text-[#b9d3a2]"
          }`}
        >
          {impact.delta < 0 ? `−${-impact.delta}` : `+${impact.delta}`}
        </span>
      ) : null}
      {portrait ? (
        <img
          src={portrait}
          alt=""
          className="h-12 w-12 shrink-0 short:h-9 short:w-9 rounded-full object-cover object-[50%_18%]"
        />
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="truncate font-serif text-[15px] font-semibold">
            {self ? "あなた" : player.name}
            {showTeam && player.teamId ? (
              <span className="ml-2 text-[12px] font-normal opacity-70">
                {formatTeamLabel(player.teamId)}
              </span>
            ) : null}
          </span>
          <span className="shrink-0 text-[12px]">
            {player.alive ? (
              <>
                HP <span className="numerals text-2xl leading-none font-semibold">{player.hp}</span>
              </>
            ) : (
              "脱落"
            )}
          </span>
        </span>
        <span
          className={`mt-1.5 block h-2 overflow-hidden rounded-full ${self ? "bg-ink/10" : "bg-vellum/15"}`}
        >
          <span
            className={`block h-full rounded-full transition-[width] duration-500 ${
              pct <= 25 ? "bg-clay" : self ? "bg-ink" : "bg-vellum"
            }`}
            style={{ width: `${pct}%` }}
          />
        </span>
        {player.statuses.length > 0 ? (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {player.statuses.map((status) => {
              const meta = getStatusMeta(status.statusId);
              return (
                <span
                  key={status.statusId}
                  title={`${meta.summary}（あと${status.remainingTurns}ターン）`}
                  className={`rounded px-1.5 text-[12px] ${
                    meta.helpful ? "bg-moss-wash text-moss" : "bg-blood-wash text-blood"
                  }`}
                >
                  {meta.label}
                </span>
              );
            })}
          </span>
        ) : null}
      </span>
      {self ? (
        <span className="flex shrink-0 gap-3 border-l border-rule pl-3 text-[12px] text-ink-soft">
          <span>
            MP{" "}
            <span className="numerals text-xl leading-none font-semibold text-elem-water">
              {player.mp}
            </span>
          </span>
          <span>
            ¥
            <span className="numerals text-xl leading-none font-semibold text-elem-light">
              {player.gold}
            </span>
          </span>
        </span>
      ) : null}
    </>
  );

  return onSelect ? (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={className}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}
