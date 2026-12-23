// A look past a brick's columns (docs/specs/inspector-looks.md) through the server: a board of before
// has none; one given through /v1 is stored as it is written, logged, sent live and baked into the
// chunk; '' gives today's look back; a text that is not a look's, and a colour that is not the
// board's, are refused and nothing is kept.

use crate::common;

use applied_contracts::chunk::decode_chunk;
use applied_server::db::{MIGRATIONS, migrate, migrate_with};
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, gunzip, plain, post_changes, serve, stored_chunk};
use rusqlite::Connection;
use serde_json::{Value, json};

const STYLE: &str = "fills:l,90,0,2,100,100,4,40 corners:24,24,0,0 sides:b effects:i,0,1,0,0,1,45";

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

// A brick's look past its columns
fn style(connection: &Connection, id: i64) -> String {
    connection
        .query_row("SELECT style_more FROM brick WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .expect("a brick")
}

// The same, and the one its last change logged: read while the baker cannot bake, as a bake empties the log
fn styles(connection: &Connection, id: i64) -> (String, String) {
    connection
        .query_row(
            "SELECT style_more, (SELECT style_more FROM brick_change WHERE brick_id = ?1 ORDER BY seq DESC LIMIT 1)
             FROM brick WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("a brick")
}

#[test]
fn gives_none_to_a_board_of_before() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == "20270130000000_style_more.sql")
        .expect("the migration");
    migrate_with(&mut connection, &MIGRATIONS[..at]).expect("migrated before it");
    connection
        .execute_batch(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, color, cell_x, cell_y)
             VALUES (0, 0, 200, 120, 4, 1, 1, 'Avant', 3, 0, 6, 0, 0);
             INSERT INTO brick_change (seq, brick_id, op, x) VALUES (1, 1, 0, 0);",
        )
        .expect("a brick");

    migrate(&mut connection).expect("migrated");

    assert_eq!(styles(&connection, 1), (String::new(), String::new()));
}

#[test]
fn stores_sends_and_bakes_a_look() {
    let board = TempBoard::seeded(&Default::default(), &[]);

    serve(&board, async |app| {
        let connection = board.connect();
        let mut alone = Alone::new(&app, &board);
        let mut styled = plain(0, 0);
        styled["styleMore"] = json!(STYLE);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "styled", "brick": styled },
                { "op": "create", "ref": "bare", "brick": plain(400, 0) },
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
        let (styled, bare) = (id_of("styled"), id_of("bare"));
        assert_eq!(styles(&connection, styled), (STYLE.into(), STYLE.into()));
        assert_eq!(styles(&connection, bare), (String::new(), String::new()));

        // Live: given where there is one, nothing where there is none
        let described = describe(&app).await;
        let live = |id: i64| -> Value {
            described["live"]
                .as_array()
                .expect("live")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(live(styled)["styleMore"], json!(STYLE));
        assert!(live(bare).get("styleMore").is_none());

        // Baked the same
        alone.bake();
        let bytes = gunzip(&stored_chunk(&connection, 0, 0).expect("the chunk"));
        let chunk = decode_chunk(&bytes).expect("decoded");
        let baked = |id: i64| {
            let i = chunk
                .ids
                .iter()
                .position(|&each| each == id as u64)
                .expect("in the chunk");
            chunk.bricks.style_more[i].clone()
        };
        assert_eq!(baked(styled), STYLE);
        assert_eq!(baked(bare), "");

        // Another field leaves it, '' gives today's look back
        alone.save(
            version_of(&board),
            json!([{ "op": "update", "id": styled, "fields": { "fill": 2 } }]),
        );
        assert_eq!(styles(&connection, styled).0, STYLE);
        alone.save(
            version_of(&board),
            json!([{ "op": "update", "id": styled, "fields": { "styleMore": "" } }]),
        );
        assert_eq!(styles(&connection, styled), (String::new(), String::new()));

        // Refused through the route, the writer given back
        drop(alone);

        for (style, words) in [
            ("sides:trbl", "not a look's settings"),
            ("fills:c,99,100", "not one of the board's colours"),
            ("effects:d,0,0,0,0,99,100", "not one of the board's colours"),
        ] {
            let change =
                json!([{ "op": "update", "id": styled, "fields": { "styleMore": style } }]);
            let answer = post_changes(&app, &version_of(&board).to_string(), change).await;
            assert_eq!(answer.status, StatusCode::BAD_REQUEST, "{style}");
            assert!(
                answer.json().to_string().contains(words),
                "{}",
                answer.json()
            );
        }

        // The writer given back, the baker may bake at any time and empty the log: the brick alone is read, and after a
        // bake, so that a slow computer sees nothing that a fast one does not
        Alone::new(&app, &board).bake();
        assert_eq!(style(&connection, styled), "");
    });
}
