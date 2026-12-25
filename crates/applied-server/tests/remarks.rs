// The remarks (docs/specs/one-simple-app.md, items 27 to 29): pinned on an object or a place, answered, settled, edited
// and deleted by who wrote them; gone with their object and back with it, never on a copy; and what the agents list,
// answer, settle and pin, each a step of their journal.

use crate::common;
use crate::database::{call, ok, undo};

use std::sync::Arc;

use applied_contracts::rich_text::{LinkKind, TextLink, write_link};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, send_json, serve};
use serde_json::{Value, json};

async fn change(app: &Arc<App>, body: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let saved = send_json(app, "POST", &format!("/v1/board/{version}/changes"), &body).await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    saved.json()
}

async fn drawn(app: &Arc<App>, name: &str) -> i64 {
    let mut brick = plain(0, 0);
    brick["text"] = json!(name);
    let made = change(
        app,
        json!({ "changes": [{ "op": "create", "ref": "a", "brick": brick }] }),
    )
    .await;
    made["ids"]["a"].as_i64().expect("an id")
}

// A call that is accepted: the list it answers
async fn sent(app: &Arc<App>, method: &str, path: &str, body: Value) -> Vec<Value> {
    let answer = send_json(app, method, path, &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
    listed(&answer.json())
}

fn listed(answer: &Value) -> Vec<Value> {
    answer["remarks"].as_array().expect("a list").clone()
}

async fn all(app: &Arc<App>) -> Vec<Value> {
    listed(&get(app, "/v1/remarks", &[]).await.json())
}

async fn rev(app: &Arc<App>) -> i64 {
    describe(app).await["remarkRev"].as_i64().unwrap_or(0)
}

#[test]
fn a_thread_is_written_settled_and_deleted_by_who_wrote_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // A project without any says nothing of them
        assert_eq!(describe(&app).await.get("remarkRev"), None);
        let judge = drawn(&app, "Judge").await;
        let on = json!({ "page": 1, "brick": judge, "text": "  Who judges?  " });
        let pinned = sent(&app, "POST", "/v1/remarks", on).await;
        let id = pinned[0]["id"].as_i64().expect("an id");
        assert_eq!(pinned[0]["on"], "Judge");
        assert_eq!(pinned[0]["box"]["width"], 120.0);
        assert_eq!(pinned[0]["texts"][0]["text"], "Who judges?");
        assert_eq!(pinned[0]["texts"][0]["author"], "");
        let first = rev(&app).await;
        assert!(first > 0);

        let thread = format!("/v1/remarks/{id}/texts");
        let said = sent(&app, "POST", &thread, json!({ "text": "Nobody" })).await;
        assert!(rev(&app).await > first);
        let text = said[0]["texts"][1]["id"].as_i64().expect("an id");
        let own = format!("/v1/remark-texts/{text}");
        let edited = sent(&app, "PUT", &own, json!({ "text": "Everybody" })).await;
        assert_eq!(edited[0]["texts"][1]["text"], "Everybody");

        // Settled, it is still listed; a new word opens it again
        let one = format!("/v1/remarks/{id}");
        let settled = sent(&app, "PUT", &one, json!({ "settled": true })).await;
        assert_eq!(settled[0]["settled"], true);
        let again = sent(&app, "POST", &thread, json!({ "text": "Really?" })).await;
        assert_eq!(again[0]["settled"], false);

        for (method, path, body, status) in [
            (
                "POST",
                "/v1/remarks",
                json!({ "page": 1, "x": 1, "y": 1, "text": " " }),
                400,
            ),
            (
                "POST",
                "/v1/remarks",
                json!({ "page": 1, "text": "Where?" }),
                400,
            ),
            (
                "POST",
                "/v1/remarks",
                json!({ "page": 99, "x": 1, "y": 1, "text": "a" }),
                404,
            ),
            (
                "POST",
                "/v1/remarks",
                json!({ "page": 1, "brick": 9999, "text": "a" }),
                404,
            ),
            ("POST", "/v1/remarks/999/texts", json!({ "text": "a" }), 404),
            ("PUT", "/v1/remarks/999", json!({ "settled": true }), 404),
            (
                "PUT",
                own.as_str(),
                json!({ "text": "x".repeat(5001) }),
                400,
            ),
            ("DELETE", "/v1/remark-texts/999", json!({}), 404),
        ] {
            let answer = send_json(&app, method, path, &body).await;
            assert_eq!(answer.status.as_u16(), status, "{method} {path} {body}");
        }

        // Its last text deleted, the remark goes, and the description is silent again
        for text in again[0]["texts"].as_array().expect("texts") {
            sent(
                &app,
                "DELETE",
                &format!("/v1/remark-texts/{}", text["id"]),
                json!({}),
            )
            .await;
        }

        assert_eq!(all(&app).await.len(), 0);
        assert_eq!(describe(&app).await.get("remarkRev"), None);
    });
}

