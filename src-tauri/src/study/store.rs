use super::model::{
    MAX_PAYLOAD, Result, StudyError, deny_unknown_keys, id, json_values_equal, text,
    validate_interaction, validate_response,
};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};
use std::{path::Path, time::Duration};
use uuid::Uuid;

const REQUEST_RETRY_SECONDS: i64 = 7 * 24 * 60 * 60;
const REQUEST_RETRY_LIMIT: i64 = 64;

pub struct Store {
    connection: Connection,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        Self::init(Connection::open(path)?, true)
    }
    #[cfg(test)]
    pub fn open_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?, false)
    }
    fn init(mut connection: Connection, file_backed: bool) -> Result<Self> {
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.pragma_update(None, "foreign_keys", "ON")?;
        connection.pragma_update(None, "secure_delete", "ON")?;
        if file_backed {
            let mode: String = connection
                .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                .unwrap_or_default();
            if !mode.eq_ignore_ascii_case("wal") {
                let is_readonly = |e: &rusqlite::Error| {
                    matches!(
                        e,
                        rusqlite::Error::SqliteFailure(err, _)
                            if err.code == rusqlite::ErrorCode::ReadOnly
                    )
                };
                if let Err(e) = connection.pragma_update(None, "journal_mode", "WAL")
                    && !is_readonly(&e)
                {
                    return Err(e.into());
                }
                if let Err(e) = connection.pragma_update(None, "synchronous", "NORMAL")
                    && !is_readonly(&e)
                {
                    return Err(e.into());
                }
            }
        }
        // A separate migration table avoids changing the existing app's user_version.
        let has_migrations: bool = connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='study_migrations')",
            [],
            |r| r.get(0),
        )?;
        let migrated = if has_migrations {
            connection.query_row(
                "SELECT EXISTS(SELECT 1 FROM study_migrations WHERE version=2)",
                [],
                |r| r.get(0),
            )?
        } else {
            false
        };
        if !migrated {
            let tx = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
            tx.execute_batch("CREATE TABLE IF NOT EXISTS study_migrations(version INTEGER PRIMARY KEY);
                CREATE TABLE IF NOT EXISTS study_sessions(id TEXT PRIMARY KEY, document TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS study_versions(session_id TEXT NOT NULL REFERENCES study_sessions(id), revision INTEGER NOT NULL, document TEXT NOT NULL, PRIMARY KEY(session_id,revision));
                CREATE TABLE IF NOT EXISTS study_requests(request_id TEXT PRIMARY KEY, operation TEXT NOT NULL, arguments TEXT NOT NULL, outcome TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS study_interactions(session_id TEXT NOT NULL REFERENCES study_sessions(id), response_id TEXT NOT NULL, block_id TEXT NOT NULL, definition TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(session_id,response_id,block_id));
                INSERT OR IGNORE INTO study_migrations(version) VALUES (1);")?;
            if tx.execute("INSERT OR IGNORE INTO study_migrations VALUES (2)", [])? == 1 {
                tx.execute_batch(
                    "ALTER TABLE study_requests RENAME TO study_requests_v1;
                     CREATE TABLE study_requests (
                        request_id TEXT PRIMARY KEY, operation TEXT NOT NULL, arguments TEXT NOT NULL,
                        outcome TEXT NOT NULL, session_id TEXT NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
                        created_at INTEGER NOT NULL
                     );",
                )?;
                tx.execute(
                    "INSERT INTO study_requests(request_id,operation,arguments,outcome,session_id,created_at)
                     SELECT request_id,operation,arguments,outcome,session_id,created_at FROM (
                        SELECT r.request_id,r.operation,r.arguments,r.outcome,s.id AS session_id,
                               unixepoch(json_extract(r.outcome,'$.updatedAt')) AS created_at,r.rowid AS sequence
                        FROM study_requests_v1 r JOIN study_sessions s ON s.id=json_extract(r.outcome,'$.id')
                        WHERE unixepoch(json_extract(r.outcome,'$.updatedAt')) > unixepoch()-?1
                        ORDER BY r.rowid DESC LIMIT ?2
                     ) ORDER BY sequence",
                    params![REQUEST_RETRY_SECONDS, REQUEST_RETRY_LIMIT],
                )?;
                tx.execute("DROP TABLE study_requests_v1", [])?;
            }
            tx.execute(
                "DELETE FROM study_requests WHERE created_at <= unixepoch()-?1",
                [REQUEST_RETRY_SECONDS],
            )?;
            tx.commit()?;
        }
        Ok(Self { connection })
    }
    pub fn dispatch(&mut self, operation: &str, args: Value) -> Result<Value> {
        let encoded = serde_json::to_string(&args)?;
        if encoded.len() > MAX_PAYLOAD {
            return Err(StudyError::invalid("arguments", "Request exceeds 2 MiB"));
        }
        match operation {
            "study_get_workspace" => {
                deny_unknown_keys(&args, "arguments", &["sessionId"])?;
                let sid = id(&args, "sessionId")?;
                let tx = self.connection.transaction()?;
                let session = load(&tx, sid)?;
                let interactions = read_interactions(&tx, sid)?;
                let can_undo: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM study_versions WHERE session_id=?1)",
                    [sid],
                    |row| row.get(0),
                )?;
                tx.commit()?;
                Ok(json!({"session":session,"interactions":interactions,"canUndo":can_undo}))
            }
            "study_list_sessions" => {
                deny_unknown_keys(&args, "arguments", &[])?;
                let mut stmt = self.connection.prepare(
                    "SELECT id, json_extract(document,'$.title'), json_extract(document,'$.revision'), json_extract(document,'$.createdAt'), json_extract(document,'$.updatedAt'), coalesce(json_array_length(document,'$.responses'), 0) FROM study_sessions ORDER BY json_extract(document,'$.updatedAt') DESC, id",
                )?;
                let summaries = stmt
                    .query_map([], |r| {
                        Ok(json!({
                            "id": r.get::<_, String>(0)?,
                            "title": r.get::<_, Option<String>>(1)?,
                            "revision": r.get::<_, Option<u64>>(2)?,
                            "createdAt": r.get::<_, Option<String>>(3)?,
                            "updatedAt": r.get::<_, Option<String>>(4)?,
                            "responseCount": r.get::<_, i64>(5)?,
                        }))
                    })?
                    .collect::<std::result::Result<Vec<_>, _>>()?;
                Ok(Value::from(summaries))
            }
            "study_get_session" => {
                deny_unknown_keys(&args, "arguments", &["sessionId", "responseIndex"])?;
                let mut session = load(&self.connection, id(&args, "sessionId")?)?;
                if let Some(index) = args.get("responseIndex") {
                    let index = index
                        .as_u64()
                        .and_then(|n| usize::try_from(n).ok())
                        .ok_or_else(|| {
                            StudyError::invalid("responseIndex", "Expected a non-negative integer")
                        })?;
                    let responses = session["responses"]
                        .as_array_mut()
                        .ok_or_else(|| StudyError::new("storage", "Invalid stored responses"))?;
                    let count = responses.len();
                    if index >= count {
                        return Err(StudyError::invalid(
                            "responseIndex",
                            "Response index is outside the session",
                        ));
                    }
                    let response = responses.swap_remove(index);
                    session["responses"] = json!([response]);
                    session["responseIndex"] = json!(index);
                    session["responseCount"] = json!(count);
                }
                Ok(session)
            }
            "study_list_notes" => {
                deny_unknown_keys(&args, "arguments", &[])?;
                self.notes(operation, &args)
            }
            "study_get_note" => {
                deny_unknown_keys(&args, "arguments", &["noteId"])?;
                self.notes(operation, &args)
            }
            "study_get_interactions" => {
                deny_unknown_keys(&args, "arguments", &["sessionId"])?;
                let sid = id(&args, "sessionId")?;
                load(&self.connection, sid)?;
                read_interactions(&self.connection, sid)
            }
            "study_set_interaction" => {
                deny_unknown_keys(
                    &args,
                    "arguments",
                    &["sessionId", "responseId", "blockId", "definition", "value"],
                )?;
                self.set_interaction(&args)
            }
            "study_delete_session" => {
                deny_unknown_keys(&args, "arguments", &["sessionId"])?;
                let sid = id(&args, "sessionId")?;
                let tx = self.connection.transaction()?;
                for table in ["study_interactions", "study_versions"] {
                    tx.execute(&format!("DELETE FROM {table} WHERE session_id=?1"), [sid])?;
                }
                if tx.execute("DELETE FROM study_sessions WHERE id=?1", [sid])? == 0 {
                    return Err(StudyError::new("not_found", "Session not found"));
                }
                tx.commit()?;
                Ok(json!({"deleted":true}))
            }
            "study_rename_session" => {
                deny_unknown_keys(&args, "arguments", &["sessionId", "title"])?;
                let sid = id(&args, "sessionId")?;
                let title = text(&args, "title", 500, false)?;
                // Title only: no revision bump, so agents' expectedRevision stays valid.
                if self.connection.execute("UPDATE study_sessions SET document=json_set(document,'$.title',?2) WHERE id=?1", params![sid, title])? == 0 {
                    return Err(StudyError::new("not_found", "Session not found"));
                }
                load(&self.connection, sid)
            }
            "study_create_session" => {
                deny_unknown_keys(&args, "arguments", &["title", "requestId", "response"])?;
                self.mutate(operation, &args, &encoded)
            }
            "study_append_response" | "study_update_response" => {
                deny_unknown_keys(
                    &args,
                    "arguments",
                    &["sessionId", "expectedRevision", "requestId", "response"],
                )?;
                self.mutate(operation, &args, &encoded)
            }
            "study_undo" => {
                deny_unknown_keys(&args, "arguments", &["sessionId", "expectedRevision", "requestId"])?;
                self.mutate(operation, &args, &encoded)
            }
            _ => Err(StudyError::new("unsupported", "Unknown study operation")),
        }
    }
    fn mutate(&mut self, op: &str, args: &Value, encoded: &str) -> Result<Value> {
        let request_id = id(args, "requestId")?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let previous = tx
            .query_row(
                "SELECT operation,arguments,outcome FROM study_requests WHERE request_id=?1 AND created_at > unixepoch()-?2",
                params![request_id, REQUEST_RETRY_SECONDS],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                },
            )
            .optional()?;
        if let Some((old_op, old_args, outcome)) = previous {
            if old_op != op || parse_stored_json(&old_args)? != *args {
                return Err(StudyError::new(
                    "request_reused",
                    "requestId already belongs to a different request",
                ));
            }
            return parse_stored_json(&outcome);
        }
        let now: String = tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
            r.get(0)
        })?;
        let mut document;
        if op == "study_create_session" {
            let title = text(args, "title", 500, false)?;
            let responses = if let Some(r) = args.get("response") {
                validate_response(r)?;
                vec![r.clone()]
            } else {
                vec![]
            };
            document = json!({"id":Uuid::new_v4().to_string(),"title":title,"createdAt":now,"updatedAt":now,"revision":0,"responses":responses});
            tx.execute(
                "INSERT INTO study_sessions(id,document) VALUES (?1,?2)",
                params![
                    document["id"].as_str().unwrap(),
                    serde_json::to_string(&document)?
                ],
            )?;
        } else {
            let sid = id(args, "sessionId")?;
            let expected = args["expectedRevision"].as_u64().ok_or_else(|| {
                StudyError::invalid("expectedRevision", "Expected a non-negative integer")
            })?;
            document = load(&tx, sid)?;
            let revision = document["revision"]
                .as_u64()
                .ok_or_else(|| StudyError::new("storage", "Invalid stored revision"))?;
            if expected != revision {
                return Err(StudyError::conflict(revision));
            }
            let old = serde_json::to_string(&document)?;
            if op == "study_undo" {
                let previous: Option<(u64,String)> = tx.query_row("SELECT revision,document FROM study_versions WHERE session_id=?1 ORDER BY revision DESC LIMIT 1", [sid], |r| Ok((r.get(0)?,r.get(1)?))).optional()?;
                let (version, raw) = previous.ok_or_else(|| {
                    StudyError::new("no_history", "No earlier version to restore")
                })?;
                let title = document["title"].take();
                document = parse_stored_json(&raw)?;
                document["title"] = title;
                tx.execute(
                    "DELETE FROM study_versions WHERE session_id=?1 AND revision=?2",
                    params![sid, version],
                )?;
            } else {
                validate_response(&args["response"])?;
                let response = &args["response"];
                let responses = document["responses"]
                    .as_array_mut()
                    .ok_or_else(|| StudyError::new("storage", "Invalid stored responses"))?;
                let found = responses.iter().position(|r| r["id"] == response["id"]);
                if op == "study_append_response" {
                    if found.is_some() {
                        return Err(StudyError::invalid(
                            "response.id",
                            "Response ID already exists; use update instead",
                        ));
                    }
                    responses.push(response.clone());
                } else {
                    let index =
                        found.ok_or_else(|| StudyError::new("not_found", "Response not found"))?;
                    responses[index] = response.clone();
                }
                tx.execute(
                    "INSERT INTO study_versions(session_id,revision,document) VALUES (?1,?2,?3)",
                    params![sid, revision, old],
                )?;
                tx.execute("DELETE FROM study_versions WHERE session_id=?1 AND revision NOT IN (SELECT revision FROM study_versions WHERE session_id=?1 ORDER BY revision DESC LIMIT 30)",[sid])?;
            }
            document["revision"] = json!(revision + 1);
            document["updatedAt"] = json!(now);
            // Invalidate only interactions whose block definition changed or disappeared.
            let rows = {
                let mut stmt = tx.prepare("SELECT response_id,block_id,definition FROM study_interactions WHERE session_id=?1")?;
                stmt.query_map([sid], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?
            };
            for (rid, bid, raw) in rows {
                let stored_def = parse_stored_json(&raw)?;
                if !find_block(&document, &rid, &bid)
                    .is_some_and(|b| json_values_equal(b, &stored_def))
                {
                    tx.execute("DELETE FROM study_interactions WHERE session_id=?1 AND response_id=?2 AND block_id=?3",params![sid,rid,bid])?;
                }
            }
            tx.execute(
                "UPDATE study_sessions SET document=?2 WHERE id=?1",
                params![sid, serde_json::to_string(&document)?],
            )?;
        }
        let outcome = serde_json::to_string(&document)?;
        if outcome.len() > 16 * 1024 * 1024 {
            return Err(StudyError::invalid(
                "session",
                "Session exceeds 16 MiB; create another session",
            ));
        }
        tx.execute(
            "DELETE FROM study_requests WHERE created_at <= unixepoch()-?1",
            [REQUEST_RETRY_SECONDS],
        )?;
        tx.execute(
            "INSERT INTO study_requests(request_id,operation,arguments,outcome,session_id,created_at)
             VALUES (?1,?2,?3,?4,?5,unixepoch())",
            params![request_id, op, encoded, outcome, document["id"].as_str()],
        )?;
        tx.execute(
            "DELETE FROM study_requests WHERE rowid < (
                SELECT rowid FROM study_requests ORDER BY rowid DESC LIMIT 1 OFFSET ?1
             )",
            [REQUEST_RETRY_LIMIT - 1],
        )?;
        tx.commit()?;
        Ok(document)
    }
    fn set_interaction(&mut self, args: &Value) -> Result<Value> {
        let sid = id(args, "sessionId")?;
        let rid = id(args, "responseId")?;
        let bid = id(args, "blockId")?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let document = load(&tx, sid)?;
        let block = find_block(&document, rid, bid)
            .ok_or_else(|| StudyError::new("conflict", "Block no longer exists"))?;
        if !json_values_equal(block, &args["definition"]) {
            return Err(StudyError::new(
                "conflict",
                "Block changed; reload the session",
            ));
        }
        validate_interaction(block, &args["value"])?;
        tx.execute("INSERT INTO study_interactions(session_id,response_id,block_id,definition,value) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(session_id,response_id,block_id) DO UPDATE SET definition=excluded.definition,value=excluded.value",params![sid,rid,bid,serde_json::to_string(block)?,serde_json::to_string(&args["value"])?])?;
        tx.commit()?;
        Ok(json!({"saved":true}))
    }
    fn notes(&self, operation: &str, args: &Value) -> Result<Value> {
        let exists: bool = self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='kv')",
            [],
            |r| r.get(0),
        )?;
        let raw = if exists {
            self.connection
                .query_row(
                    "SELECT value FROM kv WHERE key='nerd_room_notes_v1'",
                    [],
                    |r| r.get::<_, String>(0),
                )
                .optional()?
        } else {
            None
        };
        let notes = parse_stored_json(raw.as_deref().filter(|s| !s.is_empty()).unwrap_or("[]"))?;
        let notes = notes
            .as_array()
            .ok_or_else(|| StudyError::new("storage", "Invalid notebook data"))?;
        if operation == "study_get_note" {
            let nid = id(args, "noteId")?;
            notes
                .iter()
                .find(|n| n["id"].as_str() == Some(nid))
                .cloned()
                .ok_or_else(|| StudyError::new("not_found", "Note not found"))
        } else {
            Ok(json!(
                notes
                    .iter()
                    .map(|n| json!({"id":n["id"],"title":n["title"]}))
                    .collect::<Vec<_>>()
            ))
        }
    }
    #[cfg(test)]
    pub fn version_count(&self, id: &str) -> u64 {
        self.connection
            .query_row(
                "SELECT count(*) FROM study_versions WHERE session_id=?1",
                [id],
                |r| r.get(0),
            )
            .unwrap()
    }
}
fn parse_stored_json(raw: &str) -> Result<Value> {
    serde_json::from_str(raw).map_err(|e| StudyError::new("storage", e.to_string()))
}
fn load(connection: &Connection, sid: &str) -> Result<Value> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT document FROM study_sessions WHERE id=?1",
            [sid],
            |r| r.get(0),
        )
        .optional()?;
    parse_stored_json(&raw.ok_or_else(|| StudyError::new("not_found", "Session not found"))?)
}
fn read_interactions(connection: &Connection, sid: &str) -> Result<Value> {
    let mut stmt = connection.prepare(
        "SELECT response_id,block_id,definition,value FROM study_interactions WHERE session_id=?1",
    )?;
    let rows = stmt
        .query_map([sid], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    rows.into_iter().map(|(r,b,d,v)| Ok(json!({"responseId":r,"blockId":b,"definition":parse_stored_json(&d)?,"value":parse_stored_json(&v)?}))).collect::<Result<Vec<_>>>().map(Value::from)
}
fn find_block<'a>(document: &'a Value, rid: &str, bid: &str) -> Option<&'a Value> {
    document["responses"]
        .as_array()?
        .iter()
        .find(|r| r["id"].as_str() == Some(rid))?["blocks"]
        .as_array()?
        .iter()
        .find(|b| b["id"].as_str() == Some(bid))
}
