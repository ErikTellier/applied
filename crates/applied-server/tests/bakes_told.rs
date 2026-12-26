// A change that goes by the notebook, or by an agent, may write bricks: the boxes that read a
// deleted page's lines, the cards that carry a page's name. The baker is told of it as of a batch
// (docs/specs/live-layer.md, API). Untold, it sees the file changed on its own, but only once no
// preview waits, up to ten seconds later: until then those bricks stay live, and a page that holds
// nothing did not look empty. So each change here is made while a preview waits, and must be baked
// before that preview: the order is what is checked, not a time, whatever the load.

use crate::common;

use std::sync::Arc;
use std::time::{Duration, Instant};

use applied_server::http::App;
use applied_server::store::{BoardState, read_state};
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, post_changes, request, send_json, serve};
use serde_json::{Value, json};

fn state(board: &TempBoard) -> BoardState {
    read_state(&board.connect())
        .expect("a read")
        .expect("a board")
}

// Waits until every change is baked; the preview's revision then
async fn baked(board: &TempBoard) -> i64 {
    let deadline = Instant::now() + Duration::from_secs(30);

    loop {
        let now = state(board);

        if now.seq == now.baked {
            return now.preview_rev;
        }

        assert!(Instant::now() < deadline, "never baked: {now:?}");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

// The change just made wrote a brick, which is baked before the preview that waits
async fn baked_before_the_preview(board: &TempBoard, seq: i64, what: &str) {
    let before = state(board);
    assert!(before.seq > seq, "{what}: no brick was written");
    assert_eq!(
        baked(board).await,
        before.preview_rev,
        "{what}: the baker was not told, the bricks waited for the preview"
    );
}

async fn post(app: &Arc<App>, uri: &str, body: Value) -> Value {
    let answer = send_json(app, "POST", uri, &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{uri}: {:?}", answer.json());
    answer.json()
}

async fn tool(app: &Arc<App>, name: &str, arguments: Value) {
    let token = format!("Bearer {}", app.agents.token());
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": { "name": name, "arguments": arguments } });
    let answer = request(
        app,
        "POST",
        "/mcp",
        &[
            ("content-type", "application/json"),
            ("authorization", token.as_str()),
        ],
        serde_json::to_vec(&message).expect("JSON"),
    )
    .await
    .json();
    assert_ne!(answer["result"]["isError"], json!(true), "{name}: {answer}");
    assert!(answer["error"].is_null(), "{name}: {answer}");
}

#[test]
fn a_page_deleted_bakes_the_boxes_that_read_its_lines() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = post(
            &app,
            "/v1/pages",
            json!({ "section": 1, "title": "Sums", "kind": "variables" }),
        )
        .await["id"]
            .clone();
        post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "home": page, "name": "Q", "input": "5 m" }] }),
        )
        .await;
        let version = describe(&app).await["version"].to_string();
        let made = post_changes(
            &app,
            &version,
            json!([{ "op": "create", "ref": "box", "brick": plain(0, 0) }]),
        )
        .await;
        post(
            &app,
            "/v1/blocks",
            json!({ "blocks": [{ "brick": made.json()["ids"]["box"], "input": "= Q * 2" }] }),
        )
        .await;
        baked(&board).await;

        let seq = state(&board).seq;
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{page}"), &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK, "{:?}", deleted.json());
        baked_before_the_preview(&board, seq, "a page deleted").await;
    });
}

// Agents let in, a page, its card on the first page, and all of it baked
async fn with_a_card(app: &Arc<App>, board: &TempBoard) -> i64 {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
    let page = post(app, "/v1/pages", json!({ "section": 1, "title": "Plans" })).await["id"]
        .as_i64()
        .expect("an id");
    tool(
        app,
        "place_page_card",
        json!({ "page": 1, "card": page, "x": 0, "y": 0 }),
    )
    .await;
    baked(board).await;

    page
}

#[test]
fn a_page_renamed_bakes_its_cards() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = with_a_card(&app, &board).await;
        let seq = state(&board).seq;
        let renamed = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{page}"),
            &json!({ "title": "Drawings" }),
        )
        .await;
        assert_eq!(renamed.status, StatusCode::OK, "{:?}", renamed.json());
        baked_before_the_preview(&board, seq, "a page renamed").await;
    });
}

#[test]
fn an_agent_renaming_a_page_bakes_its_cards() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = with_a_card(&app, &board).await;
        let seq = state(&board).seq;
        tool(
            &app,
            "rename_page",
            json!({ "page": page, "title": "Drawings" }),
        )
        .await;
        baked_before_the_preview(&board, seq, "an agent's rename").await;
    });
}

#[test]
fn an_agents_rename_undone_bakes_its_cards() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = with_a_card(&app, &board).await;
        tool(
            &app,
            "rename_page",
            json!({ "page": page, "title": "Drawings" }),
        )
        .await;
        baked(&board).await;
        let seq = state(&board).seq;
        post(&app, "/v1/agents/undo", json!({})).await;
        baked_before_the_preview(&board, seq, "an agent's rename undone").await;
    });
}
