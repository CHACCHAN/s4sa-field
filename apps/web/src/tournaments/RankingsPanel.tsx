import type { RankingEntry } from "@s4sa-field/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState, INPUT_CLASS, Notice, Section } from "../components/ui";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";

function getCurrentQuarterSeason(): string {
  const now = new Date();
  const q = Math.floor(now.getUTCMonth() / 3) + 1;
  return `${now.getUTCFullYear()}-Q${q}`;
}

function formatSeason(season: string): string {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(season);
  if (!quarter) return season === "all" ? "通算" : season;
  const first = (Number(quarter[2]) - 1) * 3 + 1;
  return `${quarter[1]}年 ${first}〜${first + 2}月`;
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
      setError(describeError(err, "ランキングを読み込めませんでした。"));
    } finally {
      setLoading(false);
    }
  }, [defaultQuarter, season]);

  useEffect(() => {
    if (refreshKey >= 0) {
      void loadRankings();
    }
  }, [loadRankings, refreshKey]);

  // 記録が1つもないうちは、空の表を見せない
  if (!error && season === "all" && items.length === 0) return null;

  return (
    <Section
      title="ランキング"
      aside={
        <select
          aria-label="集計期間"
          value={season}
          onChange={(e) => setSeason(e.target.value)}
          className={`${INPUT_CLASS} !w-auto !py-1.5`}
        >
          {availableSeasons.map((s) => (
            <option key={s} value={s}>
              {formatSeason(s)}
            </option>
          ))}
        </select>
      }
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : loading && items.length === 0 ? (
        <p className="py-6 text-sm text-ink-faint">読み込んでいます…</p>
      ) : items.length === 0 ? (
        <EmptyState>この期間の記録はまだありません。大会の試合が終わると載ります。</EmptyState>
      ) : (
        <ol className="grid gap-x-12 lg:grid-cols-2">
          {items.map((entry, idx) => (
            <li
              key={`${entry.userId}-${entry.season}`}
              className="flex items-center gap-4 border-b border-rule py-3.5"
            >
              <span className="numerals w-9 shrink-0 text-center text-3xl text-ink-faint">
                {entry.rank ?? idx + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-serif text-xl font-semibold">
                  {entry.displayName}
                </span>
                <span className="block text-sm text-ink-soft">
                  {[
                    `${entry.wins}勝${entry.losses}敗`,
                    entry.draws > 0 ? `${entry.draws}分` : null,
                    entry.tournamentWins > 0 ? `優勝${entry.tournamentWins}回` : null,
                  ]
                    .filter(Boolean)
                    .join("・")}
                </span>
              </span>
              <span className="numerals text-3xl font-semibold">{Math.round(entry.rating)}</span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
