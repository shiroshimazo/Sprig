import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { handleShiftEnter } from "./terminalKeys";
import { terminalBackground, terminalDefaultBackground } from "./terminalBackground";
import { createTerminalSuggestions } from "./terminalSuggestions";
import { isTerminalIcon } from "./terminalIcons";
import { createSmoothCaret } from "./smoothCaret";
import { editorColors } from "./editorColors";
import type { TerminalIconId } from "./terminalIcons";
import "@xterm/xterm/css/xterm.css";

// The terminal font stack. The second spelling resolves to the same fonts and is
// only used to make xterm re-measure its cell size, which it does when the font
// options change.
const FONT_FAMILY = '"Cascadia Mono", Consolas, monospace';
const FONT_FAMILY_REMADE = '"Cascadia Mono",Consolas,monospace';

export function createTerminalView(element: HTMLElement, handlers: {
  input: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  canFit: () => boolean;
  appChanged?: (icon: TerminalIconId) => void;
}) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const themeBackground = getComputedStyle(element).getPropertyValue("--background").trim() || terminalDefaultBackground;
  const terminal = new Terminal({
    smoothScrollDuration: motion.matches ? 0 : 120,
    fontFamily: FONT_FAMILY, fontSize: 13, lineHeight: 1,
    cursorBlink: false, disableStdin: true,
    theme: {
      background: themeBackground,
      foreground: editorColors.foreground,
      cursor: editorColors.cursor,
      cursorAccent: themeBackground,
      selectionBackground: editorColors.selection,
      black: "#282c34",
      red: editorColors.red,
      green: editorColors.green,
      yellow: editorColors.yellow,
      blue: editorColors.blue,
      magenta: editorColors.magenta,
      cyan: editorColors.cyan,
      white: editorColors.foreground,
      brightBlack: "#7f848e",
      brightRed: "#ef8a92",
      brightGreen: "#b1d795",
      brightYellow: "#f3d298",
      brightBlue: "#83c5ff",
      brightMagenta: "#d89aeb",
      brightCyan: "#76ced7",
      brightWhite: editorColors.cursor,
    },
  });
  const updateMotion = () => { terminal.options.smoothScrollDuration = motion.matches ? 0 : 120; };
  motion.addEventListener("change", updateMotion);
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  terminal.open(element);
  // The DOM renderer exposes the real cursor, including app-controlled visibility and wide characters.
  let nativeCursor: Element | null = null;
  let cursorClasses: string[] = [];
  const restoreCursor = () => nativeCursor?.classList.add(...cursorClasses);
  const hideCursor = () => {
    const cursor = element.querySelector(".xterm-cursor");
    if (cursor !== nativeCursor) { restoreCursor(); nativeCursor = cursor; cursorClasses = []; }
    const classes = Array.from(cursor?.classList ?? []).filter((name) => name.startsWith("xterm-cursor-"));
    if (classes.length) cursorClasses = classes;
    cursor?.classList.remove(...cursorClasses);
    return cursor;
  };
  const caret = createSmoothCaret(element, () => {
    if (terminal.hasSelection() || terminal.options.disableStdin) return null;
    const cursor = element.querySelector(".xterm-cursor");
    if (!cursor) return null;
    const rect = cursor.getBoundingClientRect();
    return { left: rect.left, top: rect.top, height: rect.height, color: terminal.options.theme?.cursor || editorColors.cursor };
  }, (hidden) => { if (hidden) hideCursor(); else restoreCursor(); });
  const cursorFrame = terminal.onRender(() => {
    if (element.classList.contains("smooth-caret-active")) hideCursor();
    caret.update();
  });
  const cursorSelection = terminal.onSelectionChange(caret.update);
  let disposed = false;
  const suggestions = createTerminalSuggestions(terminal, element, handlers.input);
  const report = (error: unknown) => { if (!disposed) terminal.writeln(`\r\nTerminal error: ${String(error)}`); };
  terminal.attachCustomKeyEventHandler((event) => {
    if (!suggestions.key(event)) return false;
    if (!handleShiftEnter(event, (data) => terminal.input(data, true))) return false;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && (key === "c" || key === "v")) {
      if (event.type === "keydown") {
        event.preventDefault();
        if (key === "c") {
          const selected = terminal.getSelection();
          if (selected) void navigator.clipboard.writeText(selected).catch(report);
        } else if (!terminal.options.disableStdin) {
          void navigator.clipboard.readText().then((text) => {
            if (!disposed && !terminal.options.disableStdin) terminal.paste(text);
          }).catch(report);
        }
      }
      return false;
    }
    return true;
  });
  const input = terminal.onData(suggestions.input);
  const app = terminal.parser.registerOscHandler(777, (data) => {
    if (suggestions.receive(data)) return true;
    const prefix = "sprig;app=";
    if (!data.startsWith(prefix)) return false;
    const icon = data.slice(prefix.length);
    if (isTerminalIcon(icon)) handlers.appChanged?.(icon);
    return true;
  });
  const dimensions = terminal.onResize(({ cols, rows }) => handlers.resize(cols, rows));
  // Clicking on the line that is being typed moves the caret to that spot, so
  // a command can be edited in the middle without reaching for the arrow keys.
  // The shell is asked to move with cursor keys, so only a line that the shell
  // is reading can be edited this way.
  let pointerStart: { x: number; y: number; detail: number; selected: string } | null = null;
  const rememberPointer = (event: MouseEvent) => {
    pointerStart = { x: event.clientX, y: event.clientY, detail: event.detail, selected: terminal.getSelection() };
  };
  const moveCaret = (event: MouseEvent) => {
    const start = pointerStart;
    pointerStart = null;
    if (!start || start.detail > 1) return;
    // A drag selects text, a click on a selection only clears it.
    if (Math.abs(event.clientX - start.x) > 3 || Math.abs(event.clientY - start.y) > 3) return;
    if (start.selected) return;
    if (terminal.options.disableStdin || !suggestions.shellReady) return;
    const buffer = terminal.buffer.active;
    if (buffer.type !== "normal") return;
    const grid = element.querySelector(".xterm-rows")?.getBoundingClientRect();
    if (!grid || !grid.width || !grid.height) return;
    const column = Math.round((event.clientX - grid.left) / (grid.width / terminal.cols));
    const row = Math.floor((event.clientY - grid.top) / (grid.height / terminal.rows));
    if (column < 0 || column > terminal.cols - 1 || row < 0 || row >= terminal.rows) return;
    // Only the line the shell is typing on can be edited.
    if (row !== buffer.baseY + buffer.cursorY - buffer.viewportY) return;
    const delta = column - buffer.cursorX;
    if (!delta) return;
    terminal.input(delta < 0 ? "\x1b[D".repeat(-delta) : "\x1b[C".repeat(delta), true);
  };
  element.addEventListener("mousedown", rememberPointer);
  element.addEventListener("mouseup", moveCaret);
  let background = "";
  const frame = terminal.onRender(() => {
    const buffer = terminal.buffer.active;
    const top = buffer.getLine(buffer.viewportY);
    const bottom = buffer.getLine(buffer.viewportY + terminal.rows - 1);
    const color = terminalBackground([
      bottom?.getCell(0), bottom?.getCell(terminal.cols - 1), top?.getCell(0), top?.getCell(terminal.cols - 1),
    ], terminal.options.theme);
    if (color !== background) {
      background = color;
      element.style.setProperty("--terminal-background", color);
    }
  });
  const fit = () => {
    if (!disposed && handlers.canFit() && element.clientWidth > 0 && element.clientHeight > 0) fitAddon.fit();
  };
  let fitFrame = 0;
  const observer = new ResizeObserver(([entry]) => {
    if (fitFrame || !entry.contentRect.width || !entry.contentRect.height) return;
    fitFrame = requestAnimationFrame(() => {
      fitFrame = 0;
      fit();
    });
  });
  observer.observe(element);
  // xterm measures the cell size once, when the terminal opens. A webfont that
  // finishes loading after that leaves the grid sized for the fallback font, so the
  // terminal ends up wider than its panel and the extra columns get cut off.
  // Restating the font makes xterm measure again, then the grid is fitted to it.
  void document.fonts.ready.then(() => {
    if (disposed) return;
    terminal.options.fontFamily = FONT_FAMILY_REMADE;
    terminal.options.fontFamily = FONT_FAMILY;
    fit();
  });
  return { terminal, fit, report, suggestions, dispose: () => {
    disposed = true;
    cancelAnimationFrame(fitFrame);
    motion.removeEventListener("change", updateMotion);
    cursorFrame.dispose(); cursorSelection.dispose(); caret.dispose();
    suggestions.dispose(); input.dispose(); app.dispose(); frame.dispose(); dimensions.dispose(); observer.disconnect(); terminal.dispose();
    element.removeEventListener("mousedown", rememberPointer);
    element.removeEventListener("mouseup", moveCaret);
    element.style.removeProperty("--terminal-background");
  } };
}
