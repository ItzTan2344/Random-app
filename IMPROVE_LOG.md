# App improvement loop

Vite ran at http://localhost:1420/ on `auto-improve`. Baseline `npm run build` and `npm test` passed (10 Node tests and 62 Vitest tests). Vite does not provide the desktop SQLite bridge, so browser checks use disposable fixtures where needed.

## 1. Weekly Calendar agenda

The month view truncates busy dates, and the sidebar shows one day at a time. [Todoist Upcoming](https://www.todoist.com/inspiration/todoist-upcoming-view) groups work by day, and [a Todoist community discussion](https://www.reddit.com/r/todoist/comments/1gam5yt) describes using the weekly view for planning.

- Users can now review the full week in one calendar agenda.
- Users can now schedule undated tasks from Calendar.
- Users can now filter Calendar by task list.

Picked the weekly agenda because it helps plan across dates without adding another task model.

Verified: build, all 73 tests, and Vite with three disposable tasks on one date. The weekly agenda shows all three and advances to the next week. Next: make existing Markdown notes easier to bring into the app.
