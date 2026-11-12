use super::model::{Result, StudyError};
use std::{collections::HashMap, sync::Mutex};
use tauri::State;
use uuid::Uuid;

pub const CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts";
#[derive(Default)]
pub struct Artifacts(pub Mutex<HashMap<String, String>>);

#[tauri::command]
pub fn study_artifact_create(state: State<'_, Artifacts>, html: String) -> Result<String> {
    if html.len() > 270336 {
        return Err(StudyError::invalid("html", "Artifact exceeds size limit"));
    }
    let mut artifacts = state
        .0
        .lock()
        .map_err(|_| StudyError::new("renderer", "Artifact service unavailable"))?;
    if artifacts.len() >= 128 {
        return Err(StudyError::new(
            "renderer",
            "Too many active visuals. Open a smaller session.",
        ));
    }
    let id = Uuid::new_v4().to_string();
    artifacts.insert(id.clone(), html);
    #[cfg(any(target_os = "windows", target_os = "android"))]
    let url = format!("http://study-artifact.localhost/{id}");
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    let url = format!("study-artifact://localhost/{id}");
    Ok(url)
}
#[tauri::command]
pub fn study_artifact_remove(state: State<'_, Artifacts>, url: String) -> Result<()> {
    if let Some(id) = url.rsplit('/').next() {
        state
            .0
            .lock()
            .map_err(|_| StudyError::new("renderer", "Artifact service unavailable"))?
            .remove(id);
    }
    Ok(())
}
