// The project's versions (docs/specs/variables-and-prefabs.md, step 6): a version saved as a copy
// of the project's file in the folder beside it and listed with its name, day and size; looked at
// read only on an address of its own, every write there refused; going back, which saves today's
// state first, then puts the project as it was, its list of versions kept and the open pages made
// to load again; a version deleted; and an agent, which may save one but neither go back to one nor
// delete one.

mod common;

use std::path::Path;
use std::sync::Arc;

use applied_server::http::App;
use applied_server::versions::folder_of;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, post_changes, request, send_json, serve};
use serde_json::{Value, json};

// The versions' folder removed with the test's board
struct Folder<'a>(&'a Path);

impl Drop for Folder<'_> {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(folder_of(self.0));
    }
}

// A box with a text, as a batch carries it
fn boxed(text: &str) -> Value {
    let mut brick = common::plain(0, 0);
    brick["text"] = json!(text);
    brick
}

// The board's version, as the page reads it
async fn version_of(app: &Arc<App>) -> String {
    describe(app).await["version"].to_string()
}

// A box made on today's project: its id
async fn make(app: &Arc<App>, text: &str) -> i64 {
    let version = version_of(app).await;
    let answer = post_changes(
        app,
        &version,
        json!([{ "op": "create", "ref": "b", "brick": boxed(text) }]),
    )
    .await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
    answer.json()["ids"]["b"].as_i64().expect("an id")
}

// The prefabs' and the remarks' revisions
fn revisions(board: &TempBoard) -> Vec<i64> {
    board
        .connect()
        .prepare("SELECT value FROM meta WHERE key IN ('prefab_rev', 'remark_rev') ORDER BY key")
        .expect("a query")
        .query_map([], |row| row.get(0))
        .expect("rows")
        .collect::<Result<_, _>>()
        .expect("revisions")
}

// The texts of the project's boxes, sorted
fn texts(board: &TempBoard) -> Vec<String> {
    let connection = board.connect();
    let mut texts: Vec<String> = connection
        .prepare("SELECT text FROM brick")
        .expect("a query")
        .query_map([], |row| row.get(0))
        .expect("rows")
        .collect::<Result<_, _>>()
        .expect("texts");
    texts.sort();
    texts
}

