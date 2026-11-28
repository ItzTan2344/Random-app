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
        "C:\\Users\\you\\AppData\\Roaming\\dev.prototype.app\\agent-connection.json"
      ]
    }
  }
}
```

If your provider uses TOML or another format, use `node` as its command and the same three arguments as its argument list. Do not paste the connection file's contents into a prompt: it contains a local connection credential. The copyable configuration contains only paths.

## Headless use on Windows

Build this version with `Update App.bat` to use the installed executable and adapter below. For a checkout build, use `npm run tauri build -- --bundles nsis` and substitute `src-tauri/target/release/prototype_app.exe` and `mcp/dist/server.mjs`.

For an MCP client, set the command to `node` and supply this argument array, replacing the example paths with absolute paths on your machine.

```json
["C:\\Users\\you\\AppData\\Local\\prototype_app\\mcp\\server.mjs", "--headless", "C:\\Users\\you\\AppData\\Local\\prototype_app\\prototype_app.exe", "D:\\study-workspace\\app.db"]
```

Create the workspace directory first. The first call creates the SQLite file. Each call starts a windowless process that exits after one operation. The eight study tools, revision checks, and retry rules also apply here. Selecting the database in the client configuration grants access even while the desktop app is closed. Use a separate file for automation, or select `%APPDATA%\dev.prototype.app\app.db` to work with your own sessions. Use the desktop connection for live updates to an open study view.

Scripts can call the executable directly. This PowerShell example creates a session in a scratch workspace and reads back its ID.

```powershell
$exe = Join-Path $env:LOCALAPPDATA 'prototype_app\prototype_app.exe'
$dir = New-Item -ItemType Directory -Force "$env:TEMP\prototype-study-example"
$db = Join-Path $dir.FullName 'app.db'
$argsJson = @{ title = 'Practice'; requestId = 'practice-example-1' } | ConvertTo-Json
$session = $argsJson | & $exe --study-headless $db study_create_session | ConvertFrom-Json
$session.id
```

Send one UTF-8 JSON object on stdin (`{}` for a list). Successful calls write JSON to stdout. An operation failure writes a JSON error to stderr and returns a nonzero exit code. Run `npm run test:headless` after a release build to exercise the bundled adapter and executable against a temporary database.

## Try a lesson

> Use Prototype's study tools to create a session about TCP congestion control. Follow my teaching instructions, one teaching turn at a time. Choose diagrams or interactions only where they help me understand the concept; plain Markdown is fine otherwise. Save it in Nerd room and tell me its title.

Then:

> Add a response showing how packet loss changes the simulation. Keep the original lesson.

Or:

> Revise the first response to make its diagram simpler. Preserve unchanged block IDs.

You can also create an empty session in the app and tell the agent its title. The agent finds its ID through `study_list_sessions`. Notebook notes and the sketch board remain available in their existing tabs.

## Tools

| Tool | Purpose |
| --- | --- |
| `study_list_sessions` | Find sessions and current revisions |
| `study_get_session` | Read the full saved document or pass `responseIndex` to read one teaching turn by its zero-based index |
| `study_create_session` | Create a titled session, optionally with its first response |
| `study_append_response` | Append a complete response |
| `study_update_response` | Replace a response by its existing ID |
| `study_undo` | Restore the previous document version |
| `study_list_notes` | List saved notebook notes |
| `study_get_note` | Read one saved note |

Mutations use a unique `requestId`. Retrying the exact same request with the same ID returns its previous outcome while that result is cached. The app retains results for up to seven days and at most 64 results across all sessions. Deleting a session removes its cached results. After the result expires, read the current state before retrying a mutation. Updates, appends, and undo also require `sessionId` and `expectedRevision`. On a conflict, read the current document and make a new request with a new ID. Undo retains the latest 30 previous document versions and preserves the current session title. Undo does not restore old quiz/slider state.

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
      "choices": ["Velocity", "Mass", "Elapsed time", "Frame of reference"], "answer": 0,
      "explanation": "Acceleration is the change in velocity over time."
    }
  ]
}
```

