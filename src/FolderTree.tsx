import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon } from "@hugeicons/core-free-icons";
import { FileTree, FileTreeFile, FileTreeFolder } from "./components/motion/file-tree";
import { toast } from "./components/ui/toast-stack";
import FileTypeIcon from "./FileTypeIcon";
import FileTreeMenu, { type ChangeTreeEntry, type FileTreeMenuTarget } from "./FileTreeMenu";
import { changedTreePaths, isInsideFolder, normalizePath } from "./filePaths";
import { ENTRY_NAME_HINT, getEntryNameCharacterError, getEntryNameError, trimEntryName, VALIDATION_TOAST_MESSAGE } from "./Validation";
import { getUserMessage } from "./UserMessage";

export type FileEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
};

type CacheEntry = {
  entries?: FileEntry[];
  error?: string;
  loading: boolean;
};

type FolderTreeProps = {
  path: string;
  activePath: string | null;
  onOpenFile: (path: string) => void;
  changeEntry: ChangeTreeEntry;
  creation: { kind: "file" | "folder" } | null;
  onCreationDone: () => void;
  changedPaths?: string[];
  refreshToken?: number;
  onFilesChanged?: () => void;
};

type FsChangedPayload = { paths?: string[] };

const RETRY_SUFFIX = "::retry";
const LOADING_SUFFIX = "::loading";
const EMPTY_SUFFIX = "::empty";
// Disk changes arrive in bursts (a copy, a checkout, a build), so the tree
// waits for the burst to settle before it re-reads the folders.
// The native watcher already collects the first 40 ms of a burst.
const RELOAD_DEBOUNCE_MS = 80;

function isContextMenuTarget(target: EventTarget | null) {
  return target instanceof Element && !!target.closest(".context-menu");
}

