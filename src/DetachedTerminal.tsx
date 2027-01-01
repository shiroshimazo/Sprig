import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDownLeftIcon, CommandLineIcon, MultiplicationSignIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { createTerminalView } from "./terminalView";
import { MAIN_LABEL } from "./terminalRelay";
import type { DetachedWindowMessage, DetachedTerminalInfo, OwnerEnvelope, ViewMessage } from "./terminalRelay";
import WindowControls from "./WindowControls";
import { isWindows } from "./lib/platform";
import TerminalTabIcon from "./TerminalTabIcon";

// One PTY-backed xterm view per hosted terminal. The shell never kills a
// session on its own — closing the window docks everything back through the
// IDE window that owns the terminal.
function HostedTerminal({ id, owner, active, onError }: {
  id: string;
  owner: string;
  active: boolean;
  onError: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ReturnType<typeof createTerminalView> | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let attached = false;
    let closing = false;
    let exited = false;
    let messages = Promise.resolve();
    const send = (message: ViewMessage) => {
      messages = messages.then(async () => { if (!disposed) await emitTo(owner, `terminal-view-${id}`, message); })
        .catch(() => { if (!disposed) onError(); });
    };
    const view = createTerminalView(element, {
      input: (data) => { if (attached && !exited) send({ type: "input", data }); },
      resize: (cols, rows) => { if (attached && !closing) send({ type: "resize", cols, rows }); },
      canFit: () => attached && !closing,
    });
    viewRef.current = view;
    const { terminal } = view;
    const unlisteners: (() => void)[] = [];
    const setup = async () => {
      const output = await listen<OwnerEnvelope>("terminal-owner", ({ payload }) => {
        if (disposed || !payload || payload.id !== id) return;
        const message = payload.message;
        if (message.type === "snapshot" && !attached) {
          terminal.resize(message.cols, message.rows);
          terminal.write(message.text, () => {
            if (disposed) return;
            attached = true; exited = message.exited;
            terminal.options.disableStdin = exited;
            view.suggestions.setShellReady(message.shellReady && !exited);
            terminal.scrollToLine(message.viewport);
            send({ type: "attached" });
            if (isTauri()) {
              void getCurrentWindow().show()
                .then(() => { if (!disposed) { view.fit(); terminal.focus(); } })
                .catch(() => { if (!disposed) onError(); });
            }
          });
        } else if (message.type === "output") terminal.write(new Uint8Array(message.data));
        else if (message.type === "error") view.report("The terminal connection was interrupted.");
        else if (message.type === "exit") {
          exited = true; terminal.options.disableStdin = true; terminal.writeln("\r\nShell exited.");
        } else if (message.type === "drain") {
          terminal.write("", () => { if (!disposed) send({ type: "drained" }); });
        }
      });
      if (disposed) { output(); return; }
      unlisteners.push(output);
      const close = await getCurrentWindow().onCloseRequested((event) => {
        // Intercept the first close and dock: never kill a live session.
        if (attached && !closing) {
          closing = true;
          terminal.options.disableStdin = true;
          event.preventDefault();
          send({ type: "dock" });
        }
      });
      if (disposed) { close(); return; }
      unlisteners.push(close);
      send({ type: "ready" });
    };
    void setup().catch(() => {
      if (!disposed) { onError(); if (isTauri()) void getCurrentWindow().show().catch(() => {}); }
    });
    return () => {
      disposed = true;
      unlisteners.forEach((stop) => stop());
      viewRef.current = null;
      view.dispose();
    };
  }, [id, owner, onError]);

  // Refit and focus when this terminal becomes the visible tab.
  useEffect(() => {
    if (!active) return;
    const view = viewRef.current;
    if (view) { view.fit(); view.terminal.focus(); }
  }, [active]);

  return (
    <div
      ref={container}
      className="terminal-content detached-pane"
      role="tabpanel"
      id={`detached-pane-${id}`}
      aria-labelledby={`detached-tab-${id}`}
      hidden={!active}
      aria-label="Detached terminal output"
    />
  );
}

