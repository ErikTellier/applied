// The board's routes (criterion 6 of docs/specs/engine-optimisation.md; criteria 2 to 4 of
// docs/specs/live-layer.md; criterion 6 of interface-shell.md), ported from apps/api's
// board.controller.int-spec.ts to the SQLite server: the description and its ETag; a chunk and
// the preview atlas as stored, gzip and immutable for the current revision, 404 for an old one;
// the batches of changes, written whole or not at all; the title; then the bakes of the changes.
// The NestJS tests replaced the baker by a spy; here the baker runs, so the tests that bake
// themselves save and bake alone (common::Alone), and the batch posted
// through the route is checked to be baked by the baker on its own.

mod common;

use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use applied_contracts::brick::{Bricks, ORDER_STEP, Paints};
use applied_contracts::chunk::{CHUNK_SIZE, PREVIEW_TILE_PX, decode_chunk};
use applied_contracts::numbers::json_f32;
use applied_contracts::stroke::to_base64;
use applied_server::bake::{bake_board, bake_preview, sort_into_chunks};
use applied_server::clips::Clips;
use applied_server::http::App;
use applied_server::png::decode_png;
use applied_server::rebake::ChunksBaked;
use applied_server::seed::generate_bricks;
use axum::http::StatusCode;
use common::{
    Alone, Answer, TempBoard, counts, describe, get, gunzip, ordered, pixels_within, plain,
    post_changes, read_all_bricks, request, reseed, same_pixels, send_json, serve, stored_chunk,
    stored_preview,
};
use serde_json::{Value, json};

// 20 000 bricks, 33 941 units a side: chunks (0..1, 0..1)
static BRICKS: LazyLock<Bricks> = LazyLock::new(|| generate_bricks(20_000, 3));

const IMMUTABLE: &str = "public, max-age=31536000, immutable";

// A server on a board of its own holding BRICKS, given its version
fn with_board(test: impl for<'a> AsyncFnOnce(Arc<App>, i64, &'a TempBoard)) {
    let board = TempBoard::seeded(&BRICKS, &[]);
    let version = board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version");

    serve(&board, async |app| test(app, version, &board).await);
}

// The id of the first seeded brick in chunk (cx, cy) (ids follow the seed's order from 1)
fn id_in(cx: i64, cy: i64) -> i64 {
    let chunks = sort_into_chunks(&BRICKS);
    let chunk = chunks
        .iter()
        .find(|chunk| chunk.cx == cx && chunk.cy == cy)
        .expect("a chunk");

    i64::from(chunk.indices[0]) + 1
}

// The error body NestJS answered for its HTTP exceptions
fn error(status: u16, message: &str, reason: &str) -> Value {
    json!({ "statusCode": status, "message": message, "error": reason })
}

fn assert_error(answer: &Answer, status: u16, message: &str, reason: &str) {
    assert_eq!(answer.status.as_u16(), status);
    assert_eq!(
        answer.header("content-type"),
        Some("application/json; charset=utf-8")
    );
    assert_eq!(answer.json(), error(status, message, reason));
}

// GET /v1/board

#[test]
fn describes_the_board_version_count_bounds_its_chunks_row_by_row() {
    with_board(async |app, version, _| {
        let answer = get(&app, "/v1/board", &[]).await;
        let body = answer.json();

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(answer.header("cache-control"), Some("no-cache"));
        assert_eq!(
            answer.header("content-type"),
            Some("application/json; charset=utf-8")
        );
        assert_eq!(body["version"], json!(version));
        assert_eq!(body["count"], json!(20_000));
        assert_eq!(body["title"], json!("My notebook"));
        assert_eq!(body["titleRev"], json!(0));

        // Stored as float32: the extents of the bricks as float32s
        let mut bounds = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        for i in 0..BRICKS.len() {
            let (x, y) = (BRICKS.x[i], BRICKS.y[i]);
            bounds[0] = bounds[0].min(x);
            bounds[1] = bounds[1].min(y);
            bounds[2] = bounds[2].max(x + f64::from(BRICKS.width[i]));
            bounds[3] = bounds[3].max(y + f64::from(BRICKS.height[i]));
        }
        for (side, expected) in ["minX", "minY", "maxX", "maxY"].iter().zip(bounds) {
            let got = body["bounds"][side].as_f64().expect("a bound");
            assert!((got - expected).abs() < 0.05, "{side}: {got} != {expected}");
        }

        let chunks: Vec<Value> = sort_into_chunks(&BRICKS)
            .iter()
            .map(|chunk| json!({ "cx": chunk.cx, "cy": chunk.cy, "count": chunk.indices.len(), "rev": 0 }))
            .collect();
        assert_eq!(body["chunks"], Value::Array(chunks));
        assert_eq!(
            body["preview"],
            json!({ "cx": 0, "cy": 0, "columns": 2, "rows": 2, "rev": 0 })
        );
        assert_eq!(
            [&body["seq"], &body["baked"], &body["live"]],
            [&json!(0), &json!(0), &json!([])]
        );
        assert_eq!(body["arrows"], json!({ "rev": 0, "count": 0 }));
        assert_eq!(body["liveArrows"], json!([]));

        // The variables come last, after their stamp: they are written apart from the rest
        // (crate::listed), since a page that has them is sent those that differ alone
        let keys: Vec<&str> = body
            .as_object()
            .expect("an object")
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(
            keys,
            [
                "version",
                "title",
                "titleRev",
                "seq",
                "baked",
                "count",
                "orders",
                "bounds",
                "chunks",
                "preview",
                "live",
                "arrows",
                "liveArrows",
                "portals",
                "pageThumbs",
                "notebook",
                "colours",
                "variableSections",
                "remarksRev",
                "prefabRev",
                "variablesStamp",
                "variables"
            ]
        );
        // No frame has an inside: no portal (docs/specs/portals.md); no page past the board: no
        // page thumbnail (docs/specs/page-thumbs.md)
        assert_eq!(body["portals"], json!([]));
        assert_eq!(body["pageThumbs"], json!([]));

        // Its ETag names the state: version.seq.baked.preview.title.thumbnail.notebook.colours.prefabs (a
        // new project's notebook written once, no colour of its own; the prefabs' revision starts at
        // random in a new file, as its versions do)
        let prefabs = &body["prefabRev"];
        assert_eq!(
            answer.header("etag"),
            Some(format!("\"{version}.0.0.0.0.0.1.0.{prefabs}\"").as_str())
        );
    });
}