#[test]
fn a_remark_goes_with_its_object_and_comes_back_with_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let judge = drawn(&app, "Judge").await;
        sent(
            &app,
            "POST",
            "/v1/remarks",
            json!({ "page": 1, "brick": judge, "text": "Who?" }),
        )
        .await;
        sent(
            &app,
            "POST",
            "/v1/remarks",
            json!({ "page": 1, "x": 5, "y": 6, "text": "Here" }),
        )
        .await;

        // A copy of it has none
        let copy = change(&app, json!({
            "changes": [{ "op": "create", "ref": "c", "brick": plain(500, 0) }], "links": { "c": judge },
        }))
        .await["ids"]["c"]
            .clone();
        let bricks: Vec<Value> = all(&app)
            .await
            .iter()
            .map(|one| one["brick"].clone())
            .collect();
        assert_eq!(bricks, [json!(judge), Value::Null]);
        assert_ne!(copy, json!(judge));

        let before = rev(&app).await;
        change(
            &app,
            json!({ "changes": [{ "op": "delete", "id": judge }] }),
        )
        .await;
        assert_eq!(all(&app).await.len(), 1);
        let gone = rev(&app).await;
        assert!(gone > before);

        // Made again by an undo, under another id
        let back = change(&app, json!({
            "changes": [{ "op": "create", "ref": "b", "brick": plain(0, 0) }], "links": { "b": judge },
        }))
        .await["ids"]["b"]
            .clone();
        assert_eq!(all(&app).await[0]["brick"], back);
        assert!(rev(&app).await > gone);
    });
}

#[test]
fn a_link_in_a_remark_says_what_it_leads_to_as_it_is_now() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let judge = drawn(&app, "Judge").await;
        let link = |text| {
            write_link(&TextLink {
                kind: LinkKind::Object,
                id: judge,
                url: "",
                gone: false,
                text,
            })
        };
        let body = json!({ "page": 1, "x": 0, "y": 0, "text": link("Judge") });
        sent(&app, "POST", "/v1/remarks", body).await;
        let before = rev(&app).await;
        let named = json!({ "op": "update", "id": judge, "fields": { "name": "The judge" } });
        change(&app, json!({ "changes": [named] })).await;
        assert_eq!(all(&app).await[0]["texts"][0]["text"], link("The judge"));
        assert!(rev(&app).await > before);
    });
}

