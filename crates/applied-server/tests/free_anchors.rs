// Free anchors (docs/specs/free-anchors.md, Data and API): an arrow's end may sit on another
// arrow, its host, named by id or by the reference of an arrow created earlier in the batch, and a
// free end may be carried, keeping its offset from the other end. The server keeps both, sends
// them live and bakes them into the arrows' snapshot (version 9); it refuses a host that is not
// there, an end on its own arrow, a loop of hosts and a chain of more than 4 arrows. A host
// deleted leaves its guests' ends as they are, as a brick deleted does: the page frees them in
// the same batch.

use crate::common;

use std::sync::Arc;

use applied_contracts::arrow::{ARROWS_VERSION, ArrowEnd, SIDE_E, SIDE_S, decode_arrows};
use applied_contracts::brick::Bricks;
use applied_server::http::App;
use applied_server::seed::generate_bricks;
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, get, post_changes, serve};
use serde_json::{Value, json};

// A server on a board of its own holding a few bricks and no arrow, given its version
fn with_board(test: impl for<'a> AsyncFnOnce(Arc<App>, String, &'a TempBoard)) {
    let bricks: Bricks = generate_bricks(10, 3);
    let board = TempBoard::seeded(&bricks, &[]);
    let version: i64 = board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version");

    serve(&board, async |app| {
        test(app, version.to_string(), &board).await;
    });
}

// An arrow between two ends, as a batch carries it
fn arrow(start: Value, end: Value) -> Value {
    json!({ "start": start, "end": end, "width": 1, "dashed": true, "bends": [] })
}

// An end on brick `brick`'s bottom side
fn on_brick(brick: u64) -> Value {
    json!({ "brick": brick, "side": SIDE_S, "at": 0.5, "x": 100, "y": 60 })
}

// An end on the arrow `host` (an id, or a reference of the batch), `at` along it
fn on_arrow(host: Value, at: f64) -> Value {
    json!({ "brick": null, "side": 0, "at": at, "x": 100, "y": 200, "arrow": host })
}

// A free end, `y` under the other when carried
fn free(y: i64, carried: bool) -> Value {
    json!({ "brick": null, "side": SIDE_E, "at": 0, "x": 0, "y": y, "carried": carried })
}

fn create(reference: &str, fields: Value) -> Value {
    json!({ "op": "create", "kind": "arrow", "ref": reference, "arrow": fields })
}

fn update(id: i64, fields: Value) -> Value {
    json!({ "op": "update", "kind": "arrow", "id": id, "fields": fields })
}

// The arrows on the board
fn counted(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT count(*) FROM arrow", [], |row| row.get(0))
        .expect("a count")
}

// A batch refused with 400 and the message given, nothing written
async fn refused(app: &Arc<App>, version: &str, board: &TempBoard, changes: Value, message: &str) {
    let before = counted(board);
    let answer = post_changes(app, version, changes).await;
    assert_eq!(answer.status, StatusCode::BAD_REQUEST, "{message}");
    assert_eq!(answer.json()["message"], json!(message));
    assert_eq!(counted(board), before);
}

#[test]
fn keeps_hosted_and_carried_ends_sends_them_live_and_bakes_them() {
    with_board(async |app, version, board| {
        // Two lifelines carried under their bricks, and a message between them, its ends on
        // the lifelines by their references
        // Saved as the route saves it, the baker not told, so the batch is still live when read
        let alone = Alone::new(&app, board);
        let saved = alone.save(
            version.parse().expect("a version"),
            json!([
                create("life1", arrow(on_brick(1), free(300, true))),
                create("life2", arrow(on_brick(2), free(300, true))),
                create(
                    "message",
                    arrow(
                        on_arrow(json!("life1"), 0.25),
                        on_arrow(json!("life2"), 0.25)
                    )
                ),
                // A carried end given as false is not carried
                create("plain", arrow(on_brick(3), free(40, false))),
            ]),
        );
        assert_eq!(
            saved.ids,
            [("life1", 1), ("life2", 2), ("message", 3), ("plain", 4)]
                .map(|(key, id)| (key.to_owned(), id))
        );

        let live = describe(&app).await;
        drop(alone);
        let arrows = &live["liveArrows"];
        assert_eq!(arrows[0]["arrow"]["end"]["carried"], json!(true), "{live}");
        assert_eq!(arrows[0]["arrow"]["end"]["y"], json!(300));
        assert_eq!(arrows[0]["arrow"]["start"].get("carried"), None);
        assert_eq!(arrows[2]["arrow"]["start"]["arrow"], json!(1));
        assert_eq!(arrows[2]["arrow"]["end"]["arrow"], json!(2));
        assert_eq!(arrows[2]["arrow"]["end"]["brick"], Value::Null);
        assert_eq!(arrows[3]["arrow"]["end"].get("carried"), None);
        assert_eq!(arrows[3]["arrow"]["end"].get("arrow"), None);

        // The message slid along its hosts: kept
        let slid = post_changes(
            &app,
            &version,
            json!([update(3, json!({ "end": on_arrow(json!(2), 0.5) }))]),
        )
        .await;
        assert_eq!(slid.status, StatusCode::OK, "{}", slid.json());

        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);

        let baked = describe(&app).await;
        let rev = baked["arrows"]["rev"].as_i64().expect("a revision");
        let answer = get(&app, &format!("/v1/board/{version}/arrows/{rev}"), &[]).await;
        let bytes = answer.body.clone();
        assert_eq!(&bytes[4..8], &ARROWS_VERSION.to_le_bytes());
        let (ids, snapshot) = decode_arrows(&bytes).expect("a snapshot");
        assert_eq!(ids, [1, 2, 3, 4]);
        assert_eq!(
            snapshot[0].end,
            ArrowEnd {
                brick: None,
                side: SIDE_E,
                at: 0.0,
                x: 0.0,
                y: 300.0,
                arrow: None,
                carried: true,
            }
        );
        assert_eq!(
            (snapshot[2].start.arrow, snapshot[2].end.arrow),
            (Some(1), Some(2))
        );
        assert_eq!(snapshot[2].end.at, 0.5);
        assert_eq!((snapshot[2].start.brick, snapshot[2].start.side), (None, 0));
        assert!(!snapshot[3].end.carried && snapshot[3].end.arrow.is_none());
    });
}

