// Clip content (docs/specs/layouts-without-limits.md, step 3) in the server: the setting stored, baked
// into the chunks and described; the preview and the thumbnails, painted within the frame that
// clips, again whenever it clips or not; and the agents' tools, which set it and say what it hides.

use crate::common;

use std::sync::Arc;

use applied_contracts::brick::{Paints, inside_origin};
use applied_contracts::chunk::{PREVIEW_TILE_PX, decode_chunk};
use applied_server::bake::bake_preview;
use applied_server::clips::Clips;
use applied_server::http::App;
use applied_server::png::decode_png;
use axum::http::StatusCode;
use common::{
    Alone, TempBoard, describe, gunzip, plain, read_all_bricks, request, same_pixels, send_json,
    serve, stored_chunk, stored_preview,
};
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

fn version_of(connection: &Connection) -> i64 {
    connection
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

// A grey box or frame, its values over plain's
fn brick(x: i64, y: i64, values: Value) -> Value {
    let mut brick = plain(x, y);
    let fields = brick.as_object_mut().expect("a brick");
    fields.insert("fill".into(), json!(1));
    fields.extend(values.as_object().expect("values").clone());
    brick
}

// Whether the preview shows something at a board point of its first chunks
fn painted(png: &[u8], x: f64, y: f64) -> bool {
    let (image, width, _) = decode_png(png).expect("a PNG");
    let pixel = |units: f64| (units / 32_768.0 * PREVIEW_TILE_PX as f64) as usize;
    let index = image.indices[pixel(y) * width + pixel(x)];

    image.alphas.get(usize::from(index)).copied().unwrap_or(255) != 0
}

#[test]
fn stores_a_clip_and_paints_the_preview_within_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let connection = board.connect();
        let version = version_of(&connection);
        let mut alone = Alone::new(&app, &board);
        // A frame, in it a smaller one, and a box in that one past both their right edges, so wide that
        // it reaches the next chunk
        let saved = alone.save(
            version,
            json!([
                { "op": "create", "ref": "f", "brick": brick(1000, 1000, json!({ "shape": 5, "width": 6000, "height": 4000 })) },
                { "op": "create", "ref": "g", "brick": brick(2000, 2000, json!({ "shape": 5, "width": 2000, "height": 2000, "parent": "f" })) },
                { "op": "create", "ref": "b", "brick": brick(3000, 2500, json!({ "width": 32000, "height": 1000, "parent": "g" })) },
            ]),
        );
        let (f, g) = (saved.ids[0].1, saved.ids[1].1);
        alone.bake();
        assert!(alone.bake_preview());
        let preview = stored_preview(&connection);
        assert!(painted(&preview, 3500.0, 3000.0));
        assert!(painted(&preview, 5000.0, 3000.0) && painted(&preview, 34_000.0, 3000.0));

        // Each frame clips in turn: what it holds, at any depth, is seen within it alone, the tiles
        // it reached beyond painted again, as a whole bake paints them
        for (id, from) in [(f, 7_100.0), (g, 4_100.0)] {
            alone.save(
                version,
                json!([{ "op": "update", "id": id, "fields": { "clip": true } }]),
            );
            alone.bake();
            assert!(alone.bake_preview());
            let preview = stored_preview(&connection);
            assert!(painted(&preview, 3500.0, 3000.0));
            assert!(painted(&preview, from - 200.0, 3000.0));
            assert_eq!(painted(&preview, from, 3000.0), id == g);
            assert!(!painted(&preview, 8_000.0, 3000.0));
            assert!(!painted(&preview, 34_000.0, 3000.0));

            let bricks = read_all_bricks(&connection);
            let clips = Clips::read(&connection, &bricks.parent).expect("clips");
            let whole = bake_preview(&bricks, &clips, &Paints::default())
                .expect("baked")
                .expect("a preview");
            assert!(same_pixels(&preview, &whole.png));
        }

        // In the chunk too, its children's beside it
        let chunk = decode_chunk(&gunzip(&stored_chunk(&connection, 0, 0).expect("a chunk")))
            .expect("decoded");
        assert_eq!(chunk.bricks.clip, [1, 1, 0]);
        assert_eq!(chunk.bricks.parent, [0, f as u32, g as u32]);

        // Both off: everything shows where it was
        alone.save(
            version,
            json!([{ "op": "update", "id": f, "fields": { "clip": false } },
                   { "op": "update", "id": g, "fields": { "clip": false } }]),
        );
        let live = describe(&app).await["live"].clone();
        assert!(live.to_string().contains("\"parent\""));
        assert!(!live.to_string().contains("\"clip\""));
        alone.bake();
        assert!(alone.bake_preview());
        assert!(painted(&stored_preview(&connection), 34_000.0, 3000.0));
    });
}

