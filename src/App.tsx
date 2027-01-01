import Composer, { type Prompt } from "./Composer";
import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { DETACHED_LABEL, MAIN_LABEL } from "./terminalRelay";
import type { DetachedWindowMessage } from "./terminalRelay";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowUpRightIcon, CommandLineIcon, File01Icon, FilePlusIcon, Folder01Icon, FolderOpenIcon, FolderPlusIcon, GitBranchIcon, Globe02Icon, Menu01Icon, MultiplicationSignIcon, PlusSignIcon, SaveIcon, SidebarLeftIcon, TerminalIcon, WindowsNewIcon } from "@hugeicons/core-free-icons";
import { beyondDragThreshold, isOutsideWindow, type WindowBounds } from "./terminalDrag";
import ResizeHandle from "./ResizeHandle";
import FolderTree from "./FolderTree";
import FileTypeIcon from "./FileTypeIcon";
import ImagePreview from "./ImagePreview";
import { imageMediaType } from "./imageFormats";
import TerminalPanel from "./TerminalPanel";
import type { TerminalPanelHandle } from "./TerminalPanel";
import { SourceControl, CommitHistory, useSourceControl } from "./SourceControl";
import { useGitStatus } from "./gitStatus";
import WindowControls from "./WindowControls";
import { isWindows } from "./lib/platform";
import TerminalTabIcon from "./TerminalTabIcon";
import type { TerminalIconId } from "./terminalIcons";
import { fileName, isInsideFolder, normalizePath } from "./filePaths";
import QuickOpen from "./QuickOpen";
import { getUserMessage } from "./UserMessage";
import { toast } from "./components/ui/toast-stack";

const CodeEditor = lazy(() => import("./CodeEditor"));

type TerminalTab = { prompt?: Prompt; onStart?: (started: boolean) => void; id: string; name: string; cwd: string | null; icon?: TerminalIconId; detached?: boolean; sessionId?: string; detachOnReady?: boolean };

type Position = { line: number; column: number };

function CursorPosition({ ref }: { ref: Ref<(position: Position) => void> }) {
  const [{ line, column }, setPosition] = useState({ line: 1, column: 1 });
  useImperativeHandle(ref, () => setPosition, []);
  return <span className="cursor-position" aria-label={`Line ${line}, column ${column}`}>Ln {line}, Col {column}</span>;
}

