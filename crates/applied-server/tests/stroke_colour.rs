// A border's own colour (docs/specs/stroke-colour.md) through the server: a board of before keeps
// every border following its brick's colour; one given through /v1 is stored, sent live and baked
// into the chunk apart from the text's, Ink (0) told apart from none (null); null gives the border
// back; a brick with one colour refuses it, and a colour that is not the board's is refused.

use crate::common;

use applied_contracts::chunk::decode_chunk;
use applied_server::db::{MIGRATIONS, migrate, migrate_with};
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

// A brick's two colours: its text's, its border's own
fn colours(connection: &Connection, id: i64) -> (i64, Option<i64>) {
    connection
        .query_row(
            "SELECT color, stroke_color FROM brick WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("a brick")
}

#[test]
fn keeps_every_border_of_a_board_of_before_in_its_bricks_colour() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == "20270118000000_stroke_colour.sql")
        .expect("the migration");
    migrate_with(&mut connection, &MIGRATIONS[..at]).expect("migrated before it");
    connection
        .execute(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, color, cell_x, cell_y)
             VALUES (0, 0, 200, 120, 4, 1, 1, 'Avant', 3, 0, 6, 0, 0)",
            [],
        )
        .expect("a brick");
    connection
        .execute(
            "INSERT INTO brick_change (seq, brick_id, op, x) VALUES (1, 1, 0, 0)",
            [],
        )
        .expect("a change");

    migrate(&mut connection).expect("migrated");

    assert_eq!(colours(&connection, 1), (6, None));
    let logged: Option<i64> = connection
        .query_row(
            "SELECT stroke_color FROM brick_change WHERE seq = 1",
            [],
            |row| row.get(0),
        )
        .expect("the change");
    assert_eq!(logged, None);
}

#[test]
fn stores_sends_and_bakes_a_border_apart_from_its_text() {
    let board = TempBoard::seeded(&Default::default(), &[]);

    serve(&board, async |app| {
        // Through the route first, which needs the writer `Alone` then holds: a hex is numbered
        // on its way in, as a fill's
        let mut custom = plain(400, 0);
        custom["border"] = json!(1);
        custom["strokeColor"] = json!("#E5E7EB");
        let answer = post_changes(
            &app,
            &version_of(&board).to_string(),
            json!([{ "op": "create", "ref": "custom", "brick": custom }]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
        let custom = answer.json()["ids"]["custom"].as_i64().expect("an id");
        let connection = board.connect();
        assert_eq!(colours(&connection, custom), (0, Some(8)));

        let mut alone = Alone::new(&app, &board);
        let mut inked = plain(0, 0);
        inked["border"] = json!(1);
        inked["color"] = json!(6);
        inked["strokeColor"] = json!(0);
        let mut follows = plain(800, 0);
        follows["color"] = json!(3);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "inked", "brick": inked },
                { "op": "create", "ref": "follows", "brick": follows },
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
        let (inked, follows) = (id_of("inked"), id_of("follows"));
        assert_eq!(colours(&connection, inked), (6, Some(0)));
        assert_eq!(colours(&connection, follows), (3, None));

        // Live: given where there is one, Ink included, nothing where there is none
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
        assert_eq!(live(inked)["strokeColor"], json!(0));
        assert!(live(follows).get("strokeColor").is_none());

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
            (chunk.bricks.color[i], chunk.bricks.stroke_color[i])
        };
        assert_eq!(baked(inked), (6, Some(0)));
        assert_eq!(baked(custom), (0, Some(8)));
        assert_eq!(baked(follows), (3, None));

        // Another field leaves it, null gives the border back
        alone.save(
            version_of(&board),
            json!([{ "op": "update", "id": inked, "fields": { "color": 2 } }]),
        );
        assert_eq!(colours(&connection, inked), (2, Some(0)));
        alone.save(
            version_of(&board),
            json!([{ "op": "update", "id": inked, "fields": { "strokeColor": null } }]),
        );
        assert_eq!(colours(&connection, inked), (2, None));

        // Refused through the route, the writer given back: on a free text, and for a colour the board has not
        drop(alone);
        let mut text = plain(0, 400);
        text["shape"] = json!(4);
        text["fill"] = json!(0);
        text["border"] = json!(0);
        text["strokeColor"] = json!(1);

        for (change, words) in [
            (
                json!({ "op": "create", "ref": "t", "brick": text }),
                "no colour of its own for its border",
            ),
            (
                json!({ "op": "update", "id": inked, "fields": { "strokeColor": 99 } }),
                "not one of the board's colours",
            ),
        ] {
            let answer = post_changes(&app, &version_of(&board).to_string(), json!([change])).await;
            assert_eq!(answer.status, StatusCode::BAD_REQUEST);
            assert!(
                answer.json().to_string().contains(words),
                "{}",
                answer.json()
            );
        }
    });
}
