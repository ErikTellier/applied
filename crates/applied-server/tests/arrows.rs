// The arrows' routes (docs/specs/arrows.md, Data and API), ported from apps/api's
// board.arrows.int-spec.ts to the SQLite server, on a small board: a batch creating a brick and
// an arrow anchored to it by its reference, saved in one transaction, numbered with the bricks'
// changes; the arrows changed described live; a bake writing the snapshot every page reads, the
// log emptied, an arrow's label kept through it (docs/specs/arrow-text.md); a bad arrow refused,
// nothing written; the seed's arrows stored and baked.

use crate::common;

use std::sync::{Arc, LazyLock};

use applied_contracts::arrow::{
    ARROW_TEXT_SIZE, ArrowEnd, ArrowFields, HEAD_ARROW, HEAD_NONE, HEAD_ZERO_OR_MANY, LABEL_MIDDLE,
    ROUTE_CURVED, ROUTE_ELBOW, SIDE_E, SIDE_W, decode_arrows,
};
use applied_contracts::brick::{Bricks, INSIDE_ORIGIN, angle_of};
use applied_server::http::App;
use applied_server::seed::generate_bricks;
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, get, gunzip, post_changes, reseed, serve};
use serde_json::{Value, json};

// A small board: its tests are about the arrows
static BRICKS: LazyLock<Bricks> = LazyLock::new(|| generate_bricks(50, 5));

// A server on a board of its own holding BRICKS (and the arrows given), given its version
fn with_board(
    arrows: &[ArrowFields],
    test: impl for<'a> AsyncFnOnce(Arc<App>, i64, &'a TempBoard),
) {
    let board = TempBoard::seeded(&BRICKS, arrows);
    let version = board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version");

    serve(&board, async |app| test(app, version, &board).await);
}

fn brick() -> Value {
    json!({
        "x": 0, "y": 0, "width": 120, "height": 60, "fill": 0, "border": 1, "dashed": false,
        "text": "", "textSize": 1,
    })
}

// An arrow from brick `from`'s right side to brick `to`'s left side, as a batch carries it
fn arrow(from: Value, to: Value) -> Value {
    json!({
        "start": { "brick": from, "side": SIDE_E, "at": 0.5, "x": 120, "y": 30 },
        "end": { "brick": to, "side": SIDE_W, "at": 0.5, "x": 400, "y": 30 },
        "width": 1,
        "dashed": false,
        "startHead": HEAD_NONE,
        "endHead": HEAD_ARROW,
        "route": ROUTE_ELBOW,
        "bends": [],
        "text": "",
        "textSize": ARROW_TEXT_SIZE,
        "labelAt": LABEL_MIDDLE,
        "color": 0,
    })
}

// The same arrow as the server's fields, its ends' bricks by id
fn arrow_fields(from: Option<u64>, to: Option<u64>) -> ArrowFields {
    let end = |brick, side, x| ArrowEnd {
        brick,
        side,
        at: 0.5,
        x,
        y: 30.0,
        arrow: None,
        carried: false,
    };

    ArrowFields {
        start: end(from, SIDE_E, 120.0),
        end: end(to, SIDE_W, 400.0),
        width: 1,
        dashed: false,
        start_head: HEAD_NONE,
        end_head: HEAD_ARROW,
        route: ROUTE_ELBOW,
        bends: Vec::new(),
        text: String::new(),
        text_size: ARROW_TEXT_SIZE,
        label_at: LABEL_MIDDLE,
        color: 0,
        groups: Vec::new(),
        locked: false,
        line_width: 0,
        text_px: 0,
        line_height: 0,
        dotted: false,
        order: None,
        hidden: false,
        name: String::new(),
        definition: String::new(),
    }
}

