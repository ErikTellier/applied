// The real containers (docs/specs/layouts-without-limits.md, step 2) in the server: a board made
// before given its frames' contents once, a copy kept beside it; the changes' checks; and the
// agents' tools, which put a brick in its frame as a person's gestures do, keep a child over its
// frame, take one out of a layout (position: "absolute") and answer fast.

use crate::common;

use std::sync::Arc;

use applied_server::db::{MIGRATIONS, migrate_with};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use rusqlite::Connection;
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

// A brick's frame and order, as stored
fn stored(connection: &Connection, id: &Value) -> (Option<i64>, i64) {
    connection
        .query_row(
            "SELECT parent, ord FROM brick WHERE id = ?1",
            [id.as_i64().expect("an id")],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("a brick")
}

fn place(seen: &Value) -> (f64, f64, f64, f64) {
    let side = |name: &str| seen[name].as_f64().expect("a number");

    (side("x"), side("y"), side("width"), side("height"))
}

#[test]
fn gives_a_board_of_before_its_frames_contents_once_and_keeps_a_copy() {
    let board = TempBoard::new();
    let before = MIGRATIONS
        .iter()
        .position(|(name, _)| *name == "20270122000000_containers.sql")
        .expect("the migration");

    {
        let mut connection = board.connect();
        migrate_with(&mut connection, &MIGRATIONS[..before]).expect("migrated before");
        connection
            .execute(
                "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y) VALUES (1, 1, 5, 0, 0, 1020, 1000)",
                [],
            )
            .expect("a board");

        // A box under a frame drawn after it, a second frame in the first, a box in it, and one half
        // out: (x, y, side, shape 5 a frame, order)
        for (x, y, side, shape, order) in [
            (100, 100, 40, 0, 10),
            (0, 0, 1000, 5, 20),
            (500, 500, 300, 5, 30),
            (600, 600, 40, 0, 40),
            (980, 100, 40, 0, 50),
        ] {
            connection
                .execute(
                    "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, ord, cell_x, cell_y)
                     VALUES (?1, ?2, ?3, ?3, 0, 1, 0, '', 1, ?4, ?5, 0, 0)",
                    [x, y, side, shape, order],
                )
                .expect("a brick");
        }
    }

    let copy = board.path.with_extension("before-containers.sqlite");
    serve(&board, async |_| {});
    let connection = board.connect();
    let read = || -> Vec<(Option<i64>, i64)> {
        (1..=5).map(|id| stored(&connection, &json!(id))).collect()
    };
    let held = [
        (Some(2), 10),
        (None, 8),
        (Some(2), 9),
        (Some(3), 40),
        (None, 50),
    ];
    assert_eq!(read(), held);

    // The copy is the board as it was
    let kept = Connection::open(&copy).expect("the copy");
    let orders: Vec<i64> = kept
        .prepare("SELECT ord FROM brick ORDER BY id")
        .expect("prepare")
        .query_map([], |row| row.get(0))
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("orders");
    assert_eq!(orders, [10, 20, 30, 40, 50]);
    assert!(kept.prepare("SELECT parent FROM brick").is_err());

    // Once: a brick taken out since stays out
    connection
        .execute("UPDATE brick SET parent = NULL WHERE id = 1", [])
        .expect("taken out");
    serve(&board, async |_| {});
    assert_eq!(read()[0], (None, 10));
    drop(kept);
    std::fs::remove_file(copy).expect("removed");
}

#[test]
fn refuses_a_brick_in_itself_or_in_what_is_no_frame() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let ids = edit(
            &app,
            json!([
                { "op": "add", "kind": "frame", "key": "out", "x": 0, "y": 0, "width": 600, "height": 600 },
                { "op": "add", "kind": "frame", "key": "in", "x": 100, "y": 100, "width": 300, "height": 300 },
                { "op": "add", "key": "box", "text": "Box", "x": 150, "y": 150 },
            ]),
        )
        .await;
        let version: i64 = board
            .connect()
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a board");
        let save = async |id: &Value, parent: &Value| {
            let path = format!("/v1/board/{version}/changes");
            let body = json!({ "changes": [
                { "op": "update", "id": id, "fields": { "parent": parent } },
            ] });

            send_json(&app, "POST", &path, &body).await.status
        };

        assert_eq!(save(&ids["out"], &ids["in"]).await, StatusCode::BAD_REQUEST);
        assert_eq!(
            save(&ids["out"], &ids["out"]).await,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(save(&ids["in"], &ids["box"]).await, StatusCode::BAD_REQUEST);
        assert_eq!(save(&ids["box"], &ids["out"]).await, StatusCode::OK);
        assert_eq!(save(&ids["box"], &Value::Null).await, StatusCode::OK);
        assert_eq!(stored(&board.connect(), &ids["box"]).0, None);

        // A frame gone is none
        assert_eq!(save(&ids["box"], &json!(999)).await, StatusCode::OK);
        assert_eq!(seen(&app, &ids["box"]).await["frame"], Value::Null);
    });
}

