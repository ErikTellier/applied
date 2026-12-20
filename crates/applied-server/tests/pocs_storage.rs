// The storage of the Figma-like POCs (docs/specs/figma-like-pocs.md, the Storage): a brick's font,
// line height, shadow, sizing, image fit and dotted border, a frame's free gap and padding, an
// arrow's stroke width, label size, line height and dotted line. A board of before keeps its rows,
// every new value 0 (acceptance 1); every new value given through /v1 is stored, sent live and
// baked into the chunk (version 21) and the arrows' snapshot (version 11) (acceptance 2); a change
// giving the dashes alone undoes the dots, one giving the dots alone keeps the rest.

use crate::common;

use applied_contracts::arrow::{ARROWS_VERSION, decode_arrows};
use applied_contracts::brick::{
    Bricks, DASH_DASHED, DASH_DOTTED, SIZING_FILL, SIZING_HUG, Shadow, font_of, pack_shadow,
    sizing_of,
};
use applied_contracts::chunk::{CHUNK_VERSION, decode_chunk};
use applied_contracts::layout::{DEFAULT_LAYOUT, Layout, pack_layout, unpack_layout};
use applied_server::db::{MIGRATIONS, migrate, migrate_with};
use common::{Alone, TempBoard, describe, get, gunzip, plain, serve, stored_chunk};
use rusqlite::Connection;
use serde_json::{Value, json};

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

// The POCs' columns of a brick: font, line_height, shadow, sizing, image_fit, dashed
fn brick_row(connection: &Connection, id: i64) -> [i64; 6] {
    connection
        .query_row(
            "SELECT font, line_height, shadow, sizing, image_fit, dashed FROM brick WHERE id = ?1",
            [id],
            |row| {
                Ok([
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ])
            },
        )
        .expect("a brick")
}

// The POCs' columns of an arrow: line_width, text_px, line_height, dashed
fn arrow_row(connection: &Connection, id: i64) -> [i64; 4] {
    connection
        .query_row(
            "SELECT line_width, text_px, line_height, dashed FROM arrow WHERE id = ?1",
            [id],
            |row| Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?]),
        )
        .expect("an arrow")
}

#[test]
fn keeps_a_board_of_before_every_new_value_0_and_takes_a_dotted_line() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == "20270114000000_pocs_storage.sql")
        .expect("the POCs' migration");
    migrate_with(&mut connection, &MIGRATIONS[..at]).expect("migrated before the POCs");
    connection
        .execute(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, border_width, text_px, cell_x, cell_y)
             VALUES (0, 0, 200, 120, 4, 1, 1, 'Avant', 3, 0, 4, 20, 0, 0)",
            [],
        )
        .expect("a brick");
    connection
        .execute(
            "INSERT INTO arrow (start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed)
             VALUES (1, 1, 0.5, 200, 60, NULL, 0, 0, 400, 60, 2, 1)",
            [],
        )
        .expect("an arrow");
    connection
        .execute(
            "INSERT INTO brick_change (seq, brick_id, op, x) VALUES (1, 1, 0, 0)",
            [],
        )
        .expect("a change");

    migrate(&mut connection).expect("migrated");

    // Kept as it was: dashed, its own width and text size, no POC value
    assert_eq!(brick_row(&connection, 1), [0, 0, 0, 0, 0, 1]);
    let kept: (i64, i64, String) = connection
        .query_row(
            "SELECT border_width, text_px, text FROM brick WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("the brick");
    assert_eq!(kept, (4, 20, "Avant".to_owned()));
    assert_eq!(arrow_row(&connection, 1), [0, 0, 0, 1]);
    let logged: (i64, i64) = connection
        .query_row(
            "SELECT font, shadow FROM brick_change WHERE seq = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("the change");
    assert_eq!(logged, (0, 0));

    // The indexes rebuilt with the tables
    let indexes: i64 = connection
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name IN
             ('brick_cell_idx', 'brick_ord_idx', 'brick_inside_idx', 'arrow_inside_idx',
              'arrow_start_arrow_idx', 'arrow_end_arrow_idx')",
            [],
            |row| row.get(0),
        )
        .expect("indexes");
    assert_eq!(indexes, 6);

    // A dotted border and a dotted line are taken now, and the ids go on
    connection
        .execute("UPDATE brick SET dashed = 2 WHERE id = 1", [])
        .expect("dotted");
    connection
        .execute("UPDATE arrow SET dashed = 2 WHERE id = 1", [])
        .expect("dotted");
    let id: i64 = connection
        .query_row(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y)
             VALUES (0, 0, 40, 40, 0, 0, 0, '', 1, 0, 0) RETURNING id",
            [],
            |row| row.get(0),
        )
        .expect("a brick");
    assert_eq!(id, 2);
}

