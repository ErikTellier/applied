// The layers (docs/specs/layers-and-modes.md, step 2) in the server: the lists a page's tree reads, a
// block at a time, in the order of item 22; what is hidden, in no pixel of the preview nor of a
// thumbnail, its slot of a layout kept; what a locked object still takes; the search by name; and
// the agents' two fields.

use crate::common;

use std::sync::Arc;

use applied_contracts::brick::{Brick, Bricks, inside_origin};
use applied_contracts::chunk::{PREVIEW_TILE_PX, decode_chunk};
use applied_contracts::layout::{LAYOUT_COLUMN, Layout, pack_layout, unpack_layout};
use applied_server::http::App;
use applied_server::png::decode_png;
use axum::http::StatusCode;
use common::{
    Alone, TempBoard, describe, get, gunzip, plain, post_changes, request, reseed, send_json,
    serve, stored_chunk, stored_preview,
};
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

// A box, its values over plain's
fn brick(x: f64, y: f64, values: Value) -> Value {
    let mut brick = plain(0, 0);
    let fields = brick.as_object_mut().expect("a brick");
    fields.insert("x".into(), json!(x));
    fields.insert("y".into(), json!(y));
    fields.insert("fill".into(), json!(1));
    fields.insert("text".into(), json!(""));
    fields.extend(values.as_object().expect("values").clone());
    brick
}

fn create(reference: &str, brick: Value) -> Value {
    json!({ "op": "create", "ref": reference, "brick": brick })
}

fn arrow(reference: &str, start: &str, end: &str, values: Value) -> Value {
    let end_of = |brick: &str| json!({ "brick": brick, "side": 1, "at": 0.5, "x": 0, "y": 0 });
    let mut arrow = json!({
        "start": end_of(start), "end": end_of(end), "width": 1, "dashed": false, "startHead": 0,
        "endHead": 1, "route": 0, "bends": [], "text": "",
    });
    arrow
        .as_object_mut()
        .expect("an arrow")
        .extend(values.as_object().expect("values").clone());
    json!({ "kind": "arrow", "op": "create", "ref": reference, "arrow": arrow })
}

async fn save(app: &Arc<App>, changes: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let answer = post_changes(app, &version, changes).await;
    assert_eq!(
        answer.status,
        StatusCode::OK,
        "{}",
        String::from_utf8_lossy(&answer.body)
    );
    answer.json()["ids"].clone()
}

async fn read(app: &Arc<App>, page: i64, rest: &str) -> Value {
    let answer = get(app, &format!("/v1/pages/{page}/layers{rest}"), &[]).await;
    assert_eq!(answer.status, StatusCode::OK, "{rest}");
    answer.json()
}

// The rows as their names, a group as "#holds"
fn names(list: &Value) -> Vec<String> {
    list["rows"]
        .as_array()
        .expect("rows")
        .iter()
        .map(|row| match row["group"].is_null() {
            true => row["name"]
                .as_str()
                .or(row["text"].as_str())
                .unwrap_or("?")
                .to_owned(),
            false => format!("#{}", row["holds"]),
        })
        .collect()
}

// Whether the preview shows something at a board point of its first chunks
fn painted(png: &[u8], x: f64, y: f64) -> bool {
    let (image, width, _) = decode_png(png).expect("a PNG");
    let pixel = |units: f64| (units / 32_768.0 * PREVIEW_TILE_PX as f64) as usize;
    let index = image.indices[pixel(y) * width + pixel(x)];

    image.alphas.get(usize::from(index)).copied().unwrap_or(255) != 0
}

fn column() -> u32 {
    pack_layout(Layout {
        mode: LAYOUT_COLUMN,
        ..unpack_layout(0)
    })
}

