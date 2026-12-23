// What a request waits for (docs/specs/session-recorder.md, "The improvement loop"): never a connection held by
// another that only reads, never a bake at work. What is answered meanwhile is counted, not timed, so that a busy PC
// does not fail them.

use crate::common;

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

use applied_contracts::brick::inside_origin;
use applied_server::readers::READERS;
use applied_server::thumbs::bake_thumbs;
use common::{TempBoard, get, plain, post_changes, send_json, serve};
use serde_json::json;

// Far longer than any answer: only a request that waits for ever reaches it
const FOR_EVER: Duration = Duration::from_secs(20);
// How many long bakes the requests are asked during
const BAKES: usize = 6;

#[test]
fn a_request_is_answered_while_others_still_read() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // As many slow reads as may run with one connection left
        let held: Vec<_> = (1..READERS).map(|_| app.reader.take()).collect();
        assert!(!held.is_empty(), "there is one reader only");

        for uri in [
            "/v1/board",
            "/v1/variables",
            "/v1/links?bricks=1",
            "/v1/pages/1/colours",
            "/v1/pages/1/layers",
        ] {
            let answer = tokio::time::timeout(FOR_EVER, get(&app, uri, &[])).await;
            assert_eq!(answer.expect(uri).status, 200, "{uri}");
        }
    });
}

#[test]
fn requests_are_answered_while_a_long_bake_runs() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(&app, "POST", "/v1/pages", &json!({ "section": 1 }))
            .await
            .json();
        let region = u32::try_from(page["region"].as_i64().expect("a region")).expect("a region");
        let (x, y) = inside_origin(region);
        let version = get(&app, "/v1/board", &[]).await.json()["version"].to_string();
        // The board's own bakes put off: the one below is alone, and writes with the server's writer
        let _held = app.baker.hold();

        for batch in 0..80_i64 {
            let bricks = (0..500_i64).map(|i| {
                let mut brick = plain(
                    x as i64 + i % 100 * 130,
                    y as i64 + (batch * 5 + i / 100) * 70,
                );
                brick["text"] = json!(format!(
                    "Number {i} of batch {batch}, a text of several lines"
                ));
                json!({ "op": "create", "ref": format!("r{batch}-{i}"), "brick": brick })
            });
            let saved = post_changes(&app, &version, bricks.collect()).await;
            assert_eq!(saved.status, 200);
        }

        // Painted again and again: the bake at work, counted from 1, or 0 between two
        let at_work = AtomicUsize::new(0);
        let over = AtomicBool::new(false);
        // The changes and the readings asked and answered within one bake
        let mut within = [0, 0];
        std::thread::scope(|scope| {
            scope.spawn(|| {
                let mut reader = board.connect();

                for bake in 1..=BAKES {
                    let forget = "UPDATE inside_thumb SET src = '', count = -1";
                    board.connect().execute(forget, []).expect("forgotten");
                    at_work.store(bake, Ordering::SeqCst);
                    assert!(bake_thumbs(&mut reader, &app.writer).expect("baked") >= 1);
                    at_work.store(0, Ordering::SeqCst);
                }

                over.store(true, Ordering::SeqCst);
            });
            let requests = async {
                let mut asked = 0;

                while !over.load(Ordering::SeqCst) {
                    let kind = asked % 2;
                    let bake = at_work.load(Ordering::SeqCst);
                    let answer = if kind == 0 {
                        let brick = plain(asked as i64 % 100 * 200, 0);
                        let change = json!([{ "op": "create", "ref": "a", "brick": brick }]);
                        post_changes(&app, &version, change).await
                    } else {
                        get(&app, "/v1/links?bricks=1", &[]).await
                    };
                    assert_eq!(answer.status, 200);
                    within[kind] += usize::from(bake > 0 && at_work.load(Ordering::SeqCst) == bake);
                    asked += 1;
                }
            };
            tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(requests));
        });
        // A bake that held the writer would let no change through until its end
        assert!(
            within.iter().all(|&answered| answered > BAKES),
            "{within:?} changes and readings were answered within {BAKES} bakes"
        );
    });
}