fn counted(board: &TempBoard) -> (i64, i64) {
    board
        .connect()
        .query_row(
            "SELECT (SELECT count(*) FROM brick), (SELECT count(*) FROM arrow)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("counts")
}

// Arrows in a batch

#[test]
fn saves_a_brick_and_an_arrow_anchored_to_it_by_reference_numbered_with_the_bricks() {
    with_board(&[], async |app, version, _| {
        // The baker would bake a second after the batch: held off until the live arrows are read
        let held = app.baker.hold();
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "b", "brick": brick() },
                { "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(json!("b"), json!(7)) },
                // The heads' bits a page opened before the kinds sends: an Arrow at each end
                { "op": "update", "kind": "arrow", "id": 1, "fields": { "heads": 3 } },
                { "op": "update", "kind": "arrow", "id": 1, "fields": { "endHead": HEAD_ZERO_OR_MANY, "route": ROUTE_CURVED } },
            ]),
        )
        .await;

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(
            answer.json(),
            json!({ "seq": 4, "ids": { "b": 51, "a": 1 } })
        );

        let live = describe(&app).await;
        drop(held);
        let mut expected = arrow(json!(51), json!(7));
        expected["startHead"] = json!(HEAD_ARROW);
        expected["endHead"] = json!(HEAD_ZERO_OR_MANY);
        expected["route"] = json!(ROUTE_CURVED);
        expected["groups"] = json!([]);
        expected["locked"] = json!(false);

        assert_eq!(
            [&live["seq"], &live["baked"], &live["arrows"]],
            [&json!(4), &json!(0), &json!({ "rev": 0, "count": 0 })]
        );
        assert_eq!(
            live["liveArrows"],
            json!([{ "id": 1, "seq": 4, "arrow": expected }])
        );
    });
}

