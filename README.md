# Prototype

Prototype is a personal Windows desktop app for planning your day, keeping a budget, and studying. Tasks and calendar share the same list, so a deadline you add in one shows up in the other. Your work is saved locally.

![Prototype's Tasks workspace showing sample lists, recurring tasks, today's workload, and the focus timer](docs/tasks-preview.png)

## Inside the app

| Workspace | What you can do |
| --- | --- |
| **Tasks** | Group tasks into your own lists, set due dates, and repeat them daily, weekly, or monthly. Start the sidebar focus timer when you're ready to work. |
| **Calendar** | See due dates across the month. Select a day to review its agenda or add a task directly to that date. |
| **Money** | Log income and expenses, set a monthly budget, and see which categories account for your spending. |
| **Nerd room** | Link Markdown notes with `[[note title]]`, write equations, render Mermaid diagrams, or sketch on the whiteboard. |

### Study with an agent

Open **Nerd room → Study sessions → Agent connection** to connect an external AI agent through the Model Context Protocol (MCP). For example, ask your agent to explain a topic and quiz you on it. You can read the explanation, explore a diagram, and answer the quiz inside Prototype. [Agent setup guide](docs/agent-study-connection.md)

## Run on Windows

Install Git, Node.js 24 with npm, and the Windows prerequisites for Tauri, including Rust and the Microsoft C++ build tools. [Tauri setup guide](https://v2.tauri.app/start/prerequisites/)

```powershell
git clone https://github.com/ItzTan2344/Random-app.git
cd Random-app
npm ci
npm run tauri dev
```

To build a Windows installer, run `npm run tauri build`. The packages are written to `src-tauri/target/release/bundle/`.

## Development

The desktop shell uses Tauri 2 and Rust. The interface uses React, TypeScript, and Tailwind CSS. SQLite stores tasks, transactions, and study sessions.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Preview the UI in a browser. Database access and the study bridge require the desktop app. |
| `npm run build` | Type-check the app and build the frontend and MCP adapter. |
| `npm test` | Run the Node and Vitest suites. |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run the Rust tests. |

## Contributors

- [ItzTan2344](https://github.com/ItzTan2344) — project owner
- [Codex](https://github.com/codex) — AI coding assistant
- [Claude](https://github.com/claude) - AI coding assistant
