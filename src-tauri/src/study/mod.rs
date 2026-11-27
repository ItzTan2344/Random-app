pub mod artifacts;
pub mod bridge;
pub mod model;
pub mod store;

use model::{Result, StudyError};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{Emitter, State};

type ChangeNotifier = dyn Fn(&str, u64) + Send + Sync;
pub struct Service {
    store: Mutex<store::Store>,
    notify: Box<ChangeNotifier>,
}
impl Service {
    pub fn new(store: store::Store, notify: impl Fn(&str, u64) + Send + Sync + 'static) -> Self {
        Self {
            store: Mutex::new(store),
            notify: Box::new(notify),
        }
    }
    pub fn request(&self, operation: &str, arguments: Value) -> Result<Value> {
        let result = self
            .store
            .lock()
            .map_err(|_| StudyError::new("storage", "Study storage unavailable"))?
            .dispatch(operation, arguments)?;
        if matches!(
            operation,
            "study_create_session"
                | "study_append_response"
                | "study_update_response"
                | "study_undo"
        ) && let (Some(id), Some(revision)) =
            (result["id"].as_str(), result["revision"].as_u64())
        {
            (self.notify)(id, revision);
        }
        Ok(result)
    }
}
pub struct StudyState {
    pub service: Arc<Service>,
    pub bridge: tokio::sync::Mutex<Option<bridge::Bridge>>,
    pub discovery_path: PathBuf,
    pub adapter_path: PathBuf,
}
impl StudyState {
    fn status(&self, bridge: &Option<bridge::Bridge>) -> Value {
        json!({"enabled":bridge.is_some(),"discoveryPath":self.discovery_path,"adapterPath":self.adapter_path,"url":bridge.as_ref().map(|b|&b.url),"agents":bridge.as_ref().map_or(0,|b|b.agent_count())})
    }
    pub fn stop(&self) {
        if let Ok(mut b) = self.bridge.try_lock() {
            b.take();
        }
    }
}
#[tauri::command]
pub async fn study_request(
    state: State<'_, StudyState>,
    operation: String,
    arguments: Value,
) -> Result<Value> {
    let service = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || service.request(&operation, arguments))
        .await
        .map_err(|_| StudyError::new("storage", "Study service unavailable"))?
}
#[tauri::command]
pub async fn study_connection_status(state: State<'_, StudyState>) -> Result<Value> {
    let bridge = state.bridge.lock().await;
    Ok(state.status(&bridge))
}
#[tauri::command]
pub async fn study_connection_start(state: State<'_, StudyState>) -> Result<Value> {
    let mut bridge = state.bridge.lock().await;
    if bridge.is_none() {
        *bridge = Some(
            bridge::Bridge::start(state.service.clone(), state.discovery_path.clone()).await?,
        );
    }
    Ok(state.status(&bridge))
}
#[tauri::command]
pub async fn study_connection_stop(state: State<'_, StudyState>) -> Result<Value> {
    let mut bridge = state.bridge.lock().await;
    let removed = bridge.take();
    let status = state.status(&bridge);
    drop(bridge);
    if let Some(removed) = removed {
        let _ = tauri::async_runtime::spawn_blocking(move || drop(removed)).await;
    }
    Ok(status)
}
pub fn setup(app: &mut tauri::App) -> std::result::Result<(), Box<dyn std::error::Error>> {
    use tauri::Manager;
    let dir = app.path().app_config_dir()?;
    std::fs::create_dir_all(&dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    }
    let discovery_path = dir.join("agent-connection.json");
    bridge::cleanup_stale_discovery(&discovery_path);
    let store =
        store::Store::open(&dir.join("app.db")).map_err(|e| std::io::Error::other(e.message))?;
    let handle = app.handle().clone();
    let service = Arc::new(Service::new(store, move |id, revision| {
        let _ = handle.emit(
            "study-session-changed",
            json!({"sessionId":id,"revision":revision}),
        );
    }));
    let adapter_path = if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../mcp/dist/server.mjs")
    } else {
        app.path().resource_dir()?.join("mcp/server.mjs")
    };
    app.manage(StudyState {
        service,
        bridge: tokio::sync::Mutex::new(None),
        discovery_path,
        adapter_path,
    });
    app.manage(artifacts::Artifacts::default());
    Ok(())
}

#[cfg(test)]
mod bridge_tests;
#[cfg(test)]
mod tests;
