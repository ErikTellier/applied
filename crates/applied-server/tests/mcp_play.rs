// The agents' share of playing the screens (docs/specs/variables-and-prefabs.md, item 50), driven
// through /mcp as a client would: a frame that scrolls, from where, a header that stays and a
// sticky title, links to frames added in the same call, all read back by read_whiteboard and by
// /v1/play; the refusals that name the field; a diagram's nodes linked to each other.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, get, request, send_json, serve};
use serde_json::{Value, json};

async fn tool(app: &Arc<App>, name: &str, arguments: Value) -> (bool, Value) {
    let token = format!("Bearer {}", app.agents.token());
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                          "params": { "name": name, "arguments": arguments } });
    let answer = request(
        app,
        "POST",
        "/mcp",
        &[
            ("content-type", "application/json"),
            ("authorization", token.as_str()),
        ],
        serde_json::to_vec(&message).expect("JSON"),
    )
    .await;
    assert_eq!(answer.status, StatusCode::OK, "{name} answered");
    let result = answer.json()["result"].clone();
    let text = result["content"][0]["text"].as_str().expect("a text");
    let error = result["isError"] == json!(true);

    (
        error,
        if error {
            json!(text)
        } else {
            serde_json::from_str(text).expect("JSON text")
        },
    )
}

async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

async fn edit(app: &Arc<App>, changes: Value) -> Value {
    ok(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": changes }),
    )
    .await["ids"]
        .clone()
}

async fn refused(app: &Arc<App>, change: Value) -> String {
    let (error, value) = tool(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": [change] }),
    )
    .await;
    assert!(error, "not refused: {change} gave {value}");
    value.as_str().expect("a message").to_owned()
}

async fn seen(app: &Arc<App>, id: &Value) -> Value {
    ok(app, "read_whiteboard", json!({ "page": 1 })).await["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|one| one["id"] == *id)
        .expect("one by that id")
        .clone()
}

#[test]
fn agents_make_screens_that_scroll_and_link() {
    serve(&TempBoard::new(), async |app| {
        let answer = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(answer.status, StatusCode::OK);

        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "home", "kind": "frame", "x": 0, "y": 0, "width": 390, "height": 800,
                  "scroll": { "direction": "vertical", "startY": 120 } },
                { "op": "add", "key": "header", "frame": "home", "x": 0, "y": 0, "width": 390, "height": 60,
                  "fixed": true },
                { "op": "add", "key": "title", "frame": "home", "x": 0, "y": 200, "width": 390, "height": 40,
                  "fixed": "sticky" },
                { "op": "add", "key": "dates", "kind": "frame", "x": 600, "y": 0, "width": 390, "height": 800 },
                { "op": "add", "key": "book", "frame": "home", "x": 40, "y": 700, "width": 120, "height": 40,
                  "text": "Book",
                  "link": { "press": { "action": "screen", "target": "dates", "transition": "left" },
                            "hover": { "action": "overlay", "target": "dates", "duration": 300 } } },
            ]),
        )
        .await;

        let home = seen(&app, &ids["home"]).await;
        assert_eq!(
            home["scroll"],
            json!({ "direction": "vertical", "startY": 120 })
        );
        assert_eq!(home["clip"], json!(true), "a frame that scrolls clips");
        assert_eq!(seen(&app, &ids["header"]).await["fixed"], json!(true));
        assert_eq!(seen(&app, &ids["title"]).await["fixed"], json!("sticky"));
        assert_eq!(
            seen(&app, &ids["book"]).await["link"],
            json!({
                "press": { "action": "screen", "target": ids["dates"], "transition": "left" },
                "hover": { "action": "overlay", "target": ids["dates"], "duration": 300 },
            })
        );

        let play = get(&app, "/v1/play", &[]).await.json();
        assert_eq!(play["links"].as_array().map(Vec::len), Some(2));

        // Changed and taken back by an update
        edit(
            &app,
            json!([
                { "op": "update", "id": ids["home"], "scroll": "none" },
                { "op": "update", "id": ids["header"], "fixed": false },
                { "op": "update", "id": ids["book"], "link": { "hover": null } },
            ]),
        )
        .await;
        assert!(seen(&app, &ids["home"]).await.get("scroll").is_none());
        assert!(seen(&app, &ids["header"]).await.get("fixed").is_none());
        assert_eq!(
            seen(&app, &ids["book"]).await["link"],
            json!({ "press": { "action": "screen", "target": ids["dates"], "transition": "left" } })
        );

        // The refusals name the field
        for (change, field) in [
            (
                json!({ "op": "add", "x": 0, "y": 0, "scroll": "vertical" }),
                "scroll",
            ),
            (
                json!({ "op": "add", "kind": "frame", "x": 0, "y": 0, "scroll": "sideways" }),
                "scroll",
            ),
            (
                json!({ "op": "add", "x": 0, "y": 0, "fixed": "maybe" }),
                "fixed",
            ),
            (
                json!({ "op": "add", "x": 0, "y": 0, "link": { "press": { "action": "fly" } } }),
                "link.press",
            ),
            (
                json!({ "op": "add", "x": 0, "y": 0, "link": { "press": { "action": "screen", "target": "nowhere" } } }),
                "link.press.target",
            ),
            (
                json!({ "op": "add", "x": 0, "y": 0, "link": { "press": { "action": "screen", "target": ids["book"] } } }),
                "no frame",
            ),
        ] {
            let message = refused(&app, change.clone()).await;
            assert!(message.contains(field), "{change}: {message}");
        }

        // A diagram's nodes linked to each other
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({ "page": 1, "x": 0, "y": 2000, "layout": "none", "scroll": "both", "nodes": [
                { "key": "a", "text": "A", "link": { "press": { "action": "back" } } },
                { "key": "b", "text": "B", "fixed": true },
            ] }),
        )
        .await;
        let a = drawn["nodes"]["a"].clone();
        assert_eq!(
            seen(&app, &a).await["link"],
            json!({ "press": { "action": "back" } })
        );
        assert_eq!(seen(&app, &drawn["frame"]).await["scroll"], json!("both"));
    });
}
