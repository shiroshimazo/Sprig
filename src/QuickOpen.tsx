import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, MultiplicationSignIcon } from "@hugeicons/core-free-icons";
import FileTypeIcon from "./FileTypeIcon";
import { quickOpenResults, type WorkspaceFile } from "./quickOpenFiles";
import { getSearchQueryError } from "./Validation";
import "./QuickOpen.css";

const VISIBLE_RESULTS = 100;

export default function QuickOpen({ folder, onSelect, onDismiss }: {
  folder: string;
  onSelect: (path: string) => void;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const request = useRef<Promise<WorkspaceFile[]> | null>(null);
  const [files, setFiles] = useState<WorkspaceFile[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const queryError = getSearchQueryError(query);
  const validQuery = queryError ? null : query;
  const { results, total } = useMemo(() => validQuery === null
    ? { results: [], total: 0 }
    : quickOpenResults(files ?? [], validQuery, VISIBLE_RESULTS), [files, validQuery]);

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    input.current?.focus();
    return () => modal.close();
  }, []);

  useEffect(() => {
    let active = true;
    request.current ??= invoke<WorkspaceFile[]>("list_workspace_files", { path: folder });
    void request.current.then(
      (entries) => { if (active) setFiles(entries); },
      () => { if (active) setLoadError(true); },
    );
    return () => { active = false; };
  }, [folder, attempt]);

  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: "nearest" });
  }, [results, selected]);

  function dismiss() {
    dialog.current?.close();
    onDismiss();
  }

  function choose(path: string) {
    dismiss();
    onSelect(path);
  }

  function retry() {
    request.current = null;
    setLoadError(false);
    setFiles(null);
    setAttempt((count) => count + 1);
  }

  function clearSearch() {
    setQuery("");
    setSelected(0);
    input.current?.focus();
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelected((index) => (index + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(results[selected].path);
    }
  }

  return (
    <dialog ref={dialog} className="app-dialog quick-open" aria-labelledby="quick-open-heading" onCancel={(event) => {
      event.preventDefault();
      dismiss();
    }}>
      <div className="quick-open-header">
        <h2 id="quick-open-heading">Quick Open</h2>
        <button type="button" className="quick-open-close" aria-label="Close Quick Open" title="Close (Esc)" onClick={dismiss}>
          <HugeiconsIcon icon={MultiplicationSignIcon} size={16} aria-hidden="true" focusable="false" />
        </button>
      </div>
      <div className="quick-open-field">
        <label htmlFor="quick-open-query">Search files</label>
        <input
          ref={input}
          id="quick-open-query"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="quick-open-results"
          aria-expanded={results.length > 0}
          aria-activedescendant={results.length ? `quick-open-result-${selected}` : undefined}
          aria-invalid={queryError ? true : undefined}
          aria-describedby={queryError ? "quick-open-query-error" : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Search by filename"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={navigate}
        />
        {queryError && <p id="quick-open-query-error" className="quick-open-error" role="alert">
          <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
          <span>{queryError}</span>
        </p>}
      </div>
      {loadError ? <div className="quick-open-state">
          <p className="quick-open-state-error" role="alert">
            <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
            <span>Could not list workspace files. Try again.</span>
          </p>
          <button type="button" onClick={retry}>Retry</button>
        </div>
        : files === null ? <p className="quick-open-status" role="status">Loading files…</p>
        : queryError ? null
        : files.length === 0 ? <div className="quick-open-state">
          <p role="status">No files in this folder.</p>
          <button type="button" onClick={retry}>Refresh</button>
        </div>
        : results.length === 0 ? <div className="quick-open-state">
          <p role="status">No files match your search.</p>
          <button type="button" onClick={clearSearch}>Clear search</button>
        </div>
        : null}
      <ul id="quick-open-results" role="listbox" aria-label="Workspace files" hidden={!results.length}>
        {results.map((file, index) => (
          <li
            key={file.path}
            id={`quick-open-result-${index}`}
            ref={index === selected ? activeOption : undefined}
            role="option"
            aria-selected={index === selected}
            title={file.relativePath}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(file.path)}
          >
            <FileTypeIcon name={file.name} />
            <span>{file.name}</span>
            {file.relativePath !== file.name && <span className="quick-open-path">{file.relativePath}</span>}
          </li>
        ))}
      </ul>
      {total > results.length && <p className="quick-open-note" role="status">Showing {results.length} of {total} matches. Keep typing to narrow results.</p>}
    </dialog>
  );
}
