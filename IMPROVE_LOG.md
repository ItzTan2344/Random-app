# App improvement loop

Vite ran at http://localhost:1420/ on `auto-improve`. Baseline `npm run build` and `npm test` passed (10 Node tests and 62 Vitest tests). Vite does not provide the desktop SQLite bridge, so browser checks use disposable fixtures where needed.

## 1. Weekly Calendar agenda

The month view truncates busy dates, and the sidebar shows one day at a time. [Todoist Upcoming](https://www.todoist.com/inspiration/todoist-upcoming-view) groups work by day, and [a Todoist community discussion](https://www.reddit.com/r/todoist/comments/1gam5yt) describes using the weekly view for planning.

- Users can now review the full week in one calendar agenda.
- Users can now schedule undated tasks from Calendar.
- Users can now filter Calendar by task list.

Picked the weekly agenda because it helps plan across dates without adding another task model.

Verified: build, all 73 tests, and Vite with three disposable tasks on one date. The weekly agenda shows all three and advances to the next week. Next: make existing Markdown notes easier to bring into the app.

## 2. Markdown note import

Nerd room exports individual notes but has no way to bring files back in. [Obsidian's Markdown import guide](https://obsidian.md/help/import/markdown) and [Joplin's import guide](https://joplinapp.org/help/apps/import_export/) use local Markdown files as a migration path.

- Users can now import multiple Markdown files as editable notes.
- Users can now start a note from a reusable template.
- Users can now jump between sections of a long note using a heading outline.

Picked import to complement the existing export and cut out manual copying.

Verified: build, all 74 tests, and Vite with two synthetic Markdown files. The regression test checks the existing note survives a same-title import. A timing-sensitive Settings test failed on the first full run and passed when rerun. Imported titles come from file names, and attachments are outside this import. Next: reduce repetitive Money entry.
