// The links among the words of a text (docs/specs/one-simple-app.md, items 23 to 25): the words of each follow the
// page, the object or the value it leads to, by its id, on the texts that cite it alone; one deleted keeps its last
// words, marked, until an undo gives it back; agents write and read them in words, checkboxes with them; and a text
// written before the checkboxes keeps its look.

use crate::common;
use crate::database::ok;

use std::sync::Arc;

use applied_contracts::brick::SHAPE_GRID;
use applied_contracts::grid::GRID_MARK;
use applied_contracts::rich_text::{LinkKind, RunPart, TextLink, split_runs, write_link};
use applied_server::db::{MIGRATIONS, migrate, migrate_with};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, send_json, serve};
use serde_json::{Value, json};

async fn change(app: &Arc<App>, body: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let saved = send_json(app, "POST", &format!("/v1/board/{version}/changes"), &body).await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    saved.json()
}

fn brick(at: i64, text: &str) -> Value {
    let mut brick = plain(0, at * 200);
    brick["text"] = json!(text);
    brick["rich"] = json!(true);
    brick
}

async fn text(app: &Arc<App>, at: i64, text: &str) -> i64 {
    let saved = change(
        app,
        json!({ "changes": [{ "op": "create", "ref": "a", "brick": brick(at, text) }] }),
    )
    .await;
    saved["ids"]["a"].as_i64().expect("an id")
}

fn link(kind: LinkKind, id: i64) -> String {
    write_link(&TextLink {
        kind,
        id,
        url: "",
        gone: false,
        text: "?",
    })
}

// A text's only link: its id, its words, and whether what it leads to is gone
fn read(board: &TempBoard, brick: i64) -> (i64, String, bool) {
    let text: String = board
        .connect()
        .query_row("SELECT text FROM brick WHERE id = ?1", [brick], |row| {
            row.get(0)
        })
        .expect("the brick");
    split_runs(&text)
        .iter()
        .find_map(|part| match part {
            RunPart::Link(link) => Some((link.id, link.text.to_owned(), link.gone)),
            _ => None,
        })
        .expect("a link")
}

#[test]
fn a_link_says_what_it_leads_to_as_it_is_now() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Plan" }),
        )
        .await;
        let page = made.json()["id"].as_i64().expect("a page");
        let judge = text(&app, 0, "**Judge**\nof all").await;
        let value = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "name": "Mass", "kind": "number", "input": "3 kg" }] }),
        )
        .await;
        assert_eq!(value.status, StatusCode::OK, "{:?}", value.json());
        let mass = value.json()["created"][0].as_i64().expect("a value");

        // The words a page sends with it are never trusted: they are what each is called now
        let to_page = text(&app, 1, &format!("see {}", link(LinkKind::Page, page))).await;
        let to_judge = text(&app, 2, &format!("see {}", link(LinkKind::Object, judge))).await;
        let to_mass = text(&app, 3, &format!("- [ ] {}", link(LinkKind::Value, mass))).await;
        assert_eq!(read(&board, to_page), (page, "Plan".into(), false));
        assert_eq!(read(&board, to_judge), (judge, "Judge".into(), false));
        assert_eq!(read(&board, to_mass), (mass, "Mass = 3 kg".into(), false));

        // Renamed, the texts that cite it are written again, and no other
        let before = describe(&app).await["seq"].clone();
        send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{page}"),
            &json!({ "title": "The plan" }),
        )
        .await;
        assert_eq!(read(&board, to_page).1, "The plan");
        let logged: i64 = board
            .connect()
            .query_row(
                "SELECT count(*) FROM brick_change WHERE seq > ?1",
                [before.as_i64().unwrap_or(0)],
                |row| row.get(0),
            )
            .expect("a count");
        assert_eq!(logged, 1);
        change(&app, json!({ "changes": [{ "op": "update", "id": judge, "fields": { "name": "The judge" } }] })).await;
        assert_eq!(read(&board, to_judge).1, "The judge");
        send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "id": mass, "input": "4 kg" }] }),
        )
        .await;
        assert_eq!(read(&board, to_mass).1, "Mass = 4 kg");

        // Where each goes
        let target = get(&app, &format!("/v1/links/object/{judge}"), &[])
            .await
            .json();
        assert_eq!(
            (&target["text"], &target["page"]),
            (&json!("The judge"), &json!(1))
        );
        assert!(target["box"].is_array());
        let worth = get(&app, &format!("/v1/links/value/{mass}"), &[]).await;
        assert_eq!(worth.json()["text"], "Mass = 4 kg");
        let missing = get(&app, "/v1/links/page/999", &[]).await;
        assert_eq!(missing.status, StatusCode::NOT_FOUND);

        // Deleted, each keeps its last words; back, it is what it was
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{page}"), &json!({})).await;
        assert_eq!(read(&board, to_page), (page, "The plan".into(), true));
        let restored = send_json(&app, "POST", "/v1/pages", &deleted.json()).await;
        assert_eq!(restored.status, StatusCode::OK, "{:?}", restored.json());
        assert_eq!(read(&board, to_page), (page, "The plan".into(), false));
        change(
            &app,
            json!({ "changes": [{ "op": "delete", "id": judge }] }),
        )
        .await;
        assert_eq!(read(&board, to_judge), (judge, "The judge".into(), true));
        // Made again by an undo it has another id, which the link follows
        let mut again = brick(0, "Judge");
        again["name"] = json!("The judge");
        let back = change(
            &app,
            json!({ "changes": [{ "op": "create", "ref": "b", "brick": again }], "links": { "b": judge } }),
        )
        .await["ids"]["b"]
            .as_i64()
            .expect("an id");
        assert_eq!(read(&board, to_judge), (back, "The judge".into(), false));
        send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [], "delete": [mass] }),
        )
        .await;
        assert_eq!(read(&board, to_mass), (mass, "Mass = 4 kg".into(), true));
    });
}

