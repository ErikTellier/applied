// Insides (docs/specs/insides.md): a page card carries an inside, a far region of the same plane
// past 2^30, and its scale; only a card may (docs/specs/page-cards-tile.md). A brick of the region
// is a brick like any other: kept, sent live and baked in its chunk to its exact 1/32 step, though
// a float32 no longer holds it there; the board's bounds and its preview pass over it, and
// deleting the card leaves it.

use crate::common;

use applied_contracts::brick::{SHAPE_CARD, inside_origin};
use applied_contracts::chunk::{chunk_of, decode_chunk};
use applied_server::store::json_place;
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, gunzip, plain, post_changes, serve, stored_chunk};
use serde_json::json;

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

#[test]
fn keeps_a_frames_inside_and_a_brick_of_its_region_to_the_step_out_of_bounds_and_preview() {
    let board = TempBoard::new();
    let (origin_x, origin_y) = inside_origin(1);
    // Past 2^30 a float32 keeps 128 units, not 1/32: this place would not survive one
    let (x, y) = (origin_x + 7.03125, origin_y + 1.5);

    serve(&board, async |app| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        let version = version_of(&board).to_string();
        let frame = json!({
            "x": 100, "y": 200, "width": 800, "height": 600, "fill": 0, "border": 1,
            "dashed": false, "text": "Service", "textSize": 1, "shape": SHAPE_CARD,
            "inside": 1, "insideScale": 0.25,
        });

        // Refused: an inside on a brick that is not a card, at creation or by an update
        let mut boxed = plain(100, 200);
        boxed["inside"] = json!(2);
        let refused = post_changes(
            &app,
            &version,
            json!([{ "op": "create", "ref": "a", "brick": boxed }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        let mut inner = plain(0, 0);
        inner["x"] = json!(x);
        inner["y"] = json!(y);
        // Saved as the route saves it, the baker not told: the bricks stay live until this test
        // bakes them itself, however slow the machine
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "frame", "brick": frame },
                { "op": "create", "ref": "inner", "brick": inner },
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
        let inner_id = id_of("inner");
        let frame_id = id_of("frame");

        // Live: the frame with its inside, the brick of the region at its place whole
        let live = describe(&app).await["live"].clone();
        let brick_of = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(brick_of(frame_id)["inside"], json!(1));
        assert_eq!(brick_of(frame_id)["insideScale"], json!(0.25));
        assert_eq!(brick_of(inner_id)["x"], json!(x));
        assert_eq!(brick_of(inner_id)["y"], json!(y));
        assert!(brick_of(inner_id).get("inside").is_none());

        alone.bake();
        let connection = board.connect();

        // Baked: the brick of the region at its exact place in its chunk, the frame with its inside
        let (cx, cy) = chunk_of(x, y);
        let far = decode_chunk(&gunzip(
            &stored_chunk(&connection, cx, cy).expect("the region's chunk"),
        ))
        .expect("decoded");
        assert_eq!((far.bricks.x[0], far.bricks.y[0]), (x, y));
        let near = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the frame's chunk"),
        ))
        .expect("decoded");
        assert_eq!(
            (near.bricks.inside[0], near.bricks.inside_scale[0]),
            (1, 0.25)
        );

        // The bounds are the frame's alone, though both bricks are counted
        let (count, bounds): (i64, [f64; 4]) = connection
            .query_row(
                "SELECT count, min_x, min_y, max_x, max_y FROM board",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        [row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?],
                    ))
                },
            )
            .expect("the board");
        assert_eq!(count, 2);
        assert_eq!(bounds, [100.0, 200.0, 900.0, 800.0]);

        // The preview bakes, of the board's chunk alone: no atlas stretched to the region
        assert!(alone.bake_preview());
        let (columns, rows): (i64, i64) = connection
            .query_row("SELECT columns, rows FROM board_preview", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .expect("the preview");
        assert_eq!((columns, rows), (1, 1));
        let dirty: i64 = connection
            .query_row("SELECT count(*) FROM board_preview_dirty", [], |row| {
                row.get(0)
            })
            .expect("the dirty places");
        assert_eq!(dirty, 0);
        drop(alone);

        // Refused: an inside given by an update to a brick that is not a frame
        let refused = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": inner_id, "fields": { "inside": 3 } }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        // The frame deleted, the brick of its region stays: no cascade
        let deleted =
            post_changes(&app, &version, json!([{ "op": "delete", "id": frame_id }])).await;
        assert_eq!(deleted.status, StatusCode::OK);
        let left: i64 = board
            .connect()
            .query_row(
                "SELECT count(*) FROM brick WHERE id = ?1",
                [inner_id],
                |row| row.get(0),
            )
            .expect("counted");
        assert_eq!(left, 1);
    });
}

// A float32 holds a region's own corner, yet its shortest decimal is another place: what is drawn
// at a page's very top was sent live 32 units under it
#[test]
fn sends_a_place_of_a_region_whole_when_a_float32_holds_it() {
    let (_, top) = inside_origin(1);
    assert!(f64::from(top as f32) == top, "held by a float32");
    assert_eq!(json_place(top), json!(top as i64));

    // On the board, a float32 is still read as the NestJS API read it
    assert_eq!(json_place(f64::from(0.1_f32)), json!(0.1));
}
