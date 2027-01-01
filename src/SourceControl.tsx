import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, MinusSignIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { COMMIT_MESSAGE_HINT, getCommitMessageError, VALIDATION_TOAST_MESSAGE } from "./Validation";
import { getUserMessage } from "./UserMessage";
import { toast } from "./components/ui/toast-stack";
import "./SourceControl.css";

type Change = { path: string; original: string | null; index: string; worktree: string };
type Commit = { sha: string; subject: string; author: string; date: string };
type Snapshot = { branch: string; changes: Change[]; commits: Commit[] };
type Action = "stage" | "unstage" | "commit" | "push";

const ACTION_FALLBACK: Record<Action, string> = {
  stage: "Could not update staged files. Try again.",
  unstage: "Could not update staged files. Try again.",
  commit: "Could not commit changes. Try again.",
  push: "Could not push commits. Try again.",
};

export function useSourceControl(path: string | null, active: boolean, onChanged?: () => void) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const locked = useRef(false);
  const mutating = useRef(false);
  const refresh = useCallback(async () => {
    if (!path || locked.current || mutating.current) return;
    const request = ++generation.current;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!isTauri()) throw new Error("Open the desktop app to use Source Control.");
      const result = await invoke<Snapshot>("git_snapshot", { path });
      if (request === generation.current) setData(result);
    } catch (error) {
      if (request === generation.current) { setError(getUserMessage(error, "Could not load repository status. Try again.")); setData(null); }
    } finally {
      if (request === generation.current) { locked.current = false; setBusy(false); }
    }
  }, [path]);
  useEffect(() => {
    generation.current++;
    locked.current = false;
    setData(null);
    setError(null);
    setNotice("");
    setBusy(false);
    if (active) void refresh();
    return () => { generation.current++; };
  }, [path, active, refresh]);
  useEffect(() => {
    if (!active) return;
    const focus = () => { void refresh(); };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [active, refresh]);
  const act = async (action: Action, file?: string, message?: string) => {
    if (!path || locked.current || mutating.current) return false;
    const request = ++generation.current;
    locked.current = true;
    mutating.current = true;
    setBusy(true);
    setError(null);
    setNotice("");
    let succeeded = false;
    try {
      if (!isTauri()) throw new Error("Open the desktop app to use Source Control.");
      await invoke("git_action", { path, action, file, message });
      succeeded = true;
      if (request === generation.current) {
        setNotice(action === "commit" ? "Commit created." : action === "push" ? "Push completed." : "Staging updated.");
        const result = await invoke<Snapshot>("git_snapshot", { path });
        if (request === generation.current) setData(result);
      }
      // The files changed their commit state, so the file tree has to be
      // marked again.
      onChanged?.();
    } catch (error) {
      if (request === generation.current) setError(getUserMessage(error, ACTION_FALLBACK[action]));
    } finally {
      mutating.current = false;
      if (request === generation.current) { locked.current = false; setBusy(false); }
    }
    return succeeded && request === generation.current;
  };
  return { data, error, busy, notice, refresh, act };
}

type Control = ReturnType<typeof useSourceControl>;

