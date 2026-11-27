use super::model::{Result, StudyError};
use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
};
use tauri::State;
use uuid::Uuid;

pub const CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts";
#[derive(Default)]
pub struct ArtifactStore {
    items: HashMap<String, String>,
    order: VecDeque<String>,
}
impl ArtifactStore {
    fn remove_by_url(&mut self, url: &str) {
        if let Some(id) = url.rsplit('/').next()
            && self.items.remove(id).is_some()
        {
            self.order.retain(|item| item != id);
        }
    }
}
#[derive(Default)]
pub struct Artifacts(pub Mutex<ArtifactStore>);
impl Artifacts {
    pub fn clear(&self) {
        if let Ok(mut store) = self.0.lock() {
            store.items.clear();
            store.order.clear();
        }
    }
    pub fn get(&self, id: &str) -> Option<String> {
        self.0
            .lock()
            .ok()
            .and_then(|store| store.items.get(id).cloned())
    }
}

#[tauri::command]
pub fn study_artifact_create(
    state: State<'_, Artifacts>,
    html: String,
    previous_url: Option<String>,
) -> Result<String> {
    if html.len() > 270336 {
        return Err(StudyError::invalid("html", "Artifact exceeds size limit"));
    }
    let mut store = state
        .0
        .lock()
        .map_err(|_| StudyError::new("renderer", "Artifact service unavailable"))?;
    if let Some(prev) = previous_url.as_deref() {
        store.remove_by_url(prev);
    }
    if store.items.len() >= 128 {
        return Err(StudyError::new(
            "renderer",
            "Too many active visuals. Open a smaller session.",
        ));
    }
    let id = Uuid::new_v4().to_string();
    store.items.insert(id.clone(), html);
    store.order.push_back(id.clone());
    #[cfg(any(target_os = "windows", target_os = "android"))]
    let url = format!("http://study-artifact.localhost/{id}");
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    let url = format!("study-artifact://localhost/{id}");
    Ok(url)
}
#[tauri::command]
pub fn study_artifact_remove(state: State<'_, Artifacts>, url: String) -> Result<()> {
    let mut store = state
        .0
        .lock()
        .map_err(|_| StudyError::new("renderer", "Artifact service unavailable"))?;
    store.remove_by_url(&url);
    Ok(())
}
