# Agent study sessions

## Agreed experience

The user prompts an external agent in T3 Code. Through MCP, the agent creates a complete study response in Nerd room: concise explanations mixed with diagrams, quizzes, controls, and custom interactive visuals. All blocks render together; there is no compulsory step-by-step progression. Follow-up prompts append responses or revise an existing response. Sessions persist locally. Existing notes and the sketch board remain available.

The desktop app is a workspace and renderer; the external agent supplies the model. No additional model API key is needed for this workflow. Submitting a prompt in the app and automatically waking an external agent are outside the first release.

## Approaches

1. Built-in blocks alone: reliable, consistent, but limited for custom simulations.
2. HTML alone: flexible, but harder to validate, edit, and keep visually consistent.
3. A hybrid: typed study blocks plus isolated HTML artifacts. This is the selected direction from the conversation.

The following transport and storage details are implementation proposals, rather than user-specified requirements.

## Connection and ownership

Use a Node stdio MCP adapter that forwards a fixed set of operations to an authenticated loopback bridge owned by the running Tauri process. This keeps MCP protocol code outside the UI and allows client-launched adapters. Confirm client configuration with a real T3 Code agent/provider before claiming compatibility.

The app owns session storage and validation. Tauri commands and the loopback bridge call the same Rust service. The adapter never edits SQLite directly. Bind only to 127.0.0.1, use a random per-launch token, reject browser origins and unexpected Host headers, and keep credentials out of logs. A disabled-by-default connection toggle starts/stops the bridge. Store discovery information in an app-data connection file readable by the local adapter; remove it on shutdown and handle stale files.

Version the bridge API independently of MCP. Only expose Nerd room operations; no general SQL, filesystem, shell, or app-wide control tools.

## Session document

A session has an ID, title, timestamps, revision, and ordered responses. Each response has an ID, optional user prompt/context, a title, and ordered blocks. Every block has a stable ID and a type. Supported first-release types:

- Markdown: reuse the existing Markdown and strict Mermaid renderer.
- Diagram: Mermaid source rendered through the same renderer.
- Quiz: question, choices, correct choice, and explanation. Answers remain local to that response.
- Reveal: a short label and optional explanatory detail; main content never requires opening it.
- Slider: bounded numeric value and descriptive labels. Custom simulations use HTML artifacts rather than executable formulas in this block.
- HTML: a complete self-contained HTML document with inline styles and JavaScript.

Custom HTML can contain SVG diagrams, canvas drawings, and simulations. Editable agent shapes on the existing raster sketch board are a later feature, not a prerequisite for study diagrams.

Mutations use expected revisions and request IDs. A stale revision returns a conflict instead of overwriting an edit. Repeating a request ID must not duplicate a response. Save previous document versions and expose undo. Keep latest 30 versions per session. Persist quiz selections, reveal states, and slider values separately, keyed by response/block IDs; reset state when the relevant block definition changes. Arbitrary HTML runtime state need not survive reload in v1.

## MCP interface

- `study_list_sessions`: session summaries.
- `study_get_session`: complete document and revision.
- `study_create_session`: title and optional first response.
- `study_append_response`: complete response, expected revision, request ID.
- `study_update_response`: replacement response, expected revision, request ID.
- `study_undo`: restore previous version, expected revision, request ID.
- `study_list_notes` / `study_get_note`: read existing notebook content for study context.

Return persisted IDs and revisions only after commits succeed. Invalid documents return actionable field errors. Publish tool schemas with block examples. Changes emit an app event after commit; mounted Nerd room views reload without stealing selection or scroll position. Subscribe before initial fetch and use revisions to discard stale fetch results. Notebook writes are deferred until notebook persistence also has shared transactional ownership.

## Rendering and isolation

Use the interior library first for controls, copying source unchanged if a component is missing. Match the current quiet notebook styling. Provide session navigation, response headings, connection status/configuration, retryable errors, and undo. Prefer short prose and meaningful interactions; no forced animation or decorative progress mechanics.

HTML runs in an iframe with scripts allowed and without same-origin, popups, navigation, forms, downloads, or Tauri permissions. Apply an inner CSP that denies network access, frames, workers, and external assets. Allow inline script/style only inside the isolated document. Generated content cannot alter the parent document. Update the parent CSP narrowly to permit this renderer; validate actual WebView2 behavior before shipping. Do not grant remote or iframe origins desktop capabilities. Treat postMessage as untrusted; v1 needs no artifact-to-host commands. Supply a reset control for a broken artifact.

Validate payloads before persistence: maximum 2 MiB per mutation, 100 blocks per response, 256 KiB per HTML block, unique IDs, supported block types, and finite valid slider ranges. Invalid Mermaid or HTML must leave neighboring blocks and stored content usable. HTML isolation does not guarantee protection from CPU-heavy scripts; a hung WebView is a release concern to assess in desktop testing.

## Verification and delivery

Test validation, persistence, revision conflicts, request deduplication, undo, and MCP errors. Verify HTML isolation and live updates in the real Tauri/WebView2 app, including two connected agents. Run `npm run build` and Rust tests. Exercise the MCP adapter with a protocol client and one actual T3 Code study workflow. If desktop or client verification is unavailable, report it explicitly.

Deliver source, adapter launch/configuration instructions, and an example study session. Do not silently install configuration in external clients.
