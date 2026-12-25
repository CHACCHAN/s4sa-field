import type { ActiveStatus, MaskedPlayerView } from "@s4sa-field/shared";
import type { CSSProperties } from "react";
import { ArtImage } from "../components/ArtImage";
import { statusArt } from "../lib/art";
import { Aura } from "./Aura";
import { type Clock, TimeLine } from "./gauges";
import { getStatusMeta } from "./labels";

/** いま起きたばかりの HP の増減 */
export interface HpImpact {
  seq: number;
  /** 負ならダメージ、正なら回復 */
  delta: number;
}

function hitClass(impact: HpImpact | undefined): string {
  if (!impact || impact.delta >= 0) return "";
  return impact.seq % 2 === 0 ? "hud-hit-a" : "hud-hit-b";
}

/** 名札の上に浮かぶ、増減の数字 */
function ImpactNumber({ impact, large }: { impact?: HpImpact; large: boolean }) {
  if (!impact) return null;
  return (
    <span
      key={impact.seq}
      aria-hidden="true"
      className={`impact-rise numerals pointer-events-none absolute left-1/2 z-20 [-webkit-text-stroke:0.14em_var(--color-paper)] [paint-order:stroke_fill] ${
        large
          ? "top-1/2 text-7xl sm:text-8xl short:text-5xl"
          : "top-2 text-5xl sm:text-6xl short:text-4xl"
      } ${impact.delta < 0 ? "text-blood" : "text-moss"}`}
    >
      {impact.delta < 0 ? `−${-impact.delta}` : `+${impact.delta}`}
    </span>
  );
}

/** 加護がいちばん長く続く番の数。輪の 1 周にあたる */
const LONGEST_BLESSING = 3;

/** かかっている効果 1 つ。まわりの輪は、あとどれだけ続くか。 */
function StatusIcon({ status, large }: { status: ActiveStatus; large: boolean }) {
  const meta = getStatusMeta(status.statusId);
  const art = statusArt(status.statusId);
  const { remainingTurns } = status;
  const left = remainingTurns === null ? 1 : Math.min(1, remainingTurns / LONGEST_BLESSING);
  const tone = meta.helpful ? "var(--color-moss)" : "var(--color-blood)";
  const until = remainingTurns === null ? "" : `（あと${remainingTurns}回）`;
  return (
    <span
      role="img"
      aria-label={`${meta.label}${until}`}
      title={`${meta.label}${until}: ${meta.summary}`}
      style={
        {
          background: `conic-gradient(${tone} ${left * 360}deg, var(--color-rule) 0)`,
        } as CSSProperties
      }
      className={`block rounded-full p-0.5 ${
        large
          ? "h-9 w-9 sm:h-11 sm:w-11 short:h-7 short:w-7"
          : "h-5 w-5 sm:h-7 sm:w-7 short:h-4.5 short:w-4.5"
      }`}
    >
      <span className="block h-full w-full overflow-hidden rounded-full bg-paper">
        {art ? <ArtImage art={art} width={44} className="scale-125" /> : null}
      </span>
    </span>
  );
}

/**
 * 名札 1 枚。自分も相手も同じ形で、同じ一覧に並べる。
 * 名前と HP、その下にかかっている効果。効果は札の上でも動いて見える。
 */
