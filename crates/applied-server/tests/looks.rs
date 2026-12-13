// Looks (docs/specs/shape-settings.md): a brick carries its look, packed in one integer: a
// rectangle's corners, slant and points, a filled shape's fill opacity. The server keeps it, checks
// it with the contracts' messages, sends it live and bakes it in the brick's chunk; a rectangle or
// an ellipse may be as small as 8 a side; the portals' thumbnails draw a rectangle to its outline.

mod common;

use applied_contracts::brick::{Brick, Bricks, SHAPE_ELLIPSE, SHAPE_FRAME, inside_origin};
use applied_contracts::chunk::decode_chunk;
use applied_contracts::look::{CORNERS_PILL, CORNERS_SQUARE, Look, pack_look};
use applied_server::png::decode_png;
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, gunzip, plain, post_changes, serve, stored_chunk};
use rusqlite::Connection;
use serde_json::{Value, json};

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

fn stored_look(board: &TempBoard, id: i64) -> i64 {
    board
        .connect()
        .query_row("SELECT look FROM brick WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .expect("a look")
}

fn look(corners: u16, slant: u16, points: u16, opacity: u16) -> u16 {
    pack_look(Look {
        corners,
        slant,
        points,
        opacity,
    })
}

// A brick of the shape given with the look given, as a batch carries it
fn shaped(shape: u8, settings: u16) -> Value {
    let mut brick = plain(100, 200);
    brick["shape"] = json!(shape);
    brick["look"] = json!(settings);
    brick
}

#[test]
fn keeps_a_look_sends_it_live_bakes_it_and_refuses_one_a_shape_cannot_have() {
    let board = TempBoard::new();
    let hexagon = look(CORNERS_PILL, 2, 2, 1);
    let seen = look(0, 0, 0, 2);

    serve(&board, async |app| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        let version = version_of(&board).to_string();

        // Refused with the contracts' messages: corners on an ellipse, an opacity on a free text,
        // a value past 9 bits, a sixth slant, a rectangle under 8 a side, a diamond under 40
        let mut free = plain(100, 200);
        free["shape"] = json!(4);
        free["fill"] = json!(0);
        free["border"] = json!(0);
        free["look"] = json!(look(0, 0, 0, 1));
        let mut narrow = plain(100, 200);
        narrow["width"] = json!(7);
        let mut diamond = plain(100, 200);
        diamond["shape"] = json!(3);
        diamond["width"] = json!(8);

        for (brick, message) in [
            (
                shaped(SHAPE_ELLIPSE, look(CORNERS_PILL, 0, 0, 0)),
                "only a rectangle has corners, a slant or points",
            ),
            (free, "this shape has no fill opacity"),
            (shaped(0, 1 << 9), "not a look"),
            (shaped(0, 5 << 2), "not a look"),
            (narrow, "a rectangle or an ellipse is 8 a side at least"),
            (diamond, "a side under 16 is for a stroke alone"),
        ] {
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "create", "ref": "a", "brick": brick }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{message}");
            let said = refused.json()["message"].to_string();
            assert!(said.contains(message), "{said} rather than {message}");
        }

        // Saved as the route saves it, the baker not told: the bricks stay live until baked here
        let mut alone = Alone::new(&app, &board);
        let mut dot = plain(600, 200);
        dot["width"] = json!(8);
        dot["height"] = json!(8);
        dot["text"] = json!("");
        dot["look"] = json!(look(CORNERS_PILL, 0, 0, 0));
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "hexagon", "brick": shaped(0, hexagon) },
                { "op": "create", "ref": "circle", "brick": shaped(SHAPE_ELLIPSE, seen) },
                { "op": "create", "ref": "dot", "brick": dot },
                { "op": "create", "ref": "plain", "brick": plain(900, 200) },
            ]),
        );
        let id_of = |name: &str| {
            saved
                .ids
                .iter()
                .find(|(reference, _)| reference == name)
                .map(|(_, id)| *id)
                .expect("an id")
        };
        let (hexagon_id, circle_id, dot_id, plain_id) = (
            id_of("hexagon"),
            id_of("circle"),
            id_of("dot"),
            id_of("plain"),
        );
        assert_eq!(stored_look(&board, hexagon_id), i64::from(hexagon));
        assert_eq!(stored_look(&board, circle_id), i64::from(seen));
        assert_eq!(stored_look(&board, plain_id), 0);

        // Live: each with its look, the plain brick without one
        let live = describe(&app).await["live"].clone();
        let brick_of = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(brick_of(hexagon_id)["look"], json!(hexagon));
        assert_eq!(brick_of(circle_id)["look"], json!(seen));
        assert_eq!(brick_of(dot_id)["width"], json!(8));
        assert!(brick_of(plain_id).get("look").is_none());

        // Baked: each look read back from the chunk, the 8 × 8 dot whole
        alone.bake();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&board.connect(), 0, 0).expect("the chunk"),
        ))
        .expect("decoded");
        let at = |id: i64| {
            chunk
                .ids
                .iter()
                .position(|&each| each == id as u64)
                .expect("in the chunk")
        };
        assert_eq!(chunk.bricks.look[at(hexagon_id)], hexagon);
        assert_eq!(chunk.bricks.look[at(circle_id)], seen);
        assert_eq!(chunk.bricks.look[at(plain_id)], 0);
        assert_eq!(
            (
                chunk.bricks.width[at(dot_id)],
                chunk.bricks.height[at(dot_id)]
            ),
            (8.0, 8.0)
        );
        drop(alone);

        // Refused: an update giving the ellipse a slant, or making the hexagon an ellipse, said
        // as the rule says it
        for (id, fields) in [
            (circle_id, json!({ "look": look(0, 1, 0, 0) })),
            (hexagon_id, json!({ "shape": SHAPE_ELLIPSE })),
        ] {
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "update", "id": id, "fields": fields }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST);
            let said = refused.json()["message"].to_string();
            assert!(
                said.contains("only a rectangle has corners, a slant or points"),
                "{said}"
            );
        }

        assert_eq!(stored_look(&board, circle_id), i64::from(seen));

        // Changed back to today's look by an update to 0: no look sent live
        let cleared = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": hexagon_id, "fields": { "look": 0 } }]),
        )
        .await;
        assert_eq!(cleared.status, StatusCode::OK);
        assert_eq!(stored_look(&board, hexagon_id), 0);
        let live = describe(&app).await["live"].clone();
        let entry = live
            .as_array()
            .expect("live bricks")
            .iter()
            .find(|entry| entry["id"] == json!(hexagon_id))
            .expect("live")
            .clone();
        assert!(entry["brick"].get("look").is_none());

        // A deletion logs today's look, the column being NOT NULL
        let deleted = post_changes(&app, &version, json!([{ "op": "delete", "id": dot_id }])).await;
        assert_eq!(deleted.status, StatusCode::OK);
    });
}

