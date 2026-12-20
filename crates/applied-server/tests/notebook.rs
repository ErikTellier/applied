// The notebook (docs/specs/notebook.md): a new project holds one section, "Notes", and one page on
// the board; sections and pages are added, renamed, recoloured, arranged and deleted through the
// routes, each change in the description at once; a deleted section or page comes back whole (its
// id, its region) for undo; a page's region is a far region of the plane, its bricks' bounds in
// the description; a seed makes a new project. Folders nest in folders and pages under pages
// without limit (docs/specs/page-tree-nesting.md).

use crate::common;

use applied_contracts::brick::{Brick, Bricks, inside_origin};
use applied_server::store::{BoardState, read_state};
use axum::http::StatusCode;
use common::{TempBoard, describe, reseed, send_json, serve};
use serde_json::{Value, json};

// The notebook as the description carries it
async fn notebook(app: &std::sync::Arc<applied_server::http::App>) -> Value {
    describe(app).await["notebook"].clone()
}

fn titles(notebook: &Value) -> Vec<(String, i64)> {
    notebook["pages"]
        .as_array()
        .expect("pages")
        .iter()
        .map(|page| {
            (
                page["title"].as_str().unwrap_or_default().to_owned(),
                page["parent"].as_i64().unwrap_or(-1),
            )
        })
        .collect()
}

// The description's state as the routes leave it, without what the baker writes on its own: its
// bake at start paints the pages' thumbnails at any moment of a test, which rightly changes the
// description and its ETag
fn state_but_the_bakers(board: &TempBoard) -> BoardState {
    let state = read_state(&board.connect())
        .expect("the state")
        .expect("a board");

    BoardState {
        baked: 0,
        preview_rev: 0,
        thumb_rev: 0,
        tag: String::new(),
        ..state
    }
}

#[test]
fn a_new_project_holds_one_section_and_one_page_on_the_board() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let notebook = notebook(&app).await;
        assert_eq!(
            notebook["sections"],
            json!([{ "id": 1, "name": "Notes", "colour": 2, "ord": 0, "parent": 0 }])
        );
        let page = &notebook["pages"][0];
        assert_eq!(page["title"], json!("Untitled page"));
        assert_eq!(page["region"], json!(0));
        assert_eq!(page["section"], json!(1));
        assert_eq!(page["kind"], json!("whiteboard"));
        assert_eq!(page["view"], Value::Null);
        assert_eq!(describe(&app).await["title"], json!("My notebook"));
    });
}

