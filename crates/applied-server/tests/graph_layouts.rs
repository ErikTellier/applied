// Graph layouts (docs/specs/auto-layout.md): a frame set to Tree, Layers or Radial carries its
// mode's high bit (13) and its direction (14) in the same packed layout as a Column. The server
// keeps it through the changes API, sends it live and bakes it in the frame's chunk; it refuses a
// seventh mode and a sixteenth bit, as the page does.

use crate::common;

use applied_contracts::brick::SHAPE_FRAME;
use applied_contracts::chunk::decode_chunk;
use applied_contracts::layout::{
    DEFAULT_LAYOUT, DIRECTION_RIGHT, LAYOUT_LAYERS, LAYOUT_RADIAL, LAYOUT_TREE, Layout,
    pack_layout, unpack_layout,
};
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, gunzip, post_changes, serve, stored_chunk};
use serde_json::{Value, json};

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

fn stored_layout(board: &TempBoard, id: i64) -> u32 {
    board
        .connect()
        .query_row("SELECT layout FROM brick WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .expect("a layout")
}

fn frame(layout: Value) -> Value {
    json!({
        "x": 100, "y": 200, "width": 400, "height": 300, "fill": 0, "border": 1,
        "dashed": false, "text": "", "textSize": 1, "shape": SHAPE_FRAME,
        "layout": layout,
    })
}

#[test]
fn keeps_a_graph_layout_with_its_direction_and_refuses_a_seventh_mode() {
    let board = TempBoard::new();
    let tree = pack_layout(Layout {
        mode: LAYOUT_TREE,
        direction: DIRECTION_RIGHT,
        gap: 4,
        ..DEFAULT_LAYOUT
    });
    let layers = pack_layout(Layout {
        mode: LAYOUT_LAYERS,
        ..DEFAULT_LAYOUT
    });
    let radial = pack_layout(Layout {
        mode: LAYOUT_RADIAL,
        ..DEFAULT_LAYOUT
    });
    // A seventh mode (the grid's low bits with the high bit), and a sixteenth bit
    let seventh = 3 | (1 << 13);

    serve(&board, async |app| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        let version = version_of(&board).to_string();

        for wrong in [json!(seventh), json!(1 << 15)] {
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "create", "ref": "a", "brick": frame(wrong.clone()) }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{wrong}");
        }

        // Saved as the route saves it, the baker not told: the frame stays live until baked here
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version_of(&board),
            json!([{ "op": "create", "ref": "graph", "brick": frame(json!(tree)) }]),
        );
        let id = saved.ids[0].1;
        assert_eq!(stored_layout(&board, id), tree);
        let back = unpack_layout(stored_layout(&board, id));
        assert_eq!((back.mode, back.direction, back.gap), (LAYOUT_TREE, 1, 4));

        // Live, then baked: the same value read back from the frame's chunk
        let live = describe(&app).await["live"].clone();
        let entry = live
            .as_array()
            .expect("live bricks")
            .iter()
            .find(|entry| entry["id"] == json!(id))
            .expect("live")
            .clone();
        assert_eq!(entry["brick"]["layout"], json!(tree));
        alone.bake();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&board.connect(), 0, 0).expect("the chunk"),
        ))
        .expect("decoded");
        let at = chunk
            .ids
            .iter()
            .position(|&each| each == id as u64)
            .expect("in the chunk");
        assert_eq!(chunk.bricks.layout[at], tree);
        drop(alone);

        // Changed to Layers, then Radial, by updates through the route; a seventh mode refused
        // and the layout kept
        for layout in [layers, radial] {
            let changed = post_changes(
                &app,
                &version,
                json!([{ "op": "update", "id": id, "fields": { "layout": layout } }]),
            )
            .await;
            assert_eq!(changed.status, StatusCode::OK);
            assert_eq!(stored_layout(&board, id), layout);
        }

        let refused = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": id, "fields": { "layout": seventh } }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
        assert_eq!(
            refused.json()["message"],
            json!("0.fields.layout: not a layout")
        );
        assert_eq!(stored_layout(&board, id), radial);
    });
}
