import { Layout } from "./components/Layout";
import { AppProvider, useApp } from "./context/AppContext";
import { EditorPage } from "./pages/EditorPage";
import { OnlinePage } from "./pages/OnlinePage";
import { PracticePage } from "./pages/PracticePage";
import { SettingsPage } from "./pages/SettingsPage";
import { TournamentsPage } from "./pages/TournamentsPage";

function RouteView() {
  const { route } = useApp();

  switch (route) {
    case "/practice":
      return <PracticePage />;
    case "/online":
      return <OnlinePage />;
    case "/tournaments":
      return <TournamentsPage />;
    case "/editor":
      return <EditorPage />;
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
