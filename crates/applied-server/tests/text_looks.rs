// The looks of a text and the pins, as agents set them (docs/specs/inspector-looks.md, items 13 to 18
// and 21), driven through /mcp as a client would: each field set, read back, taken back and undone,
// the refusals that name the field and its range, a box that hugs a text drawn otherwise, what is
// pinned in a frame an agent or a layout resizes, at any depth, in one step, and a page's thumbnail
// drawn with them.

use crate::common;

use std::sync::Arc;

use applied_contracts::brick::inside_origin;
use applied_server::http::App;
use axum::http::StatusCode;
use common::{Alone, TempBoard, plain, request, send_json, serve};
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

async fn undo(app: &Arc<App>) {
    let answer = send_json(app, "POST", "/v1/agents/undo", &json!({})).await;
    assert_eq!(answer.status, StatusCode::OK);
}

async fn writing(app: &Arc<App>) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
}

// A brick as it is read
async fn seen(app: &Arc<App>, id: &Value) -> Value {
    ok(app, "read_whiteboard", json!({ "page": 1 })).await["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|one| one["id"] == *id)
        .expect("one by that id")
        .clone()
}

// Where a brick is, and its sides
async fn place(app: &Arc<App>, id: &Value) -> [f64; 4] {
    let seen = seen(app, id).await;
    ["x", "y", "width", "height"].map(|name| seen[name].as_f64().expect("a number"))
}

#[test]
fn sets_reads_takes_back_and_undoes_each_look_of_a_text() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;

        for (kind, given, gone) in [
            (
                "box",
                json!({ "letterSpacing": 6 }),
                json!({ "letterSpacing": 0 }),
            ),
            (
                "text",
                json!({ "letterSpacing": -4 }),
                json!({ "letterSpacing": 0 }),
            ),
            (
                "box",
                json!({ "case": "upper" }),
                json!({ "case": "typed" }),
            ),
            (
                "note",
                json!({ "case": "lower" }),
                json!({ "case": "typed" }),
            ),
            (
                "text",
                json!({ "case": "title" }),
                json!({ "case": "typed" }),
            ),
            (
                "box",
                json!({ "verticalAlign": "top" }),
                json!({ "verticalAlign": "middle" }),
            ),
            (
                "note",
                json!({ "verticalAlign": "bottom" }),
                json!({ "verticalAlign": "middle" }),
            ),
            ("box", json!({ "maxLines": 2 }), json!({ "maxLines": 0 })),
            (
                "box",
                json!({ "pins": { "across": "right", "down": "bottom" } }),
                json!({ "pins": { "across": "left", "down": "top" } }),
            ),
            (
                "box",
                json!({ "pins": { "across": "both", "down": "center" } }),
                json!({ "pins": { "across": "left", "down": "top" } }),
            ),
            (
                "frame",
                json!({ "pins": { "across": "scale", "down": "top" } }),
                json!({ "pins": { "across": "left" } }),
            ),
            (
                "box",
                json!({ "letterSpacing": 10, "case": "upper", "verticalAlign": "top",
                        "maxLines": 3, "pins": { "across": "left", "down": "scale" } }),
                json!({ "letterSpacing": 0, "case": "typed", "verticalAlign": "middle",
                        "maxLines": 0, "pins": { "down": "top" } }),
            ),
        ] {
            let mut added = given.clone();
            added["op"] = json!("add");
            added["key"] = json!("a");
            added["kind"] = json!(kind);
            added["text"] = json!("Stage 2");
            let ids = edit(
                &app,
                json!([added, { "op": "add", "key": "b", "kind": kind, "text": "Stage 2" }]),
            )
            .await;
            let made = seen(&app, &ids["a"]).await;
            let before = seen(&app, &ids["b"]).await;
            assert_eq!(made["text"], json!("Stage 2"), "the typed text is kept");

            for (name, value) in given.as_object().expect("fields") {
                assert_eq!(&made[name], value, "{name} of {made}");
                assert!(
                    before.get(name).is_none(),
                    "{name} is the default: {before}"
                );
            }

            let mut updated = given.clone();
            updated["op"] = json!("update");
            updated["id"] = ids["b"].clone();
            edit(&app, json!([updated])).await;
            let after = seen(&app, &ids["b"]).await;

            for (name, value) in given.as_object().expect("fields") {
                assert_eq!(&after[name], value, "{name} of {after}");
            }

            // What is read is taken back as it is, and changes nothing
            let mut again = after.clone();
            again["op"] = json!("update");
            edit(&app, json!([again])).await;
            assert_eq!(seen(&app, &ids["b"]).await, after);

            undo(&app).await;
            assert_eq!(seen(&app, &ids["b"]).await, before, "{given} undone");

            // Back to the default, nothing of it is written
            let mut cleared = gone.clone();
            cleared["op"] = json!("update");
            cleared["id"] = ids["a"].clone();
            edit(&app, json!([cleared])).await;
            let left = seen(&app, &ids["a"]).await;

            for name in given.as_object().expect("fields").keys() {
                assert!(left.get(name).is_none(), "{name} left in {left}");
            }
        }
    });
}