#[test]
fn adds_renames_arranges_and_deletes_sections_and_pages() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // A section, then pages in it: one at the end, one under it, one under that
        let made = send_json(
            &app,
            "POST",
            "/v1/sections",
            &json!({ "name": " Frame ", "colour": 5 }),
        )
        .await;
        assert_eq!(made.status, StatusCode::OK);
        let frame = made.json()["id"].as_i64().expect("an id");
        assert_eq!(made.json()["name"], json!("Frame"));
        let geometry = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": frame, "title": "Geometry" }),
        )
        .await
        .json();
        let welds = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": frame, "title": "Welds", "parent": geometry["id"] }),
        )
        .await
        .json();
        let tacks = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": frame, "title": "Tacks", "parent": welds["id"] }),
        )
        .await
        .json();
        let loads = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": frame, "title": "Loads" }),
        )
        .await
        .json();

        // Each page its own region, past the board; a page goes under one three levels deep
        assert!(geometry["region"].as_i64().unwrap_or(0) > 0);
        assert_ne!(geometry["region"], welds["region"]);
        let deeper = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": frame, "parent": tacks["id"] }),
        )
        .await;
        assert_eq!(deeper.status, StatusCode::OK);
        send_json(
            &app,
            "DELETE",
            &format!("/v1/pages/{}", deeper.json()["id"]),
            &json!({}),
        )
        .await;

        // A subpage goes after its parent's last subpage
        let under = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": frame, "title": "Fillets", "parent": geometry["id"] }),
        )
        .await
        .json();
        let listed = notebook(&app).await;
        assert_eq!(
            titles(&listed)[1..],
            [
                ("Geometry".to_owned(), 0),
                ("Welds".to_owned(), geometry["id"].as_i64().unwrap_or(0)),
                ("Tacks".to_owned(), welds["id"].as_i64().unwrap_or(0)),
                ("Fillets".to_owned(), geometry["id"].as_i64().unwrap_or(0)),
                ("Loads".to_owned(), 0),
            ]
        );

        // Renamed, recoloured; the view kept without changing the description
        let renamed = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{}", loads["id"]),
            &json!({ "title": "Load cases" }),
        )
        .await;
        assert_eq!(renamed.json()["title"], json!("Load cases"));
        let recoloured = send_json(
            &app,
            "PATCH",
            &format!("/v1/sections/{frame}"),
            &json!({ "colour": 3, "name": "Frames" }),
        )
        .await;
        assert_eq!(recoloured.json()["colour"], json!(3));
        assert_eq!(recoloured.json()["name"], json!("Frames"));
        let before = state_but_the_bakers(&board);
        let viewed = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{}", loads["id"]),
            &json!({ "view": { "x": 10.5, "y": -3, "zoom": 2 } }),
        )
        .await;
        assert_eq!(
            viewed.json()["view"],
            json!({ "x": 10.5, "y": -3, "zoom": 2 })
        );
        assert_eq!(state_but_the_bakers(&board), before);
        // Folded (docs/specs/page-tree.md): kept, and given back with the notebook, whose revision
        // it changes so that a reload reads it
        let folded = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{}", loads["id"]),
            &json!({ "folded": true }),
        )
        .await;
        assert_eq!(folded.json()["folded"], json!(true));
        let kept = notebook(&app).await["pages"]
            .as_array()
            .and_then(|pages| pages.iter().find(|page| page["id"] == loads["id"]))
            .map(|page| page["folded"].clone());
        assert_eq!(kept, Some(json!(true)));
        let not_a_fold = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{}", loads["id"]),
            &json!({ "folded": 1 }),
        )
        .await;
        assert_eq!(not_a_fold.status, StatusCode::BAD_REQUEST);
        let bad = send_json(&app, "PATCH", "/v1/sections/1", &json!({ "colour": 9 })).await;
        assert_eq!(bad.status, StatusCode::BAD_REQUEST);

        // Arranged: the sections swapped, Load cases moved to Notes under its page
        let first = listed["pages"][0]["id"].as_i64().unwrap_or(0);
        let ids = |value: &Value| value["id"].as_i64().unwrap_or(0);
        let arranged = send_json(
            &app,
            "PUT",
            "/v1/notebook/order",
            &json!({
                "sections": [frame, 1],
                "pages": [
                    { "id": ids(&geometry), "section": frame, "parent": 0 },
                    { "id": ids(&welds), "section": frame, "parent": ids(&geometry) },
                    { "id": ids(&tacks), "section": frame, "parent": ids(&welds) },
                    { "id": ids(&under), "section": frame, "parent": ids(&geometry) },
                    { "id": first, "section": 1, "parent": 0 },
                    { "id": ids(&loads), "section": 1, "parent": first },
                ],
            }),
        )
        .await;
        assert_eq!(arranged.status, StatusCode::OK);
        assert_eq!(arranged.json()["sections"][0]["id"], json!(frame));
        assert_eq!(notebook(&app).await["pages"][5]["parent"], json!(first));

        // An arrangement that forgets a page, or puts one under a page after it, is refused
        let missing = send_json(
            &app,
            "PUT",
            "/v1/notebook/order",
            &json!({ "sections": [frame, 1], "pages": [] }),
        )
        .await;
        assert_eq!(missing.status, StatusCode::BAD_REQUEST);
        let backwards = send_json(
            &app,
            "PUT",
            "/v1/notebook/order",
            &json!({
                "sections": [frame, 1],
                "pages": [
                    { "id": ids(&welds), "section": frame, "parent": ids(&geometry) },
                    { "id": ids(&geometry), "section": frame, "parent": 0 },
                    { "id": ids(&tacks), "section": frame, "parent": 0 },
                    { "id": ids(&under), "section": frame, "parent": 0 },
                    { "id": first, "section": 1, "parent": 0 },
                    { "id": ids(&loads), "section": 1, "parent": 0 },
                ],
            }),
        )
        .await;
        assert_eq!(backwards.status, StatusCode::BAD_REQUEST);

        // A page deleted: its subpages move up; given back whole, with its id and region
        let deleted = send_json(
            &app,
            "DELETE",
            &format!("/v1/pages/{}", ids(&welds)),
            &json!({}),
        )
        .await
        .json();
        assert_eq!(deleted["children"], json!([ids(&tacks)]));
        let after = notebook(&app).await;
        assert!(
            after["pages"]
                .as_array()
                .expect("pages")
                .iter()
                .all(|page| page["id"] != welds["id"])
        );
        assert_eq!(
            after["pages"]
                .as_array()
                .expect("pages")
                .iter()
                .find(|page| page["id"] == tacks["id"])
                .map(|page| page["parent"].clone()),
            Some(json!(ids(&geometry)))
        );
        let back = send_json(&app, "POST", "/v1/pages", &deleted).await;
        assert_eq!(back.status, StatusCode::OK);
        assert_eq!(
            [&back.json()["id"], &back.json()["region"]],
            [&welds["id"], &welds["region"]]
        );
        let again = send_json(&app, "POST", "/v1/pages", &deleted).await;
        assert_eq!(again.status, StatusCode::CONFLICT);

        // A section deleted with its pages, given back whole
        let gone = send_json(&app, "DELETE", &format!("/v1/sections/{frame}"), &json!({}))
            .await
            .json();
        assert_eq!(gone["pages"].as_array().map(Vec::len), Some(4));
        assert_eq!(
            notebook(&app).await["sections"].as_array().map(Vec::len),
            Some(1)
        );
        let restored = send_json(&app, "POST", "/v1/sections", &gone).await;
        assert_eq!(restored.status, StatusCode::OK);
        assert_eq!(
            notebook(&app).await["pages"].as_array().map(Vec::len),
            Some(6)
        );

        // The last section and the last page stay
        send_json(&app, "DELETE", &format!("/v1/sections/{frame}"), &json!({})).await;
        let last = send_json(&app, "DELETE", "/v1/sections/1", &json!({})).await;
        assert_eq!(last.status, StatusCode::CONFLICT);
        send_json(
            &app,
            "DELETE",
            &format!("/v1/pages/{}", ids(&loads)),
            &json!({}),
        )
        .await;
        let only = send_json(&app, "DELETE", &format!("/v1/pages/{first}"), &json!({})).await;
        assert_eq!(only.status, StatusCode::CONFLICT);
        let unknown = send_json(&app, "PATCH", "/v1/pages/999", &json!({ "title": "x" })).await;
        assert_eq!(unknown.status, StatusCode::NOT_FOUND);
    });
}

