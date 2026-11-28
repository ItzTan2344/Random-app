use super::{model::validate_response, store::Store};
use serde_json::{Value, json};

fn response(id: &str) -> Value {
    json!({"id":id,"title":"Understand","blocks":[{"id":"intro","type":"markdown","body":"Hello"}]})
}
fn create(store: &mut Store) -> Value {
    store
        .dispatch(
            "study_create_session",
            json!({"title":"Topic","requestId":"create-1","response":response("r1")}),
        )
        .unwrap()
}

#[test]
fn validates_blocks_and_reports_fields() {
    assert!(validate_response(&response("r1")).is_ok());
    for block in [
        json!({"id":"a","type":"unknown"}),
        json!({"id":"a","type":"slider","label":"x","min":5,"max":1,"step":1,"value":2}),
        json!({"id":"a","type":"quiz","question":"?","choices":["a","b"],"answer":2,"explanation":"x"}),
        json!({"id":"a","type":"html","title":"x","html":"x".repeat(262145)}),
    ] {
        let r = json!({"id":"r","title":"x","blocks":[block]});
        let err = validate_response(&r).unwrap_err();
        assert_eq!(err.code, "validation");
        assert!(err.field.is_some());
    }
    let mut duplicate = response("r");
    duplicate["blocks"] =
        json!([{"id":"a","type":"markdown","body":"a"},{"id":"a","type":"markdown","body":"b"}]);
    assert!(validate_response(&duplicate).is_err());
    duplicate["blocks"] = json!(
        (0..101)
            .map(|i| json!({"id":i.to_string(),"type":"markdown","body":""}))
            .collect::<Vec<_>>()
    );
    assert!(validate_response(&duplicate).is_err());
}

#[test]
fn persistence_conflicts_retry_and_undo() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("app.db");
    let mut store = Store::open(&path).unwrap();
    let first = create(&mut store);
    let id = first["id"].as_str().unwrap();
    let append = json!({"sessionId":id,"expectedRevision":0,"requestId":"append-1","response":response("r2")});
    let second = store
        .dispatch("study_append_response", append.clone())
        .unwrap();
    assert_eq!(second["revision"], 1);
    let conflict = store.dispatch("study_append_response", json!({"sessionId":id,"expectedRevision":0,"requestId":"append-2","response":response("r3")})).unwrap_err();
    assert_eq!(conflict.code, "conflict");
    assert_eq!(
        store
            .dispatch("study_append_response", append.clone())
            .unwrap(),
        second
    );
    let mut changed = append.clone();
    changed["response"] = response("r3");
    assert_eq!(
        store
            .dispatch("study_append_response", changed)
            .unwrap_err()
            .code,
        "request_reused"
    );
    let undone = store
        .dispatch(
            "study_undo",
            json!({"sessionId":id,"expectedRevision":1,"requestId":"undo-1"}),
        )
        .unwrap();
    assert_eq!(undone["responses"].as_array().unwrap().len(), 1);
    assert_eq!(undone["revision"], 2);
    assert_eq!(
        store.dispatch("study_append_response", append).unwrap(),
        second
    );
    drop(store);
    let mut reopened = Store::open(&path).unwrap();
    assert_eq!(
        reopened
            .dispatch("study_get_session", json!({"sessionId":id}))
            .unwrap(),
        undone
    );
    assert_eq!(create(&mut reopened), first);
}

