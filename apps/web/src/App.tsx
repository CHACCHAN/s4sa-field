import { type ComponentType, lazy, Suspense, useEffect } from "react";
import { preloadBattleArena } from "./battle/LazyBattleArena";
import { Layout } from "./components/Layout";
import { AppProvider, useApp } from "./context/AppContext";
import type { AppRoute } from "./lib/router";
import { HomePage } from "./pages/HomePage";

/* 入口のほかは、開くときに読み込む。最初の画面を早く出すため。 */
const loadCards = () => import("./pages/CardsPage");
const loadOnline = () => import("./pages/OnlinePage");
const loadTournaments = () => import("./pages/TournamentsPage");

const CardsPage = lazy(async () => ({ default: (await loadCards()).CardsPage }));
const OnlinePage = lazy(async () => ({ default: (await loadOnline()).OnlinePage }));
const TournamentsPage = lazy(async () => ({ default: (await loadTournaments()).TournamentsPage }));
const EditorPage = lazy(async () => ({ default: (await import("./pages/EditorPage")).EditorPage }));
const SettingsPage = lazy(async () => ({
  default: (await import("./pages/SettingsPage")).SettingsPage,
}));

const PAGES: Record<AppRoute, ComponentType> = {
  "/": HomePage,
  "/online": OnlinePage,
  "/tournaments": TournamentsPage,
  "/cards": CardsPage,
  "/editor": EditorPage,
  "/settings": SettingsPage,
};

/** 最初の画面が落ち着いたら、次に開きそうなものを先に読んでおく。 */
function usePreload() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const load of [preloadBattleArena, loadCards, loadOnline, loadTournaments]) {
        // 読めなくても、開くときにもう一度読む
        load().catch(() => undefined);
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);
}

function RouteView() {
  const { route } = useApp();
  usePreload();
  const Page = PAGES[route];
  return (
    <Suspense
      fallback={<p className="py-20 text-center text-sm text-ink-faint">読み込んでいます…</p>}
    >
      <Page />
    </Suspense>
  );
}

export function App() {
  return (
    <AppProvider>
      <Layout>
        <RouteView />
      </Layout>
    </AppProvider>
  );
}
