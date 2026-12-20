// The icons (docs/specs/icon-library.md): an icon is a brick of shape 8 named by its text; its
// name's form, its square sides, its lack of fill and border are checked; it never becomes another
// shape; it is baked in its chunk as it is, and painted in the preview as a light square.

use crate::common;

use applied_contracts::brick::SHAPE_ICON;
use applied_contracts::chunk::decode_chunk;
use axum::http::StatusCode;
use common::{Alone, TempBoard, gunzip, post_changes, serve, stored_chunk};
use serde_json::{Value, json};

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

// An icon of this name and these fields over the default ones: 64 square at (100, 200), Ink
fn icon(name: &str, over: Value) -> Value {
    let mut brick = json!({
        "x": 100, "y": 200, "width": 64, "height": 64, "fill": 0, "border": 0,
        "dashed": false, "text": name, "textSize": 1, "shape": SHAPE_ICON,
    });

    if let (Some(brick), Some(over)) = (brick.as_object_mut(), over.as_object()) {
        for (key, value) in over {
            brick.insert(key.clone(), value.clone());
        }
    }

    brick
}

#[test]
fn makes_an_icon_named_by_its_text_square_and_bakes_it_in_its_chunk() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let version = version_of(&board).to_string();

        // Refused: a name out of form, a fill, a border, sides not equal, a side under 16
        for brick in [
            icon("", json!({})),
            icon("Database", json!({})),
            icon("data base", json!({})),
            icon(&"a".repeat(65), json!({})),
            icon("database", json!({ "fill": 2 })),
            icon("database", json!({ "border": 1 })),
            icon("database", json!({ "width": 80 })),
            icon("database", json!({ "width": 0.5, "height": 0.5 })),
        ] {
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "create", "ref": "a", "brick": brick }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{brick}");
        }

        // A name the library may not hold is kept: it draws as "?"
        let created = post_changes(
            &app,
            &version,
            json!([
                { "op": "create", "ref": "a", "brick": icon("database", json!({ "color": 2 })) },
                { "op": "create", "ref": "b", "brick": icon("no-such-icon-2", json!({ "x": 300 })) },
            ]),
        )
        .await;
        assert_eq!(created.status, StatusCode::OK);
        let id = created.json()["ids"]["a"].as_i64().expect("an id");

        // It never becomes another shape, nor takes a fill or a name out of form
        for fields in [
            json!({ "shape": 0 }),
            json!({ "fill": 1 }),
            json!({ "text": "Hi there" }),
            json!({ "width": 100 }),
        ] {
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "update", "id": id, "fields": fields }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{fields}");
        }

        // Replaced by another icon, resized square
        let replaced = post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": id, "fields": { "text": "server", "width": 96, "height": 96 } }]),
        )
        .await;
        assert_eq!(replaced.status, StatusCode::OK);

        let mut alone = Alone::new(&app, &board);
        alone.bake();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&board.connect(), 0, 0).expect("a chunk"),
        ))
        .expect("decoded");
        assert_eq!(chunk.bricks.shape, vec![SHAPE_ICON, SHAPE_ICON]);
        assert_eq!(chunk.bricks.text, vec!["server", "no-such-icon-2"]);
        assert_eq!(chunk.bricks.width[0], 96.0);
        assert_eq!(chunk.bricks.color[0], 2);
    });
}
