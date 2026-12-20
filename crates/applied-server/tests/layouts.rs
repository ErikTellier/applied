// Layouts (docs/specs/container-layout.md): a frame carries a layout, packed in one integer, and
// only a frame may. The server keeps it, sends it live and bakes it in the frame's chunk; it never
// lays the children out itself, the page sending their moves in the same batch.

use crate::common;

use applied_contracts::brick::SHAPE_FRAME;
use applied_contracts::chunk::decode_chunk;
use applied_contracts::layout::{DEFAULT_LAYOUT, LAYOUT_GRID, Layout, pack_layout};
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, gunzip, plain, post_changes, serve, stored_chunk};
use serde_json::{Value, json};

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

fn stored_layout(board: &TempBoard, id: i64) -> i64 {
    board
        .connect()
        .query_row("SELECT layout FROM brick WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .expect("a layout")
}

fn frame(layout: u32) -> Value {
    json!({
        "x": 100, "y": 200, "width": 400, "height": 300, "fill": 0, "border": 1,
        "dashed": false, "text": "Customer", "textSize": 1, "shape": SHAPE_FRAME,
        "layout": layout,
    })
}

#[test]
fn keeps_a_frames_layout_sends_it_live_bakes_it_and_refuses_it_elsewhere() {
    let board = TempBoard::new();
    let column = pack_layout(DEFAULT_LAYOUT);
    let grid = pack_layout(Layout {
        mode: LAYOUT_GRID,
        gap: 4,
        padding: 3,
        columns: 12,
        children: 3,
        direction: 0,
        free: false,
    });

    serve(&board, async |app| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        let version = version_of(&board).to_string();

        // Refused: a layout on a brick that is not a frame
        let mut boxed = plain(100, 200);
        boxed["layout"] = json!(column);
        let refused = post_changes(
            &app,
            &version,
            json!([{ "op": "create", "ref": "a", "brick": boxed }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        // Refused: a value no layout packs to (a seventh mode among them), past the range, or not
        // a whole number
        for wrong in [
            json!(1 | (5 << 2)),
            json!(3 | (1 << 13)),
            json!(1 << 15),
            json!(-1),
            json!(1.5),
            json!((11 << 7) | 1),
            json!(4),
        ] {
            let mut framed = frame(0);
            framed["layout"] = wrong.clone();
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "create", "ref": "a", "brick": framed }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{wrong}");
        }

        // Saved as the route saves it, the baker not told: the frame stays live until baked here
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "frame", "brick": frame(grid) },
                { "op": "create", "ref": "row", "brick": plain(120, 220) },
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
        let frame_id = id_of("frame");
        let row_id = id_of("row");
        assert_eq!(stored_layout(&board, frame_id), i64::from(grid));
        assert_eq!(stored_layout(&board, row_id), 0);

        // Live: the frame with its layout, the other brick without one
        let live = describe(&app).await["live"].clone();
        let brick_of = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(brick_of(frame_id)["layout"], json!(grid));
        assert!(brick_of(row_id).get("layout").is_none());

        // Baked: the frame's layout read back from its chunk, the brick's none; the server moved
        // nothing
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
        assert_eq!(chunk.bricks.layout[at(frame_id)], grid);
        assert_eq!(chunk.bricks.layout[at(row_id)], 0);
        assert_eq!(
            (chunk.bricks.x[at(row_id)], chunk.bricks.y[at(row_id)]),
            (120.0, 220.0)
        );
        drop(alone);

        // Refused: a layout given by an update to a brick that is not a frame, or a frame with
        // one made another shape
        let refused = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": row_id, "fields": { "layout": column } }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
        let refused = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": frame_id, "fields": { "shape": 0 } }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
        assert_eq!(stored_layout(&board, frame_id), i64::from(grid));

        // Changed, then taken away by an update to 0
        let changed = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": frame_id, "fields": { "layout": column } }]),
        )
        .await;
        assert_eq!(changed.status, StatusCode::OK);
        assert_eq!(stored_layout(&board, frame_id), i64::from(column));
        let cleared = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": frame_id, "fields": { "layout": 0 } }]),
        )
        .await;
        assert_eq!(cleared.status, StatusCode::OK);
        assert_eq!(stored_layout(&board, frame_id), 0);
        let live = describe(&app).await["live"].clone();
        let entry = live
            .as_array()
            .expect("live bricks")
            .iter()
            .find(|entry| entry["id"] == json!(frame_id))
            .expect("live")
            .clone();
        assert!(entry["brick"].get("layout").is_none());
    });
}