export default function FolderTree({ path, activePath, onOpenFile, changeEntry, creation, onCreationDone, changedPaths = [], refreshToken, onFilesChanged }: FolderTreeProps) {
  const cache = useRef(new Map<string, CacheEntry>());
  const pending = useRef(new Set<string>());
  const reload = useRef(new Set<string>());
  const lastCreation = useRef<typeof creation>(null);
  const selectedFolder = useRef(path);
  // The workspace root bounds the watcher, so it is also the fallback
  // boundary when a changed path matches no loaded folder.
  const rootPath = useRef(path);
  rootPath.current = path;
  // The parent may hand over a new callback on every render, so the disk
  // listener reads it from a ref instead of resubscribing.
  const filesChanged = useRef(onFilesChanged);
  filesChanged.current = onFilesChanged;
  // Folders that have to be re-read once the current burst of disk changes
  // settles, and the timer of that burst.
  const queued = useRef(new Set<string>());
  const debounce = useRef<number | null>(null);
  const [draft, setDraft] = useState<{ parent: string; kind: "file" | "folder" } | null>(null);
  const [menu, setMenu] = useState<FileTreeMenuTarget | null>(null);
  const [rename, setRename] = useState<{ path: string; name: string; submit: (name: string, onError: (message: string) => void) => Promise<boolean> } | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renameTouched, setRenameTouched] = useState(false);
  const [renameCharacterError, setRenameCharacterError] = useState<string | null>(null);
  const [renameServerError, setRenameServerError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const renamingRef = useRef(false);
  const renameInput = useRef<HTMLInputElement>(null);
  const [entryName, setEntryName] = useState("");
  const [creationTouched, setCreationTouched] = useState(false);
  const [creationCharacterError, setCreationCharacterError] = useState<string | null>(null);
  const [creationServerError, setCreationServerError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((version) => version + 1), []);
  const creationFieldId = useId();
  const renameFieldId = useId();
  const creationInputId = `${creationFieldId}-input`;
  const creationHintId = `${creationFieldId}-hint`;
  const creationErrorId = `${creationFieldId}-error`;
  const renameInputId = `${renameFieldId}-input`;
  const renameHintId = `${renameFieldId}-hint`;
  const renameErrorId = `${renameFieldId}-error`;
  const creationError = creationCharacterError ?? creationServerError ?? (creationTouched ? getEntryNameError(entryName) : null);
  const renameError = renameCharacterError ?? renameServerError ?? (renameTouched ? getEntryNameError(renameName) : null);

  // A file is marked when it has changes that are not committed yet. A folder
  // is marked when it holds a file with such changes.
  const changed = useMemo(() => changedTreePaths(changedPaths), [changedPaths]);
  const expanded = useMemo(() => new Set(expandedIds), [expandedIds]);

  const load = useCallback(async (folder: string): Promise<void> => {
    if (pending.current.has(folder)) return;
    pending.current.add(folder);
    const previous = cache.current.get(folder);
    const loading = { entries: previous?.entries, loading: true };
    cache.current.set(folder, loading);
    bump();
    try {
      const entries = await invoke<FileEntry[]>("list_directory", { path: folder });
      if (cache.current.get(folder) === loading) cache.current.set(folder, { entries, loading: false });
    } catch (cause) {
      if (cache.current.get(folder) === loading) {
        cache.current.set(folder, { error: getUserMessage(cause, "Could not load folder. Try again."), loading: false });
      }
    } finally {
      pending.current.delete(folder);
      bump();
      if (reload.current.delete(folder)) void load(folder);
    }
  }, [bump]);

  // Re-reads a folder. When a load is already running the folder goes into
  // the reload set, so it is listed again once the running load finishes.
  const reloadFolder = useCallback((folder: string) => {
    if (pending.current.has(folder)) {
      reload.current.add(folder);
      return;
    }
    void load(folder);
  }, [load]);

  // A burst of disk changes collapses into a single pass over the folders.
  const flush = useCallback(() => {
    debounce.current = null;
    const folders = [...queued.current];
    queued.current.clear();
    for (const folder of folders) reloadFolder(folder);
    filesChanged.current?.();
  }, [reloadFolder]);

  const queueReload = useCallback((folders: Iterable<string>) => {
    for (const folder of folders) queued.current.add(folder);
    if (debounce.current !== null) window.clearTimeout(debounce.current);
    debounce.current = window.setTimeout(flush, RELOAD_DEBOUNCE_MS);
  }, [flush]);

  // Works out which of the already loaded folders a disk change touches and
  // queues them for a re-read.
  const handleDiskChange = useCallback((changed: string[]) => {
    if (!changed.length) return;
    const touched = changedTreePaths(changed.map(normalizePath));
    const affected = [...cache.current.keys()].filter((folder) =>
      touched.has(normalizePath(folder)) ||
      (folder === rootPath.current && changed.some((target) => isInsideFolder(folder, target))));
    queueReload(affected);
  }, [queueReload]);

  function entriesChanged(paths: string[], removed?: string) {
    if (removed) {
      const affected = (entry: string) => isInsideFolder(removed, entry);
      for (const folder of cache.current.keys()) {
        if (!affected(folder)) continue;
        cache.current.delete(folder);
        queued.current.delete(folder);
        reload.current.delete(folder);
      }
      setExpandedIds((ids) => ids.filter((id) => !affected(id)));
      if (affected(selectedFolder.current)) selectedFolder.current = path;
      if (draft && affected(draft.parent)) {
        setDraft(null);
        onCreationDone();
      }
    }
    handleDiskChange(paths);
  }

  // Watch the workspace so changes on disk reach the tree. A watcher that
  // fails must never break the tree, so its errors are ignored.
  useEffect(() => {
    if (!isTauri()) return;
    void invoke("watch_folder", { path }).catch(() => {});
    return () => { void invoke("unwatch_folder", { path }).catch(() => {}); };
  }, [path]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void getCurrentWebviewWindow().listen<FsChangedPayload>("fs-changed", ({ payload }) => {
      handleDiskChange(payload?.paths ?? []);
    }).then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [handleDiskChange]);

  // A pending reload must not fire after the tree is gone.
  useEffect(() => () => {
    if (debounce.current !== null) window.clearTimeout(debounce.current);
  }, []);

  useEffect(() => { void load(path); }, [path, load]);

  // The manual refresh only re-reads the folders that are already loaded, so
  // the tree keeps its expansion, its selection and its open file.
  useEffect(() => {
    if (!refreshToken) return;
    for (const folder of cache.current.keys()) reloadFolder(folder);
  }, [refreshToken, reloadFolder]);

  useEffect(() => {
    if (!creation || creation === lastCreation.current || creatingRef.current) return;
    lastCreation.current = creation;
    const parent = selectedFolder.current;
    setDraft({ parent, kind: creation.kind });
    setEntryName("");
    setCreationTouched(false);
    setCreationCharacterError(null);
    setCreationServerError(null);
    setExpandedIds((ids) => ids.includes(parent) ? ids : [...ids, parent]);
    if (!cache.current.has(parent)) void load(parent);
  }, [creation, load]);

  useEffect(() => { if (draft && !creating) input.current?.focus(); }, [draft, creating]);

  useEffect(() => {
    if (!draft && !rename) return;
    function dismissFromMenu(from: EventTarget | null, to: EventTarget | null) {
      if (isContextMenuTarget(to) || !isContextMenuTarget(from)) return;
      if (draft) handleCreationBlur();
      if (rename) handleRenameBlur();
    }
    const onFocusOut = (event: FocusEvent) => {
      if (isContextMenuTarget(event.target)) dismissFromMenu(event.target, event.relatedTarget);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (isContextMenuTarget(document.activeElement)) dismissFromMenu(document.activeElement, event.target);
    };
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [draft, rename, entryName, renameName, onCreationDone]);

  function changeEntryName(nextValue: string) {
    const characterError = getEntryNameCharacterError(nextValue);
    if (characterError) {
      setCreationCharacterError(characterError);
      return;
    }
    setCreationCharacterError(null);
    setCreationServerError(null);
    setEntryName(nextValue);
  }

  function changeRenameName(nextValue: string) {
    const characterError = getEntryNameCharacterError(nextValue);
    if (characterError) {
      setRenameCharacterError(characterError);
      return;
    }
    setRenameCharacterError(null);
    setRenameServerError(null);
    setRenameName(nextValue);
  }

  function handleCreationBlur() {
    if (!draft || creatingRef.current) return;
    if (entryName === "") {
      setDraft(null);
      onCreationDone();
      return;
    }
    setCreationTouched(true);
    setCreationCharacterError(null);
  }

  function handleRenameBlur() {
    if (!rename || renamingRef.current) return;
    if (trimEntryName(renameName) === rename.name) {
      finishRename(renameInput.current?.closest('[role="tree"]') ?? null, false);
      return;
    }
    setRenameTouched(true);
    setRenameCharacterError(null);
  }

  async function submitCreation() {
    if (!draft || creatingRef.current) return;
    setCreationTouched(true);
    setCreationCharacterError(null);
    const name = trimEntryName(entryName);
    if (getEntryNameError(name)) {
      toast.error(VALIDATION_TOAST_MESSAGE);
      input.current?.focus();
      return;
    }
    setCreationServerError(null);
    creatingRef.current = true;
    setCreating(true);
    try {
      const created = await invoke<string>(draft.kind === "file" ? "create_file" : "create_folder", { parent: draft.parent, name });
      toast.success(draft.kind === "file" ? "File created" : "Folder created", name);
      if (pending.current.has(draft.parent)) reload.current.add(draft.parent);
      else await load(draft.parent);
      setDraft(null);
      onCreationDone();
      if (draft.kind === "file") onOpenFile(created);
    } catch (error) {
      setCreationServerError(getUserMessage(error, `Could not create the ${draft.kind}. Try again.`));
    }
    finally { creatingRef.current = false; setCreating(false); }
  }

  const handleExpand = useCallback((next: string[]) => {
    const open = new Set(expandedIds);
    for (const id of next) {
      if (!open.has(id)) {
        const cached = cache.current.get(id);
        if (!cached || cached.error) void load(id);
      }
    }
    setExpandedIds(next);
  }, [expandedIds, load]);

  const handleValueChange = useCallback((value: string) => {
    if (value === path) { selectedFolder.current = path; return; }
    if (value.endsWith(RETRY_SUFFIX)) {
      void load(value.slice(0, -RETRY_SUFFIX.length));
      return;
    }
    if (value.endsWith(LOADING_SUFFIX) || value.endsWith(EMPTY_SUFFIX)) return;
    // Folders are toggled by the tree itself; only open files here.
    for (const cached of cache.current.values()) {
      const hit = cached.entries?.find((entry) => entry.path === value);
      if (hit) {
        selectedFolder.current = hit.isDirectory && !hit.isSymlink ? hit.path : value.slice(0, Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")));
        if (!(hit.isDirectory && !hit.isSymlink)) onOpenFile(value);
        return;
      }
    }
  }, [load, onOpenFile, path]);

  useEffect(() => {
    if (!rename) return;
    renameInput.current?.focus();
    renameInput.current?.select();
  }, [rename]);

  function finishRename(tree: Element | null, changed: boolean) {
    setRename(null);
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const row = changed ? 'button[role="treeitem"]' : 'button[role="treeitem"][tabindex="0"]';
      tree?.querySelector<HTMLButtonElement>(row)?.focus({ preventScroll: true });
    });
  }

  function renameField(entry: FileEntry) {
    if (rename?.path !== entry.path) return null;
    return <form className="inline-create inline-rename" noValidate onSubmit={async (event) => {
      event.preventDefault();
      if (renamingRef.current) return;
      const tree = event.currentTarget.closest('[role="tree"]');
      const name = trimEntryName(renameName);
      if (name === entry.name) { finishRename(tree, false); return; }
      setRenameTouched(true);
      setRenameCharacterError(null);
      if (getEntryNameError(name)) {
        toast.error(VALIDATION_TOAST_MESSAGE);
        renameInput.current?.focus();
        return;
      }
      setRenameServerError(null);
      renamingRef.current = true;
      setRenaming(true);
      try {
        const changed = await rename.submit(name, (message) => {
          setRenameServerError(getUserMessage(message, "Could not rename the item. Try again."));
        });
        if (changed) finishRename(tree, true);
        else requestAnimationFrame(() => renameInput.current?.focus());
      } finally {
        renamingRef.current = false;
        setRenaming(false);
      }
    }} onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape" && !renamingRef.current) {
        event.preventDefault();
        finishRename(event.currentTarget.closest('[role="tree"]'), false);
      }
    }}>
      <div className="inline-create-field">
        <label className="inline-create-label" htmlFor={renameInputId}>Rename to</label>
        <input ref={renameInput} id={renameInputId} placeholder="notes.txt" aria-invalid={!!renameError}
          aria-describedby={renameError ? renameErrorId : renameHintId}
          value={renameName} onChange={(event) => changeRenameName(event.target.value)}
          onBlur={(event) => {
            if (isContextMenuTarget(event.relatedTarget)) return;
            handleRenameBlur();
          }}
          required readOnly={renaming} autoComplete="off" spellCheck={false} />
        {renameError ? (
          <p className="inline-create-error" id={renameErrorId} role="alert">
            <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" className="inline-create-error-icon" />
            {renameError}
          </p>
        ) : (
          <p className="inline-create-hint" id={renameHintId}>{ENTRY_NAME_HINT}</p>
        )}
      </div>
    </form>;
  }

  const renderEntry = (entry: FileEntry): ReactNode => {
    if (entry.isDirectory && !entry.isSymlink) {
      return renderFolder(entry);
    }
    const changedEntry = changed.has(entry.path);
    return (
      <FileTreeFile
        key={entry.path}
        value={entry.path}
        content={renameField(entry)}
        name={entry.name + (entry.isSymlink ? " (link)" : "")}
        icon={<FileTypeIcon name={entry.name} />}
        title={changedEntry ? `${entry.path} — not committed yet` : entry.path}
        className={changedEntry ? "file-tree-row--changed" : undefined}
        onItemMenu={(position) => setMenu({ ...position, entry })}
      />
    );
  };

  const renderContents = (folderPath: string): ReactNode => {
    const cached = cache.current.get(folderPath);
    let children: ReactNode;
    if (folderPath !== path && !expanded.has(folderPath)) {
      children = null;
    } else if (cached?.entries) {
      // A folder that is re-read keeps its entries on screen, so the tree
      // never flickers back to the loading placeholder.
      children = cached.entries.length === 0
        ? <FileTreeFile value={`${folderPath}${EMPTY_SUFFIX}`} name="No files in this folder." disabled />
        : cached.entries.map(renderEntry);
    } else if (cached?.error) {
      children = (
        <FileTreeFile
          value={`${folderPath}${RETRY_SUFFIX}`}
          name="Couldn't load folder. Select to retry."
        />
      );
    } else {
      children = (
        <FileTreeFile value={`${folderPath}${LOADING_SUFFIX}`} name="Loading folder…" disabled />
      );
    }
    return (
      <>
        {draft?.parent === folderPath && <FileTreeFile value={`${folderPath}::create`} name={`New ${draft.kind}`} content={
          <form className="inline-create" noValidate onSubmit={(event) => { event.preventDefault(); void submitCreation(); }} onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape" && !creatingRef.current) { event.preventDefault(); setDraft(null); onCreationDone(); }
          }}>
            <div className="inline-create-field">
              <label className="inline-create-label" htmlFor={creationInputId}>{draft.kind === "file" ? "New file name" : "New folder name"}</label>
              <input ref={input} id={creationInputId} placeholder={draft.kind === "file" ? "notes.txt" : "notes"} aria-invalid={!!creationError} aria-describedby={creationError ? creationErrorId : creationHintId} value={entryName} disabled={creating} onChange={(event) => changeEntryName(event.target.value)} onBlur={(event) => {
                if (isContextMenuTarget(event.relatedTarget)) return;
                handleCreationBlur();
              }} autoComplete="off" spellCheck={false} />
              {creationError ? (
                <p className="inline-create-error" id={creationErrorId} role="alert">
                  <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" className="inline-create-error-icon" />
                  {creationError}
                </p>
              ) : (
                <p className="inline-create-hint" id={creationHintId}>{ENTRY_NAME_HINT}</p>
              )}
            </div>
          </form>
        } />}
        {children}
      </>
    );
  };

  const renderFolder = (entry: FileEntry): ReactNode => {
    const { path: folderPath, name: folderName } = entry;
    const changedFolder = changed.has(folderPath);
    return (
      <FileTreeFolder key={folderPath} value={folderPath} name={folderName} content={renameField(entry)} title={changedFolder ? `${folderPath} — not committed yet` : folderPath} className={changedFolder ? "file-tree-row--changed" : undefined}
        onItemMenu={(position) => setMenu({ ...position, entry })}>
        {renderContents(folderPath)}
      </FileTreeFolder>
    );
  };

  return <>
    <FileTree
      ariaLabel="Folder tree"
      className="workspace-file-tree"
      value={activePath}
      onValueChange={handleValueChange}
      expandedIds={expandedIds}
      onExpandedChange={handleExpand}
      indent={18}
    >
      {renderContents(path)}
    </FileTree>
    <FileTreeMenu root={path} target={menu} dismiss={(restoreFocus) => {
      if (restoreFocus) menu?.opener.focus({ preventScroll: true });
      setMenu(null);
    }} changeEntry={changeEntry} onChanged={entriesChanged} onRename={(entry, submit) => {
      setRename({ path: entry.path, name: entry.name, submit });
      setRenameName(entry.name);
      setRenameTouched(false);
      setRenameCharacterError(null);
      setRenameServerError(null);
    }} />
  </>;
}
