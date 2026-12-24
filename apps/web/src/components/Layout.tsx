import { Brush, Globe, Layers, Swords, Trophy } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { useApp } from "../context/AppContext";
import type { AppRoute } from "../lib/router";
import { Notice } from "./ui";

const NAV_ITEMS: ReadonlyArray<{ route: AppRoute; label: string; icon: typeof Swords }> = [
  { route: "/practice", label: "練習", icon: Swords },
  { route: "/online", label: "オンライン", icon: Globe },
  { route: "/tournaments", label: "大会", icon: Trophy },
  { route: "/cards", label: "図鑑", icon: Layers },
  { route: "/editor", label: "工房", icon: Brush },
];

function BrandMark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8" fill="none" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <circle cx="16" cy="16" r="14" />
          <path d="M16 2l12.1 21H3.900z" />
        </g>
        <circle cx="16" cy="16" r="3" className="fill-clay" />
      </svg>
      <span className="font-serif text-xl font-semibold">S4SA Field</span>
    </span>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { route, navigate, inMatch, user, authLoading, isGuest, configError, notice, clearNotice } =
    useApp();

  const linkProps = (to: AppRoute) => ({
    href: to,
    "aria-current": route === to ? ("page" as const) : undefined,
    onClick: (e: MouseEvent) => {
      e.preventDefault();
      navigate(to);
    },
  });

  return (
    <div className="flex min-h-screen flex-col">
      {inMatch ? null : (
        <header className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-6 px-4 sm:px-8">
          <a {...linkProps("/practice")}>
            <BrandMark />
          </a>

          <nav aria-label="メイン" className="hidden items-center gap-7 md:flex">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.route}
                {...linkProps(item.route)}
                className={`border-b-2 py-1 text-[15px] transition-colors ${
                  route === item.route
                    ? "border-clay font-medium"
                    : "border-transparent text-ink-soft hover:text-ink"
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <a
            {...linkProps("/settings")}
            className="max-w-44 truncate rounded-lg border border-ink/25 px-3 py-1.5 text-sm transition-colors hover:border-ink"
          >
            {authLoading
              ? "…"
              : user
                ? `${user.displayName}${isGuest ? "（仮）" : ""}`
                : "ログイン"}
          </a>
        </header>
      )}

      {/* 対戦の状態を持つページが作り直されないよう、main 自体は対戦中も同じものを使う */}
      <main
        className={
          inMatch ? "w-full flex-1" : "mx-auto w-full max-w-7xl flex-1 px-4 pb-28 sm:px-8 md:pb-16"
        }
      >
        {configError && !inMatch ? (
          <Notice tone="error" className="mb-4">
            {configError}
          </Notice>
        ) : null}
        {notice && !inMatch ? (
          <Notice tone={notice.kind} onDismiss={clearNotice} className="mb-4">
            {notice.text}
          </Notice>
        ) : null}
        {children}
      </main>

      {inMatch ? null : (
        <nav
          aria-label="メイン"
          className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule bg-paper md:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.route;
            return (
              <a
                key={item.route}
                {...linkProps(item.route)}
                className={`flex flex-col items-center gap-1 pt-2 pb-1 text-[11px] ${
                  active ? "font-medium text-clay-deep" : "text-ink-soft"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.6} />
                {item.label}
              </a>
            );
          })}
        </nav>
      )}
    </div>
  );
}
