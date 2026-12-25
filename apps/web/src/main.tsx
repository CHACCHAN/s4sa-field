import "@fontsource/dotgothic16/400.css?shown";
import "@fontsource/shippori-mincho/500.css?shown";
import "@fontsource/zen-kaku-gothic-new/400.css?shown";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";

// 開いたままの画面から、更新で無くなった部品を読もうとしたときは、新しい画面に入れ替える
window.addEventListener("vite:preloadError", (event) => {
  const RELOADED_AT = "s4sa:reloaded-at";
  if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT)) < 60_000) return;
  sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

// 珍しい字の書体は、最初の画面が出てから読む
window.addEventListener("load", () => {
  import("./rareFonts").catch(() => undefined);
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
