import {
  type BattleEvent,
  type CardDefinition,
  type MaskedMatchView,
  OFFICIAL_CARDS,
} from "@s4sa-field/shared";
import { useCallback, useState } from "react";
import { HowToPlay } from "../battle/HowToPlay";
import { BattleArena } from "../battle/LazyBattleArena";
import { HandCard } from "../cards/HandCard";
import { Caduceus } from "../components/emblems";
import { DoorGrid, DoorTile, ScenePlate } from "../components/sheet";
import { TableBackdrop } from "../components/TableBackdrop";
import { Button, Notice } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";

/** 図鑑の入口に飾る 3 枚 */
const SHOWCASE = ["card_healing_rain", "card_spark", "card_eclipse_nova"].flatMap(
  (id): CardDefinition[] => OFFICIAL_CARDS.filter((card) => card.id === id),
);

export function HomePage() {
  const { isAuthenticated, authBusy, loginAsGuest, publicConfig } = useApp();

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
        onBackToSetup={() => setActiveMatch(null)}
      />
    );
  }

  return (
    <div className="space-y-3 sm:space-y-5">
      <section className="frame isolate relative overflow-hidden px-5 pt-8 pb-6 sm:px-12 sm:py-14 lg:py-20">
        <TableBackdrop className="opacity-25" />
        <Caduceus className="absolute top-7 right-4 -z-10 w-36 sm:top-12 sm:right-10 sm:w-60 lg:top-1/2 lg:right-[6%] lg:w-[34rem] lg:-translate-y-1/2" />

        <h1 className="font-serif text-[2.25rem] leading-[1.2] sm:text-6xl lg:text-7xl">
          札を引き、
          <br />
          相手を討つ。
        </h1>
        <p className="mt-6 text-ink-soft sm:text-lg">カードを出し合い、最後に残れば勝ちです。</p>

        <fieldset className="mt-8 sm:mt-12">
          <legend className="font-dot text-ink-soft">相手の数</legend>
          <div className="mt-3 flex max-w-md gap-1.5 sm:gap-2">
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
                    : "border-rule bg-paper/70 text-ink-soft hover:border-ink"
                }`}
              >
                <span className="block text-[11px]">CPU</span>
                <span className="mt-1 block text-xl">{String(n).padStart(2, "0")}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {error ? (
          <Notice tone="error" className="mt-5 max-w-md">
            {error}
          </Notice>
        ) : null}
        <div className="mt-5 flex max-w-md flex-wrap items-center gap-3 sm:mt-7">
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            disabled={starting || authBusy}
            onClick={() => void handleStart()}
          >
            {starting ? "準備しています…" : "対戦をはじめる"}
          </Button>
          <Button variant="quiet" onClick={() => setHelpOpen(true)}>
            遊び方
          </Button>
        </div>
      </section>

      <DoorGrid label="行き先">
        <DoorTile to="/online" title="友だちと" text="合言葉ひとつで集まって対戦">
          <ScenePlate name="online" className="h-full w-full" />
        </DoorTile>
        <DoorTile to="/tournaments" title="大会" text="順に戦い、いちばんを決める">
          <ScenePlate name="tournament" className="h-full w-full" />
        </DoorTile>
        <DoorTile to="/cards" title="図鑑" text="山札に入るカードをながめる">
          <span className="relative block h-full w-full">
            {SHOWCASE.map((card, i) => (
              <span
                key={card.id}
                className="absolute top-3 left-1/2 w-[44%] origin-bottom"
                style={{
                  transform: `translateX(calc(-50% + ${(i - 1) * 46}%)) translateY(${i === 1 ? 0 : 9}%) rotate(${(i - 1) * 9}deg)`,
                  zIndex: i === 1 ? 1 : 0,
                }}
              >
                <HandCard card={card} />
              </span>
            ))}
          </span>
        </DoorTile>
        <DoorTile to="/editor" title="工房" text="自分のカードを公式カードに">
          <ScenePlate name="workshop" className="h-full w-full" />
        </DoorTile>
      </DoorGrid>

      {helpOpen ? <HowToPlay onClose={() => setHelpOpen(false)} /> : null}
    </div>
  );
}
