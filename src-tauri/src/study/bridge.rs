use super::{
    Service,
    model::{MAX_PAYLOAD, Result, StudyError},
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    net::TcpListener,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::oneshot;
use uuid::Uuid;

/// MCP adapters ping every ~10s; an agent counts as connected if seen within this window.
const AGENT_TTL: Duration = Duration::from_secs(25);
pub type Agents = Arc<Mutex<HashMap<String, Instant>>>;

pub struct Bridge {
    pub url: String,
    agents: Agents,
    path: PathBuf,
    token: String,
    stop: Option<oneshot::Sender<()>>,
}
impl Bridge {
    pub fn agent_count(&self) -> usize {
        self.agents.lock().map_or(0, |a| {
            a.values().filter(|t| t.elapsed() < AGENT_TTL).count()
        })
    }
    pub fn start(service: Arc<Service>, path: PathBuf) -> Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| StudyError::new("connection", e.to_string()))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| StudyError::new("connection", e.to_string()))?;
        let address = listener
            .local_addr()
            .map_err(|e| StudyError::new("connection", e.to_string()))?;
        let url = format!("http://{address}/v1");
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let document = json!({"apiVersion":1,"url":url,"token":token,"pid":std::process::id()});
        // No listener URL/token is returned through agent tools or written to logs.
        let temporary = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
        let write = || -> std::io::Result<()> {
            use std::io::Write;
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options.open(&temporary)?;
            file.write_all(document.to_string().as_bytes())?;
            file.sync_all()?;
            // Windows rename cannot replace a preexisting file. Only this app writes discovery.
            if path.exists() {
                std::fs::remove_file(&path)?;
            }
            std::fs::rename(&temporary, &path)
        };
        if let Err(e) = write() {
            let _ = std::fs::remove_file(&temporary);
            return Err(StudyError::new("connection", e.to_string()));
        }
        let (stop, stopped) = oneshot::channel();
        let agents = Agents::default();
        let app = router_with(service, token.clone(), address.to_string(), agents.clone());
        tauri::async_runtime::spawn(async move {
            if let Ok(listener) = tokio::net::TcpListener::from_std(listener) {
                let _ = axum::serve(listener, app)
                    .with_graceful_shutdown(async {
                        let _ = stopped.await;
                    })
                    .await;
            }
        });
        Ok(Self {
            url,
            agents,
            path,
            token,
            stop: Some(stop),
        })
    }
}
impl Drop for Bridge {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        // Do not delete another app instance's discovery information.
        let own = std::fs::read(&self.path)
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            .is_some_and(|d| d["token"].as_str() == Some(&self.token));
        if own {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}
#[derive(Clone)]
struct BridgeState {
    service: Arc<Service>,
    token: String,
    host: String,
    agents: Agents,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Envelope {
    api_version: u32,
    operation: String,
    arguments: Value,
    client_id: Option<String>,
}
pub fn router(service: Arc<Service>, token: String, host: String) -> Router {
    router_with(service, token, host, Agents::default())
}
fn router_with(service: Arc<Service>, token: String, host: String, agents: Agents) -> Router {
    Router::new()
        .route("/v1", post(request))
        .layer(DefaultBodyLimit::max(MAX_PAYLOAD))
        .with_state(BridgeState {
            service,
            token,
            host,
            agents,
        })
}
async fn request(
    State(state): State<BridgeState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let reject =
        |status, code, message| (status, Json(StudyError::new(code, message))).into_response();
    if headers.contains_key("origin")
        || headers.get("host").and_then(|h| h.to_str().ok()) != Some(&state.host)
    {
        return reject(
            StatusCode::FORBIDDEN,
            "connection",
            "Browser origins and unexpected hosts are not allowed",
        );
    }
    if headers.get("authorization").and_then(|h| h.to_str().ok())
        != Some(&format!("Bearer {}", state.token))
    {
        return reject(
            StatusCode::UNAUTHORIZED,
            "connection",
            "Invalid connection token",
        );
    }
    if headers
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .is_none_or(|h| h.split(';').next() != Some("application/json"))
    {
        return reject(
            StatusCode::BAD_REQUEST,
            "validation",
            "Expected application/json",
        );
    }
    let envelope: Envelope = match serde_json::from_slice(&body) {
        Ok(e) => e,
        Err(_) => {
            return reject(
                StatusCode::BAD_REQUEST,
                "validation",
                "Invalid bridge envelope",
            );
        }
    };
    if let Some(id) = envelope.client_id.as_ref().filter(|i| i.len() <= 100)
        && let Ok(mut agents) = state.agents.lock()
    {
        agents.retain(|_, t| t.elapsed() < AGENT_TTL);
        agents.insert(id.clone(), Instant::now());
    }
    if envelope.api_version == 1 && envelope.operation == "study_ping" {
        return Json(json!({"ok":true})).into_response();
    }
    if envelope.api_version != 1 || !AGENT_OPERATIONS.contains(&envelope.operation.as_str()) {
        return reject(
            StatusCode::BAD_REQUEST,
            "unsupported",
            "Unsupported operation or bridge API version",
        );
    }
    match tauri::async_runtime::spawn_blocking(move || {
        state
            .service
            .request(&envelope.operation, envelope.arguments)
    })
    .await
    {
        Ok(Ok(result)) => Json(result).into_response(),
        Ok(Err(error)) => (StatusCode::BAD_REQUEST, Json(error)).into_response(),
        Err(_) => reject(
            StatusCode::INTERNAL_SERVER_ERROR,
            "connection",
            "Study service unavailable",
        ),
    }
}
pub const AGENT_OPERATIONS: &[&str] = &[
    "study_list_sessions",
    "study_get_session",
    "study_create_session",
    "study_append_response",
    "study_update_response",
    "study_undo",
    "study_list_notes",
    "study_get_note",
];
