import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

export type GitStatusEntry = { path: string; index: string; worktree: string };

// Lists the absolute paths of the files that have changes which are not
// committed yet. The list is refreshed when the folder changes, when the
// caller bumps the revision, and when the window regains focus so changes
// made outside the app show up too.
export function useGitStatus(path: string | null, revision: number, active = true): string[] {
  const [paths, setPaths] = useState<string[]>([]);
  const pending = useRef<Promise<GitStatusEntry[]> | null>(null);
  const [focused, setFocused] = useState(0);
  useEffect(() => {
    if (!active || !path) return;
    const onFocus = () => setFocused((value) => value + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, path]);
  useEffect(() => {
    if (!active || !path || !isTauri()) return;
    let disposed = false;
    // Fold the save notification and subsequent watcher burst into one scan.
    const timer = window.setTimeout(async () => {
      if (pending.current) await pending.current;
      if (disposed) return;
      pending.current = invoke<GitStatusEntry[]>("git_status", { path }).catch(() => []);
      const result = await pending.current;
      pending.current = null;
      if (disposed) return;
      setPaths((previous) => previous.length === result.length && result.every((entry, i) => entry.path === previous[i])
        ? previous : result.map((entry) => entry.path));
    }, 200);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [path, revision, focused, active]);
  return paths;
}