#[test]
fn describes_the_new_version_once_a_seed_replaced_the_board() {
    with_board(async |app, _, _| {
        describe(&app).await;
        let seeded = reseed(&app, &generate_bricks(2_000, 4), &[]);

        let body = describe(&app).await;

        assert_eq!(body["version"], json!(seeded.version));
        assert_eq!(body["count"], json!(2_000));
    });
}

#[test]
fn describes_an_empty_board_no_chunk_bounds_0_a_preview_of_the_background() {
    with_board(async |app, _, _| {
        let emptied = reseed(&app, &generate_bricks(0, 1), &[]);

        let body = describe(&app).await;

        assert_eq!(body["version"], json!(emptied.version));
        assert_eq!(body["count"], json!(0));
        assert_eq!(
            body["bounds"],
            json!({ "minX": 0, "minY": 0, "maxX": 0, "maxY": 0 })
        );
        assert_eq!(body["chunks"], json!([]));
        assert_eq!(
            body["preview"],
            json!({ "cx": 0, "cy": 0, "columns": 1, "rows": 1, "rev": 0 })
        );
        let preview = get(
            &app,
            &format!(
                "/v1/board/{}/preview/{}.png",
                body["version"], body["preview"]["rev"]
            ),
            &[],
        )
        .await;
        assert_eq!(preview.status, StatusCode::OK);
    });
}

#[test]
fn answers_304_to_the_descriptions_etag_with_its_headers() {
    with_board(async |app, _, _| {
        let first = get(&app, "/v1/board", &[]).await;
        let etag = first.header("etag").expect("an ETag").to_owned();

        let again = get(&app, "/v1/board", &[("if-none-match", &etag)]).await;

        assert_eq!(again.status, StatusCode::NOT_MODIFIED);
        assert!(again.body.is_empty());
        assert_eq!(again.header("etag"), Some(etag.as_str()));
        assert_eq!(again.header("cache-control"), Some("no-cache"));

        let other = get(&app, "/v1/board", &[("if-none-match", "\"0.0.0.0.0\"")]).await;
        assert_eq!(other.status, StatusCode::OK);
        assert_eq!(other.body, first.body);
    });
}

