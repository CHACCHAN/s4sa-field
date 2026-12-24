import type { TournamentDetail, TournamentMatch } from "@s4sa-field/shared";
import { Crown, Play, Swords } from "lucide-react";
import { StatusBadge } from "../components/StatusBadge";

function resolvePlayerName(
  tournament: TournamentDetail,
  userId: string | null,
  fallback?: string | null,
): string {
  if (!userId) return "—";
  if (fallback) return fallback;
  return tournament.participants.find((p) => p.userId === userId)?.displayName ?? userId;
}

function matchStatusLabel(status: TournamentMatch["status"]): {
  label: string;
  tone: "slate" | "cyan" | "emerald" | "amber" | "violet";
} {
  switch (status) {
    case "ready":
      return { label: "開始可", tone: "cyan" };
    case "playing":
      return { label: "対戦中", tone: "emerald" };
    case "finished":
      return { label: "終了", tone: "amber" };
    case "bye":
      return { label: "シード", tone: "violet" };
    default:
      return { label: "待機", tone: "slate" };
  }
}

export function BracketView({
  tournament,
  viewerUserId,
  isHost,
  busy,
  onStartMatch,
  onJoinMatch,
}: {
  tournament: TournamentDetail;
  viewerUserId: string | null;
  isHost: boolean;
  busy: boolean;
  onStartMatch: (matchId: string) => void;
  onJoinMatch: (matchRefId: string) => void;
}) {
  if (tournament.matches.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-700/80 bg-[#0b0f17]/70 px-4 py-8 text-center text-xs text-slate-400">
        まだ対戦表は生成されていません。参加者が揃ったらホストが「大会を開始」すると自動生成されます。
      </div>
    );
  }

  const roundsMap = new Map<number, TournamentMatch[]>();
  for (const m of tournament.matches) {
    const list = roundsMap.get(m.roundNo) ?? [];
    list.push(m);
    roundsMap.set(m.roundNo, list);
  }
  const rounds = Array.from(roundsMap.entries()).sort(([a], [b]) => a - b);

  const renderMatchCard = (match: TournamentMatch) => {
    const st = matchStatusLabel(match.status);
    const nameA = resolvePlayerName(tournament, match.playerAId, match.playerADisplayName);
    const nameB = resolvePlayerName(tournament, match.playerBId, match.playerBDisplayName);
    const isParticipant =
      viewerUserId !== null &&
      (match.playerAId === viewerUserId || match.playerBId === viewerUserId);
    const canLaunch = match.status === "ready" && (isParticipant || isHost);
    const canJoin = match.status === "playing" && Boolean(match.matchRefId) && isParticipant;

    return (
      <div
        key={match.id}
        className={`rounded-xl border p-3 text-xs ${
          match.status === "playing"
            ? "border-emerald-500/40 bg-emerald-950/15"
            : match.status === "ready"
              ? "border-sky-400/35 bg-[#121a28]/90"
              : "border-slate-800 bg-[#121824]/80"
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-slate-500">
            R{match.roundNo} • #{match.slotNo + 1}
          </span>
          <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
        </div>

        <div className="space-y-1.5">
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
              match.winnerUserId && match.winnerUserId === match.playerAId
                ? "border-amber-400/45 bg-amber-500/15 text-amber-100"
                : "border-slate-800/70 bg-[#0b0f17]/75 text-slate-200"
            }`}
          >
            <span className="truncate font-medium">{nameA}</span>
            {match.winnerUserId && match.winnerUserId === match.playerAId ? (
              <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            ) : null}
          </div>

          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
              match.winnerUserId && match.winnerUserId === match.playerBId
                ? "border-amber-400/45 bg-amber-500/15 text-amber-100"
                : "border-slate-800/70 bg-[#0b0f17]/75 text-slate-200"
            }`}
          >
            <span className="truncate font-medium">
              {match.status === "bye" && !match.playerBId ? "BYE (不戦勝)" : nameB}
            </span>
            {match.winnerUserId && match.winnerUserId === match.playerBId ? (
              <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            ) : null}
          </div>
        </div>

        {canLaunch || canJoin ? (
          <div className="mt-2.5 flex justify-end">
            {canJoin && match.matchRefId ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onJoinMatch(match.matchRefId ?? "")}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Swords className="h-3.5 w-3.5" />
                <span>盤面へ参加</span>
              </button>
            ) : canLaunch ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onStartMatch(match.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>対戦を開始</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  if (tournament.format === "round_robin") {
    // Compute W/L table from finished matches
    const stats = new Map<string, { name: string; wins: number; losses: number }>();
    for (const p of tournament.participants) {
      stats.set(p.userId, { name: p.displayName, wins: 0, losses: 0 });
    }
    for (const m of tournament.matches) {
      if (m.status !== "finished" || !m.winnerUserId) continue;
      if (m.playerAId) {
        const s = stats.get(m.playerAId);
        if (s) {
          if (m.winnerUserId === m.playerAId) s.wins++;
          else s.losses++;
        }
      }
      if (m.playerBId) {
        const s = stats.get(m.playerBId);
        if (s) {
          if (m.winnerUserId === m.playerBId) s.wins++;
          else s.losses++;
        }
      }
    }
    const standingRows = Array.from(stats.entries())
      .map(([userId, data]) => ({ userId, ...data }))
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses);

    return (
      <div className="space-y-4">
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0b0f17]/80">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2.5">順位</th>
                <th className="px-4 py-2.5">プレイヤー</th>
                <th className="px-4 py-2.5 text-right">勝</th>
                <th className="px-4 py-2.5 text-right">敗</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {standingRows.map((row, idx) => (
                <tr key={row.userId}>
                  <td className="px-4 py-2 font-mono text-amber-300">#{idx + 1}</td>
                  <td className="px-4 py-2 font-medium text-slate-100">{row.name}</td>
                  <td className="px-4 py-2 text-right font-mono text-emerald-300">{row.wins}</td>
                  <td className="px-4 py-2 text-right font-mono text-rose-300">{row.losses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-3">
          {rounds.map(([roundNo, matches]) => (
            <div key={roundNo}>
              <h4 className="mb-2 text-xs font-bold text-slate-400">ラウンド {roundNo}</h4>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {matches.map((m) => renderMatchCard(m))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-2">
      {rounds.map(([roundNo, matches]) => {
        const isFinal = roundNo === rounds.length && matches.length === 1;
        return (
          <div key={roundNo} className="min-w-[240px] flex-1 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 text-xs font-bold text-slate-300">
              <span>{isFinal ? "決勝" : `ラウンド ${roundNo}`}</span>
              <span className="font-mono text-[10px] text-slate-500">{matches.length} 試合</span>
            </div>
            <div className="flex flex-col gap-3">{matches.map((m) => renderMatchCard(m))}</div>
          </div>
        );
      })}
    </div>
  );
}
