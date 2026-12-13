// Roles (docs/specs/diagram-pages.md, Technical requirements › Data): a brick and an arrow carry a
// role, one byte, 0 for none, whose meaning is its page's type's. The server keeps it, logs it with
// each change so the live bricks and arrows carry it, sends it live and bakes it into the brick's
// chunk and the arrows' snapshot; an update of the role and the update the page's undo sends back
// leave the role as it was; a role past 255 is refused with the contracts' message.

mod common;

use applied_contracts::arrow::decode_arrows;
use applied_contracts::chunk::{CHUNK_VERSION, decode_chunk};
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

// A brick with the role given, as a batch carries it
fn with_role(x: i64, role: u8) -> Value {
    let mut brick = plain(x, 200);
    brick["role"] = json!(role);
    brick
}

// An arrow from the brick created by reference `from` to a free point, with the role given
fn arrow_with_role(from: &str, role: u8) -> Value {
    json!({
        "start": { "brick": from, "side": 1, "at": 0.5, "x": 220, "y": 230 },
        "end": { "brick": null, "side": 3, "at": 0.5, "x": 600, "y": 230 },
        "width": 1,
        "dashed": false,
        "bends": [],
        "role": role,
    })
}

// The role of a brick in its baked chunk (0, 0)
fn baked_brick_role(connection: &Connection, id: i64) -> u8 {
    let chunk = decode_chunk(&gunzip(&stored_chunk(connection, 0, 0).expect("the chunk")))
        .expect("decoded");
    let at = chunk
        .ids
        .iter()
        .position(|&each| each == id as u64)
        .expect("in the chunk");

    chunk.bricks.role[at]
}

// The role of an arrow in the arrows' baked snapshot
fn baked_arrow_role(connection: &Connection, id: i64) -> u8 {
    let bytes: Vec<u8> = connection
        .query_row("SELECT bytes FROM board_arrows", [], |row| row.get(0))
        .expect("a snapshot");
    let (ids, arrows) = decode_arrows(&gunzip(&bytes)).expect("decoded");
    let at = ids
        .iter()
        .position(|&each| each == id as u64)
        .expect("in the snapshot");

    arrows[at].role
}

// The live entry of a brick (`live`) or an arrow (`liveArrows`) by id
fn live_of(described: &Value, list: &str, id: i64) -> Value {
    described[list]
        .as_array()
        .expect("a live list")
        .iter()
        .find(|entry| entry["id"] == json!(id))
        .expect("live")
        .clone()
}

#[test]
fn keeps_a_role_logs_it_sends_it_live_bakes_it_and_undoes_its_change() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        let version = version_of(&board).to_string();

        // Refused with the contracts' message: a role is one byte
        let mut too_high = plain(100, 200);
        too_high["role"] = json!(256);

        for change in [
            json!({ "op": "create", "ref": "a", "brick": too_high }),
            json!({ "op": "update", "id": 1, "fields": { "role": -1 } }),
        ] {
            let refused = post_changes(&app, &version, json!([change])).await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST);
            let said = refused.json()["message"].to_string();
            assert!(said.contains("not an integer from 0 to 255"), "{said}");
        }

        // A table, a brick of no role and a relation, saved as the route saves them
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "table", "brick": with_role(100, 7) },
                { "op": "create", "ref": "note", "brick": plain(900, 200) },
                { "op": "create", "kind": "arrow", "ref": "relation", "arrow": arrow_with_role("table", 7) },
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
        let (table, note, relation) = (id_of("table"), id_of("note"), id_of("relation"));
        let connection = board.connect();
        let stored = |table_name: &str, id: i64| -> i64 {
            connection
                .query_row(
                    &format!("SELECT role FROM {table_name} WHERE id = ?1"),
                    [id],
                    |row| row.get(0),
                )
                .expect("a role")
        };
        assert_eq!((stored("brick", table), stored("brick", note)), (7, 0));
        assert_eq!(stored("arrow", relation), 7);

        // Live: each with its role, from the change log
        let described = describe(&app).await;
        assert_eq!(
            live_of(&described, "live", table)["brick"]["role"],
            json!(7)
        );
        assert_eq!(live_of(&described, "live", note)["brick"]["role"], json!(0));
        assert_eq!(
            live_of(&described, "liveArrows", relation)["arrow"]["role"],
            json!(7)
        );

        // Baked: read back from the chunk, of this version, and from the arrows' snapshot
        alone.bake();
        let chunk = gunzip(&stored_chunk(&connection, 0, 0).expect("the chunk"));
        assert_eq!(&chunk[4..8], &CHUNK_VERSION.to_le_bytes());
        assert_eq!(baked_brick_role(&connection, table), 7);
        assert_eq!(baked_brick_role(&connection, note), 0);
        assert_eq!(baked_arrow_role(&connection, relation), 7);

        // The role changed, then the change undone as the page's history undoes it: the fields as
        // they were sent back
        let version = version_of(&board);
        alone.save(
            version,
            json!([
                { "op": "update", "id": table, "fields": { "role": 3 } },
                { "op": "update", "kind": "arrow", "id": relation, "fields": { "role": 3 } },
            ]),
        );
        let logged: i64 = connection
            .query_row(
                "SELECT role FROM brick_change WHERE brick_id = ?1 ORDER BY seq DESC LIMIT 1",
                [table],
                |row| row.get(0),
            )
            .expect("a change");
        assert_eq!(logged, 3);
        let described = describe(&app).await;
        assert_eq!(
            live_of(&described, "live", table)["brick"]["role"],
            json!(3)
        );
        assert_eq!(
            live_of(&described, "liveArrows", relation)["arrow"]["role"],
            json!(3)
        );

        alone.save(
            version,
            json!([
                { "op": "update", "id": table, "fields": { "role": 7 } },
                { "op": "update", "kind": "arrow", "id": relation, "fields": { "role": 7 } },
            ]),
        );
        let described = describe(&app).await;
        assert_eq!(
            live_of(&described, "live", table)["brick"]["role"],
            json!(7)
        );
        assert_eq!(
            live_of(&described, "liveArrows", relation)["arrow"]["role"],
            json!(7)
        );
        alone.bake();
        assert_eq!(baked_brick_role(&connection, table), 7);
        assert_eq!(baked_arrow_role(&connection, relation), 7);

        // A deletion logs no role, the column being NULL for it
        drop(alone);
        let deleted = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "delete", "id": note }]),
        )
        .await;
        assert_eq!(deleted.status, StatusCode::OK);
        let logged: Option<i64> = connection
            .query_row(
                "SELECT role FROM brick_change WHERE brick_id = ?1 ORDER BY seq DESC LIMIT 1",
                [note],
                |row| row.get(0),
            )
            .expect("a change");
        assert_eq!(logged, None);
    });
}
