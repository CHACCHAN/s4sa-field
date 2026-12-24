import type { RoomView } from "@s4sa-field/shared";
import { type FormEvent, useCallback, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { OnlineRoomLobby } from "../battle/OnlineRoomLobby";
import { SceneArt } from "../components/emblems";
import { Button, Field, INPUT_CLASS, Notice, PageHeader } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api, type MatchResponse } from "../lib/api";
import { sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";

export function OnlinePage() {
  const { publicConfig, user, isAuthenticated, authBusy, loginAsGuest } = useApp();

  const [passphrase, setPassphrase] = useState("");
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

  const ensureSession = useCallback(async (): Promise<boolean> => {
    if (isAuthenticated) return true;
    return loginAsGuest();
  }, [isAuthenticated, loginAsGuest]);

  const enterRoom = (open: (passphrase: string) => Promise<{ room: RoomView }>, failed: string) => {
    const trimmed = passphrase.trim();
    if (!trimmed) {
      setError("合言葉を入力してください。");
      return;
    }
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        if (!(await ensureSession())) return;
        const res = await open(trimmed);
        setActiveRoom(res.room);
      } catch (err) {
        setError(describeError(err, failed));
      } finally {
        setBusy(false);
      }
    })();
  };

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    enterRoom(
      (word) => api.joinRoom({ passphrase: word }),
      "部屋に入れませんでした。もう一度お試しください。",
    );
  };

  // 形式や定員は、つくったあとに待合室で変えられる
  const handleCreate = () =>
    enterRoom(
      (word) =>
        api.createRoom({
          passphrase: word,
          mode: "ffa",
          maxPlayers: Math.min(4, maxPlayersCap),
          allowExceptionCards: game?.allowExceptionCardsDefault ?? true,
        }),
      "部屋をつくれませんでした。もう一度お試しください。",
    );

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
        passphrase={passphrase.trim()}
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

  return (
    <div className="grid items-center gap-x-14 lg:grid-cols-[1fr_18rem]">
      <div className="max-w-md">
        <PageHeader title="友だちと遊ぶ">
          同じ合言葉を入れた人どうしが集まります。登録はいりません。
        </PageHeader>

        {error ? (
          <Notice tone="error" onDismiss={() => setError(null)} className="mb-6">
            {error}
          </Notice>
        ) : null}

        <form onSubmit={handleJoin} className="space-y-6">
          <Field label="合言葉" htmlFor="passphrase">
            <input
              id="passphrase"
              type="text"
              autoComplete="off"
              maxLength={64}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="例: 金曜の夜会"
              className={`${INPUT_CLASS} !py-3 !text-lg`}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" disabled={busy || authBusy} onClick={handleCreate}>
              部屋をつくる
            </Button>
            <Button type="submit" size="lg" variant="primary" disabled={busy || authBusy}>
              部屋に入る
            </Button>
          </div>
        </form>
      </div>

      <SceneArt src={sceneArtUrl("online")} className="arch mt-8 hidden aspect-[3/5] lg:block" />
    </div>
  );
}