#[test]
fn interactions_check_definition_and_reset_when_replaced() {
    let mut store = Store::open_memory().unwrap();
    let mut r = response("r1");
    r["blocks"] = json!([{"id":"q","type":"quiz","question":"?","choices":["a","b"],"answer":0,"explanation":"Yes"}]);
    let session = store
        .dispatch(
            "study_create_session",
            json!({"title":"x","requestId":"c","response":r}),
        )
        .unwrap();
    let id = session["id"].as_str().unwrap();
    let state = json!({"sessionId":id,"responseId":"r1","blockId":"q","definition":r["blocks"][0],"value":1});
    store
        .dispatch("study_set_interaction", state.clone())
        .unwrap();
    assert_eq!(
        store
            .dispatch("study_get_interactions", json!({"sessionId":id}))
            .unwrap()[0]["value"],
        1
    );
    r["blocks"][0]["question"] = json!("Changed?");
    store
        .dispatch(
            "study_update_response",
            json!({"sessionId":id,"expectedRevision":0,"requestId":"u","response":r}),
        )
        .unwrap();
    assert_eq!(
        store
            .dispatch("study_set_interaction", state)
            .unwrap_err()
            .code,
        "conflict"
    );
    assert_eq!(
        store
            .dispatch("study_get_interactions", json!({"sessionId":id}))
            .unwrap(),
        json!([])
    );
}

#[test]
fn retains_thirty_versions_and_rejects_oversized_payload_without_writing() {
    let mut store = Store::open_memory().unwrap();
    let first = create(&mut store);
    let id = first["id"].as_str().unwrap();
    for revision in 0..35 {
        let mut r = response("r1");
        r["title"] = json!(format!("Version {revision}"));
        store.dispatch("study_update_response", json!({"sessionId":id,"expectedRevision":revision,"requestId":format!("u{revision}"),"response":r})).unwrap();
    }
    assert_eq!(store.version_count(id), 30);
    let error = store.dispatch("study_append_response", json!({"sessionId":id,"expectedRevision":35,"requestId":"huge","response":{"id":"r2","title":"x","blocks":[{"id":"b","type":"markdown","body":"x".repeat(2*1024*1024)}]}})).unwrap_err();
    assert_eq!(error.code, "validation");
    assert_eq!(
        store
            .dispatch("study_get_session", json!({"sessionId":id}))
            .unwrap()["revision"],
        35
    );
}

#[test]
fn separate_connections_do_not_overwrite_and_note_reads_preserve_storage() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("app.db");
    let mut a = Store::open(&path).unwrap();
    let mut b = Store::open(&path).unwrap();
    let first = create(&mut a);
    let id = first["id"].as_str().unwrap();
    a.dispatch(
        "study_append_response",
        json!({"sessionId":id,"expectedRevision":0,"requestId":"a","response":response("a")}),
    )
    .unwrap();
    assert_eq!(
        b.dispatch(
            "study_append_response",
            json!({"sessionId":id,"expectedRevision":0,"requestId":"b","response":response("b")})
        )
        .unwrap_err()
        .code,
        "conflict"
    );
    assert_eq!(
        a.dispatch("study_list_notes", json!({})).unwrap(),
        json!([])
    );
}