#[test]
fn refuses_an_end_naming_a_reference_not_created_before_and_an_arrow_not_there() {
    with_board(&[], async |app, version, board| {
        let at = version.to_string();
        let error = |status: u16, message: &str, reason: &str| json!({ "statusCode": status, "message": message, "error": reason });

        let unknown = post_changes(
            &app,
            &at,
            json!([{ "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(json!("x"), Value::Null) }]),
        )
        .await;
        assert_eq!(unknown.status, StatusCode::BAD_REQUEST);
        assert_eq!(
            unknown.json(),
            error(
                400,
                "No brick x created before in the batch.",
                "Bad Request"
            )
        );

        let gone = post_changes(
            &app,
            &at,
            json!([{ "op": "delete", "kind": "arrow", "id": 42 }]),
        )
        .await;
        assert_eq!(gone.status, StatusCode::NOT_FOUND);
        assert_eq!(gone.json(), error(404, "No arrow 42.", "Not Found"));

        let after_a_brick = post_changes(
            &app,
            &at,
            json!([
                { "op": "create", "ref": "b", "brick": brick() },
                { "op": "delete", "kind": "arrow", "id": 42 },
            ]),
        )
        .await;
        assert_eq!(after_a_brick.status, StatusCode::NOT_FOUND);

        // A reference created later in the batch is not one created before
        let later = post_changes(
            &app,
            &at,
            json!([
                { "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(json!("b"), Value::Null) },
                { "op": "create", "ref": "b", "brick": brick() },
            ]),
        )
        .await;
        assert_eq!(later.status, StatusCode::BAD_REQUEST);

        assert_eq!(counted(board), (50, 0));
    });
}

// Baking the arrows

#[test]
fn bakes_every_arrow_into_the_snapshot_served_gzipped_the_log_emptied() {
    with_board(&[], async |app, version, board| {
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([
                { "op": "create", "kind": "arrow", "ref": "a1", "arrow": arrow(json!(1), json!(2)) },
                { "op": "create", "kind": "arrow", "ref": "a2", "arrow": arrow(json!(3), Value::Null) },
                { "op": "delete", "kind": "arrow", "id": 1 },
                // Its route shaped (docs/specs/arrow-shaping.md): two bends, kept through the bake
                { "op": "update", "kind": "arrow", "id": 2, "fields": { "bends": [500, 20, 500, 300] } },
                // Its label (docs/specs/arrow-text.md): live, then kept through the bake
                { "op": "update", "kind": "arrow", "id": 2, "fields": { "text": "Requête", "textSize": 2, "labelAt": 0.25 } },
            ]),
        );
        let live = describe(&app).await;
        assert_eq!(
            live["liveArrows"][1]["arrow"]["text"],
            json!("Requête"),
            "{live}"
        );
        assert_eq!(live["liveArrows"][1]["arrow"]["textSize"], json!(2));
        assert_eq!(live["liveArrows"][1]["arrow"]["labelAt"], json!(0.25));
        alone.bake();
        drop(alone);

        let baked = describe(&app).await;
        assert_eq!(baked["arrows"], json!({ "rev": 5, "count": 1 }));
        assert_eq!(baked["liveArrows"], json!([]));

        let answer = get(
            &app,
            &format!("/v1/board/{version}/arrows/5"),
            &[("accept-encoding", "gzip")],
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(answer.header("content-encoding"), Some("gzip"));
        assert_eq!(
            answer.header("content-type"),
            Some("application/octet-stream")
        );
        assert_eq!(
            answer.header("cache-control"),
            Some("public, max-age=31536000, immutable")
        );
        let snapshot = decode_arrows(&gunzip(&answer.body)).expect("a snapshot");
        let mut shaped = arrow_fields(Some(3), None);
        shaped.bends = vec![500.0, 20.0, 500.0, 300.0];
        shaped.text = "Requête".into();
        shaped.text_size = 2;
        shaped.label_at = 0.25;
        assert_eq!(snapshot, (vec![2], vec![shaped]));

        let stored: Vec<u8> = board
            .connect()
            .query_row("SELECT bytes FROM board_arrows", [], |row| row.get(0))
            .expect("a snapshot");
        assert_eq!(answer.body, stored);

        // Ungzipped for a client that refuses gzip
        let plain = get(&app, &format!("/v1/board/{version}/arrows/5"), &[]).await;
        assert_eq!(plain.header("content-encoding"), None);
        assert_eq!(plain.body, gunzip(&stored));

        let old = get(&app, &format!("/v1/board/{version}/arrows/4"), &[]).await;
        assert_eq!(old.status, StatusCode::NOT_FOUND);
        assert_eq!(old.json()["message"], json!("No such arrows snapshot."));
        let stale = get(&app, &format!("/v1/board/{}/arrows/5", version - 1), &[]).await;
        assert_eq!(
            stale.json()["message"],
            json!("Not the board’s current version.")
        );
    });
}

// In an inside's region, past 2^30, a bend a float32 holds (a multiple of 128 there, as a layout's
// bends often are) is read back whole, live and baked, not as the float32's shortest decimal
// (1 074 004 480 read as 1 074 004 500: docs/specs/layers-long-edges.md, As built)
#[test]
fn reads_back_whole_a_bend_of_an_inside_that_a_float32_holds() {
    with_board(&[], async |app, version, board| {
        let place = INSIDE_ORIGIN + 262_656.0;
        assert_eq!(f64::from(place as f32), place);
        let bends = json!([place, place, place + 0.5, place]);
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([
                { "op": "create", "kind": "arrow", "ref": "a1", "arrow": arrow(json!(1), json!(2)) },
                { "op": "update", "kind": "arrow", "id": 1, "fields": { "bends": bends } },
            ]),
        );
        let live = describe(&app).await;
        let read: Vec<f64> = live["liveArrows"][0]["arrow"]["bends"]
            .as_array()
            .expect("bends")
            .iter()
            .filter_map(Value::as_f64)
            .collect();
        assert_eq!(read, vec![place, place, place + 0.5, place], "{live}");
        alone.bake();
        drop(alone);

        let answer = get(&app, &format!("/v1/board/{version}/arrows/2"), &[]).await;
        let (_, arrows) = decode_arrows(&answer.body).expect("a snapshot");
        assert_eq!(arrows[0].bends, vec![place, place, place + 0.5, place]);
    });
}

#[test]
fn describes_no_snapshot_for_a_board_without_arrows_and_the_seed_empties_them() {
    with_board(&[], async |app, version, board| {
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([{ "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(json!(1), json!(2)) }]),
        );
        alone.bake();
        drop(alone);
        reseed(&app, &BRICKS, &[]);

        let described = describe(&app).await;
        assert_eq!(described["arrows"], json!({ "rev": 0, "count": 0 }));
        assert_eq!(described["liveArrows"], json!([]));
        assert_eq!(counted(board), (50, 0));
    });
}

#[test]
fn stores_and_bakes_the_arrows_the_seed_gives_under_a_revision_no_later_bake_takes_again() {
    let arrows = [
        arrow_fields(Some(1), Some(2)),
        arrow_fields(Some(2), Some(1)),
    ];

    with_board(&arrows, async |app, version, board| {
        let described = describe(&app).await;
        assert_eq!(described["arrows"]["count"], json!(2));
        let rev = described["arrows"]["rev"].as_i64().expect("a revision");
        let answer = get(&app, &format!("/v1/board/{version}/arrows/{rev}"), &[]).await;
        let (ids, snapshot) = decode_arrows(&answer.body).expect("a snapshot");
        assert_eq!(ids, [1, 2]);
        assert_eq!(snapshot, arrows);

        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([{ "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(json!(1), json!(2)) }]),
        );
        alone.bake();
        drop(alone);

        let rebaked = describe(&app).await;
        assert!(rebaked["arrows"]["rev"].as_i64().expect("a revision") > rev);
        assert_eq!(rebaked["arrows"]["count"], json!(3));
    });
}

// Locks (docs/specs/lock.md)

#[test]
fn refuses_every_change_to_a_locked_brick_or_arrow_but_the_one_that_unlocks_it() {
    with_board(
        &[arrow_fields(Some(1), Some(2))],
        async |app, version, board| {
            let error = |message: &str| json!({ "statusCode": 400, "message": message, "error": "Bad Request" });
            let locked = post_changes(
                &app,
                &version.to_string(),
                json!([
                    { "op": "update", "id": 3, "fields": { "locked": true } },
                    { "op": "update", "kind": "arrow", "id": 1, "fields": { "locked": true } },
                ]),
            )
            .await;
            assert_eq!(locked.status, StatusCode::OK);
            let at = version.to_string();

            // Moved, deleted, or moved with its unlock in the same update: refused, nothing written
            for (changes, message) in [
                (
                    json!([{ "op": "update", "id": 3, "fields": { "x": 10 } }]),
                    "Brick 3 is locked.",
                ),
                (json!([{ "op": "delete", "id": 3 }]), "Brick 3 is locked."),
                (
                    json!([{ "op": "update", "id": 3, "fields": { "x": 10, "locked": false } }]),
                    "Brick 3 is locked.",
                ),
                (
                    json!([{ "op": "update", "kind": "arrow", "id": 1, "fields": { "text": "No" } }]),
                    "Arrow 1 is locked.",
                ),
                (
                    json!([{ "op": "delete", "kind": "arrow", "id": 1 }]),
                    "Arrow 1 is locked.",
                ),
            ] {
                let refused = post_changes(&app, &at, changes).await;
                assert_eq!(refused.status, StatusCode::BAD_REQUEST);
                assert_eq!(refused.json(), error(message));
            }

            // Still locked (the baker may have emptied the logs meanwhile: read the tables)
            let flags: (i64, i64) = board
            .connect()
            .query_row(
                "SELECT (SELECT locked FROM brick WHERE id = 3), (SELECT locked FROM arrow WHERE id = 1)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("the flags");
            assert_eq!(flags, (1, 1));

            // Unlocked, then changed
            let unlocked = post_changes(
                &app,
                &at,
                json!([
                    // Brought forward while locked: an order is no move
                { "op": "update", "id": 3, "fields": { "order": 4_000_000 } },
                { "op": "update", "id": 3, "fields": { "locked": false } },
                    { "op": "update", "id": 3, "fields": { "x": 10 } },
                    { "op": "update", "kind": "arrow", "id": 1, "fields": { "locked": false } },
                    { "op": "delete", "kind": "arrow", "id": 1 },
                ]),
            )
            .await;
            assert_eq!(unlocked.status, StatusCode::OK);
            let x: f64 = board
                .connect()
                .query_row("SELECT x FROM brick WHERE id = 3", [], |row| row.get(0))
                .expect("the brick");
            assert_eq!(x, 10.0);
        },
    );
}

#[test]
fn takes_a_locked_brick_s_fields_sent_whole_when_only_its_lock_changes() {
    with_board(&[], async |app, version, _| {
        let at = version.to_string();
        // The fields a page sends: the brick whole
        let b = &*BRICKS;
        let i = 3;
        assert!(b.points[i].is_empty(), "not a stroke");
        let whole = |locked: bool, x: f64| {
            json!([{ "op": "update", "id": 4, "fields": {
                "x": x, "y": b.y[i], "width": b.width[i], "height": b.height[i],
                "fill": b.fill[i], "border": b.border[i], "dashed": b.dashed[i] == 1,
                "text": b.text[i], "textSize": b.text_size[i], "align": b.align[i],
                "shape": b.shape[i], "color": b.color[i], "handSized": b.hand_sized[i] == 1,
                "points": "", "order": b.order[i], "groups": b.groups[i],
                "angle": angle_of(b.angle[i]), "locked": locked,
            } }])
        };
        let x = b.x[i];

        assert_eq!(
            post_changes(&app, &at, whole(true, x)).await.status,
            StatusCode::OK
        );
        assert_eq!(
            post_changes(&app, &at, whole(true, x + 10.0)).await.status,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            post_changes(&app, &at, whole(false, x)).await.status,
            StatusCode::OK
        );
    });
}
