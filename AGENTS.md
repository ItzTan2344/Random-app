# Prototype — personal desktop app

Tasks, calendar, money tracking, and "Nerd room" (notes, sketch board, agent-driven study sessions). Windows desktop, personal use.

## Ground rules
- **Do not spawn subagents** (Agent/Task tool, `delegate_task`, parallel workers, etc.) unless I explicitly ask for one. Do the work yourself, in this session.
- Otherwise, normal coding procedure: read the relevant code before changing it, keep diffs small, match existing patterns, run `npm run build` before calling something done, and say plainly what was and wasn't verified.

## Coding behavior (Karpathy guidelines)
- **Think first:** state assumptions and say so if a simpler approach exists. Small/medium tasks: don't stop to ask. Pick the most reasonable reading, proceed, and list the assumptions in the final summary. Ask only for big or hard-to-reverse decisions (data/schema changes, deleting things, large rewrites) or when the readings differ so much that a wrong guess wastes real work.
- **Simplicity:** minimum code that solves the ask. No unrequested features, no abstractions for single-use code, no config or error handling for impossible cases.
- **Surgical changes:** every changed line traces to the request. Don't refactor or restyle adjacent code. Mention unrelated dead code, don't delete it. Remove only what *your* change orphaned.
- **Goal-driven:** turn the task into a verifiable check (bug → reproducing test first, then fix; refactor → tests pass before and after). For multi-step work, state a short plan with a verify step each.

## Two modes: dev vs study
- **Dev** (changing this codebase): follow this file. Ignore `TEACH.md`.
- **Study** (teaching/explaining/quizzing me, e.g. via the `prototype-study` MCP tools or a Nerd room session): **read and follow [`TEACH.md`](TEACH.md)** as your instructions for how to teach. Don't touch the code unless I ask.
  - Output goes into the session via `study_*` tools (block types, limits: `docs/agent-study-connection.md`). Where `TEACH.md` says to ask or quiz in chat, still follow it; use the session's `quiz`/`html` blocks for visuals, not `html_preview`.
  - Mode is unclear? Ask once.

## Stack
- Tauri v2 (Rust shell, `src-tauri/`) + Vite + React 19 + TypeScript (`src/`)
- Tailwind 4 (`@import "tailwindcss"` in `src/index.css`), `motion` for animation
- Markdown/math/diagrams in notes and study responses: `react-markdown` + `remark-gfm` + `remark-math`/`rehype-katex`, `mermaid`
- SQLite via `@tauri-apps/plugin-sql` (`src/db.ts`: tasks, transactions, kv). Study sessions use their own SQLite store in Rust (`src-tauri/src/study/`)
- Tests: Vitest + jsdom (`src/**/*.test.tsx`), Node test runner (`tests/`, `mcp/server.test.mjs`), Rust (`cargo test`)

## Layout
- `src/` sections (lazy-loaded in `App.tsx`): `Today` (home: due tasks + what waits elsewhere), `Tasks`, `Calendar`, `Money`, `NerdRoom` (notes + `Whiteboard` + `study/`), `Settings`
- `src/study/` — study session UI, agent connection panel, sandboxed HTML artifact renderer
- `src-tauri/src/study/` — session store, local bridge (127.0.0.1, random port/token), HTML artifact protocol
- `mcp/` — standalone stdio MCP adapter (`prototype-study`), bundled to `mcp/dist/server.mjs` by `npm run build`
- `docs/agent-study-connection.md` — agent setup, tools, block types, limits. Keep in sync with `mcp/tools.mjs`

## UI components
- Use the user's library **interior** (https://github.com/ddoemonn/interior) first.
- Not an npm package: copy files from `components/interior/<name>.tsx` in that repo into `src/components/interior/`, unchanged.
  Raw URL: `https://raw.githubusercontent.com/ddoemonn/interior/HEAD/components/interior/<name>.tsx`
- Each file exports a headless `useX` hook + a styled `X`. Restyle via classes; don't fork behaviour.
- Shared styles live in `src/ui.ts` and `src/index.css`.

## Commands
- `npm run dev` — UI in the browser only (Tauri APIs, SQL, study bridge won't work there)
- `npm run build` — typecheck + UI build + MCP adapter bundle
- `npm test` — Node + Vitest suites (`cargo test --manifest-path src-tauri/Cargo.toml` for Rust)
- `npm run tauri dev` — full desktop app (needs Rust)
- `npm run tauri build` — installer in `src-tauri/target/release/bundle/` (NSIS + MSI)
