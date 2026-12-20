// The agents' share of prefabs (docs/specs/variables-and-prefabs.md, items 48 and 49), driven
// through /mcp as a client would: a kit made with make_prefab and listed with list_prefabs, copies
// placed by edit_whiteboard and draw_diagram with their texts, hidden bricks and variant, a change
// of the original carried to them, and read_whiteboard giving a copy as one object unless opened.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use serde_json::{Value, json};

// A tool called with the agents' token: whether it answered an error, and its value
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
    let text = result["content"][0]["text"]
        .as_str()
        .expect("a text")
        .to_owned();
    let error = result["isError"] == json!(true);

    (
        error,
        if error {
            json!(text)
        } else {
            serde_json::from_str(&text).expect("JSON text")
        },
    )
}

// A tool that must succeed: its value
async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

// The bricks read_whiteboard gives
fn bricks(read: &Value) -> &Vec<Value> {
    read["bricks"].as_array().expect("bricks")
}

// A brick read, by id
fn brick<'a>(read: &'a Value, id: &Value) -> &'a Value {
    bricks(read)
        .iter()
        .find(|brick| brick["id"] == *id)
        .expect("the brick")
}

// A page with a button drawn: a frame "Button" holding a label "Label" and a badge "Badge"
async fn kit(app: &Arc<App>) -> (i64, i64) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
    let page = ok(app, "create_page", json!({ "title": "Kit" })).await["page"]
        .as_i64()
        .expect("a page");
    let drawn = ok(
        app,
        "edit_whiteboard",
        json!({ "page": page, "changes": [
            { "op": "add", "key": "button", "kind": "frame", "text": "Button", "x": 0, "y": 0, "width": 200, "height": 80 },
            { "op": "add", "key": "label", "frame": "button", "text": "Save", "name": "Label", "x": 10, "y": 10, "width": 120, "height": 40 },
            { "op": "add", "key": "badge", "frame": "button", "text": "3", "name": "Badge", "x": 150, "y": 10, "width": 30, "height": 30 },
        ] }),
    )
    .await;
    let frame = drawn["ids"]["button"].as_i64().expect("the frame");

    (page, frame)
}

#[test]
fn an_agent_makes_a_kit_then_places_copies_with_their_texts_and_hidden_bricks() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (page, frame) = kit(&app).await;
        let made = ok(
            &app,
            "make_prefab",
            json!({ "page": page, "ids": [frame], "name": "Button", "group": "Forms" }),
        )
        .await;
        assert_eq!(made["original"], json!(frame));
        assert_eq!(made["prefab"]["name"], json!("Button"));

        let listed = ok(&app, "list_prefabs", json!({})).await;
        assert_eq!(listed["prefabs"][0]["name"], json!("Button"));
        assert_eq!(listed["prefabs"][0]["group"], json!("Forms"));

        // Two copies: one given its own text, one with its badge hidden
        let placed = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": page, "changes": [
                { "op": "add", "key": "send", "prefab": "Button", "x": 0, "y": 200, "texts": { "Label": "Send" } },
                { "op": "add", "key": "quiet", "prefab": "button", "x": 300, "y": 200, "hidden": ["Badge"] },
            ] }),
        )
        .await;
        let send = placed["ids"]["send"].clone();
        let quiet = placed["ids"]["quiet"].clone();

        // Read as one object each, with what it changed
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(brick(&read, &send)["copy"]["prefab"], json!("Button"));
        assert_eq!(brick(&read, &send)["copy"]["texts"]["Label"], json!("Send"));
        assert_eq!(brick(&read, &quiet)["copy"]["hidden"]["Badge"], json!(true));
        // The original's three bricks, and the two copies' frames alone
        assert_eq!(bricks(&read).len(), 5, "{read}");

        // Opened, a copy shows its bricks
        let opened = ok(
            &app,
            "read_whiteboard",
            json!({ "page": page, "open": [send.clone()] }),
        )
        .await;
        assert_eq!(bricks(&opened).len(), 7);
        assert!(
            bricks(&opened)
                .iter()
                .any(|brick| brick["text"] == json!("Send") && brick["frame"] == send)
        );

        // The original's label made bold-coloured: both copies follow, the first keeps its text
        let label = bricks(&read)
            .iter()
            .find(|brick| brick["name"] == json!("Label") && brick["frame"] == json!(frame))
            .expect("the original's label")["id"]
            .clone();
        ok(
            &app,
            "edit_whiteboard",
            json!({ "page": page, "changes": [
                { "op": "update", "id": label, "text": "Save now", "fill": "blue" },
            ] }),
        )
        .await;
        let after = ok(
            &app,
            "read_whiteboard",
            json!({ "page": page, "open": true }),
        )
        .await;
        let labels: Vec<&Value> = bricks(&after)
            .iter()
            .filter(|brick| brick["name"] == json!("Label"))
            .collect();
        assert_eq!(labels.len(), 3);
        assert!(
            labels.iter().all(|brick| brick["fill"] == json!("blue")),
            "{after}"
        );
        assert!(labels.iter().any(|brick| brick["text"] == json!("Send")));
        assert_eq!(
            labels
                .iter()
                .filter(|brick| brick["text"] == json!("Save now"))
                .count(),
            2
        );
    });
}

#[test]
fn a_diagram_places_copies_as_its_nodes_and_an_unknown_prefab_is_refused() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (page, frame) = kit(&app).await;
        ok(
            &app,
            "make_prefab",
            json!({ "page": page, "ids": [frame], "name": "Card" }),
        )
        .await;

        let drawn = ok(
            &app,
            "draw_diagram",
            json!({ "page": page, "layout": "row", "x": 0, "y": 400,
                    "nodes": [
                        { "key": "a", "prefab": "Card", "texts": { "Label": "One" } },
                        { "key": "b", "prefab": "Card", "texts": { "Label": "Two" } },
                    ],
                    "edges": [{ "from": "a", "to": "b" }] }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let copies: Vec<&Value> = bricks(&read)
            .iter()
            .filter(|brick| brick["copy"]["prefab"] == json!("Card"))
            .collect();
        assert_eq!(copies.len(), 2, "{drawn} {read}");

        let (refused, message) = tool(
            &app,
            "edit_whiteboard",
            json!({ "page": page, "changes": [{ "op": "add", "prefab": "Nothing" }] }),
        )
        .await;
        assert!(refused);
        assert!(
            message
                .as_str()
                .is_some_and(|text| text.contains("list_prefabs"))
        );
    });
}

// A copy named when it is placed: the name is its frame's title, as a frame's always is
#[test]
fn names_a_copy_when_it_places_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (page, frame) = kit(&app).await;
        ok(
            &app,
            "make_prefab",
            json!({ "page": page, "ids": [frame], "name": "Button" }),
        )
        .await;
        let placed = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": page, "changes": [
                { "op": "add", "key": "copy", "prefab": "Button", "name": "Send", "x": 400, "y": 0 },
            ] }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(brick(&read, &placed["ids"]["copy"])["text"], json!("Send"));
    });
}
