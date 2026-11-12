# Storage review and recovery

The app stores tasks, transactions, notes, and the board in SQLite (`app.db` in the Tauri application directory). Appearance uses WebView localStorage. Neither is encrypted at rest. Chat is session-only.

Settings ? Create backup uses SQLite VACUUM INTO to create a consistent standalone database alongside app.db. The exact destination is displayed after success. Backups are manual and are not automatically pruned. Copy backups to another trusted device/location to protect against disk failure. They contain personal information.

To restore: fully exit all app processes, preserve a copy of the current app.db and any app.db-wal/app.db-shm files together, move those current files out of the application directory, then copy a chosen backup there as app.db. Restart the app and verify the contents. Never replace a live SQLite database or leave old WAL files beside a restored database.

New API keys stay in memory only. Startup removes the legacy anthropic_api_key row. Deleted SQLite records can leave recoverable bytes in existing database pages, journals, and older backups; this change does not securely erase old copies. Rotate any key previously persisted if exposure is a concern. StudyAgent is currently not mounted by the active UI.

Save failures retain task/transaction form contents. Failed key/value drafts remain in memory and are retried when reloading that key; exiting the process before a successful save still loses unsaved drafts. The board cannot be edited before loading succeeds. Do not close the app while saves are pending or after a save error.

Verified with npm run build and node --test tests/*.test.mjs. Storage tests mock the SQL bridge and exercise initialization retry, ordered writes, failed-write recovery, and date formatting. Preview tests cover unsafe markup and remote image blocking. Native Rust compilation, real SQLite backup/restore, desktop CSP behavior, multi-process use, power-loss recovery, and full-disk behavior were not verified in this environment. No live user database was opened or modified during this review.