#[test]
fn bounds_a_thumbnail_by_what_is_seen() {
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
        let version = version_of(&connection);
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version,
            json!([
                { "op": "create", "ref": "f", "brick": brick(x as i64, y as i64, json!({ "shape": 5, "width": 400, "height": 400, "clip": true })) },
                { "op": "create", "ref": "b", "brick": brick(x as i64 + 200, y as i64, json!({ "width": 2000, "height": 100, "parent": "f" })) },
            ]),
        );
        alone.bake();
        alone.bake_thumbs();
        // The picture's width for its height: a thumbnail is as large as its sides let it be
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
        assert!(shape().await < 1.3);

        alone.save(
            version,
            json!([{ "op": "update", "id": saved.ids[0].1, "fields": { "clip": false } }]),
        );
        alone.bake();
        alone.bake_thumbs();
        assert!(shape().await > 3.0);
    });
}

#[test]
fn lets_agents_clip_and_tells_them_what_is_hidden() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(answer.status, StatusCode::OK);
        let edit = async |changes: Value| {
            tool(
                &app,
                "edit_whiteboard",
                json!({ "page": 1, "changes": changes }),
            )
            .await
        };
        let (error, made) = edit(json!([
            { "op": "add", "kind": "frame", "key": "phone", "x": 0, "y": 0, "width": 400, "height": 800, "clip": true, "corners": 40 },
            { "op": "add", "key": "map", "frame": "phone", "x": 200, "y": 100, "width": 600, "height": 100 },
            { "op": "add", "key": "bar", "frame": "phone", "x": 50, "y": 700, "width": 300, "height": 50 },
            { "op": "add", "key": "corner", "frame": "phone", "x": 0, "y": 0, "width": 20, "height": 20 },
            { "op": "add", "key": "fills", "frame": "phone", "x": 0, "y": 300, "width": 400, "height": 100 },
        ]))
        .await;
        assert!(!error, "refused: {made}");
        let ids = made["ids"].clone();
        let seen = async |key: &str| -> Value {
            let (_, read) = tool(&app, "read_whiteboard", json!({ "page": 1 })).await;
            read["bricks"]
                .as_array()
                .expect("bricks")
                .iter()
                .find(|brick| brick["id"] == ids[key])
                .cloned()
                .expect("the brick")
        };
        assert_eq!(seen("phone").await["clip"], json!(true));
        assert_eq!(seen("phone").await["clipped"], Value::Null);
        assert_eq!(seen("map").await["clipped"], json!(true));
        assert_eq!(seen("corner").await["clipped"], json!(true));
        assert_eq!(seen("bar").await["clipped"], Value::Null);
        assert_eq!(seen("fills").await["clipped"], Value::Null);

        let (error, off) =
            edit(json!([{ "op": "update", "id": ids["phone"], "clip": false }])).await;
        assert!(!error, "refused: {off}");
        assert_eq!(seen("phone").await["clip"], Value::Null);
        assert_eq!(seen("map").await["clipped"], Value::Null);
        let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(undone.status, StatusCode::OK);
        assert_eq!(seen("phone").await["clip"], json!(true));

        for change in [
            json!({ "op": "update", "id": ids["map"], "clip": true }),
            json!({ "op": "add", "x": 900, "y": 0, "clip": true }),
        ] {
            let (error, why) = edit(json!([change])).await;
            assert!(
                error && why.as_str().unwrap().contains("only a frame clips"),
                "{why}"
            );
        }

        // A diagram's frame clips as well
        let (error, made) = tool(
            &app,
            "draw_diagram",
            json!({ "page": 1, "clip": true, "layout": "row",
            "nodes": [{ "key": "a", "text": "A" }] }),
        )
        .await;
        assert!(!error, "refused: {made}");
        let connection = board.connect();
        let clipping: i64 = connection
            .query_row("SELECT count(*) FROM brick WHERE clip = 1", [], |row| {
                row.get(0)
            })
            .expect("a count");
        assert_eq!(clipping, 2);
    });
}
