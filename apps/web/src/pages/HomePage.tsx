import type { BattleEvent, MaskedMatchView } from "@s4sa-field/shared";
import { useCallback, useState } from "react";
import wordmarkUrl from "../assets/brand/wordmark.webp";
import { HowToPlay } from "../battle/HowToPlay";
import { BattleArena } from "../battle/LazyBattleArena";
import { CardWall } from "../components/CardWall";
import { Stencil } from "../components/Stencil";
import { Button, Notice } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";

/** 入口。流れるカードの壁と、対戦を始めるための最小限だけを置く。 */
export function HomePage() {
  const { isAuthenticated, authBusy, loginAsGuest, publicConfig, navigate } = useApp();

  /** 相手にするコンピューターの数 */
  const [cpuCount, setCpuCount] = useState(1);
  const maxCpus = Math.min(8, publicConfig?.game.maxPlayers ?? 4) - 1;
  const [helpOpen, setHelpOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<{
    sessionKey: number;
    view: MaskedMatchView;
    events: BattleEvent[];
  } | null>(null);

  const handleStart = useCallback(async () => {
    if (starting || authBusy) return;
    setStarting(true);
    setError(null);
    try {
      if (!isAuthenticated && !(await loginAsGuest())) return;
      const res = await api.startPracticeMatch({ playerCount: cpuCount + 1 });
      setActiveMatch({ sessionKey: Date.now(), view: res.view, events: res.events });
    } catch (err) {
      setError(describeError(err, "対戦を始められませんでした。もう一度お試しください。"));
    } finally {
      setStarting(false);
    }
  }, [authBusy, cpuCount, isAuthenticated, loginAsGuest, starting]);

  if (activeMatch) {
    return (
      <BattleArena
        key={activeMatch.sessionKey}
        mode="practice"
        initialView={activeMatch.view}
        initialEvents={activeMatch.events}
        onRestart={() => void handleStart()}
        restarting={starting}
        restartError={error}
        onBackToSetup={() => {
          setActiveMatch(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <div className="relative isolate flex min-h-dvh flex-col justify-end overflow-hidden px-5 pt-24 pb-24 sm:px-12 md:pb-12 lg:justify-center lg:px-20 lg:py-24 short:justify-center short:pt-14 short:pb-18 md:short:py-12">
      <CardWall className="absolute -top-24 left-1/2 -z-20 -translate-x-1/2 rotate-[8deg] lg:left-[68%]" />
      {/* 手前の文字が読めるよう、下（広い画面では左）から暗くする */}
      <div className="absolute inset-0 -z-10 bg-linear-to-t from-paper from-45% to-transparent to-85% lg:bg-linear-to-r lg:from-25% lg:to-65% short:from-76%" />

      <div className="w-full max-w-md short:grid short:max-w-none short:grid-cols-2 short:items-center short:gap-8">
        <h1>
          <span className="sr-only">S4SA Field</span>
          <Stencil src={wordmarkUrl} className="aspect-[563/94] w-full" />
        </h1>

        <div className="mt-8 flex flex-col sm:mt-12 short:mt-0">
          <fieldset>
            <legend className="font-dot text-ink-soft">相手の数</legend>
            <div className="mt-3 flex gap-1.5 sm:gap-2">
              {Array.from({ length: maxCpus }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`CPU${n}人`}
                  aria-pressed={n === cpuCount}
                  onClick={() => setCpuCount(n)}
                  className={`min-w-0 flex-1 border py-2 font-dot leading-none transition-colors ${
                    n <= cpuCount
                      ? "border-ink bg-ink text-paper"
                      : "border-rule bg-paper/80 text-ink-soft hover:border-ink"
                  }`}
                >
                  <span className="block text-[11px]">CPU</span>
                  <span className="mt-1 block text-xl">{String(n).padStart(2, "0")}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {error ? (
            <Notice tone="error" className="mt-5">
              {error}
            </Notice>
          ) : null}
          <Button
            variant="primary"
            size="lg"
            className="mt-5 w-full"
            disabled={starting || authBusy}
            onClick={() => void handleStart()}
          >
            {starting ? "準備しています…" : "対戦をはじめる"}
          </Button>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button onClick={() => navigate("/online")}>友だちと対戦</Button>
            <Button onClick={() => setHelpOpen(true)}>遊び方</Button>
          </div>
        </div>
      </div>

      {helpOpen ? <HowToPlay onClose={() => setHelpOpen(false)} /> : null}
    </div>
  );
}