#[test]
fn describes_count_0_without_an_etag_when_there_is_no_board() {
    with_board(async |app, _, board| {
        board
            .connect()
            .execute("DELETE FROM board", [])
            .expect("delete");

        let answer = get(&app, "/v1/board", &[]).await;

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(answer.body, br#"{"count":0}"#);
        assert_eq!(answer.header("cache-control"), Some("no-cache"));
        assert_eq!(answer.header("etag"), None);

        let title = send_json(&app, "PUT", "/v1/board/title", &json!({ "title": "Sans" })).await;
        assert_error(&title, 404, "No board.", "Not Found");
    });
}

// PUT /v1/board/title (interface-shell.md, criterion 6)

#[test]
fn saves_the_title_trimmed_the_description_and_its_etag_change() {
    with_board(async |app, _, _| {
        let before = get(&app, "/v1/board", &[]).await;
        let answer = send_json(
            &app,
            "PUT",
            "/v1/board/title",
            &json!({ "title": "  Architecture du paiement  " }),
        )
        .await;

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(
            answer.json(),
            json!({ "title": "Architecture du paiement" })
        );

        let after = get(&app, "/v1/board", &[]).await;

        assert_eq!(after.json()["title"], json!("Architecture du paiement"));
        assert_eq!(after.json()["titleRev"], json!(1));
        assert_ne!(after.header("etag"), before.header("etag"));
    });
}

#[test]
fn refuses_an_empty_title_a_longer_one_or_none_changing_nothing() {
    with_board(async |app, _, _| {
        for (body, message) in [
            (json!({ "title": "   " }), "title: empty"),
            (
                json!({ "title": "a".repeat(101) }),
                "title: longer than 100 characters",
            ),
            (json!({}), "title: not a string"),
            (json!({ "title": 4 }), "title: not a string"),
        ] {
            let answer = send_json(&app, "PUT", "/v1/board/title", &body).await;
            assert_error(&answer, 400, message, "Bad Request");
        }

        // A title of 100 characters (code points, not UTF-16 units) is taken
        let long = "é".repeat(100);
        let answer = send_json(&app, "PUT", "/v1/board/title", &json!({ "title": long })).await;
        assert_eq!(answer.status, StatusCode::OK);
        let answer = send_json(&app, "PUT", "/v1/board/title", &json!({ "title": "  " })).await;
        assert_eq!(answer.status, StatusCode::BAD_REQUEST);

        assert_eq!(describe(&app).await["title"], json!(long));
    });
}

#[test]
fn refuses_a_body_that_is_not_json() {
    with_board(async |app, version, _| {
        let headers = [("content-type", "application/json")];
        let title = request(&app, "PUT", "/v1/board/title", &headers, b"{".to_vec()).await;
        let changes = request(
            &app,
            "POST",
            &format!("/v1/board/{version}/changes"),
            &headers,
            b"not json".to_vec(),
        )
        .await;

        assert_eq!(title.status, StatusCode::BAD_REQUEST);
        assert_eq!(changes.status, StatusCode::BAD_REQUEST);
        assert_eq!(changes.json()["statusCode"], json!(400));
        assert_eq!(changes.json()["error"], json!("Bad Request"));
    });
}

// GET /v1/board/:version/chunks/:cx/:cy/:rev

#[test]
fn answers_the_chunk_as_stored_gzipped_immutable() {
    with_board(async |app, version, _| {
        let answer = get(
            &app,
            &format!("/v1/board/{version}/chunks/1/0/0"),
            &[("accept-encoding", "gzip, deflate, br")],
        )
        .await;
        let chunk = decode_chunk(&gunzip(&answer.body)).expect("a chunk");
        let chunks = sort_into_chunks(&BRICKS);
        let expected = chunks
            .iter()
            .find(|chunk| chunk.cx == 1 && chunk.cy == 0)
            .expect("chunk (1, 0)");

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(answer.header("content-encoding"), Some("gzip"));
        assert_eq!(
            answer.header("content-type"),
            Some("application/octet-stream")
        );
        assert_eq!(answer.header("cache-control"), Some(IMMUTABLE));
        assert_eq!(answer.header("vary"), Some("Accept-Encoding"));
        assert_eq!(
            (chunk.cx, chunk.cy, chunk.bricks.len()),
            (1, 0, expected.indices.len())
        );
        let texts: Vec<&String> = expected
            .indices
            .iter()
            .map(|&i| &BRICKS.text[i as usize])
            .collect();
        assert_eq!(chunk.bricks.text.iter().collect::<Vec<_>>(), texts);
        let ids: Vec<u64> = expected.indices.iter().map(|&i| u64::from(i) + 1).collect();
        assert_eq!(chunk.ids, ids);
    });
}

#[test]
fn sends_the_stored_bytes_themselves_not_gzipped_again() {
    with_board(async |app, version, board| {
        let stored = stored_chunk(&board.connect(), 0, 0).expect("chunk (0, 0)");

        let answer = get(
            &app,
            &format!("/v1/board/{version}/chunks/0/0/0"),
            &[("accept-encoding", "gzip")],
        )
        .await;

        assert_eq!(answer.body, stored);
        // Read again, from memory: the same bytes
        let again = get(
            &app,
            &format!("/v1/board/{version}/chunks/0/0/0"),
            &[("accept-encoding", "gzip")],
        )
        .await;
        assert_eq!(again.body, stored);
    });
}

#[test]
fn ungzips_the_chunk_for_a_client_that_refuses_gzip() {
    with_board(async |app, version, board| {
        let stored = stored_chunk(&board.connect(), 0, 0).expect("chunk (0, 0)");

        for headers in [
            vec![("accept-encoding", "identity")],
            vec![("accept-encoding", "gzip;q=0, deflate")],
            vec![],
        ] {
            let answer = get(&app, &format!("/v1/board/{version}/chunks/0/0/0"), &headers).await;

            assert_eq!(answer.status, StatusCode::OK);
            assert_eq!(answer.header("content-encoding"), None);
            assert_eq!(answer.header("vary"), Some("Accept-Encoding"));
            assert_eq!(answer.body, gunzip(&stored));
            assert!(
                !decode_chunk(&answer.body)
                    .expect("a chunk")
                    .bricks
                    .is_empty()
            );
        }
    });
}

#[test]
fn answers_404_for_an_old_version_a_chunk_that_does_not_exist_or_a_bad_number() {
    with_board(async |app, version, _| {
        let old = version - 1;

        assert_error(
            &get(&app, &format!("/v1/board/{old}/chunks/0/0/0"), &[]).await,
            404,
            "Not the board’s current version.",
            "Not Found",
        );
        assert_error(
            &get(&app, &format!("/v1/board/{version}/chunks/5/5/0"), &[]).await,
            404,
            "No such chunk.",
            "Not Found",
        );
        assert_error(
            &get(&app, &format!("/v1/board/{version}/chunks/0/0/7"), &[]).await,
            404,
            "No such chunk.",
            "Not Found",
        );
        assert_eq!(
            get(&app, &format!("/v1/board/{version}/chunks/-1/0/0"), &[])
                .await
                .status,
            StatusCode::NOT_FOUND
        );

        for bad in ["a", "+1", "1.5", "1e2", "0x1"] {
            assert_error(
                &get(&app, &format!("/v1/board/{version}/chunks/{bad}/0/0"), &[]).await,
                400,
                "Validation failed (numeric string is expected)",
                "Bad Request",
            );
        }

        // A number past an i64 names no version, as a number past JavaScript's names none
        assert_eq!(
            get(&app, "/v1/board/99999999999999999999/chunks/0/0/0", &[])
                .await
                .status,
            StatusCode::NOT_FOUND
        );
    });
}

// GET /v1/board/:version/preview/:rev.png

#[test]
fn answers_the_preview_atlas_as_png_immutable() {
    with_board(async |app, version, board| {
        let answer = get(&app, &format!("/v1/board/{version}/preview/0.png"), &[]).await;

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(answer.header("content-type"), Some("image/png"));
        assert_eq!(answer.header("cache-control"), Some(IMMUTABLE));
        assert_eq!(answer.header("content-encoding"), None);
        assert_eq!(answer.body, stored_preview(&board.connect()));
        let (_, width, height) = decode_png(&answer.body).expect("a PNG");
        assert_eq!((width, height), (2 * PREVIEW_TILE_PX, 2 * PREVIEW_TILE_PX));
    });
}

#[test]
fn answers_404_for_an_old_preview_version_400_for_a_bad_number() {
    with_board(async |app, version, _| {
        let old = version - 1;

        assert_error(
            &get(&app, &format!("/v1/board/{old}/preview/0.png"), &[]).await,
            404,
            "Not the board’s current preview.",
            "Not Found",
        );
        assert_error(
            &get(&app, &format!("/v1/board/{version}/preview/3.png"), &[]).await,
            404,
            "Not the board’s current preview.",
            "Not Found",
        );
        assert_eq!(
            get(&app, "/v1/board/a/preview/0.png", &[]).await.status,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            get(&app, &format!("/v1/board/{version}/preview/x.png"), &[])
                .await
                .status,
            StatusCode::BAD_REQUEST
        );
        assert_error(
            &get(&app, &format!("/v1/board/{version}/preview/0.jpg"), &[]).await,
            404,
            &format!("Cannot GET /v1/board/{version}/preview/0.jpg"),
            "Not Found",
        );
    });
}

#[test]
fn answers_404_as_nestjs_for_a_route_it_does_not_have() {
    with_board(async |app, _, _| {
        assert_error(
            &get(&app, "/v1/nothing", &[]).await,
            404,
            "Cannot GET /v1/nothing",
            "Not Found",
        );
        assert_error(
            &request(&app, "DELETE", "/v1/board", &[], Vec::new()).await,
            404,
            "Cannot DELETE /v1/board",
            "Not Found",
        );
    });
}

// POST /v1/board/:version/changes

#[test]
fn writes_the_bricks_and_the_log_in_one_batch_the_created_ids_by_reference() {
    with_board(async |app, version, board| {
        // The baker held from before the batch until the live description is read, however slow
        // the machine; let go, it bakes the batch on its own
        let held = app.baker.hold();
        let moved = id_in(0, 0);
        let deleted = id_in(1, 0);

        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "new", "brick": plain(100, 200) },
                { "op": "update", "id": moved, "fields": { "x": 40_000, "y": 40_000 } },
                { "op": "update", "id": moved, "fields": { "text": "Déplacé" } },
                { "op": "delete", "id": deleted },
            ]),
        )
        .await;

        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(
            answer.header("content-type"),
            Some("application/json; charset=utf-8")
        );
        assert_eq!(answer.json(), json!({ "seq": 4, "ids": { "new": 20_001 } }));
        assert_eq!(counts(&board.connect()), (20_000, 4));

        // Described live: each brick's last state once, or its deletion, by id
        let described = get(&app, "/v1/board", &[]).await;
        let live = described.json();
        let i = (moved - 1) as usize;

        assert_eq!([&live["seq"], &live["baked"]], [&json!(4), &json!(0)]);
        assert_eq!(
            live["live"],
            json!([
                {
                    "id": moved,
                    "seq": 3,
                    "brick": {
                        "x": 40_000, "y": 40_000,
                        "width": json_f32(f64::from(BRICKS.width[i])),
                        "height": json_f32(f64::from(BRICKS.height[i])),
                        "fill": BRICKS.fill[i], "border": BRICKS.border[i],
                        "dashed": BRICKS.dashed[i] == 1, "text": "Déplacé",
                        "textSize": BRICKS.text_size[i], "shape": BRICKS.shape[i],
                        "handSized": BRICKS.hand_sized[i] == 1,
                        "color": BRICKS.color[i],
                        "align": BRICKS.align[i],
                        "points": "",
                        "order": BRICKS.order[i],
                        "groups": [],
                        "angle": 0.0,
                        "locked": false,
                        "image": "",
                    },
                },
                { "id": deleted, "seq": 4, "brick": null },
                // Created without an order: over the board's top (docs/specs/stacking-order.md)
                { "id": 20_001, "seq": 1, "brick": ordered(
                    plain(100, 200),
                    BRICKS.order.iter().max().expect("bricks") + ORDER_STEP,
                ) },
            ])
        );

        // Unchanged: 304 to its ETag
        let etag = described.header("etag").expect("an ETag").to_owned();
        assert_eq!(
            get(&app, "/v1/board", &[("if-none-match", &etag)])
                .await
                .status,
            StatusCode::NOT_MODIFIED
        );
        drop(held);

        // The route told the baker: the batch is baked on its own, the log emptied
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            let body = describe(&app).await;
            if body["baked"] == json!(4) {
                assert_eq!(body["live"], json!([]));
                break;
            }
            assert!(Instant::now() < deadline, "the baker never baked the batch");
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert_eq!(counts(&board.connect()), (20_000, 0));
    });
}