#[test]
fn a_page_s_bounds_are_its_region_s_bricks_and_a_seed_makes_a_new_project() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Far" }),
        )
        .await
        .json();
        let region = page["region"].as_i64().unwrap_or(0) as u32;
        let (x, y) = inside_origin(region);
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 60.0,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: x + 10.0,
            y: y + 20.0,
            width: 200.0,
            height: 100.0,
            ..Brick::default()
        });
        // A seed replaces the board and makes a new project: the page is gone
        reseed(&app, &bricks, &[]);
        assert_eq!(
            notebook(&app).await["pages"].as_array().map(Vec::len),
            Some(1)
        );

        // A page on that region again: the brick there gives its bounds
        let again = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "id": 50, "region": region, "title": "Far" }),
        )
        .await;
        assert_eq!(again.status, StatusCode::OK);
        let listed = notebook(&app).await;
        let bounds = &listed["pages"][1]["bounds"];
        let read = |field: &str| bounds[field].as_f64().unwrap_or(f64::NAN);
        assert_eq!(
            [read("minX"), read("minY"), read("maxX"), read("maxY")],
            [x + 10.0, y + 20.0, x + 210.0, y + 120.0]
        );
        assert!(listed["pages"][0].get("bounds").is_none());
    });
}

// A card showing a page's region, as a batch creates it
fn card(region: i64, title: &str) -> Value {
    let mut brick = common::plain(0, 0);
    brick["shape"] = json!(applied_contracts::brick::SHAPE_CARD);
    brick["text"] = json!(title);
    brick["inside"] = json!(region);
    brick
}

// A brick's text and inside, as stored
fn stored(board: &TempBoard, id: i64) -> (String, i64) {
    board
        .connect()
        .query_row(
            "SELECT text, inside FROM brick WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("the brick")
}

#[test]
fn a_page_s_cards_follow_its_title_and_its_deletion() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Engine" }),
        )
        .await
        .json();
        let id = page["id"].as_i64().unwrap_or(0);
        let region = page["region"].as_i64().unwrap_or(0);
        let version = describe(&app).await["version"].to_string();
        let made = common::post_changes(
            &app,
            &version,
            json!([
                { "op": "create", "ref": "a", "brick": card(region, "Engine") },
                { "op": "create", "ref": "b", "brick": card(region, "Engine") },
            ]),
        )
        .await;
        assert_eq!(made.status, StatusCode::OK);
        let ids = made.json()["ids"].clone();
        let (a, b) = (
            ids["a"].as_i64().unwrap_or(0),
            ids["b"].as_i64().unwrap_or(0),
        );

        // The page renamed: both its cards
        send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{id}"),
            &json!({ "title": "Motor" }),
        )
        .await;
        assert_eq!(stored(&board, a), ("Motor".to_owned(), region));
        assert_eq!(stored(&board, b), ("Motor".to_owned(), region));

        // A card's title written: the page and its other card take it
        let saved = common::post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": a, "fields": { "text": "Drive" } }]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK);
        assert_eq!(stored(&board, b), ("Drive".to_owned(), region));
        let titled = notebook(&app).await;
        assert!(titles(&titled).contains(&("Drive".to_owned(), 0)));

        // The page deleted: its cards become plain frames, given back by the undo
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{id}"), &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK);
        let mut back = deleted.json();
        assert_eq!(back["cards"], json!([a, b]));
        assert_eq!(stored(&board, a), ("Deleted page".to_owned(), 0));
        back["section"] = json!(1);
        let restored = send_json(&app, "POST", "/v1/pages", &back).await;
        assert_eq!(restored.status, StatusCode::OK);
        assert_eq!(stored(&board, a), ("Drive".to_owned(), region));
        assert_eq!(stored(&board, b), ("Drive".to_owned(), region));
    });
}

