# Connect an agent to Nerd room

Prototype renders study material supplied by your external agent. Chat with the agent in T3 Code; complete responses appear in the desktop app. Each response can mix Markdown, Mermaid, quizzes, sliders, optional details, and interactive HTML. There is no extra model account or API key to configure in Prototype.

## Setup

1. Build/start the desktop app. During development, use `npm install`, then `npm run tauri dev`. Rust and the Windows build prerequisites are required. `npm run build` builds the UI and standalone MCP adapter; `npm run tauri build` bundles that adapter with the app.
2. Open **Nerd room → Study sessions → Agent connection**.
3. Click **Enable agent connection**, then **Copy config**.
4. Add the copied server to the MCP configuration used by your agent/provider in T3 Code. Different providers may use different configuration formats; preserve the supplied command and argument array. Restart/reconnect that provider's MCP client if needed.
5. Ask the agent to list study sessions to confirm the connection.

Node.js 20.19+ or 22.12+ is required on PATH for the adapter (Node 24 was used for verification). An installed app includes a single bundled adapter file; it does not need a separate `npm install`.

Example for this source checkout; the app supplies the actual paths for an installed build:

```json
{
  "mcpServers": {
    "prototype-study": {
      "command": "node",
      "args": [
        "D:\\Game\\prototype_app\\mcp\\dist\\server.mjs",
        "--connection",
        "C:\\Users\\DO MINH TAN\\AppData\\Roaming\\dev.prototype.app\\agent-connection.json"
      ]
    }
  }
}
```

If your provider uses TOML or another format, use `node` as its command and the same three arguments as its argument list. Do not paste the connection file's contents into a prompt: it contains a local connection credential. The copyable configuration contains only paths.

## Try a lesson

> Use Prototype's study tools to create a session about TCP congestion control. Give me a complete visual lesson: brief explanations, a Mermaid flow diagram, a short quiz, and a self-contained interactive simulation. Render everything together. Avoid a long wall of text. Save it in Nerd room and tell me its title.

Then:

> Add a response showing how packet loss changes the simulation. Keep the original lesson.

Or:

> Revise the first response to make its diagram simpler. Preserve unchanged block IDs.

You can also create an empty session in the app and tell the agent its title. The agent finds its ID through `study_list_sessions`. Notebook notes and the sketch board remain available in their existing tabs.

## Tools

| Tool | Purpose |
| --- | --- |
| `study_list_sessions` | Find sessions and current revisions |
| `study_get_session` | Read the full saved document |
| `study_create_session` | Create a titled session and optional first response |
| `study_append_response` | Append a complete response |
| `study_update_response` | Replace a response by its existing ID |
| `study_undo` | Restore the previous document version |
| `study_list_notes` | List saved notebook notes |
| `study_get_note` | Read one saved note |

Mutations use a unique `requestId`. Retrying the exact same request with the same ID returns its previous outcome without duplicating content. Updates, appends, and undo also require `sessionId` and `expectedRevision`. On a conflict, read the current document and make a new request with a new ID. Undo retains the latest 30 previous document versions. Undo does not restore old quiz/slider state.

Response shape:

```json
{
  "id": "lesson-1",
  "title": "A small idea to try",
  "prompt": "Explain acceleration",
  "blocks": [
    { "id": "intro", "type": "markdown", "body": "Acceleration changes velocity." },
    {
      "id": "question", "type": "quiz", "question": "What changes?",
      "choices": ["Velocity", "Mass"], "answer": 0,
      "explanation": "Acceleration is the change in velocity over time."
    }
  ]
}
```

All six block types appear in `mcp/example-response.json`. Tool schemas expose every field. IDs are stable strings, unique within their parent. Correct quiz answers use zero-based indices. Slider blocks are bounded controls for self-checks; use HTML for controls linked to a graph or simulation. Quiz choices, reveal states, and slider values persist locally; changing the block definition resets its state. Custom HTML runtime state resets when the visual is recreated.

## HTML artifacts

Use a self-contained HTML document or fragment with inline CSS, JavaScript, SVG, or canvas. External packages, scripts, fonts, images, fetch, frames, workers, forms, popups, and desktop APIs are unavailable. Inline event handlers and scripts are supported. Artifacts have their own scrollable area and a Reset button. Keep controls keyboard accessible and give every artifact a descriptive title.

HTML runs in an opaque scripts-only iframe served by a separate Tauri protocol, with a restrictive document policy. The host's script policy stays unchanged. WebView2 injects a Tauri namespace into subframes, but desktop checks verified that the artifact cannot use it to write through app commands or the SQL plugin. Generated code cannot access the parent document or make external network requests. A CPU-heavy script can still make the WebView unresponsive; this is not a separate operating-system process sandbox.

Limits: 2 MiB per bridge request, 100 blocks per response, 256 KiB per HTML block, 16 MiB per saved session, 128 simultaneously open visuals. Use smaller sessions when you reach a limit.

## Connection lifecycle and troubleshooting

- Enable the connection each time you start the app. Disconnecting closes the listener; previously accepted operations may finish.
- Keep the desktop app running. `npm run dev` alone has no desktop storage, protocol renderer, or agent bridge.
- The bridge listens only on `127.0.0.1` with a random port/token. The adapter reads discovery for every call, so an app restart does not require changing paths.
- If a call reports an unavailable connection, enable it again and confirm the configured path matches the app's copyable configuration.
- If `node` is not found, supply the absolute path to `node.exe` in the client's command field.
- A diagram error affects its own block. Ask the agent to correct its Mermaid source.
- A visual unable to load an external dependency needs to be rewritten as self-contained HTML.
- If a save fails, the app displays an error and retains local interaction drafts for Retry. Block changes discard incompatible drafts.
- Agent access is limited to study sessions and read-only notebook context; it does not expose money, tasks, arbitrary files, SQL, or shell operations.

## Verification commands

```text
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --debug --no-bundle
```

The opt-in `npm run test:desktop` connects to a running debug WebView2 app at `http://127.0.0.1:9238`. Launch that debug executable with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9238` only while testing. It creates/updates the included acceleration example session, exercises two real MCP clients, and checks renderer behavior and isolation. It does not configure T3 Code or test an actual model's choice of tools.
