import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { HugeiconsIcon as Icon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowUp02Icon, Edit02Icon, Folder01Icon, Mic01Icon, MultiplicationSignIcon, PlusSignIcon, QuestionIcon } from "@hugeicons/core-free-icons";
import { fileName } from "./filePaths";
import { isWindows } from "./lib/platform";

const modes = [
  { value: "Auto", label: "Auto", detail: "Runs safe commands. Reviews other requests automatically." },
  { value: "Supervised", label: "Manual", detail: "Read-only. Asks before edits." },
  { value: "Edits", label: "Accept edits", detail: "Edits project files. Asks when needed." },
  { value: "Bypass", label: "Bypass", detail: "Runs everything. Can read .env without asking." },
] as const;

export type Prompt = { text: string; permission: typeof modes[number]["value"] };

export default function Composer({ folder, chooseFolder, onSend }: {
  folder: string | null;
  chooseFolder: () => void;
  onSend: (prompt: Prompt) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [mode, setMode] = useState<typeof modes[number]>(modes[1]);

  async function changeMode(value: string) {
    const next = modes.find(item => item.value === value);
    if (!next || next === mode) return;
    if (value === "Bypass" && !await confirm(
      "Codex can run commands, change files outside this project, and read secrets including .env without asking.",
      { title: "Enable Bypass?", kind: "warning", okLabel: "Enable Bypass" },
    )) return;
    setMode(next);
  }
  const [busy, setBusy] = useState<"sending" | "listening" | null>(null);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);

  async function attach() {
    setError("");
    try {
      const paths = await open({ multiple: true });
      if (paths) setFiles(current => [...new Set([...current, ...paths])]);
    } catch (reason) { setError(String(reason)); }
    field.current?.focus();
  }

  async function dictate() {
    setError("");
    setBusy("listening");
    try {
      const phrase = await invoke<string>("dictate");
      setText(current => [current, phrase].filter(Boolean).join(" "));
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(null); }
  }

  async function send() {
    if (busy || !text.trim()) return;
    if (!folder) return chooseFolder();
    setBusy("sending");
    setError("");
    try {
      const references = files.length ? "\n\nReferenced files:\n" + files.map(path => JSON.stringify(path)).join("\n") : "";
      if (await onSend({ text: text.trim() + references, permission: mode.value })) {
        if (mode.value === "Bypass") setMode(modes[1]);
        setText("");
        setFiles([]);
      } else setError("Could not start Codex. Check the terminal for details.");
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(null); }
  }

  return <div className="composer" data-style="studio">
    <fieldset disabled={!!busy} aria-label="Codex composer">
      {files.length > 0 && <div className="composer-files">
        {files.map(path => <button key={path} title={path} aria-label={`Remove ${path}`} onClick={() => setFiles(files.filter(file => file !== path))}>
          <span>{fileName(path)}</span><Icon icon={MultiplicationSignIcon} size={14} />
        </button>)}
      </div>}
      <textarea ref={field} rows={1} aria-label="Message Codex" placeholder="Ask Codex anything…" value={text}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
        }} />
      <div className="composer-bar">
        <button aria-label="Attach files" title="Attach files" onClick={attach}><Icon icon={PlusSignIcon} size={18} /></button>
        <button className="composer-folder" aria-label={folder ?? "Choose folder"} title={folder ?? "Choose folder"} onClick={chooseFolder}>
          <Icon icon={Folder01Icon} size={16} /><span>{folder ? fileName(folder) || folder : "Choose folder"}</span><Icon icon={ArrowDown01Icon} size={12} />
        </button>
        <label title={mode.detail}>
          <Icon icon={mode.value === "Supervised" ? QuestionIcon : Edit02Icon} size={16} /><span>{mode.label}</span><Icon icon={ArrowDown01Icon} size={12} />
          <select aria-label="Codex mode" value={mode.value} onChange={event => void changeMode(event.target.value)}>
            {modes.map(item => <option key={item.value} value={item.value}>
              <strong>{item.label}</strong> <span>{item.detail}</span>
            </option>)}
          </select>
        </label>
        {isWindows() && <button aria-label="Dictate" title="Dictate" onClick={dictate}><Icon icon={Mic01Icon} size={17} /></button>}
        <button className="composer-send" aria-label="Send" title="Send (Enter)" disabled={!text.trim()} onClick={send}><Icon icon={ArrowUp02Icon} size={18} strokeWidth={2} /></button>
      </div>
    </fieldset>
    {busy && <div role="status">{busy === "listening" ? "Listening…" : "Starting Codex…"}</div>}
    {error && <div role="alert">{error}</div>}
  </div>;
}
