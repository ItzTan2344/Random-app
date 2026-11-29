# Improvement log

Baseline: build passed. npm test: 10 Node tests passed, 42 Vitest passed, 2 command-palette tests timed out. Rust baseline running.

Rust baseline: 15 passed. JavaScript rerun reproduced the task focus failure. The note test passed on rerun.

## 1. Keep focus on the task selected in search
Candidates: focus the selected task reliably (keyboard users land on the result), restore focus after a theme command (keyboard continuity), defer Mermaid warming (less startup work).
Kept: apply the task focus during layout and prevent capture autofocus from competing with a pending task selection. The existing regression failed before the change. Build, 10 Node tests and 44 Vitest tests passed afterward.
Next: expose calendar task counts to assistive technology.

## 2. Describe task counts on calendar days
Candidates: announce task counts (screen-reader users can find populated dates), add arrow-key navigation (fewer Tab presses), make the agenda update easier to notice (clearer selection feedback).
Reverted: the first gate failed because the count was not resolved by the accessible-description query. The revised implementation passed the calendar test, but the full gate failed on the existing palette Escape animation test. No calendar code or test retained.
Next: check Notes search feedback.

## 3. Give feedback when Notes search finds nothing
Candidates: show a no-match message (distinguish an empty result from a blank shelf), clear the filter when opening a note from the palette (show the selected note), show the matched line from the note body (explain body matches).
Reverted: the Notes regression passed after implementation, but the existing palette Escape test failed both full gates, including a retry with fewer Vitest workers. No Notes code or test retained.
Next: fix palette dismissal before attempting another workspace change.

## 4. Remove palette commands on dismissal
Candidates: remove exiting commands immediately (prevent interaction with a closed palette), restore focus after toggling the theme (resume the previous keyboard task), defer Mermaid warming (reduce idle startup work).
Kept: dismissing or selecting a command now removes the palette immediately, trading the exit animation for immediate keyboard and accessibility cleanup. A new regression covers Escape and focus restoration. The first gate timed out in the existing Settings test. With the preview tab closed and one Vitest worker, the build and all 55 JavaScript tests passed.
Next: test the focus timer around its deadline.

## 5. Let an expired focus timer finish
Candidates: prevent a late Pause from stalling at zero (the break becomes available), announce mode changes (support muted and screen-reader use), remember a running timer across restarts (resume after reopening).
Kept: once the deadline has elapsed, Pause leaves the timer running so its next tick can finish the session. A fake-clock regression reproduced the stall and passed with the fix. The build, 10 Node tests and 46 Vitest tests passed with one Vitest worker.
Next time: revisit Calendar task counts and Notes search feedback in a fresh run. No user decision required for this run.

Browser smoke checks covered palette commands, calendar navigation, the Notes search field, and timer controls. Browser mode lacks Tauri storage. Native desktop and live screen-reader behavior were not exercised. Commits used a command-scoped Codex identity because Git had no author configured.

## Run 2026-11-29

Clean baseline from main. Build, 10 Node tests and 46 Vitest tests passed.

1. Notes search feedback. Candidates were a no-match message (explain a blank list, small), reveal a palette-selected note (keep selection visible, small), and calendar task counts (find busy days by ear, small).
Kept. Regression failed first, then the build and 57 tests passed. The status disappears on a match. Next: reveal a note opened from the palette.
2. Reveal opened notes. Candidates were clearing a stale filter after a palette jump (small, visible selection), showing body snippets around matches (medium, context), and retaining matching filters (small, preserve narrowed list).
Kept. Opening a palette result clears the sidebar filter, consistent with creating a note. The hidden-button regression failed before the change. Build and 58 tests passed. Next: calendar task counts.
3. Calendar day descriptions. Candidates were exposing task totals (small, hear busy days), keyboard grid navigation (medium, faster traversal), and exposing task titles on focus (small, potentially verbose).
Kept. The accessible-description query failed before the change and passed afterward, including a day with more tasks than fit in the cell. Build and 59 tests passed. Next: evaluate calendar keyboard navigation with a keyboard user.
Stopped after three iterations. Remaining candidates change interaction preferences without a demonstrated problem. No reverts or user decisions. Browser smoke check found 42 calendar days and the Notes search control. Data-backed behavior was covered with mocked SQL. Native desktop, Rust and a live screen reader were not exercised.