#[test]
fn refuses_a_look_out_of_its_range_or_on_what_has_none() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;

        for (change, words) in [
            (json!({ "letterSpacing": 60 }), "letterSpacing: -10 to 50"),
            (json!({ "case": "small" }), "typed, upper, lower"),
            (json!({ "verticalAlign": "center" }), "top, middle"),
            (json!({ "maxLines": 21 }), "maxLines: 0 to 20"),
            (json!({ "pins": { "across": "top" } }), "left, right, both"),
            (json!({ "pins": { "up": "top" } }), "pins.up: unknown"),
            (json!({ "kind": "frame", "case": "upper" }), "case"),
            (
                json!({ "kind": "icon", "icon": "database", "maxLines": 2 }),
                "maxLines: this brick has no text",
            ),
        ] {
            let mut change = change;
            change["op"] = json!("add");
            let message = refused(&app, change.clone()).await;
            assert!(message.contains(words), "{change}: {message}");
        }
    });
}

#[test]
fn a_brick_that_hugs_follows_how_its_text_is_drawn() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let text = "A simple walk between pastures and ridges, with a night at the hut";
        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "t", "kind": "text", "text": "Stage", "x": 0, "y": 0 },
                { "op": "add", "key": "p", "kind": "text", "text": text, "width": 120, "x": 0, "y": 100 },
            ]),
        )
        .await;
        let [_, _, width, _] = place(&app, &ids["t"]).await;
        let [_, _, _, tall] = place(&app, &ids["p"]).await;

        edit(
            &app,
            json!([
                { "op": "update", "id": ids["t"], "letterSpacing": 30, "case": "upper" },
                { "op": "update", "id": ids["p"], "maxLines": 2 },
            ]),
        )
        .await;
        assert!(place(&app, &ids["t"]).await[2] > width + 10.0);
        let [_, _, _, cut] = place(&app, &ids["p"]).await;
        assert!(cut < tall && cut > 40.0, "two lines: {cut} of {tall}");

        undo(&app).await;
        assert_eq!(place(&app, &ids["t"]).await[2], width);
        assert_eq!(place(&app, &ids["p"]).await[3], tall);
    });
}

#[test]
fn what_is_pinned_follows_its_frame_at_any_depth_in_one_step() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "f", "kind": "frame", "x": 0, "y": 0, "width": 400, "height": 300 },
                { "op": "add", "key": "right", "frame": "f", "x": 280, "y": 20, "width": 100, "height": 40,
                  "pins": { "across": "right", "down": "bottom" } },
                { "op": "add", "key": "left", "frame": "f", "x": 20, "y": 20, "width": 100, "height": 40 },
                { "op": "add", "key": "bar", "kind": "frame", "frame": "f", "x": 20, "y": 80, "width": 360, "height": 100,
                  "pins": { "across": "both" } },
                { "op": "add", "key": "deep", "frame": "bar", "x": 320, "y": 100, "width": 40, "height": 40,
                  "pins": { "across": "right", "down": "center" } },
                { "op": "add", "key": "middle", "frame": "f", "x": 150, "y": 200, "width": 100, "height": 40,
                  "pins": { "across": "center", "down": "center" } },
                { "op": "add", "key": "whole", "frame": "f", "x": 100, "y": 250, "width": 200, "height": 30,
                  "pins": { "across": "scale" } },
            ]),
        )
        .await;
        let mut before = Vec::new();

        for key in ["right", "left", "bar", "deep", "middle", "whole"] {
            before.push((key, place(&app, &ids[key]).await));
        }

        edit(
            &app,
            json!([{ "op": "update", "id": ids["f"], "width": 600, "height": 400 }]),
        )
        .await;

        for (key, wanted) in [
            ("right", [480.0, 120.0, 100.0, 40.0]),
            ("left", [20.0, 20.0, 100.0, 40.0]),
            ("bar", [20.0, 80.0, 560.0, 100.0]),
            ("deep", [520.0, 100.0, 40.0, 40.0]),
            ("middle", [250.0, 250.0, 100.0, 40.0]),
            ("whole", [150.0, 250.0, 300.0, 30.0]),
        ] {
            assert_eq!(place(&app, &ids[key]).await, wanted, "{key}");
        }

        // One step: the frame and all it holds are back together
        undo(&app).await;

        for (key, was) in before {
            assert_eq!(place(&app, &ids[key]).await, was, "{key} undone");
        }

        // A child the call places itself is where it says
        edit(
            &app,
            json!([
                { "op": "update", "id": ids["f"], "width": 600 },
                { "op": "update", "id": ids["right"], "x": 300 },
            ]),
        )
        .await;
        assert_eq!(place(&app, &ids["right"]).await[0], 300.0);
    });
}