function App() {
  const windows = isWindows();
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [terminalVisible, setTerminalVisible] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(22);
  const [terminalHeight, setTerminalHeight] = useState(28);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const cursorPosition = useRef<((position: Position) => void) | null>(null);
  const setCursorPosition = useCallback((position: Position) => cursorPosition.current?.(position), []);
  const [folderPath, setFolderPath] = useState<string | null>(null);
  // The last open folder is restored on startup and saved whenever it
  // changes, so the folder survives closing the app or shutting down the PC.
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [creation, setCreation] = useState<{ kind: "file" | "folder" } | null>(null);
  const [sidebarMode, setSidebarMode] = useState<"files" | "source">("files");
  const [treeRefresh, setTreeRefresh] = useState(0);
  // Bumped whenever something changes on disk, so the file tree can mark the
  // files that are not committed yet again.
  const [gitRevision, setGitRevision] = useState(0);
  const bumpGitStatus = useCallback(() => setGitRevision((revision) => revision + 1), []);
  const sourceControl = useSourceControl(folderPath, sidebarMode === "source", bumpGitStatus);
  const { refresh: refreshSourceControl } = sourceControl;
  const changedPaths = useGitStatus(folderPath, gitRevision, sidebarMode === "files");
  const nextTerminalNumber = useRef(2);
  const [terminals, setTerminals] = useState<TerminalTab[]>(() => [{ id: crypto.randomUUID(), name: "Terminal 1", cwd: null }]);
  const [activeTerminalId, setActiveTerminalId] = useState<string | null>(() => terminals[0].id);
  // Tabs whose detach handoff is in flight. The roster must include these,
  // otherwise the shared window never mounts a pane and the handoff deadlocks.
  const [pendingDetach, setPendingDetach] = useState<string[]>([]);
  const terminalsRef = useRef(terminals);
  terminalsRef.current = terminals;
  const pendingRef = useRef(pendingDetach);
  pendingRef.current = pendingDetach;
  const rosterSignature = useRef("\0");
  const createDetached = useRef<(sourceId: string) => void>(() => {});
  // Every IDE window owns the terminals it detached, so the shared detached
  // window has to send their messages back to the right owner.
  const [ownerLabel] = useState(() => (isTauri() ? getCurrentWindow().label : MAIN_LABEL));
  const emitRoster = useCallback(() => {
    if (!isTauri()) return;
    const pending = pendingRef.current;
    const list = terminalsRef.current
      .filter((tab) => tab.sessionId && (tab.detached || pending.includes(tab.id)))
      .map(({ sessionId, name, cwd, icon }) => ({ id: sessionId!, name, cwd, icon, owner: ownerLabel }));
    const signature = JSON.stringify(list);
    if (rosterSignature.current === signature) return;
    rosterSignature.current = signature;
    void emitTo(DETACHED_LABEL, "detached-window", { type: "roster", owner: ownerLabel, terminals: list } satisfies DetachedWindowMessage).catch(() => {});
  }, [ownerLabel]);
  useEffect(() => { emitRoster(); }, [terminals, pendingDetach, emitRoster]);
  // Drop pending entries once they detach (handoff done) or after a short
  // grace period if the panel never reports back.
  useEffect(() => {
    setPendingDetach((current) => {
      const next = current.filter((id) => !terminals.some((tab) => tab.id === id && tab.detached));
      return next.length === current.length ? current : next;
    });
  }, [terminals]);
  // Re-send the roster when the shared detached window mounts or remounts.
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void listen<DetachedWindowMessage>("detached-window", ({ payload }) => {
      if (payload?.type === "ready") { rosterSignature.current = "\0"; emitRoster(); }
      else if (payload?.type === "create") createDetached.current(payload.sourceId);
    }).then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [emitRoster]);
  const terminalViews = useRef(new Map<string, TerminalPanelHandle>());
  // Mark the tab pending, then ask its panel to detach. Roster readers see
  // pending tabs so the shared window can mount the pane during handoff.
  const requestPopOut = useCallback((id: string) => {
    if (!terminalsRef.current.find((tab) => tab.id === id)?.sessionId) return;
    setPendingDetach((current) => (current.includes(id) ? current : [...current, id]));
    terminalViews.current.get(id)?.popOut();
  }, []);
  createDetached.current = (sourceId) => {
    const current = terminalsRef.current;
    const source = current.find((tab) => tab.sessionId === sourceId && tab.detached);
    if (!source) return;
    const tab = { id: crypto.randomUUID(), name: `Terminal ${nextTerminalNumber.current++}`, cwd: source.cwd, detachOnReady: true };
    setTerminals((latest) => latest.some((item) => item.sessionId === sourceId && item.detached) ? [...latest, tab] : latest);
  };
  useEffect(() => {
    const ready = terminals.filter((tab) => tab.detachOnReady && tab.sessionId);
    if (!ready.length) return;
    for (const tab of ready) requestPopOut(tab.id);
    setTerminals((current) => current.map((tab) => ready.some((item) => item.id === tab.id) ? { ...tab, detachOnReady: false } : tab));
  }, [terminals, requestPopOut]);
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const [dragGhost, setDragGhost] = useState<{ name: string } | null>(null);
  const tabDrag = useRef<{ pointerId: number; startX: number; startY: number; bounds: WindowBounds; tabId: string; tabName: string; active: boolean } | null>(null);
  const suppressTabClickUntil = useRef(0);
  const dockedTerminals = terminals.filter((tab) => !tab.detached);
  const selectedTerminalId = dockedTerminals.find((tab) => tab.id === activeTerminalId)?.id ?? dockedTerminals[0]?.id;
  const addTerminal = useCallback(() => {
    const tab = { id: crypto.randomUUID(), name: `Terminal ${nextTerminalNumber.current++}`, cwd: folderPath };
    setTerminals((current) => [...current, tab]);
    setActiveTerminalId(tab.id);
  }, [folderPath]);
  const sendPrompt = (prompt: Prompt) => new Promise<boolean>(onStart => {
    const tab: TerminalTab = { id: crypto.randomUUID(), name: "Codex", icon: "codex", cwd: folderPath, prompt, onStart };
    setTerminals(current => [...current, tab]);
    setActiveTerminalId(tab.id);
    setTerminalVisible(true);
  });
  const closeTerminal = useCallback((id: string) => {
    const index = terminals.findIndex((tab) => tab.id === id);
    terminals[index]?.onStart?.(false);
    const next = terminals.filter((tab) => tab.id !== id);
    setTerminals(next);
    if (activeTerminalId === id) {
      setActiveTerminalId(next[Math.min(index, next.length - 1)]?.id ?? null);
    }
  }, [terminals, activeTerminalId]);
  const focusTerminalTab = useCallback((id: string) => {
    document.getElementById(`terminal-tab-${id}`)?.focus();
  }, []);
  // Drag a terminal tab out of the window to pop it into its own window.
  // The press only becomes a drag after a few pixels of movement so plain
  // clicks keep working; the geometry is computed in screen coordinates
  // because pointer capture does not reliably report out-of-window client
  // positions.
  const startTerminalDrag = (event: ReactPointerEvent<HTMLButtonElement>, tab: TerminalTab) => {
    if (event.button !== 0 || !isTauri()) return;
    tabDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      bounds: { x: window.screenX, y: window.screenY, width: window.outerWidth, height: window.outerHeight },
      tabId: tab.id,
      tabName: tab.name,
      active: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveTerminalDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = tabDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      if (!beyondDragThreshold(event.clientX - drag.startX, event.clientY - drag.startY)) return;
      drag.active = true;
      setDragGhost({ name: drag.tabName });
      return;
    }
    const ghost = dragGhostRef.current;
    if (!ghost) return;
    const x = Math.min(Math.max(event.clientX + 14, 8), Math.max(8, window.innerWidth - ghost.offsetWidth - 8));
    const y = Math.min(Math.max(event.clientY + 16, 8), Math.max(8, window.innerHeight - ghost.offsetHeight - 8));
    ghost.style.transform = `translate(${x}px, ${y}px)`;
    ghost.classList.toggle("terminal-drag-ghost--outside", isOutsideWindow(event.screenX, event.screenY, drag.bounds));
  };
  // A click may follow a released drag; swallow clicks for a short window
  // afterwards. A timestamp (not a flag) so stale state never eats later clicks.
  const noteDragEnded = () => { suppressTabClickUntil.current = Date.now() + 400; };
  const endTerminalDrag = (event: ReactPointerEvent<HTMLButtonElement>, commit: boolean) => {
    const drag = tabDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    tabDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!drag.active) return;
    noteDragEnded();
    setDragGhost(null);
    if (commit && isOutsideWindow(event.screenX, event.screenY, drag.bounds)) {
      requestPopOut(drag.tabId);
    }
  };
  const cancelTerminalDrag = () => {
    if (tabDrag.current?.active) noteDragEnded();
    tabDrag.current = null;
    setDragGhost(null);
  };
  const dragging = dragGhost !== null;
  useEffect(() => {
    document.body.classList.toggle("terminal-dragging", dragging);
    if (!dragging) return () => document.body.classList.remove("terminal-dragging");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancelTerminalDrag();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.classList.remove("terminal-dragging");
    };
  }, [dragging]);
  const [dialogPending, setDialogPending] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  // Reopen the folder that was open during the previous run. The backend also
  // grants file system access to it, which a folder picked in an earlier
  // session would not have.
  useEffect(() => {
    let cancelled = false;
    const ready = () => { if (!cancelled) setWorkspaceReady(true); };
    if (!isTauri()) { ready(); return; }
    void invoke<{ folder: string | null }>("restore_workspace")
      .then((state) => {
        const folder = state?.folder;
        if (cancelled || !folder) return;
        setFolderPath(folder);
        setTerminals((current) => current.map((tab) => tab.detached || tab.prompt ? tab : { ...tab, cwd: folder }));
        setSidebarVisible(true);
      })
      .catch((error) => {
        if (cancelled) return;
        setDialogError(getUserMessage(error, "Could not reopen the last folder. Choose it again."));
      })
      .finally(ready);
    return () => { cancelled = true; };
  }, []);
  // Remember the open folder right away so it survives a crash or a shutdown.
  useEffect(() => {
    if (!workspaceReady || !folderPath) return;
    void invoke("save_workspace", { folder: folderPath }).catch(() => {});
  }, [folderPath, workspaceReady]);
  const dialogActive = useRef(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [windowPending, setWindowPending] = useState(false);
  const openNewWindow = useCallback(async (kind: "editor" | "browser") => {
    if (windowPending) return;
    setDialogError(null);
    setWindowPending(true);
    try {
      await invoke(kind === "browser" ? "browser_open" : "window_new");
    } catch (error) {
      setDialogError(getUserMessage(error, kind === "browser" ? "Could not open the browser. Try again." : "Could not open a new window. Try again."));
    } finally {
      setWindowPending(false);
    }
  }, [windowPending]);
  const fileMenuRef = useRef<HTMLDivElement>(null);
  const fileMenuButton = useRef<HTMLButtonElement>(null);
  const [fileContent, setFileContent] = useState("");
  const [showImageSource, setShowImageSource] = useState(false);
  const imageType = filePath ? imageMediaType(filePath) : undefined;
  const previewType = showImageSource ? undefined : imageType;
  const [, setContentRevision] = useState(0);
  const documents = useRef(new Map<string, { saved: string; current: string }>());
  const activePath = useRef<string | null>(null);
  const updateContent = useCallback((content: string) => {
    const document = activePath.current ? documents.current.get(activePath.current) : undefined;
    if (!document) return;
    const wasDirty = document.current !== document.saved;
    document.current = content;
    if (wasDirty !== (content !== document.saved)) setContentRevision((revision) => revision + 1);
  }, []);

  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const readRequest = useRef(0);
  const saving = useRef(false);
  const changingEntry = useRef(false);
  const [entryChangePending, setEntryChangePending] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [invalidated, setInvalidated] = useState<{ paths: string[] } | null>(null);
  const [promptPath, setPromptPath] = useState<string | null>(null);
  const prompt = useRef<HTMLDialogElement>(null);
  const folderName = folderPath?.split(/[\\/]/).filter(Boolean).pop() ?? folderPath;
  const answer = useRef<((choice: "save" | "discard" | "cancel") => void) | null>(null);
  const guarding = useRef(false);

  const showQuickOpen = useCallback(() => {
    if (!folderPath || !isTauri() || dialogActive.current || guarding.current || changingEntry.current
      || document.querySelector("dialog:modal")) return;
    setFileMenuOpen(false);
    setQuickOpenVisible(true);
  }, [folderPath]);

  const saveFile = useCallback(async (requestedPath?: string) => {
    const path = requestedPath ?? activePath.current;
    const document = path ? documents.current.get(path) : undefined;
    if (!path || !document || saving.current || changingEntry.current) return false;
    const content = document.current;
    const expectedContent = document.saved;
    saving.current = true;
    setSavePending(true);
    setSaveError(null);
    try {
      await invoke("save_file", { path, content, expectedContent });
      document.saved = content;
      if (activePath.current === path) setFileContent(content);
      // The file changed on disk, so it is not committed yet.
      bumpGitStatus();
      if (document.current === content) toast.success("File saved", fileName(path));
      return document.current === content;
    } catch (error) {
      setSaveError(getUserMessage(error, "Could not save the file. Try again."));
      return false;
    } finally {
      saving.current = false;
      setSavePending(false);
    }
  }, [bumpGitStatus]);

  useEffect(() => {
    const dialog = prompt.current;
    if (!promptPath || !dialog) return;
    dialog.showModal();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const animation = reducedMotion.matches ? null : dialog.animate({ opacity: [0, 1] }, {
      duration: 150,
      // Equivalent quadratic ease-out with linear time.
      easing: "cubic-bezier(0.333333, 0.666667, 0.666667, 1)",
    });
    const finish = () => { if (reducedMotion.matches) animation?.finish(); };
    reducedMotion.addEventListener("change", finish);
    return () => {
      reducedMotion.removeEventListener("change", finish);
      animation?.cancel();
    };
  }, [promptPath]);

  function respond(choice: "save" | "discard" | "cancel") {
    prompt.current?.close();
    setPromptPath(null);
    answer.current?.(choice);
    answer.current = null;
  }

  const confirmLeaving = useCallback(async (paths: string[]) => {
    if (guarding.current || saving.current || changingEntry.current) return false;
    guarding.current = true;
    try {
      for (const path of paths) {
        const document = documents.current.get(path);
        if (!document || document.current === document.saved) continue;
        const choice = await new Promise<"save" | "discard" | "cancel">((resolve) => {
          answer.current = resolve;
          setPromptPath(path);
        });
        if (choice === "cancel") return false;
        if (choice === "save" && !await saveFile(path)) return false;
        if (choice === "discard") {
          document.current = document.saved;
          setInvalidated({ paths: [path] });
          if (activePath.current === path) {
            setFileContent(document.saved);
            setContentRevision((revision) => revision + 1);
          }
        }
      }
      return true;
    } finally { guarding.current = false; }
  }, [saveFile]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (saving.current || [...documents.current.values()].some((document) => document.current !== document.saved)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (isTauri()) {
      const appWindow = getCurrentWindow();
      void appWindow.onCloseRequested(async (event) => {
        event.preventDefault();
        if (await confirmLeaving([...documents.current.keys()])) {
          try { await appWindow.destroy(); }
          catch (error) { setSaveError(getUserMessage(error, "Could not close the window. Try again.")); }
        }
      }).then((stop) => { if (disposed) stop(); else unlisten = stop; })
        .catch((error) => setSaveError(getUserMessage(error, "Could not protect unsaved changes. Restart the app.")));
    }
    return () => { disposed = true; unlisten?.(); window.removeEventListener("beforeunload", beforeUnload); };
  }, [confirmLeaving]);

  useEffect(() => {
    const handleRefresh = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== "r") return;
      event.preventDefault();
      // In xterm, Ctrl+R belongs to the shell's history search.
      if (event.target instanceof Element && event.target.closest(".xterm")) return;
      if (event.repeat || !folderPath) return;
      bumpGitStatus();
      if (sidebarMode === "source") void refreshSourceControl();
      else setTreeRefresh((revision) => revision + 1);
    };
    window.addEventListener("keydown", handleRefresh, true);
    return () => window.removeEventListener("keydown", handleRefresh, true);
  }, [folderPath, sidebarMode, bumpGitStatus, refreshSourceControl]);

  useEffect(() => {
    const handleSave = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!previewType) void saveFile();
      }
    };
    window.addEventListener("keydown", handleSave);
    return () => window.removeEventListener("keydown", handleSave);
  }, [previewType, saveFile]);

  useEffect(() => {
    const handleQuickOpen = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== "p") return;
      if (event.target instanceof Element && event.target.closest(".xterm")) return;
      event.preventDefault();
      if (!event.repeat) showQuickOpen();
    };
    window.addEventListener("keydown", handleQuickOpen, true);
    return () => window.removeEventListener("keydown", handleQuickOpen, true);
  }, [showQuickOpen]);

  useEffect(() => {
    if (!fileMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!fileMenuRef.current?.contains(event.target as Node)) setFileMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFileMenuOpen(false);
        fileMenuButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [fileMenuOpen]);

  const fileTabId = (path: string) => `file-tab-${encodeURIComponent(path)}`;

  async function openFile(path: string) {
    if (changingEntry.current) return;
    const normalized = normalizePath(path);
    const existing = openTabs.find((tab) => normalizePath(tab) === normalized);
    if (!existing) setOpenTabs((tabs) => tabs.includes(path) ? tabs : [...tabs, path]);
    await activateFile(existing ?? path);
  }

  async function activateFile(path: string, viewSource?: boolean) {
    const request = ++readRequest.current;
    if (path === activePath.current && viewSource === undefined) {
      setLoadingPath(null);
      setFileError(null);
      return;
    }
    const preview = !viewSource && imageMediaType(path) !== undefined;
    let document = preview ? undefined : documents.current.get(path);
    setLoadingPath(preview || document ? null : path);
    setFileError(null);
    try {
      if (!preview && !document) {
        const content = await invoke<string>("read_file", { path });
        if (request !== readRequest.current) return;
        document = { saved: content, current: content };
        documents.current.set(path, document);
      }
      activePath.current = path;
      setFilePath(path);
      setFileContent(document?.current ?? "");
      setShowImageSource(viewSource === true);
      setContentRevision((revision) => revision + 1);
    } catch (error) {
      if (request === readRequest.current) {
        setFileError(getUserMessage(error, "Could not open the file. Try again."));
      }
    } finally {
      if (request === readRequest.current) setLoadingPath(null);
    }
  }

  async function closeTab(path: string) {
    const leaving = await confirmLeaving([path]);
    if (!leaving) return;
    if (loadingPath === path) {
      readRequest.current++;
      setLoadingPath(null);
    }
    const index = openTabs.indexOf(path);
    const next = openTabs.filter((tab) => tab !== path);
    setOpenTabs(next);
    if (activePath.current === path) {
      const neighbor = next[Math.min(Math.max(index, 0), next.length - 1)];
      if (neighbor !== undefined) {
        await activateFile(neighbor);
      } else {
        activePath.current = null;
        setFilePath(null);
        setFileContent("");
        setFileError(null);
      }
    }
  }

  async function changeTreeEntry(path: string, operation: () => Promise<boolean>) {
    const affected = (file: string) => isInsideFolder(path, file);
    if (saving.current) throw new Error("Wait for the current save to finish.");
    if (!await confirmLeaving([...documents.current.keys()].filter(affected))) return null;

    changingEntry.current = true;
    setEntryChangePending(true);
    try {
      const changed = await operation();
      if (!changed) return false;
      const invalid = [...documents.current.keys()].filter(affected);
      for (const file of invalid) documents.current.delete(file);
      if (invalid.length) setInvalidated({ paths: invalid });
      if (loadingPath && affected(loadingPath)) {
        readRequest.current++;
        setLoadingPath(null);
      }
      const remaining = openTabs.filter((file) => !affected(file));
      if (remaining.length !== openTabs.length) setOpenTabs(remaining);
      if (activePath.current && affected(activePath.current)) {
        activePath.current = null;
        setFilePath(null);
        setFileContent("");
        setFileError(null);
        if (remaining[0]) await activateFile(remaining[0]);
      }
      return true;
    } finally {
      changingEntry.current = false;
      setEntryChangePending(false);
    }
  }

  function startCreation(kind: "file" | "folder") {
    if (!folderPath) return;
    setSidebarMode("files");
    setSidebarVisible(true);
    setCreation({ kind });
  }

  async function selectPath(directory: boolean) {
    if (dialogActive.current) return;
    setDialogError(null);
    if (!isTauri()) {
      setDialogError("Open the desktop app to use native file and folder dialogs.");
      return;
    }
    dialogActive.current = true;
    setDialogPending(true);
    try {
      const selected = await open({
        directory,
        recursive: directory,
        multiple: false,
        title: directory ? "Open Folder" : "Open File",
      });
      if (selected !== null) {
        if (directory) {
          if (!await confirmLeaving([...documents.current.keys()])) return;
          setFolderPath(selected);
          setTerminals((current) => current.map((tab) => tab.detached || tab.prompt ? tab : { ...tab, cwd: selected }));
          setSidebarVisible(true);
        } else {
          void openFile(selected);
        }
      }
    } catch (error) {
      setDialogError(getUserMessage(error, `Could not open the ${directory ? "folder" : "file"} dialog. Try again.`));
    } finally {
      dialogActive.current = false;
      setDialogPending(false);
    }
  }
  const sidebarToggle = (
    <button
      aria-label={sidebarVisible ? "Hide sidebar" : "Show sidebar"}
      title={sidebarVisible ? "Hide sidebar" : "Show sidebar"}
      aria-controls="files-panel"
      aria-expanded={sidebarVisible}
      onClick={() => setSidebarVisible(!sidebarVisible)}
    >
      <HugeiconsIcon icon={SidebarLeftIcon} size={16} aria-hidden="true" focusable="false" />
    </button>
  );



  return (
    <div className="ide">
      <h1 className="sr-only">Sprig</h1>
      {quickOpenVisible && folderPath && <QuickOpen
        key={folderPath}
        folder={folderPath}
        onSelect={(path) => void openFile(path)}
        onDismiss={() => setQuickOpenVisible(false)}
      />}
      <dialog ref={prompt} className="app-dialog confirmation-dialog" aria-labelledby="unsaved-title" onCancel={(event) => { event.preventDefault(); respond("cancel"); }}>
        <h2 id="unsaved-title">Save changes?</h2>
        <p>{promptPath}</p>
        <p>Save your edits or discard them before continuing.</p>
        <div className="confirmation-dialog-actions">
          <button className="confirmation-primary" onClick={() => respond("save")}>Save</button>
          <button className="confirmation-discard" onClick={() => respond("discard")}>Discard</button>
          <button autoFocus onClick={() => respond("cancel")}>Cancel</button>
        </div>
      </dialog>
      {dragGhost && (
        <div ref={dragGhostRef} className="terminal-drag-ghost" style={{ transform: "translate(-1000px, -1000px)" }} aria-hidden="true">
          <HugeiconsIcon icon={CommandLineIcon} size={16} aria-hidden="true" focusable="false" />
          <span className="terminal-drag-ghost-name">{dragGhost.name}</span>
        </div>
      )}
      <header
        className={windows ? "toolbar toolbar--windows" : "toolbar"}
        style={windows && sidebarVisible ? { gridTemplateColumns: `${sidebarWidth}% minmax(0, 1fr)` } : undefined}
      >
        <div className={windows && sidebarVisible ? "toolbar-leading toolbar-leading--split" : "toolbar-leading"}>
          <WindowControls />
          <div className="file-actions" aria-label="File actions" ref={fileMenuRef}>
            <button
              ref={fileMenuButton}
              aria-label={fileMenuOpen ? "Close file menu" : "Open file menu"}
              aria-haspopup="menu"
              aria-expanded={fileMenuOpen}
              aria-controls="file-menu"
              title="File menu"
              onClick={() => setFileMenuOpen((open) => !open)}
            >
              <HugeiconsIcon icon={Menu01Icon} size={16} aria-hidden="true" focusable="false" />
            </button>
            {fileMenuOpen && (
              <div className="file-menu" id="file-menu" role="menu" aria-label="File actions">
                <button role="menuitem" disabled={dialogPending || !folderPath} onClick={() => { setFileMenuOpen(false); startCreation("file"); }}>
                  <HugeiconsIcon icon={PlusSignIcon} size={16} aria-hidden="true" focusable="false" />
                  New File
                </button>
                <button role="menuitem" disabled={dialogPending || !folderPath} onClick={() => { setFileMenuOpen(false); startCreation("folder"); }}>
                  <HugeiconsIcon icon={Folder01Icon} size={16} aria-hidden="true" focusable="false" />
                  New Folder
                </button>
                <button role="menuitem" disabled={!filePath || !!previewType || savePending} onClick={() => { setFileMenuOpen(false); void saveFile(); }}>
                  <HugeiconsIcon icon={SaveIcon} size={16} aria-hidden="true" focusable="false" />
                  {savePending ? "Saving..." : "Save"}
                </button>
                <button role="menuitem" disabled={dialogPending} onClick={() => { setFileMenuOpen(false); void selectPath(false); }}>
                  <HugeiconsIcon icon={File01Icon} size={16} aria-hidden="true" focusable="false" />
                  Open File
                </button>
                <button role="menuitem" disabled={dialogPending} onClick={() => { setFileMenuOpen(false); void selectPath(true); }}>
                  <HugeiconsIcon icon={FolderOpenIcon} size={16} aria-hidden="true" focusable="false" />
                  Open Folder
                </button>
                <button role="menuitem" disabled={dialogPending || !folderPath} aria-keyshortcuts="Control+P Meta+P" title={folderPath ? "Quick Open (Ctrl+P)" : "Open a folder first"} onClick={() => {
                  fileMenuButton.current?.focus();
                  showQuickOpen();
                }}>
                  <HugeiconsIcon icon={File01Icon} size={16} aria-hidden="true" focusable="false" />
                  Quick Open
                </button>
                <button role="menuitem" disabled={windowPending} onClick={() => { setFileMenuOpen(false); void openNewWindow("editor"); }}>
                  <HugeiconsIcon icon={WindowsNewIcon} size={16} aria-hidden="true" focusable="false" />
                  New Window
                </button>
              </div>
            )}
            {dialogPending && <span className="toolbar-note" role="status">Dialog open…</span>}
          </div>
          {windows && <div className="panel-actions">{sidebarToggle}</div>}
        </div>
        <div className="toolbar-main">
          <div
            className="toolbar-spacer"
            data-tauri-drag-region
            aria-hidden="true"
            onDoubleClick={() => { if (isTauri()) void getCurrentWindow().toggleMaximize().catch(() => {}); }}
          />
          <div className="panel-actions" aria-label="Panel visibility">
            {!windows && sidebarToggle}
            <button
              aria-label={terminalVisible ? "Hide terminal" : "Show terminal"}
              title={terminalVisible ? "Hide terminal" : "Show terminal"}
              aria-controls="terminal-panel"
              aria-expanded={terminalVisible}
              onClick={() => setTerminalVisible(!terminalVisible)}
            >
              <HugeiconsIcon icon={TerminalIcon} size={16} aria-hidden="true" focusable="false" />
            </button>
          </div>
        </div>
      </header>

      {dialogError && (
        <div className="dialog-error" role="alert">
          <span>{dialogError}</span>
          <button type="button" onClick={() => setDialogError(null)}>Dismiss</button>
        </div>
      )}
      <div className="workspace" style={{ gridTemplateColumns: sidebarVisible ? `${sidebarWidth}% 4px minmax(0, 1fr)` : "minmax(0, 1fr)" }}>
        <aside id="files-panel" className="sidebar" hidden={!sidebarVisible} aria-labelledby="files-heading">
          <div className="panel-header">
            <h2 id="files-heading">{sidebarMode === "files" ? "Files" : "Source Control"}</h2>
            {sidebarMode === "files" && <div className="creation-actions">
              <button type="button" disabled={!folderPath} title="New file" aria-label="New file" onClick={() => startCreation("file")}>
                <HugeiconsIcon icon={FilePlusIcon} size={16} aria-hidden="true" focusable="false" />
              </button>
              <button type="button" disabled={!folderPath} title="New folder" aria-label="New folder" onClick={() => startCreation("folder")}>
                <HugeiconsIcon icon={FolderPlusIcon} size={16} aria-hidden="true" focusable="false" />
              </button>
            </div>}
          </div>
          <div className="sidebar-content">
            {sidebarMode === "source" ? <SourceControl control={sourceControl} path={folderPath} /> : folderPath ? <FolderTree key={folderPath} path={folderPath} name={folderName ?? folderPath} activePath={filePath} onOpenFile={openFile} changeEntry={changeTreeEntry} creation={creation} onCreationDone={() => { setCreation(null); bumpGitStatus(); }} changedPaths={changedPaths} refreshToken={treeRefresh} onFilesChanged={bumpGitStatus} /> : (
              <div className="sidebar-empty">
                <p>No folder open.</p>
                <p>Choose a folder to browse files and start editing.</p>
                <button type="button" className="sidebar-empty-action" disabled={dialogPending} onClick={() => void selectPath(true)}>Open folder</button>
              </div>
            )}
          </div>
          <div className="sidebar-switch" aria-label="Sidebar controls">
            <button
              type="button"
              aria-pressed={sidebarMode === "files"}
              aria-label="Files"
              title="Files"
              onClick={() => setSidebarMode("files")}
            >
              <HugeiconsIcon icon={File01Icon} size={16} aria-hidden="true" focusable="false" />
            </button>
            <button
              type="button"
              aria-pressed={sidebarMode === "source"}
              aria-label="Source Control"
              title="Source Control"
              onClick={() => setSidebarMode("source")}
            >
              <HugeiconsIcon icon={GitBranchIcon} size={16} aria-hidden="true" focusable="false" />
            </button>
            <button type="button" disabled={windowPending} aria-label="Open browser" title="Open browser" onClick={() => void openNewWindow("browser")}>
              <HugeiconsIcon icon={Globe02Icon} size={16} aria-hidden="true" focusable="false" />
            </button>
          </div>
        </aside>
        {sidebarVisible && <ResizeHandle panel="files-panel" label="Resize sidebar" orientation="vertical" value={sidebarWidth} onResize={setSidebarWidth} />}

        <main className="workbench" style={{ gridTemplateRows: terminalVisible ? `minmax(0, 1fr) 4px ${terminalHeight}%` : "minmax(0, 1fr)" }}>
          {sidebarMode === "source" && <CommitHistory control={sourceControl} />}
          <section id="editor-pane" className="editor" inert={entryChangePending} style={sidebarMode === "source" ? { display: "none" } : undefined} role="tabpanel" aria-labelledby={filePath ? fileTabId(filePath) : "editor-heading"}>
            <div className="panel-header">
              <h2 id="editor-heading">Editor</h2>
              {openTabs.length > 0 && (
                <div className="file-tabs" role="tablist" aria-label="Open files">
                  {openTabs.map((tabPath) => {
                    const doc = documents.current.get(tabPath);
                    const dirty = doc ? doc.current !== doc.saved : false;
                    const selected = tabPath === filePath;
                    const name = tabPath.split(/[\\/]/).filter(Boolean).pop() ?? tabPath;
                    const id = fileTabId(tabPath);
                    return (
                      <div key={tabPath} className={`file-tab${selected ? " file-tab--active" : ""}`}>
                        <button
                          role="tab"
                          id={id}
                          aria-selected={selected}
                          aria-controls="editor-pane"
                          tabIndex={selected ? 0 : -1}
                          className="file-tab-select"
                          title={tabPath}
                          onClick={() => void activateFile(tabPath)}
                          onKeyDown={(event) => {
                            const current = openTabs.indexOf(tabPath);
                            let target: number | null = null;
                            if (event.key === "ArrowRight") target = (current + 1) % openTabs.length;
                            else if (event.key === "ArrowLeft") target = (current - 1 + openTabs.length) % openTabs.length;
                            else if (event.key === "Home") target = 0;
                            else if (event.key === "End") target = openTabs.length - 1;
                            if (target !== null) {
                              event.preventDefault();
                              void activateFile(openTabs[target]);
                              document.getElementById(fileTabId(openTabs[target]))?.focus();
                            }
                          }}
                        >
                          {dirty && <span className="file-tab-dot" role="img" aria-label="Unsaved changes" />}
                          <FileTypeIcon name={name} />
                          <span className="file-tab-name">{name}</span>
                        </button>
                        <button className="file-tab-close" aria-label={`Close ${name}`} title={`Close ${name}`} onClick={() => void closeTab(tabPath)}>
                          <HugeiconsIcon icon={MultiplicationSignIcon} size={16} aria-hidden="true" focusable="false" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {filePath && imageType === "image/svg+xml" && (
                <button className="image-view-toggle" type="button" disabled={loadingPath === filePath} onClick={() => void activateFile(filePath, !!previewType)}>
                  {previewType ? "Show Source" : "Show Preview"}
                </button>
              )}
              {filePath && !previewType && <CursorPosition ref={cursorPosition} />}
            </div>
            {loadingPath && <p className="file-message" role="status">Opening {loadingPath}...</p>}
            {fileError && (
              <div className="file-error">
                <div role="alert"><strong><HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />File could not be opened</strong><p>{fileError}</p><p>Your current edits are unchanged. Check the file and try opening it again.</p></div>
                <button aria-label="Dismiss file error" onClick={() => setFileError(null)}>Dismiss</button>
              </div>
            )}
            {saveError && (
              <div className="file-error">
                <div role="alert"><strong><HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />Action failed</strong><p>{saveError}</p><p>Your unsaved edits remain in memory.</p></div>
                <button aria-label="Dismiss save error" onClick={() => setSaveError(null)}>Dismiss</button>
              </div>
            )}
            {filePath && (
              <>
                <Suspense fallback={null}>
                  <CodeEditor content={fileContent} path={previewType ? null : filePath} onChange={updateContent} onPositionChange={setCursorPosition} invalidated={invalidated} />
                </Suspense>
                {previewType && <ImagePreview key={filePath} path={filePath} mediaType={previewType} source={previewType === "image/svg+xml" ? documents.current.get(filePath)?.current : undefined} />}
              </>
            )}
            {workspaceReady && <div className="composer-main" hidden={!!filePath}>
              <Composer folder={folderPath} chooseFolder={() => void selectPath(true)} onSend={sendPrompt} />
            </div>}
          </section>

          {terminalVisible && <ResizeHandle panel="terminal-panel" label="Resize terminal" orientation="horizontal" value={terminalHeight} onResize={setTerminalHeight} />}
          <section id="terminal-panel" className="terminal" hidden={!terminalVisible} aria-labelledby="terminal-heading">
            <div className="panel-header">
              <h2 id="terminal-heading">Terminal</h2>
              <div className="terminal-tabs" role="tablist" aria-label="Terminal sessions">
                {dockedTerminals.map((tab) => {
                  const selected = tab.id === selectedTerminalId;
                  return (
                    <div key={tab.id} className={`terminal-tab${selected ? " terminal-tab--active" : ""}`}>
                      <button
                        role="tab"
                        id={`terminal-tab-${tab.id}`}
                        aria-selected={selected}
                        aria-controls={`terminal-pane-${tab.id}`}
                        tabIndex={selected ? 0 : -1}
                        className="terminal-tab-select"
                        title={`${tab.cwd ?? tab.name} — drag the tab outside the window to move it into its own window`}
                        onPointerDown={(event) => startTerminalDrag(event, tab)}
                        onPointerMove={moveTerminalDrag}
                        onPointerUp={(event) => endTerminalDrag(event, true)}
                        onPointerCancel={(event) => endTerminalDrag(event, false)}
                        onLostPointerCapture={cancelTerminalDrag}
                        onClick={() => {
                          if (Date.now() < suppressTabClickUntil.current) return;
                          setActiveTerminalId(tab.id);
                        }}
                        onKeyDown={(event) => {
                          const index = dockedTerminals.findIndex((item) => item.id === tab.id);
                          let target: TerminalTab | undefined;
                          if (event.key === "ArrowRight") target = dockedTerminals[(index + 1) % dockedTerminals.length];
                          else if (event.key === "ArrowLeft") target = dockedTerminals[(index - 1 + dockedTerminals.length) % dockedTerminals.length];
                          else if (event.key === "Home") target = dockedTerminals[0];
                          else if (event.key === "End") target = dockedTerminals[dockedTerminals.length - 1];
                          if (target) {
                            event.preventDefault();
                            setActiveTerminalId(target.id);
                            focusTerminalTab(target.id);
                          }
                        }}
                      >
                        <TerminalTabIcon value={tab.icon} />
                        {tab.name}
                      </button>
                      <button className="terminal-tab-add terminal-tab-popout" aria-label={`Pop out ${tab.name}`} title="Move terminal into a shared window" onClick={() => requestPopOut(tab.id)}>
                        <HugeiconsIcon icon={ArrowUpRightIcon} size={16} aria-hidden="true" focusable="false" />
                      </button>
                      <button className="terminal-tab-close" aria-label={`Close ${tab.name}`} title={`Close ${tab.name}`} onClick={() => closeTerminal(tab.id)}>
                        <HugeiconsIcon icon={MultiplicationSignIcon} size={16} aria-hidden="true" focusable="false" />
                      </button>
                    </div>
                  );
                })}
                <button
                  className="terminal-tab-add"
                  aria-label="New terminal"
                  title="New terminal"
                  onClick={addTerminal}
                >
                  <HugeiconsIcon icon={PlusSignIcon} size={16} aria-hidden="true" focusable="false" />
                </button>
              </div>
            </div>
            <div className="terminal-panes">
              {/* Wait for the restored folder so the shell starts in it. */}
              {workspaceReady && terminals.map((tab) => (
                <div
                  key={tab.id}
                  role="tabpanel"
                  id={`terminal-pane-${tab.id}`}
                  aria-labelledby={`terminal-tab-${tab.id}`}
                  hidden={tab.detached || tab.id !== selectedTerminalId}
                  className="terminal-pane"
                >
                  <TerminalPanel prompt={tab.prompt} onStart={tab.onStart} cwd={tab.cwd} name={tab.name} onIconChange={(icon) => {
                    setTerminals((current) => {
                      const index = current.findIndex((item) => item.id === tab.id);
                      if (index < 0 || current[index].icon === icon) return current;
                      const next = [...current];
                      next[index] = { ...current[index], icon };
                      return next;
                    });
                  }} ref={(view) => { if (view) terminalViews.current.set(tab.id, view); else terminalViews.current.delete(tab.id); }} onSessionReady={(sessionId) => {
                    setTerminals((current) => current.map((item) => item.id === tab.id ? { ...item, sessionId } : item));
                  }} onCloseRequested={() => closeTerminal(tab.id)} onDetachedChange={(detached) => {
                    setTerminals((current) => current.map((item) => item.id === tab.id ? { ...item, detached } : item));
                    setPendingDetach((current) => current.filter((id) => id !== tab.id));
                    if (!detached) { setActiveTerminalId(tab.id); setTerminalVisible(true); }
                  }} />
                </div>
              ))}
              {dockedTerminals.length === 0 && (
                <div className="terminal-empty">
                  <p>{terminals.length ? "Terminals are open in separate app windows. Close those windows to dock them here." : "Open a terminal to run commands."}</p>
                  <button className="terminal-empty-action" onClick={addTerminal}>Open Terminal</button>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;