#[test]
fn refuses_an_unknown_host_an_end_on_itself_a_loop_and_a_chain_too_deep() {
    with_board(async |app, version, board| {
        let answer = post_changes(
            &app,
            &version,
            json!([
                create("life", arrow(on_brick(1), free(300, true))),
                create(
                    "message",
                    arrow(on_arrow(json!("life"), 0.25), free(40, true))
                ),
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());

        // A host that is not there, by id or by a reference the batch has not created
        refused(
            &app,
            &version,
            board,
            json!([create(
                "a",
                arrow(on_arrow(json!(99), 0.5), free(40, false))
            )]),
            "No arrow 99 to put an end on.",
        )
        .await;
        refused(
            &app,
            &version,
            board,
            json!([
                create("a", arrow(on_arrow(json!("b"), 0.5), free(40, false))),
                create("b", arrow(on_brick(2), free(40, false))),
            ]),
            "No arrow b created before in the batch.",
        )
        .await;

        // An end on its own arrow
        refused(
            &app,
            &version,
            board,
            json!([update(2, json!({ "end": on_arrow(json!(2), 0.5) }))]),
            "Arrow 2: an end on the arrow itself.",
        )
        .await;

        // A loop: the lifeline put on the message that sits on it
        refused(
            &app,
            &version,
            board,
            json!([update(1, json!({ "start": on_arrow(json!(2), 0.5) }))]),
            "Arrow 1: its hosts make a loop.",
        )
        .await;

        // The carried rules on the arrow as merged: the lifeline's start freed under its carried
        // end, and both ends carried
        refused(
            &app,
            &version,
            board,
            json!([update(1, json!({ "start": free(0, false) }))]),
            "Arrow 1: a carried end with the other end not anchored.",
        )
        .await;
        refused(
            &app,
            &version,
            board,
            json!([update(2, json!({ "start": free(0, true) }))]),
            "Arrow 2: both ends carried.",
        )
        .await;

        // A chain of 4 arrows is kept: the lifeline, the message, and two notes
        let four = post_changes(
            &app,
            &version,
            json!([
                create("note", arrow(on_arrow(json!(2), 0.5), free(40, true))),
                create(
                    "remark",
                    arrow(on_arrow(json!("note"), 0.5), free(40, true))
                ),
            ]),
        )
        .await;
        assert_eq!(four.status, StatusCode::OK, "{}", four.json());

        // A fifth on the last, or the chain's top put on another arrow, is refused
        refused(
            &app,
            &version,
            board,
            json!([create(
                "fifth",
                arrow(on_arrow(json!(4), 0.5), free(40, true))
            )]),
            "Arrow 5: a chain of hosts more than 4 arrows deep.",
        )
        .await;
        refused(
            &app,
            &version,
            board,
            json!([
                create("frame", arrow(on_brick(3), free(40, true))),
                update(1, json!({ "start": on_arrow(json!("frame"), 0.5) })),
            ]),
            "Arrow 1: a chain of hosts more than 4 arrows deep.",
        )
        .await;
    });
}

#[test]
fn leaves_the_ends_on_a_deleted_host_as_a_deleted_brick_leaves_its_arrows() {
    with_board(async |app, version, board| {
        let answer = post_changes(
            &app,
            &version,
            json!([
                create("life", arrow(on_brick(1), free(300, true))),
                create("message", arrow(on_arrow(json!("life"), 0.25), free(40, true))),
                { "op": "delete", "kind": "arrow", "id": 1 },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
        let host: i64 = board
            .connect()
            .query_row("SELECT start_arrow FROM arrow WHERE id = 2", [], |row| {
                row.get(0)
            })
            .expect("the guest");
        assert_eq!(host, 1);

        // The guest still changes, its end on the host gone kept; a new end on it is refused
        let recoloured =
            post_changes(&app, &version, json!([update(2, json!({ "color": 3 }))])).await;
        assert_eq!(recoloured.status, StatusCode::OK, "{}", recoloured.json());
        refused(
            &app,
            &version,
            board,
            json!([update(2, json!({ "start": on_arrow(json!(1), 0.5) }))]),
            "No arrow 1 to put an end on.",
        )
        .await;
    });
}
