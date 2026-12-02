# Improvement Log (`auto-improve`)

## Setup & Baseline (2026-12-02)
- Branch: `auto-improve` (branched from `main` at `b5edb05`)
- Build command: `npm run build` (`tsc && vite build && npm run build:mcp`) — **PASS**
- Test commands:
  - `npm test` (`node --test tests/*.test.mjs mcp/server.test.mjs && vitest run src`) — **PASS** (10 Node tests + 49 Vitest tests across 6 files)
  - `cargo test --manifest-path src-tauri/Cargo.toml --quiet` — running/baseline check

---

## Iteration 1 — Tasks Smart Quick-Add (Natural Language Capture)
- **Sources:**
  - Reddit `r/todoist` & `r/ticktick` discussions highlighting natural-language task entry as the single highest-value daily capture feature in Todoist.
  - Reddit `r/personalfinance` / `r/budget` discussions on recurring transactions, cash-flow visualization, and CSV export.
- **Pitched ideas:**
  1. **Picked:** Users can now type natural-language tasks (`Review PR #coding tomorrow weekly`) and have `#list`, due dates (`today`, `tomorrow`, `mon`–`sun`, `in Nd`, `next week`, `YYYY-MM-DD`), and repeats (`daily`/`weekly`/`monthly`) auto-parsed with a live preview bar and "Keep as text" escape hatch.
  2. Users can now edit Money transactions inline, view a 6-month income-vs-expense trend chart, and export transactions to CSV.
  3. Users can now write and preview Markdown side-by-side in Nerd Room and explore an interactive `[[note]]` knowledge graph.
- **Shipped:**
  - Added `src/taskParser.ts` + `src/taskParser.test.ts` (pure NLP parser for `#list`, dates, and repeats; preserves non-tag hashes like `C#` and never strips to an empty title).
  - Wired live preview chips + "Keep as text" toggle into `src/Tasks.tsx`, respecting any explicitly filled form fields.
  - Added UI integration test in `src/Workspace.test.tsx`.
- **Verification:** `npx vitest run src/taskParser.test.ts src/Workspace.test.tsx` (25 passed) and `npm run build` (pass). Note: browser dev server doesn't have Tauri SQLite; verified UI interaction via Vitest + React Testing Library.
- **Next ideas:** Money inline edit + 6-month trend chart + CSV export; Nerd Room split view & knowledge graph; FocusTimer customizable durations + daily session tracking.

## Iteration 2 — Money Inline Editing, 6-Month Cash Flow Chart & CSV Export
- **Sources:**
  - Monarch Money & Actual Budget cash-flow UX comparisons (clickable 6-month trend bar charts that jump to/filter that month).
  - Reddit `r/personalfinance` & `r/budget` consensus on CSV export as a non-negotiable data ownership feature.
- **Pitched ideas:**
  1. **Picked:** Users can now edit any Money transaction inline, compare 6 months of income vs. expenses on an interactive bar chart (click any month to jump to it), and export the current month's transactions to CSV.
  2. Users can now write and preview Markdown side-by-side in Nerd Room and explore an interactive `[[note]]` knowledge graph.
  3. Users can now customize Focus/Break durations, attach a task to the focus timer, and see their daily completed focus sessions.
- **Shipped:**
  - Added `src/moneyUtils.ts` + `src/moneyUtils.test.ts` (6-month series builder crossing year boundaries, RFC 4180 CSV exporter with spreadsheet formula-injection protection).
  - Upgraded `src/Money.tsx` with inline transaction editing (`Edit` / `Save` / `Cancel` + `Escape`), an interactive 6-month Income vs. Expenses grouped bar chart where clicking any month switches to it, and an `Export CSV` button.
  - Added UI integration test in `src/Workspace.test.tsx`.
- **Verification:** `npx vitest run src/moneyUtils.test.ts src/Workspace.test.tsx` (25 passed) and `npm run build` (pass).
- **Next ideas:** Nerd Room split-screen live preview + interactive knowledge graph; FocusTimer customizable durations + daily Pomodoro counter; Calendar drag/quick-reschedule.

