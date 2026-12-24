import type {
  TournamentDetail,
  TournamentFormat,
  TournamentSummary,
  WsSignal,
} from "@s4sa-field/shared";
import {
  AlertCircle,
  ArrowLeft,
  Crown,
  Lock,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Shield,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { Panel, StatusBadge } from "../components/StatusBadge";
import { useApp } from "../context/AppContext";
import { ApiRequestError, api, type MatchResponse } from "../lib/api";
import { useSignalSocket } from "../lib/ws";
import { BracketView } from "../tournaments/BracketView";
import { RankingsPanel } from "../tournaments/RankingsPanel";

export function TournamentsPage() {
  const { publicConfig, user, isRegistered, authBusy, loginWithAuthentik, loginAsDevUser } =
    useApp();

  const [items, setItems] = useState<TournamentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);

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

  const detailVersionRef = useRef(0);

  const loadTournaments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTournaments();
      setItems(Array.isArray(res.items) ? res.items : []);
      setLastFetchedAt(new Date().toLocaleTimeString("ja-JP"));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(`${err.message} (${err.code})`);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("大会一覧の取得に失敗しました");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTournamentDetail = useCallback(async (tournamentId: string) => {
    setDetailError(null);
    try {
      const res = await api.getTournament(tournamentId);
      setSelectedDetail(res.tournament);
      detailVersionRef.current += 1;
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setDetailError(`${err.message} (${err.code})`);
      } else if (err instanceof Error) {
        setDetailError(err.message);
      } else {
        setDetailError("大会詳細の取得に失敗しました");
      }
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
        if (err instanceof ApiRequestError) {
          setError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("大会作成に失敗しました");
        }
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
        if (err instanceof ApiRequestError) {
          setDetailError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setDetailError(err.message);
        }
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
        if (err instanceof ApiRequestError) {
          setDetailError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setDetailError(err.message);
        }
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
        if (err instanceof ApiRequestError) {
          setDetailError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setDetailError(err.message);
        }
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
        if (err instanceof ApiRequestError) {
          setDetailError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setDetailError(err.message);
        }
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
      <div className="space-y-5">
        <Panel highlight className="tactical-grid p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDetail(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-500"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>一覧へ</span>
                </button>
                <StatusBadge
                  tone={
                    selectedDetail.status === "running"
                      ? "emerald"
                      : selectedDetail.status === "open"
                        ? "cyan"
                        : "amber"
                  }
                >
                  {selectedDetail.status}
                </StatusBadge>
                <StatusBadge tone="slate">
                  {selectedDetail.format === "round_robin" ? "総当たり戦" : "トーナメント"}
                </StatusBadge>
                <StatusBadge tone={wsStatus === "open" ? "emerald" : "slate"}>
                  <Radio className="h-3 w-3" />
                  <span>{wsStatus === "open" ? "WS 同期中" : wsStatus}</span>
                </StatusBadge>
              </div>
              <h2 className="text-2xl font-bold text-slate-50">{selectedDetail.name}</h2>
              <p className="text-xs text-slate-400">
                参加者 {selectedDetail.participants.length}/{selectedDetail.maxParticipants} 人
                {selectedDetail.hostDisplayName ? ` • 主催: ${selectedDetail.hostDisplayName}` : ""}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={detailBusy}
                onClick={() => void loadTournamentDetail(selectedDetail.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>更新</span>
              </button>
              {canJoin ? (
                <button
                  type="button"
                  disabled={detailBusy}
                  onClick={() => handleJoin(selectedDetail.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>参加する</span>
                </button>
              ) : null}
              {canStart ? (
                <button
                  type="button"
                  disabled={detailBusy}
                  onClick={() => handleStartTournament(selectedDetail.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>大会を開始</span>
                </button>
              ) : null}
            </div>
          </div>
        </Panel>

        {detailError ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{detailError}</span>
          </div>
        ) : null}

        {!isRegistered ? (
          <Panel className="flex flex-col gap-3 border-amber-400/25 bg-amber-950/20 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs text-amber-100">
              <Lock className="h-4 w-4 shrink-0 text-amber-300" />
              <span>大会への参加は Authentik 登録ユーザー限定です（閲覧は自由）。</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => loginWithAuthentik("/tournaments")}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
              >
                Authentik ログイン
              </button>
              {publicConfig?.auth.devMockEnabled ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void loginAsDevUser()}
                  className="rounded-lg border border-violet-400/40 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-200"
                >
                  Dev
                </button>
              ) : null}
            </div>
          </Panel>
        ) : null}

        <Panel className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-100">対戦ブラケット / リーグ表</h3>
            <span className="font-mono text-[10px] text-slate-500">
              {selectedDetail.matches.length} 試合
            </span>
          </div>
          <BracketView
            tournament={selectedDetail}
            viewerUserId={user?.id ?? null}
            isHost={isHost}
            busy={detailBusy}
            onStartMatch={handleStartMatch}
            onJoinMatch={handleJoinMatch}
          />
        </Panel>

        <Panel className="p-5">
          <h3 className="mb-3 text-sm font-bold text-slate-100">参加者一覧</h3>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {selectedDetail.participants.map((p) => (
              <div
                key={p.userId}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#141b28]/70 px-3.5 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {p.finalRank === 1 ? (
                    <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  ) : null}
                  <span className="truncate font-semibold text-slate-100">{p.displayName}</span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {p.finalRank !== null
                    ? `${p.finalRank}位`
                    : p.seed !== null
                      ? `Seed ${p.seed}`
                      : "参加済"}
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <RankingsPanel refreshKey={rankingsRefreshKey} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Panel highlight className="tactical-grid p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="emerald">Phase 5 プレイ可能</StatusBadge>
              <StatusBadge tone="cyan">閲覧: ゲスト公開</StatusBadge>
              <StatusBadge tone={isRegistered ? "amber" : "slate"}>
                作成・参加: {isRegistered ? "解放済" : "Authentik 限定"}
              </StatusBadge>
            </div>
            <h2 className="text-2xl font-bold text-slate-50">トーナメント & ランキング</h2>
            <p className="max-w-2xl text-sm text-slate-300">
              大会一覧・ブラケット・順位表は未ログインやゲストでも閲覧可能です。
              大会の作成・参加および永続ランキング記録には Authentik アカウントが必要です。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadTournaments()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>更新</span>
            </button>
            <button
              type="button"
              disabled={!isRegistered}
              onClick={() => setCreateOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                isRegistered
                  ? "bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400"
                  : "border border-amber-400/35 bg-amber-500/15 text-amber-200/80 disabled:cursor-not-allowed"
              }`}
            >
              {isRegistered ? <Plus className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              <span>{isRegistered ? "大会を作成" : "大会を作成（要ログイン）"}</span>
            </button>
          </div>
        </div>
      </Panel>

      {/* Guest/Unauth CTA */}
      {!isRegistered ? (
        <Panel className="flex flex-col gap-3 border-amber-400/25 bg-amber-950/20 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="text-xs leading-relaxed text-amber-100/90">
              <span className="font-bold">大会作成・参加は Authentik 登録ユーザー限定です。</span>
              現在ゲスト／未ログイン状態のため、閲覧のみ可能です。
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => loginWithAuthentik("/tournaments")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>Authentik ログイン</span>
            </button>
            {publicConfig?.auth.devMockEnabled ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void loginAsDevUser()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/40 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
              >
                <span>Dev 登録ログイン</span>
              </button>
            ) : null}
          </div>
        </Panel>
      ) : null}

      {/* Create Tournament Form */}
      {isRegistered && createOpen ? (
        <Panel className="border-amber-400/35 p-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <h3 className="text-sm font-bold text-slate-100">新規トーナメント作成</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label
                  htmlFor="tournament-name"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  大会名
                </label>
                <input
                  id="tournament-name"
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="例: 週末S4SA杯"
                  maxLength={64}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="tournament-format"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  形式
                </label>
                <select
                  id="tournament-format"
                  value={createFormat}
                  onChange={(e) => setCreateFormat(e.target.value as TournamentFormat)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                >
                  <option value="single_elimination">シングルエリミネーション</option>
                  <option value="round_robin">総当たり戦 (Round Robin)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="tournament-max"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  最大人数
                </label>
                <select
                  id="tournament-max"
                  value={createMaxParticipants}
                  onChange={(e) => setCreateMaxParticipants(Number.parseInt(e.target.value, 10))}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                >
                  <option value={2}>2 人</option>
                  <option value={4}>4 人</option>
                  <option value={8}>8 人</option>
                  <option value={16}>16 人</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={detailBusy}
                className="rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                {detailBusy ? "作成中..." : "作成して開く"}
              </button>
            </div>
          </form>
        </Panel>
      ) : null}

      {/* Tournaments List */}
      <Panel className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4.5 w-4.5 text-amber-300" />
            <h3 className="text-sm font-bold text-slate-100">開催中・予定の大会</h3>
          </div>
          <span className="font-mono text-[11px] text-slate-500">
            GET /api/tournaments{lastFetchedAt ? ` • ${lastFetchedAt}` : ""}
          </span>
        </div>

        {error ? (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 p-4 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        ) : loading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-24 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
            <div className="h-24 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700/80 bg-[#0b0f17]/70 px-4 py-10 text-center">
            <Trophy className="mx-auto h-8 w-8 text-slate-600" />
            <p className="mt-3 text-sm font-semibold text-slate-300">
              現在登録されている大会はありません
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {isRegistered
                ? "右上の「大会を作成」から最初の大会を開催できます。"
                : "Authentik ログインすると大会を作成・参加できます。"}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {items.map((tournament) => (
              <div
                key={tournament.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-[#141b28]/75 p-4 transition hover:border-amber-400/35"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-100">{tournament.name}</div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      <span>
                        {tournament.format === "round_robin" ? "総当たり戦" : "トーナメント"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {tournament.participantCount}/{tournament.maxParticipants}
                      </span>
                    </div>
                  </div>
                  <StatusBadge
                    tone={
                      tournament.status === "running"
                        ? "emerald"
                        : tournament.status === "open"
                          ? "cyan"
                          : "amber"
                    }
                  >
                    {tournament.status}
                  </StatusBadge>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void loadTournamentDetail(tournament.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50"
                  >
                    <span>詳細・ブラケット</span>
                  </button>
                  {tournament.status === "open" ? (
                    <button
                      type="button"
                      disabled={!isRegistered || detailBusy}
                      onClick={() => handleJoin(tournament.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/90 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {!isRegistered ? <Lock className="h-3 w-3" /> : null}
                      <span>{isRegistered ? "参加" : "参加（要ログイン）"}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Season Rankings Leaderboard */}
      <RankingsPanel refreshKey={rankingsRefreshKey} />
    </div>
  );
}