// A thumbnail's pixel at a point of its inside's region: its colour, read through its palette
fn thumb_pixel(connection: &Connection, inside: u32, x: f64, y: f64) -> [u8; 3] {
    let (png, min_x, min_y, max_x): (Vec<u8>, f64, f64, f64) = connection
        .query_row(
            "SELECT png, min_x, min_y, max_x FROM inside_thumb WHERE inside = ?1",
            [inside],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("a thumbnail");
    let (image, width, _) = decode_png(&png).expect("a PNG");
    let scale = width as f64 / (max_x - min_x);
    let column = ((x - min_x) * scale) as usize;
    let row = ((y - min_y) * scale) as usize;
    let index = usize::from(image.indices[row * width + column]) * 3;

    [
        image.palette[index],
        image.palette[index + 1],
        image.palette[index + 2],
    ]
}

#[test]
fn draws_a_parallelogram_to_its_outline_in_a_portals_thumbnail() {
    let (x, y) = inside_origin(1);
    let mut bricks = Bricks::default();
    bricks.push(&Brick {
        x: 0.0,
        y: 0.0,
        width: 800.0,
        height: 600.0,
        shape: SHAPE_FRAME,
        text: "Input".into(),
        text_size: 1,
        inside: 1,
        ..Brick::default()
    });
    // A blue parallelogram leaning right by 30 % of its height: 150 units at its top
    bricks.push(&Brick {
        x,
        y,
        width: 1000.0,
        height: 500.0,
        fill: 2,
        border: 1,
        look: look(CORNERS_SQUARE, 2, 0, 0),
        ..Brick::default()
    });
    let board = TempBoard::seeded(&bricks, &[]);
    let connection = board.connect();

    // Beside its slant, near the box's top-left corner: the frame's white ground; within, blue
    assert_eq!(thumb_pixel(&connection, 1, x + 40.0, y + 50.0), [0xff; 3]);
    assert_eq!(
        thumb_pixel(&connection, 1, x + 500.0, y + 250.0),
        [0xdc, 0xe8, 0xff]
    );
}
