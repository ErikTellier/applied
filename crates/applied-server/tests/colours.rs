// A board's own colours (docs/specs/free-values.md): POST /v1/board/colours numbers a colour once,
// a batch may name a brick's fill or colour by its hex, and the description lists them. An id the
// board does not hold is refused, and an arrow keeps the theme's colours.

use crate::common;

use applied_contracts::brick::Bricks;
use common::{TempBoard, describe, plain, post_changes, send_json, serve};
use serde_json::json;

#[test]
fn numbers_a_colour_once_and_paints_a_brick_with_it_by_its_hex_or_its_id() {
    let board = TempBoard::seeded(&Bricks::default(), &[]);
    let version: i64 = board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version");

    serve(&board, async |app| {
        // Numbered once: the same hex answers the same id
        let first = send_json(
            &app,
            "POST",
            "/v1/board/colours",
            &json!({ "rgba": "#0b5fff" }),
        )
        .await;
        assert_eq!(first.status.as_u16(), 200);
        assert_eq!(first.json(), json!({ "id": 8, "rgba": "#0B5FFF" }));
        let again = send_json(
            &app,
            "POST",
            "/v1/board/colours",
            &json!({ "rgba": "#0B5FFFFF" }),
        )
        .await;
        assert_eq!(again.json(), json!({ "id": 8, "rgba": "#0B5FFF" }));

        // Not a colour
        let wrong = send_json(
            &app,
            "POST",
            "/v1/board/colours",
            &json!({ "rgba": "blue" }),
        )
        .await;
        assert_eq!(wrong.status.as_u16(), 400);

        // A brick by the id, another by a new hex, which the board then holds
        let mut by_id = plain(0, 0);
        by_id["fill"] = json!(8);
        let mut by_hex = plain(200, 0);
        by_hex["fill"] = json!("#FF000080");
        by_hex["color"] = json!("#0B5FFF");
        let saved = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "a", "brick": by_id },
                { "op": "create", "ref": "b", "brick": by_hex },
            ]),
        )
        .await;
        assert_eq!(saved.status.as_u16(), 200, "{:?}", saved.json());

        let body = describe(&app).await;
        assert_eq!(
            body["colours"],
            json!([{ "id": 8, "rgba": "#0B5FFF" }, { "id": 9, "rgba": "#FF000080" }])
        );
        let bricks = board.connect();
        let paints: Vec<(i64, i64)> = bricks
            .prepare("SELECT fill, color FROM brick ORDER BY x")
            .expect("prepare")
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        assert_eq!(paints, [(8, 0), (9, 8)]);

        // An id the board does not hold, and an arrow in a colour not of the theme
        let mut unknown = plain(400, 0);
        unknown["fill"] = json!(40);
        let refused = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "create", "ref": "c", "brick": unknown }]),
        )
        .await;
        assert_eq!(refused.status.as_u16(), 400);
        assert!(
            refused.json()["message"]
                .as_str()
                .is_some_and(|message| message.contains("not one of the board's colours")),
            "{:?}",
            refused.json()
        );
    });
}
