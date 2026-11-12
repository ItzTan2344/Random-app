# Implementation ledger: agent-study-sessions

- Baseline: seven Node tests pass. Rust is installed outside PATH; use its absolute path or set PATH for commands.
- Ruling: work in the existing directory on `feat/agent-study-sessions`; the repository has no commits and a worktree cannot preserve its untracked source.
- Ruling: no subagents or automatic commits, per user instructions. Perform final review in this session.
- Pre-flight: Rust models/store define the contract consumed by React and MCP. Use one `study_request(operation, arguments)` Tauri command rather than repetitive wrappers; operation allowlists remain distinct for local UI and agent bridge.
- Task 1: tests written for validation, durable storage, revisions, retry deduplication, undo, interaction invalidation, size limits, and two SQLite connections.
- Tasks 1–4 implemented. Seven Rust tests, seven renderer/orchestration tests, and a stdio SDK protocol test cover the service and UI contracts.
- Ruling: use a separately served custom Tauri artifact protocol with its own CSP instead of blob/srcdoc. This avoids inheriting the host script restrictions or weakening the host's script policy. Opaque iframe sandbox and main-frame-only Tauri initialization isolate generated scripts.
- Ruling: bundle the adapter with esbuild using the root lockfile, rather than maintain a separate npm installation. Include the resulting single file as a Tauri resource. Installed users need Node, but no adapter dependency install.
- Ruling: add a 16 MiB stored-session limit and 128 concurrent visual limit to prevent unbounded documents/renderer memory; errors advise splitting sessions.
- Desktop check found current-session reselection cleared content. A new regression test reproduced the failure; select now preserves the current loaded session.
- Storage commands run on a blocking worker to keep SQLite lock waits off the desktop UI thread.
- WebView2 finding: Wry documents that Windows injects initialization into subframes despite main-frame-only flags. The initial namespace-absence assertion failed. Verified the actual boundary instead: opaque origin, CSP, blocked app-command writes and SQL-plugin writes, blocked storage, parent DOM, popups, external images, fetch, and nested frames. No usable desktop IPC was observed; docs explicitly describe the injected namespace.
- Desktop SDK test passed with bundled adapter, two clients, all block types, Mermaid, live follow-up, conflict/retry/undo, and quiz persistence after switching workspaces. An actual model/provider configuration in T3 Code remains unverified and was not modified.
- Workspace reads now take a SQLite read transaction so document and interaction state share a snapshot even across separate app instances.
- A regression test showed that failed draft values survived remount but their Retry error disappeared. Draft failures now use a shared subscribed snapshot, so both the value and failure message survive workspace switches; the test passes.
- Final review found persisted selections could load before event subscription completed. A delayed-subscription regression test reproduced it; initial reads now wait for subscription readiness.

## Delivery verification

- Implementation tasks 1–5 are complete, except actual model/provider configuration verification in T3 Code, which requires the user's chosen client setup and was not changed.
- `npm test`: 8 Node tests and 10 React/orchestration tests pass.
- `cargo test --manifest-path src-tauri/Cargo.toml`: 7 Rust tests pass.
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`: passes.
- `npm run tauri build -- --debug --no-bundle`: passes, including `npm run build` (TypeScript, Vite, standalone MCP bundle). Vite emits its chunk-size advisory.
- Final desktop test with `STUDY_EXPECT_RESTART=1`: passes. Verifies saved response and quiz state after restart, disabled connection after restart, real bundled stdio adapter, two MCP clients, all six block types, Mermaid, HTML interactions, sandbox boundary, live updates, idempotency, conflicts, undo, and workspace switches.
- Visual inspection in actual WebView2 confirms the session layout and custom simulation render. Offscreen cross-process iframes appear blank in full-page CDP captures; scrolling the artifact into view shows the rendered controls correctly.
- The useful acceleration lesson remains saved. Only test-launched app processes were closed. No client config, commits, publishing, or installer build was performed.
