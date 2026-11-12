# Prototype — personal desktop app

Tasks, calendar, money tracking, whiteboard + study agent. Windows desktop, personal use.

## Ground rules
- **Do not spawn subagents** (Agent/Task tool, `delegate_task`, parallel workers, etc.) unless I explicitly ask for one. Do the work yourself, in this session.
- Otherwise, normal coding procedure: read the relevant code before changing it, keep diffs small, match existing patterns, run `npm run build` before calling something done, and say plainly what was and wasn't verified.

## Stack
- Tauri v2 (Rust shell, `src-tauri/`) + Vite + React 19 + TypeScript (`src/`)
- Tailwind 4 (`@import "tailwindcss"` in `src/index.css`), `motion` for animation
- SQLite via `@tauri-apps/plugin-sql` (Rust side registered in `src-tauri/src/lib.rs`)

## UI components
- Use the user's library **interior** (https://github.com/ddoemonn/interior) first.
- Not an npm package: copy files from `components/interior/<name>.tsx` in that repo into `src/components/interior/`, unchanged.
  Raw URL: `https://raw.githubusercontent.com/ddoemonn/interior/HEAD/components/interior/<name>.tsx`
- Each file exports a headless `useX` hook + a styled `X`. Restyle via classes; don't fork behaviour.

## Commands
- `npm run dev` — UI in the browser only (Tauri APIs like SQL won't work there)
- `npm run build` — typecheck + production build of the UI
- `npm run tauri dev` — full desktop app (needs Rust)
- `npm run tauri build` — installer in `src-tauri/target/release/bundle/`