All six block types appear in `mcp/example-response.json` as a renderer capability fixture, not a template requiring all six in a lesson. Tool schemas expose every field. IDs are stable strings, unique within their parent. Correct quiz answers use zero-based indices. Slider blocks are bounded controls for self-checks; use HTML for controls linked to a graph or simulation. Quiz choices, reveal states, and slider values persist locally; changing the block definition resets its state. Custom HTML runtime state resets when the visual is recreated.

## Choosing blocks with a purpose

The MCP initialization instructions and tool descriptions carry these rules to connected agents. Follow the user's teaching instructions and requested pace. A complete response is the current teaching turn, not necessarily the whole lesson. There is no required mix or quota of block types.

| Block | Use when | Avoid |
| --- | --- | --- |
| Markdown | Prose, definitions, formulas, worked examples, lists, small comparison tables | Long prose when spatial or dynamic behavior is the actual obstacle |
| Diagram | Relationships, branches, sequence, or structure are easier to see | A flowchart restating one fact or an unreadable graph of the whole course |
| HTML | Changing inputs, stepping through a process, or a custom visual reveals something useful | Decorative cards, a duplicate explanation, or rebuilding native quizzes |
| Quiz | A knowledge check or prediction has one correct answer | Preference questions, ambiguous answers, or questions the surrounding material immediately answers |
| Reveal | Optional hints, extra derivation, or an extension | Hiding prerequisites or essential instructions |
| Slider | A standalone self-rating with meaningful endpoints | Pretending it updates a separate chart or sends its value to the agent |

Before adding a visual, identify what the learner should notice and why prose or a native block would be insufficient. Do not suppress a useful diagram or simulation just to minimize blocks. Reuse or revise an existing visual when it already supports the next step; a new concept may justify another. Omit visuals for a definition or vocabulary question that a short example resolves.

Examples of proportionate choices:

- “What does acceleration mean?”: Markdown with a concrete example; no diagram or widget required.
- “How do retransmissions move through sender and receiver?”: a short Mermaid sequence diagram with the important messages labelled.
- “Why does doubling time quadruple distance?”: an HTML input that changes time and shows distance at fixed acceleration, with units and the starting-from-rest assumption. Explain what to change and observe.
- “How confident are you?”: a native slider if a self-rating is useful; do not add one to every turn.

### Text emphasis and color

Use the four colors as consistent study signposts. The shades adapt to the app theme; agents choose Markdown formatting, not custom colors.

- **Bold / purple:** a key concept being introduced, the term being defined, or a short takeaway worth finding during review. Mark the term or essential phrase, not its entire definition.
- *Italics / amber:* a consequential condition, caveat, or the few words that distinguish two cases. Do not italicize incidental asides.
- ==Supporting phrase== / muted blue: a useful supporting idea, example detail, or explanatory connection with less visual weight than a key concept. Use `==short phrase==`; keep it on one line without nested formatting. Prefer this gentler accent for secondary signposts; reserve purple and amber for their specific roles.
- `Inline code / teal`: literal code, commands, paths, and identifiers. General technical vocabulary belongs in normal prose or bold when it is the concept being taught. Links also render teal; do not create links just to color text.

Keep most prose plain. A substantive explanation should have a few useful signposts; a short transition or simple question may need none. Usually one or two short marked phrases per paragraph are enough, as a guide rather than a quota. Do not force all four colors into a turn, mark every bullet, recolor repeated mentions, highlight whole sentences, or nest emphasis styles. Use headings for structure instead of bolding whole lines.

For example: “**Present value** expresses a future cash flow in today's money. Discount it using a rate *for the same time period*.” Use code styling for an actual identifier such as `discountRate`, not for “cash flow.”

Keep quiz choices visually even; emphasis must not hint at the correct answer. Apply the same guidance to reveal bodies and quiz feedback. Before saving, scan just the marked phrases: do they identify the main concepts and meaningful qualifications, or compete for attention? Remove redundant emphasis; if a dense explanation has no signposts, mark its central concept. The explanation must still make sense without color.

