# Storage review and recovery

The app stores tasks, transactions, notes, the board, and study sessions (`study_sessions`, `study_versions`, `study_requests`, `study_interactions`) in SQLite (`app.db` in the Tauri application directory). Appearance and UI workspace preferences use WebView localStorage. Neither is encrypted at rest.

Settings → Create backup uses SQLite VACUUM INTO to create a consistent standalone database alongside app.db. The exact destination is displayed after success. Backups are manual and are not automatically pruned. `backupDatabase()` flushes pending key/value drafts (`notes`, `board`, `budget`), but does not flush in-memory study interaction drafts. Copy backups to another trusted device/location to protect against disk failure. They contain personal information.

To restore: fully exit all app processes, preserve a copy of the current app.db and any app.db-wal/app.db-shm files together, move those current files out of the application directory, then copy a chosen backup there as app.db. Restart the app and verify the contents. Never replace a live SQLite database or leave old WAL files beside a restored database.

Startup removes any legacy `anthropic_api_key` row from `kv`. Deleted SQLite records can leave recoverable bytes in existing database pages, journals, and older backups; this change does not securely erase old copies. Rotate any previously persisted credential if exposure is a concern.

Save failures retain task/transaction form contents. Failed key/value drafts remain in memory and are retried when reloading that key; exiting the process before a successful save still loses unsaved drafts. The board cannot be edited before loading succeeds. Do not close the app while saves are pending or after a save error.

Verified with `npm test` (`node --test tests/*.test.mjs mcp/server.test.mjs && vitest run src`), `npm run build`, and `cargo test --manifest-path src-tauri/Cargo.toml`. Storage tests mock the SQL bridge and exercise initialization retry, ordered writes, failed-write recovery, and date formatting. Preview tests cover unsafe markup and remote image blocking. Native real SQLite backup/restore, multi-process crash/power-loss recovery, and full-disk behavior remain manual/integration concerns. No live user database was opened or modified during this review.