#[test]
fn what_is_pinned_follows_a_frame_its_layout_resizes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "page", "kind": "frame", "x": 0, "y": 0, "width": 400, "height": 400,
                  "layout": { "mode": "column", "gap": 0, "padding": 0 }, "sizing": { "width": "fixed", "height": "fixed" } },
                { "op": "add", "key": "card", "kind": "frame", "frame": "page", "width": 400, "height": 100,
                  "sizing": { "width": "fill" } },
            ]),
        )
        .await;
        let [x, y, width, _] = place(&app, &ids["card"]).await;
        assert_eq!(width, 400.0);
        let badge = edit(
            &app,
            json!([
                { "op": "add", "key": "badge", "frame": ids["card"], "x": x + 340.0, "y": y + 10.0, "width": 40, "height": 20,
                  "pins": { "across": "right" } },
                // Out of the layout, on the page's corner
                { "op": "add", "key": "float", "frame": ids["page"], "position": "absolute", "x": 350, "y": 350,
                  "width": 40, "height": 40, "pins": { "across": "right", "down": "bottom" } },
            ]),
        )
        .await;

        edit(
            &app,
            json!([{ "op": "update", "id": ids["page"], "width": 700, "height": 500 }]),
        )
        .await;
        assert_eq!(place(&app, &ids["card"]).await[2], 700.0);
        assert_eq!(place(&app, &badge["badge"]).await[0], x + 640.0);
        let [left, top, ..] = place(&app, &badge["float"]).await;
        assert_eq!((left, top), (650.0, 450.0));

        // And back with it
        edit(
            &app,
            json!([{ "op": "update", "id": ids["page"], "width": 400, "height": 400 }]),
        )
        .await;
        assert_eq!(place(&app, &badge["badge"]).await[0], x + 340.0);
        assert_eq!(place(&app, &badge["float"]).await[0], 350.0);
    });
}

#[test]
fn a_diagrams_nodes_take_them_too() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({ "page": 1, "layout": "column", "nodes": [
                { "key": "a", "text": "Stage one of the walk", "case": "upper", "letterSpacing": 6, "maxLines": 1, "verticalAlign": "top" },
            ] }),
        )
        .await;
        let node = seen(&app, &drawn["nodes"]["a"]).await;

        assert_eq!(
            (
                &node["case"],
                &node["letterSpacing"],
                &node["maxLines"],
                &node["verticalAlign"]
            ),
            (&json!("upper"), &json!(6), &json!(1), &json!("top"))
        );
    });
}

// A page's thumbnail drawn with its text's looks: the rows of it that hold ink inside the box
#[test]
fn a_thumbnail_shows_a_texts_looks() {
    let inked = |style: &str| -> (u32, u32, usize) {
        let board = TempBoard::new();
        let mut found = (0, 0, 0);

        serve(&board, async |app| {
            let page = send_json(
                &app,
                "POST",
                "/v1/pages",
                &json!({ "section": 1, "title": "Sketch" }),
            )
            .await
            .json();
            let region = u32::try_from(page["region"].as_u64().expect("a region")).expect("u32");
            let (x, y) = inside_origin(region);
            let mut brick = plain(x as i64, y as i64);
            brick["width"] = json!(240);
            brick["height"] = json!(160);
            brick["textSize"] = json!(2);
            brick["text"] = json!("stage one of a long walk between pastures and ridges");
            brick["styleMore"] = json!(style);
            let connection = board.connect();
            let version: i64 = connection
                .query_row("SELECT version FROM board", [], |row| row.get(0))
                .expect("a version");
            let mut alone = Alone::new(&app, &board);
            alone.save(
                version,
                json!([{ "op": "create", "ref": "b", "brick": brick }]),
            );
            alone.bake();
            alone.bake_thumbs();
            let png: Vec<u8> = connection
                .query_row(
                    "SELECT png FROM inside_thumb WHERE inside = ?1",
                    [region],
                    |row| row.get(0),
                )
                .expect("the page's thumbnail");
            let picture = image::load_from_memory(&png).expect("a PNG").to_luma8();
            let (width, height) = picture.dimensions();
            let mut rows = Vec::new();
            let mut ink = 0;

            // Within the box, its border left out
            for row in height / 8..height * 7 / 8 {
                let dark = (width / 8..width * 7 / 8)
                    .filter(|&column| picture.get_pixel(column, row).0[0] < 140)
                    .count();

                if dark > 0 {
                    rows.push(row);
                    ink += dark;
                }
            }

            found = (
                rows.first().copied().expect("ink"),
                rows.last().copied().expect("ink"),
                ink,
            );
        });
        found
    };

    let plain = inked("");
    let top = inked("valign:top");
    let bottom = inked("valign:bottom");
    let cut = inked("lines:1");
    let upper = inked("case:upper");

    assert!(top.0 < plain.0 && top.1 < plain.1, "{top:?} {plain:?}");
    assert!(bottom.0 > plain.0 && bottom.1 > plain.1, "{bottom:?}");
    assert!(cut.1 - cut.0 < (plain.1 - plain.0) / 2, "{cut:?}");
    assert!(upper.2 > plain.2, "{upper:?} has more ink than {plain:?}");
}
