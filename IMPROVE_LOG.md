# Improvement log

Baseline: build passed. npm test: 10 Node tests passed, 42 Vitest passed, 2 command-palette tests timed out. Rust baseline running.

Rust baseline: 15 passed. JavaScript rerun reproduced the task focus failure. The note test passed on rerun.

## 1. Keep focus on the task selected in search
Candidates: focus the selected task reliably (keyboard users land on the result), restore focus after a theme command (keyboard continuity), defer Mermaid warming (less startup work).
Kept: apply the task focus during layout and prevent capture autofocus from competing with a pending task selection. The existing regression failed before the change. Build, 10 Node tests and 44 Vitest tests passed afterward.
Next: expose calendar task counts to assistive technology.
