use super::{
    Service,
    model::{MAX_PAYLOAD, Result, StudyError},
};
use axum::{
    Json, Router,
    extract::{Request, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::{Semaphore, oneshot};
use uuid::Uuid;

/// MCP adapters ping every ~10s; an agent counts as connected if seen within this window.
const AGENT_TTL: Duration = Duration::from_secs(25);
const MAX_CONCURRENT_REQUESTS: usize = 16;
const MAX_AGENTS: usize = 64;
const BODY_READ_TIMEOUT: Duration = Duration::from_secs(15);
const SHUTDOWN_DRAIN_TIMEOUT: Duration = Duration::from_secs(3);

pub type Agents = Arc<Mutex<HashMap<String, Instant>>>;

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let max_len = a.len().max(b.len());
    let mut diff = a.len() ^ b.len();
    for i in 0..max_len {
        let ba = *a.get(i).unwrap_or(&0);
        let bb = *b.get(i).unwrap_or(&0);
        diff |= usize::from(std::hint::black_box(ba ^ bb));
    }
    diff == 0
}

pub fn cleanup_stale_discovery(path: &Path) {
    let Ok(bytes) = std::fs::read(path) else {
        return;
    };
    let parsed: std::result::Result<Value, _> = serde_json::from_slice(&bytes);
    let stale = match parsed {
        Err(_) => true,
        Ok(doc) => {
            let Some(url) = doc["url"].as_str() else {
                let _ = std::fs::remove_file(path);
                return;
            };
            if let Some(addr_str) = url
                .strip_prefix("http://")
                .and_then(|rest| rest.strip_suffix("/v1"))
                && let Ok(addr) = addr_str.parse::<SocketAddr>()
                && addr.ip().is_loopback()
            {
                matches!(
                    TcpStream::connect_timeout(&addr, Duration::from_millis(50)),
                    Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused
                )
            } else {
                true
            }
        }
    };
    if stale {
        let _ = std::fs::remove_file(path);
    }
}

pub struct Bridge {
    pub url: String,
    agents: Agents,
    path: PathBuf,
    token: String,
    stop: Option<oneshot::Sender<()>>,
    task: Option<tauri::async_runtime::JoinHandle<()>>,
}
impl Bridge {
    pub fn agent_count(&self) -> usize {
        self.agents.lock().map_or(0, |a| {
            a.values().filter(|t| t.elapsed() < AGENT_TTL).count()
        })
    }
    pub async fn start(service: Arc<Service>, path: PathBuf) -> Result<Self> {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| StudyError::new("connection", e.to_string()))?;
        let address = listener
            .local_addr()
            .map_err(|e| StudyError::new("connection", e.to_string()))?;
        let url = format!("http://{address}/v1");
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let document = json!({"apiVersion":1,"url":url,"token":token,"pid":std::process::id()});
        // No listener URL/token is returned through agent tools or written to logs.
        let bytes = document.to_string().into_bytes();
        let temporary = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
        let path_clone = path.clone();
        let write_result = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
            use std::io::Write;
            let result = (|| -> std::io::Result<()> {
                {
                    let mut options = std::fs::OpenOptions::new();
                    options.write(true).create_new(true);
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::OpenOptionsExt;
                        options.mode(0o600);
                    }
                    let mut file = options.open(&temporary)?;
                    file.write_all(&bytes)?;
                    file.sync_all()?;
                }
                for attempt in 0..5 {
                    match std::fs::rename(&temporary, &path_clone) {
                        Ok(()) => return Ok(()),
                        Err(e)
                            if e.kind() == std::io::ErrorKind::PermissionDenied && attempt < 4 =>
                        {
                            std::thread::sleep(Duration::from_millis(25 * (attempt + 1)));
                        }
                        Err(e) => return Err(e),
                    }
                }
                unreachable!()
            })();
            if result.is_err() {
                let _ = std::fs::remove_file(&temporary);
            }
            result
        })
        .await;
        match write_result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => return Err(StudyError::new("connection", e.to_string())),
            Err(e) => return Err(StudyError::new("connection", e.to_string())),
        }
        let (stop, stopped) = oneshot::channel();
        let agents = Agents::default();
        let app = router_with(service, token.clone(), address.to_string(), agents.clone());
        let task = tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async {
                    let _ = stopped.await;
                })
                .await;
        });
        Ok(Self {
            url,
            agents,
            path,
            token,
            stop: Some(stop),
            task: Some(task),
        })
    }
}
impl Drop for Bridge {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        if let Some(task) = self.task.take() {
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn(async move {
                    tokio::time::sleep(SHUTDOWN_DRAIN_TIMEOUT).await;
                    task.abort();
                });
            } else {
                task.abort();
            }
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
    expected_auth: Vec<u8>,
    host: String,
    agents: Agents,
    concurrency: Arc<Semaphore>,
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
        .with_state(BridgeState {
            service,
            expected_auth: format!("Bearer {token}").into_bytes(),
            host,
            agents,
            concurrency: Arc::new(Semaphore::new(MAX_CONCURRENT_REQUESTS)),
        })
}
async fn request(State(state): State<BridgeState>, req: Request) -> Response {
    let reject = |status, code: &str, message: &str| {
        (status, Json(StudyError::new(code, message))).into_response()
    };
    let headers = req.headers();
    if headers.contains_key("origin")
        || headers.get("host").and_then(|h| h.to_str().ok()) != Some(&state.host)
    {
        return reject(
            StatusCode::FORBIDDEN,
            "connection",
            "Browser origins and unexpected hosts are not allowed",
        );
    }
    let authorized = headers
        .get("authorization")
        .and_then(|h| h.to_str().ok())
        .is_some_and(|auth| constant_time_eq(auth.as_bytes(), &state.expected_auth));
    if !authorized {
        return reject(
            StatusCode::UNAUTHORIZED,
            "connection",
            "Invalid connection token",
        );
    }
    if headers
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.split(';').next())
        .map(str::trim)
        .is_none_or(|ct| !ct.eq_ignore_ascii_case("application/json"))
    {
        return reject(
            StatusCode::BAD_REQUEST,
            "validation",
            "Expected application/json",
        );
    }
    if headers
        .get("content-length")
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.trim().parse::<usize>().ok())
        .is_some_and(|len| len > MAX_PAYLOAD)
    {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(StudyError::invalid("arguments", "Request exceeds 2 MiB")),
        )
            .into_response();
    }
    let Ok(_permit) = state.concurrency.clone().try_acquire_owned() else {
        return reject(
            StatusCode::SERVICE_UNAVAILABLE,
            "connection",
            "Too many concurrent requests",
        );
    };
    let body = match tokio::time::timeout(
        BODY_READ_TIMEOUT,
        axum::body::to_bytes(req.into_body(), MAX_PAYLOAD),
    )
    .await
    {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(_)) => {
            return (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(StudyError::invalid("arguments", "Request exceeds 2 MiB")),
            )
                .into_response();
        }
        Err(_) => {
            return reject(
                StatusCode::REQUEST_TIMEOUT,
                "connection",
                "Request body timed out",
            );
        }
    };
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
    let is_ping = envelope.api_version == 1 && envelope.operation == "study_ping";
    if envelope.api_version != 1
        || (!is_ping && !AGENT_OPERATIONS.contains(&envelope.operation.as_str()))
    {
        return reject(
            StatusCode::BAD_REQUEST,
            "unsupported",
            "Unsupported operation or bridge API version",
        );
    }
    if let Some(id) = envelope.client_id.as_ref().filter(|i| i.len() <= 100)
        && let Ok(mut agents) = state.agents.lock()
    {
        agents.retain(|_, t| t.elapsed() < AGENT_TTL);
        if !agents.contains_key(id)
            && agents.len() >= MAX_AGENTS
            && let Some(oldest) = agents
                .iter()
                .min_by_key(|(_, t)| **t)
                .map(|(k, _)| k.clone())
        {
            agents.remove(&oldest);
        }
        agents.insert(id.clone(), Instant::now());
    }
    if is_ping {
        return Json(json!({"ok":true})).into_response();
    }
    match tauri::async_runtime::spawn_blocking(move || {
        state
            .service
            .request(&envelope.operation, envelope.arguments)
    })
    .await
    {
        Ok(Ok(result)) => Json(result).into_response(),
        Ok(Err(error)) => {
            let status = match error.code.as_str() {
                "not_found" => StatusCode::NOT_FOUND,
                "conflict" | "request_reused" => StatusCode::CONFLICT,
                "storage" | "connection" => StatusCode::INTERNAL_SERVER_ERROR,
                _ => StatusCode::BAD_REQUEST,
            };
            (status, Json(error)).into_response()
        }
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
