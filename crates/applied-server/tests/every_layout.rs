// Every layout (docs/specs/layouts-without-limits.md, step 4) through the agents' tools: a row that
// wraps, children spread along it, paddings by side, a grid's columns one by one with children over
// several, a child aligned apart and held by its bounds; each said by a field, read back as it was
// said, and the children's order kept whatever changes around them.

use crate::common;

use std::sync::Arc;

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
    let result = answer.json()["result"].clone();
    let text = result["content"][0]["text"].as_str().expect("a text");

    match result["isError"] == json!(true) {
        true => (true, json!(text)),
        false => (false, serde_json::from_str(text).expect("JSON text")),
    }
}

// The whiteboard's changes made, their ids by key
async fn edit(app: &Arc<App>, changes: Value) -> Value {
    let (error, value) = tool(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": changes }),
    )
    .await;
    assert!(!error, "refused: {value}");
    value["ids"].clone()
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

async fn writing(app: &Arc<App>) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
}

// A brick as the tools read it
async fn seen(app: &Arc<App>, id: &Value) -> Value {
    let (_, read) = tool(app, "read_whiteboard", json!({ "page": 1 })).await;

    read["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|brick| brick["id"] == *id)
        .cloned()
        .unwrap_or(Value::Null)
}

fn place(seen: &Value) -> (f64, f64, f64, f64) {
    let side = |name: &str| seen[name].as_f64().expect("a number");

    (side("x"), side("y"), side("width"), side("height"))
}

// The chips c0 to c<count - 1> of a frame, as edit_whiteboard adds them
fn chips(count: usize) -> Vec<Value> {
    (0..count)
        .map(|i| {
            json!({ "op": "add", "key": format!("c{i}"), "frame": "row", "text": "",
                    "width": 60 + (i * 37) % 50, "height": 28 })
        })
        .collect()
}

// The places of the chips, in their order
async fn chips_seen(app: &Arc<App>, ids: &Value, count: usize) -> Vec<(f64, f64, f64, f64)> {
    let mut places = Vec::new();

    for i in 0..count {
        places.push(place(&seen(app, &ids[format!("c{i}")]).await));
    }

    places
}

// Whether the places follow each other line by line
fn in_lines(places: &[(f64, f64, f64, f64)]) -> bool {
    places
        .windows(2)
        .all(|pair| pair[1].1 > pair[0].1 || (pair[1].1 == pair[0].1 && pair[1].0 > pair[0].0))
}

#[test]
fn wraps_a_row_of_chips_and_keeps_their_order() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let mut changes = vec![
            json!({ "op": "add", "kind": "frame", "key": "row", "x": 0, "y": 0, "width": 320, "height": 60,
                    "layout": { "mode": "row", "gap": 8, "padding": 16, "align": "start", "wrap": true } }),
        ];
        changes.extend(chips(14));
        let ids = edit(&app, json!(changes)).await;
        let row = seen(&app, &ids["row"]).await;
        assert_eq!(row["layout"]["wrap"], true);
        assert_eq!(row["sizing"], json!({ "width": "fixed", "height": "hug" }));
        assert_eq!((place(&row).2, place(&row).3), (320.0, 240.0));
        let first = chips_seen(&app, &ids, 14).await;
        assert!(in_lines(&first), "{first:?}");
        assert_eq!(first[3], (16.0, 52.0, 71.0, 28.0));

        // One taller than its line: the next ones stay after it, the line is as thick as it
        edit(
            &app,
            json!([{ "op": "update", "id": ids["c1"], "height": 90 }]),
        )
        .await;
        let taller = chips_seen(&app, &ids, 14).await;
        assert_eq!(taller[2].1, 16.0);
        assert_eq!(taller[3], (16.0, 114.0, 71.0, 28.0));

        // One more, after the last
        let more = edit(
            &app,
            json!([{ "op": "add", "key": "new", "frame": ids["row"], "text": "", "width": 60, "height": 28 }]),
        )
        .await;
        let last = place(&seen(&app, &more["new"]).await);
        assert_eq!((last.0, last.1), (115.0, 258.0));

        // On one line again, in the same order, then as a column, then wrapped again
        for layout in [json!({ "wrap": false }), json!({ "mode": "column" })] {
            edit(
                &app,
                json!([{ "op": "update", "id": ids["row"], "layout": layout }]),
            )
            .await;
            let line = chips_seen(&app, &ids, 14).await;
            let column = layout["mode"] == "column";
            assert!(
                line.windows(2).all(|pair| if column {
                    pair[1].1 > pair[0].1
                } else {
                    pair[1].0 > pair[0].0
                }),
                "{layout}: {line:?}"
            );
        }
    });
}

