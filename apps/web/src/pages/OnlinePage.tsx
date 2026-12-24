import type { RoomMode, RoomView } from "@s4sa-field/shared";
import { AlertCircle, Check, Globe, KeyRound, Lock, Plus, Shield, Users } from "lucide-react";
import { type FormEvent, useCallback, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { OnlineRoomLobby } from "../battle/OnlineRoomLobby";
import { Panel, StatusBadge } from "../components/StatusBadge";
import { useApp } from "../context/AppContext";
import { ApiRequestError, api, type MatchResponse } from "../lib/api";

export function OnlinePage() {
  const {
    publicConfig,
    user,
    permissions,
    isAuthenticated,
    isRegistered,
    authBusy,
    loginAsGuest,
    loginWithAuthentik,
    loginAsDevUser,
  } = useApp();

  const [joinPassphrase, setJoinPassphrase] = useState("");
  const [createPassphrase, setCreatePassphrase] = useState("");
  const [roomMode, setRoomMode] = useState<RoomMode>("ffa");
  const [maxPlayersOverride, setMaxPlayersOverride] = useState<number | null>(null);
  const [allowExceptionsOverride, setAllowExceptionsOverride] = useState<boolean | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<RoomView | null>(null);
  const [activeMatch, setActiveMatch] = useState<{
    sessionKey: number;
    data: MatchResponse;
  } | null>(null);

  const game = publicConfig?.game;
  const ws = publicConfig?.ws;
  const maxPlayersCap = game?.maxPlayers ?? 4;
  const maxPlayers = maxPlayersOverride ?? Math.min(4, maxPlayersCap);
  const allowExceptions = allowExceptionsOverride ?? game?.allowExceptionCardsDefault ?? true;

  const ensureSession = useCallback(async (): Promise<boolean> => {
    if (isAuthenticated) return true;
    return loginAsGuest();
  }, [isAuthenticated, loginAsGuest]);

  const handleCreateRoom = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = createPassphrase.trim();
    if (!trimmed) {
      setError("合言葉を入力してください。");
      return;
    }
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const ok = await ensureSession();
        if (!ok) {
          setError("セッションの開始に失敗しました。");
          return;
        }
        const res = await api.createRoom({
          passphrase: trimmed,
          mode: roomMode,
          maxPlayers,
          allowExceptionCards: allowExceptions,
        });
        setActiveRoom(res.room);
      } catch (err) {
        if (err instanceof ApiRequestError) {
          setError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("ルーム作成に失敗しました。");
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  const handleJoinRoom = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = joinPassphrase.trim();
    if (!trimmed) {
      setError("参加する合言葉を入力してください。");
      return;
    }
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const ok = await ensureSession();
        if (!ok) {
          setError("セッションの開始に失敗しました。");
          return;
        }
        const res = await api.joinRoom({ passphrase: trimmed });
        setActiveRoom(res.room);
      } catch (err) {
        if (err instanceof ApiRequestError) {
          setError(`${err.message} (${err.code})`);
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("ルーム参加に失敗しました。");
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  if (activeMatch) {
    return (
      <BattleArena
        key={activeMatch.sessionKey}
        mode="online"
        initialView={activeMatch.data.view}
        initialEvents={activeMatch.data.events}
        initialTurnDeadlineAt={activeMatch.data.turnDeadlineAt ?? null}
        heartbeatIntervalMs={ws?.heartbeatIntervalMs}
        onBackToSetup={() => {
          setActiveMatch(null);
          setActiveRoom(null);
        }}
      />
    );
  }

  if (activeRoom && user) {
    return (
      <OnlineRoomLobby
        initialRoom={activeRoom}
        viewerId={user.id}
        maxPlayersCap={maxPlayersCap}
        heartbeatIntervalMs={ws?.heartbeatIntervalMs}
        onMatchStarted={(match, room) => {
          setActiveRoom(room);
          setActiveMatch({ sessionKey: Date.now(), data: match });
        }}
        onLeave={() => {
          setActiveRoom(null);
        }}
      />
    );
  }

  const playerCountOptions: number[] = [];
  for (let n = 2; n <= Math.max(2, maxPlayersCap); n++) {
    playerCountOptions.push(n);
  }

  return (
    <div className="space-y-6">
      <Panel highlight className="tactical-grid p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="emerald">Phase 3 プレイ可能</StatusBadge>
              <StatusBadge tone="cyan">WS Signal + REST Sync</StatusBadge>
            </div>
            <h2 className="text-2xl font-bold text-slate-50">オンライン合言葉ルーム</h2>
            <p className="max-w-2xl text-sm text-slate-300">
              WebSocket は更新シグナル専用とし、すべての行動判定・盤面同期は REST API
              が権威として処理します。再接続時の取りこぼしゼロと手札秘匿を保証します。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-xl border border-slate-800 bg-[#0b0f17]/90 px-3 py-2">
              <span className="text-slate-500">最大参加人数</span>
              <div className="mt-0.5 font-mono text-base font-bold text-amber-300">
                {game ? `${game.maxPlayers} 人` : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0b0f17]/90 px-3 py-2">
              <span className="text-slate-500">WS Ping</span>
              <div className="mt-0.5 font-mono text-base font-bold text-sky-300">
                {ws ? `${Math.round(ws.heartbeatIntervalMs / 1000)}s` : "—"}
              </div>
            </div>
          </div>
        </div>
      </Panel>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Permission Summary */}
      <div className="grid gap-3 md:grid-cols-2">
        <Panel className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sky-300" />
              <span className="text-xs font-bold text-slate-200">ゲストの権限</span>
            </div>
            <StatusBadge tone={isAuthenticated && !isRegistered ? "cyan" : "slate"}>
              {isAuthenticated && !isRegistered ? "現在の状態" : "一時セッション"}
            </StatusBadge>
          </div>
          <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              合言葉ルームへの参加・オンライン対戦が可能
            </li>
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              未ログイン時でも作成/参加時に自動でゲスト開始
            </li>
            <li className="flex items-center gap-2 text-slate-500">
              <Lock className="h-3.5 w-3.5 text-amber-400/70" />
              自作カード持ち込み・永続戦績は登録ユーザー限定
            </li>
          </ul>
        </Panel>

        <Panel className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-amber-300" />
              <span className="text-xs font-bold text-slate-200">Authentik 登録ユーザーの権限</span>
            </div>
            <StatusBadge tone={isRegistered ? "amber" : "slate"}>
              {isRegistered ? "現在の状態" : "永続アカウント"}
            </StatusBadge>
          </div>
          <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              カスタムルール（例外枠可否・チーム戦）の適用
            </li>
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              自作カードパックのオンライン持ち込み対応
            </li>
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              権限状態:{" "}
              <span className="font-mono text-amber-300">
                canPlayOnline: {String(permissions?.canPlayOnline ?? isAuthenticated)}
              </span>
            </li>
          </ul>
        </Panel>
      </div>

      {/* Quick Session Prompt if unauthenticated */}
      {!isAuthenticated ? (
        <Panel className="flex flex-col gap-3 border-sky-500/30 bg-sky-950/20 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-200">
            そのまま作成・参加すると自動でゲストセッションを発行します。事前ログインも可能です。
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void loginAsGuest()}
              className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              ゲストで開始
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => loginWithAuthentik("/online")}
              className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
            >
              Authentik ログイン
            </button>
            {publicConfig?.auth.devMockEnabled ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void loginAsDevUser()}
                className="rounded-lg border border-violet-400/40 bg-violet-500/15 px-3.5 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
              >
                Dev 登録ログイン
              </button>
            ) : null}
          </div>
        </Panel>
      ) : null}

      {/* Create & Join Forms */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel className="p-5">
          <form onSubmit={handleCreateRoom} className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
                  <Plus className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-100">合言葉ルームを作成</h3>
                  <p className="text-xs text-slate-400">POST /api/rooms</p>
                </div>
              </div>
              <StatusBadge tone="emerald">Live</StatusBadge>
            </div>

            <div>
              <label
                htmlFor="create-passphrase"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                合言葉（ルームキー）
              </label>
              <input
                id="create-passphrase"
                type="text"
                value={createPassphrase}
                onChange={(e) => setCreatePassphrase(e.target.value)}
                placeholder="例: s4sa-friday"
                className="w-full rounded-xl border border-slate-700/80 bg-[#0b0f17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-400/60 focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-300">対戦モード</p>
                <div className="flex overflow-hidden rounded-xl border border-slate-700 bg-[#0b0f17]">
                  <button
                    type="button"
                    onClick={() => setRoomMode("ffa")}
                    className={`flex-1 py-2 text-xs font-semibold transition ${
                      roomMode === "ffa"
                        ? "bg-amber-500 text-slate-950"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    FFA
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoomMode("team")}
                    className={`flex-1 py-2 text-xs font-semibold transition ${
                      roomMode === "team"
                        ? "bg-sky-500 text-slate-950"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    チーム戦
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="create-max-players"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  最大人数
                </label>
                <select
                  id="create-max-players"
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayersOverride(Number.parseInt(e.target.value, 10))}
                  className="w-full rounded-xl border border-slate-700 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                >
                  {playerCountOptions.map((n) => (
                    <option key={n} value={n}>
                      {n} 人
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#141b28]/60 px-3.5 py-2.5 text-xs">
              <div>
                <div className="font-semibold text-slate-200">例外枠カードを許可</div>
                <div className="text-[11px] text-slate-400">
                  既定値: {game ? (game.allowExceptionCardsDefault ? "許可" : "無効") : "読込中..."}
                </div>
              </div>
              <input
                type="checkbox"
                checked={allowExceptions}
                onChange={(e) => setAllowExceptionsOverride(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            <button
              type="submit"
              disabled={busy || authBusy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Globe className="h-4 w-4" />
              <span>{busy ? "作成中..." : "ルームを作成"}</span>
            </button>
          </form>
        </Panel>

        <Panel className="p-5">
          <form onSubmit={handleJoinRoom} className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-300">
                  <KeyRound className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-100">合言葉でルーム参加</h3>
                  <p className="text-xs text-slate-400">POST /api/rooms/join</p>
                </div>
              </div>
              <StatusBadge tone="emerald">Live</StatusBadge>
            </div>

            <div>
              <label
                htmlFor="join-passphrase"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                合言葉を入力
              </label>
              <input
                id="join-passphrase"
                type="text"
                value={joinPassphrase}
                onChange={(e) => setJoinPassphrase(e.target.value)}
                placeholder="主催者から共有された合言葉"
                className="w-full rounded-xl border border-slate-700/80 bg-[#0b0f17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400/60 focus:outline-none"
              />
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#141b28]/60 p-3 text-[11px] leading-relaxed text-slate-400">
              <div className="font-semibold text-slate-300">シグナル接続設定（ENV）</div>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                <span>heartbeat: {ws ? `${ws.heartbeatIntervalMs}ms` : "—"}</span>
                <span>idleTimeout: {ws ? `${ws.idleTimeoutMs}ms` : "—"}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || authBusy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <span>{busy ? "参加中..." : "ルームに参加する"}</span>
            </button>
          </form>
        </Panel>
      </div>
    </div>
  );
}