#[test]
fn writes_nothing_of_a_batch_with_one_bad_change() {
    with_board(async |app, version, board| {
        let good = json!({ "op": "create", "ref": "a", "brick": plain(0, 0) });
        let at = version.to_string();

        let too_narrow = post_changes(
            &app,
            &at,
            json!([good, { "op": "update", "id": 1, "fields": { "width": 0.5 } }]),
        )
        .await;
        assert_eq!(too_narrow.status, StatusCode::BAD_REQUEST);
        assert_eq!(too_narrow.json()["error"], json!("Bad Request"));

        assert_error(
            &post_changes(&app, &at, json!([good, { "op": "delete", "id": 999_999 }])).await,
            404,
            "No brick 999999.",
            "Not Found",
        );
        assert_error(
            &post_changes(&app, &(version - 1).to_string(), json!([good])).await,
            409,
            "Not the board’s current version.",
            "Conflict",
        );
        assert_eq!(
            post_changes(&app, "a", json!([good])).await.status,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            post_changes(&app, &at, json!([])).await.status,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(counts(&board.connect()), (20_000, 0));
    });
}

// Baking the changes again (each test bakes alone: common::Alone)

#[test]
fn bakes_the_chunks_touched_as_a_full_bake_would_keeps_the_others_empties_the_log() {
    with_board(async |app, version, board| {
        let before = describe(&app).await;
        let moved = id_in(0, 0);
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([{ "op": "update", "id": moved, "fields": { "x": 40_000, "y": 40_000 } }]),
        );

        assert_eq!(
            alone.bake(),
            Some(ChunksBaked {
                baked: 1,
                chunks: 2
            })
        );
        // Nothing more to bake
        assert_eq!(
            alone.bake(),
            Some(ChunksBaked {
                baked: 1,
                chunks: 0
            })
        );
        drop(alone);

        let after = describe(&app).await;
        let connection = board.connect();
        let (full, _) = bake_board(&read_all_bricks(&connection)).expect("a full bake");

        assert_eq!(
            [&after["baked"], &after["seq"], &after["live"]],
            [&json!(1), &json!(1), &json!([])]
        );
        assert_eq!(counts(&connection), (20_000, 0));
        let chunks = after["chunks"].as_array().expect("chunks");
        let revisions: Vec<[&Value; 3]> = chunks
            .iter()
            .map(|chunk| [&chunk["cx"], &chunk["cy"], &chunk["rev"]])
            .collect();
        assert_eq!(
            revisions,
            [
                [&json!(0), &json!(0), &json!(1)],
                [&json!(1), &json!(0), &json!(0)],
                [&json!(0), &json!(1), &json!(0)],
                [&json!(1), &json!(1), &json!(1)],
            ]
        );
        let counted: Vec<&Value> = chunks.iter().map(|chunk| &chunk["count"]).collect();
        let expected: Vec<Value> = full.iter().map(|chunk| json!(chunk.count)).collect();
        assert_eq!(counted, expected.iter().collect::<Vec<_>>());
        for chunk in &full {
            assert_eq!(
                stored_chunk(&connection, chunk.cx, chunk.cy).as_ref(),
                Some(&chunk.bytes),
                "chunk ({}, {})",
                chunk.cx,
                chunk.cy
            );
        }

        // The old revision of a chunk baked again is gone, the new one served
        let old = get(&app, &format!("/v1/board/{version}/chunks/0/0/0"), &[]).await;
        let new = get(&app, &format!("/v1/board/{version}/chunks/0/0/1"), &[]).await;
        assert_eq!(old.status, StatusCode::NOT_FOUND);
        assert_eq!(new.status, StatusCode::OK);
        assert_eq!(before["chunks"].as_array().map(Vec::len), Some(4));
    });
}

