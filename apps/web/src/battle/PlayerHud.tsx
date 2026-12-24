import { Bot, Coins, Crosshair, EyeOff, Layers, ShieldAlert, Skull, User, Zap } from "lucide-react";
import { getStatusMeta } from "./labels";

export interface HudStatusChip {
  statusId: string;
  turnsRemaining: number;
  stacks?: number;
}

export function PlayerHud({
  name,
  isSelf = false,
  isCpu = false,
  teamId,
  isActiveTurn = false,
  isAlive = true,
  hp,
  maxHp,
  mp,
  maxMp,
  gold,
  handCount,
  statuses = [],
  isTargetable = false,
  isSelectedTarget = false,
  onSelect,
}: {
  name: string;
  isSelf?: boolean;
  isCpu?: boolean;
  teamId?: string;
  isActiveTurn?: boolean;
  isAlive?: boolean;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  gold: number;
  handCount: number;
  statuses?: HudStatusChip[];
  isTargetable?: boolean;
  isSelectedTarget?: boolean;
  onSelect?: () => void;
}) {
  const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0;
  const mpPct = maxMp > 0 ? Math.max(0, Math.min(100, (mp / maxMp) * 100)) : 0;
  const isStealthed = statuses.some((s) => s.statusId === "stealth_untargetable");
  const isTaunting = statuses.some((s) => s.statusId === "taunt_redirect");
  const clickable = Boolean(onSelect && isTargetable && isAlive);

  const hpBarColor = hpPct <= 25 ? "bg-rose-500" : hpPct <= 50 ? "bg-amber-500" : "bg-emerald-500";

  const Wrapper = clickable ? "button" : "div";

  return (
    <Wrapper
      {...(clickable
        ? {
            type: "button" as const,
            onClick: onSelect,
          }
        : {})}
      className={`relative flex w-full flex-col rounded-2xl border p-3 text-left transition-all ${
        !isAlive
          ? "border-slate-800/70 bg-[#0b0e14]/70 opacity-55 grayscale"
          : isSelectedTarget
            ? "border-amber-400 bg-gradient-to-b from-amber-500/20 to-[#111723] shadow-lg shadow-amber-500/15 ring-1 ring-amber-400/60"
            : isActiveTurn
              ? "border-sky-400/50 bg-[#121a28]/95 shadow-md shadow-sky-900/25"
              : isStealthed && !isSelf
                ? "border-indigo-500/40 bg-[#101321]/75 opacity-80"
                : "border-slate-800/90 bg-[#101622]/90"
      } ${
        clickable && !isSelectedTarget
          ? "cursor-pointer hover:border-amber-400/60 hover:bg-[#161e2e]"
          : ""
      }`}
    >
      {/* Top header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
              !isAlive
                ? "border-slate-700 bg-slate-800/80 text-slate-400"
                : isSelf
                  ? "border-amber-400/40 bg-amber-500/20 text-amber-300"
                  : "border-slate-700 bg-slate-800/90 text-slate-300"
            }`}
          >
            {!isAlive ? (
              <Skull className="h-3.5 w-3.5" />
            ) : isCpu ? (
              <Bot className="h-3.5 w-3.5" />
            ) : (
              <User className="h-3.5 w-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-bold text-slate-100">{name}</span>
              {isSelf ? (
                <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                  YOU
                </span>
              ) : null}
              {teamId ? (
                <span
                  className={`rounded border px-1 py-0.5 text-[9px] font-bold ${
                    teamId.toLowerCase().includes("a") || teamId === "1"
                      ? "border-sky-400/40 bg-sky-500/20 text-sky-200"
                      : "border-rose-400/40 bg-rose-500/20 text-rose-200"
                  }`}
                >
                  {teamId === "A" || teamId === "teamA"
                    ? "Team A"
                    : teamId === "B" || teamId === "teamB"
                      ? "Team B"
                      : teamId}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
              {!isAlive ? (
                <span className="text-rose-400">脱落</span>
              ) : isActiveTurn ? (
                <span className="font-semibold text-sky-300">行動中</span>
              ) : isTaunting ? (
                <span className="inline-flex items-center gap-0.5 text-amber-300">
                  <ShieldAlert className="h-2.5 w-2.5" />
                  挑発中
                </span>
              ) : isStealthed && !isSelf ? (
                <span className="inline-flex items-center gap-0.5 text-indigo-300">
                  <EyeOff className="h-2.5 w-2.5" />
                  単体対象外
                </span>
              ) : (
                <span>{isCpu ? "CPU" : "プレイヤー"}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isSelectedTarget ? (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/60 bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-200">
              <Crosshair className="h-3 w-3" />
              標的
            </span>
          ) : clickable ? (
            <span className="rounded-full border border-slate-600/80 bg-slate-800/80 px-1.5 py-0.5 text-[9px] text-slate-300">
              選択可
            </span>
          ) : null}
        </div>
      </div>

      {/* HP / MP Bars */}
      <div className="mt-2.5 space-y-1.5">
        <div>
          <div className="mb-0.5 flex items-center justify-between text-[10px] font-mono">
            <span className="text-slate-400">HP</span>
            <span className="font-semibold text-slate-100">
              {hp}
              <span className="text-slate-500">/{maxHp}</span>
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900/90 ring-1 ring-white/5">
            <div
              className={`h-full rounded-full transition-all duration-300 ${hpBarColor}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
        </div>

        <div>
          <div className="mb-0.5 flex items-center justify-between text-[10px] font-mono">
            <span className="inline-flex items-center gap-0.5 text-sky-400">
              <Zap className="h-2.5 w-2.5" />
              MP
            </span>
            <span className="font-semibold text-sky-100">
              {mp}
              <span className="text-slate-500">/{maxMp}</span>
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/90 ring-1 ring-white/5">
            <div
              className="h-full rounded-full bg-sky-500 transition-all duration-300"
              style={{ width: `${mpPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Gold + Hand Count */}
      <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px] font-mono">
        <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
          <Coins className="h-3 w-3" />¥{gold}
        </span>
        <span className="inline-flex items-center gap-1 text-slate-300">
          <Layers className="h-3 w-3 text-slate-400" />
          手札 {handCount}
        </span>
      </div>

      {/* Active Status Chips */}
      {statuses.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {statuses.map((st) => {
            const meta = getStatusMeta(st.statusId);
            return (
              <span
                key={st.statusId}
                title={meta.summary}
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${meta.chipClass}`}
              >
                <span>{meta.label}</span>
                <span className="font-mono text-[9px] opacity-85">{st.turnsRemaining}T</span>
                {st.stacks && st.stacks > 1 ? (
                  <span className="font-mono text-[9px] opacity-85">×{st.stacks}</span>
                ) : null}
              </span>
            );
          })}
        </div>
      ) : null}
    </Wrapper>
  );
}