#### Formulas and worked examples

Write math in LaTeX, with symbols and units explained in nearby prose. Emphasize a short consequential assumption or applicability condition in amber beside the formula. Keep equations in normal math styling: do not color each symbol, add LaTeX color commands, or use inline code for mathematical notation.

For example, introduce **compound growth** once, then write: “Use $A = P(1 + r)^n$ *when the rate per period is constant*. Here $P$ is the starting amount, $r$ is the rate per period, and $n$ is the number of periods.” Explain that the rate and period count must use the same interval. With $P = 100$, $r = 0.05$, and $n = 2$, show $A = 100(1.05)^2 = 110.25$ plainly, then interpret it: the amount after two periods is 110.25 in the same currency units as the starting amount.

In a worked solution, emphasize a decisive operation or interpretation only when it helps explain why that step matters. Leave routine substitutions and arithmetic plain; do not highlight every numbered step or repeat the same marked term throughout. Keep notation consistent and present the final result with units and meaning, without bolding the whole equation. These rules supplement the normal emphasis guidance, not an extra highlight quota. Explain why the method applies; emphasis must not replace reasoning or leak a quiz answer.

### Correctness and pacing checks

Use raw Mermaid source in a diagram block, without Markdown fences. Keep node labels short, quote labels containing punctuation, and check that arrows express the intended relationship. Prefer a small static diagram over HTML for a simple flow.

Use native quiz blocks with four plausible options and exactly one correct answer, following `TEACH.md`; the schema remains more general for compatibility. Verify the zero-based answer index and keep feedback in `explanation`; it appears only once the learner picks the correct answer, so it may explain why. Respect modes that skip quizzes. The response-shape snippet above demonstrates the wire format; it is not a full teaching turn.

All blocks in a response appear together. If a prediction must come first, save only that question and wait for the learner before appending the simulation, solution, or worked example. A reveal is not a reliable gate for this. Avoid answer leaks in adjacent prose or visuals. These MCP tools do not expose learner interaction state: ask the learner to report an answer or observation when the lesson depends on it.

For HTML, label controls, include units and visible results, and make controls keyboard accessible. Verify a known case and boundary inputs against the real formula, show honest scales, and state simplifying assumptions. Bound loops and animation; avoid unnecessary continuous work. Keep the widget focused on one learning goal.

Before saving, check each block's contribution, readability, numerical correctness, and sandbox compatibility. Saving confirms persistence, not successful Mermaid rendering or working HTML. Report only checks actually performed. If a visual fails, simplify it or use a clear text example; do not turn the lesson into a debugging session.

## HTML artifacts

Use a self-contained HTML document or fragment with inline CSS, JavaScript, SVG, or canvas. External packages, scripts, fonts, images, fetch, frames, workers, forms, popups, and desktop APIs are unavailable. Inline event handlers and scripts are supported. Artifacts have their own scrollable area and a Reset button. Keep controls keyboard accessible and give every artifact a descriptive title.

HTML runs in an opaque scripts-only iframe served by a separate Tauri protocol, with a restrictive document policy. The host's script policy stays unchanged. WebView2 injects a Tauri namespace into subframes, but desktop checks verified that the artifact cannot use it to write through app commands or the SQL plugin. Generated code cannot access the parent document or make external network requests. A CPU-heavy script can still make the WebView unresponsive; this is not a separate operating-system process sandbox.

Limits (measured in UTF-8 bytes for text): 2 MiB per bridge request and Markdown block, 100 blocks per response, 256 KiB per HTML, diagram, or reveal block, 16 MiB per saved session, 128 simultaneously open visuals. Use smaller sessions when you reach a limit.

For sessions too large for one MCP reply, read individual teaching turns with `study_get_session` and `responseIndex`. Each reply includes the session revision and `responseCount`. A successful mutation whose full reply exceeds the transport limit returns session metadata with `responsesOmitted: true` and `responseCount`.

## Desktop connection lifecycle and troubleshooting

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