#[test]
fn paints_the_tiles_of_the_chunks_baked_into_the_preview_with_the_last_bakes_revision() {
    with_board(async |app, version, board| {
        let mut alone = Alone::new(&app, board);
        alone.save(version, json!([{ "op": "delete", "id": id_in(1, 1) }]));
        alone.bake();

        assert!(alone.bake_preview());
        assert!(!alone.bake_preview());
        drop(alone);

        let after = describe(&app).await;
        let connection = board.connect();
        let whole = bake_preview(
            &read_all_bricks(&connection),
            &Clips::default(),
            &Paints::default(),
        )
        .expect("baked")
        .expect("a preview");

        assert_eq!(after["preview"]["rev"], json!(1));
        assert!(same_pixels(&stored_preview(&connection), &whole.png));
        let dirty: i64 = connection
            .query_row("SELECT count(*) FROM board_preview_dirty", [], |row| {
                row.get(0)
            })
            .expect("dirty");
        assert_eq!(dirty, 0);
        let new = get(&app, &format!("/v1/board/{version}/preview/1.png"), &[]).await;
        let old = get(&app, &format!("/v1/board/{version}/preview/0.png"), &[]).await;
        assert_eq!(new.status, StatusCode::OK);
        assert_eq!(old.status, StatusCode::NOT_FOUND);
    });
}

#[test]
// The writer is held across the description's await on purpose: the baker waits meanwhile
fn keeps_an_ellipse_live_and_baked_and_changes_its_shape() {
    with_board(async |app, version, board| {
        // The baker held from before the batch until the live description is read, however slow
        // the machine; let go, it bakes the batch on its own
        let held = app.baker.hold();
        // An ellipse created at the origin's chunk, then a brick of the seed made one
        let mut ellipse = plain(100, 200);
        ellipse["shape"] = json!(1);
        let made = id_in(0, 0);
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "e", "brick": ellipse },
                { "op": "update", "id": made, "fields": { "shape": 1 } },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let created = answer.json()["ids"]["e"].as_i64().expect("an id");

        // Described live with their shape
        let live = describe(&app).await;
        let shapes: Vec<(i64, &Value)> = live["live"]
            .as_array()
            .expect("live")
            .iter()
            .map(|change| {
                (
                    change["id"].as_i64().unwrap_or(0),
                    &change["brick"]["shape"],
                )
            })
            .collect();
        assert!(shapes.contains(&(created, &json!(1))));
        assert!(shapes.contains(&(made, &json!(1))));

        // Baked into their chunk with it, a shape refused out of its range
        drop(held);
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        for id in [created, made] {
            let i = chunk
                .ids
                .iter()
                .position(|&at| at == id as u64)
                .expect("baked");
            assert_eq!(chunk.bricks.shape[i], 1, "brick {id}");
        }
        let refused = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "update", "id": made, "fields": { "shape": 4 } }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    });
}

