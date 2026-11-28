use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;

pub const MAX_PAYLOAD: usize = 2 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_revision: Option<u64>,
}
impl StudyError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            field: None,
            current_revision: None,
        }
    }
    pub fn invalid(field: &str, message: &str) -> Self {
        Self {
            field: Some(field.into()),
            ..Self::new("validation", message)
        }
    }
    pub fn conflict(revision: u64) -> Self {
        Self {
            current_revision: Some(revision),
            ..Self::new(
                "conflict",
                "The session changed. Read it again before retrying with a new requestId.",
            )
        }
    }
}
impl From<rusqlite::Error> for StudyError {
    fn from(e: rusqlite::Error) -> Self {
        Self::new("storage", e.to_string())
    }
}
impl From<serde_json::Error> for StudyError {
    fn from(e: serde_json::Error) -> Self {
        Self::new("validation", e.to_string())
    }
}
pub type Result<T> = std::result::Result<T, StudyError>;

pub fn json_values_equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(na), Value::Number(nb)) if na.is_f64() || nb.is_f64() => {
            match (na.as_f64(), nb.as_f64()) {
                (Some(fa), Some(fb)) => fa == fb,
                _ => na == nb,
            }
        }
        (Value::Array(aa), Value::Array(ab)) => {
            aa.len() == ab.len()
                && aa
                    .iter()
                    .zip(ab.iter())
                    .all(|(xa, xb)| json_values_equal(xa, xb))
        }
        (Value::Object(oa), Value::Object(ob)) => {
            oa.len() == ob.len()
                && oa
                    .iter()
                    .all(|(k, va)| ob.get(k).is_some_and(|vb| json_values_equal(va, vb)))
        }
        _ => a == b,
    }
}
pub fn deny_unknown_keys(value: &Value, target: &str, allowed: &[&str]) -> Result<()> {
    let obj = value
        .as_object()
        .ok_or_else(|| StudyError::invalid(target, "Expected a JSON object"))?;
    for key in obj.keys() {
        if !allowed.contains(&key.as_str()) {
            return Err(StudyError::invalid(key, "Unknown field"));
        }
    }
    Ok(())
}
pub fn text<'a>(value: &'a Value, field: &str, max: usize, empty: bool) -> Result<&'a str> {
    value
        .get(field)
        .and_then(Value::as_str)
        .filter(|s| s.len() <= max && (empty || !s.trim().is_empty()))
        .ok_or_else(|| {
            StudyError::invalid(
                field,
                &format!(
                    "Expected {}text of at most {max} UTF-8 bytes",
                    if empty { "" } else { "nonempty " }
                ),
            )
        })
}
pub fn id<'a>(value: &'a Value, field: &str) -> Result<&'a str> {
    text(value, field, 200, false)
}
pub fn number(value: &Value, field: &str) -> Result<f64> {
    value[field]
        .as_f64()
        .filter(|n| n.is_finite())
        .ok_or_else(|| StudyError::invalid(field, "Expected a finite number"))
}
pub fn validate_response(response: &Value) -> Result<()> {
    deny_unknown_keys(response, "response", &["id", "title", "prompt", "blocks"])?;
    id(response, "id")?;
    text(response, "title", 500, false)?;
    if response.get("prompt").is_some() {
        text(response, "prompt", 65536, true)?;
    }
    let blocks = response["blocks"]
        .as_array()
        .filter(|b| b.len() <= 100)
        .ok_or_else(|| StudyError::invalid("blocks", "Expected an array of at most 100 blocks"))?;
    let mut ids = HashSet::new();
    for (index, block) in blocks.iter().enumerate() {
        validate_block(block).map_err(|mut e| {
            e.field = Some(format!("blocks[{index}].{}", e.field.unwrap_or_default()));
            e
        })?;
        if !ids.insert(id(block, "id")?) {
            return Err(StudyError::invalid(
                "blocks.id",
                "Block IDs must be unique within a response",
            ));
        }
    }
    Ok(())
}
fn validate_block(block: &Value) -> Result<()> {
    id(block, "id")?;
    match text(block, "type", 30, false)? {
        "markdown" => {
            deny_unknown_keys(block, "block", &["id", "type", "body"])?;
            text(block, "body", MAX_PAYLOAD, true)?;
        }
        "diagram" => {
            deny_unknown_keys(block, "block", &["id", "type", "source"])?;
            text(block, "source", 262144, false)?;
        }
        "html" => {
            deny_unknown_keys(block, "block", &["id", "type", "title", "html"])?;
            text(block, "title", 500, false)?;
            text(block, "html", 262144, false)?;
        }
        "reveal" => {
            deny_unknown_keys(block, "block", &["id", "type", "label", "body"])?;
            text(block, "label", 500, false)?;
            text(block, "body", 262144, true)?;
        }
        "quiz" => {
            deny_unknown_keys(
                block,
                "block",
                &["id", "type", "question", "choices", "answer", "explanation"],
            )?;
            text(block, "question", 8192, false)?;
            text(block, "explanation", 65536, true)?;
            let choices = block["choices"]
                .as_array()
                .filter(|c| (2..=20).contains(&c.len()))
                .ok_or_else(|| StudyError::invalid("choices", "Expected 2 to 20 choices"))?;
            if choices.iter().any(|c| {
                c.as_str()
                    .is_none_or(|s| s.trim().is_empty() || s.len() > 8192)
            }) {
                return Err(StudyError::invalid(
                    "choices",
                    "Each choice must be nonempty text up to 8192 bytes",
                ));
            }
            if block["answer"]
                .as_u64()
                .is_none_or(|i| i >= choices.len() as u64)
            {
                return Err(StudyError::invalid(
                    "answer",
                    "Expected a zero-based choice index",
                ));
            }
        }
        "slider" => {
            deny_unknown_keys(
                block,
                "block",
                &[
                    "id",
                    "type",
                    "label",
                    "min",
                    "max",
                    "step",
                    "value",
                    "minLabel",
                    "maxLabel",
                    "description",
                ],
            )?;
            text(block, "label", 500, false)?;
            let min = number(block, "min")?;
            let max = number(block, "max")?;
            let step = number(block, "step")?;
            let value = number(block, "value")?;
            if min >= max
                || !(max - min).is_finite()
                || step <= 0.0
                || step > max - min
                || value < min
                || value > max
            {
                return Err(StudyError::invalid(
                    "value",
                    "Require min < max, 0 < step <= range, and min <= value <= max",
                ));
            }
            for field in ["minLabel", "maxLabel", "description"] {
                if block.get(field).is_some() {
                    text(block, field, 8192, true)?;
                }
            }
        }
        _ => {
            return Err(StudyError::invalid(
                "type",
                "Supported types: markdown, diagram, quiz, reveal, slider, html",
            ));
        }
    }
    Ok(())
}

pub fn validate_interaction(block: &Value, value: &Value) -> Result<()> {
    let valid = match block["type"].as_str() {
        Some("quiz") => value
            .as_u64()
            .is_some_and(|n| n < block["choices"].as_array().map_or(0, Vec::len) as u64),
        Some("reveal") => value.is_boolean(),
        Some("slider") => value.as_f64().is_some_and(|n| {
            n.is_finite()
                && n >= block["min"].as_f64().unwrap_or(0.0)
                && n <= block["max"].as_f64().unwrap_or(0.0)
        }),
        _ => false,
    };
    if valid {
        Ok(())
    } else {
        Err(StudyError::invalid(
            "value",
            "Interaction does not match the block",
        ))
    }
}
