import type { BattleEvent, CardSummary, CpuProfile, MaskedMatchView } from "@s4sa-field/shared";
import {
  AlertCircle,
  Bot,
  Coins,
  Cpu,
  Layers,
  Shield,
  Sparkles,
  Swords,
  Timer,
  UserRound,
  Users,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BattleArena } from "../battle/BattleArena";
import { ELEMENT_META } from "../battle/labels";
import { formatPercent, Panel, StatTile, StatusBadge } from "../components/StatusBadge";
import { useApp } from "../context/AppContext";
import { ApiRequestError, api } from "../lib/api";

const CPU_PROFILES: ReadonlyArray<{ id: CpuProfile; name: string; desc: string }> = [
  { id: "balanced", name: "標準 CPU", desc: "公式デッキ均衡型・基本戦術" },
  { id: "aggressive", name: "攻撃特化 CPU", desc: "武器・火力奇跡を優先選択" },
  { id: "tactical", name: "トリッキー CPU", desc: "状態異常・挑発/隠密を併用" },
];

export function PracticePage() {
  const {
    publicConfig,
    configLoading,
    user,
    isAuthenticated,
    isRegistered,
    authBusy,
    loginAsGuest,
    loginWithAuthentik,
    loginAsDevUser,
    navigate,
  } = useApp();

  const [cpuProfile, setCpuProfile] = useState<CpuProfile>("balanced");
  const [playerCount, setPlayerCount] = useState<2 | 4>(2);
  const [allowExceptionOverride, setAllowExceptionOverride] = useState<boolean | null>(null);
  const [deckMode, setDeckMode] = useState<"official" | "custom">("official");

  const [customCards, setCustomCards] = useState<CardSummary[]>([]);
  const [customCardsLoading, setCustomCardsLoading] = useState(false);
  const [selectedCustomCardIds, setSelectedCustomCardIds] = useState<string[]>([]);

  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<{
    sessionKey: number;
    view: MaskedMatchView;
    events: BattleEvent[];
    turnDeadlineAt: string | null;
  } | null>(null);

  const game = publicConfig?.game;
  const balance = publicConfig?.balance;
  const allowExceptionCards = allowExceptionOverride ?? game?.allowExceptionCardsDefault ?? true;

  useEffect(() => {
    if (!isRegistered || deckMode !== "custom") return;
    let cancelled = false;
    setCustomCardsLoading(true);
    void (async () => {
      try {
        const res = await api.getCards();
        if (!cancelled) {
          const list = Array.isArray(res.customCards) ? res.customCards : [];
          setCustomCards(list);
          setSelectedCustomCardIds((prev) =>
            prev.length > 0
              ? prev.filter((id) => list.some((c) => c.id === id))
              : list.map((c) => c.id),
          );
        }
      } catch {
        if (!cancelled) {
          setCustomCards([]);
        }
      } finally {
        if (!cancelled) {
          setCustomCardsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deckMode, isRegistered]);

  const toggleCustomCard = (cardId: string) => {
    setSelectedCustomCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  };

  const handleStartMatch = useCallback(async () => {
    if (starting || authBusy) return;
    setStarting(true);
    setStartError(null);
    try {
      if (!isAuthenticated) {
        const ok = await loginAsGuest();
        if (!ok) {
          setStartError("ゲストセッションの開始に失敗しました。");
          return;
        }
      }
      const res = await api.startPracticeMatch({
        playerCount,
        cpuProfile,
        allowExceptionCards,
        ...(deckMode === "custom" && selectedCustomCardIds.length > 0
          ? { customCardIds: selectedCustomCardIds }
          : {}),
      });
      setActiveMatch({
        sessionKey: Date.now(),
        view: res.view,
        events: res.events,
        turnDeadlineAt: res.turnDeadlineAt ?? null,
      });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setStartError(`${err.message} (${err.code})`);
      } else if (err instanceof Error) {
        setStartError(err.message);
      } else {
        setStartError("対戦の開始に失敗しました。");
      }
    } finally {
      setStarting(false);
    }
  }, [
    allowExceptionCards,
    authBusy,
    cpuProfile,
    deckMode,
    isAuthenticated,
    loginAsGuest,
    playerCount,
    selectedCustomCardIds,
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
        onRestart={() => void handleStartMatch()}
        onBackToSetup={() => setActiveMatch(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <Panel highlight className="tactical-grid relative overflow-hidden p-5 sm:p-7">
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="emerald">Phase 2 プレイ可能</StatusBadge>
              <StatusBadge tone="cyan">ゲスト参加可</StatusBadge>
              {game ? (
                <StatusBadge tone={game.allowExceptionCardsDefault ? "violet" : "slate"}>
                  例外枠既定: {game.allowExceptionCardsDefault ? "許可" : "無効"}
                </StatusBadge>
              ) : null}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
              練習アリーナ（CPU 対戦）
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              公式カード・状態異常プラグインと決定論バトルエンジンで CPU 対戦を行います。
              初期ステータスおよびバランス上限はすべてサーバー公開設定（
              <code className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-xs text-amber-200">
                /api/config/public
              </code>
              ）から動的に読み込まれます。
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
            {!isAuthenticated ? (
              <>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void loginAsGuest()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserRound className="h-4 w-4" />
                  <span>{authBusy ? "開始中..." : "ゲストとしてすぐ開始"}</span>
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => loginWithAuthentik("/practice")}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-50"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>Authentik ログイン</span>
                  </button>
                  {publicConfig?.auth.devMockEnabled ? (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void loginAsDevUser()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
                    >
                      <span>Dev</span>
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 px-4 py-3 text-xs">
                <div className="font-semibold text-emerald-300">セッション接続済み</div>
                <div className="mt-1 text-slate-200">
                  {user?.displayName}（{isRegistered ? "Authentik 登録" : "ゲスト"}）
                </div>
              </div>
            )}
          </div>
        </div>
      </Panel>

      {/* Server-Driven Game Defaults */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold tracking-wide text-slate-200">
            サーバー既定ゲームルール（ライブ取得）
          </h3>
          <span className="font-mono text-[11px] text-slate-500">GET /api/config/public</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatTile
            label="初期 HP"
            value={game?.defaultHp}
            sublabel={game ? `システム上限: ${game.maxHpCap}` : "取得中..."}
            tone="rose"
            loading={configLoading}
            icon={<Shield className="h-4 w-4 text-rose-400" />}
          />
          <StatTile
            label="初期 MP"
            value={game?.defaultMp}
            sublabel={game ? `システム上限: ${game.maxMpCap}` : "取得中..."}
            tone="cyan"
            loading={configLoading}
            icon={<Zap className="h-4 w-4 text-sky-400" />}
          />
          <StatTile
            label="初期所持金 (¥)"
            value={game !== undefined ? `¥${game.defaultGold}` : undefined}
            sublabel="売買・取引・コスト用"
            tone="amber"
            loading={configLoading}
            icon={<Coins className="h-4 w-4 text-amber-400" />}
          />
          <StatTile
            label="初期手札枚数"
            value={game?.initialHandSize}
            sublabel={game ? `手札上限: ${game.maxHandSize} 枚` : "取得中..."}
            tone="emerald"
            loading={configLoading}
            icon={<Layers className="h-4 w-4 text-emerald-400" />}
          />
          <StatTile
            label="例外枠カード既定"
            value={
              game !== undefined ? (game.allowExceptionCardsDefault ? "許可" : "無効") : undefined
            }
            sublabel={
              balance ? `最大発動率: ${formatPercent(balance.exceptionMaxProcRate)}` : "取得中..."
            }
            tone="slate"
            loading={configLoading}
            icon={<Sparkles className="h-4 w-4 text-amber-300" />}
          />
        </div>
      </div>

      {/* CPU Match Setup + Engine Guardrails */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
                <Bot className="h-4.5 w-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-100">CPU 対戦セットアップ</h3>
                <p className="text-xs text-slate-400">
                  対戦形式・CPU 強さ・例外枠・自作カードを選択してすぐ開始
                </p>
              </div>
            </div>
            <StatusBadge tone="emerald">Live</StatusBadge>
          </div>

          <div className="space-y-4">
            {/* Match Format */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-400">対戦形式</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPlayerCount(2)}
                  className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                    playerCount === 2
                      ? "border-amber-400/50 bg-amber-500/10 text-amber-100"
                      : "border-slate-800 bg-[#141b28]/70 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <Swords className="h-4.5 w-4.5 shrink-0 text-amber-300" />
                  <div>
                    <div className="text-xs font-bold">1v1 デュエル</div>
                    <p className="text-[11px] text-slate-400">あなた vs CPU 1 体</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerCount(4)}
                  className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                    playerCount === 4
                      ? "border-amber-400/50 bg-amber-500/10 text-amber-100"
                      : "border-slate-800 bg-[#141b28]/70 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <Users className="h-4.5 w-4.5 shrink-0 text-sky-300" />
                  <div>
                    <div className="text-xs font-bold">4人バトルロイヤル</div>
                    <p className="text-[11px] text-slate-400">挑発・隠密・分散が活きる集団戦</p>
                  </div>
                </button>
              </div>
            </div>

            {/* CPU Profile */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-400">対戦相手 CPU プロファイル</p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {CPU_PROFILES.map((profile) => {
                  const selected = cpuProfile === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => setCpuProfile(profile.id)}
                      className={`rounded-xl border p-3 text-left transition ${
                        selected
                          ? "border-amber-400/50 bg-amber-500/10 text-amber-100"
                          : "border-slate-800 bg-[#141b28]/70 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="text-xs font-bold">{profile.name}</div>
                      <p className="mt-1 text-[11px] text-slate-400">{profile.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Exception Cards Toggle */}
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#141b28]/70 px-4 py-3 text-xs transition hover:border-slate-700">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-slate-100">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  例外枠（ロマン・即死）カードを許可
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  サーバー既定:{" "}
                  {game ? (game.allowExceptionCardsDefault ? "許可" : "無効") : "読込中..."}
                  {balance ? `（最大発動率 ${formatPercent(balance.exceptionMaxProcRate)}）` : ""}
                </p>
              </div>
              <input
                type="checkbox"
                checked={allowExceptionCards}
                onChange={(e) => setAllowExceptionOverride(e.target.checked)}
                className="h-4.5 w-4.5 accent-amber-500"
              />
            </label>

            {/* Deck Pack */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-400">使用カードパック</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setDeckMode("official")}
                  className={`rounded-xl border p-3 text-left transition ${
                    deckMode === "official"
                      ? "border-amber-400/50 bg-amber-500/10"
                      : "border-slate-800 bg-[#141b28]/70 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-100">公式プリセット</span>
                    <StatusBadge tone="emerald">全員可</StatusBadge>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    武器・防具・奇跡・雑貨・状態異常を IR 形式で収録
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!isRegistered) {
                      navigate("/editor");
                      return;
                    }
                    setDeckMode("custom");
                  }}
                  className={`rounded-xl border p-3 text-left transition ${
                    deckMode === "custom"
                      ? "border-amber-400/50 bg-amber-500/10"
                      : "border-slate-800 bg-[#141b28]/70 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-100">自作カード試運転</span>
                    <StatusBadge tone={isRegistered ? "amber" : "slate"}>
                      {isRegistered ? "利用可" : "登録限定"}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    エディタで保存したカード IR を CPU 戦で即テスト
                  </p>
                </button>
              </div>
            </div>

            {/* Custom Cards Picker */}
            {deckMode === "custom" && isRegistered ? (
              <div className="space-y-2 rounded-xl border border-amber-400/25 bg-[#0b0f17]/80 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-200">
                    持ち込む自作カード（{selectedCustomCardIds.length} 枚選択中）
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate("/editor")}
                    className="text-[11px] font-semibold text-amber-300 underline hover:text-amber-200"
                  >
                    エディタで作成
                  </button>
                </div>

                {customCardsLoading ? (
                  <div className="h-12 animate-pulse rounded-lg bg-slate-800/70" />
                ) : customCards.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    保存済みの自作カードはまだありません。エディタで保存するとここに表示されます。
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {customCards.map((card) => {
                      const checked = selectedCustomCardIds.includes(card.id);
                      const elem = ELEMENT_META[card.element];
                      return (
                        <label
                          key={card.id}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 transition ${
                            checked
                              ? "border-amber-400/50 bg-amber-500/10"
                              : "border-slate-800 bg-[#141b28]/60 hover:border-slate-700"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCustomCard(card.id)}
                              className="h-3.5 w-3.5 accent-amber-500"
                            />
                            <span className="truncate font-semibold text-slate-100">
                              {card.name}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {card.tier === "exception" ? (
                              <StatusBadge tone="amber">例外枠</StatusBadge>
                            ) : null}
                            <span
                              className={`rounded border px-1 py-0 text-[9px] font-bold ${elem.badgeClass}`}
                            >
                              {elem.label}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}

            {startError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{startError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b0f17]/90 px-4 py-3">
              <div className="text-xs text-slate-400">
                構成:{" "}
                <span className="font-semibold text-slate-200">
                  {playerCount === 2 ? "1v1" : "4人バトルロイヤル"}
                </span>{" "}
                /{" "}
                <span className="font-semibold text-slate-200">
                  {CPU_PROFILES.find((p) => p.id === cpuProfile)?.name}
                </span>{" "}
                /{" "}
                <span className="font-semibold text-slate-200">
                  例外枠{allowExceptionCards ? "あり" : "なし"}
                </span>
                {deckMode === "custom" && selectedCustomCardIds.length > 0
                  ? ` / 自作${selectedCustomCardIds.length}枚`
                  : ""}
              </div>
              <button
                type="button"
                disabled={starting || authBusy}
                onClick={() => void handleStartMatch()}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Swords className="h-4 w-4" />
                <span>{starting ? "開始中..." : "対戦開始"}</span>
              </button>
            </div>
          </div>
        </Panel>

        <Panel className="p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-300">
              <Cpu className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">エンジン制限・時間設定</h3>
              <p className="text-xs text-slate-400">ENV ガードレール値</p>
            </div>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="flex items-center gap-1.5 text-slate-400">
                <Timer className="h-3.5 w-3.5" />
                行動選択タイムアウト
              </dt>
              <dd className="font-mono font-semibold text-slate-100">
                {game ? `${game.turnTimeoutSec} 秒` : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="text-slate-400">防御選択タイムアウト</dt>
              <dd className="font-mono font-semibold text-slate-100">
                {game ? `${game.defenseTimeoutSec} 秒` : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="text-slate-400">最大参加人数</dt>
              <dd className="font-mono font-semibold text-slate-100">
                {game ? `${game.maxPlayers} 人` : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="text-slate-400">1 行動最大評価ステップ</dt>
              <dd className="font-mono font-semibold text-slate-100">
                {game ? `${game.engineMaxSteps}` : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="text-slate-400">イベント連鎖最大深度</dt>
              <dd className="font-mono font-semibold text-slate-100">
                {game ? `${game.engineMaxChainDepth}` : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="text-slate-400">通常枠 HP 比率上限</dt>
              <dd className="font-mono font-semibold text-amber-300">
                {balance ? formatPercent(balance.standardHpRatioCap) : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#141b28]/60 px-3 py-2">
              <dt className="text-slate-400">通常枠 NetPower 上限</dt>
              <dd className="font-mono font-semibold text-amber-300">
                {balance ? `${balance.maxStandardPower}` : "—"}
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
    </div>
  );
}
