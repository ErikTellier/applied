// A border of its own width (docs/specs/free-values.md): a change gives it in half units, the
// store keeps it with the preset nearest, the live bricks and the baked chunk carry it, a preset's
// width is stored as that preset, and a preset alone clears it.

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
            "SELECT border, border_width FROM brick WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("a border")
}

#[test]
fn keeps_a_border_of_its_own_width_live_and_baked_and_a_preset_clears_it() {
    let board = TempBoard::seeded(&Bricks::default(), &[]);

    serve(&board, async |app| {
        let mut alone = Alone::new(&app, &board);
        let mut wide = plain(0, 0);
        wide["borderWidth"] = json!(4);
        let mut preset = plain(300, 0);
        preset["borderWidth"] = json!(6);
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

        // 2 units: the thin preset with a width of its own; 3 units: the thick preset itself
        assert_eq!(stored(&board, wide_id), (1, 4));
        assert_eq!(stored(&board, preset_id), (2, 0));

        // Live: the width only where the brick has one of its own
        let live = describe(&app).await["live"].clone();
        let brick_of = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(brick_of(wide_id)["borderWidth"], json!(4));
        assert!(brick_of(preset_id).get("borderWidth").is_none());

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
                chunk.bricks.border[at(wide_id)],
                chunk.bricks.border_width[at(wide_id)]
            ),
            (1, 4)
        );
        assert_eq!(chunk.bricks.border_width[at(preset_id)], 0);

        // A preset alone clears the width
        let cleared = alone.save(
            version_of(&board),
            json!([{ "op": "update", "id": wide_id, "fields": { "border": 2 } }]),
        );
        assert!(cleared.ids.is_empty());
        assert_eq!(stored(&board, wide_id), (2, 0));
    });
}