#[test]
fn keeps_a_free_text_baked_and_refuses_what_breaks_its_rules() {
    with_board(async |app, version, board| {
        // A free text of one line in H1, left-aligned, and a box beside it
        let mut text = plain(100, 200);
        for (key, value) in [
            ("shape", json!(4)),
            ("fill", json!(0)),
            ("border", json!(0)),
            ("height", json!(25)),
            ("textSize", json!(6)),
            ("align", json!(1)),
        ] {
            text[key] = value;
        }
        let at = version.to_string();
        let answer = post_changes(
            &app,
            &at,
            json!([
                { "op": "create", "ref": "t", "brick": text },
                { "op": "create", "ref": "b", "brick": plain(400, 200) },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let free = answer.json()["ids"]["t"].as_i64().expect("an id");
        let boxed = answer.json()["ids"]["b"].as_i64().expect("an id");

        // A fill, a shape or a box under 40 units (a diamond: a rectangle may be 8 a side,
        // docs/specs/shape-settings.md): refused, nothing written
        // The board's sequence before: the baker may empty the change log a second after the
        // batch, so a refused change is told by the sequence, which only a write moves
        let before = describe(&app).await["seq"].clone();
        for (id, fields, reason) in [
            (
                free,
                json!({ "fill": 2 }),
                "a free text has no fill and no border",
            ),
            (
                free,
                json!({ "shape": 0 }),
                "a free text cannot become a shape, nor a shape a free text",
            ),
            (
                boxed,
                json!({ "shape": 4, "border": 0 }),
                "a free text cannot become a shape, nor a shape a free text",
            ),
        ] {
            assert_error(
                &post_changes(
                    &app,
                    &at,
                    json!([{ "op": "update", "id": id, "fields": fields }]),
                )
                .await,
                400,
                &format!("Brick {id}: {reason}."),
                "Bad Request",
            );
        }
        assert_eq!(describe(&app).await["seq"], before);
        assert_eq!(counts(&board.connect()).0, 20_002);

        // Its size and alignment changed, its height down to 16 units
        let changed = post_changes(
            &app,
            &at,
            json!([{ "op": "update", "id": free, "fields": { "textSize": 7, "align": 2, "height": 16 } }]),
        )
        .await;
        assert_eq!(changed.status, StatusCode::OK);

        // Baked into its chunk as it is
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let i = chunk
            .ids
            .iter()
            .position(|&brick| brick == free as u64)
            .expect("baked");
        assert_eq!(
            (
                chunk.bricks.shape[i],
                chunk.bricks.text_size[i],
                chunk.bricks.align[i],
                chunk.bricks.height[i],
            ),
            (4, 7, 2, 16.0)
        );
    });
}

#[test]
fn keeps_a_frame_baked_and_refuses_what_breaks_its_rules() {
    with_board(async |app, version, board| {
        // A frame in Green, titled in H1, and a box inside it
        let mut frame = plain(100, 200);
        for (key, value) in [
            ("shape", json!(5)),
            ("fill", json!(3)),
            ("width", json!(800)),
            ("height", json!(600)),
            ("textSize", json!(6)),
            ("text", json!("Services")),
        ] {
            frame[key] = value;
        }
        let at = version.to_string();
        let answer = post_changes(
            &app,
            &at,
            json!([
                { "op": "create", "ref": "f", "brick": frame },
                { "op": "create", "ref": "b", "brick": plain(300, 400) },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let framed = answer.json()["ids"]["f"].as_i64().expect("an id");
        let boxed = answer.json()["ids"]["b"].as_i64().expect("an id");

        // A title of two lines, or a change of kind either way: refused, nothing written
        // The board's sequence before: the baker may empty the change log a second after the
        // batch, so a refused change is told by the sequence, which only a write moves
        let before = describe(&app).await["seq"].clone();
        for (id, fields, reason) in [
            (
                framed,
                json!({ "text": "Two\nlines" }),
                "a frame's title is one line",
            ),
            (
                framed,
                json!({ "shape": 0 }),
                "a frame cannot become another shape, nor another shape a frame",
            ),
            (
                boxed,
                json!({ "shape": 5 }),
                "a frame cannot become another shape, nor another shape a frame",
            ),
        ] {
            assert_error(
                &post_changes(
                    &app,
                    &at,
                    json!([{ "op": "update", "id": id, "fields": fields }]),
                )
                .await,
                400,
                &format!("Brick {id}: {reason}."),
                "Bad Request",
            );
        }
        assert_eq!(describe(&app).await["seq"], before);
        assert_eq!(counts(&board.connect()).0, 20_002);

        // Baked into its chunk as a frame, its title and size kept
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let i = chunk
            .ids
            .iter()
            .position(|&brick| brick == framed as u64)
            .expect("baked");
        assert_eq!(
            (
                chunk.bricks.shape[i],
                chunk.bricks.fill[i],
                chunk.bricks.text_size[i],
                chunk.bricks.text[i].as_str(),
            ),
            (5, 3, 6, "Services")
        );
    });
}

#[test]
fn keeps_a_stroke_and_its_points_live_and_baked_and_refuses_what_breaks_its_rules() {
    with_board(async |app, version, board| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        // A Medium pen stroke of three points, in Blue, a straight line one unit thin
        let points = to_base64(&[
            1, 1, 0, 0, 0, 0, 0, 0, 128, 255, 127, 0, 0, 255, 255, 255, 0, 0, 64,
        ]);
        let mut stroke = plain(100, 200);
        for (key, value) in [
            ("shape", json!(6)),
            ("fill", json!(0)),
            ("border", json!(0)),
            ("text", json!("")),
            ("width", json!(300)),
            ("height", json!(1)),
            ("color", json!(2)),
            ("points", json!(points)),
        ] {
            stroke[key] = value;
        }
        let at = version.to_string();
        let answer = post_changes(
            &app,
            &at,
            json!([
                { "op": "create", "ref": "s", "brick": stroke },
                { "op": "create", "ref": "b", "brick": plain(300, 400) },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let drawn = answer.json()["ids"]["s"].as_i64().expect("an id");
        let boxed = answer.json()["ids"]["b"].as_i64().expect("an id");

        // Described live with its points, as sent, while the baker has not taken it yet
        let live = describe(&app).await["live"].clone();
        if let Some(mine) = live
            .as_array()
            .expect("live")
            .iter()
            .find(|brick| brick["id"] == json!(drawn))
        {
            assert_eq!(mine["brick"]["points"], json!(points));
        }

        // A text, a fill, a change of kind either way, or points on a box: refused
        let before = describe(&app).await["seq"].clone();
        for (id, fields, reason) in [
            (drawn, json!({ "text": "Hi" }), "a stroke has no text"),
            (
                drawn,
                json!({ "fill": 2 }),
                "a stroke has no fill and no border",
            ),
            (
                drawn,
                json!({ "shape": 0 }),
                "a stroke cannot become another shape, nor another shape a stroke",
            ),
            (
                boxed,
                json!({ "shape": 6 }),
                "a stroke cannot become another shape, nor another shape a stroke",
            ),
            (
                boxed,
                json!({ "points": points }),
                "only a stroke has points",
            ),
        ] {
            assert_error(
                &post_changes(
                    &app,
                    &at,
                    json!([{ "op": "update", "id": id, "fields": fields }]),
                )
                .await,
                400,
                &format!("Brick {id}: {reason}."),
                "Bad Request",
            );
        }
        assert_eq!(describe(&app).await["seq"], before);

        // Baked into its chunk as a stroke, its points kept byte for byte
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let i = chunk
            .ids
            .iter()
            .position(|&brick| brick == drawn as u64)
            .expect("baked");
        assert_eq!(
            (
                chunk.bricks.shape[i],
                chunk.bricks.color[i],
                chunk.bricks.height[i],
                to_base64(&chunk.bricks.points[i]),
            ),
            (6, 2, 1.0, points)
        );
    });
}

#[test]
fn hands_out_group_ids_once_and_keeps_the_members_groups_live_and_baked() {
    with_board(async |app, version, board| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        // Two blocks of ids: the second starts where the first ended
        let first = send_json(&app, "POST", "/v1/board/groups", &json!({ "count": 4 })).await;
        assert_eq!(first.status, StatusCode::OK);
        let start = first.json()["first"].as_u64().expect("a first id");
        let second = send_json(&app, "POST", "/v1/board/groups", &json!({ "count": 2 })).await;
        assert_eq!(second.json(), json!({ "first": start + 4, "count": 2 }));
        assert_error(
            &send_json(&app, "POST", "/v1/board/groups", &json!({ "count": 257 })).await,
            400,
            "count: not an integer from 1 to 256",
            "Bad Request",
        );

        // A brick in two groups, nested; another in none
        let mut grouped = plain(100, 200);
        grouped["groups"] = json!([start, start + 1]);
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "a", "brick": grouped },
                { "op": "create", "ref": "b", "brick": plain(140, 220) },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let id = |name: &str| answer.json()["ids"][name].as_u64().expect("an id");
        let (a, b) = (id("a"), id("b"));

        // Ungrouped by an update
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "update", "id": b, "fields": { "groups": [start + 2] } }]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let live = describe(&app).await["live"].clone();
        let groups_of = |brick: u64| {
            live.as_array()
                .expect("live")
                .iter()
                .find(|row| row["id"] == json!(brick))
                .expect("live")["brick"]["groups"]
                .clone()
        };
        assert_eq!(
            [groups_of(a), groups_of(b)],
            [json!([start, start + 1]), json!([start + 2])]
        );

        // Baked into the chunk
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let at = |brick: u64| {
            chunk
                .ids
                .iter()
                .position(|&one| one == brick)
                .expect("baked")
        };
        assert_eq!(chunk.bricks.groups[at(a)], [start as u32, start as u32 + 1]);
        assert_eq!(chunk.bricks.groups[at(b)], [start as u32 + 2]);

        // A group twice is refused
        assert_error(
            &post_changes(
                &app,
                &version.to_string(),
                json!([{ "op": "update", "id": a, "fields": { "groups": [3, 3] } }]),
            )
            .await,
            400,
            "0.fields.groups: a group twice",
            "Bad Request",
        );
    });
}

#[test]
fn stacks_the_bricks_by_order_then_id_live_and_baked_and_tells_the_orders_ends() {
    with_board(async |app, version, board| {
        // The baker held: the batches below stay live until this test bakes them itself
        let _held = app.baker.hold();
        let top = describe(&app).await["orders"]["top"]
            .as_u64()
            .expect("a top");
        let bottom = describe(&app).await["orders"]["bottom"]
            .as_u64()
            .expect("a bottom");
        assert_eq!(bottom, 1 << 20);

        // Two boxes created without an order go on top, in turn; a third sent to the back
        let mut under = plain(300, 200);
        under["order"] = json!(bottom - 2);
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "a", "brick": plain(100, 200) },
                { "op": "create", "ref": "b", "brick": plain(140, 220) },
                { "op": "create", "ref": "c", "brick": under },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let id = |name: &str| answer.json()["ids"][name].as_u64().expect("an id");
        let (a, b, c) = (id("a"), id("b"), id("c"));
        let orders = describe(&app).await["orders"].clone();
        assert_eq!(orders, json!({ "top": top + 4, "bottom": bottom - 2 }));

        // A brought over b: an order given by an update
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "update", "id": a, "fields": { "order": top + 6 } }]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let live = describe(&app).await["live"].clone();
        let order_of = |brick: u64| {
            live.as_array()
                .expect("live")
                .iter()
                .find(|row| row["id"] == json!(brick))
                .expect("live")["brick"]["order"]
                .clone()
        };
        assert_eq!(
            [order_of(a), order_of(b), order_of(c)],
            [json!(top + 6), json!(top + 4), json!(bottom - 2)]
        );

        // Baked by order, then id: c first, the seed's bricks, then b, then a
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let count = chunk.ids.len();
        assert_eq!(chunk.ids[0], c);
        assert_eq!(&chunk.ids[count - 2..], [b, a]);
        assert!(chunk.bricks.order.windows(2).all(|pair| pair[0] <= pair[1]));

        // An order out of its range is refused
        assert_error(
            &post_changes(
                &app,
                &version.to_string(),
                json!([{ "op": "update", "id": a, "fields": { "order": 4_194_304 } }]),
            )
            .await,
            400,
            "0.fields.order: not an integer from 0 to 4194303",
            "Bad Request",
        );
    });
}

#[test]
// The writer is held across the description's await on purpose: the baker waits meanwhile
fn keeps_a_note_and_a_brick_sized_by_hand_live_and_baked() {
    with_board(async |app, version, board| {
        // The baker held from before the batch until the live description is read, however slow
        // the machine; let go, it bakes the batch on its own
        let held = app.baker.hold();
        // A note created at the origin's chunk, then a brick of the seed resized by hand
        let mut note = plain(100, 200);
        note["shape"] = json!(2);
        let resized = id_in(0, 0);
        let answer = post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "create", "ref": "n", "brick": note },
                { "op": "update", "id": resized, "fields": { "width": 300, "handSized": true } },
            ]),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let created = answer.json()["ids"]["n"].as_i64().expect("an id");

        // Described live with their shape and flag
        let live = describe(&app).await;
        let described = |id: i64| {
            live["live"]
                .as_array()
                .expect("live")
                .iter()
                .find(|change| change["id"] == json!(id))
                .map(|change| {
                    (
                        change["brick"]["shape"].clone(),
                        change["brick"]["handSized"].clone(),
                    )
                })
        };
        assert_eq!(described(created), Some((json!(2), json!(false))));
        assert_eq!(described(resized).map(|(_, flag)| flag), Some(json!(true)));

        // Baked into their chunk with them; a flag that is not a boolean refused
        drop(held);
        let mut alone = Alone::new(&app, board);
        alone.bake();
        drop(alone);
        let connection = board.connect();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let at = |id: i64| {
            chunk
                .ids
                .iter()
                .position(|&brick| brick == id as u64)
                .expect("baked")
        };
        assert_eq!(chunk.bricks.shape[at(created)], 2);
        assert_eq!(chunk.bricks.hand_sized[at(created)], 0);
        assert_eq!(chunk.bricks.hand_sized[at(resized)], 1);
        let refused = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "update", "id": resized, "fields": { "handSized": 1 } }]),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    });
}

