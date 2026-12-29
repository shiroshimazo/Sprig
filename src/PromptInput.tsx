import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUp02Icon, Attachment01Icon, Folder01Icon, GitBranchIcon, Mic01Icon, SquareLock01Icon } from "@hugeicons/core-free-icons";
import { fileName } from "./filePaths";
import { isWindows } from "./lib/platform";

const permissions = {
  Supervised: "Supervised",
  Edits: "Auto-accept edits",
  Auto: "Auto",
  Full: "Full Access",
};

export type Prompt = { text: string; model: string; permission: keyof typeof permissions };
type Branches = [string, string[]];

export default function PromptInput({ folder, chooseFolder, onSwitch, onSend }: {
  folder: string | null;
  chooseFolder: () => void;
  onSwitch: () => void;
  onSend: (prompt: Prompt) => Promise<boolean>;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [paths, setPaths] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [permission, setPermission] = useState<Prompt["permission"]>("Supervised");
  const [branches, setBranches] = useState<Branches>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const revision = useRef(0);

  useEffect(() => {
    if (isTauri()) void invoke<string[]>("codex_models").then(setModels).catch(() => setModels([]));
  }, []);

  const refresh = useCallback(async (switchTo?: string) => {
    if (!folder) return;
    const request = ++revision.current;
    try {
      const result = await invoke<Branches>("git_branches", { path: folder, switchTo });
      if (request === revision.current) setBranches(result);
      if (switchTo) onSwitch();
    } catch (reason) {
      if (request !== revision.current) return;
      if (switchTo) setError(String(reason));
      else setBranches(undefined);
    }
  }, [folder, onSwitch]);

  useEffect(() => {
    setBranches(undefined);
    const reload = () => { void refresh(); };
    reload();
    window.addEventListener("focus", reload);
    return () => { revision.current++; window.removeEventListener("focus", reload); };
  }, [refresh]);

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError("");
    try { await action(); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(""); }
  }

  function attach(directory: boolean) {
    void run("Selecting…", async () => {
      const selected = await open({ multiple: true, directory });
      if (selected) setPaths(current => [...new Set([...current, ...selected])]);
      input.current?.focus();
    });
  }

  function send() {
    if (!text.trim() || busy) return;
    if (!folder) { chooseFolder(); return; }
    void run("Starting Codex...", async () => {
      if (permission === "Full" && !await confirm("Codex can run commands and change files outside this workspace without asking. Continue?", { title: "Full Access", kind: "warning" })) return;
      const references = paths.length ? "\n\nReferenced paths:\n" + paths.map(path => JSON.stringify(path)).join("\n") : "";
      const started = await onSend({ text: text.trim() + references, model, permission });
      if (!started) return;
      setText("");
      setPaths([]);
      setPermission("Supervised");
    });
  }

  return (
    <form className="prompt" onSubmit={event => { event.preventDefault(); send(); }}>
      <div className="prompt-box">
        {paths.length > 0 && <div className="prompt-row prompt-files">
          {paths.map(path => <button key={path} disabled={!!busy} type="button" title={path} aria-label={`Remove ${path}`}
            onClick={() => setPaths(paths.filter(item => item !== path))}>{fileName(path) || path} ×</button>)}
        </div>}
        <textarea ref={input} autoFocus readOnly={!!busy} rows={2} aria-label="Prompt" placeholder="Ask anything. @ files, $ skills, / commands"
          value={text} onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!event.repeat) send();
            }
          }} />
        <div className="prompt-row">
          <label className="prompt-attach" title="Reference files or folders">
            <HugeiconsIcon icon={Attachment01Icon} size={17} />
            <select aria-label="Attach files or folders" value="" disabled={!!busy} onChange={event => attach(event.target.value === "folder")}>
              <option value="" disabled>Attach</option><option value="files">Files</option><option value="folder">Folders</option>
            </select>
          </label>
          <label className="prompt-model" title={model || "Use the configured Codex model"}>
            <img src="/terminal-icons/codex.svg" width="16" height="16" alt="" />
            <span>{model || "Codex default"}</span>
            <select aria-label="Model" disabled={!!busy} value={model} onChange={event => setModel(event.target.value)}>
              <option value="">Codex default</option>
              {models.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          {isWindows() && <button type="button" title="Dictate a phrase" aria-label="Voice input" disabled={!!busy}
            onClick={() => void run("Listening…", async () => {
              const phrase = await invoke<string>("dictate");
              setText(value => value ? value + " " + phrase : phrase);
              input.current?.focus();
            })}><HugeiconsIcon icon={Mic01Icon} size={16} /></button>}
          <button className="prompt-send" type="submit" disabled={!text.trim() || !!busy}
            aria-label="Send prompt" title={folder ? "Send to Codex (Enter)" : "Choose a workspace before sending"}>
            <HugeiconsIcon icon={ArrowUp02Icon} size={18} strokeWidth={2.4} />
          </button>
        </div>
      </div>
      <div className="prompt-row prompt-meta">
        <button type="button" onClick={chooseFolder} disabled={!!busy} title={folder || "Choose workspace"}>
          <HugeiconsIcon icon={Folder01Icon} size={14} /><span>{folder ? fileName(folder) || folder : "Choose workspace"}</span>
        </button>
        {branches && <label title="Switch local branch">
          <HugeiconsIcon icon={GitBranchIcon} size={14} /><span>{branches[0] || "Detached"}</span>
          <select aria-label="Git branch" value={branches[0]} disabled={!!busy} onChange={event => {
            const branch = event.target.value;
            void run("Switching…", () => refresh(branch));
          }}>
            {!branches[1].includes(branches[0]) && <option value={branches[0]} disabled>{branches[0] || "Detached"}</option>}
            {branches[1].map(name => <option key={name}>{name}</option>)}
          </select>
        </label>}
        <label title="Codex permissions">
          <HugeiconsIcon icon={SquareLock01Icon} size={14} /><span>{permissions[permission]}</span>
          <select aria-label="Permissions" disabled={!!busy} value={permission} onChange={event => setPermission(event.target.value as Prompt["permission"])}>
            {Object.entries(permissions).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
      </div>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
