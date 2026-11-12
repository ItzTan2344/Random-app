# Agent Study Sessions Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task in this session. User instructions prohibit subagents.

**Goal:** Let external agents create and revise saved, fully rendered interactive study sessions in Nerd room through MCP.

**Architecture:** A stdio MCP adapter forwards typed operations to an authenticated Tauri loopback bridge. Bridge requests and Tauri commands share a transactional Rust session service. React renders persisted blocks and listens for committed changes.

**Tech Stack:** Existing Tauri v2, React 19, TypeScript, SQLite, Markdown/Mermaid, interior controls; Node MCP adapter. Select current official MCP SDK and Rust HTTP/SQLite dependencies against their primary documentation during implementation.

**Spec:** `docs/superpowers/specs/2026-11-12-agent-study-sessions.md`

## Global constraints

- Do all work in this session; do not spawn subagents.
- Keep existing notes and sketch board available; no notebook write tools in v1.
- All blocks render together; no compulsory step-by-step progression.
- Maximum 2 MiB per mutation, 100 blocks per response, 256 KiB per HTML block.
- Latest 30 document versions retained per session; revisions and request IDs protect mutations.
- Prefer interior controls, copied unchanged; run `npm run build` before completion.
- No external-client configuration changes without a user request.

## Review focus

1. Agent retries after a lost reply must not duplicate content (Task 1).
2. Simultaneous agents and edits during fetch must not lose committed changes (Tasks 1 and 3).
3. HTML attempting IPC, network requests, or parent access must remain isolated (Task 2).
4. An app restart or failed bridge startup must not leave a misleading usable connection (Task 4).
5. Removed/replaced blocks must not inherit incompatible old interaction state (Tasks 1 and 3).

## File boundaries

- `src-tauri/src/study/model.rs`: validated serde documents and limits.
- `src-tauri/src/study/store.rs`: session tables, transactions, versions, interaction state, note reads.
- `src-tauri/src/study/mod.rs`: service operations, command wrappers, committed change events.
- `src-tauri/src/study/bridge.rs`: loopback lifecycle, authentication, fixed operation routing.
- `src/study/types.ts`, `api.ts`: frontend documents and command/event wrappers.
- `src/study/StudyBlock.tsx`, `HtmlArtifact.tsx`: typed block rendering and artifact isolation.
- `src/study/StudySessions.tsx`, `ConnectionPanel.tsx`: session experience and MCP setup.
- `mcp/package.json`, `mcp/server.mjs`, `mcp/server.test.mjs`: standalone adapter and protocol tests.
- Modify `src/NerdRoom.tsx`, `src/NotePreview.tsx`, `src/index.css`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` as needed.
- `docs/agent-study-connection.md`: end-user setup and tool examples.

### Task 1: Shared session service and storage

**Interfaces:** `StudySession { id, title, createdAt, updatedAt, revision, responses }`; `StudyResponse { id, prompt?, title, blocks }`; discriminated `StudyBlock` types from the spec. Commands `study_list_sessions`, `study_get_session`, `study_create_session`, `study_append_response`, `study_update_response`, `study_undo`, `study_get_interactions`, `study_set_interaction`, `study_list_notes`, `study_get_note`. IDs are strings, revision is a nonnegative integer, mutation requests include `requestId` and (except create) `expectedRevision`. Errors have `code`, `message`, optional `field` and `currentRevision`.

- [ ] Inspect existing storage tests and migration history; read official documentation for selected Rust SQLite dependency. Keep existing schema/data intact; use explicit transactional migrations for new study tables.
- [ ] Add Rust tests for malformed/oversized blocks, duplicate IDs, slider NaN/ranges, quiz indices, and unknown block types; confirm they fail before implementing validation.
- [ ] Implement model validation and matching TypeScript types; byte limits use UTF-8 bytes.
- [ ] Add temporary-database tests for round-trip documents, persistence after reopen, two writers using one expected revision, retry deduplication (including retry after subsequent writes), request-ID reuse with a different payload, 30-version retention, undo, rollback on error, and changed block interaction invalidation.
- [ ] Implement transactional storage/service and Tauri commands. Store request outcomes for idempotent retries; reject mismatched reused IDs. Keep interaction writes separate from document revisions and check the block definition fingerprint before accepting a state write. Read existing notes without changing their storage format.
- [ ] Emit `study-session-changed` with `{ sessionId, revision }` only after commits. Register commands in `lib.rs`.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml`; require the new service tests to pass.

### Task 2: Render study blocks and isolate HTML

