import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { AlertCircleIcon, ArrowLeft01Icon, ArrowRight01Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import WindowControls from "./WindowControls";
import { getAddressError } from "./Validation";
import { getUserMessage } from "./UserMessage";
import "./BrowserToolbar.css";

type BrowserAction =
  | { type: "back" | "forward" | "reload" }
  | { type: "navigate"; input: string };

const BROWSER_ERROR_FALLBACK = "Could not complete the browser action. Try again.";

export default function BrowserToolbar() {
  const [address, setAddress] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const editing = useRef(false);
  const addressInput = useRef<HTMLInputElement>(null);
  const error = (touched ? getAddressError(address) : null) ?? serverError;

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const update = (url: string | null) => {
      if (!disposed && url && !editing.current) {
        setAddress(url);
        setServerError(null);
      }
    };
    void getCurrentWebview().listen<string>("browser-address", ({ payload }) => update(payload))
      .then(async (stop) => {
        if (disposed) { stop(); return; }
        unlisten = stop;
        update(await invoke<string | null>("browser_control", { action: { type: "address" } }));
      })
      .catch((cause) => { if (!disposed) setServerError(getUserMessage(cause, BROWSER_ERROR_FALLBACK)); });
    return () => { disposed = true; unlisten?.(); };
  }, []);

  function run(action: BrowserAction) {
    editing.current = false;
    setServerError(null);
    void invoke("browser_control", { action }).catch((cause) => setServerError(getUserMessage(cause, BROWSER_ERROR_FALLBACK)));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (getAddressError(address)) {
      addressInput.current?.focus();
      return;
    }
    run({ type: "navigate", input: address.trim() });
  }

  return <header className="browser-toolbar" aria-label="Browser controls">
    <WindowControls />
    <div className="browser-navigation">
      <button type="button" aria-label="Back" title="Back" onClick={() => run({ type: "back" })}>
        <HugeiconsIcon icon={ArrowLeft01Icon} size={16} aria-hidden="true" focusable="false" />
      </button>
      <button type="button" aria-label="Forward" title="Forward" onClick={() => run({ type: "forward" })}>
        <HugeiconsIcon icon={ArrowRight01Icon} size={16} aria-hidden="true" focusable="false" />
      </button>
      <button type="button" aria-label="Reload" title="Reload" onClick={() => run({ type: "reload" })}>
        <HugeiconsIcon icon={RefreshIcon} size={16} aria-hidden="true" focusable="false" />
      </button>
    </div>
    <form className="browser-address" aria-label="Address" onSubmit={submit}>
      <input
        ref={addressInput}
        aria-label="Search or enter address"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "browser-address-error" : undefined}
        placeholder="Search or enter address"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        value={address}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          editing.current = true;
          setAddress(event.target.value);
          setServerError(null);
        }}
        onBlur={() => setTouched(true)}
      />
      {error && <p id="browser-address-error" className="browser-address-error" role="alert">
        <HugeiconsIcon icon={AlertCircleIcon} size={16} aria-hidden="true" focusable="false" />
        <span>{error}</span>
      </p>}
    </form>
    <div className="browser-drag" data-tauri-drag-region aria-hidden="true" />
  </header>;
}