#[test]
fn puts_what_an_agent_adds_and_moves_in_its_frame_under_and_over() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let first = edit(
            &app,
            json!([
                { "op": "add", "key": "a", "text": "A", "x": 100, "y": 100, "width": 100, "height": 40 },
                { "op": "add", "key": "far", "text": "Far", "x": 3000, "y": 100, "width": 100, "height": 40 },
            ]),
        )
        .await;
        // A frame drawn around A goes under it, and takes it
        let frame = edit(
            &app,
            json!([{ "op": "add", "kind": "frame", "key": "f", "x": 0, "y": 0, "width": 600, "height": 400 }]),
        )
        .await["f"]
            .clone();
        let connection = board.connect();
        let id = frame.as_i64();
        let order = |brick: &Value| stored(&connection, brick).1;
        assert_eq!(stored(&connection, &first["a"]).0, id);
        assert!(order(&frame) < order(&first["a"]));

        // One half out is not in it; an older brick moved in goes over it
        let half = edit(
            &app,
            json!([
                { "op": "add", "key": "half", "x": 560, "y": 200, "width": 100, "height": 40 },
                { "op": "update", "id": first["far"], "x": 300, "y": 300 },
            ]),
        )
        .await["half"]
            .clone();
        assert_eq!(stored(&connection, &half).0, None);
        assert_eq!(stored(&connection, &first["far"]).0, id);
        assert!(order(&first["far"]) > order(&frame));

        // Moved until it overflows, it stays its frame's; moved out, it leaves it
        for (x, held) in [(560, id), (700, None)] {
            edit(
                &app,
                json!([{ "op": "update", "id": first["far"], "x": x }]),
            )
            .await;
            assert_eq!(stored(&connection, &first["far"]).0, held);
        }

        // The frame moved takes what it holds, but what is placed in the same call
        let (x, y, _, _) = place(&seen(&app, &first["a"]).await);
        edit(
            &app,
            json!([{ "op": "update", "id": frame, "x": 1000, "y": 50 }]),
        )
        .await;
        let (moved_x, moved_y, _, _) = place(&seen(&app, &first["a"]).await);
        assert_eq!((moved_x, moved_y), (x + 1000.0, y + 50.0));
        edit(
            &app,
            json!([
                { "op": "update", "id": first["a"], "x": 2100, "y": 100 },
                { "op": "update", "id": frame, "x": 2000, "y": 0 },
            ]),
        )
        .await;
        assert_eq!(place(&seen(&app, &first["a"]).await).0, 2100.0);
        assert_eq!(stored(&connection, &first["a"]).0, id);

        // Read by its frame, wherever it lies
        let (_, read) = tool(
            &app,
            "read_whiteboard",
            json!({ "page": 1, "frame": frame }),
        )
        .await;
        assert_eq!(read["total"], json!(1));
        assert_eq!(read["bricks"][0]["frame"], frame);

        // The frame deleted, A stays, in none; undone, it is in a frame again
        edit(&app, json!([{ "op": "delete", "id": frame }])).await;
        assert_eq!(stored(&connection, &first["a"]).0, None);
        let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(undone.status, StatusCode::OK);
        let again = stored(&connection, &first["a"]).0.expect("a frame");
        assert_ne!(Some(again), id);
        assert_eq!(place(&seen(&app, &json!(again)).await).0, 2000.0);
    });
}

