# Sprig context

## Stack

- Tauri 2 desktop app (Rust backend in `src-tauri/`).
- React 19 + TypeScript + Vite frontend in `src/`.
- Plain CSS with app styles in `src/App.css` and per-component CSS files. No Tailwind.
- Tests use Node's built-in test runner (`tests/*.test.mjs`) and Rust tests.

## Commands

- `npm run dev` — start the Vite dev server.
- `npm test` — run frontend unit tests.
- `npm run build` — type-check and build the frontend.
- `npm run tauri dev` — run the desktop app.
- `cargo test` in `src-tauri/` — run Rust backend tests.

## Business rules

- Local desktop IDE: Quick Open, file tabs, CodeMirror editor, xterm terminal, Git source control, browser window, and Codex prompt composer.
- All file actions stay inside the open workspace folder.
- File names, commit messages, prompts, browser addresses, and search queries are validated on the client and in the Rust backend.
- Never store or log secrets; never run `git add` or `git commit` from the assistant.

## Visual direction

- Dense, dark workbench. Minimal chrome, restrained neutral palette, one light primary action and semantic status colors.
- Use SF Pro for the interface with a system font fallback. Keep Cascadia Code in the editor and Cascadia Mono in the terminal.
- Existing component styles are reused; do not restyle working parts without a rule-driven reason.

## Design tokens

- Rejected for now by user choice. Do not apply `ai-workflow/09-DESIGN-TOKENS.md`; keep existing styles and consistent component values without a token file.

## Workflow

- Follow `AGENTS.md` and `ai-workflow/` rules. UI work follows `06`–`10`.
