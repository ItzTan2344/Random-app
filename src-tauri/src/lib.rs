pub mod study;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(study::setup)
        .invoke_handler(tauri::generate_handler![
            study::study_request,
            study::study_connection_status,
            study::study_connection_start,
            study::study_connection_stop,
            study::artifacts::study_artifact_create,
            study::artifacts::study_artifact_remove
        ])
        .register_uri_scheme_protocol("study-artifact", |context, request| {
            let state = context.app_handle().state::<study::artifacts::Artifacts>();
            let content = state.0.lock().ok().and_then(|items| {
                items
                    .get(request.uri().path().trim_start_matches('/'))
                    .cloned()
            });
            tauri::http::Response::builder()
                .status(if content.is_some() { 200 } else { 404 })
                .header("Content-Type", "text/html; charset=utf-8")
                .header("Content-Security-Policy", study::artifacts::CSP)
                .header("X-Content-Type-Options", "nosniff")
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