export function PlayerPlate({
  player,
  isSelf,
  fullHp,
  purse,
  large,
  crowded,
  impact,
  active,
  aimed,
  ally,
  clock,
  onAim,
}: {
  player: MaskedPlayerView;
  isSelf: boolean;
  /** 帯がいっぱいになる HP。はじめの HP で、それより増えても帯は伸びない */
  fullHp: number;
  /** MP と¥も見せるか。自分のものはいつも、相手のものは取引のときだけ */
  purse: boolean;
  /** 2 人だけの対戦では、大きく見せる */
  large: boolean;
  /** 5 人から上の対戦では、小さく詰める */
  crowded: boolean;
  impact?: HpImpact;
  /** いま動いている人か */
  active: boolean;
  /** 選んだ札が届く人か */
  aimed: boolean;
  /** 同じチームの人か */
  ally: boolean;
  /** この人が選んでいる間の持ち時間 */
  clock?: Clock | null;
  /** 渡すと、札を使う相手として選べるようになる */
  onAim?: () => void;
}) {
  const pct = Math.max(0, Math.min(100, (player.hp / fullHp) * 100));
  const statuses = player.alive ? player.statuses : [];
  const edge = aimed
    ? "border-gold outline-2 outline-gold"
    : active
      ? "border-ink"
      : onAim
        ? "border-dashed border-ink"
        : "border-rule";
  const className = `relative isolate block h-full w-full border bg-paper text-left transition-[border-color,outline-color] ${edge} ${
    large
      ? "px-4 pt-2.5 pb-2.5 short:px-2 short:pt-1 short:pb-1.5"
      : `px-1.5 pt-1.5 pb-1.5 sm:pt-2 sm:pb-2 short:px-1 max-[700px]:short:px-0.5 short:pt-1 short:pb-1 ${crowded ? "sm:px-2" : "sm:px-3"}`
  } ${hitClass(impact)} ${player.alive ? "" : "opacity-65"}`;

  const content = (
    <>
      <span aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden">
        <Aura statusIds={statuses.map(({ statusId }) => statusId)} />
      </span>
      {clock ? <TimeLine clock={clock} className="absolute inset-x-0 top-0 h-1" /> : null}
      <ImpactNumber impact={impact} large={large} />
      <span className="plate-text flex items-center justify-between gap-x-1">
        <span
          className={`flex min-w-0 items-center gap-1.5 font-dot ${large ? "text-base sm:text-xl short:text-sm" : `text-xs short:text-[11px] ${crowded ? "sm:text-base" : "sm:text-lg"}`}`}
        >
          <span
            className={
              isSelf
                ? "shrink-0 bg-ink px-0.5 text-paper text-shadow-none sm:px-1 short:px-px"
                : "truncate"
            }
          >
            {isSelf ? "あなた" : player.name}
          </span>
          {ally ? <span className="shrink-0 font-sans text-xs text-moss">味方</span> : null}
        </span>
        {player.alive ? (
          <span
            className={`numerals leading-none ${large ? "text-4xl sm:text-5xl short:text-2xl" : `text-xl short:text-sm ${crowded ? "sm:text-2xl" : "sm:text-3xl"}`}`}
          >
            <span className="sr-only">HP </span>
            {player.hidden ? "？" : player.hp}
          </span>
        ) : (
          <span className="text-xs whitespace-nowrap sm:text-sm short:text-[11px]">脱落</span>
        )}
      </span>
      <span
        className={`dither relative mt-1.5 block overflow-hidden text-ink/40 ${large ? "h-3 short:h-2" : "h-2 short:h-1.5"}`}
      >
        <span
          className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${pct <= 25 ? "bg-blood" : "bg-ink"}`}
          style={{ width: player.hidden ? 0 : `${pct}%` }}
        />
      </span>
      {/* 効果が付いても札の高さが変わらないよう、いつも場所を空けておく */}
      <span
        className={`mt-1.5 flex items-center justify-between gap-1 short:mt-1 ${large ? "min-h-9 sm:min-h-11 short:min-h-7" : "min-h-5 sm:min-h-7 short:min-h-4.5"}`}
      >
        {/* 数が多いときは、入れ物だけが縮んで、絵が少しずつ重なる */}
        <span className="flex min-w-0 gap-px pr-0.5 sm:gap-1">
          {statuses.map((status) => (
            <span key={status.statusId} className="min-w-0 last:shrink-0">
              <StatusIcon status={status} large={large} />
            </span>
          ))}
        </span>
        {purse && player.alive && !player.hidden ? (
          <span
            className={`plate-text numerals flex shrink-0 items-baseline leading-none ${large ? "gap-3 text-2xl sm:text-3xl short:gap-2 short:text-lg" : "gap-1 text-xs sm:gap-2 sm:text-xl short:gap-1 short:text-[11px]"}`}
          >
            <span className="text-elem-water">
              <span className={large ? "text-[0.65em]" : "sm:text-[0.65em] short:text-[1em]"}>
                MP
              </span>
              {player.mp}
            </span>
            <span className="text-elem-light">
              <span className={large ? "text-[0.7em]" : "sm:text-[0.7em] short:text-[1em]"}>¥</span>
              {player.gold}
            </span>
          </span>
        ) : null}
      </span>
    </>
  );

  return onAim ? (
    <button
      type="button"
      data-seat={player.id}
      onClick={onAim}
      aria-pressed={aimed}
      className={className}
    >
      {content}
    </button>
  ) : (
    <div data-seat={player.id} className={className}>
      {content}
    </div>
  );
}