#[test]
fn agents_list_answer_settle_and_pin_each_a_step_to_undo() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let judge = drawn(&app, "Judge").await;
        sent(
            &app,
            "POST",
            "/v1/remarks",
            json!({ "page": 1, "brick": judge, "text": "Who?" }),
        )
        .await;
        send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "read" })).await;
        let read = ok(&app, "list_remarks", json!({})).await;
        let one = &read["remarks"][0];
        assert_eq!(one["on"], json!({ "brick": judge, "name": "Judge" }));
        assert_eq!(one["thread"][0]["by"], "the person");
        let id = one["remark"].clone();

        // Read only, they only list
        for (tool, args) in [
            ("answer_remark", json!({ "remark": id, "text": "Me" })),
            ("settle_remark", json!({ "remark": id })),
            (
                "pin_remark",
                json!({ "page": 1, "brick": judge, "text": "a" }),
            ),
        ] {
            assert!(call(&app, tool, args).await.is_err(), "{tool}");
        }

        send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        let before = rev(&app).await;
        let answer =
            json!({ "remark": id, "text": format!("See @[object {judge}]"), "agent": "Claude" });
        ok(&app, "answer_remark", answer).await;
        assert!(rev(&app).await > before);
        let texts = all(&app).await[0]["texts"].clone();
        assert_eq!(texts[1]["author"], "Claude");
        let read = ok(&app, "list_remarks", json!({ "page": 1 })).await;
        assert_eq!(
            read["remarks"][0]["thread"][1]["text"],
            format!("See @[object {judge}: Judge]")
        );

        // The person neither edits nor deletes what an agent wrote
        let theirs = format!("/v1/remark-texts/{}", texts[1]["id"]);
        let refused = send_json(&app, "DELETE", &theirs, &json!({})).await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN);

        ok(&app, "settle_remark", json!({ "remark": id })).await;
        assert_eq!(
            ok(&app, "list_remarks", json!({})).await["remarks"],
            json!([])
        );
        let settled = ok(&app, "list_remarks", json!({ "settled": true })).await;
        assert_eq!(settled["remarks"][0]["settled"], true);
        let late = call(&app, "answer_remark", json!({ "remark": id, "text": "a" })).await;
        assert!(late.is_err());

        let pinned = ok(
            &app,
            "pin_remark",
            json!({ "page": 1, "x": 10, "y": 20, "text": "b" }),
        )
        .await;
        let read = ok(&app, "list_remarks", json!({})).await;
        assert_eq!(read["remarks"][0]["on"], json!({ "x": 10.0, "y": 20.0 }));
        assert_eq!(read["remarks"][0]["thread"][0]["by"], "Your agent");

        // One answered since is not taken away with its answer
        let thread = format!("/v1/remarks/{}/texts", pinned["remark"]);
        let said = sent(&app, "POST", &thread, json!({ "text": "c" })).await;
        let refused = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(refused.status, StatusCode::CONFLICT);
        let mine = format!("/v1/remark-texts/{}", said[1]["texts"][1]["id"]);
        sent(&app, "DELETE", &mine, json!({})).await;

        undo(&app).await;
        assert_eq!(all(&app).await.len(), 1);
        undo(&app).await;
        assert_eq!(all(&app).await[0]["settled"], false);
        undo(&app).await;
        assert_eq!(
            all(&app).await[0]["texts"].as_array().map(Vec::len),
            Some(1)
        );
    });
}

#[test]
fn a_page_is_told_at_once_of_an_agent_s_answer_and_let_go_as_the_server_stops() {
    use applied_server::site::{ServerOptions, start};
    use std::time::Duration;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let board = TempBoard::new();
    let path = board.path.clone();

    serve(&TempBoard::new(), async move |_| {
        let server = start(ServerOptions {
            db: path,
            port: 0,
            front: None,
            token: None,
            desktop: None,
        })
        .await
        .expect("a server");
        let ask = async |request: String| {
            let mut socket = tokio::net::TcpStream::connect(server.address)
                .await
                .expect("a connection");
            socket.write_all(request.as_bytes()).await.expect("sent");
            socket
        };
        let mut news = ask("GET /v1/remarks/news HTTP/1.1\r\nHost: a\r\n\r\n".into()).await;
        let mut read = async || {
            let mut bytes = [0u8; 1024];
            let count = tokio::time::timeout(Duration::from_secs(5), news.read(&mut bytes))
                .await
                .expect("in time")
                .expect("read");
            String::from_utf8_lossy(&bytes[..count]).into_owned()
        };
        assert!(read().await.contains("text/event-stream"));

        let body = r#"{"page":1,"x":1,"y":2,"text":"Who?"}"#;
        let _pinned = ask(format!(
            "POST /v1/remarks HTTP/1.1\r\nHost: a\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        ))
        .await;
        assert!(read().await.contains("data: changed"));

        // The page still listens: the server stops all the same
        tokio::time::timeout(Duration::from_secs(5), server.stop())
            .await
            .expect("stopped");
    });
}
