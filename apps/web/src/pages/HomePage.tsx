import {
  type BattleEvent,
  type CardDefinition,
  CPU_CHARACTERS,
  CPU_PROFILES,
  type CpuProfile,
  cpuLineup,
  type MaskedMatchView,
  OFFICIAL_CARDS,
} from "@s4sa-field/shared";
import { useCallback, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { HowToPlay } from "../battle/HowToPlay";
import { HandCard } from "../cards/HandCard";
import { CelestialChart } from "../components/emblems";
import { Portrait } from "../components/Portrait";
import { ArchScene, DoorTile, sheetClass } from "../components/sheet";
import { Button, Notice, Segmented } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";

/** 図鑑の入口に飾る 3 枚 */
const SHOWCASE = ["card_healing_rain", "card_fire_blade", "card_eclipse_nova"].flatMap(
  (id): CardDefinition[] => OFFICIAL_CARDS.filter((card) => card.id === id),
);

export function HomePage() {
  const { isAuthenticated, authBusy, loginAsGuest } = useApp();

  const [cpuProfile, setCpuProfile] = useState<CpuProfile>("balanced");
  const [playerCount, setPlayerCount] = useState<2 | 4>(2);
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
      const res = await api.startPracticeMatch({ playerCount, cpuProfile });
      setActiveMatch({ sessionKey: Date.now(), view: res.view, events: res.events });
    } catch (err) {
      setError(describeError(err, "対戦を始められませんでした。もう一度お試しください。"));
    } finally {
      setStarting(false);
    }
  }, [authBusy, cpuProfile, isAuthenticated, loginAsGuest, playerCount, starting]);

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

  const joining = cpuLineup(cpuProfile, playerCount - 1);
  const table = sceneArtUrl("table");

  return (
    <div className="space-y-3 sm:space-y-5">
      <section
        className={`${sheetClass("night")} grid gap-x-12 gap-y-6 px-5 pt-7 pb-6 sm:px-12 sm:py-12 lg:grid-cols-[1fr_1.15fr] lg:grid-rows-[1fr_auto] lg:py-16`}
      >
        {table ? (
          <img
            src={table}
            alt=""
            className="candle absolute inset-0 -z-10 h-full w-full object-cover opacity-35"
          />
        ) : (
          <CelestialChart className="absolute top-1/2 left-1/2 -z-10 w-[60rem] max-w-none -translate-x-1/2 -translate-y-1/2 text-vellum/20" />
        )}

        <header className="lg:self-end">
          <h1 className="font-serif text-[2.25rem] leading-[1.2] font-medium sm:text-6xl lg:text-7xl">
            札を引き、
            <br />
            相手を討つ。
          </h1>
          <p className="mt-6 hidden max-w-md text-lg leading-relaxed text-ink-soft sm:block">
            カードを出し合い、先に相手のHPを0にすれば勝ちです。
          </p>
        </header>

        <fieldset
          aria-label="対戦相手"
          className="grid grid-cols-3 items-end gap-3 sm:gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          {CPU_PROFILES.map((profile) => {
            const { name, description } = CPU_CHARACTERS[profile];
            const selected = cpuProfile === profile;
            const joins = joining.includes(profile);
            return (
              <button
                key={profile}
                type="button"
                aria-pressed={selected}
                aria-label={`${name}。${description}`}
                onClick={() => setCpuProfile(profile)}
                className="group text-center"
              >
                <Portrait
                  name={name}
                  cpuProfile={profile}
                  className={`aspect-[3/5] outline-2 outline-offset-4 transition-[outline-color,filter] duration-300 ${
                    selected ? "outline-clay" : "outline-transparent"
                  } ${joins ? "" : "brightness-[0.45] group-hover:brightness-75"}`}
                />
                <span
                  className={`mt-3.5 block font-serif text-base font-semibold sm:text-2xl ${joins ? "" : "text-ink-faint"}`}
                >
                  {name}
                </span>
              </button>
            );
          })}
        </fieldset>

        <div className="space-y-4 lg:col-start-1">
          <p className="max-w-md text-[15px] text-ink-soft max-sm:text-center">
            {playerCount === 2
              ? CPU_CHARACTERS[cpuProfile].description
              : "三人とあなたの、四つどもえ。最後の一人が勝ちです。"}
          </p>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              className="flex-1 sm:flex-none"
              disabled={starting || authBusy}
              onClick={() => void handleStart()}
            >
              {starting ? "準備しています…" : "対戦をはじめる"}
            </Button>
            <Segmented
              label="対戦人数"
              value={playerCount}
              options={[
                { value: 2, label: "1対1" },
                { value: 4, label: "4人" },
              ]}
              onChange={setPlayerCount}
            />
            <Button variant="quiet" className="max-sm:w-full" onClick={() => setHelpOpen(true)}>
              遊び方
            </Button>
          </div>
        </div>
      </section>

      <nav aria-label="行き先" className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        <DoorTile tone="plum" to="/online" title="友だちと" text="合言葉ひとつで集まって対戦">
          <ArchScene name="online" className="h-full w-[78%]" />
        </DoorTile>
        <DoorTile tone="ochre" to="/tournaments" title="大会" text="順に戦い、いちばんを決める">
          <ArchScene name="tournament" className="h-full w-[78%]" />
        </DoorTile>
        <DoorTile tone="sage" to="/cards" title="図鑑" text="山札に入るカードをながめる">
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
        <DoorTile tone="clay" to="/editor" title="工房" text="自分のカードを公式カードに">
          <ArchScene name="workshop" className="h-full w-[78%]" />
        </DoorTile>
      </nav>

      {helpOpen ? <HowToPlay onClose={() => setHelpOpen(false)} /> : null}
    </div>
  );
}
