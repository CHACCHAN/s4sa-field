import { Brush, Layers, Swords, Trophy } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import markUrl from "../assets/brand/mark.webp";
import wordmarkUrl from "../assets/brand/wordmark.webp";
import { useApp } from "../context/AppContext";
import type { AppRoute } from "../lib/router";
import { Stencil } from "./Stencil";
import { Notice } from "./ui";

const NAV_ITEMS: ReadonlyArray<{
  route: AppRoute;
  label: string;
  icon: typeof Swords;
  /** この行き先の中にあるページ */
  covers?: readonly AppRoute[];
}> = [
  { route: "/", label: "あそぶ", icon: Swords, covers: ["/online"] },
  { route: "/tournaments", label: "大会", icon: Trophy },
  { route: "/cards", label: "図鑑", icon: Layers },
  { route: "/editor", label: "工房", icon: Brush },
];

function BrandMark() {
  return (
    <span className="flex items-center gap-2.5">
      {/* 明るい紙に描かれた肖像なので、同じ色の丸い台に載せる */}
      <img src={markUrl} alt="" className="h-12 w-12 rounded-full bg-ink" />
      <span className="sr-only">S4SA Field</span>
      <Stencil src={wordmarkUrl} className="aspect-[563/94] h-5" />
    </span>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { route, navigate, inMatch, user, authLoading, isGuest, configError, notice, clearNotice } =
    useApp();

  const isActive = (item: (typeof NAV_ITEMS)[number]) =>
    route === item.route || Boolean(item.covers?.includes(route));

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
        <header className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-6 px-3 sm:h-20 sm:px-8">
          <a {...linkProps("/")}>
            <BrandMark />
          </a>

          <nav aria-label="メイン" className="hidden items-center gap-9 md:flex">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.route}
                {...linkProps(item.route)}
                className={`border-b-2 py-1 font-dot text-lg tracking-widest transition-colors ${
                  isActive(item)
                    ? "border-gold "
                    : "border-transparent text-ink-soft hover:text-ink"
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <a
            {...linkProps("/settings")}
            className="max-w-44 truncate border border-ink/45 px-4 py-2 font-dot transition-colors hover:border-ink"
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
          inMatch ? "w-full flex-1" : "mx-auto w-full max-w-7xl flex-1 px-3 pb-24 sm:px-8 md:pb-16"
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
          className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-rule bg-paper md:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <a
                key={item.route}
                {...linkProps(item.route)}
                className={`flex flex-col items-center gap-1 pt-2 pb-1 font-dot text-xs ${
                  active ? "text-gold" : "text-ink-soft"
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
