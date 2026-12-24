import type { MaskedPlayerView } from "@s4sa-field/shared";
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

/** 体の上に浮かぶ、増減の数字 */
function ImpactNumber({ impact, className }: { impact?: HpImpact; className: string }) {
  if (!impact) return null;
  return (
    <span
      key={impact.seq}
      aria-hidden="true"
      className={`impact-rise numerals pointer-events-none absolute z-10 [-webkit-text-stroke:0.14em_var(--color-paper)] [paint-order:stroke_fill] ${className} ${impact.delta < 0 ? "text-blood" : "text-moss"}`}
    >
      {impact.delta < 0 ? `−${-impact.delta}` : `+${impact.delta}`}
    </span>
  );
}

/** 名前と HP。自分にも相手にも同じものを使う。 */
function Vitals({
  player,
  name,
  fullHp,
  ally = false,
  large = false,
  terse = false,
}: {
  player: MaskedPlayerView;
  name: string;
  /** 帯がいっぱいになる HP。はじめの HP で、それより増えても帯は伸びない */
  fullHp: number;
  ally?: boolean;
  large?: boolean;
  /** 狭い画面では、かかっている状態を省く */
  terse?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, (player.hp / fullHp) * 100));
  return (
    <span className="block w-full min-w-0 text-left">
      <span
        className={`flex items-baseline justify-between gap-x-2 ${large ? "" : "max-sm:gap-x-1 short:gap-x-0.5"}`}
      >
        <span
          className={`flex min-w-0 items-center gap-1.5 font-serif ${large ? "text-lg sm:text-xl" : "text-[13px] sm:text-lg short:text-[10px]"}`}
        >
          <span className={`truncate ${player.isCpu ? "font-dot" : ""}`}>{name}</span>
          {ally ? <span className="shrink-0 font-sans text-xs text-moss">味方</span> : null}
        </span>
        {player.alive ? (
          <span
            className={`numerals leading-none ${large ? "text-4xl" : "text-2xl sm:text-3xl short:text-lg"}`}
          >
            <span
              className={`mr-1 font-sans text-xs font-normal text-ink-soft ${large ? "" : "max-sm:sr-only short:sr-only"}`}
            >
              HP
            </span>
            {player.hidden ? "？" : player.hp}
          </span>
        ) : (
          <span className="text-sm whitespace-nowrap text-ink-faint short:text-xs">脱落</span>
        )}
      </span>
      <span className="dither relative mt-2 block h-2 low:mt-1.5 low:h-1.5 overflow-hidden text-ink/40">
        <span
          className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${pct <= 25 ? "bg-blood" : "bg-ink"}`}
          style={{ width: player.hidden ? 0 : `${pct}%` }}
        />
      </span>
      {player.statuses.length > 0 ? (
        <span
          className={`mt-2 flex flex-wrap gap-1 low:mt-1 ${terse ? "max-sm:hidden short:hidden" : ""}`}
        >
          {player.statuses.map((status) => {
            const meta = getStatusMeta(status.statusId);
            return (
              <span
                key={status.statusId}
                title={meta.summary}
                className={`px-1.5 py-0.5 font-dot text-xs low:py-0 ${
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
  );
}

/** 向かいに座る相手。名前・HP・かかっている状態だけを見せる。 */
export function OpponentSeat({
  player,
  fullHp,
  purse,
  large,
  impact,
  active,
  aimed,
  ally,
  onAim,
}: {
  player: MaskedPlayerView;
  fullHp: number;
  /** 取引のときだけ、相手の MP と¥も見せる */
  purse: boolean;
  /** 相手が 1 人だけなら、大きく見せる */
  large: boolean;
  impact?: HpImpact;
  /** いま動いている人か */
  active: boolean;
  /** 狙いをつけている相手か */
  aimed: boolean;
  /** 同じチームの人か */
  ally: boolean;
  /** 渡すと、狙う相手として選べるようになる */
  onAim?: () => void;
}) {
  const edge = aimed
    ? "border-gold outline-2 outline-gold"
    : active
      ? "border-ink"
      : onAim
        ? "border-ink-faint"
        : "border-rule";
  const className = `relative block h-full w-full border bg-paper/85 transition-[border-color,outline-color] ${edge} ${
    large
      ? "px-4 pt-2 pb-3"
      : "px-1.5 pt-1 pb-2 low:pb-1.5 sm:px-3 sm:pt-1.5 sm:pb-2.5 short:px-1 short:pt-0.5 short:pb-1.5"
  } ${hitClass(impact)} ${player.alive ? "" : "opacity-50"}`;
  const content = (
    <>
      <ImpactNumber
        impact={impact}
        className={`left-1/2 ${large ? "top-full text-7xl sm:text-8xl short:text-5xl" : "top-0 text-5xl sm:text-6xl short:text-4xl"}`}
      />
      <Vitals
        player={player}
        name={player.name}
        fullHp={fullHp}
        ally={ally}
        large={large}
        terse={purse}
      />
      {purse && player.alive && !player.hidden ? (
        <span className="mt-1.5 flex justify-end gap-x-2 text-xs text-ink-soft low:mt-0.5 sm:gap-x-3 short:mt-0.5 short:justify-between short:gap-x-0">
          <span>
            <span className={large ? "" : "max-sm:sr-only short:sr-only"}>MP</span>
            <span className="numerals ml-1 text-lg leading-none text-elem-water short:ml-0 short:text-base">
              {player.mp}
            </span>
          </span>
          <span>
            ¥
            <span className="numerals ml-0.5 text-lg leading-none text-elem-light short:ml-0 short:text-base">
              {player.gold}
            </span>
          </span>
        </span>
      ) : null}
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

/** 自分の状態。相手と同じ見せ方に、カードに払う MP とお金を足す。 */
export function SelfPlate({
  player,
  fullHp,
  impact,
}: {
  player: MaskedPlayerView;
  fullHp: number;
  impact?: HpImpact;
}) {
  return (
    <div data-seat={player.id} className={`relative flex items-start gap-5 ${hitClass(impact)}`}>
      <ImpactNumber
        impact={impact}
        className="-top-10 left-1/3 text-7xl short:top-0 short:text-5xl"
      />
      <Vitals player={player} name="あなた" fullHp={fullHp} large />
      <span className="flex shrink-0 gap-4 text-xs text-ink-soft">
        <span>
          MP
          <span className="numerals ml-1 text-3xl leading-9 text-elem-water">{player.mp}</span>
        </span>
        <span>
          ¥<span className="numerals ml-0.5 text-3xl leading-9 text-elem-light">{player.gold}</span>
        </span>
      </span>
    </div>
  );
}