#[test]
fn round_trips_every_new_value_live_and_baked() {
    let board = TempBoard::seeded(&Bricks::default(), &[]);

    serve(&board, async |app| {
        let mut alone = Alone::new(&app, &board);
        let shadow = pack_shadow(Shadow {
            x: -4,
            y: 6,
            blur: 12,
            color: 200,
        });
        let sizing = sizing_of(SIZING_HUG, SIZING_FILL);
        let font = font_of(2, 3);
        let mut styled = plain(0, 0);
        styled["border"] = json!(1);
        styled["font"] = json!(font);
        styled["lineHeight"] = json!(150);
        styled["shadow"] = json!(shadow);
        styled["sizing"] = json!(sizing);
        styled["imageFit"] = json!(1);
        styled["dotted"] = json!(true);
        let free = pack_layout(Layout {
            gap: 40,
            padding: 255,
            free: true,
            ..DEFAULT_LAYOUT
        });
        let mut frame = plain(400, 0);
        frame["shape"] = json!(5);
        frame["layout"] = json!(free);
        frame["sizing"] = json!(sizing_of(SIZING_HUG, SIZING_HUG));
        let arrow = json!({
            "start": { "brick": "styled", "side": 1, "at": 0.5, "x": 120, "y": 30 },
            "end": { "brick": null, "side": 0, "at": 0, "x": 300, "y": 30 },
            "width": 1, "dashed": false, "bends": [],
            "lineWidth": 5, "textPx": 18, "lineHeight": 120, "dotted": true,
        });
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "styled", "brick": styled },
                { "op": "create", "ref": "frame", "brick": frame },
                { "op": "create", "kind": "arrow", "ref": "line", "arrow": arrow },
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
        let (styled_id, frame_id, line_id) = (id_of("styled"), id_of("frame"), id_of("line"));

        // Stored: the dots as dashed 2
        let connection = board.connect();
        assert_eq!(
            brick_row(&connection, styled_id),
            [
                i64::from(font),
                150,
                i64::from(shadow),
                i64::from(sizing),
                1,
                i64::from(DASH_DOTTED)
            ]
        );
        let layout: i64 = connection
            .query_row(
                "SELECT layout FROM brick WHERE id = ?1",
                [frame_id],
                |row| row.get(0),
            )
            .expect("a layout");
        assert_eq!(layout, i64::from(free));
        assert_eq!(arrow_row(&connection, line_id), [5, 18, 120, 2]);

        // Live: each value where it is given, nothing where it is not
        let described = describe(&app).await;
        let live_of = |list: &str, key: &str, id: i64| -> Value {
            described[list]
                .as_array()
                .expect("live")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")[key]
                .clone()
        };
        let live = live_of("live", "brick", styled_id);
        assert_eq!(live["font"], json!(font));
        assert_eq!(live["lineHeight"], json!(150));
        assert_eq!(live["shadow"], json!(shadow));
        assert_eq!(live["sizing"], json!(sizing));
        assert_eq!(live["imageFit"], json!(1));
        assert_eq!(
            (&live["dashed"], &live["dotted"]),
            (&json!(true), &json!(true))
        );
        let live_frame = live_of("live", "brick", frame_id);
        assert_eq!(live_frame["layout"], json!(free));
        for name in ["font", "lineHeight", "shadow", "imageFit", "dotted"] {
            assert!(live_frame.get(name).is_none(), "{name}");
        }
        let live_line = live_of("liveArrows", "arrow", line_id);
        assert_eq!(live_line["lineWidth"], json!(5));
        assert_eq!(live_line["textPx"], json!(18));
        assert_eq!(live_line["lineHeight"], json!(120));
        assert_eq!(live_line["dotted"], json!(true));

        // Baked: the chunk of version 21 and the arrows' snapshot of version 11 carry them
        alone.bake();
        let bytes = gunzip(&stored_chunk(&connection, 0, 0).expect("the chunk"));
        assert_eq!(&bytes[4..8], &CHUNK_VERSION.to_le_bytes());
        let chunk = decode_chunk(&bytes).expect("decoded");
        let at = |id: i64| {
            chunk
                .ids
                .iter()
                .position(|&each| each == id as u64)
                .expect("in the chunk")
        };
        let (s, f) = (at(styled_id), at(frame_id));
        assert_eq!(chunk.bricks.font[s], font);
        assert_eq!(chunk.bricks.line_height[s], 150);
        assert_eq!(chunk.bricks.shadow[s], shadow);
        assert_eq!(chunk.bricks.sizing[s], sizing);
        assert_eq!(chunk.bricks.image_fit[s], 1);
        assert_eq!(chunk.bricks.dashed[s], DASH_DOTTED);
        assert_eq!(chunk.bricks.layout[f], free);
        assert_eq!(
            (unpack_layout(free).gap, unpack_layout(free).padding),
            (40, 255)
        );
        assert_eq!(chunk.bricks.sizing[f], sizing_of(SIZING_HUG, SIZING_HUG));
        assert_eq!(chunk.bricks.shadow[f], 0);

        let rev = describe(&app).await["arrows"]["rev"]
            .as_i64()
            .expect("a revision");
        let version = version_of(&board);
        let answer = get(&app, &format!("/v1/board/{version}/arrows/{rev}"), &[]).await;
        assert_eq!(&answer.body[4..8], &ARROWS_VERSION.to_le_bytes());
        let (ids, snapshot) = decode_arrows(&answer.body).expect("a snapshot");
        let line = &snapshot[ids
            .iter()
            .position(|&id| id == line_id as u64)
            .expect("the line")];
        assert_eq!(
            (
                line.line_width,
                line.text_px,
                line.line_height,
                line.dotted,
                line.dashed
            ),
            (5, 18, 120, true, true)
        );

        // The dashes alone undo the dots; the dots alone keep the rest
        alone.save(
            version_of(&board),
            json!([
                { "op": "update", "id": styled_id, "fields": { "dashed": true } },
                { "op": "update", "kind": "arrow", "id": line_id, "fields": { "dashed": false } },
            ]),
        );
        assert_eq!(brick_row(&connection, styled_id)[5], i64::from(DASH_DASHED));
        assert_eq!(arrow_row(&connection, line_id), [5, 18, 120, 0]);
        alone.save(
            version_of(&board),
            json!([
                { "op": "update", "id": styled_id, "fields": { "dotted": true, "shadow": 0 } },
                { "op": "update", "kind": "arrow", "id": line_id, "fields": { "dotted": true, "lineWidth": 0 } },
            ]),
        );
        assert_eq!(
            brick_row(&connection, styled_id),
            [
                i64::from(font),
                150,
                0,
                i64::from(sizing),
                1,
                i64::from(DASH_DOTTED)
            ]
        );
        assert_eq!(arrow_row(&connection, line_id), [0, 18, 120, 2]);
    });
}
