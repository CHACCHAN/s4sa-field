import type { RoomMode, RoomView, WsSignal } from "@s4sa-field/shared";
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Crown,
  LogOut,
  Play,
  Radio,
  Settings2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Panel, StatusBadge } from "../components/StatusBadge";
import { ApiRequestError, api, type MatchResponse } from "../lib/api";
import { useSignalSocket } from "../lib/ws";

export function OnlineRoomLobby({
  initialRoom,
  viewerId,
  maxPlayersCap,
  heartbeatIntervalMs,
  onMatchStarted,
  onLeave,
}: {
  initialRoom: RoomView;
  viewerId: string;
  maxPlayersCap: number;
  heartbeatIntervalMs?: number;
  onMatchStarted: (match: MatchResponse, room: RoomView) => void;
  onLeave: () => void;
}) {
  const [room, setRoom] = useState<RoomView>(initialRoom);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const versionRef = useRef(initialRoom.version);
  const matchLaunchedRef = useRef(false);
  const onMatchStartedRef = useRef(onMatchStarted);
  onMatchStartedRef.current = onMatchStarted;

  versionRef.current = room.version;

  const launchMatchIfReady = useCallback(async (nextRoom: RoomView) => {
    if (nextRoom.status === "playing" && nextRoom.matchId && !matchLaunchedRef.current) {
      matchLaunchedRef.current = true;
      try {
        const match = await api.getMatchState(nextRoom.matchId, 0);
        onMatchStartedRef.current(match, nextRoom);
      } catch (err) {
        matchLaunchedRef.current = false;
        if (err instanceof ApiRequestError) {
          setError(`${err.message} (${err.code})`);
        }
      }
    }
  }, []);

  const syncRoom = useCallback(async () => {
    try {
      const res = await api.getRoom(room.roomId);
      setRoom(res.room);
      versionRef.current = res.room.version;
      await launchMatchIfReady(res.room);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        onLeave();
      }
    }
  }, [launchMatchIfReady, onLeave, room.roomId]);

  useEffect(() => {
    void launchMatchIfReady(initialRoom);
  }, [initialRoom, launchMatchIfReady]);

  const handleSignal = useCallback(
    (signal: WsSignal) => {
      if (signal.type !== "room.updated" || signal.roomId !== room.roomId) {
        return;
      }
      if (signal.version <= versionRef.current && signal.status !== "playing") {
        return;
      }
      void syncRoom();
    },
    [room.roomId, syncRoom],
  );

  const wsStatus = useSignalSocket(`/ws/rooms/${room.roomId}`, {
    enabled: room.status !== "closed",
    heartbeatIntervalMs,
    onSignal: handleSignal,
    onReconnectSync: () => {
      void syncRoom();
    },
  });

  const me = room.members.find((m) => m.playerId === viewerId);
  const isHost = room.hostPlayerId === viewerId || Boolean(me?.isHost);
  const isTeamMode = room.settings.mode === "team";

  const readyCount = room.members.filter((m) => m.ready).length;
  const canStart =
    isHost && room.members.length >= 2 && room.members.every((m) => m.ready || m.isHost);

  const runAction = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(`${err.message} (${err.code})`);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("ルーム操作に失敗しました");
      }
    } finally {
      setBusy(false);
    }
  }, []);

  const handleToggleReady = () => {
    void runAction(async () => {
      const res = await api.toggleRoomReady(room.roomId, !(me?.ready ?? false));
      setRoom(res.room);
      versionRef.current = res.room.version;
    });
  };

  const handleSwitchTeam = (teamId: "A" | "B") => {
    void runAction(async () => {
      const res = await api.updateRoom(room.roomId, { teamId });
      setRoom(res.room);
      versionRef.current = res.room.version;
    });
  };

  const handleUpdateSettings = (
    patch: Partial<{
      mode: RoomMode;
      maxPlayers: number;
      allowExceptionCards: boolean;
    }>,
  ) => {
    void runAction(async () => {
      const res = await api.updateRoom(room.roomId, patch);
      setRoom(res.room);
      versionRef.current = res.room.version;
    });
  };

  const handleStartMatch = () => {
    void runAction(async () => {
      const res = await api.startRoomMatch(room.roomId);
      setRoom(res.room);
      versionRef.current = res.room.version;
      matchLaunchedRef.current = true;
      onMatchStarted(res.match, res.room);
    });
  };

  const handleLeave = () => {
    void runAction(async () => {
      await api.leaveRoom(room.roomId);
      onLeave();
    });
  };

  const playerCountOptions: number[] = [];
  for (let n = 2; n <= Math.max(2, Math.min(8, maxPlayersCap)); n++) {
    playerCountOptions.push(n);
  }

  return (
    <div className="space-y-4">
      <Panel highlight className="tactical-grid p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="cyan">
                {isTeamMode ? "チーム戦" : "バトルロイヤル (FFA)"}
              </StatusBadge>
              <StatusBadge tone={room.settings.allowExceptionCards ? "violet" : "slate"}>
                例外枠: {room.settings.allowExceptionCards ? "許可" : "無効"}
              </StatusBadge>
              <StatusBadge
                tone={
                  wsStatus === "open" ? "emerald" : wsStatus === "reconnecting" ? "amber" : "slate"
                }
              >
                <Radio className="h-3 w-3" />
                <span>{wsStatus === "open" ? "WS 接続中" : wsStatus}</span>
              </StatusBadge>
            </div>
            <h2 className="text-xl font-bold text-slate-50">
              待機ロビー（{room.members.length}/{room.settings.maxPlayers} 人）
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              Room ID: {room.roomId} • v{room.version} • Ready {readyCount}/{room.members.length}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {isHost ? (
              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50"
              >
                <Settings2 className="h-4 w-4" />
                <span>ルール設定</span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={handleLeave}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              <span>退室</span>
            </button>
          </div>
        </div>
      </Panel>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Host Settings Panel */}
      {isHost && settingsOpen ? (
        <Panel className="p-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-300">対戦モード</p>
              <div className="flex overflow-hidden rounded-lg border border-slate-700 bg-[#0b0f17]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpdateSettings({ mode: "ffa" })}
                  className={`flex-1 py-2 text-xs font-semibold transition ${
                    room.settings.mode === "ffa"
                      ? "bg-amber-500 text-slate-950"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  FFA
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpdateSettings({ mode: "team" })}
                  className={`flex-1 py-2 text-xs font-semibold transition ${
                    room.settings.mode === "team"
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
                htmlFor="lobby-max-players"
                className="mb-1.5 block text-xs font-semibold text-slate-300"
              >
                最大人数
              </label>
              <select
                id="lobby-max-players"
                disabled={busy}
                value={room.settings.maxPlayers}
                onChange={(e) =>
                  handleUpdateSettings({
                    maxPlayers: Number.parseInt(e.target.value, 10),
                  })
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              >
                {playerCountOptions.map((n) => (
                  <option key={n} value={n}>
                    {n} 人
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#141b28]/70 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-200">例外枠カード許可</span>
              <input
                type="checkbox"
                disabled={busy}
                checked={room.settings.allowExceptionCards}
                onChange={(e) => handleUpdateSettings({ allowExceptionCards: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
            </label>
          </div>
        </Panel>
      ) : null}

      {/* Members List */}
      <Panel className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <Users className="h-4.5 w-4.5 text-amber-300" />
            <span>参加メンバー</span>
          </div>
          {isTeamMode && me ? (
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-400">自分のチーム:</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSwitchTeam("A")}
                className={`rounded-lg border px-2.5 py-1 font-bold transition ${
                  me.teamId === "A" || me.teamId === "teamA"
                    ? "border-sky-400 bg-sky-500/25 text-sky-100"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:border-sky-400/50"
                }`}
              >
                Team A
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSwitchTeam("B")}
                className={`rounded-lg border px-2.5 py-1 font-bold transition ${
                  me.teamId === "B" || me.teamId === "teamB"
                    ? "border-rose-400 bg-rose-500/25 text-rose-100"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:border-rose-400/50"
                }`}
              >
                Team B
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {room.members.map((member) => (
            <div
              key={member.playerId}
              className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
                member.playerId === viewerId
                  ? "border-amber-400/40 bg-amber-500/10"
                  : "border-slate-800 bg-[#141b28]/75"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {member.isHost ? <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" /> : null}
                  <span className="truncate text-xs font-bold text-slate-100">
                    {member.displayName}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                  <StatusBadge tone={member.kind === "registered" ? "amber" : "cyan"}>
                    {member.kind === "registered" ? "登録済" : "ゲスト"}
                  </StatusBadge>
                  {isTeamMode && member.teamId ? (
                    <StatusBadge
                      tone={member.teamId === "A" || member.teamId === "teamA" ? "cyan" : "rose"}
                    >
                      {member.teamId === "A" || member.teamId === "teamA" ? "Team A" : "Team B"}
                    </StatusBadge>
                  ) : null}
                </div>
              </div>

              <div className="shrink-0">
                {member.ready ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    準備OK
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Circle className="h-4 w-4" />
                    待機中
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Lobby Footer Controls */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleReady}
            className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold transition disabled:opacity-50 ${
              me?.ready
                ? "border border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                : "bg-sky-500 text-slate-950 hover:bg-sky-400"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{me?.ready ? "準備完了を解除" : "準備完了にする"}</span>
          </button>

          {isHost ? (
            <button
              type="button"
              disabled={busy || !canStart}
              onClick={handleStartMatch}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {room.members.length < 2
                  ? "あと 1 人以上必要"
                  : !canStart
                    ? "全員の準備完了を待機中"
                    : "対戦開始"}
              </span>
            </button>
          ) : (
            <span className="text-xs text-slate-400">ホストの対戦開始を待機しています...</span>
          )}
        </div>
      </Panel>
    </div>
  );
}
