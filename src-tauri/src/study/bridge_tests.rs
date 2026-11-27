use super::{
    Service,
    bridge::{Bridge, router},
    store::Store,
};
use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use serde_json::json;
use std::sync::Arc;
use tower::ServiceExt;

#[test]
fn bridge_rejects_browser_requests_tokens_and_unknown_operations() {
    tauri::async_runtime::block_on(async {
        let service = Arc::new(Service::new(Store::open_memory().unwrap(), |_, _| {}));
        let app = router(service, "secret".into(), "127.0.0.1:12345".into());
        for (token, host, origin, operation, expected) in [
            ("", "127.0.0.1:12345", None, "study_list_sessions", 401),
            (
                "Bearer wrong",
                "127.0.0.1:12345",
                None,
                "study_list_sessions",
                401,
            ),
            (
                "Bearer secret",
                "evil.test",
                None,
                "study_list_sessions",
                403,
            ),
            (
                "Bearer secret",
                "127.0.0.1:12345",
                Some("http://evil.test"),
                "study_list_sessions",
                403,
            ),
            (
                "Bearer secret",
                "127.0.0.1:12345",
                None,
                "study_set_interaction",
                400,
            ),
            (
                "Bearer secret",
                "127.0.0.1:12345",
                None,
                "study_list_sessions",
                200,
            ),
        ] {
            let mut req = Request::post("/v1")
                .header("host", host)
                .header("authorization", token)
                .header("content-type", "application/json");
            if let Some(origin) = origin {
                req = req.header("origin", origin);
            }
            let response = app
                .clone()
                .oneshot(
                    req.body(Body::from(
                        json!({"apiVersion":1,"operation":operation,"arguments":{}}).to_string(),
                    ))
                    .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status().as_u16(), expected);
            if expected == 200 {
                assert_eq!(to_bytes(response.into_body(), 1024).await.unwrap(), "[]");
            }
        }
        let response = app
            .clone()
            .oneshot(
                Request::post("/v1")
                    .header("host", "127.0.0.1:12345")
                    .header("authorization", "Bearer wrong")
                    .header("content-type", "application/json")
                    .body(Body::from("x".repeat(2 * 1024 * 1024 + 1)))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 401);

        let response = app
            .clone()
            .oneshot(
                Request::post("/v1")
                    .header("host", "127.0.0.1:12345")
                    .header("authorization", "Bearer secret")
                    .header("content-type", "application/json")
                    .body(Body::from("x".repeat(2 * 1024 * 1024 + 1)))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 413);
        let body_413: serde_json::Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(body_413["code"], "validation");

        let response = app
            .clone()
            .oneshot(
                Request::post("/v1")
                    .header("host", "127.0.0.1:12345")
                    .header("authorization", "Bearer secret")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({"apiVersion":1,"operation":"study_get_session","arguments":{"sessionId":"missing"}}).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 404);

        let created = app
            .clone()
            .oneshot(
                Request::post("/v1")
                    .header("host", "127.0.0.1:12345")
                    .header("authorization", "Bearer secret")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({"apiVersion":1,"operation":"study_create_session","arguments":{"title":"T","requestId":"c1"}}).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        let sid = serde_json::from_slice::<serde_json::Value>(&to_bytes(created.into_body(), 4096).await.unwrap()).unwrap()["id"].as_str().unwrap().to_owned();
        let conflict = app
            .oneshot(
                Request::post("/v1")
                    .header("host", "127.0.0.1:12345")
                    .header("authorization", "Bearer secret")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({"apiVersion":1,"operation":"study_undo","arguments":{"sessionId":sid,"expectedRevision":99,"requestId":"u1"}}).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(conflict.status().as_u16(), 409);
    });
}

#[test]
fn connection_discovery_is_replaced_and_removed_on_stop() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agent-connection.json");
        std::fs::write(&path, "stale").unwrap();
        let service = Arc::new(Service::new(Store::open_memory().unwrap(), |_, _| {}));
        let first = Bridge::start(service.clone(), path.clone()).await.unwrap();
        let discovery: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert!(
            discovery["url"]
                .as_str()
                .unwrap()
                .starts_with("http://127.0.0.1:")
        );
        let token = discovery["token"].as_str().unwrap().to_owned();
        assert!(token.len() >= 64);
        drop(first);
        assert!(!path.exists());
        let next = Bridge::start(service, path.clone()).await.unwrap();
        let discovery: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_ne!(discovery["token"], token);
        drop(next);
        assert!(!path.exists());
    });
}
