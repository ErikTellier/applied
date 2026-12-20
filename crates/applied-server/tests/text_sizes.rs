// A text of its own size (docs/specs/free-values.md): a change gives it in board units, the store
// keeps it with the preset of its band, the live bricks and the baked chunk carry it, a preset's
// size is stored as that preset, and a preset alone clears it.

use crate::common;

use applied_contracts::brick::Bricks;
use applied_contracts::chunk::decode_chunk;
use common::{Alone, TempBoard, describe, gunzip, plain, serve, stored_chunk};
use serde_json::json;

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

fn stored(board: &TempBoard, id: i64) -> (i64, i64) {
    board
        .connect()
        .query_row(
            "SELECT text_size, text_px FROM brick WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("a text size")
}

#[test]
fn keeps_a_text_of_its_own_size_live_and_baked_and_a_preset_clears_it() {
    let board = TempBoard::seeded(&Bricks::default(), &[]);

    serve(&board, async |app| {
        let mut alone = Alone::new(&app, &board);
        let mut wide = plain(0, 0);
        wide["textPx"] = json!(20);
        let mut preset = plain(300, 0);
        preset["textPx"] = json!(24);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "wide", "brick": wide },
                { "op": "create", "ref": "preset", "brick": preset },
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
        let (wide_id, preset_id) = (id_of("wide"), id_of("preset"));

        // 20 units: L's band (18) with a size of its own; 24 units: XL itself
        assert_eq!(stored(&board, wide_id), (2, 20));
        assert_eq!(stored(&board, preset_id), (3, 0));

        // Live: the size only where the brick has one of its own
        let live = describe(&app).await["live"].clone();
        let brick_of = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(brick_of(wide_id)["textPx"], json!(20));
        assert!(brick_of(preset_id).get("textPx").is_none());

        // Baked: read back from the chunk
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
        assert_eq!(
            (
                chunk.bricks.text_size[at(wide_id)],
                chunk.bricks.text_px[at(wide_id)]
            ),
            (2, 20)
        );
        assert_eq!(chunk.bricks.text_px[at(preset_id)], 0);

        // A preset alone clears the size
        let cleared = alone.save(
            version_of(&board),
            json!([{ "op": "update", "id": wide_id, "fields": { "textSize": 4 } }]),
        );
        assert!(cleared.ids.is_empty());
        assert_eq!(stored(&board, wide_id), (4, 0));
    });
}
