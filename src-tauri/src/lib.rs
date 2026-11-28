pub mod study;
use tauri::Manager;

fn rebuild_task_lists(path: &std::path::Path) -> rusqlite::Result<()> {
    let mut conn =
        rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    let backup = path.with_file_name(format!("app.db.before-lists-{}.db", uuid::Uuid::new_v4()));
    conn.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()])?;
    // Hold one SQLite connection through both the rebuild and any rollback.
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let schema: String = tx.query_row(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'",
        [],
        |row| row.get(0),
    )?;
    if schema.contains("CHECK (kind IN") {
        tx.execute_batch(
            "CREATE TABLE tasks_new (
                id INTEGER PRIMARY KEY,
                title TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT '',
                due TEXT,
                done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                repeat TEXT NOT NULL DEFAULT '',
                repeat_day INTEGER
            );
            INSERT INTO tasks_new (id, title, kind, due, done, created_at, repeat, repeat_day)
                SELECT id, title, kind, due, done, created_at, repeat, repeat_day FROM tasks;
            DROP TABLE tasks;
            ALTER TABLE tasks_new RENAME TO tasks;",
        )?;
    }
    tx.commit()
}

#[tauri::command]
async fn migrate_task_lists(app: tauri::AppHandle) -> std::result::Result<(), String> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("app.db");
    tauri::async_runtime::spawn_blocking(move || rebuild_task_lists(&path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn reveal_backup(app: tauri::AppHandle, path: String) -> std::result::Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let dir = std::fs::canonicalize(&dir).map_err(|e| e.to_string())?;
    let target = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
    let name = target.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !target.starts_with(&dir) || !target.is_file() || !name.starts_with("app.db.backup-") {
        return Err("Backup path is outside the application directory".into());
    }
    tauri_plugin_opener::reveal_item_in_dir(&target).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(study::setup)
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started)
                && webview.label() == "main"
                && let Some(artifacts) = webview.try_state::<study::artifacts::Artifacts>()
            {
                artifacts.clear();
            }
        })
        .invoke_handler(tauri::generate_handler![
            reveal_backup,
            migrate_task_lists,
            study::study_request,
            study::study_connection_status,
            study::study_connection_start,
            study::study_connection_stop,
            study::artifacts::study_artifact_create,
            study::artifacts::study_artifact_remove
        ])
        .register_uri_scheme_protocol("study-artifact", |context, request| {
            let state = context.app_handle().state::<study::artifacts::Artifacts>();
            let content = state.get(request.uri().path().trim_start_matches('/'));
            tauri::http::Response::builder()
                .status(if content.is_some() { 200 } else { 404 })
                .header("Content-Type", "text/html; charset=utf-8")
                .header("Content-Security-Policy", study::artifacts::CSP)
                .header("X-Content-Type-Options", "nosniff")
                .header("X-DNS-Prefetch-Control", "off")
                .header("Cache-Control", "no-store")
                .body(
                    content
                        .unwrap_or_else(|| "Visual unavailable. Reset it to try again.".into())
                        .into_bytes(),
                )
                .unwrap()
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit)
                && let Some(state) = app.try_state::<study::StudyState>()
            {
                state.stop();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::rebuild_task_lists;

    #[test]
    fn task_list_migration_preserves_a_backup_and_rolls_back_an_invalid_rebuild() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        let original = rusqlite::Connection::open(&path).unwrap();
        original.execute_batch(
            "CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT, kind TEXT CHECK (kind IN ('study')),
                due TEXT, done INTEGER, created_at TEXT, repeat TEXT, repeat_day INTEGER);
             INSERT INTO tasks VALUES (1, 'Notes', 'study', NULL, 2, 'today', '', NULL);",
        ).unwrap();
        assert!(rebuild_task_lists(&path).is_err());
        let has_replacement: bool = original
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE name = 'tasks_new')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(!has_replacement);
        let backup = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .find(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("app.db.before-lists-")
            })
            .unwrap();
        let backup = rusqlite::Connection::open(backup.path()).unwrap();
        assert_eq!(
            backup
                .query_row("SELECT done FROM tasks", [], |row| row.get::<_, i32>(0))
                .unwrap(),
            2
        );

        original.execute("UPDATE tasks SET done = 0", []).unwrap();
        rebuild_task_lists(&path).unwrap();
        original
            .execute("UPDATE tasks SET kind = 'personal'", [])
            .unwrap();
        assert_eq!(
            original
                .query_row("SELECT title FROM tasks", [], |row| row.get::<_, String>(0))
                .unwrap(),
            "Notes"
        );
    }
}