#[test]
fn deletes_session_with_history_and_interactions() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("app.db");
    let mut store = Store::open(&path).unwrap();
    let mut r1 = response("r1");
    r1["blocks"] = json!([{"id":"rev","type":"reveal","label":"Hint","body":"Details"}]);
    let sid = store
        .dispatch(
            "study_create_session",
            json!({"title":"Topic","requestId":"c1","response":r1}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    store
        .dispatch(
            "study_append_response",
            json!({"sessionId":sid,"expectedRevision":0,"requestId":"a1","response":response("r2")}),
        )
        .unwrap();
    store
        .dispatch(
            "study_set_interaction",
            json!({"sessionId":sid,"responseId":"r1","blockId":"rev","definition":r1["blocks"][0],"value":true}),
        )
        .unwrap();
    store
        .dispatch("study_delete_session", json!({"sessionId":sid}))
        .unwrap();
    assert_eq!(store.version_count(&sid), 0);
    let raw = rusqlite::Connection::open(&path).unwrap();
    let interactions: u64 = raw
        .query_row(
            "SELECT count(*) FROM study_interactions WHERE session_id=?1",
            [&sid],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(interactions, 0);
    assert_eq!(store.dispatch("study_list_sessions", json!({})).unwrap(), json!([]));
    assert_eq!(
        store
            .dispatch("study_delete_session", json!({"sessionId":sid}))
            .unwrap_err()
            .code,
        "not_found"
    );
}

#[test]
fn slider_float_literals_match_integer_interactions_and_rejects_unknown_fields() {
    let mut store = Store::open_memory().unwrap();
    let r = json!({
        "id": "r1",
        "title": "Slider",
        "blocks": [{"id":"s1","type":"slider","label":"Rate","min":0.0,"max":10.0,"step":1.0,"value":5.0}]
    });
    let session = store
        .dispatch("study_create_session", json!({"title":"T","requestId":"c1","response":r}))
        .unwrap();
    let sid = session["id"].as_str().unwrap();
    let js_def = json!({"id":"s1","type":"slider","label":"Rate","min":0,"max":10,"step":1,"value":5});
    store
        .dispatch(
            "study_set_interaction",
            json!({"sessionId":sid,"responseId":"r1","blockId":"s1","definition":js_def,"value":7}),
        )
        .unwrap();
    assert_eq!(
        store
            .dispatch("study_get_interactions", json!({"sessionId":sid}))
            .unwrap()[0]["value"],
        7
    );
    let unknown_block = json!({"id":"r2","title":"X","blocks":[{"id":"b","type":"markdown","body":"ok","extra":1}]});
    assert_eq!(
        store
            .dispatch(
                "study_append_response",
                json!({"sessionId":sid,"expectedRevision":0,"requestId":"a1","response":unknown_block})
            )
            .unwrap_err()
            .code,
        "validation"
    );
    assert_eq!(
        store
            .dispatch(
                "study_undo",
                json!({"sessionId":sid,"requestId":"u1"})
            )
            .unwrap_err()
            .code,
        "validation"
    );
}

#[cfg(unix)]
#[test]
fn opens_readonly_database_for_reads() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("readonly.db");
    {
        let mut store = Store::open(&path).unwrap();
        create(&mut store);
    }
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
    let mut ro = Store::open(&path).unwrap();
    let list = ro.dispatch("study_list_sessions", json!({})).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 1);
}

#[cfg(windows)]
#[test]
fn opens_readonly_database_for_reads() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("readonly.db");
    {
        let mut store = Store::open(&path).unwrap();
        create(&mut store);
    }
    let mut perms = std::fs::metadata(&path).unwrap().permissions();
    perms.set_readonly(true);
    std::fs::set_permissions(&path, perms).unwrap();
    let mut ro = Store::open(&path).unwrap();
    let list = ro.dispatch("study_list_sessions", json!({})).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 1);
}

#[test]
fn renames_session_without_bumping_revision() {
    let mut store = Store::open_memory().unwrap();
    let sid = create(&mut store)["id"].as_str().unwrap().to_string();
    let renamed = store.dispatch("study_rename_session", json!({"sessionId":sid,"title":"New name"})).unwrap();
    assert_eq!(renamed["title"], "New name");
    assert_eq!(renamed["revision"], 0);
    assert_eq!(store.dispatch("study_rename_session", json!({"sessionId":sid,"title":""})).unwrap_err().code, "validation");
    assert_eq!(store.dispatch("study_rename_session", json!({"sessionId":"missing","title":"x"})).unwrap_err().code, "not_found");
}

#[test]
fn undo_preserves_the_manual_title_and_reports_if_history_remains() {
    let mut store = Store::open_memory().unwrap();
    let session = create(&mut store);
    let sid = &session["id"];
    let workspace = json!({"sessionId":sid});
    store.dispatch("study_append_response", json!({"sessionId":sid,"expectedRevision":0,"requestId":"append","response":response("r2")})).unwrap();
    assert_eq!(store.dispatch("study_get_workspace", workspace.clone()).unwrap()["canUndo"], true);
    store.dispatch("study_rename_session", json!({"sessionId":sid,"title":"My revised title"})).unwrap();
    let undone = store.dispatch("study_undo", json!({"sessionId":sid,"expectedRevision":1,"requestId":"undo"})).unwrap();
    assert_eq!(undone["title"], "My revised title");
    assert_eq!(undone["responses"].as_array().unwrap().len(), 1);
    assert_eq!(store.dispatch("study_get_workspace", workspace).unwrap()["canUndo"], false);
}