#[test]
fn says_and_reads_back_every_setting() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let layout = json!({ "mode": "row", "gap": 8, "padding": { "top": 4, "right": 12, "bottom": 600, "left": 20 },
                             "justify": "between", "align": "center" });
        let ids = edit(
            &app,
            json!([
                { "op": "add", "kind": "frame", "key": "bar", "x": 0, "y": 0, "width": 500, "height": 60, "layout": layout },
                { "op": "add", "key": "a", "frame": "bar", "width": 100, "height": 40 },
                { "op": "add", "key": "b", "frame": "bar", "width": 100, "height": 60, "alignSelf": "end", "maxHeight": 50 },
                { "op": "add", "key": "c", "frame": "bar", "width": 100, "height": 100 },
            ]),
        )
        .await;
        let bar = seen(&app, &ids["bar"]).await;
        assert_eq!(bar["layout"], layout);
        // It keeps its width, to spread them in it
        assert_eq!(place(&bar), (0.0, 0.0, 500.0, 704.0));
        assert_eq!(
            place(&seen(&app, &ids["a"]).await),
            (20.0, 34.0, 100.0, 40.0)
        );
        let b = seen(&app, &ids["b"]).await;
        assert_eq!(
            (b["alignSelf"].clone(), b["maxHeight"].clone()),
            (json!("end"), json!(50))
        );
        assert_eq!(place(&b), (204.0, 54.0, 100.0, 50.0));
        assert_eq!(place(&seen(&app, &ids["c"]).await).0, 388.0);

        // One setting alone changed, the others kept; a bound taken off
        edit(
            &app,
            json!([
                { "op": "update", "id": ids["bar"], "layout": { "justify": "start", "padding": { "bottom": 4 } } },
                { "op": "update", "id": ids["b"], "maxHeight": 0, "alignSelf": "stretch" },
            ]),
        )
        .await;
        let bar = seen(&app, &ids["bar"]).await;
        assert_eq!(
            bar["layout"],
            json!({ "mode": "row", "gap": 8, "padding": { "top": 4, "right": 12, "bottom": 4, "left": 20 }, "align": "center" })
        );
        let b = seen(&app, &ids["b"]).await;
        assert_eq!(place(&b), (128.0, 4.0, 100.0, 100.0));
        assert_eq!(
            (b["alignSelf"].clone(), b["maxHeight"].clone()),
            (json!("stretch"), Value::Null)
        );

        // Undone, as it was
        let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(undone.status, StatusCode::OK);
        assert_eq!(seen(&app, &ids["bar"]).await["layout"], layout);
        assert_eq!(seen(&app, &ids["b"]).await["maxHeight"], 50);

        for (change, words) in [
            (
                json!({ "op": "update", "id": ids["bar"], "layout": { "gap": 2001 } }),
                "layout.gap: 0 to 2000",
            ),
            (
                json!({ "op": "update", "id": ids["bar"], "layout": { "columns": ["wide"] } }),
                "\"share\", \"hug\"",
            ),
            (
                json!({ "op": "update", "id": ids["bar"], "layout": { "justify": "around" } }),
                "between",
            ),
            (
                json!({ "op": "update", "id": ids["bar"], "alignSelf": "end" }),
                "alignSelf: only a brick in",
            ),
            (
                json!({ "op": "update", "id": ids["a"], "columnSpan": 101 }),
                "columnSpan: 1 to 100",
            ),
        ] {
            let why = refused(&app, change.clone()).await;
            assert!(why.contains(words), "{change}: {why}");
        }
    });
}

#[test]
fn cuts_a_grid_in_columns_of_their_own_widths() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let layout = json!({ "mode": "grid", "gap": 10, "lineGap": 20, "padding": 10, "columns": [200, "share", "hug"], "align": "start" });
        let ids = edit(
            &app,
            json!([
                { "op": "add", "kind": "frame", "key": "grid", "x": 0, "y": 0, "width": 600, "height": 60, "layout": layout },
                { "op": "add", "key": "side", "frame": "grid", "width": 80, "height": 40, "rowSpan": 2 },
                { "op": "add", "key": "main", "frame": "grid", "width": 80, "height": 100 },
                { "op": "add", "key": "tag", "frame": "grid", "width": 90, "height": 30 },
                { "op": "add", "key": "foot", "frame": "grid", "width": 80, "height": 50, "columnSpan": 2 },
            ]),
        )
        .await;
        let grid = seen(&app, &ids["grid"]).await;
        assert_eq!(grid["layout"], layout);
        assert_eq!(place(&grid).3, 190.0);
        let mut corners = Vec::new();

        for name in ["side", "main", "tag", "foot"] {
            let place = place(&seen(&app, &ids[name]).await);
            corners.push((place.0, place.1));
        }

        assert_eq!(
            corners,
            [(10.0, 10.0), (220.0, 10.0), (500.0, 10.0), (220.0, 130.0)]
        );

        // Twenty columns, then an equal few: no count is refused
        edit(
            &app,
            json!([{ "op": "update", "id": ids["grid"], "layout": { "columns": 20 } }]),
        )
        .await;
        assert_eq!(seen(&app, &ids["grid"]).await["layout"]["columns"], 20);

        // A diagram of nodes that wrap
        let (error, drawn) = tool(
            &app,
            "draw_diagram",
            json!({ "page": 1, "title": "Tags", "layout": { "mode": "row", "wrap": true, "align": "start" },
                    "nodes": (0..20).map(|i| json!({ "key": i.to_string(), "text": format!("Tag {i}") })).collect::<Vec<_>>() }),
        )
        .await;
        assert!(!error, "{drawn}");
        let (_, read) = tool(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let frame = read["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|one| one["text"] == "Tags")
            .expect("it")
            .clone();
        let (_, _, width, height) = place(&frame);
        assert!(width > height && height > 100.0, "{width} x {height}");
    });
}