#[test]
fn lists_a_page_the_front_first_its_frames_and_groups_apart() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = save(
            &app,
            json!([
                create("back", brick(0.0, 0.0, json!({ "order": 10, "text": "\n  Back \nmore" }))),
                create("phone", brick(200.0, 0.0, json!({ "shape": 5, "width": 300, "height": 600, "order": 20, "text": "Phone", "layout": column() }))),
                create("low", brick(220.0, 100.0, json!({ "parent": "phone", "order": 40, "name": "Low" }))),
                create("high", brick(220.0, 10.0, json!({ "parent": "phone", "order": 30, "name": "High" }))),
                create("badge", brick(480.0, 400.0, json!({ "parent": "phone", "order": 35, "name": "Badge", "absolute": true }))),
                create("one", brick(700.0, 0.0, json!({ "order": 50, "groups": [7], "name": "One" }))),
                create("two", brick(900.0, 0.0, json!({ "order": 15, "groups": [7, 8], "name": "Two" }))),
                create("three", brick(900.0, 90.0, json!({ "order": 16, "groups": [7, 8], "name": "Three", "locked": true }))),
                create("top", brick(0.0, 900.0, json!({ "order": 45, "shape": 1 }))),
                arrow("in", "low", "high", json!({ "name": "Inside" })),
                arrow("out", "low", "back", json!({ "text": "Out" })),
                arrow("far", "top", "back", json!({})),
            ]),
        )
        .await;

        // The group stands where its frontmost member does
        let page = read(&app, 1, "").await;
        assert_eq!(page["total"], json!(4));
        assert_eq!(names(&page), ["#3", "?", "Phone", "Back"]);
        let phone = &page["rows"][2];
        assert_eq!(phone["holds"], json!(3));
        assert_eq!(phone["id"], ids["phone"]);
        assert_eq!(phone["layout"], json!(column()));
        assert_eq!(names(&read(&app, 1, "?from=2").await), ["Phone", "Back"]);

        // Under a layout, as it is read, what is out of it first
        let within = format!("?in={}", ids["phone"]);
        assert_eq!(
            names(&read(&app, 1, &within).await),
            ["Badge", "High", "Low"]
        );
        assert_eq!(names(&read(&app, 1, "?in=g7").await), ["One", "#2"]);
        assert_eq!(names(&read(&app, 1, "?in=g7.8").await), ["Three", "Two"]);

        // Down to a brick, each list with the place of the row that holds it
        let path = read(&app, 1, &format!("/path?brick={}", ids["low"])).await;
        assert_eq!(
            path,
            json!([{ "in": "", "index": 2 }, { "in": ids["phone"].to_string(), "index": 2 }])
        );
        assert_eq!(
            read(&app, 1, &format!("/path?brick={}", ids["two"])).await,
            json!([{ "in": "", "index": 0 }, { "in": "g7", "index": 1 }, { "in": "g7.8", "index": 1 }])
        );
        assert_eq!(
            read(&app, 1, &format!("/path?brick={}", ids["back"])).await,
            json!([{ "in": "", "index": 3 }])
        );
        assert_eq!(read(&app, 1, "/path?brick=99999").await, json!([]));

        // The arrows, under the innermost frame that holds both their ends
        let counts = read(&app, 1, "/arrows").await;
        assert_eq!(counts["0"], json!(2));
        assert_eq!(counts[ids["phone"].to_string()], json!(1));
        let inside = read(&app, 1, &format!("{within}&list=arrows")).await;
        assert_eq!(names(&inside), ["Inside"]);
        assert_eq!(names(&read(&app, 1, "?list=arrows").await), ["?", "Out"]);
        assert_eq!(
            read(&app, 1, &format!("/path?arrow={}", ids["in"])).await,
            json!([{ "in": "", "index": 2 },
                   { "in": ids["phone"].to_string(), "index": 0, "arrows": true }])
        );

        // A change of a frame moves its arrows
        save(
            &app,
            json!([{ "op": "update", "id": ids["low"], "fields": { "parent": null } }]),
        )
        .await;
        assert_eq!(read(&app, 1, "/arrows").await, json!({ "0": 3 }));

        for (uri, status) in [
            ("/v1/pages/99/layers", 404),
            ("/v1/pages/1/layers?in=x", 404),
            ("/v1/pages/1/layers/none", 404),
            ("/v1/pages/x/layers", 400),
        ] {
            assert_eq!(get(&app, uri, &[]).await.status.as_u16(), status, "{uri}");
        }
    });
}

#[test]
fn reads_a_long_list_by_blocks() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mut bricks = Bricks::default();

        for i in 0..1_000u32 {
            bricks.push(&Brick {
                x: f64::from(i % 40) * 200.0,
                y: f64::from(i / 40) * 100.0,
                width: 100.0,
                height: 50.0,
                text: format!("Box {i}"),
                order: i + 1,
                ..Brick::default()
            });
        }

        reseed(&app, &bricks, &[]);

        for (from, first, count) in [
            (0, "Box 999", 200),
            (400, "Box 599", 200),
            (900, "Box 99", 100),
        ] {
            let block = read(&app, 1, &format!("?from={from}")).await;
            assert_eq!(block["total"], json!(1_000));
            assert_eq!(names(&block).len(), count);
            assert_eq!(names(&block)[0], first);
        }
    });
}