export default function DetachedTerminal() {
  const [tabs, setTabs] = useState<DetachedTerminalInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const everNonEmpty = useRef(false);
  const tabsRef = useRef<DetachedTerminalInfo[]>([]);
  tabsRef.current = tabs;
  const reportError = useCallback(() => setError(true), []);

  const sendView = useCallback((id: string, message: ViewMessage) => {
    const owner = tabsRef.current.find((tab) => tab.id === id)?.owner ?? MAIN_LABEL;
    void emitTo(owner, `terminal-view-${id}`, message).catch(() => setError(true));
  }, []);
  const dockTab = useCallback((id: string) => sendView(id, { type: "dock" }), [sendView]);
  const closeTab = useCallback((id: string) => sendView(id, { type: "close" }), [sendView]);

  // The IDE windows own the terminal lists; this window just mirrors them.
  useEffect(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    void (async () => {
      const stopListen = await listen<DetachedWindowMessage>("detached-window", ({ payload }) => {
        if (disposed || payload.type !== "roster") return;
        const list = payload.terminals;
        // Every IDE window sends its own roster, so the lists are merged
        // per owner instead of replacing each other.
        const added = list.find((tab) => !tabsRef.current.some((previous) => previous.id === tab.id));
        const merged = [...tabsRef.current.filter((tab) => tab.owner !== payload.owner), ...list];
        if (merged.length > 0) everNonEmpty.current = true;
        tabsRef.current = merged;
        setTabs(merged);
        setActiveId((current) => added?.id ?? (current && merged.some((tab) => tab.id === current) ? current : merged[0]?.id ?? null));
      });
      if (disposed) { stopListen(); return; }
      stops.push(stopListen);
      // A closed IDE window takes its detached terminals with it.
      const stopOwner = await listen<string>("detached-owner-closed", ({ payload }) => {
        if (disposed || !payload) return;
        const remaining = tabsRef.current.filter((tab) => tab.owner !== payload);
        if (remaining.length === tabsRef.current.length) return;
        tabsRef.current = remaining;
        setTabs(remaining);
        setActiveId((current) => (current && remaining.some((tab) => tab.id === current) ? current : remaining[0]?.id ?? null));
      });
      if (disposed) { stopOwner(); return; }
      stops.push(stopOwner);
      // Every owner has to send its terminals again.
      void emit("detached-window", { type: "ready" } satisfies DetachedWindowMessage)
        .catch(() => { if (!disposed) setError(true); });
    })().catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; stops.forEach((stop) => stop()); };
  }, []);

  // Once the window had terminals and lost them all (or the last one docked),
  // close the empty window instead of lingering.
  useEffect(() => {
    if (tabs.length === 0 && everNonEmpty.current && isTauri()) {
      void getCurrentWindow().close().catch(() => setError(true));
    }
  }, [tabs.length]);

  const focusTab = (id: string) => document.getElementById(`detached-tab-${id}`)?.focus();
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, tab: DetachedTerminalInfo) => {
    const list = tabsRef.current;
    const index = list.findIndex((item) => item.id === tab.id);
    let target: DetachedTerminalInfo | undefined;
    if (event.key === "ArrowRight") target = list[(index + 1) % list.length];
    else if (event.key === "ArrowLeft") target = list[(index - 1 + list.length) % list.length];
    else if (event.key === "Home") target = list[0];
    else if (event.key === "End") target = list[list.length - 1];
    if (target) {
      event.preventDefault();
      setActiveId(target.id);
      focusTab(target.id);
    }
  };

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? null;
  const headerName = activeTab?.name ?? "Terminals";
  const windows = isWindows();

  return (
    <main className="detached-terminal" aria-label="Detached terminals">
      <header className={windows ? "toolbar detached-toolbar toolbar--windows" : "toolbar detached-toolbar"}>
        <WindowControls />
        <div
          className="toolbar-spacer"
          data-tauri-drag-region
          aria-hidden="true"
          onDoubleClick={() => { if (isTauri()) void getCurrentWindow().toggleMaximize().catch(() => {}); }}
        />
        <span className="detached-terminal-name" title={headerName}>{headerName}</span>
      </header>
      <h1 className="sr-only">Detached terminals</h1>
      {error && <p role="alert" className="dialog-error">Could not update terminals. Try again.</p>}
      {tabs.length > 0 && (
        <div className="detached-tabs" role="tablist" aria-label="Detached terminals">
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            return (
              <div key={tab.id} className={`terminal-tab${active ? " terminal-tab--active" : ""}`}>
                <button
                  role="tab"
                  id={`detached-tab-${tab.id}`}
                  aria-selected={active}
                  aria-controls={`detached-pane-${tab.id}`}
                  tabIndex={active ? 0 : -1}
                  className="detached-tab-select"
                  title={tab.cwd ?? tab.name}
                  onClick={() => setActiveId(tab.id)}
                  onKeyDown={(event) => onTabKeyDown(event, tab)}
                >
                  <TerminalTabIcon value={tab.icon} />
                  {tab.name}
                </button>
                <button className="terminal-tab-add detached-tab-action" aria-label={`Dock ${tab.name} back to the main window`} title="Dock back to main window" onClick={() => dockTab(tab.id)}>
                  <HugeiconsIcon icon={ArrowDownLeftIcon} size={16} aria-hidden="true" focusable="false" />
                </button>
                <button className="terminal-tab-add detached-tab-action" aria-label={`Close ${tab.name}`} title={`Close ${tab.name}`} onClick={() => closeTab(tab.id)}>
                  <HugeiconsIcon icon={MultiplicationSignIcon} size={16} aria-hidden="true" focusable="false" />
                </button>
              </div>
            );
          })}
          <button className="terminal-tab-add detached-tab-action" aria-label="New terminal" title="New terminal" disabled={!activeId} onClick={() => {
            if (!activeId) return;
            const owner = tabs.find((tab) => tab.id === activeId)?.owner ?? MAIN_LABEL;
            void emitTo(owner, "detached-window", { type: "create", sourceId: activeId } satisfies DetachedWindowMessage).catch(() => setError(true));
          }}>
            <HugeiconsIcon icon={PlusSignIcon} size={16} aria-hidden="true" focusable="false" />
          </button>
        </div>
      )}
      <div className="detached-panes">
        {tabs.map((tab) => (
          <HostedTerminal key={tab.id} id={tab.id} owner={tab.owner} active={tab.id === activeId} onError={reportError} />
        ))}
      </div>
      {tabs.length === 0 && (
        <div className="detached-empty">
          <HugeiconsIcon icon={CommandLineIcon} size={16} aria-hidden="true" focusable="false" />
          <p>No terminals here yet.</p>
          <p>Use the pop-out button on a terminal tab in the main window to move it here.</p>
        </div>
      )}
    </main>
  );
}
