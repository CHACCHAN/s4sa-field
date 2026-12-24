import type { MaskedPlayerView } from "@s4sa-field/shared";
import { ElementGlyph } from "../components/emblems";
import { Portrait } from "../components/Portrait";
import { ELEMENT_META, getStatusMeta } from "./labels";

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
      className={`impact-rise numerals pointer-events-none absolute z-10 font-semibold [text-shadow:0_2px_18px_#1b1a18,0_0_4px_#1b1a18] ${className} ${impact.delta < 0 ? "text-blood" : "text-moss"}`}
    >
      {impact.delta < 0 ? `−${-impact.delta}` : `+${impact.delta}`}
    </span>
  );
}

/** 名前と HP。自分にも相手にも同じものを使う。 */
function Vitals({
  player,
  name,
  ally = false,
  large = false,
}: {
  player: MaskedPlayerView;
  name: string;
  ally?: boolean;
  large?: boolean;
}) {
  const pct = player.maxHp > 0 ? Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100)) : 0;
  return (
    <span className="block w-full min-w-0 text-left">
      <span
        className={`flex items-baseline justify-between gap-x-2 ${large ? "" : "max-sm:flex-wrap short:flex-wrap"}`}
      >
        <span
          className={`flex min-w-0 items-center gap-1.5 font-serif font-semibold ${large ? "text-lg sm:text-xl" : "text-[13px] sm:text-lg short:text-[13px]"}`}
        >
          <span className="truncate">{name}</span>
          {player.element !== "none" ? (
            <span
              role="img"
              aria-label={`${ELEMENT_META[player.element].label}属性`}
              className={ELEMENT_META[player.element].textClass}
            >
              <ElementGlyph element={player.element} className="h-[1em] w-[1em]" />
            </span>
          ) : null}
          {ally ? <span className="shrink-0 font-sans text-xs text-moss">味方</span> : null}
        </span>
        {player.alive ? (
          <span
            className={`numerals leading-none font-semibold ${large ? "text-4xl" : "text-2xl sm:text-3xl short:text-2xl"}`}
          >
            <span className="mr-1 font-sans text-xs font-normal text-ink-soft">HP</span>
            {player.hp}
          </span>
        ) : (
          <span className="text-sm text-ink-faint">脱落</span>
        )}
      </span>
      <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-ink/20">
        <span
          className={`block h-full rounded-full transition-[width] duration-500 ${pct <= 25 ? "bg-clay" : "bg-ink"}`}
          style={{ width: `${pct}%` }}
        />
      </span>
      {player.statuses.length > 0 ? (
        <span className="mt-2 flex flex-wrap gap-1">
          {player.statuses.map((status) => {
            const meta = getStatusMeta(status.statusId);
            return (
              <span
                key={status.statusId}
                title={`${meta.summary}（あと${status.remainingTurns}ターン）`}
                className={`rounded-md px-1.5 py-0.5 text-xs ${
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

/** 向かいに座る相手。大きな肖像と、名前・HP・かかっている状態だけを見せる。 */
export function OpponentSeat({
  player,
  duel,
  impact,
  active,
  aimed,
  ally,
  onAim,
}: {
  player: MaskedPlayerView;
  /** 1 対 1 か。肖像を大きく見せる */
  duel: boolean;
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
  const ring = aimed ? "outline-clay" : active ? "outline-vellum/70" : "outline-transparent";
  const className = `relative flex w-full flex-col items-center gap-3 ${duel ? "low:flex-row low:gap-4 short:flex-row" : "low:gap-2 short:gap-1.5"} ${
    player.alive ? "" : "opacity-45 grayscale"
  }`;
  const content = (
    <>
      <Portrait
        name={player.name}
        cpuProfile={player.cpuProfile}
        className={`aspect-[3/4] shrink-0 outline-2 outline-offset-4 transition-[outline-color] short:h-16 ${ring} ${hitClass(impact)} ${
          duel
            ? "h-[clamp(5rem,18dvh,14rem)] lg:h-[clamp(14rem,44dvh,28rem)] low:h-20"
            : "h-[clamp(5rem,17dvh,12rem)] low:h-16 lg:h-[clamp(9rem,21dvh,16rem)]"
        }`}
      />
      <ImpactNumber
        impact={impact}
        className={`left-1/2 ${duel ? "top-[16%] text-8xl lg:text-9xl short:text-5xl" : "top-[14%] text-6xl short:text-4xl"}`}
      />
      <span className={`block w-full short:max-w-none ${duel ? "max-w-72" : "max-w-52"}`}>
        <Vitals player={player} name={player.name} ally={ally} large={duel} />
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

/** 自分の状態。相手と同じ見せ方に、カードに払う MP とお金を足す。 */
export function SelfPlate({ player, impact }: { player: MaskedPlayerView; impact?: HpImpact }) {
  return (
    <div
      data-seat={player.id}
      className={`relative flex items-start gap-5 xl:flex-col xl:gap-4 ${hitClass(impact)}`}
    >
      <ImpactNumber impact={impact} className="-top-10 left-1/3 text-7xl short:text-5xl" />
      <Vitals player={player} name="あなた" large />
      <span className="flex shrink-0 gap-4 text-xs text-ink-soft xl:gap-6">
        <span>
          MP
          <span className="numerals ml-1 text-3xl leading-9 font-semibold text-elem-water">
            {player.mp}
          </span>
        </span>
        <span>
          ¥
          <span className="numerals ml-0.5 text-3xl leading-9 font-semibold text-elem-light">
            {player.gold}
          </span>
        </span>
      </span>
    </div>
  );
}