#[test]
fn takes_a_brick_out_of_a_layout_and_back() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let ids = edit(
            &app,
            json!([
                { "op": "add", "kind": "frame", "key": "screen", "x": 100, "y": 100, "width": 400, "height": 300,
                  "layout": { "mode": "column", "gap": 10, "padding": 20 } },
                { "op": "add", "key": "one", "frame": "screen", "width": 200, "height": 100 },
                { "op": "add", "key": "two", "frame": "screen", "width": 200, "height": 100 },
                { "op": "add", "key": "bar", "frame": "screen", "position": "absolute", "x": 50, "y": 180,
                  "width": 500, "height": 40 },
            ]),
        )
        .await;
        let screen = place(&seen(&app, &ids["screen"]).await);
        let bar = seen(&app, &ids["bar"]).await;
        assert_eq!(bar["position"], "absolute");
        assert_eq!(bar["frame"], ids["screen"]);
        assert_eq!(place(&bar), (50.0, 180.0, 500.0, 40.0));
        assert_eq!(seen(&app, &ids["one"]).await["position"], Value::Null);

        // It follows its frame, and the layout does not see it
        edit(
            &app,
            json!([{ "op": "update", "id": ids["screen"], "x": 900, "y": 0 }]),
        )
        .await;
        assert_eq!(place(&seen(&app, &ids["bar"]).await), place(&bar));
        assert_eq!(place(&seen(&app, &ids["screen"]).await).3, screen.3);

        // Moved from the frame's corner; a side that filled is then fixed
        edit(
            &app,
            json!([{ "op": "update", "id": ids["bar"], "x": 0, "y": -20 }]),
        )
        .await;
        assert_eq!(place(&seen(&app, &ids["bar"]).await).1, -20.0);

        // Back in the layout it takes a place, and the frame grows
        edit(
            &app,
            json!([{ "op": "update", "id": ids["bar"], "position": "auto" }]),
        )
        .await;
        let back = seen(&app, &ids["bar"]).await;
        assert_eq!(back["position"], Value::Null);
        assert_eq!(back["frame"], ids["screen"]);
        assert!(place(&seen(&app, &ids["screen"]).await).3 > screen.3);

        // The first taken out: the others close up, and it has not moved
        let (one, two) = (seen(&app, &ids["one"]).await, seen(&app, &ids["two"]).await);
        edit(
            &app,
            json!([{ "op": "update", "id": ids["one"], "position": "absolute" }]),
        )
        .await;
        let out = seen(&app, &ids["one"]).await;
        let corner = place(&seen(&app, &ids["screen"]).await);
        assert_eq!(place(&out).0 + corner.0, place(&one).0);
        assert_eq!(place(&out).1 + corner.1, place(&one).1);
        assert!(place(&seen(&app, &ids["two"]).await).1 < place(&two).1);

        let why = refused(
            &app,
            json!({ "op": "add", "x": 0, "y": 0, "position": "absolute" }),
        )
        .await;
        assert!(
            why.contains("position: only a brick in a frame with a layout"),
            "{why}"
        );
        let why = refused(
            &app,
            json!({ "op": "update", "id": ids["one"], "position": "fixed" }),
        )
        .await;
        assert!(why.contains("not auto or absolute"), "{why}");
        let why = refused(
            &app,
            json!({ "op": "update", "id": ids["screen"], "frame": ids["screen"] }),
        )
        .await;
        assert!(why.contains("not in itself"), "{why}");
    });
}

#[test]
fn lets_a_layout_past_the_largest_side_go_on_past_its_frame() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let mut changes = vec![json!({ "op": "add", "kind": "frame", "key": "long",
            "layout": { "mode": "row", "gap": 0, "padding": 0 } })];
        changes.extend((0..5).map(|i| {
            json!({ "op": "add", "key": format!("b{i}"), "frame": "long", "width": 8000, "height": 100 })
        }));
        let (error, answer) = tool(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": changes }),
        )
        .await;
        assert!(!error, "{answer}");
        let long = &answer["ids"]["long"];
        assert_eq!(answer["stopped"], json!([long]));
        assert!(answer["note"].as_str().expect("a note").contains("32000"));
        assert_eq!(place(&seen(&app, long).await).2, 32000.0);
        let last = seen(&app, &answer["ids"]["b4"]).await;
        assert_eq!(last["frame"], *long);
        assert!(place(&last).0 + place(&last).2 > 39000.0, "{last}");
    });
}

