import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { HugeiconsIcon as Icon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowUp02Icon,
  Edit02Icon,
  Folder01Icon,
  Mic01Icon,
  MultiplicationSignIcon,
  PlusSignIcon,
  QuestionIcon,
} from "@hugeicons/core-free-icons";
import { fileName } from "./filePaths";
import { isWindows } from "./lib/platform";
import { getPromptError, MAX_PROMPT_LENGTH, PROMPT_HINT, VALIDATION_TOAST_MESSAGE } from "./Validation";
import { toast } from "./components/ui/toast-stack";
import "./Composer.css";

const modes = [
  { value: "Auto", label: "Auto", detail: "Runs safe commands. Reviews other requests automatically." },
  { value: "Supervised", label: "Manual", detail: "Read-only. Asks before edits." },
  { value: "Edits", label: "Accept edits", detail: "Edits project files. Asks when needed." },
  { value: "Bypass", label: "Bypass", detail: "Runs everything. Can read .env without asking." },
] as const;

const HEADING_ID = "composer-heading";
const FIELD_ID = "composer-message";
const HINT_ID = "composer-message-hint";
const ERROR_ID = "composer-message-error";
const FOLDER_ERROR = "Choose a folder first.";
const ATTACH_ERROR = "Could not attach files. Try again.";
const DICTATE_ERROR = "Could not start dictation. Try again.";
const SEND_ERROR = "Could not send the message. Try again.";
const KNOWN_DICTATION_ERRORS = new Set([
  "Use system dictation in the prompt field.",
  "Check microphone access and Windows speech recognition language.",
  "No speech detected. Try again.",
]);

export type Prompt = { text: string; permission: typeof modes[number]["value"] };

export default function Composer({ folder, chooseFolder, onSend }: {
  folder: string | null;
  chooseFolder: () => void;
  onSend: (prompt: Prompt) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [mode, setMode] = useState<typeof modes[number]>(modes[1]);
  const [busy, setBusy] = useState<"sending" | "listening" | null>(null);
  const [touched, setTouched] = useState(false);
  const [actionError, setActionError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);

  const promptError = getPromptError(text);
  const fieldError = touched ? promptError : null;
  const error = fieldError ?? actionError;
  const fieldLength = [...text.trim()].length;

  useEffect(() => {
    if (!folder) return;
    setActionError(current => current === FOLDER_ERROR ? "" : current);
  }, [folder]);

  async function changeMode(value: string) {
    const next = modes.find(item => item.value === value);
    if (!next || next === mode) return;
    if (value === "Bypass" && !await confirm(
      "Codex can run commands, change files outside this project, and read secrets including .env without asking.",
      { title: "Enable Bypass?", kind: "warning", okLabel: "Enable Bypass" },
    )) return;
    setMode(next);
  }

  async function attach() {
    setActionError("");
    try {
      const paths = await open({ multiple: true });
      if (paths) setFiles(current => [...new Set([...current, ...paths])]);
    } catch {
      setActionError(ATTACH_ERROR);
    }
    field.current?.focus();
  }

  async function dictate() {
    setActionError("");
    setBusy("listening");
    try {
      const phrase = await invoke<string>("dictate");
      setText(current => [current, phrase].filter(Boolean).join(" "));
    } catch (reason) {
      setActionError(typeof reason === "string" && KNOWN_DICTATION_ERRORS.has(reason) ? reason : DICTATE_ERROR);
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (busy) return;
    setTouched(true);
    if (getPromptError(text)) {
      toast.error(VALIDATION_TOAST_MESSAGE);
      field.current?.focus();
      return;
    }
    if (!folder) {
      setActionError(FOLDER_ERROR);
      toast.error(FOLDER_ERROR);
      chooseFolder();
      return;
    }
    setBusy("sending");
    setActionError("");
    try {
      const references = files.length ? "\n\nReferenced files:\n" + files.map(path => JSON.stringify(path)).join("\n") : "";
      if (await onSend({ text: text.trim() + references, permission: mode.value })) {
        if (mode.value === "Bypass") setMode(modes[1]);
        setText("");
        setFiles([]);
        setTouched(false);
      } else setActionError(SEND_ERROR);
    } catch {
      setActionError(SEND_ERROR);
    } finally {
      setBusy(null);
    }
  }

  return <div className="composer" data-style="studio">
    <h2 className="composer-heading" id={HEADING_ID}>Prompt Codex</h2>
    <label className="composer-label" htmlFor={FIELD_ID}>Message</label>
    <fieldset disabled={!!busy} aria-labelledby={HEADING_ID}>
      {files.length > 0 && <div className="composer-files">
        {files.map(path => <button type="button" key={path} title={path} aria-label={`Remove ${path}`} onClick={() => setFiles(files.filter(file => file !== path))}>
          <span>{fileName(path)}</span><Icon icon={MultiplicationSignIcon} size={16} aria-hidden="true" />
        </button>)}
      </div>}
      <textarea
        id={FIELD_ID}
        ref={field}
        rows={1}
        placeholder="Fix the failing test"
        value={text}
        aria-invalid={fieldError ? "true" : undefined}
        aria-describedby={error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID}
        onBlur={() => setTouched(true)}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
        }}
      />
      <div className="composer-bar">
        <button type="button" aria-label="Attach files" title="Attach files" onClick={() => void attach()}>
          <Icon icon={PlusSignIcon} size={16} aria-hidden="true" />
        </button>
        <button type="button" className="composer-folder" aria-label={folder ?? "Choose folder"} title={folder ?? "Choose folder"} onClick={chooseFolder}>
          <Icon icon={Folder01Icon} size={16} aria-hidden="true" /><span>{folder ? fileName(folder) || folder : "Choose folder"}</span><Icon icon={ArrowDown01Icon} size={16} aria-hidden="true" />
        </button>
        <label className="composer-mode" title={mode.detail}>
          <Icon icon={mode.value === "Supervised" ? QuestionIcon : Edit02Icon} size={16} aria-hidden="true" /><span>{mode.label}</span><Icon icon={ArrowDown01Icon} size={16} aria-hidden="true" />
          <select aria-label="Codex mode" value={mode.value} onChange={event => void changeMode(event.target.value)}>
            {modes.map(item => <option key={item.value} value={item.value}>
              <strong>{item.label}</strong> <span>{item.detail}</span>
            </option>)}
          </select>
        </label>
        {isWindows() && <button type="button" aria-label="Dictate" title="Dictate" onClick={() => void dictate()}>
          <Icon icon={Mic01Icon} size={16} aria-hidden="true" />
        </button>}
        <button type="button" className="composer-send" aria-label="Send" title="Send (Enter)" disabled={!!busy} onClick={() => void send()}>
          <Icon icon={ArrowUp02Icon} size={16} aria-hidden="true" />
        </button>
      </div>
    </fieldset>
    <div className="composer-meta">
      <p className="composer-hint" id={HINT_ID}>{PROMPT_HINT}</p>
      <span className="composer-count" aria-hidden="true">{fieldLength} / {MAX_PROMPT_LENGTH}</span>
    </div>
    {error && <p className="composer-error" role="alert" id={ERROR_ID}>
      <Icon icon={AlertCircleIcon} size={16} aria-hidden="true" />
      <span>{error}</span>
    </p>}
    {busy && <div className="composer-status" role="status">{busy === "listening" ? "Listening…" : "Starting Codex…"}</div>}
  </div>;
}
