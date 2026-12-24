import type { RankingEntry } from "@s4sa-field/shared";
import { AlertCircle, Crown, RefreshCw, Trophy } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Panel, StatusBadge } from "../components/StatusBadge";
import { ApiRequestError, api } from "../lib/api";

function getCurrentQuarterSeason(): string {
  const now = new Date();
  const q = Math.floor(now.getUTCMonth() / 3) + 1;
  return `${now.getUTCFullYear()}-Q${q}`;
}

export function RankingsPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const defaultQuarter = useMemo(() => getCurrentQuarterSeason(), []);
  const [season, setSeason] = useState("all");
  const [availableSeasons, setAvailableSeasons] = useState<string[]>(["all", defaultQuarter]);
  const [items, setItems] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRankings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRankings(season);
      setItems(Array.isArray(res.items) ? res.items : []);
      if (Array.isArray(res.seasons) && res.seasons.length > 0) {
        const merged = Array.from(new Set(["all", defaultQuarter, ...res.seasons]));
        setAvailableSeasons(merged);
      }
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(`${err.message} (${err.code})`);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("ランキングの取得に失敗しました");
      }
    } finally {
      setLoading(false);
    }
  }, [defaultQuarter, season]);

  useEffect(() => {
    if (refreshKey >= 0) {
      void loadRankings();
    }
  }, [loadRankings, refreshKey]);

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
        <div className="flex items-center gap-2">
          <Trophy className="h-4.5 w-4.5 text-amber-300" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">シーズンランキング</h3>
            <p className="font-mono text-[10px] text-slate-500">
              GET /api/rankings?season={season}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="ランキングシーズン"
            value={season}
            onChange={(e) => setSeason(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#0b0f17] px-3 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
          >
            {availableSeasons.map((s) => (
              <option key={s} value={s}>
                {s === "all" ? "通算 (all)" : s}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadRankings()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="m-4 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 p-3 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      ) : loading ? (
        <div className="p-5">
          <div className="h-24 animate-pulse rounded-xl bg-slate-900/70" />
        </div>
      ) : items.length === 0 ? (
        <div className="px-5 py-8 text-center text-xs text-slate-400">
          このシーズンのランキング記録はまだありません。トーナメントの試合を完了すると自動集計されます。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#0b0f17]/80 text-[11px] text-slate-400">
              <tr>
                <th className="px-5 py-3">順位</th>
                <th className="px-4 py-3">プレイヤー</th>
                <th className="px-4 py-3 text-right">レーティング</th>
                <th className="px-4 py-3 text-right">戦績 (勝/敗/分)</th>
                <th className="px-5 py-3 text-right">優勝</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {items.map((entry, idx) => {
                const rank = entry.rank ?? idx + 1;
                return (
                  <tr key={`${entry.userId}-${entry.season}`} className="hover:bg-slate-800/25">
                    <td className="px-5 py-3">
                      <StatusBadge tone={rank === 1 ? "amber" : rank <= 3 ? "cyan" : "slate"}>
                        {rank === 1 ? <Crown className="h-3 w-3" /> : null}#{rank}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-100">{entry.displayName}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-amber-300">
                      {Math.round(entry.rating)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300">
                      <span className="text-emerald-300">{entry.wins}</span>/
                      <span className="text-rose-300">{entry.losses}</span>/
                      <span className="text-slate-400">{entry.draws}</span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-amber-200">
                      {entry.tournamentWins}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