export function SourceControl({ control, path }: { control: Control; path: string | null }) {
  const [message, setMessage] = useState("");
  const [messageTouched, setMessageTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const { data, busy, error, notice, act } = control;

  useEffect(() => {
    setMessage("");
    setMessageTouched(false);
    setFormError(null);
  }, [path]);
  useEffect(() => { setFormError(null); }, [data]);

  if (!path) return <p className="sidebar-empty">Open a repository folder to see Source Control.</p>;
  const staged = data?.changes.filter((file) => file.index !== " " && file.index !== "?") ?? [];
  const unstaged = data?.changes.filter((file) => file.worktree !== " ") ?? [];
  const messageError = messageTouched ? getCommitMessageError(message) : null;

  const commit = async () => {
    if (busy) return;
    const nextMessageError = getCommitMessageError(message);
    const nextFormError = staged.length ? null : "Stage files to commit.";
    setMessageTouched(true);
    setFormError(nextFormError);
    if (nextMessageError || nextFormError) {
      toast.error(VALIDATION_TOAST_MESSAGE);
      if (nextMessageError) textarea.current?.focus();
      return;
    }
    if (await act("commit", undefined, message.trim())) {
      setMessage("");
      setMessageTouched(false);
    }
  };

  const push = async () => {
    if (busy) return;
    if (!data?.commits.length) {
      setFormError("No commits to push.");
      toast.error("No commits to push.");
      return;
    }
    setFormError(null);
    await act("push");
  };

  const errorAlert = error && <p className="source-error" role="alert">
    <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
    <span>{error}</span>
  </p>;

  return <div className="source-control" aria-busy={busy}>
    <strong className="source-branch" title={data?.branch}>{data?.branch ?? "Repository"}</strong>
    <p className="source-status" role="status">{busy ? "Working…" : notice}</p>
    {data ? <>
      <div className="commit-form">
        <label htmlFor="commit-message">Commit message</label>
        <textarea
          ref={textarea}
          id="commit-message"
          value={message}
          disabled={busy}
          placeholder="Fix login button"
          aria-invalid={messageError ? true : undefined}
          aria-describedby={messageError ? "commit-message-error commit-message-hint" : "commit-message-hint"}
          onChange={(event) => setMessage(event.target.value)}
          onBlur={() => setMessageTouched(true)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              void commit();
            }
          }}
        />
        {messageError && <p id="commit-message-error" className="source-field-error" role="alert">
          <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
          <span>{messageError}</span>
        </p>}
        <p id="commit-message-hint" className="source-hint">{COMMIT_MESSAGE_HINT}</p>
        <div className="source-actions">
          <button type="button" className="source-primary" disabled={busy} onClick={() => void commit()}>Commit staged</button>
          <button type="button" disabled={busy} onClick={() => void push()}>Push</button>
        </div>
        {formError && <p className="source-form-error" role="alert">
          <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
          <span>{formError}</span>
        </p>}
        {errorAlert}
      </div>
      {[{ title: "Staged changes", files: staged, action: "unstage" as const }, { title: "Changes", files: unstaged, action: "stage" as const }].map((group) => <section key={group.title}>
        <h3>{group.title} <span>{group.files.length}</span></h3>
        <ul>{group.files.map((file) => <li key={file.path}>
          <span className="source-file" title={file.original ? `${file.original} → ${file.path}` : file.path}>{file.path}</span>
          <code title="Git file status">{group.action === "stage" ? file.worktree : file.index}</code>
          <button
            type="button"
            disabled={busy}
            aria-label={`${group.action === "stage" ? "Stage" : "Unstage"} ${file.path}`}
            onClick={() => void act(group.action, file.path)}
          >
            <HugeiconsIcon icon={group.action === "stage" ? PlusSignIcon : MinusSignIcon} size={16} aria-hidden="true" focusable="false" />
          </button>
        </li>)}</ul>
      </section>)}
      {!data.changes.length && <p className="source-clean">No changes to commit.</p>}
    </> : errorAlert}
  </div>;
}

export function CommitHistory({ control }: { control: Control }) {
  const { data, error, busy, refresh } = control;
  return <section className="commit-history" aria-label="Commit history">
    <div className="panel-header"><h2>Commit History</h2><span className="source-hint">{data?.branch ? `${data.branch} · latest 100 commits` : "Latest 100 commits"}</span></div>
    {busy && !data ? <p className="sidebar-empty" role="status">Loading history…</p>
      : error && !data ? <div className="sidebar-empty commit-history-state">
        <p className="commit-history-error" role="alert">
          <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
          <span>Could not load commit history. Try again.</span>
        </p>
        <button type="button" disabled={busy} onClick={() => void refresh()}>Retry</button>
      </div>
      : !data ? <p className="sidebar-empty">Open a repository to see commit history.</p>
      : !data.commits.length ? <div className="sidebar-empty commit-history-state">
        <p>No commits yet.</p>
        <button type="button" disabled={busy} onClick={() => void refresh()}>Refresh</button>
      </div>
      : <div className="commit-scroll"><table>
        <colgroup>
          <col className="commit-col-sha" />
          <col className="commit-col-subject" />
          <col className="commit-col-author" />
          <col className="commit-col-date" />
        </colgroup>
        <thead><tr><th scope="col">SHA</th><th scope="col">Subject</th><th scope="col">Author</th><th scope="col">Date</th></tr></thead>
        <tbody>{data.commits.map((commit) => <tr key={commit.sha}>
          <td><code title={commit.sha}>{commit.sha.slice(0, 7)}</code></td>
          <td>{commit.subject}</td>
          <td>{commit.author}</td>
          <td><time dateTime={commit.date}>{new Date(commit.date).toLocaleString()}</time></td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
