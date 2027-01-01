import React from "react";
import ReactDOM from "react-dom/client";
// The full subset sets are needed so box drawing and block characters (U+2500-259F)
// come from Cascadia itself. The latin-only files leave them to a fallback font whose
// metrics differ from the terminal cell, which breaks block art.
import "@fontsource/cascadia-mono/400.css";
import "@fontsource/cascadia-mono/500.css";
import "@fontsource/cascadia-mono/600.css";
import "@fontsource/cascadia-code/400.css";
import "@fontsource/cascadia-code/400-italic.css";
import "@fontsource/cascadia-code/600.css";
import "@fontsource/cascadia-code/600-italic.css";
// All three windows use the same base styles and window controls.
import "@xterm/xterm/css/xterm.css";
import "./App.css";
import { installInputCarets } from "./smoothCaret";
import "./smoothCaret.css";

const stopInputCarets = installInputCarets();
if (import.meta.hot) import.meta.hot.dispose(stopInputCarets);

const params = new URLSearchParams(window.location.search);
const detached = params.get("detached");
const browser = params.has("browser");
if (browser) document.title = "Browser";

// Load both font subsets before xterm caches fallback widths for block art.
const terminalFont = browser ? Promise.resolve() : Promise.allSettled([
  document.fonts.load('13px "Cascadia Mono"', "W\u2580\u2584\u2588\u258c\u2590"),
  document.fonts.load('600 13px "Cascadia Mono"', "W\u2580\u2584\u2588\u258c\u2590"),
]);

async function windowContent() {
  if (browser) {
    const { default: BrowserToolbar } = await import("./BrowserToolbar");
    return <BrowserToolbar />;
  }
  const menu = import("./ContextMenu");
  if (detached) {
    const [{ default: DetachedTerminal }, { default: ContextMenu }] = await Promise.all([import("./DetachedTerminal"), menu]);
    return <><DetachedTerminal /><ContextMenu /></>;
  }
  const [{ default: App }, { Toaster }, { default: ContextMenu }] = await Promise.all([
    import("./App"), import("./components/ui/toast-stack"), menu,
  ]);
  return <><App /><Toaster /><ContextMenu /></>;
}

void Promise.all([windowContent(), terminalFont]).then(([content]) => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>{content}</React.StrictMode>,
  );
});
