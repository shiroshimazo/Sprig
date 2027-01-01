import { useEffect, useId, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon } from "@hugeicons/core-free-icons";
import { toast } from "./components/ui/toast-stack";
import { ENTRY_NAME_HINT, getEntryNameCharacterError, getEntryNameError, trimEntryName, VALIDATION_TOAST_MESSAGE } from "./Validation";
import { getUserMessage } from "./UserMessage";

type CreateEntryProps = {
  parent: string;
  kind: "file" | "folder";
  onOpenFile: (path: string) => void;
  onCreationDone: () => void;
};

export default function CreateEntry({ parent, kind, onOpenFile, onCreationDone }: CreateEntryProps) {
  const [entryName, setEntryName] = useState("");
  const [creationTouched, setCreationTouched] = useState(false);
  const [creationCharacterError, setCreationCharacterError] = useState<string | null>(null);
  const [creationServerError, setCreationServerError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const creationFieldId = useId();
  const creationInputId = `${creationFieldId}-input`;
  const creationHintId = `${creationFieldId}-hint`;
  const creationErrorId = `${creationFieldId}-error`;
  const creationError = creationCharacterError ?? creationServerError ?? (creationTouched ? getEntryNameError(entryName) : null);

  useEffect(() => { if (!creating) input.current?.focus(); }, [creating]);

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

  function handleCreationBlur() {
    if (creatingRef.current) return;
    if (entryName === "") {
      onCreationDone();
      return;
    }
    setCreationTouched(true);
    setCreationCharacterError(null);
  }

  async function submitCreation() {
    if (creatingRef.current) return;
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
      const created = await invoke<string>(kind === "file" ? "create_file" : "create_folder", { parent, name });
      toast.success(kind === "file" ? "File created" : "Folder created", name);
      onCreationDone();
      if (kind === "file") onOpenFile(created);
    } catch (error) {
      setCreationServerError(getUserMessage(error, `Could not create the ${kind}. Try again.`));
    }
    finally { creatingRef.current = false; setCreating(false); }
  }

  return (
    <form className="inline-create" noValidate onSubmit={(event) => { event.preventDefault(); void submitCreation(); }} onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape" && !creatingRef.current) { event.preventDefault(); onCreationDone(); }
    }}>
      <div className="inline-create-field">
        <label className="inline-create-label" htmlFor={creationInputId}>{kind === "file" ? "New file name" : "New folder name"}</label>
        <input ref={input} id={creationInputId} placeholder={kind === "file" ? "notes.txt" : "notes"} aria-invalid={!!creationError} aria-describedby={creationError ? creationErrorId : creationHintId} value={entryName} disabled={creating} onChange={(event) => changeEntryName(event.target.value)} onBlur={(event) => {
          if (event.relatedTarget instanceof Element && event.relatedTarget.closest(".context-menu")) return;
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
  );
}
