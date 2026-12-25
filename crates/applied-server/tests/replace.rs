// Find and replace through the API (docs/specs/one-simple-app.md, item 31): what is shown is what changes, on a page or
// on all; a link, a locked object, a variable's name and a page's title are left as they are; each page is put back by
// what the replacement answered, even when one of its objects is gone since.

use crate::common;

use std::sync::Arc;

use applied_contracts::brick::SHAPE_GRID;
use applied_contracts::grid::{GRID_MARK, MAX_CELL_LENGTH, read_grid};
use applied_contracts::rich_text::{LinkKind, TextLink, write_link};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, send_json, serve};
use serde_json::{Value, json};

async fn change(app: &Arc<App>, changes: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let uri = format!("/v1/board/{version}/changes");
    let saved = send_json(app, "POST", &uri, &json!({ "changes": changes })).await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    saved.json()["ids"].clone()
}

async fn ok(app: &Arc<App>, method: &str, uri: &str, body: Value) -> Value {
    let answer = send_json(app, method, uri, &body).await;
    assert!(answer.status.is_success(), "{uri}: {}", answer.json());
    answer.json()
}

async fn read(app: &Arc<App>, uri: &str) -> Value {
    let answer = get(app, uri, &[]).await;
    assert_eq!(answer.status, StatusCode::OK, "{uri}");
    answer.json()
}

fn text(board: &TempBoard, id: &Value) -> String {
    board
        .connect()
        .query_row(
            "SELECT text FROM brick WHERE id = ?1",
            [id.as_i64()],
            |row| row.get(0),
        )
        .expect("the brick")
}

fn saying(x: i64, y: i64, text: &str) -> Value {
    let mut brick = plain(x, y);
    brick["text"] = json!(text);
    brick
}

#[test]
fn changes_the_words_shown_and_puts_each_page_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = ok(
            &app,
            "POST",
            "/v1/pages",
            json!({ "section": 1, "title": "Kestrel page" }),
        )
        .await;
        let origin: (f64, f64) = {
            let region = page["region"].as_u64().expect("a region") as u32;
            applied_contracts::brick::inside_origin(region)
        };
        let link = write_link(&TextLink {
            kind: LinkKind::Page,
            id: page["id"].as_i64().expect("a page"),
            url: "",
            gone: false,
            text: "?",
        });
        let mut rich = saying(0, 0, &format!("- **a kestrel**\nsee {link} of the kestrel"));
        rich["rich"] = json!(true);
        let far = saying(origin.0 as i64 + 40, origin.1 as i64 + 40, "Kestrel, far");
        let ids = change(
            &app,
            json!([
                { "op": "create", "ref": "rich", "brick": rich },
                { "op": "create", "ref": "locked", "brick": saying(0, 200, "kestrel, held") },
                { "op": "create", "ref": "far", "brick": far },
                { "op": "create", "ref": "long", "brick": saying(0, 400, "a kestrel here") },
                { "kind": "arrow", "op": "create", "ref": "arrow", "arrow": {
                    "start": { "brick": null, "side": 0, "at": 0.5, "x": 300, "y": 0 },
                    "end": { "brick": null, "side": 0, "at": 0.5, "x": 300, "y": 200 },
                    "width": 1, "dashed": false, "startHead": 0, "endHead": 1, "route": 0, "bends": [],
                    "color": 0, "text": "to the kestrel" } },
            ]),
        )
        .await;
        change(
            &app,
            json!([{ "op": "update", "id": ids["locked"], "fields": { "locked": true } }]),
        )
        .await;
        let was = text(&board, &ids["rich"]);
        let height = |id: &Value| -> f64 {
            board
                .connect()
                .query_row(
                    "SELECT height FROM brick WHERE id = ?1",
                    [id.as_i64()],
                    |row| row.get(0),
                )
                .expect("the brick")
        };
        let tall = height(&ids["long"]);

        // Shown, nothing is written
        let seen = read(
            &app,
            "/v1/replace?find=KESTREL&with=falcon%20of%20the%20long%20cliffs",
        )
        .await;
        assert_eq!(seen["objects"], 4, "{seen}");
        assert_eq!(seen["times"], 5);
        assert_eq!(seen["pages"], 2);
        assert_eq!(seen["locked"], 1);
        assert_eq!(text(&board, &ids["rich"]), was);

        // One page alone
        let shown: i64 = board
            .connect()
            .query_row("SELECT id FROM page WHERE region = 0", [], |row| row.get(0))
            .expect("the first page");
        let done = ok(
            &app,
            "POST",
            "/v1/replace",
            json!({ "find": "kestrel", "with": "falcon of the long cliffs", "page": shown }),
        )
        .await;
        assert_eq!(done["times"], 4, "{done}");
        assert_eq!(text(&board, &ids["far"]), "Kestrel, far");
        assert_eq!(text(&board, &ids["locked"]), "kestrel, held");
        let now = text(&board, &ids["rich"]);
        assert!(
            now.starts_with("- **a falcon of the long cliffs**\n"),
            "{now:?}"
        );
        assert!(
            now.contains("Kestrel page"),
            "the link is as it was: {now:?}"
        );
        assert!(height(&ids["long"]) > tall, "the box grew with its text");

        // One object gone since does not keep the others from coming back
        change(&app, json!([{ "op": "delete", "id": ids["long"] }])).await;
        let undo = json!({ "changes": done["pages"][0]["undo"] });
        ok(&app, "POST", "/v1/replace/undo", undo).await;
        assert_eq!(text(&board, &ids["rich"]), was);

        // All pages, each with its own way back
        let done = ok(
            &app,
            "POST",
            "/v1/replace",
            json!({ "find": "kestrel", "with": "hawk" }),
        )
        .await;
        assert_eq!(done["pages"].as_array().map(Vec::len), Some(2), "{done}");
        assert_eq!(text(&board, &ids["far"]), "Hawk, far");
        let title: String = board
            .connect()
            .query_row(
                "SELECT title FROM page WHERE id = ?1",
                [page["id"].as_i64()],
                |row| row.get(0),
            )
            .expect("the page");
        assert_eq!(title, "Kestrel page");

        for (method, uri, body) in [
            ("POST", "/v1/replace", json!({ "find": " ", "with": "x" })),
            (
                "POST",
                "/v1/replace/undo",
                json!({ "changes": [{ "op": "delete", "id": 1 }] }),
            ),
        ] {
            let refused = send_json(&app, method, uri, &body).await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST);
        }
    });
}

