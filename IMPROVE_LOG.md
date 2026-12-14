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

---

# App improvement loop (2026-12-06)

Vite ran at http://localhost:1420/ on `auto-improve`. Baseline `npm run build` and `npm test` passed (10 Node tests and 62 Vitest tests). Vite does not provide the desktop SQLite bridge, so browser checks use disposable fixtures where needed.

## 1. Weekly Calendar agenda

The month view truncates busy dates, and the sidebar shows one day at a time. [Todoist Upcoming](https://www.todoist.com/inspiration/todoist-upcoming-view) groups work by day, and [a Todoist community discussion](https://www.reddit.com/r/todoist/comments/1gam5yt) describes using the weekly view for planning.

- Users can now review the full week in one calendar agenda.
- Users can now schedule undated tasks from Calendar.
- Users can now filter Calendar by task list.

Picked the weekly agenda because it helps plan across dates without adding another task model.

Verified: build, all 73 tests, and Vite with three disposable tasks on one date. The weekly agenda shows all three and advances to the next week. Next: make existing Markdown notes easier to bring into the app.

## 2. Markdown note import

Nerd room exports individual notes but has no way to bring files back in. [Obsidian's Markdown import guide](https://obsidian.md/help/import/markdown) and [Joplin's import guide](https://joplinapp.org/help/apps/import_export/) use local Markdown files as a migration path.

- Users can now import multiple Markdown files as editable notes.
- Users can now start a note from a reusable template.
- Users can now jump between sections of a long note using a heading outline.

Picked import to complement the existing export and cut out manual copying.

Verified: build, all 74 tests, and Vite with two synthetic Markdown files. The regression test checks the existing note survives a same-title import. A timing-sensitive Settings test failed on the first full run and passed when rerun. Imported titles come from file names, and attachments are outside this import. Next: reduce repetitive Money entry.

## 3. Duplicate Money transactions

Money history offers edits and deletion. Re-entering a similar purchase means typing its details again. [YNAB's transaction guide](https://support.ynab.com/en_us/how-to-edit-and-delete-transactions-BJG4oS1s) includes duplication, and [a YNAB user request](https://www.reddit.com/r/ynab/comments/1sp29b9/small_feature_request_am_i_alone_in_this/) explains why today's date is a useful default.

- Users can now duplicate a transaction as an editable draft dated today.
- Users can now schedule automatically repeating transactions.
- Users can now save category-and-amount presets for new entries.

Picked duplication because it speeds up irregular purchases and lets the user review the amount and date before saving.

Verified: build, all 75 tests, and Vite with an in-memory Money ledger. Confirmed Copy creates a row only on save and leaves the original and the separate entry draft intact. Baseline Settings test timed out under concurrent load and passed on a standalone rerun. Next: speed up capturing a whole task list.

## 4. Paste a task list

Tasks currently accepts one title per submission, so a checklist needs multiple entries. [TickTick documents batch clipboard capture](https://help.ticktick.com/articles/7055782422935240704), and [Todoist's changelog](https://www.todoist.com/help/todoist/product-updates/2026-changelog-HD3jJAtLd) describes letting users review multiple tasks before saving.

- Users can now paste a list and create one task per line in a single save.
- Users can now apply a shared due date to multiple existing tasks.
- Users can now turn a note selection into a new task.

Picked batch capture because it removes repeated entry and can save the entire batch atomically.

Verified: build, all 76 tests, and Vite with two pasted tasks. The test verifies all rows use one insert and that a failed save leaves the text available for retry. Smart parsing is opt-in. Next: check the four new workflows at the app's minimum window width and under keyboard use.

## 5. Keyboard and minimum-window verification

At 900 × 600, the new controls fit, but cancelling a Money copy dropped keyboard focus onto the page body. The Settings integration test also timed out twice when the production build ran concurrently. The [W3C focus placement draft](https://www.w3.org/TR/2026/WD-wcag-3.0-20260910/) describes returning focus to the original control after dismissal.

- Users can now continue from Duplicate after saving or cancelling with the keyboard.
- Users can now see the Money copy action stay visible at the minimum window width.
- Users can now retry the four workflows after restarting the desktop app with saved data.

Picked focus restoration for the polish pass. The 900 × 600 browser checks showed no clipped controls, and a separate desktop profile can verify actual writes and reloads.

Verified: final build, all 76 tests, and the four workflows in the Windows Tauri app using a separate app identifier and SQLite profile. One bulk save created three tasks, including the third task visible in Calendar's weekly agenda. The desktop file picker imported a Markdown note. Money returned focus to Duplicate on Escape and saved an edited copy separately. A full desktop process restart confirmed that the tasks, transactions, and note persisted. The preview at 900 × 600 showed no clipped controls in the four workspaces. Standalone test runs avoid the concurrent-build Settings timeout.

No features were reverted and no decisions are pending. The Vite server remains running at http://localhost:1420/. The installer and Rust unit suite were outside this loop's verification.

---

# App improvement loop, run 2 (2026-12-06)

`auto-improve` was fast-forwarded to `main` (`5fb4e1b`). Vite runs at http://localhost:1420/. Baseline: `npm run build` passes, `npm test` passes (10 Node + 66 Vitest). Browser checks fake the Tauri SQL bridge with an in-memory `window.__TAURI_INTERNALS__` injected after page load, so nothing touches real data.

## 1. Flashcards and spaced review from notes

Nerd room is meant for learning, but notes are only read back by hand. The [Obsidian Spaced Repetition plugin](https://github.com/st3v3nmw/obsidian-spaced-repetition) and [Retain](https://community.obsidian.md/plugins/retain) both turn `Question :: Answer` lines inside ordinary notes into scheduled cards, which keeps cards next to the material.

- Users can now review `front :: back` lines from any note as spaced-repetition flashcards.
- Users can now bulk-move overdue tasks to today.
- Users can now drag tasks between Calendar days.

Picked flashcards: it's the biggest step for the study side and builds on existing notes. Nothing new has to be typed anywhere else.

Shipped: `src/flashcards.ts` (card extraction that skips code fences and `std::x` style paths, simplified SM-2 with Again/Hard/Good/Easy), the `src/Review.tsx` view (Space to reveal, 1–4 to grade, missed cards come back in the same session, rendered with the note Markdown/KaTeX preview), and a Review tab in Nerd room. Progress is stored as a new kv key `nerd_review_v1`, with no schema change. Card identity is note id + front text, so editing a question resets that card.

Verified: build, 70 Vitest + 10 Node tests (new unit + integration tests), and Vite with a fake bridge. Three cards were found (fence excluded), the KaTeX answer rendered, grading saved the expected schedule and the session ended with "All caught up". Next: task triage for overdue work.

## 2. Overdue triage in Tasks

Overdue tasks only showed a red date and a count in the sidebar. Rescheduling them meant opening Edit on each one. Todoist's [Today view help](https://www.todoist.com/help/articles/plan-your-day-with-the-today-view-UVUXaiSs) offers bulk reschedule for overdue work. A [Remember The Milk idea thread](https://www.rememberthemilk.com/forums/ideas/12803/) asks for the same thing, and a ClickUp request points out that people sometimes want to pull only *some* overdue tasks forward.

- Users can now move every overdue task to today in one click, or pull single ones forward, with Undo.
- Users can now see a "Today / Upcoming" smart filter in Tasks.
- Users can now drag tasks between Calendar days.

Picked triage because it removes a repeated multi-click chore and covers both the "all" and "some" cases.

Shipped: a red "N overdue · Move all to today" strip above the open list (respects the current list filter), a per-row "Do today" button on overdue rows, and an Undo that restores original dates. Undo skips any task whose date changed after the move. It is one `UPDATE` per action, with no schema change.

Verified: build, 71 Vitest + 10 Node tests (new test covers bulk move, Undo skipping an edited row, and single-row move), and Vite with four fake tasks. Two moved, Undo restored both dates. The first label "Today" looked identical to the due-date label, so it was renamed "Do today". Next: Money recurring bills or Calendar rescheduling.

## 3. Drag tasks between Calendar days

Calendar could only push a task forward one day at a time with the → button. Asana users ask for [click-drag to change a date without opening the task](https://forum.asana.com/t/click-drag-to-change-date-in-calendar-view-without-opening-task/1156421). [Todoist's keyboard move guide](https://www.todoist.com/help/todoist/features/move-tasks-with-the-keyboard-in-todoist-rEqeMsjMH) shows the same move needs a non-pointer path too.

- Users can now drag a task onto any day in the month grid or week list to reschedule it.
- Users can now see a Today/Upcoming smart filter in Tasks.
- Users can now schedule repeating bills in Money.

Picked drag-to-reschedule as the most natural planning gesture in a calendar.

Shipped: native HTML drag-and-drop in `src/Calendar.tsx`. Tasks in month cells, the week list and the day agenda (which includes the "+N more" ones) are drag sources. Every month cell and week row is a drop target with a dashed accent highlight. A drop runs the same `UPDATE … repeat_day = NULL` the → button already used and selects the destination day. The → button stays as the keyboard path. No new dependency.

Verified: build, 72 Vitest + 10 Node tests (new drag/drop test checks the highlight and the update), and a real pointer drag in the Vite preview moved "Plan trip" Dec 20 → Dec 23. The first version put a `title` on draggable rows, which replaced the agenda item's accessible name, so it was removed. Not checked: drag inside the WebView2 desktop window (same Chromium engine).

## 4. Recurring Money entries

Rent, salary and subscriptions had to be retyped (or duplicated) every month. Recurring transactions were logged as a candidate last run. YNAB's [scheduled transactions](https://support.ynab.com/en_us/scheduled-transactions-a-guide-BygrAIFA9) show upcoming repeats in their own section of the register. Actual Budget's [schedules](https://actualbudget.org/docs/schedules) can post automatically or wait for manual approval. This app uses manual approval, so nothing enters the ledger by itself.

- Users can now mark any transaction "Repeat monthly" and post it into later months with one click.
- Users can now set budgets per category.
- Users can now see a Today/Upcoming smart filter in Tasks.

Picked recurring entries because they remove the most repetitive Money input, and confirm-to-post keeps the ledger honest.

Shipped: `src/recurring.ts` (templates stored as kv `money_recurring_v1`, with serialized read-modify-write, month-end clamping such as 31st → Feb 28/29, and per-month posted tracking) and `src/RecurringBills.tsx`. The panel appears for any month on or after a template's start and lists each entry with Post or "Posted", plus "Post all N" and Stop. Posting several entries is one multi-row `INSERT`. Stop removes the template only, never past transactions. Adding the same entry twice is ignored. There is no schema change.

Verified: build, 74 Vitest + 10 Node tests (new unit test for clamping/pending, integration test for repeat → next month → post once), and Vite with a fake ledger: two November entries were repeated, "Post all 2" created Dec 30 and Dec 3 rows, and totals updated. An existing budget test mocked every kv key as `"1e309"`, so it now scopes that fixture to `money_budget`. The assertions are unchanged. Known limit: if the kv write fails right after the insert, the panel says so and asks the user to check history, because the entry stays unmarked.

## 5. Polish and verification pass

Re-used each new feature at the 900 × 600 minimum window size and by keyboard. The WCAG 2.2 note on [dragging movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) confirmed Calendar needs a non-drag path. The existing → button and Tasks Edit cover it.

- Users can now press Enter on Review's focused buttons without accidentally revealing the answer.
- Users can now see when their next flashcard review is due once they're caught up.
- Users can now drag tasks from Tasks onto Calendar (not done: different views).

Fixed: Review's global Space/Enter shortcut also fired on a focused button, so Enter on "End review" revealed the answer instead. Shortcuts now skip buttons and links, and the digit keys still work. Added "next review Tomorrow/…" to the caught-up state.

Checked at 900 × 600: no horizontal overflow in Tasks, Calendar, Money or Nerd room. The 7-tab Nerd room toolbar fits with two-line labels for the longer names, as before this run. Each Money history row keeps all five controls on one line.

Verified: final `npm run build`, 75 Vitest + 10 Node tests (new regression test for the button-focus fix).

**Run summary:** shipped spaced-repetition flashcards, overdue triage with Undo, Calendar drag-to-reschedule, and recurring Money entries. Nothing was reverted and nothing needs a decision. New kv keys `nerd_review_v1` and `money_recurring_v1`. No table/schema changes, no new dependencies. Not verified: the Tauri desktop window (all browser checks used a fake SQL bridge), `cargo test` (Rust untouched), and the installer. Next ideas: per-category budgets, a Today/Upcoming smart filter in Tasks, and cloze (`{{c1::…}}`) flashcards.

# App improvement loop, run 3 (2026-12-14)

Start: `auto-improve` = `main` at `48b60f5`. Baseline: `npm run build` passes; `npm test` 10 Node + 75 Vitest pass, but `App.test.tsx` "workspace preferences survive reopening…" fails about 2 runs in 5 on the untouched baseline (its 1 s wait for the lazy Settings chunk is too short under full-suite load). Browser checks this run use Vite with a fake Tauri bridge backed by a **real SQLite file** (`node:sqlite`, scratchpad only, not committed), so SQL runs for real; the Tauri window itself is still unverified.

Research: Sunsama-style daily planners are praised for a calm "what am I doing now" focus but criticised for planning overhead ([ClickUp's Sunsama review](https://clickup.com/blog/sunsama-review/)). Things 3's Today list is loved for showing only the day ([App Store listing](https://apps.apple.com/us/app/id904237743)). Lesson: link "what I'm working on" to the timer with zero setup.

Pitches:
- Practical: users can now filter Tasks to Today + overdue.
- Bold: users can now start the focus timer *on a task*, see it in the timer, log the minutes to it and check it off when the session ends.
- Almost unreasonable: users can now open a Today page that turns their tasks into focus blocks and closes the day with a shutdown that rolls work forward.

## 1. Focus on a task

Before: the sidebar timer had no idea what you were working on, and finishing a session did nothing to your tasks. After: every open task has **Focus**. One click starts a session (or switches the task mid-session without restarting the clock). The sidebar shows the task, the row shows "In focus" and later "25m focused", and when the session ends the timer asks "Done with …?" with **Mark done** / **Not yet**.

Shipped: `src/focusTarget.ts` (target + per-task minutes in localStorage, same pattern as the existing daily focus log, plus a tiny subscribe/emit), changes in `FocusTimer.tsx` and `Tasks.tsx`. Mark done reuses `toggleTask`, so a repeating task moves to its next date just like the checkbox. Deleting, completing or renaming the focused task in Tasks updates or clears the target. No schema change, no dependency.

Verified: real SQLite run. Clicked Focus on "Fix login bug", fast-forwarded the clock 26 min: the break started, "25m focused" appeared and Mark done set `done = 1` in SQLite and refreshed the list (8 → 7 open). New Vitest tests cover focus → switch task (clock keeps running) → finish → Mark done, and a stale target clearing. Also fixed the flaky baseline test by waiting up to 5 s for the lazy chunk (no assertion changed): 6/6 clean runs.

Tradeoffs: at 900 × 600 the long task title truncates (full title on hover) and the sidebar now scrolls slightly when a task is in focus. Per-task minutes live in localStorage, so they are not in the SQLite backup. Next: a Today page to make Focus the obvious first move each day.

## 2. Today page

Before: the app opened on the Tasks list. Seeing the day meant visiting four workspaces: Tasks for what's due, Nerd room for flashcards, Money for bills, the sidebar for focus time. After: a **Today** page (top of the sidebar, Alt 0, the new default for first launch) greets you and lists overdue and today's tasks with checkboxes and **Focus**. It names tomorrow's tasks and shows three tiles: focus minutes today, flashcards due (**Review now** opens Nerd room straight on Review) and money spent this month (**N repeating entries to post** opens Money).

Shipped: `src/Today.tsx` (reads existing data only: tasks, `nerd_room_notes_v1` + `nerd_review_v1` through `flashcards.ts`, `money_recurring_v1` through `recurring.ts`, one `SUM` over transactions, the existing daily focus log). Each tile loads on its own, so one failing source blanks one tile, not the page. Existing Alt 1–5 shortcuts keep their numbers, and users with a remembered section still open where they left off. AGENTS.md layout line updated.

Verified: real SQLite run. Tiles showed 365 spent (45 + 300 + 20), 3 cards due and 1 repeating entry. Checking "Call mom" set `done = 1` and the summary went from 4 to 3. Focus from Today retargeted the sidebar timer. Review now opened Nerd room on "3 cards to review", and Alt 0 / Alt 1 switched views. At 900 × 600 the tiles first stacked as three full-width cards; they now sit three across. New Vitest test covers the summary, tiles, both links and check-off; the App test that pinned the first-launch fallback to Tasks now expects Today (an intended change). 78/78, 3 runs.

Tradeoffs: Today repeats a slice of Tasks (no edit/delete there, on purpose). Money shows a bare number like the rest of Money (no currency chosen yet). Next: deepen the loop with an end-of-day close-out, or polish.

## 3. Focus streak and week chart

Before: the timer forgot everything at midnight, so there was no sense of progress over days. After: Today's Focus tile shows a 7-day bar chart (today in accent colour, per-day minutes on hover, a text summary for screen readers) and a streak line: "4-day streak", "Day one of a streak", or "3-day streak · focus today to keep it" when today hasn't started yet. Habit trackers lean on this kind of "don't break the chain" nudge. It needs no input beyond using the timer.

Shipped: `src/focusHistory.ts` (per-day totals in localStorage, kept 90 days, bad entries ignored) with a unit test. `FocusTimer` writes the day's total from the existing daily log after each focus session, so sessions logged before this history existed still count. No schema change.

Verified: unit tests for a streak across a month end, "today not started yet", a broken streak, pruning and bad data. Real browser run with four seeded past days showed the right bars and a 4-day streak. Two fast-forwarded sessions moved today's bar and the stored total to 50 → 75, matching the timer's own log. The first version *added* minutes to the history, so on upgrade day it stored 25 while the log said 50; it now stores the log's daily total. 80/80 tests, build passes.

Tradeoffs: history is in localStorage like the rest of the focus data (not in the SQLite backup). Skipped: break days or weekly goals. Next: final verification.

## 4. Move what's left to tomorrow

Before: a task you couldn't get to sat on Today as "carried over" forever, and rescheduling meant opening it in Tasks and editing the date. After: every row on Today has **Tomorrow**, and when more than one task is left a **Move all N to tomorrow** button closes out the day in one click. The result line "Moved N tasks to tomorrow." has **Undo**, which puts back each task's original date. This is the "roll over what's unfinished" step that daily planners like Sunsama build into the end of the day.

Shipped: changes in `src/Today.tsx` only. One `UPDATE tasks SET due = …` for the chosen open tasks; Undo restores each original date, but only for tasks still on tomorrow's date, so a task edited in between isn't overwritten. No schema change.

Verified: real SQLite run. "Move all 3 to tomorrow" set all three dues to 2026-12-15, the page showed "Nothing is due today. A clear day." and Undo restored the exact original dates (Dec 12, Dec 13, Dec 14). The Today Vitest test now covers moving one task, the tomorrow line and Undo. Build passes, 80/80 Vitest + 10/10 Node.

Tradeoffs: Undo lasts until you leave the page (no persistent history). Repeating tasks are moved like any other, which pushes only this occurrence. The 900 × 600 check of the rows was skipped (the preview window wouldn't resize); at 1280 wide, title, chip, date, Tomorrow and Focus fit on one line.

## 5. Final verification

Reviewed the combined diff against `48b60f5` (13 files, about 720 lines added, no dependency or schema change). It turned up one gap: checking off the task in focus *on Today* left the timer showing that task (Tasks already cleared it, Today didn't). The Today test was extended first and failed, then the fix: a finished one-off task now clears the timer. A repeating task stays, since it is still open on its next date. Traced the riskiest flow in the real-SQLite browser run: Focus on "Read chapter 5" from Today, then check it off. SQLite showed `done = 1`, the sidebar target and stored target were gone, and the summary went from 3 to 2. Final: `npm run build` passes, `npm test` 10/10 Node + 80/80 Vitest, two runs.

Not verified: the Tauri desktop window itself (all browser runs used a scratch SQLite bridge), the installer, and `cargo test` (no Rust changed). Focus target, per-task minutes and focus history live in localStorage, outside the SQLite backup.