#[test]
fn migrates_and_expires_request_results_and_cascades_session_deletion() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("app.db");
    let raw = rusqlite::Connection::open(&path).unwrap();
    raw.execute_batch(
        "CREATE TABLE study_migrations(version INTEGER PRIMARY KEY);
         INSERT INTO study_migrations VALUES (1);
         CREATE TABLE study_sessions(id TEXT PRIMARY KEY, document TEXT NOT NULL);
         INSERT INTO study_sessions VALUES ('live','{}');
         CREATE TABLE study_requests(request_id TEXT PRIMARY KEY, operation TEXT NOT NULL, arguments TEXT NOT NULL, outcome TEXT NOT NULL);
         INSERT INTO study_requests VALUES
           ('active','study_create_session','{\"title\":\"Topic\",\"requestId\":\"active\"}',
            json_object('id','live','updatedAt',datetime('now'))),
           ('expired','study_create_session','{}',
            json_object('id','live','updatedAt',datetime('now','-8 days'))),
           ('deleted','study_create_session','{}',
            json_object('id','missing','updatedAt',datetime('now')));",
    ).unwrap();
    let mut store = Store::open(&path).unwrap();
    let count = || raw.query_row("SELECT count(*) FROM study_requests", [], |r| r.get::<_, u64>(0)).unwrap();
    assert_eq!(count(), 1);
    let retry = store.dispatch("study_create_session", json!({"title":"Topic","requestId":"active"})).unwrap();
    assert_eq!(retry["id"], "live");
    store.dispatch("study_delete_session", json!({"sessionId":"live"})).unwrap();
    assert_eq!(count(), 0);

    create(&mut store);
    raw.execute("UPDATE study_requests SET created_at = 0", []).unwrap();
    let other = store.dispatch("study_create_session", json!({"title":"Other","requestId":"other"})).unwrap();
    assert_eq!(count(), 1);
    for revision in 0..65 {
        store.dispatch("study_append_response", json!({"sessionId":other["id"],"expectedRevision":revision,
            "requestId":format!("append-{revision}"),"response":response(&format!("r{revision}"))})).unwrap();
    }
    assert_eq!(count(), 64);
    let oldest: String = raw.query_row(
        "SELECT request_id FROM study_requests ORDER BY rowid LIMIT 1", [], |r| r.get(0),
    ).unwrap();
    assert_eq!(oldest, "append-1");
}

#[test]
fn reads_one_response_with_session_metadata_and_requires_exact_retry_arguments() {
    let mut store = super::store::Store::open_memory().unwrap();
    let response = json!({
        "id":"r1","title":"First turn","blocks":[
            {"id":"s1","type":"slider","label":"Rate","min":0,"max":9007199254740993u64,"step":1,"value":0}
        ]
    });
    let arguments = json!({"title":"Paged","requestId":"create-paged","response":response});
    let created = store
        .dispatch("study_create_session", arguments.clone())
        .unwrap();
    let page = store
        .dispatch(
            "study_get_session",
            json!({"sessionId":created["id"],"responseIndex":0}),
        )
        .unwrap();
    assert_eq!(page["responses"], json!([response]));
    assert_eq!(page["responseCount"], 1);
    assert_eq!(page["revision"], 0);
    assert!(
        store
            .dispatch(
                "study_get_session",
                json!({"sessionId":created["id"],"responseIndex":1})
            )
            .is_err()
    );

    let mut changed = arguments;
    changed["response"]["blocks"][0]["max"] = json!(9007199254740992u64);
    assert_eq!(
        store
            .dispatch("study_create_session", changed)
            .unwrap_err()
            .code,
        "request_reused"
    );
}
