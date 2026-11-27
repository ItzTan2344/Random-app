// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() == Some(std::ffi::OsStr::new("--study-headless")) {
        let (Some(database), Some(operation), None) = (args.next(), args.next(), args.next())
        else {
            eprintln!(
                "Usage: prototype_app --study-headless <database> <study_operation> (JSON arguments on stdin)"
            );
            std::process::exit(2);
        };
        match headless(database.as_ref(), operation.to_str().unwrap_or("")) {
            Ok(result) => println!("{result}"),
            Err(error) => {
                eprintln!("{}", serde_json::json!(error));
                std::process::exit(1);
            }
        }
        return;
    }
    prototype_app_lib::run()
}

fn headless(
    database: &std::path::Path,
    operation: &str,
) -> prototype_app_lib::study::model::Result<serde_json::Value> {
    use prototype_app_lib::study::{
        bridge::AGENT_OPERATIONS,
        model::{MAX_PAYLOAD, StudyError},
        store::Store,
    };
    use std::io::Read;
    if !AGENT_OPERATIONS.contains(&operation) {
        return Err(StudyError::new("unsupported", "Unknown agent operation"));
    }
    let mut input = Vec::new();
    std::io::stdin()
        .take(MAX_PAYLOAD as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|e| StudyError::new("input", e.to_string()))?;
    if input.len() > MAX_PAYLOAD {
        return Err(StudyError::invalid("arguments", "Request exceeds 2 MiB"));
    }
    let arguments = serde_json::from_slice(&input)?;
    Store::open(database)?.dispatch(operation, arguments)
}
