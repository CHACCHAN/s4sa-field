import type {
  TournamentDetail,
  TournamentFormat,
  TournamentSummary,
  WsSignal,
} from "@s4sa-field/shared";
import { ArrowLeft } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { SceneArt } from "../components/emblems";
import { LoginActions } from "../components/LoginActions";
import {
  Button,
  EmptyState,
  Field,
  INPUT_CLASS,
  Notice,
  PageHeader,
  Section,
} from "../components/ui";
import { useApp } from "../context/AppContext";
import { api, type MatchResponse } from "../lib/api";
import { sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import { BracketView } from "../tournaments/BracketView";
import { RankingsPanel } from "../tournaments/RankingsPanel";

const FORMAT_LABELS: Record<TournamentFormat, string> = {
  single_elimination: "勝ち抜き",
  round_robin: "総当たり",
};

const STATUS_LABELS: Record<TournamentSummary["status"], string> = {
  open: "参加受付中",
  running: "開催中",
  finished: "終了",
};

export function TournamentsPage() {
  const { publicConfig, user, isRegistered } = useApp();

  const [items, setItems] = useState<TournamentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createFormat, setCreateFormat] = useState<TournamentFormat>("single_elimination");
  const [createMaxParticipants, setCreateMaxParticipants] = useState(4);

  const [selectedDetail, setSelectedDetail] = useState<TournamentDetail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [rankingsRefreshKey, setRankingsRefreshKey] = useState(0);

  const [activeMatch, setActiveMatch] = useState<{
    sessionKey: number;
    tournamentId: string;
    data: MatchResponse;
  } | null>(null);

  const loadTournaments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTournaments();
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (err) {
      setError(describeError(err, "大会を読み込めませんでした。もう一度お試しください。"));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTournamentDetail = useCallback(async (tournamentId: string) => {
    setDetailError(null);
    try {
      const res = await api.getTournament(tournamentId);
      setSelectedDetail(res.tournament);
    } catch (err) {
      setDetailError(
        describeError(err, "大会の詳細を読み込めませんでした。もう一度お試しください。"),
      );
    }
  }, []);

  useEffect(() => {
    void loadTournaments();
  }, [loadTournaments]);

  const handleTournamentSignal = useCallback(
    (signal: WsSignal) => {
      if (
        signal.type === "tournament.updated" &&
        selectedDetail &&
        signal.tournamentId === selectedDetail.id
      ) {
        void loadTournamentDetail(selectedDetail.id);
        void loadTournaments();
        setRankingsRefreshKey((k) => k + 1);
      }
    },
    [loadTournamentDetail, loadTournaments, selectedDetail],
  );

  const wsStatus = useSignalSocket(selectedDetail ? `/ws/tournaments/${selectedDetail.id}` : null, {
    enabled: Boolean(selectedDetail),
    heartbeatIntervalMs: publicConfig?.ws.heartbeatIntervalMs,
    onSignal: handleTournamentSignal,
    onReconnectSync: () => {
      if (selectedDetail) {
        void loadTournamentDetail(selectedDetail.id);
      }
    },
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = createName.trim();
    if (!trimmed) {
      setError("大会名を入力してください。");
      return;
    }
    setDetailBusy(true);
    setError(null);
    void (async () => {
      try {
        const res = await api.createTournament({
          name: trimmed,
          format: createFormat,
          maxParticipants: createMaxParticipants,
        });
        setCreateName("");
        setCreateOpen(false);
        setSelectedDetail(res.tournament);
        await loadTournaments();
      } catch (err) {
        setError(describeError(err, "大会をひらけませんでした。もう一度お試しください。"));
      } finally {
        setDetailBusy(false);
      }
    })();
  };

  const handleJoin = (tournamentId: string) => {
    setDetailBusy(true);
    setDetailError(null);
    void (async () => {
      try {
        const res = await api.joinTournament(tournamentId);
        setSelectedDetail(res.tournament);
        await loadTournaments();
      } catch (err) {
        setDetailError(describeError(err, "大会に参加できませんでした。もう一度お試しください。"));
      } finally {
        setDetailBusy(false);
      }
    })();
  };

  const handleStartTournament = (tournamentId: string) => {
    setDetailBusy(true);
    setDetailError(null);
    void (async () => {
      try {
        const res = await api.startTournament(tournamentId);
        setSelectedDetail(res.tournament);
        await loadTournaments();
      } catch (err) {
        setDetailError(describeError(err, "大会を始められませんでした。もう一度お試しください。"));
      } finally {
        setDetailBusy(false);
      }
    })();
  };

  const handleStartMatch = (tournamentMatchId: string) => {
    if (!selectedDetail) return;
    setDetailBusy(true);
    setDetailError(null);
    void (async () => {
      try {
        const res = await api.startTournamentMatch(selectedDetail.id, tournamentMatchId);
        setSelectedDetail(res.tournament);
        setActiveMatch({
          sessionKey: Date.now(),
          tournamentId: res.tournament.id,
          data: res.match,
        });
      } catch (err) {
        setDetailError(describeError(err, "試合を始められませんでした。もう一度お試しください。"));
      } finally {
        setDetailBusy(false);
      }
    })();
  };

  const handleJoinMatch = (matchRefId: string) => {
    if (!selectedDetail) return;
    setDetailBusy(true);
    setDetailError(null);
    void (async () => {
      try {
        const match = await api.getMatchState(matchRefId, 0);
        setActiveMatch({
          sessionKey: Date.now(),
          tournamentId: selectedDetail.id,
          data: match,
        });
      } catch (err) {
        setDetailError(describeError(err, "試合に入れませんでした。もう一度お試しください。"));
      } finally {
        setDetailBusy(false);
      }
    })();
  };

  if (activeMatch) {
    return (
      <BattleArena
        key={activeMatch.sessionKey}
        mode="tournament"
        initialView={activeMatch.data.view}
        initialEvents={activeMatch.data.events}
        initialTurnDeadlineAt={activeMatch.data.turnDeadlineAt ?? null}
        heartbeatIntervalMs={publicConfig?.ws.heartbeatIntervalMs}
        onMatchFinished={() => {
          void loadTournamentDetail(activeMatch.tournamentId);
          void loadTournaments();
          setRankingsRefreshKey((k) => k + 1);
        }}
        onBackToSetup={() => {
          const tid = activeMatch.tournamentId;
          setActiveMatch(null);
          void loadTournamentDetail(tid);
          void loadTournaments();
          setRankingsRefreshKey((k) => k + 1);
        }}
      />
    );
  }

  // Tournament Detail View
  if (selectedDetail) {
    const isHost = Boolean(user && selectedDetail.hostUserId === user.id);
    const alreadyJoined = Boolean(
      user && selectedDetail.participants.some((p) => p.userId === user.id),
    );
    const canJoin =
      isRegistered &&
      selectedDetail.status === "open" &&
      !alreadyJoined &&
      selectedDetail.participants.length < selectedDetail.maxParticipants;
    const canStart =
      isHost && selectedDetail.status === "open" && selectedDetail.participants.length >= 2;

    return (
      <>
        <PageHeader
          title={selectedDetail.name}
          actions={
            <>
              <Button variant="quiet" onClick={() => setSelectedDetail(null)}>
                <ArrowLeft className="h-4 w-4" />
                一覧へ戻る
              </Button>
              {canJoin ? (
                <Button
                  variant="primary"
                  disabled={detailBusy}
                  onClick={() => handleJoin(selectedDetail.id)}
                >
                  参加する
                </Button>
              ) : null}
              {canStart ? (
                <Button
                  variant="primary"
                  disabled={detailBusy}
                  onClick={() => handleStartTournament(selectedDetail.id)}
                >
                  大会をはじめる
                </Button>
              ) : null}
            </>
          }
        >
          {STATUS_LABELS[selectedDetail.status]}、{FORMAT_LABELS[selectedDetail.format]}、
          {selectedDetail.participants.length} / {selectedDetail.maxParticipants}人
          {selectedDetail.hostDisplayName ? `、主催 ${selectedDetail.hostDisplayName}` : ""}
        </PageHeader>

        {detailError ? (
          <Notice tone="error" onDismiss={() => setDetailError(null)} className="mb-6">
            {detailError}
          </Notice>
        ) : null}
        {wsStatus === "reconnecting" ? (
          <Notice className="mb-6">接続が切れました。つなぎ直しています…</Notice>
        ) : null}
        {!isRegistered && selectedDetail.status === "open" ? (
          <div className="mb-8 flex flex-wrap items-center gap-4 text-sm">
            参加するにはログインが必要です。
            <LoginActions returnTo="/tournaments" />
          </div>
        ) : null}

        <Section title="対戦表">
          <BracketView
            tournament={selectedDetail}
            viewerUserId={user?.id ?? null}
            isHost={isHost}
            busy={detailBusy}
            onStartMatch={handleStartMatch}
            onJoinMatch={handleJoinMatch}
          />
        </Section>

        <Section title="参加者">
          <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
            {selectedDetail.participants.map((p) => (
              <li
                key={p.userId}
                className="flex items-baseline justify-between gap-3 border-b border-rule py-2.5"
              >
                <span className="truncate font-serif text-lg font-semibold">{p.displayName}</span>
                {p.finalRank !== null ? (
                  <span
                    className={`shrink-0 text-sm ${p.finalRank === 1 ? "font-medium text-clay-deep" : "text-ink-faint"}`}
                  >
                    {p.finalRank === 1 ? "優勝" : `${p.finalRank}位`}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>

        <RankingsPanel refreshKey={rankingsRefreshKey} />
      </>
    );
  }

  return (
    <>
      <div className="grid items-end gap-x-14 lg:grid-cols-[1fr_16rem]">
        <PageHeader
          title="大会"
          actions={
            isRegistered && !createOpen ? (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                大会をひらく
              </Button>
            ) : null
          }
        >
          勝ち抜きか総当たりで腕を競い、結果はランキングに残ります。観戦はどなたでもできます。
        </PageHeader>
        <SceneArt
          src={sceneArtUrl("tournament")}
          className="arch mb-9 hidden aspect-[4/3] lg:block"
        />
      </div>

      {error ? (
        <Notice tone="error" onDismiss={() => setError(null)} className="mb-6">
          {error}
        </Notice>
      ) : null}

      {!isRegistered ? (
        <div className="mb-8 flex flex-wrap items-center gap-4 text-sm">
          大会をひらいたり参加したりするにはログインが必要です。
          <LoginActions returnTo="/tournaments" />
        </div>
      ) : null}

      {isRegistered && createOpen ? (
        <form onSubmit={handleCreate} className="mb-12 space-y-5 rounded-xl bg-paper-deep p-6">
          <h2 className="font-serif text-2xl font-medium">大会をひらく</h2>
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
            <Field label="大会名" htmlFor="tournament-name">
              <input
                id="tournament-name"
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="例: 冬至の杯"
                maxLength={64}
                className={INPUT_CLASS}
              />
            </Field>
            <Field label="形式" htmlFor="tournament-format">
              <select
                id="tournament-format"
                value={createFormat}
                onChange={(e) => setCreateFormat(e.target.value as TournamentFormat)}
                className={INPUT_CLASS}
              >
                {Object.entries(FORMAT_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="定員" htmlFor="tournament-max">
              <select
                id="tournament-max"
                value={createMaxParticipants}
                onChange={(e) => setCreateMaxParticipants(Number.parseInt(e.target.value, 10))}
                className={INPUT_CLASS}
              >
                {[2, 4, 8, 16].map((n) => (
                  <option key={n} value={n}>
                    {n}人
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={detailBusy}>
              この内容でひらく
            </Button>
            <Button variant="quiet" onClick={() => setCreateOpen(false)}>
              やめる
            </Button>
          </div>
        </form>
      ) : null}

      <Section title="開催中とこれからの大会">
        {loading && items.length === 0 ? (
          <p className="py-6 text-sm text-ink-faint">読み込んでいます…</p>
        ) : items.length === 0 ? (
          <EmptyState>
            まだ大会がありません。
            {isRegistered ? "「大会をひらく」から最初の1つを始められます。" : ""}
          </EmptyState>
        ) : (
          <ul>
            {items.map((tournament) => (
              <li
                key={tournament.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-4 first:pt-0"
              >
                <div>
                  <h3 className="font-serif text-xl font-semibold">{tournament.name}</h3>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    {STATUS_LABELS[tournament.status]}、{FORMAT_LABELS[tournament.format]}、
                    {tournament.participantCount} / {tournament.maxParticipants}人
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void loadTournamentDetail(tournament.id)}>
                    対戦表を見る
                  </Button>
                  {tournament.status === "open" && isRegistered ? (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={detailBusy}
                      onClick={() => handleJoin(tournament.id)}
                    >
                      参加する
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <RankingsPanel refreshKey={rankingsRefreshKey} />
    </>
  );
}
