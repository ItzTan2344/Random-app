pub mod study;
use tauri::Manager;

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
            {
                webview.state::<study::artifacts::Artifacts>().clear();
            }
        })
        .invoke_handler(tauri::generate_handler![
            reveal_backup,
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