## Iteration 3 — Nerd Room Split-Screen Live Preview, Interactive Note Graph & Markdown Export
- **Sources:**
  - Obsidian / Typora / Logseq UX comparisons highlighting split-pane live preview and interactive `[[note]]` graph exploration as flagship knowledge-management features.
  - Reddit `r/ObsidianMD` feedback requesting deterministic (non-randomized) graph node placement.
- **Pitched ideas:**
  1. **Picked:** Users can now write and preview Markdown/LaTeX/Mermaid side-by-side (`Split`), explore a deterministic interactive `[[note]]` Knowledge Graph (`Graph`, including dashed ghost nodes for uncreated links), and export any note as `.md`.
  2. Users can now customize Focus/Break durations, see daily completed focus sessions, and track focus minutes.
  3. Users can now switch Calendar between Month and Week views and reschedule tasks across days.
- **Shipped:**
  - Added `src/NoteGraph.tsx` + `src/NoteGraph.test.tsx`: deterministic force-relaxed SVG knowledge graph showing notes, links, and uncreated `[[targets]]` (click to open or create, hover to highlight neighborhood).
  - Updated `src/NerdRoom.tsx` and `src/index.css` with `Split` side-by-side live preview, `Graph` view, and `Export .md` download button.
  - Added UI integration test in `src/Workspace.test.tsx`.
- **Verification:** `npx vitest run src/NoteGraph.test.tsx src/Workspace.test.tsx` (25 passed) and `npm run build` (pass).
- **Next ideas:** Customizable Focus Timer durations + daily completed session counter; Calendar Week view; Command Palette quick actions.

## Iteration 4 — Customizable Focus Timer & Daily Session Tracker
- **Sources:**
  - Reddit `r/productivity` & `r/Pomodoro` recommendations for Pomofocus, Session, and TickTick highlighting custom focus/break durations and daily completed session/minute tracking.
- **Pitched ideas:**
  1. **Picked:** Users can now customize Focus and Break durations in Settings (with `25/5`, `50/10`, and `15/3` presets), see a live progress bar while a session runs, and track today's completed focus sessions and minutes right in the sidebar.
  2. Users can now toggle Calendar between Month and Week views.
  3. Users can now filter Tasks by Today, Overdue, and Upcoming.
- **Shipped:**
  - Extended `src/workspacePreferences.ts` with validated `focusMinutes` (1–120) and `breakMinutes` (1–60) plus reactive `subscribeWorkspacePreferences`.
  - Added Focus/Break duration inputs and `25/5`, `50/10`, `15/3` presets to `src/Settings.tsx`.
  - Upgraded `src/FocusTimer.tsx` to react live to duration changes, show an accessible progress bar during active/paused sessions, and persist daily completed session count and total focus minutes in `localStorage`.
  - Added test in `src/Workspace.test.tsx`.
- **Verification:** `npx vitest run src/Workspace.test.tsx src/App.test.tsx` (32 passed) and `npm run build` (pass).
- **Next ideas:** Iteration 5 polish & verification across all 4 shipped features (plus Playwright live browser smoke test & full test suite including Rust).

## Iteration 5 — Stabilization, Edge-Case Polish & Full Verification
- **What shipped:**
  - `src/Settings.tsx`: Added local draft state for Focus/Break minute inputs so users can clear/retype 2-digit numbers smoothly without fighting controlled validation, restoring the saved value on blur if invalid.
  - `src/FocusTimer.tsx`: Wired `useToday()` so the daily focus session counter automatically rolls over at midnight if the app stays open across days.
  - `src/Money.tsx`: Made 6-month cash flow bar percentage math pure BigInt (`(v * 100n) / maxVal`) to stay overflow-safe for arbitrarily large balances.
- **Verification:** Full `npm run build`, `npm test` (Node + Vitest), and `cargo test --manifest-path src-tauri/Cargo.toml --quiet`.
- **Reverted:** None.
- **Needs user decision:** None.
- **Unverified:** Live desktop Tauri window (`npm run tauri dev`) was not launched interactively; all new features were verified via TypeScript build, Vite bundle, MCP bundle, unit tests, React Testing Library UI integration tests, and Rust tests.
