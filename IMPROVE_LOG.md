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
