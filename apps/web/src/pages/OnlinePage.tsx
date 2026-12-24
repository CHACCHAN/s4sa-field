import type { RoomMode, RoomView } from "@s4sa-field/shared";
import { type FormEvent, useCallback, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { OnlineRoomLobby } from "../battle/OnlineRoomLobby";
import { SceneArt } from "../components/emblems";
import {
  Button,
  CheckRow,
  Field,
  INPUT_CLASS,
  Notice,
  PageHeader,
  Segmented,
} from "../components/ui";
import { useApp } from "../context/AppContext";
import { api, type MatchResponse } from "../lib/api";
import { sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";

export function OnlinePage() {
  const { publicConfig, user, isAuthenticated, authBusy, loginAsGuest } = useApp();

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
        if (!(await ensureSession())) return;
        const res = await api.createRoom({
          passphrase: trimmed,
          mode: roomMode,
          maxPlayers,
          allowExceptionCards: allowExceptions,
        });
        setActiveRoom(res.room);
      } catch (err) {
        setError(describeError(err, "部屋をつくれませんでした。もう一度お試しください。"));
      } finally {
        setBusy(false);
      }
    })();
  };

  const handleJoinRoom = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = joinPassphrase.trim();
    if (!trimmed) {
      setError("合言葉を入力してください。");
      return;
    }
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        if (!(await ensureSession())) return;
        const res = await api.joinRoom({ passphrase: trimmed });
        setActiveRoom(res.room);
      } catch (err) {
        setError(describeError(err, "部屋に入れませんでした。もう一度お試しください。"));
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
    <>
      <PageHeader title="合言葉で集まる">
        ひとりが部屋をつくり、合言葉を友だちに伝えてください。登録なしで参加できます。
      </PageHeader>

      {error ? (
        <Notice tone="error" onDismiss={() => setError(null)} className="mb-6">
          {error}
        </Notice>
      ) : null}

      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[1fr_1fr_16rem]">
        <form onSubmit={handleJoinRoom} className="space-y-5 border-t border-ink/80 pt-5">
          <h2 className="font-serif text-2xl font-medium">部屋に入る</h2>
          <Field label="合言葉" htmlFor="join-passphrase">
            <input
              id="join-passphrase"
              type="text"
              autoComplete="off"
              value={joinPassphrase}
              onChange={(e) => setJoinPassphrase(e.target.value)}
              placeholder="友だちから聞いた合言葉"
              className={INPUT_CLASS}
            />
          </Field>
          <Button type="submit" variant="primary" disabled={busy || authBusy}>
            入る
          </Button>
        </form>

        <form onSubmit={handleCreateRoom} className="space-y-5 border-t border-ink/80 pt-5">
          <h2 className="font-serif text-2xl font-medium">部屋をつくる</h2>
          <Field label="合言葉" htmlFor="create-passphrase" hint="2〜64文字">
            <input
              id="create-passphrase"
              type="text"
              autoComplete="off"
              value={createPassphrase}
              onChange={(e) => setCreatePassphrase(e.target.value)}
              placeholder="例: 金曜の夜会"
              className={INPUT_CLASS}
            />
          </Field>
          <div className="flex flex-wrap items-end gap-4">
            <Segmented
              label="対戦形式"
              value={roomMode}
              options={[
                { value: "ffa", label: "乱戦" },
                { value: "team", label: "チーム戦" },
              ]}
              onChange={setRoomMode}
            />
            <label className="flex items-center gap-2 text-sm">
              定員
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayersOverride(Number.parseInt(e.target.value, 10))}
                className={`${INPUT_CLASS} !w-auto`}
              >
                {playerCountOptions.map((n) => (
                  <option key={n} value={n}>
                    {n}人
                  </option>
                ))}
              </select>
            </label>
          </div>
          <CheckRow
            checked={allowExceptions}
            onChange={setAllowExceptionsOverride}
            label="例外枠のカードを入れる"
          />
          <Button type="submit" disabled={busy || authBusy}>
            部屋をつくる
          </Button>
        </form>

        <SceneArt
          src={sceneArtUrl("online")}
          className="arch hidden aspect-[3/5] self-start lg:block"
        />
      </div>
    </>
  );
}