#[test]
fn hides_a_brick_and_what_a_frame_holds_from_every_picture() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Phone" }),
        )
        .await
        .json();
        let region = page["region"].as_u64().expect("a region") as u32;
        let (x, y) = inside_origin(region);
        let connection = board.connect();
        let version = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version,
            json!([
                create(
                    "box",
                    brick(1000.0, 1000.0, json!({ "width": 2000, "height": 2000 }))
                ),
                create(
                    "frame",
                    brick(
                        10_000.0,
                        1000.0,
                        json!({ "shape": 5, "width": 4000, "height": 4000 })
                    )
                ),
                create(
                    "held",
                    brick(
                        11_000.0,
                        2000.0,
                        json!({ "shape": 5, "width": 2000, "height": 2000, "parent": "frame" })
                    )
                ),
                create(
                    "deep",
                    brick(
                        11_500.0,
                        2500.0,
                        json!({ "width": 1000, "height": 1000, "parent": "held" })
                    )
                ),
                arrow("link", "box", "deep", json!({})),
                create("near", brick(x, y, json!({ "width": 400, "height": 400 }))),
                create(
                    "wide",
                    brick(x + 2000.0, y, json!({ "width": 400, "height": 400 }))
                ),
            ]),
        );
        let id = |name: &str| {
            saved
                .ids
                .iter()
                .find(|(reference, _)| reference == name)
                .expect("an id")
                .1
        };
        let mut show = |hidden: bool| {
            alone.save(
                version,
                json!([
                    { "op": "update", "id": id("box"), "fields": { "hidden": hidden } },
                    { "op": "update", "id": id("frame"), "fields": { "hidden": hidden } },
                    { "op": "update", "id": id("wide"), "fields": { "hidden": hidden } },
                ]),
            );
            alone.bake();
            alone.bake_preview();
            alone.bake_thumbs();
            stored_preview(&connection)
        };
        let shape = async || -> f64 {
            let body = describe(&app).await;
            let thumb = body["pageThumbs"]
                .as_array()
                .expect("thumbs")
                .iter()
                .find(|thumb| thumb["region"] == json!(region))
                .expect("the page's")
                .clone();
            thumb["width"].as_f64().expect("a width") / thumb["height"].as_f64().expect("a height")
        };

        for hidden in [false, true, false] {
            let preview = show(hidden);
            assert_eq!(painted(&preview, 2000.0, 2000.0), !hidden);
            assert_eq!(painted(&preview, 10_500.0, 1500.0), !hidden);
            assert_eq!(painted(&preview, 12_000.0, 3000.0), !hidden);
            assert_eq!(shape().await > 3.0, !hidden);

            // What is hidden, and the arrow with it
            let told = read(&app, 1, "/hidden").await;
            let (bricks, ends) = match hidden {
                true => (json!([id("box"), id("frame")]), json!([id("link")])),
                false => (json!([]), json!([])),
            };
            assert_eq!(
                told,
                json!({ "bricks": bricks, "arrows": [], "ends": ends })
            );
        }

        // In the chunk, for the page to know it
        show(true);
        let chunk = decode_chunk(&gunzip(&stored_chunk(&connection, 0, 0).expect("a chunk")))
            .expect("decoded");
        assert_eq!(chunk.bricks.hidden, [1, 1, 0, 0]);
    });
}

#[test]
fn lets_a_locked_object_be_named_and_hidden_alone() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = save(
            &app,
            json!([
                create("a", brick(0.0, 0.0, json!({ "locked": true }))),
                create(
                    "f",
                    brick(
                        300.0,
                        0.0,
                        json!({ "locked": true, "shape": 5, "text": "Old" })
                    )
                ),
                create("b", brick(600.0, 0.0, json!({}))),
                arrow("l", "a", "b", json!({ "locked": true })),
            ]),
        )
        .await;
        let version = describe(&app).await["version"].to_string();
        let status = async |change: Value| {
            post_changes(&app, &version, json!([change]))
                .await
                .status
                .as_u16()
        };
        let brick =
            |id: &str, fields: Value| json!({ "op": "update", "id": ids[id], "fields": fields });
        let line = |fields: Value| json!({ "kind": "arrow", "op": "update", "id": ids["l"], "fields": fields });

        assert_eq!(
            status(brick("a", json!({ "name": "Sky", "hidden": true }))).await,
            200
        );
        assert_eq!(status(brick("f", json!({ "text": "New" }))).await, 200);
        assert_eq!(
            status(line(json!({ "name": "Link", "hidden": true }))).await,
            200
        );
        assert_ne!(
            status(brick("a", json!({ "name": "Sky", "x": 5 }))).await,
            200
        );
        assert_ne!(status(brick("a", json!({ "text": "No" }))).await, 200);
        assert_ne!(
            status(line(json!({ "name": "Link", "dashed": true }))).await,
            200
        );
        // A frame's name is its title
        assert_ne!(status(brick("f", json!({ "name": "Other" }))).await, 200);

        let page = read(&app, 1, "").await;
        assert_eq!(names(&page), ["?", "New", "Sky"]);
        assert_eq!(page["rows"][2]["hidden"], json!(true));
        assert_eq!(page["rows"][2]["locked"], json!(true));

        // Found by its name, as the rows say it
        let found = get(&app, "/v1/search?q=sky&page=1", &[]).await.json();
        assert_eq!(found["here"]["found"][0]["text"], json!("Sky"));
        let found = get(&app, "/v1/search?q=link&page=1", &[]).await.json();
        assert_eq!(found["here"]["found"][0]["kind"], json!("arrow"));
    });
}