// The texts of the boxes a board's search finds for "screen": today's (base "/v1") or a version's
async fn screens(app: &Arc<App>, base: &str) -> Vec<String> {
    let found = get(app, &format!("{base}/search?q=screen"), &[]).await;
    assert_eq!(found.status, StatusCode::OK);
    let mut texts: Vec<String> = found.json()["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .filter_map(|brick| brick["text"].as_str().map(str::to_owned))
        .collect();
    texts.sort();
    texts
}

async fn save(app: &Arc<App>, name: &str) -> Value {
    let answer = send_json(app, "POST", "/v1/versions", &json!({ "name": name })).await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
    answer.json()
}

async fn listed(app: &Arc<App>) -> Vec<Value> {
    let answer = get(app, "/v1/versions", &[]).await;
    assert_eq!(answer.status, StatusCode::OK);
    answer.json()["versions"]
        .as_array()
        .expect("a list")
        .clone()
}

#[test]
fn saves_a_version_beside_the_project_and_lists_it() {
    let board = TempBoard::new();
    let _folder = Folder(&board.path);

    serve(&board, async |app| {
        make(&app, "Old screen").await;
        assert!(listed(&app).await.is_empty());

        // A name is required, 100 characters at most
        let empty = send_json(&app, "POST", "/v1/versions", &json!({ "name": "  " })).await;
        assert_eq!(empty.status, StatusCode::BAD_REQUEST);
        let long = "x".repeat(101);
        let long = send_json(&app, "POST", "/v1/versions", &json!({ "name": long })).await;
        assert_eq!(long.status, StatusCode::BAD_REQUEST);

        let saved = save(&app, "  Before the redesign ").await;
        assert_eq!(saved["name"], json!("Before the redesign"));
        assert_eq!(saved["by"], json!("person"));
        assert!(saved["made"].as_str().is_some_and(|day| day.ends_with('Z')));

        // A file of its own in `<project>.versions/`, beside the project's file: the size listed
        let folder = folder_of(&board.path);
        assert_eq!(folder.parent(), board.path.parent());
        let files: Vec<_> = std::fs::read_dir(&folder)
            .expect("the folder")
            .map(|entry| entry.expect("an entry").path())
            .collect();
        assert_eq!(files.len(), 1, "{files:?}");
        let size = std::fs::metadata(&files[0]).expect("the file").len();
        assert_eq!(saved["size"], json!(size));
        assert!(size > 0);

        // The latest first
        save(&app, "Second").await;
        let names: Vec<Value> = listed(&app)
            .await
            .iter()
            .map(|one| one["name"].clone())
            .collect();
        assert_eq!(names, [json!("Second"), json!("Before the redesign")]);
    });
}

#[test]
fn opens_a_version_read_only_on_an_address_of_its_own() {
    let board = TempBoard::new();
    let _folder = Folder(&board.path);

    serve(&board, async |app| {
        make(&app, "Old screen").await;
        let saved = save(&app, "Before").await;
        let id = saved["id"].as_i64().expect("an id");
        make(&app, "New screen").await;

        // The version's board, as it was: one box, where today's has two
        let base = format!("/v1/versions/{id}/view");
        let theirs = get(&app, &format!("{base}/board"), &[]).await;
        assert_eq!(theirs.status, StatusCode::OK);
        let theirs = theirs.json();
        assert_eq!(screens(&app, "/v1").await, ["New screen", "Old screen"]);
        assert_eq!(screens(&app, &base).await, ["Old screen"]);

        // Its other reads answer: the layers of its page
        let layers = get(&app, &format!("{base}/pages/1/layers"), &[]).await;
        assert_eq!(layers.status, StatusCode::OK);
        assert_eq!(layers.json()["total"], json!(1));

        // Every write refused, the version's file left as it was
        let version = theirs["version"].to_string();
        let refused = send_json(
            &app,
            "POST",
            &format!("{base}/board/{version}/changes"),
            &json!({ "changes": [{ "op": "create", "ref": "b", "brick": boxed("Never") }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN);
        let renamed = send_json(
            &app,
            "PUT",
            &format!("{base}/board/title"),
            &json!({ "title": "Never" }),
        )
        .await;
        assert_eq!(renamed.status, StatusCode::FORBIDDEN);
        let deleted = request(&app, "DELETE", &format!("{base}/pages/1"), &[], Vec::new()).await;
        assert_eq!(deleted.status, StatusCode::FORBIDDEN);
        assert_eq!(screens(&app, &base).await, ["Old screen"]);

        // No such version: 404
        let none = get(&app, "/v1/versions/999/view/board", &[]).await;
        assert_eq!(none.status, StatusCode::NOT_FOUND);
    });
}

#[test]
fn goes_back_to_a_version_after_saving_today_s_state() {
    let board = TempBoard::new();
    let _folder = Folder(&board.path);

    serve(&board, async |app| {
        make(&app, "Old screen").await;
        let before = save(&app, "Before the redesign").await;
        let id = before["id"].as_i64().expect("an id");
        make(&app, "Redrawn screen").await;
        let version = describe(&app).await["version"].clone();
        assert_eq!(texts(&board), ["Old screen", "Redrawn screen"]);
        // Prefabs and remarks changed since, as their revisions say
        board
            .connect()
            .execute(
                "UPDATE meta SET value = value + 5 WHERE key IN ('prefab_rev', 'remark_rev')",
                [],
            )
            .expect("revised");
        let revised = revisions(&board);

        let answer = request(
            &app,
            "POST",
            &format!("/v1/versions/{id}/back"),
            &[],
            Vec::new(),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let saved = answer.json()["saved"].clone();
        assert_eq!(
            saved["name"],
            json!("Before going back to “Before the redesign”")
        );

        // The project as it was, its board's version moved on so the open pages load again
        assert_eq!(texts(&board), ["Old screen"]);
        let now = describe(&app).await;
        assert_eq!(screens(&app, "/v1").await, ["Old screen"]);
        assert!(now["version"].as_i64() > version.as_i64(), "{now}");
        // Nor is a revision given again: the prefabs' pictures are kept by theirs
        assert!(
            revisions(&board)
                .iter()
                .zip(&revised)
                .all(|(now, then)| now > then)
        );

        // Its versions are today's list, the one holding today's state first
        let names: Vec<Value> = listed(&app)
            .await
            .iter()
            .map(|one| one["name"].clone())
            .collect();
        assert_eq!(
            names,
            [
                json!("Before going back to “Before the redesign”"),
                json!("Before the redesign"),
            ]
        );

        // Nothing was lost: today's state of then, read in its version
        let kept = saved["id"].as_i64().expect("an id");
        let base = format!("/v1/versions/{kept}/view");
        assert_eq!(screens(&app, &base).await, ["Old screen", "Redrawn screen"]);

        // The project goes on: a box made after going back is saved
        make(&app, "After").await;
        assert_eq!(texts(&board), ["After", "Old screen"]);

        // Going back to it again gives back the redrawn screen
        let again = request(
            &app,
            "POST",
            &format!("/v1/versions/{kept}/back"),
            &[],
            Vec::new(),
        )
        .await;
        assert_eq!(again.status, StatusCode::OK);
        assert_eq!(texts(&board), ["Old screen", "Redrawn screen"]);

        let none = request(&app, "POST", "/v1/versions/999/back", &[], Vec::new()).await;
        assert_eq!(none.status, StatusCode::NOT_FOUND);
    });
}

#[test]
fn deletes_a_version_and_its_file() {
    let board = TempBoard::new();
    let _folder = Folder(&board.path);

    serve(&board, async |app| {
        make(&app, "Old screen").await;
        let saved = save(&app, "To delete").await;
        let id = saved["id"].as_i64().expect("an id");
        // Looked at first: let go of before its file is removed
        let seen = get(&app, &format!("/v1/versions/{id}/view/board"), &[]).await;
        assert_eq!(seen.status, StatusCode::OK);

        let answer = request(
            &app,
            "DELETE",
            &format!("/v1/versions/{id}"),
            &[],
            Vec::new(),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        assert!(listed(&app).await.is_empty());
        let left = std::fs::read_dir(folder_of(&board.path))
            .expect("the folder")
            .filter_map(Result::ok)
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
            .count();
        assert_eq!(left, 0);

        let again = request(
            &app,
            "DELETE",
            &format!("/v1/versions/{id}"),
            &[],
            Vec::new(),
        )
        .await;
        assert_eq!(again.status, StatusCode::NOT_FOUND);
    });
}

// A message posted to /mcp with the agents' token: its result
async fn mcp(app: &Arc<App>, message: Value) -> Value {
    let token = format!("Bearer {}", app.agents.token());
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
    .await;
    assert_eq!(answer.status, StatusCode::OK);
    answer.json()
}

#[test]
fn an_agent_saves_a_version_but_neither_goes_back_nor_deletes() {
    let board = TempBoard::new();
    let _folder = Folder(&board.path);

    serve(&board, async |app| {
        make(&app, "Old screen").await;
        let mode = |mode: &str| json!({ "mode": mode });
        assert_eq!(
            send_json(&app, "PUT", "/v1/agents", &mode("read"))
                .await
                .status,
            StatusCode::OK
        );

        // Its guidance asks for one before a large change; save_version is its only versions' tool
        let started = mcp(
            &app,
            json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }),
        )
        .await;
        assert!(
            started["result"]["instructions"]
                .as_str()
                .is_some_and(|text| text.contains("save_version"))
        );
        let tools = mcp(
            &app,
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        )
        .await;
        let names: Vec<&str> = tools["result"]["tools"]
            .as_array()
            .expect("tools")
            .iter()
            .filter_map(|tool| tool["name"].as_str())
            .filter(|name| name.contains("version"))
            .collect();
        assert_eq!(names, ["save_version"]);

        let call = json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": { "name": "save_version", "arguments": { "name": "Before the agent's redesign" } } });

        // A write: refused while agents may only read
        let refused = mcp(&app, call.clone()).await;
        assert_eq!(refused["result"]["isError"], json!(true));
        assert!(listed(&app).await.is_empty());

        send_json(&app, "PUT", "/v1/agents", &mode("write")).await;
        let saved = mcp(&app, call).await;
        assert_eq!(saved["result"]["isError"], json!(false), "{saved}");
        let versions = listed(&app).await;
        assert_eq!(versions.len(), 1);
        assert_eq!(versions[0]["name"], json!("Before the agent's redesign"));
        assert_eq!(versions[0]["by"], json!("agent"));

        // No tool goes back nor deletes
        for name in ["go_back_to_version", "restore_version", "delete_version"] {
            let unknown = mcp(
                &app,
                json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call",
                        "params": { "name": name, "arguments": { "version": versions[0]["id"] } } }),
            )
            .await;
            assert!(unknown["error"].is_object(), "{name}: {unknown}");
        }
        assert_eq!(listed(&app).await.len(), 1);
        assert_eq!(texts(&board), ["Old screen"]);
    });
}
