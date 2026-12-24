import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  Globe,
  Info,
  Lock,
  Settings,
  Shield,
  Swords,
  Trophy,
  UserCheck,
  UserRound,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useApp } from "../context/AppContext";
import type { AppRoute } from "../lib/router";
import { StatusBadge } from "./StatusBadge";

interface NavItem {
  route: AppRoute;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: typeof Swords;
  requiresRegistered?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    route: "/practice",
    label: "練習",
    shortLabel: "練習",
    subtitle: "CPU 対戦・ルール確認",
    icon: Swords,
  },
  {
    route: "/online",
    label: "オンライン",
    shortLabel: "対戦",
    subtitle: "合言葉ルーム対戦",
    icon: Globe,
  },
  {
    route: "/tournaments",
    label: "トーナメント",
    shortLabel: "大会",
    subtitle: "大会ブラケット・順位",
    icon: Trophy,
  },
  {
    route: "/editor",
    label: "エディタ",
    shortLabel: "編集",
    subtitle: "ノード配線・AI・画像",
    icon: GitBranch,
    requiresRegistered: true,
  },
  {
    route: "/settings",
    label: "設定",
    shortLabel: "設定",
    subtitle: "アカウント・権限・設定",
    icon: Settings,
  },
];

function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-gradient-to-br from-amber-500/25 via-amber-600/10 to-slate-900 shadow-inner shadow-amber-500/20">
        <Shield className="h-5 w-5 text-amber-300" strokeWidth={2.2} />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-base font-bold tracking-wider text-slate-100">S4SA Field</span>
        </div>
        <p className="truncate text-[10px] font-medium tracking-widest text-amber-300/80 uppercase">
          Tactical Card Arena
        </p>
      </div>
    </div>
  );
}

function SessionPill() {
  const { user, authLoading, isRegistered, isGuest, navigate } = useApp();

  if (authLoading) {
    return (
      <div className="h-9 w-32 animate-pulse rounded-xl border border-slate-800 bg-slate-900/70" />
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => navigate("/settings")}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-amber-400/40 hover:text-amber-200"
      >
        <UserRound className="h-3.5 w-3.5 text-slate-400" />
        <span>未ログイン</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => navigate("/settings")}
      className="inline-flex max-w-[220px] items-center gap-2 rounded-xl border border-slate-700/80 bg-[#141b28]/90 px-3 py-1.5 text-left transition hover:border-amber-400/40"
    >
      {isRegistered ? (
        <UserCheck className="h-4 w-4 shrink-0 text-amber-300" />
      ) : (
        <UserRound className="h-4 w-4 shrink-0 text-sky-300" />
      )}
      <span className="truncate text-xs font-semibold text-slate-100">{user.displayName}</span>
      <StatusBadge tone={isRegistered ? "amber" : isGuest ? "cyan" : "slate"}>
        {isRegistered ? "登録済" : "ゲスト"}
      </StatusBadge>
    </button>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { route, navigate, isRegistered, publicConfig, configError, notice, clearNotice } =
    useApp();

  const currentItem = NAV_ITEMS.find((item) => item.route === route) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen w-full text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0c1018]/95 px-4 py-5 backdrop-blur-md lg:flex">
        <a
          href="/practice"
          onClick={(e) => {
            e.preventDefault();
            navigate("/practice");
          }}
          className="mb-7 block px-1 focus:outline-none"
        >
          <BrandMark />
        </a>

        <div className="mb-2 px-2 text-[10px] font-semibold tracking-widest text-slate-500 uppercase">
          Navigation
        </div>

        <nav className="flex flex-1 flex-col gap-1.5" aria-label="メインナビゲーション">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.route;
            const locked = Boolean(item.requiresRegistered && !isRegistered);
            return (
              <a
                key={item.route}
                href={item.route}
                aria-current={active ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(item.route);
                }}
                className={`group flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-all ${
                  active
                    ? "border-amber-400/35 bg-gradient-to-r from-amber-500/18 to-amber-500/5 text-amber-100 shadow-sm shadow-amber-950/30"
                    : "border-transparent text-slate-400 hover:border-slate-800 hover:bg-slate-800/50 hover:text-slate-100"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition ${
                    active
                      ? "border-amber-400/40 bg-amber-500/20 text-amber-300"
                      : "border-slate-800 bg-slate-900/70 text-slate-400 group-hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{item.label}</span>
                    {locked ? (
                      <Lock
                        className="h-3.5 w-3.5 shrink-0 text-amber-400/80"
                        aria-label="登録ユーザー限定"
                      />
                    ) : null}
                  </div>
                  <p className="truncate text-[11px] text-slate-500 group-hover:text-slate-400">
                    {item.subtitle}
                  </p>
                </div>
              </a>
            );
          })}
        </nav>

        <div className="mt-4 space-y-2 rounded-xl border border-slate-800/80 bg-[#121824]/80 p-3 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">認証プロバイダ</span>
            <span className="font-mono text-slate-300">
              {publicConfig?.auth.authentikEnabled
                ? "Authentik"
                : publicConfig?.auth.devMockEnabled
                  ? "Dev Mock"
                  : "Guest"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">AI エージェント</span>
            <span className="font-mono text-slate-300">
              {publicConfig?.ai.enabled
                ? publicConfig.ai.devMockEnabled
                  ? "Mock"
                  : "LiteLLM"
                : "未接続"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">フェーズ</span>
            <StatusBadge tone="amber">Phase 1 Shell</StatusBadge>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#090c12]/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg:hidden">
              <BrandMark />
            </div>
            <div className="hidden min-w-0 lg:block">
              <h1 className="truncate text-base font-bold text-slate-100">{currentItem?.label}</h1>
              <p className="truncate text-xs text-slate-400">{currentItem?.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {publicConfig?.auth.devMockEnabled ? (
              <StatusBadge tone="violet" className="hidden sm:inline-flex">
                DEV MOCK
              </StatusBadge>
            ) : null}
            <SessionPill />
          </div>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:pb-10">
          {configError ? (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>サーバー公開設定の取得に失敗しました: {configError}</span>
            </div>
          ) : null}

          {notice ? (
            <div
              role="status"
              className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                notice.kind === "success"
                  ? "border-emerald-500/35 bg-emerald-950/35 text-emerald-200"
                  : notice.kind === "error"
                    ? "border-rose-500/35 bg-rose-950/35 text-rose-200"
                    : "border-sky-500/35 bg-sky-950/35 text-sky-200"
              }`}
            >
              <div className="flex items-center gap-2">
                {notice.kind === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : notice.kind === "error" ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                ) : (
                  <Info className="h-4 w-4 shrink-0 text-sky-400" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                onClick={clearNotice}
                className="rounded-md p-1 text-current/70 transition hover:bg-white/10 hover:text-current"
                aria-label="通知を閉じる"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="モバイルナビゲーション"
        className="pb-safe fixed right-0 bottom-0 left-0 z-30 border-t border-slate-800/90 bg-[#0b0f17]/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.route;
            const locked = Boolean(item.requiresRegistered && !isRegistered);
            return (
              <a
                key={item.route}
                href={item.route}
                aria-current={active ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(item.route);
                }}
                className={`relative flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium transition ${
                  active ? "text-amber-300" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {active ? (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-amber-400" />
                ) : null}
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {locked ? (
                    <Lock className="absolute -top-1 -right-2 h-2.5 w-2.5 text-amber-400" />
                  ) : null}
                </div>
                <span>{item.shortLabel}</span>
              </a>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