#[test]
fn agents_write_and_read_links_and_checkboxes_in_words() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        let judge = text(&app, 0, "Judge").await;
        let add = |text: String| json!({ "page": 1, "changes": [{ "op": "add", "key": "a", "text": text, "x": 0, "y": 600 }] });
        let made = ok(
            &app,
            "edit_whiteboard",
            add(format!(
                "- [ ] Ask @[object {judge}: anyone]\n- [x] [The shop](https://example.com/a), then https://example.com."
            )),
        )
        .await;
        let id = made["ids"]["a"].as_i64().expect("an id");
        assert_eq!(read(&board, id), (judge, "Judge".into(), false));

        let page = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let told = page["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|brick| brick["id"] == json!(id))
            .expect("the brick")
            .clone();
        assert_eq!(told["rich"], json!(true));
        assert_eq!(
            told["text"],
            json!(format!(
                "- [ ] Ask @[object {judge}: Judge]\n- [x] [The shop](https://example.com/a), then https://example.com."
            ))
        );

        let refused =
            crate::database::call(&app, "edit_whiteboard", add("@[page 999: x]".into())).await;
        assert!(refused.expect_err("refused").contains("nothing there"));
    });
}

#[test]
fn a_text_written_before_the_checkboxes_keeps_its_look() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == "20270304000000_text_checkboxes.sql")
        .expect("the migration");
    migrate_with(&mut connection, &MIGRATIONS[..at]).expect("migrated before it");
    connection
        .execute_batch(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, color, cell_x, cell_y, rich)
             VALUES (0, 0, 200, 120, 4, 1, 1, '- [ ] a' || char(10) || '- b [ ] c' || char(10) || '- [x] d', 3, 0, 6, 0, 0, 1),
                    (0, 0, 200, 120, 4, 1, 1, '- [ ] plain', 3, 0, 6, 0, 0, 0);",
        )
        .expect("a board of before");

    // Opened twice: done once
    for _ in 0..2 {
        migrate(&mut connection).expect("migrated");
        let texts: Vec<String> = connection
            .prepare("SELECT text FROM brick ORDER BY id")
            .expect("prepared")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<Result<_, _>>()
            .expect("texts");
        assert_eq!(texts, ["-  [ ] a\n- b [ ] c\n-  [x] d", "- [ ] plain"]);
    }
}

#[test]
fn a_renaming_leaves_a_small_table_as_it_is() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Plan" }),
        )
        .await;
        let page = made.json()["id"].as_i64().expect("a page");
        let version = describe(&app).await["version"].to_string();
        let held = |cell: &str| {
            let mut brick = plain(0, 0);
            brick["shape"] = json!(SHAPE_GRID);
            brick["text"] = json!(format!("{GRID_MARK}100 100\n{cell}\t@Plan"));
            json!({ "changes": [{ "op": "create", "ref": "a", "brick": brick }] })
        };

        // No link is held in a cell, whatever is sent
        let path = format!("/v1/board/{version}/changes");
        let refused = send_json(&app, "POST", &path, &held(&link(LinkKind::Page, page))).await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        let id = change(&app, held("Plan")).await["ids"]["a"]
            .as_i64()
            .expect("an id");
        let to_page = text(&app, 1, &format!("see {}", link(LinkKind::Page, page))).await;
        let read_table = || -> (String, bool) {
            board
                .connect()
                .query_row("SELECT text, rich FROM brick WHERE id = ?1", [id], |row| {
                    Ok((row.get(0)?, row.get(1)?))
                })
                .expect("the table")
        };
        let before = read_table();
        send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{page}"),
            &json!({ "title": "The plan" }),
        )
        .await;
        assert_eq!(read(&board, to_page).1, "The plan");
        assert_eq!(read_table(), before);
        assert!(!before.1);
    });
}