#[test]
fn changes_a_small_table_cell_by_cell() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // "1", "100" and "c" are in its head too: a cell's fill, a column's width and an alignment
        let long = format!("1{}", "x".repeat(MAX_CELL_LENGTH - 1));
        let stored =
            format!("{GRID_MARK}100c 100;1.1=1\nPart 1\tPrice \"1\"\n1 motor of 1\t100\n{long}\t");
        let mut table = saying(0, 0, &stored);
        table["shape"] = json!(SHAPE_GRID);
        let ids = change(
            &app,
            json!([{ "op": "create", "ref": "table", "brick": table }]),
        )
        .await;

        // Each cell is a place; the one that would pass its limit is left, and said
        let seen = read(&app, "/v1/replace?find=1&with=22").await;
        assert_eq!(seen["objects"], 1, "{seen}");
        assert_eq!(seen["listed"], 4);
        assert_eq!(seen["places"].as_array().map(Vec::len), Some(4));
        assert_eq!(seen["times"], 5);
        assert_eq!(seen["kept"], 1);

        let ask = json!({ "find": "1", "with": "22" });
        let done = ok(&app, "POST", "/v1/replace", ask).await;
        assert_eq!(done["times"], 5);
        let now = text(&board, &ids["table"]);
        assert_eq!(
            now,
            format!(
                "{GRID_MARK}100c 100;1.1=1\nPart 22\tPrice \"22\"\n22 motor of 22\t2200\n{long}\t"
            )
        );
        assert!(read_grid(&now).is_some());
        let undo = json!({ "changes": done["pages"][0]["undo"] });
        ok(&app, "POST", "/v1/replace/undo", undo).await;
        assert_eq!(text(&board, &ids["table"]), stored);

        // Words its stored form alone holds are not found, by the replacement nor by the search
        for words in ["100c", "1.1=1"] {
            let uri = format!("/v1/replace?find={}&with=x", words.replace('=', "%3D"));
            assert_eq!(read(&app, &uri).await["objects"], 0, "{words}");
        }
        let search = async |words: &str| -> Vec<Value> {
            let found = read(&app, &format!("/v1/search?q={words}&page=1")).await;
            found["here"]["found"]
                .as_array()
                .cloned()
                .unwrap_or_default()
        };
        assert!(search("100c").await.is_empty());
        let found = search("motor").await;
        assert_eq!(found.len(), 1);
        assert!(
            !found[0]["text"]
                .as_str()
                .expect("a text")
                .contains(GRID_MARK),
            "{found:?}"
        );
    });
}