**Interfaces:** `StudyBlockView({ block, state, onStateChange })`; `HtmlArtifact({ html, title })`; export existing `Diagram({ source })` for reuse. State callbacks carry block ID, definition fingerprint, and validated state.

- [ ] Read current interior controls before choosing components; copy any missing source unchanged from the user's library.
- [ ] Add meaningful renderer tests using a suitable minimal React test harness: quiz answer/explanation, keyboard controls, bounded slider, changed-definition reset, and per-block error fallback. Confirm failures before implementing behavior.
- [ ] Implement Markdown, Mermaid, quiz, reveal, slider, and HTML blocks. Use stable keys and accessible labels; preserve iframe instances when unrelated blocks update.
- [ ] Implement iframe sandbox and inner CSP from the spec; make only the necessary parent CSP change. Add reset and explicit artifact title. Do not execute generated code in the React window.
- [ ] Verify in desktop WebView2 that inline artifact scripts run while fetch, external images, parent DOM, Tauri IPC, nested frames, forms, and popups fail. Record what was actually tested; a browser-only test is insufficient.
- [ ] Run renderer tests and `npm run build`.

### Task 3: Saved study sessions in Nerd room

**Interfaces:** frontend `studyApi` wraps Task 1 commands; `subscribeStudyChanges(listener): Promise<() => void>` wraps the committed-change event. `StudySessions` owns selection/loading and composes Task 2 renderers.

- [ ] Add tests for subscribe-before-fetch races, stale fetch results, changed-block interaction invalidation, and save errors retaining unsaved state. Confirm failures before implementing orchestration.
- [ ] Add a Sessions view alongside Write, Preview, and Sketch board. Render each response completely with prompt context and headings; preserve the user's selected session and position on external updates.
- [ ] Implement session list/create/open, empty and loading states, retryable errors, and undo. Load persisted interactions and save them with their definition fingerprints.
- [ ] Add responsive styling that matches existing Nerd room patterns. No in-app prompt submission control implying an external agent is listening.
- [ ] Run the focused tests, existing regression tests, and `npm run build`.

### Task 4: Local bridge and MCP adapter

**Interfaces:** versioned bridge envelope `{ apiVersion: 1, operation, arguments }`; operations map only to Task 1 service calls. `study_connection_status`, `study_connection_start`, `study_connection_stop` are local Tauri commands. The discovery file contains version, loopback URL, process ID, and token; no token appears in UI logs or tool replies.

- [ ] Read current official MCP SDK transport/server examples and verify the intended T3 Code provider's configuration mechanism. Pin the adapter dependency and commit its lockfile during implementation.
- [ ] Add bridge tests for absent/wrong tokens, unexpected Origin/Host, payload limits, unsupported operations, disabled connection, occupied ports, restart/stale discovery, and clean shutdown. Confirm failures, then implement bridge lifecycle and routing.
- [ ] Add adapter protocol tests for initialize, tools/list, create/get/append/update/undo, note reads, validation errors, conflict replies, and disconnected app. Use the SDK client over actual stdio; diagnostics must go to stderr.
- [ ] Implement `mcp/server.mjs` using discovery-path input and typed tool schemas. Return actionable app-offline errors and persist no model credentials. Include tool descriptions with a compact complete response example.
- [ ] Implement ConnectionPanel with disabled-by-default toggle, actual connection status, and copyable adapter launch instructions. The external client launches the adapter; the app launches the bridge.
- [ ] Run bridge tests, `node --test mcp/server.test.mjs`, and `npm run build`.

### Task 5: End-to-end delivery

- [ ] Write setup instructions with an absolute-path Windows command/args example, app-running requirement, supported tools, artifact restrictions, and troubleshooting. Avoid claiming all T3 Code providers share one configuration format.
- [ ] Use an SDK client to create a session containing every block type, append a follow-up, revise a response, retry the same mutation, and undo. Reopen the app to verify persistence.
- [ ] Verify two clients produce a conflict rather than data loss; check live updates with Nerd room mounted and after switching away/back. Verify old notebook and sketch-board data still open.
- [ ] Exercise one actual T3 Code agent workflow when client access is available. If unavailable, mark that integration unverified instead of claiming success.
- [ ] Run `npm run build`, existing/new frontend tests, adapter tests, and `cargo test --manifest-path src-tauri/Cargo.toml`. Run a desktop smoke test; distinguish UI compilation, Rust tests, and actual desktop execution in the delivery report.

## Execution

The user approved this plan and authorized implementation in this session without subagents. Implementation and verification are recorded in `2026-11-12-agent-study-ledger.md`. No automatic commits, publishing, or external-client configuration edits are part of this plan.
