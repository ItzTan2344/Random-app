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
