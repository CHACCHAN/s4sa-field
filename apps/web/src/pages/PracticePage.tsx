import type { BattleEvent, CardSummary, CpuProfile, MaskedMatchView } from "@s4sa-field/shared";
import { useCallback, useEffect, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { GameCard } from "../cards/GameCard";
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
  const { publicConfig, isAuthenticated, isRegistered, authBusy, loginAsGuest, navigate } =
    useApp();

  const [cpuProfile, setCpuProfile] = useState<CpuProfile>("balanced");
  const [playerCount, setPlayerCount] = useState<2 | 4>(2);
  const [exceptionOverride, setExceptionOverride] = useState<boolean | null>(null);
  const [useCustom, setUseCustom] = useState(false);

  const [customCards, setCustomCards] = useState<CardSummary[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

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
  const bringCustom = useCustom && isRegistered;

  useEffect(() => {
    if (!bringCustom) return;
    let cancelled = false;
    void api
      .getCards()
      .then((res) => {
        if (cancelled) return;
        const list = res.customCards ?? [];
        setCustomCards(list);
        setSelectedIds(list.slice(0, 20).map((c) => c.id));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCustomCards([]);
        setError(describeError(err, "自作カードを読み込めませんでした。"));
      });
    return () => {
      cancelled = true;
    };
  }, [bringCustom]);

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
        ...(bringCustom && selectedIds.length > 0 ? { customCardIds: selectedIds } : {}),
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
    bringCustom,
    cpuProfile,
    isAuthenticated,
    loginAsGuest,
    playerCount,
    selectedIds,
    starting,
  ]);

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
          カードを1枚ずつ出し合い、先に相手のHPを0にすれば勝ちです。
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

        <div>
          <Button
            variant="primary"
            size="lg"
            disabled={starting || authBusy}
            onClick={() => void handleStart()}
          >
            {starting ? "準備しています…" : "対戦をはじめる"}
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
              hint="めったに引けず、決まれば一撃で勝負がつく3枚です。"
            />
            {isRegistered ? (
              <CheckRow
                checked={useCustom}
                onChange={setUseCustom}
                label="自作カードを混ぜる"
                hint="工房で保存したカードが山札に加わります。"
              />
            ) : null}
          </div>
        </details>
      </div>

      {bringCustom && customCards ? (
        <section className="border-t border-ink/80 pt-5 lg:col-span-2">
          <h2 className="font-serif text-2xl font-medium">混ぜる自作カード</h2>
          {customCards.length === 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-ink-soft">
              保存した自作カードがまだありません。
              <Button size="sm" onClick={() => navigate("/editor")}>
                工房でつくる
              </Button>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {customCards.map((card) => (
                <GameCard
                  key={card.id}
                  card={card}
                  selected={selectedIds.includes(card.id)}
                  onClick={() =>
                    setSelectedIds((prev) =>
                      prev.includes(card.id)
                        ? prev.filter((id) => id !== card.id)
                        : [...prev, card.id].slice(-20),
                    )
                  }
                />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