#[test]
fn judges_no_place_by_a_frame_its_layout_has_yet_to_place() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        // A row added in a list waits under it, as large as a new frame, until the list places it:
        // what is put there in the same call is not its own, nor is what was there
        let before = edit(
            &app,
            json!([{ "op": "add", "key": "old", "x": 200, "y": 230, "width": 60, "height": 40 }]),
        )
        .await;
        let ids = edit(
            &app,
            json!([
                { "op": "add", "kind": "frame", "key": "screen", "x": 0, "y": 0, "width": 900,
                  "height": 900 },
                { "op": "add", "kind": "frame", "key": "list", "frame": "screen", "x": 20, "y": 20,
                  "width": 300, "height": 120, "layout": { "mode": "column", "gap": 8, "padding": 8 },
                  "sizing": { "width": "fixed", "height": "fixed" } },
                { "op": "add", "kind": "frame", "key": "row", "frame": "list",
                  "layout": { "mode": "row", "gap": 4, "padding": 4 } },
                { "op": "add", "kind": "frame", "key": "cell", "frame": "row",
                  "layout": { "mode": "row", "gap": 4, "padding": 4 } },
                { "op": "add", "key": "word", "frame": "cell", "width": 40, "height": 20 },
                { "op": "add", "key": "free", "x": 60, "y": 180, "width": 60, "height": 40 }
            ]),
        )
        .await;
        let connection = board.connect();
        let screen = ids["screen"].as_i64();
        assert_eq!(stored(&connection, &ids["free"]).0, screen);
        assert_eq!(stored(&connection, &before["old"]).0, screen);
        assert_eq!(
            place(&seen(&app, &ids["free"]).await),
            (60.0, 180.0, 60.0, 40.0)
        );
        assert_eq!(stored(&connection, &ids["word"]).0, ids["cell"].as_i64());
    });
}

// Twenty screens of nested layouts, each with a floating bar: an edit of one thing in each, with
// the bars, in time (the spec's performance; a debug build is given more)
#[test]
fn edits_three_hundred_objects_with_floating_bars_in_time() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        writing(&app).await;
        let mut changes = Vec::new();

        for screen in 0..20 {
            let key = format!("s{screen}");
            changes.push(json!({ "op": "add", "kind": "frame", "key": key, "x": screen * 500, "y": 0,
                "width": 400, "height": 300, "layout": { "mode": "column", "gap": 8, "padding": 16 } }));
            changes.push(
                json!({ "op": "add", "key": format!("{key}bar"), "frame": key,
                "position": "absolute", "x": 20, "y": 200, "width": 360, "height": 48 }),
            );

            for row in 0..4 {
                let line = format!("{key}r{row}");
                changes.push(
                    json!({ "op": "add", "kind": "frame", "key": line, "frame": key,
                    "layout": { "mode": "row", "gap": 4, "padding": 4 } }),
                );

                for cell in 0..3 {
                    changes.push(
                        json!({ "op": "add", "key": format!("{line}c{cell}"), "frame": line,
                        "text": format!("Cell {cell}") }),
                    );
                }
            }
        }

        let ids = edit(&app, json!(changes)).await;
        let updates: Vec<Value> = ids
            .as_object()
            .expect("ids")
            .iter()
            .filter(|(key, _)| !key.contains('r') || key.contains('c'))
            .map(|(_, id)| json!({ "op": "update", "id": id, "fill": "blue", "height": 60 }))
            .collect();
        assert!(updates.len() >= 260, "{}", updates.len());
        let started = std::time::Instant::now();
        edit(&app, json!(updates)).await;
        let ms = started.elapsed().as_millis();
        println!("{} objects in {ms} ms", updates.len());
        assert!(
            ms < if cfg!(debug_assertions) { 3_000 } else { 150 },
            "{ms} ms"
        );
    });
}
