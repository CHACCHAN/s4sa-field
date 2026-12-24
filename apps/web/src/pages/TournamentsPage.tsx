import type { TournamentDetail, TournamentSummary, WsSignal } from "@s4sa-field/shared";
import { useCallback, useEffect, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { LoginActions } from "../components/LoginActions";
import { ArchScene, Hero } from "../components/sheet";
import { Button, EmptyState, Notice, Section } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api, type MatchResponse } from "../lib/api";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import { CreateTournamentDialog, type NewTournament } from "../tournaments/CreateTournamentDialog";
import { FORMAT_LABELS, TOURNAMENT_STATUS_LABELS } from "../tournaments/labels";
import { RankingsPanel } from "../tournaments/RankingsPanel";
import { TournamentView } from "../tournaments/TournamentView";

export function TournamentsPage() {
  const { publicConfig, user, isRegistered } = useApp();
  const heartbeatIntervalMs = publicConfig?.ws.heartbeatIntervalMs;

  const [items, setItems] = useState<TournamentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<TournamentDetail | null>(null);
  const [rankingsRefreshKey, setRankingsRefreshKey] = useState(0);
  const [activeMatch, setActiveMatch] = useState<{
    sessionKey: number;
    tournamentId: string;
    data: MatchResponse;
  } | null>(null);

  const loadList = useCallback(async () => {
    setItems((await api.getTournaments()).items);
  }, []);

  const loadDetail = useCallback(async (tournamentId: string) => {
    setDetail(await api.getTournament(tournamentId));
  }, []);

  /** 通信を 1 つ行う。失敗したら、画面の上に理由を出す。 */
  const run = useCallback(async (task: () => Promise<void>, failed: string) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(describeError(err, failed));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run(loadList, "大会を読み込めませんでした。もう一度お試しください。").then(() =>
      setLoading(false),
    );
  }, [loadList, run]);

  /** 大会が動いたとき、詳細・一覧・ランキングをまとめて読み直す。 */
  const refresh = useCallback(
    (tournamentId: string) => {
      void run(async () => {
        await Promise.all([loadDetail(tournamentId), loadList()]);
        setRankingsRefreshKey((key) => key + 1);
      }, "大会を読み込めませんでした。もう一度お試しください。");
    },
    [loadDetail, loadList, run],
  );

  const detailId = detail?.id ?? null;
  const wsStatus = useSignalSocket(detailId ? `/ws/tournaments/${detailId}` : null, {
    enabled: detailId !== null,
    heartbeatIntervalMs,
    onSignal: (signal: WsSignal) => {
      if (signal.type === "tournament.updated" && signal.tournamentId === detailId) {
        refresh(signal.tournamentId);
      }
    },
    onReconnectSync: () => {
      if (detailId) refresh(detailId);
    },
  });

  const handleCreate = (input: NewTournament) =>
    void run(async () => {
      setDetail(await api.createTournament(input));
      setCreateOpen(false);
      await loadList();
    }, "大会をひらけませんでした。もう一度お試しください。");

  if (activeMatch) {
    const { sessionKey, tournamentId, data } = activeMatch;
    return (
      <BattleArena
        key={sessionKey}
        mode="tournament"
        initialView={data.view}
        initialEvents={data.events}
        initialTurnDeadlineAt={data.turnDeadlineAt ?? null}
        heartbeatIntervalMs={heartbeatIntervalMs}
        onMatchFinished={() => refresh(tournamentId)}
        onBackToSetup={() => {
          setActiveMatch(null);
          refresh(tournamentId);
        }}
      />
    );
  }

  const errorNotice =
    error && !createOpen ? (
      <Notice tone="error" onDismiss={() => setError(null)} className="mt-5">
        {error}
      </Notice>
    ) : null;

  if (detail) {
    const enter = (data: MatchResponse) =>
      setActiveMatch({ sessionKey: Date.now(), tournamentId: detail.id, data });
    return (
      <TournamentView
        tournament={detail}
        user={user}
        canEnter={isRegistered}
        busy={busy}
        notice={
          <>
            {errorNotice}
            {wsStatus === "reconnecting" ? (
              <Notice className="mt-5">接続が切れました。つなぎ直しています…</Notice>
            ) : null}
          </>
        }
        onBack={() => {
          setError(null);
          setDetail(null);
        }}
        onJoin={() =>
          void run(async () => {
            setDetail(await api.joinTournament(detail.id));
            await loadList();
          }, "大会に参加できませんでした。もう一度お試しください。")
        }
        onStart={() =>
          void run(async () => {
            setDetail(await api.startTournament(detail.id));
            await loadList();
          }, "大会を始められませんでした。もう一度お試しください。")
        }
        onStartMatch={(tournamentMatchId) =>
          void run(async () => {
            const res = await api.startTournamentMatch(detail.id, tournamentMatchId);
            setDetail(res.tournament);
            // 主催者は、自分の出ない試合も始められる。そのときは対戦表に残る
            const started = res.tournament.matches.find((m) => m.id === tournamentMatchId);
            if (user && (started?.playerAId === user.id || started?.playerBId === user.id)) {
              enter(await api.getMatchState(res.matchId, 0));
            }
          }, "試合を始められませんでした。もう一度お試しください。")
        }
        onJoinMatch={(matchRefId) =>
          void run(
            async () => enter(await api.getMatchState(matchRefId, 0)),
            "試合に入れませんでした。もう一度お試しください。",
          )
        }
      />
    );
  }

  const current = items.filter((t) => t.status !== "finished");
  const finished = items.filter((t) => t.status === "finished");
  const open = (tournamentId: string) =>
    void run(
      () => loadDetail(tournamentId),
      "大会の詳細を読み込めませんでした。もう一度お試しください。",
    );

  return (
    <>
      <Hero
        tone="ochre"
        title="大会"
        lead="みんなで順に対戦し、いちばん強い人を決めます。"
        art={<ArchScene name="tournament" className="aspect-[3/4] lg:aspect-[4/5]" />}
      >
        {isRegistered ? (
          <Button variant="primary" size="lg" onClick={() => setCreateOpen(true)}>
            大会をひらく
          </Button>
        ) : (
          <div className="space-y-3">
            <p className="text-[15px] text-ink-soft">参加するにはログインが必要です。</p>
            <LoginActions returnTo="/tournaments" />
          </div>
        )}
      </Hero>

      {errorNotice}

      {createOpen ? (
        <CreateTournamentDialog
          busy={busy}
          error={error}
          onCreate={handleCreate}
          onClose={() => {
            setError(null);
            setCreateOpen(false);
          }}
        />
      ) : null}

      <Section title="いまの大会">
        {current.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
            {current.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => open(t.id)}
                  className="h-full w-full rounded-3xl bg-paper-deep p-6 text-left transition-colors hover:bg-paper-edge"
                >
                  <span className="block truncate font-serif text-2xl font-semibold">{t.name}</span>
                  <span className="mt-1 block text-[15px] text-ink-soft">
                    {TOURNAMENT_STATUS_LABELS[t.status]}・{FORMAT_LABELS[t.format]}
                  </span>
                  <span className="mt-6 flex items-baseline gap-1 text-ink-soft">
                    <span className="numerals text-3xl font-semibold text-ink">
                      {t.participantCount}
                    </span>
                    / {t.maxParticipants}人
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState>
            {loading
              ? "読み込んでいます…"
              : `いま開かれている大会はありません。${isRegistered ? "「大会をひらく」から始められます。" : ""}`}
          </EmptyState>
        )}
        {finished.length > 0 ? (
          <details className="mt-6">
            <summary className="cursor-pointer text-[15px] text-ink-soft">終わった大会</summary>
            <ul className="mt-3 sm:columns-2 sm:gap-8 lg:columns-3">
              {finished.map((t) => (
                <li key={t.id} className="break-inside-avoid border-b border-rule">
                  <button
                    type="button"
                    onClick={() => open(t.id)}
                    className="w-full truncate py-3 text-left font-serif text-lg hover:text-clay-deep"
                  >
                    {t.name}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Section>

      <RankingsPanel refreshKey={rankingsRefreshKey} />
    </>
  );
}
