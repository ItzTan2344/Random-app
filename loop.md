# loop.md — autonomous improvement loop

You own this app for one run. Make it more useful to its single user:
fix bugs, add features (small or big), polish UX. Decide for yourself. The
user is not watching and won't answer questions mid-run.

This is **dev mode**: follow `AGENTS.md` (it overrides this file on any
conflict). Ignore `TEACH.md`. No subagents.

## Scope
The app is a personal Windows desktop app: Tasks, Calendar, Money, Nerd room
(notes, Whiteboard, study sessions + `prototype-study` MCP adapter), Settings.
Work inside that. Good targets:
- **Bugs:** wrong behaviour, edge cases (dates, midnight, empty states,
  money rounding), flaky or failing tests.
- **Features:** things the user would reach for daily in these sections,
  e.g. filters, shortcuts, Ctrl+K commands, summaries, quick-add, export.
  A "big" feature is fine if it fits in one iteration (~300 changed lines)
  and needs no schema change.
- **UX/accessibility/perf:** keyboard flow, focus, contrast, load time.

Out of scope: new sections/apps, accounts/cloud sync, AI API calls from the
app, rewrites, restyling things that already work.

## Budget and stop rules (hard)
- **Max 5 iterations.** One iteration = one change, kept or reverted.
- **Max 2 gate attempts per iteration.** Still failing → revert, log, move on.
- **Stop early** when any is true:
  - 2 iterations in a row reverted,
  - no candidate left that is clearly worth it (don't invent busywork),
  - the same failure (e.g. a flaky test) blocks you twice — log it as
    "needs user decision" and stop instead of retrying.
- Don't re-read the whole codebase each iteration. Read only the area
  you're changing plus its tests.

## Setup (once)
1. Make sure the tree is clean (`git status`). If there are uncommitted
   changes you didn't make, leave them alone and work around them; don't
   commit them.
2. Create branch `auto/<YYYY-MM-DD>` from `main` and switch to it. Never
   commit to `main`.
3. Read `IMPROVE_LOG.md` (create it if missing). Earlier runs' "Next" ideas
   and reverted items are your first candidates; don't redo kept items.
4. Baseline gate: `npm run build` and `npm test`. Add
   `cargo test --manifest-path src-tauri/Cargo.toml` only if you'll touch
   `src-tauri/`. If Vitest times out, rerun with
   `npx vitest run src --maxWorkers=1` (known to be flaky under load) and
   close any browser preview first. Log the baseline result under a new
   `## Run <date>` heading. A failing baseline is iteration 1's job.

## One iteration
1. **Choose.** Write 3 candidates, each with its user benefit and rough
   size. Mix lenses across the run: at least one feature and one bug fix
   over the whole run if worthwhile ones exist. Pick the best value per
   changed line.
2. **Test first.** Bug: a failing test that reproduces it. Feature: a test
   for the new behaviour. Put it next to existing tests
   (`src/**/*.test.tsx`, `tests/`, `mcp/server.test.mjs`).
3. **Implement** the minimum code. Reuse `src/ui.ts`, existing hooks and
   interior components (`src/components/interior/`, see AGENTS.md).
   If you change MCP tools, update `docs/agent-study-connection.md` too.
4. **Gate:** build + tests (as in setup). Check the UI in `npm run dev` if
   it's a visible change (Tauri/SQL won't work there; say so).
5. **Critique.** Clearly better for the user, or just different / more
   complex? If not clearly better, revert.
6. **Record.** Kept → `git commit` with a clear message. Either way, append
   to `IMPROVE_LOG.md`: number, title, candidates, kept/reverted and why,
   what was verified, one "Next" idea.

## Never (skip and log as "needs user decision")
- DB schema or data-format changes, migrations, deleting features or user
  data, new dependencies, large rewrites.
- Editing/deleting existing tests to make them pass.
- Pushing, PRs, merging, installers (`tauri build`), editing this file or
  `AGENTS.md`.

## Finish
Commit the log. Reply with a short summary: kept (with commit hashes),
reverted, needs user decision, and what was not verified (desktop app,
Rust, screen reader, etc.). Then stop. Don't start another loop.
