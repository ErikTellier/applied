// The small tables of a whiteboard through the agents' tools (docs/specs/one-simple-app.md, items 21 and 22): added,
// read back under the same names, changed by rows, columns and cells, and refused past their limits.

use crate::common;

use std::sync::Arc;

use applied_contracts::grid::GRID_MARK;
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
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

// The whiteboard's changes made, their ids by key
async fn edit(app: &Arc<App>, changes: Value) -> Value {
    ok(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": changes }),
    )
    .await["ids"]
        .clone()
}

// One change that must be refused: why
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

async fn read(app: &Arc<App>) -> Value {
    ok(app, "read_whiteboard", json!({ "page": 1 })).await
}

async fn writing(app: &Arc<App>) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
}

// The one table of the page
async fn table(app: &Arc<App>) -> Value {
    read(app).await["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|brick| brick["kind"] == json!("table"))
        .expect("a table")
        .clone()
}

#[test]
fn an_agent_adds_reads_and_changes_a_table() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let ids = edit(
        &app,
        json!([{ "op": "add", "key": "costs", "kind": "table", "x": 40, "y": 60, "height": 500, "name": "Costs",
                 "rows": [["Part", "Price"], ["4 motors", "96 €"], ["Camera", 410]],
                 "columns": [{ "width": 200 }, { "align": "center" }],
                 "cells": [{ "row": 2, "column": 1, "fill": "yellow" }] }]),
    )
    .await;
        let made = table(&app).await;
        assert_eq!(made["id"], ids["costs"]);
        assert_eq!(
            made["rows"],
            json!([["Part", "Price"], ["4 motors", "96 €"], ["Camera", "410"]])
        );
        assert_eq!(
            made["columns"],
            json!([{ "width": 200, "align": "auto" }, { "width": 140, "align": "center" }])
        );
        assert_eq!(
            made["cells"],
            json!([{ "row": 2, "column": 1, "fill": "yellow" }])
        );
        assert_eq!(
            (&made["width"], &made["height"]),
            (&json!(340), &json!(105))
        );
        assert!(made.get("text").is_none());

        // One cell, then a row more, its fills kept where they were; as tall as its rows
        let id = &made["id"];
        edit(
        &app,
        json!([{ "op": "update", "id": id, "cells": [{ "row": 1, "column": 1, "text": "98\n€" }] }]),
    )
    .await;
        assert_eq!(table(&app).await["rows"][1], json!(["4 motors", "98 €"]));
        edit(
            &app,
            json!([{ "op": "update", "id": id,
                 "rows": [["Part", "Price", "From"], ["Motors", 1], ["Camera", 2], ["All", 3]] }]),
        )
        .await;
        let more = table(&app).await;
        assert_eq!(more["rows"][3], json!(["All", "3", ""]));
        assert_eq!(more["cells"], made["cells"]);
        assert_eq!(
            (&more["width"], &more["height"]),
            (&json!(480), &json!(140))
        );

        // Its text's size is its rows' height too, and a height given is not
        edit(
            &app,
            json!([{ "op": "update", "id": id, "textSize": 20, "height": 900 }]),
        )
        .await;
        let taller = table(&app).await;
        let height = taller["height"].as_f64().expect("a height");
        assert!((160.0..200.0).contains(&height), "{height}");
    });
}

#[test]
fn refuses_what_a_table_cannot_be() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let wide: Vec<&str> = vec!["x"; 51];

        for (given, why) in [
            (json!({ "kind": "table", "text": "a" }), "text: a table's"),
            (json!({ "kind": "table", "rows": [] }), "rows: 1 to 500"),
            (json!({ "kind": "table", "rows": [wide] }), "rows: 1 to 50"),
            (json!({ "kind": "table", "rows": ["a"] }), "rows[0]: a list"),
            (
                json!({ "kind": "table", "columns": [{ "width": 3 }] }),
                "columns[0].width: 24 to 2000",
            ),
            (
                json!({ "kind": "table", "cells": [{ "row": 3, "column": 0 }] }),
                "cells[0].row: a whole number from 0 to 2",
            ),
            (json!({ "rows": [["a"]] }), "rows: only for kind table"),
            (
                json!({ "text": format!("{GRID_MARK}100\nPart") }),
                "a grid's text is its cells",
            ),
        ] {
            let mut change = given;
            change["op"] = json!("add");
            let said = refused(&app, change).await;
            assert!(said.contains(why), "{said}");
        }
    });
}