#[test]
fn paints_again_every_tile_a_brick_covered_and_covers_moved_across_a_chunks_edge() {
    with_board(async |app, version, board| {
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([{
                "op": "update",
                "id": id_in(0, 0),
                "fields": { "x": CHUNK_SIZE - 100.0, "y": CHUNK_SIZE - 50.0, "width": 400, "height": 400 },
            }]),
        );
        alone.bake();
        let connection = board.connect();

        let dirty: Vec<(i64, i64)> = connection
            .prepare("SELECT cx, cy FROM board_preview_dirty ORDER BY cy, cx")
            .expect("prepare")
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        for place in [(0, 0), (1, 0), (0, 1), (1, 1)] {
            assert!(dirty.contains(&place), "{place:?} not in {dirty:?}");
        }
        assert!(alone.bake_preview());
        let whole = bake_preview(
            &read_all_bricks(&connection),
            &Clips::default(),
            &Paints::default(),
        )
        .expect("baked")
        .expect("a preview");
        // The seed's ellipses fill the palette with their edges' shades: a colour the patch lacks
        // is painted with the nearest one the palette holds, and a whole bake fits its colours anew (20
        // levels apart at most on 3 pixels of a million, measured; docs/specs/page-settings.md)
        assert!(pixels_within(&stored_preview(&connection), &whole.png, 20));
    });
}

