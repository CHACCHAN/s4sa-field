import type { RoomMode, RoomView, WsSignal } from "@s4sa-field/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  CheckRow,
  INPUT_CLASS,
  Notice,
  PageHeader,
  Section,
  Segmented,
} from "../components/ui";
import { ApiRequestError, api, type MatchResponse } from "../lib/api";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import { formatTeamLabel } from "./labels";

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
        setError(describeError(err, "対戦を開けませんでした。ページを読み込み直してください。"));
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

  const canStart =
    isHost && room.members.length >= 2 && room.members.every((m) => m.ready || m.isHost);

  const runAction = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(describeError(err, "操作できませんでした。もう一度お試しください。"));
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

  const myTeam: "A" | "B" = me?.teamId?.toUpperCase().endsWith("B") ? "B" : "A";
  const vacancies = Math.max(0, room.settings.maxPlayers - room.members.length);

  return (
    <>
      <PageHeader
        title="待合室"
        actions={
          <Button variant="quiet" disabled={busy} onClick={handleLeave}>
            部屋を出る
          </Button>
        }
      >
        {room.members.length < 2
          ? "合言葉を伝えて、参加者を待ちましょう。"
          : "全員の準備ができたら、主催者が対戦を始めます。"}
      </PageHeader>

      {wsStatus === "reconnecting" ? (
        <Notice className="mb-6">接続が切れました。つなぎ直しています…</Notice>
      ) : null}
      {error ? (
        <Notice tone="error" onDismiss={() => setError(null)} className="mb-6">
          {error}
        </Notice>
      ) : null}

      <div className="grid gap-x-14 lg:grid-cols-[1fr_20rem]">
        <Section
          title="参加者"
          aside={
            <span className="text-sm text-ink-soft">
              {room.members.length} / {room.settings.maxPlayers}人
            </span>
          }
        >
          <ul>
            {room.members.map((member) => (
              <li
                key={member.playerId}
                className="flex items-center justify-between gap-3 border-b border-rule py-3.5 first:pt-0"
              >
                <span className="min-w-0 truncate">
                  <span className="font-serif text-lg font-semibold">{member.displayName}</span>
                  <span className="ml-3 text-sm text-ink-faint">
                    {[
                      member.isHost ? "主催者" : null,
                      member.playerId === viewerId ? "あなた" : null,
                      isTeamMode && member.teamId ? formatTeamLabel(member.teamId) : null,
                    ]
                      .filter(Boolean)
                      .join("・")}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-sm ${member.ready ? "font-medium text-moss" : "text-ink-faint"}`}
                >
                  {member.ready ? "準備完了" : "準備中"}
                </span>
              </li>
            ))}
            {vacancies > 0 ? (
              <li className="py-3.5 text-sm text-ink-faint">あと{vacancies}人入れます</li>
            ) : null}
          </ul>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button
              variant={me?.ready || isHost ? "secondary" : "primary"}
              disabled={busy}
              onClick={handleToggleReady}
            >
              {me?.ready ? "準備を取り消す" : "準備完了にする"}
            </Button>
            {isHost ? (
              <Button variant="primary" disabled={busy || !canStart} onClick={handleStartMatch}>
                対戦をはじめる
              </Button>
            ) : null}
            {isHost && !canStart ? (
              <span className="text-sm text-ink-soft">
                {room.members.length < 2
                  ? "始めるには2人以上必要です。"
                  : "全員の準備を待っています。"}
              </span>
            ) : null}
          </div>
        </Section>

        <Section title="ルール">
          <div className="space-y-5">
            {isTeamMode && me ? (
              <div className="flex items-center justify-between gap-3 text-sm">
                自分のチーム
                <Segmented
                  label="自分のチーム"
                  size="sm"
                  value={myTeam}
                  disabled={busy}
                  options={[
                    { value: "A", label: "A" },
                    { value: "B", label: "B" },
                  ]}
                  onChange={handleSwitchTeam}
                />
              </div>
            ) : null}
            {isHost ? (
              <>
                <div className="flex items-center justify-between gap-3 text-sm">
                  対戦形式
                  <Segmented
                    label="対戦形式"
                    size="sm"
                    value={room.settings.mode}
                    disabled={busy}
                    options={[
                      { value: "ffa", label: "乱戦" },
                      { value: "team", label: "チーム戦" },
                    ]}
                    onChange={(mode) => handleUpdateSettings({ mode })}
                  />
                </div>
                <label className="flex items-center justify-between gap-3 text-sm">
                  定員
                  <select
                    disabled={busy}
                    value={room.settings.maxPlayers}
                    onChange={(e) =>
                      handleUpdateSettings({ maxPlayers: Number.parseInt(e.target.value, 10) })
                    }
                    className={`${INPUT_CLASS} !w-auto !py-1.5`}
                  >
                    {playerCountOptions.map((n) => (
                      <option key={n} value={n}>
                        {n}人
                      </option>
                    ))}
                  </select>
                </label>
                <CheckRow
                  checked={room.settings.allowExceptionCards}
                  disabled={busy}
                  onChange={(allowExceptionCards) => handleUpdateSettings({ allowExceptionCards })}
                  label="例外枠のカードを入れる"
                />
              </>
            ) : (
              <p className="text-sm leading-relaxed text-ink-soft">
                {isTeamMode ? "チーム戦" : "乱戦"}、定員{room.settings.maxPlayers}人、例外枠
                {room.settings.allowExceptionCards ? "あり" : "なし"}
              </p>
            )}
          </div>
        </Section>
      </div>
    </>
  );
}