#[test]
fn lets_agents_name_and_hide_and_keeps_the_slot_of_a_layout() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        let edit = async |changes: Value| {
            tool(
                &app,
                "edit_whiteboard",
                json!({ "page": 1, "changes": changes }),
            )
            .await
        };
        let (error, made) = edit(json!([
            { "op": "add", "kind": "frame", "key": "list", "name": "List", "x": 0, "y": 0, "layout": { "mode": "column", "gap": 8, "padding": 0 } },
            { "op": "add", "key": "a", "frame": "list", "name": " Row\n A ", "width": 100, "height": 40 },
            { "op": "add", "key": "b", "frame": "list", "name": "B", "width": 100, "height": 200 },
            { "op": "add", "key": "c", "frame": "list", "name": "C", "width": 100, "height": 40 },
            { "op": "add_arrow", "key": "l", "from": "a", "to": "b", "name": "Link" },
        ]))
        .await;
        assert!(!error, "refused: {made}");
        let ids = made["ids"].clone();
        let seen =
            async || -> Value { tool(&app, "read_whiteboard", json!({ "page": 1 })).await.1 };
        let of = |read: &Value, key: &str| -> Value {
            read["bricks"]
                .as_array()
                .expect("bricks")
                .iter()
                .find(|brick| brick["id"] == ids[key])
                .cloned()
                .expect("the brick")
        };
        let before = seen().await;
        assert_eq!(of(&before, "list")["text"], json!("List"));
        assert_eq!(of(&before, "a")["name"], json!("Row A"));
        assert_eq!(before["arrows"][0]["name"], json!("Link"));
        assert_eq!(of(&before, "c")["y"], json!(256));

        // The slot left, whatever is laid out again meanwhile, then taken back
        let set = |hidden: bool| json!([{ "op": "update", "id": ids["b"], "hidden": hidden }]);
        assert!(!edit(set(true)).await.0);
        let hidden = seen().await;
        assert_eq!(of(&hidden, "b")["hidden"], json!(true));
        assert_eq!(of(&hidden, "c")["y"], json!(48));
        assert_eq!(of(&hidden, "list")["height"], json!(88));
        let within = format!("?in={}", ids["list"]);
        assert_eq!(names(&read(&app, 1, &within).await), ["Row A", "B", "C"]);
        assert!(
            !edit(json!([{ "op": "update", "id": ids["a"], "height": 60 }]))
                .await
                .0
        );
        assert_eq!(of(&seen().await, "c")["y"], json!(68));
        assert!(!edit(set(false)).await.0);
        let after = seen().await;
        assert_eq!(of(&after, "b")["y"], json!(68));
        assert_eq!(of(&after, "c")["y"], json!(276));
        assert_eq!(of(&after, "b")["hidden"], Value::Null);

        // Undone, one step after the other, as it was
        for _ in 0..3 {
            let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
            assert_eq!(undone.status, StatusCode::OK);
        }
        assert_eq!(seen().await, before);

        // A hidden frame tells of what it holds
        assert!(
            !edit(json!([{ "op": "update", "id": ids["list"], "hidden": true }]))
                .await
                .0
        );
        assert_eq!(of(&seen().await, "a")["hiddenByFrame"], json!(true));

        let (error, drawn) = tool(
            &app,
            "draw_diagram",
            json!({ "page": 1, "hidden": true, "title": "Flow",
                    "nodes": [{ "key": "a", "name": "Start" }, { "key": "b" }],
                    "edges": [{ "from": "a", "to": "b", "name": "Then" }] }),
        )
        .await;
        assert!(!error, "refused: {drawn}");
        assert_eq!(names(&read(&app, 1, "").await)[0], "Flow");
        assert_eq!(read(&app, 1, "").await["rows"][0]["hidden"], json!(true));
    });
}
