// A page that goes (docs/specs/live-layer.md, "The page goes"): its last request holds the batch it had no answer to,
// then what waited behind it. Written once whichever of the two requests comes first, in the order they were made.

use crate::common;

use std::sync::Arc;
use std::time::Duration;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{Answer, TempBoard, describe, plain, send_json, serve};
use serde_json::{Value, json};

async fn post(app: &Arc<App>, body: &Value) -> Answer {
    let version = describe(app).await["version"].clone();
    send_json(app, "POST", &format!("/v1/board/{version}/changes"), body).await
}

fn named(text: &str, x: i64) -> Value {
    let mut brick = plain(x, 0);
    brick["text"] = json!(text);
    brick
}

// The bricks, by text then id
fn bricks(board: &TempBoard) -> Vec<(String, f64)> {
    board
        .connect()
        .prepare("SELECT text, x FROM brick ORDER BY text, id")
        .and_then(|mut rows| {
            rows.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect()
        })
        .expect("the bricks")
}

fn first() -> Value {
    json!({ "batch": "page-1", "changes": [
        { "op": "create", "ref": "a", "brick": named("a", 0) },
        { "op": "create", "ref": "gone", "brick": named("gone", 0) },
    ] })
}

// The first batch again, then: a moved, the other deleted, one more made, an arrow between the two
fn last() -> Value {
    json!({ "batch": "page-2", "before": first(), "changes": [
        { "op": "update", "ref": "a", "fields": { "x": 50 } },
        { "op": "delete", "ref": "gone" },
        { "op": "create", "ref": "b", "brick": named("b", 300) },
        { "op": "create", "kind": "arrow", "ref": "to", "arrow": {
            "start": { "brick": "a", "side": 1, "at": 0.5, "x": 170, "y": 30 },
            "end": { "brick": "b", "side": 3, "at": 0.5, "x": 300, "y": 30 },
            "width": 1, "dashed": false, "startHead": 0, "endHead": 1, "route": 0, "bends": [], "text": "",
            "textSize": 1, "labelAt": 0.5, "color": 0 } },
    ] })
}

fn arrows(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT count(*) FROM arrow", [], |row| row.get(0))
        .expect("the arrows")
}

#[test]
fn a_last_request_is_written_once_whichever_comes_first() {
    for order in [[0, 1], [1, 0]] {
        let board = TempBoard::new();

        serve(&board, async |app| {
            let requests = [first(), last()];

            for at in order {
                let answer = post(&app, &requests[at]).await;
                assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
            }

            // And the last one again, as a request the browser sent twice
            assert_eq!(post(&app, &last()).await.status, StatusCode::OK);
            assert_eq!(bricks(&board), [("a".into(), 50.0), ("b".into(), 300.0)]);
            assert_eq!(arrows(&board), 1);
        });
    }
}

#[test]
fn what_waited_is_written_without_a_batch_refused() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = post(
            &app,
            &json!({
                "batch": "page-2",
                // Refused whole: brick 999 does not exist
                "before": { "batch": "page-1", "changes": [
                    { "op": "create", "ref": "a", "brick": named("a", 0) },
                    { "op": "delete", "id": 999 },
                ] },
                "changes": [
                    { "op": "update", "ref": "a", "fields": { "x": 50 } },
                    { "op": "create", "ref": "b", "brick": named("b", 300) },
                ],
            }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
        assert_eq!(bricks(&board), [("b".into(), 300.0)]);
    });
}

#[test]
fn a_batch_with_no_name_is_written_each_time() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mut body = first();
        body.as_object_mut().expect("a batch").remove("batch");
        post(&app, &body).await;
        post(&app, &body).await;
        assert_eq!(bricks(&board).len(), 4);
        body["batch"] = json!(7);
        assert_eq!(post(&app, &body).await.status, StatusCode::BAD_REQUEST);
    });
}

#[test]
fn a_write_whose_page_is_gone_is_ended_and_waited_for() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // The file's write lock, held as a busy disk holds a write
        let holder = board.connect();
        holder.execute_batch("BEGIN IMMEDIATE").expect("the lock");
        assert!(app.writes.wait(0, Duration::ZERO), "nothing is written yet");
        let begun = app.writes.begun();

        // The page goes: its request is dropped, as with its connection
        let body = last();
        let gone = tokio::time::timeout(Duration::from_millis(300), post(&app, &body)).await;
        assert!(gone.is_err(), "it was answered");
        assert_eq!(app.writes.begun(), begun + 1);
        let writes = app.writes.clone();
        let waited = tokio::task::spawn_blocking(move || {
            let late = writes.wait(begun + 1, Duration::from_millis(200));
            (late, writes)
        });
        let (ended, writes) = waited.await.expect("the wait");
        assert!(!ended, "it waited no longer than asked");

        holder.execute_batch("ROLLBACK").expect("the lock let go");
        let ended =
            tokio::task::spawn_blocking(move || writes.wait(begun + 1, Duration::from_secs(20)));
        assert!(ended.await.expect("the wait"), "it was never ended");
        assert_eq!(bricks(&board), [("a".into(), 50.0), ("b".into(), 300.0)]);
    });
}

