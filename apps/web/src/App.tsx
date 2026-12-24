import { lazy, Suspense } from "react";
import { Layout } from "./components/Layout";
import { AppProvider, useApp } from "./context/AppContext";
import { CardsPage } from "./pages/CardsPage";
import { HomePage } from "./pages/HomePage";
import { OnlinePage } from "./pages/OnlinePage";
import { SettingsPage } from "./pages/SettingsPage";
import { TournamentsPage } from "./pages/TournamentsPage";

const EditorPage = lazy(() =>
  import("./pages/EditorPage").then((module) => ({ default: module.EditorPage })),
);

function RouteView() {
  const { route } = useApp();

  switch (route) {
    case "/":
      return <HomePage />;
    case "/online":
      return <OnlinePage />;
    case "/tournaments":
      return <TournamentsPage />;
    case "/cards":
      return <CardsPage />;
    case "/editor":
      return (
        <Suspense
          fallback={<p className="py-20 text-center text-sm text-ink-faint">読み込んでいます…</p>}
        >
          <EditorPage />
        </Suspense>
      );
    case "/settings":
      return <SettingsPage />;
  }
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

export default App;
