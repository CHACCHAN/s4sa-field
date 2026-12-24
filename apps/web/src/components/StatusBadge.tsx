import type { ReactNode } from "react";

export type BadgeTone = "amber" | "emerald" | "cyan" | "rose" | "slate" | "violet";

const BADGE_STYLES: Record<BadgeTone, string> = {
  amber: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
  cyan: "bg-sky-500/15 text-sky-300 border-sky-400/30",
  rose: "bg-rose-500/15 text-rose-300 border-rose-400/30",
  slate: "bg-slate-700/40 text-slate-300 border-slate-600/50",
  violet: "bg-violet-500/15 text-violet-300 border-violet-400/30",
};

export function StatusBadge({
  tone = "slate",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap ${BADGE_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Panel({
  children,
  className = "",
  highlight = false,
}: {
  children: ReactNode;
  className?: string;
  highlight?: boolean;
}) {
  return (
    <section
      className={`rounded-2xl border bg-[#0f141e]/90 backdrop-blur-sm ${
        highlight
          ? "border-amber-400/30 gold-border-glow"
          : "border-slate-800/90 shadow-lg shadow-black/25"
      } ${className}`}
    >
      {children}
    </section>
  );
}

export function StatTile({
  label,
  value,
  sublabel,
  icon,
  loading = false,
  tone = "slate",
}: {
  label: string;
  value: string | number | null | undefined;
  sublabel?: string;
  icon?: ReactNode;
  loading?: boolean;
  tone?: "amber" | "emerald" | "cyan" | "rose" | "slate";
}) {
  const accentText: Record<typeof tone, string> = {
    amber: "text-amber-300",
    emerald: "text-emerald-300",
    cyan: "text-sky-300",
    rose: "text-rose-300",
    slate: "text-slate-100",
  };

  return (
    <div className="rounded-xl border border-slate-800/80 bg-[#141b28]/85 p-3.5 transition-colors hover:border-slate-700">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
        <span className="truncate">{label}</span>
        {icon ? <span className="shrink-0 opacity-80">{icon}</span> : null}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        {loading ? (
          <div className="h-7 w-16 animate-pulse rounded bg-slate-800" />
        ) : (
          <span className={`font-mono text-2xl font-semibold tracking-tight ${accentText[tone]}`}>
            {value ?? "—"}
          </span>
        )}
      </div>
      {sublabel ? (
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{sublabel}</p>
      ) : null}
    </div>
  );
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return "—";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

export function formatPercent(ratio: number | undefined): string {
  if (ratio === undefined) return "—";
  return `${Math.round(ratio * 100)}%`;
}

export function formatDurationSec(seconds: number | undefined): string {
  if (seconds === undefined) return "—";
  if (seconds >= 86400 && seconds % 86400 === 0) {
    return `${seconds / 86400} 日`;
  }
  if (seconds >= 3600 && seconds % 3600 === 0) {
    return `${seconds / 3600} 時間`;
  }
  return `${seconds} 秒`;
}
