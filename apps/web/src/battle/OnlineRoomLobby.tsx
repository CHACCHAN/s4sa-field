import type { RoomView, WsSignal } from "@s4sa-field/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { Portrait } from "../components/Portrait";
import { Hero } from "../components/sheet";
import { Button, INPUT_CLASS, Notice, Segmented } from "../components/ui";
import { ApiRequestError, api, type MatchResponse } from "../lib/api";
import { describeError } from "../lib/errors";
import { useSignalSocket } from "../lib/ws";
import { formatTeamLabel } from "./labels";

export function OnlineRoomLobby({
  initialRoom,
  passphrase,
  viewerId,
  maxPlayersCap,
  heartbeatIntervalMs,
  onMatchStarted,
  onLeave,
}: {
  initialRoom: RoomView;
  passphrase: string;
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
      const latest = await api.getRoom(room.roomId);
      setRoom(latest);
      await launchMatchIfReady(latest);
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

  /** 部屋への操作を 1 つ送る。新しい部屋の様子が返ってきたら、それに合わせる。 */
  const runAction = async (action: () => Promise<RoomView>) => {
    setBusy(true);
    setError(null);
    try {
      const latest = await action();
      setRoom(latest);
      await launchMatchIfReady(latest);
    } catch (err) {
      setError(describeError(err, "操作できませんでした。もう一度お試しください。"));
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    // 抜けられなかったとしても、本人を部屋に閉じこめない
    await api.leaveRoom(room.roomId).catch(() => undefined);
    onLeave();
  };

  const playerCountOptions: number[] = [];
  for (let n = 2; n <= Math.max(2, Math.min(8, maxPlayersCap)); n++) {
    playerCountOptions.push(n);
  }

  const myTeam: "A" | "B" = me?.teamId?.toUpperCase().endsWith("B") ? "B" : "A";
  const vacancies = Math.max(0, room.settings.maxPlayers - room.members.length);

  const hint = isHost
    ? canStart
      ? null
      : room.members.length < 2
        ? "友だちが来るのを待っています。"
        : "全員の準備を待っています。"
    : me?.ready
      ? "主催者が始めるのを待っています。"
      : null;

  return (
    <Hero tone="plum" title={passphrase} lead="この合言葉を友だちに伝えてください。">
      {wsStatus === "reconnecting" ? (
        <Notice className="mb-6">接続が切れました。つなぎ直しています…</Notice>
      ) : null}
      {error ? (
        <Notice tone="error" onDismiss={() => setError(null)} className="mb-6">
          {error}
        </Notice>
      ) : null}

      <ul aria-label="集まった人" className="grid grid-cols-4 gap-3 sm:flex sm:flex-wrap sm:gap-7">
        {room.members.map((member) => (
          <li key={member.playerId} className="min-w-0 text-center sm:w-36">
            <Portrait
              name={member.displayName}
              className={`aspect-[3/4] outline-2 outline-offset-4 ${member.ready || member.isHost ? "outline-moss" : "outline-transparent"}`}
            />
            <span className="mt-3 block truncate font-serif text-base font-semibold sm:text-xl">
              {member.displayName}
            </span>
            <span className="block text-[13px] text-ink-soft sm:text-sm">
              {[
                member.isHost ? "主催者" : member.ready ? "準備完了" : "準備中",
                isTeamMode && member.teamId ? formatTeamLabel(member.teamId) : null,
              ]
                .filter(Boolean)
                .join("・")}
            </span>
          </li>
        ))}
        {Array.from({ length: vacancies }, (_, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: 空席は見分けのつかない同じもの
            key={`vacant-${i}`}
            className="text-center sm:w-36"
          >
            <span className="arch block aspect-[3/4] border-2 border-dashed border-rule" />
            <span className="mt-3 block text-[13px] text-ink-faint sm:text-sm">空席</span>
          </li>
        ))}
      </ul>

      {isTeamMode && me ? (
        <div className="mt-7 flex items-center gap-4">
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
            onChange={(teamId) => void runAction(() => api.updateRoom(room.roomId, { teamId }))}
          />
        </div>
      ) : null}

      <div className="mt-9 flex flex-wrap items-center gap-3">
        {isHost ? (
          <Button
            variant="primary"
            size="lg"
            disabled={busy || !canStart}
            onClick={() => void runAction(() => api.startRoomMatch(room.roomId))}
          >
            対戦をはじめる
          </Button>
        ) : (
          <Button
            variant={me?.ready ? "secondary" : "primary"}
            size="lg"
            disabled={busy}
            onClick={() => void runAction(() => api.toggleRoomReady(room.roomId, !me?.ready))}
          >
            {me?.ready ? "準備を取り消す" : "準備完了にする"}
          </Button>
        )}
        <Button variant="quiet" disabled={busy} onClick={() => void handleLeave()}>
          部屋を出る
        </Button>
        {hint ? <p className="w-full text-[15px] text-ink-soft">{hint}</p> : null}
      </div>

      {isHost ? (
        <details className="mt-6">
          <summary className="cursor-pointer text-[15px] text-ink-soft">くわしい設定</summary>
          <div className="mt-4 max-w-sm space-y-4">
            <div className="flex items-center justify-between gap-3">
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
                onChange={(mode) => void runAction(() => api.updateRoom(room.roomId, { mode }))}
              />
            </div>
            <label className="flex items-center justify-between gap-3">
              定員
              <select
                disabled={busy}
                value={room.settings.maxPlayers}
                onChange={(e) =>
                  void runAction(() =>
                    api.updateRoom(room.roomId, { maxPlayers: Number(e.target.value) }),
                  )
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
          </div>
        </details>
      ) : null}
    </Hero>
  );
}
