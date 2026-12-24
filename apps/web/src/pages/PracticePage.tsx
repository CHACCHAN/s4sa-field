import type { BattleEvent, CpuProfile, MaskedMatchView } from "@s4sa-field/shared";
import { useCallback, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { HowToPlay } from "../battle/HowToPlay";
import { OpponentPlate } from "../components/emblems";
import { Button, CheckRow, Notice, Segmented } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { opponentArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";

const OPPONENTS: ReadonlyArray<{ id: CpuProfile; name: string; desc: string; ground: string }> = [
  {
    id: "balanced",
    name: "天秤の賢者",
    desc: "攻めと守りを等しく量る。はじめての相手に。",
    ground: "bg-elem-water",
  },
  {
    id: "aggressive",
    name: "焔の騎士",
    desc: "守りを捨て、武器と炎でひたすら攻める。",
    ground: "bg-elem-fire",
  },
  {
    id: "tactical",
    name: "霧の道化",
    desc: "状態異常と挑発、隠密でこちらを惑わせる。",
    ground: "bg-elem-dark",
  },
];

export function PracticePage() {
  const { publicConfig, isAuthenticated, authBusy, loginAsGuest } = useApp();

  const [cpuProfile, setCpuProfile] = useState<CpuProfile>("balanced");
  const [playerCount, setPlayerCount] = useState<2 | 4>(2);
  const [exceptionOverride, setExceptionOverride] = useState<boolean | null>(null);

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<{
    sessionKey: number;
    view: MaskedMatchView;
    events: BattleEvent[];
    turnDeadlineAt: string | null;
  } | null>(null);

  const game = publicConfig?.game;
  const allowExceptionCards = exceptionOverride ?? game?.allowExceptionCardsDefault ?? true;

  const handleStart = useCallback(async () => {
    if (starting || authBusy) return;
    setStarting(true);
    setError(null);
    try {
      if (!isAuthenticated && !(await loginAsGuest())) return;
      const res = await api.startPracticeMatch({
        playerCount,
        cpuProfile,
        allowExceptionCards,
      });
      setActiveMatch({
        sessionKey: Date.now(),
        view: res.view,
        events: res.events,
        turnDeadlineAt: res.turnDeadlineAt ?? null,
      });
    } catch (err) {
      setError(describeError(err, "対戦を始められませんでした。もう一度お試しください。"));
    } finally {
      setStarting(false);
    }
  }, [
    allowExceptionCards,
    authBusy,
    cpuProfile,
    isAuthenticated,
    loginAsGuest,
    playerCount,
    starting,
  ]);

  const [helpOpen, setHelpOpen] = useState(false);

  if (activeMatch) {
    return (
      <BattleArena
        key={activeMatch.sessionKey}
        mode="practice"
        initialView={activeMatch.view}
        initialEvents={activeMatch.events}
        initialTurnDeadlineAt={activeMatch.turnDeadlineAt}
        onRestart={() => void handleStart()}
        onBackToSetup={() => setActiveMatch(null)}
      />
    );
  }

  return (
    <div className="grid gap-x-14 gap-y-8 pt-4 sm:pt-10 lg:grid-cols-[5fr_7fr]">
      <header className="lg:col-start-1">
        <h1 className="font-serif text-[40px] leading-[1.2] font-medium sm:text-[56px]">
          札を引き、
          <br />
          相手を討つ。
        </h1>
        <p className="mt-5 max-w-md leading-relaxed text-ink-soft">
          カードを出し合い、先に相手のHPを0にすれば勝ちです。
        </p>
      </header>

      <fieldset
        aria-label="対戦相手"
        className="grid grid-cols-3 gap-3 sm:gap-5 lg:col-start-2 lg:row-span-2 lg:row-start-1"
      >
        {OPPONENTS.map((opponent) => {
          const selected = cpuProfile === opponent.id;
          const art = opponentArtUrl(opponent.id);
          return (
            <button
              key={opponent.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setCpuProfile(opponent.id)}
              className="group text-left"
            >
              <span
                className={`arch block aspect-[3/5] overflow-hidden text-vellum transition-[outline-color,opacity] outline-2 outline-offset-4 ${opponent.ground} ${
                  selected
                    ? "outline-clay"
                    : "opacity-75 outline-transparent group-hover:opacity-100"
                }`}
              >
                {art ? (
                  <img src={art} alt="" className="h-full w-full object-cover" />
                ) : (
                  <OpponentPlate profile={opponent.id} />
                )}
              </span>
              <span className="mt-4 block font-serif text-base font-semibold sm:text-xl">
                {opponent.name}
              </span>
              <span className="mt-1 hidden text-sm leading-relaxed text-ink-soft sm:block">
                {opponent.desc}
              </span>
            </button>
          );
        })}
      </fieldset>

      <div className="max-w-md space-y-6 lg:col-start-1">
        <p className="text-sm text-ink-soft sm:hidden">
          {OPPONENTS.find((o) => o.id === cpuProfile)?.desc}
        </p>
        {error ? <Notice tone="error">{error}</Notice> : null}

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="lg"
            disabled={starting || authBusy}
            onClick={() => void handleStart()}
          >
            {starting ? "準備しています…" : "対戦をはじめる"}
          </Button>
          <Button size="lg" variant="quiet" onClick={() => setHelpOpen(true)}>
            遊び方
          </Button>
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-ink-soft">くわしい設定</summary>
          <div className="mt-4 space-y-5">
            <Segmented
              label="対戦人数"
              value={playerCount}
              options={[
                { value: 2, label: "1対1" },
                { value: 4, label: "4人で乱戦" },
              ]}
              onChange={setPlayerCount}
            />
            <CheckRow
              checked={allowExceptionCards}
              onChange={setExceptionOverride}
              label="例外枠のカードを入れる"
              hint="めったに引けず、決まれば一撃で勝負がつくカードです。"
            />
          </div>
        </details>
        {helpOpen ? <HowToPlay onClose={() => setHelpOpen(false)} /> : null}
      </div>
    </div>
  );
}