#[test]
fn keeps_a_brick_turned_and_paints_again_every_tile_its_turned_box_covered() {
    with_board(async |app, version, board| {
        // A box of 2 000 units just right of chunk 1's left edge, turned an eighth of a turn: its
        // turned box overhangs chunk 0 (docs/specs/rotation.md)
        let turned = id_in(1, 0);
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([{
                "op": "update",
                "id": turned,
                "fields": { "x": CHUNK_SIZE + 10.0, "y": 1000, "width": 2000, "height": 2000, "angle": 0.125 },
            }]),
        );
        alone.bake();
        let connection = board.connect();
        let dirty = |connection: &rusqlite::Connection| -> Vec<(i64, i64)> {
            connection
                .prepare("SELECT cx, cy FROM board_preview_dirty ORDER BY cy, cx")
                .expect("prepare")
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .expect("query")
                .collect::<Result<_, _>>()
                .expect("rows")
        };
        let marked = dirty(&connection);
        assert!(marked.contains(&(0, 0)), "(0, 0) not in {marked:?}");
        assert!(marked.contains(&(1, 0)), "(1, 0) not in {marked:?}");

        // Stored, and baked into its chunk, as an eighth of a turn
        let stored: f64 = connection
            .query_row("SELECT angle FROM brick WHERE id = ?1", [turned], |row| {
                row.get(0)
            })
            .expect("the brick");
        assert_eq!(stored, 0.125);
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 1, 0).expect("the chunk"),
        ))
        .expect("a chunk");
        let i = chunk
            .ids
            .iter()
            .position(|&brick| brick == turned as u64)
            .expect("baked");
        assert_eq!(chunk.bricks.angle[i], 8_192);

        // The patched preview is the whole one, the turned box painted where it overhangs
        assert!(alone.bake_preview());
        let whole = bake_preview(
            &read_all_bricks(&connection),
            &Clips::default(),
            &Paints::default(),
        )
        .expect("baked")
        .expect("a preview");
        assert!(pixels_within(&stored_preview(&connection), &whole.png, 20));

        // Moved far away, the tiles its turned box covered are painted again
        alone.save(
            version,
            json!([{ "op": "update", "id": turned, "fields": { "x": CHUNK_SIZE * 3.0 } }]),
        );
        alone.bake();
        let marked = dirty(&connection);
        assert!(marked.contains(&(0, 0)), "(0, 0) not in {marked:?}");
        assert!(alone.bake_preview());
        let whole = bake_preview(
            &read_all_bricks(&connection),
            &Clips::default(),
            &Paints::default(),
        )
        .expect("baked")
        .expect("a preview");
        assert!(pixels_within(&stored_preview(&connection), &whole.png, 16));

        // A frame is not turned
        let mut frame = plain(100, 200);
        for (key, value) in [
            ("shape", json!(5)),
            ("fill", json!(0)),
            ("width", json!(800)),
            ("height", json!(600)),
            ("angle", json!(0.25)),
        ] {
            frame[key] = value;
        }
        assert_error(
            &post_changes(
                &app,
                &version.to_string(),
                json!([{ "op": "create", "ref": "f", "brick": frame }]),
            )
            .await,
            400,
            "0.brick: a frame is not turned",
            "Bad Request",
        );
    });
}

#[test]
fn bakes_a_brick_of_30_000_units_and_paints_again_every_tile_it_covers() {
    with_board(async |app, version, board| {
        // Its own chunk holds it, and the preview of the ones it covers finds it from there,
        // unturned then turned (docs/specs/layouts-without-limits.md)
        let large = id_in(0, 0);
        let mut alone = Alone::new(&app, board);
        let connection = board.connect();

        for (fields, next) in [
            (
                json!({ "x": 1000, "y": 1000, "width": 30_000, "height": 12_000.5 }),
                id_in(1, 0),
            ),
            (json!({ "angle": 0.125 }), id_in(0, 1)),
        ] {
            alone.save(
                version,
                json!([{ "op": "update", "id": large, "fields": fields }]),
            );
            alone.bake();
            let chunk = decode_chunk(&gunzip(
                &stored_chunk(&connection, 0, 0).expect("the chunk"),
            ))
            .expect("a chunk");
            let i = chunk
                .ids
                .iter()
                .position(|&brick| brick == large as u64)
                .expect("baked");
            assert_eq!(
                (chunk.bricks.width[i], chunk.bricks.height[i]),
                (30_000.0, 12_000.5)
            );

            // Another brick of a chunk it covers changed alone: that chunk's tile still shows it
            alone.save(
                version,
                json!([{ "op": "update", "id": next, "fields": { "fill": 5 } }]),
            );
            alone.bake();
            assert!(alone.bake_preview());
            let whole = bake_preview(
                &read_all_bricks(&connection),
                &Clips::default(),
                &Paints::default(),
            )
            .expect("baked")
            .expect("a preview");
            assert!(pixels_within(&stored_preview(&connection), &whole.png, 40));
        }

        let plan: String = connection
            .prepare(
                "EXPLAIN QUERY PLAN SELECT id FROM brick WHERE (width > 2047 OR height > 2047)
                 AND y BETWEEN 0 AND 1 AND x BETWEEN 0 AND 1",
            )
            .expect("prepare")
            .query_row([], |row| row.get(3))
            .expect("a plan");
        assert!(plan.contains("brick_large_idx"), "{plan}");
    });
}

#[test]
fn bakes_the_whole_preview_when_no_chunk_baked_is_recorded() {
    with_board(async |app, version, board| {
        let mut alone = Alone::new(&app, board);
        alone.save(
            version,
            json!([{ "op": "update", "id": id_in(0, 0), "fields": { "fill": 5 } }]),
        );
        alone.bake();
        let connection = board.connect();
        connection
            .execute("DELETE FROM board_preview_dirty", [])
            .expect("delete");

        assert!(alone.bake_preview());

        let whole = bake_preview(
            &read_all_bricks(&connection),
            &Clips::default(),
            &Paints::default(),
        )
        .expect("baked")
        .expect("a preview");
        assert_eq!(stored_preview(&connection), whole.png);
    });
}

#[test]
fn bakes_nothing_of_a_batch_a_seed_replaced() {
    with_board(async |app, version, board| {
        Alone::new(&app, board).save(
            version,
            json!([{ "op": "update", "id": 1, "fields": { "fill": 5 } }]),
        );
        // A seed empties the log: the batch saved before it is not baked into the new board
        reseed(&app, &generate_bricks(100, 1), &[]);

        assert_eq!(
            Alone::new(&app, board).bake(),
            Some(ChunksBaked {
                baked: 0,
                chunks: 0
            })
        );
        assert_eq!(describe(&app).await["count"], json!(100));
    });
}
