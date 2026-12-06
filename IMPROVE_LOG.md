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

## 3. Duplicate Money transactions

Money history offers edits and deletion. Re-entering a similar purchase means typing its details again. [YNAB's transaction guide](https://support.ynab.com/en_us/how-to-edit-and-delete-transactions-BJG4oS1s) includes duplication, and [a YNAB user request](https://www.reddit.com/r/ynab/comments/1sp29b9/small_feature_request_am_i_alone_in_this/) explains why today's date is a useful default.

- Users can now duplicate a transaction as an editable draft dated today.
- Users can now schedule automatically repeating transactions.
- Users can now save category-and-amount presets for new entries.

Picked duplication because it speeds up irregular purchases and lets the user review the amount and date before saving.

Verified: build, all 75 tests, and Vite with an in-memory Money ledger. Confirmed Copy creates a row only on save and leaves the original and the separate entry draft intact. Baseline Settings test timed out under concurrent load and passed on a standalone rerun. Next: speed up capturing a whole task list.

## 4. Paste a task list

Tasks currently accepts one title per submission, so a checklist needs multiple entries. [TickTick documents batch clipboard capture](https://help.ticktick.com/articles/7055782422935240704), and [Todoist's changelog](https://www.todoist.com/help/todoist/product-updates/2026-changelog-HD3jJAtLd) describes letting users review multiple tasks before saving.

- Users can now paste a list and create one task per line in a single save.
- Users can now apply a shared due date to multiple existing tasks.
- Users can now turn a note selection into a new task.

Picked batch capture because it removes repeated entry and can save the entire batch atomically.

Verified: build, all 76 tests, and Vite with two pasted tasks. The test verifies all rows use one insert and that a failed save leaves the text available for retry. Smart parsing is opt-in. Next: check the four new workflows at the app's minimum window width and under keyboard use.

## 5. Keyboard and minimum-window verification

At 900 × 600, the new controls fit, but cancelling a Money copy dropped keyboard focus onto the page body. The Settings integration test also timed out twice when the production build ran concurrently. The [W3C focus placement draft](https://www.w3.org/TR/2026/WD-wcag-3.0-20260910/) describes returning focus to the original control after dismissal.

- Users can now continue from Duplicate after saving or cancelling with the keyboard.
- Users can now see the Money copy action stay visible at the minimum window width.
- Users can now retry the four workflows after restarting the desktop app with saved data.

Picked focus restoration for the polish pass. The 900 × 600 browser checks showed no clipped controls, and a separate desktop profile can verify actual writes and reloads.

Verified: final build, all 76 tests, and the four workflows in the Windows Tauri app using a separate app identifier and SQLite profile. One bulk save created three tasks, including the third task visible in Calendar's weekly agenda. The desktop file picker imported a Markdown note. Money returned focus to Duplicate on Escape and saved an edited copy separately. A full desktop process restart confirmed that the tasks, transactions, and note persisted. The preview at 900 × 600 showed no clipped controls in the four workspaces. Standalone test runs avoid the concurrent-build Settings timeout.

No features were reverted and no decisions are pending. The Vite server remains running at http://localhost:1420/. The installer and Rust unit suite were outside this loop's verification.