#[test]
fn folders_nest_in_folders_and_pages_go_as_deep_as_wanted() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let section = |name: &str, parent: i64| json!({ "name": name, "parent": parent });
        let cloud = send_json(&app, "POST", "/v1/sections", &section("Cloud", 1))
            .await
            .json();
        let cloud_id = cloud["id"].as_i64().expect("an id");
        assert_eq!(cloud["parent"], json!(1));
        let aws = send_json(&app, "POST", "/v1/sections", &section("AWS", cloud_id))
            .await
            .json();
        let aws_id = aws["id"].as_i64().expect("an id");
        let later = send_json(&app, "POST", "/v1/sections", &section("Later", 0))
            .await
            .json();

        // A folder goes right after its parent's last folder: Notes, Cloud, AWS, then Later
        let order: Vec<i64> = notebook(&app).await["sections"]
            .as_array()
            .expect("sections")
            .iter()
            .filter_map(|one| one["id"].as_i64())
            .collect();
        assert_eq!(
            order,
            vec![1, cloud_id, aws_id, later["id"].as_i64().unwrap_or(0)]
        );
        let nowhere = send_json(&app, "POST", "/v1/sections", &section("Lost", 999)).await;
        assert_eq!(nowhere.status, StatusCode::NOT_FOUND);

        // Five pages, each under the one before, in AWS
        let mut parent = 0;

        for level in 0..5 {
            let page = send_json(
                &app,
                "POST",
                "/v1/pages",
                &json!({ "section": aws_id, "parent": parent, "title": format!("Level {level}") }),
            )
            .await;
            assert_eq!(page.status, StatusCode::OK);
            parent = page.json()["id"].as_i64().expect("an id");
        }

        // A folder may not go into one of its own folders, nor before the folder holding it
        let pages: Vec<Value> = notebook(&app).await["pages"]
            .as_array()
            .expect("pages")
            .iter()
            .map(|page| json!({ "id": page["id"], "section": page["section"], "parent": page["parent"] }))
            .collect();
        let looped = send_json(
            &app,
            "PUT",
            "/v1/notebook/order",
            &json!({
                "sections": [1, { "id": aws_id, "parent": 1 }, { "id": cloud_id, "parent": aws_id }, later["id"]],
                "pages": pages,
            }),
        )
        .await;
        assert_eq!(looped.status, StatusCode::OK);
        let into_itself = send_json(
            &app,
            "PUT",
            "/v1/notebook/order",
            &json!({
                "sections": [1, { "id": cloud_id, "parent": aws_id }, { "id": aws_id, "parent": cloud_id }, later["id"]],
                "pages": pages,
            }),
        )
        .await;
        assert_eq!(into_itself.status, StatusCode::BAD_REQUEST);

        // AWS (now holding Cloud) deleted takes Cloud and the five pages; given back whole
        let gone = send_json(
            &app,
            "DELETE",
            &format!("/v1/sections/{aws_id}"),
            &json!({}),
        )
        .await
        .json();
        assert_eq!(gone["pages"].as_array().map(Vec::len), Some(5));
        assert_eq!(gone["sections"][0]["id"], json!(cloud_id));
        assert_eq!(
            notebook(&app).await["sections"].as_array().map(Vec::len),
            Some(2)
        );
        let restored = send_json(&app, "POST", "/v1/sections", &gone).await;
        assert_eq!(restored.status, StatusCode::OK);
        let now = notebook(&app).await;
        let cloud_now = now["sections"]
            .as_array()
            .expect("sections")
            .iter()
            .find(|one| one["id"] == json!(cloud_id))
            .cloned()
            .unwrap_or(Value::Null);
        assert_eq!(cloud_now["parent"], json!(aws_id));
        assert_eq!(now["pages"].as_array().map(Vec::len), Some(6));
        let deepest = now["pages"]
            .as_array()
            .expect("pages")
            .iter()
            .find(|page| page["title"] == json!("Level 4"))
            .cloned()
            .unwrap_or(Value::Null);
        assert_ne!(deepest["parent"], json!(0));

        // A folder of the first level, not the last one, may go; the last one stays
        let sub = send_json(
            &app,
            "DELETE",
            &format!("/v1/sections/{cloud_id}"),
            &json!({}),
        )
        .await;
        assert_eq!(sub.status, StatusCode::OK);
    });
}