// ---------------------------------------------------------------------------------------------
// The formulas of a last request (`blocks`)

// The formulas of the project, as typed, each with the text of the box that shows it
fn formulas(board: &TempBoard) -> Vec<(String, i64)> {
    board
        .connect()
        .prepare(
            "SELECT variable.formula, count(brick_formula.brick) FROM variable
               LEFT JOIN brick_formula ON brick_formula.line = variable.id
              WHERE variable.formula IS NOT NULL GROUP BY variable.id ORDER BY variable.id",
        )
        .and_then(|mut rows| {
            rows.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect()
        })
        .expect("the formulas")
}

fn formula(reference: &str, input: &str) -> Value {
    json!({ "ref": reference, "input": input, "was": { "text": "", "rich": false } })
}

#[test]
fn the_formulas_of_a_last_request_are_written_once_after_its_changes() {
    let page = json!({ "batch": "page-2", "before": first(), "changes": [
        { "op": "delete", "ref": "gone" },
        { "op": "create", "ref": "b", "brick": named("b", 300) },
    ], "blocks": [formula("a", "=6*7"), formula("b", "=5*5+")] });

    for order in [[0, 1], [1, 0]] {
        let board = TempBoard::new();

        serve(&board, async |app| {
            let requests = [first(), page.clone()];

            for at in order {
                let answer = post(&app, &requests[at]).await;
                assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
            }

            let again = post(&app, &page).await.json();
            assert_eq!(again["blocks"], json!([{}, {}]));
            assert_eq!(bricks(&board).len(), 2);
            assert_eq!(formulas(&board).len(), 2, "{:?}", formulas(&board));
            assert!(formulas(&board).iter().all(|(_, boxes)| *boxes == 1));
        });
    }
}

#[test]
fn formulas_are_written_once_though_their_batch_came_before_without_them() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let sent = post(&app, &first()).await.json();
        let mut same = first();
        same["blocks"] = json!([formula("a", "=6*7")]);

        // The batch by the same name, twice with its formula: answered as it was, nothing created again
        for _ in 0..2 {
            let answer = post(&app, &same).await;
            assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
            assert_eq!(answer.json()["ids"], sent["ids"]);
            assert_eq!(answer.json()["blocks"], json!([{}]));
        }

        assert_eq!(bricks(&board).len(), 2);
        assert_eq!(formulas(&board).len(), 1);

        // Nothing but formulas behind it: no change to write
        let alone = json!({ "batch": "page-3", "before": first(), "changes": [],
            "blocks": [formula("gone", "=1+1")] });
        let answer = post(&app, &alone).await;
        assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
        assert_eq!(bricks(&board).len(), 2);
        assert_eq!(formulas(&board).len(), 2);
    });
}

#[test]
fn a_formula_refused_costs_neither_the_changes_nor_the_others() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = post(
            &app,
            &json!({ "batch": "page-2", "before": first(),
                "changes": [{ "op": "update", "ref": "a", "fields": { "x": 50 } }],
                "blocks": [
                    formula("nobody", "=1"),
                    7,
                    { "brick": 999_999, "input": "=1" },
                    { "ref": "a", "watch": 999_999 },
                    formula("a", "=6*7"),
                ] }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
        let blocks = answer.json()["blocks"].clone();

        for at in 0..4 {
            assert!(blocks[at]["error"].is_string(), "{at}: {blocks}");
        }

        assert_eq!(blocks[4], json!({}));
        assert!(bricks(&board).iter().any(|(_, x)| *x == 50.0));
        assert_eq!(formulas(&board).len(), 1);

        // What is no list neither, and as many times as it comes
        let unread = post(
            &app,
            &json!({ "batch": "page-4",
                "changes": [{ "op": "create", "ref": "c", "brick": named("c", 600) }],
                "blocks": "=1" }),
        )
        .await;
        assert_eq!(unread.status, StatusCode::OK, "{:?}", unread.json());
        assert!(unread.json()["blocks"][0]["error"].is_string());
        assert_eq!(bricks(&board).len(), 3);
    });
}

#[test]
fn a_formula_is_kept_though_the_changes_beside_it_are_refused() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let id = post(&app, &first()).await.json()["ids"]["a"].clone();
        let answer = post(
            &app,
            &json!({ "batch": "page-2", "changes": [{ "op": "delete", "id": 999_999 }],
                "blocks": [{ "brick": id, "input": "=6*7" }] }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::NOT_FOUND, "{:?}", answer.json());
        assert_eq!(formulas(&board).len(), 1);

        // On another board, its ids are other objects': nothing is written
        let old = send_json(
            &app,
            "POST",
            "/v1/board/1/changes",
            &json!({ "batch": "page-3", "changes": [], "blocks": [{ "brick": id, "input": "=8*9" }] }),
        )
        .await;
        assert!(
            old.json()["blocks"][0]["error"].is_string(),
            "{:?}",
            old.json()
        );
        assert_eq!(formulas(&board).len(), 1);
    });
}
