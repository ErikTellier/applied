// Diagram pages (docs/specs/diagram-pages.md): a page made with a type of diagram keeps it and its
// settings; a type not built, or a type on a whiteboard, is refused; its kind and type never change;
// its problems are its type's rules run on what is saved, an annotation never checked.

mod common;

use applied_contracts::brick::{SHAPE_FRAME, inside_origin};
use axum::http::StatusCode;
use common::{TempBoard, get, post_changes, send_json, serve};
use serde_json::{Value, json};

fn version_of(board: &TempBoard) -> String {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get::<_, i64>(0))
        .expect("a version")
        .to_string()
}

// A brick of a role on a page's region, its place counted from the region's origin
fn brick(region: u32, role: u8, (x, y, width, height): (f64, f64, f64, f64), text: &str) -> Value {
    let (ox, oy) = inside_origin(region);

    json!({
        "x": ox + x, "y": oy + y, "width": width, "height": height, "fill": 0, "border": 1,
        "dashed": false, "text": text, "textSize": 0, "shape": if role == 1 { SHAPE_FRAME } else { 0 },
        "handSized": true, "color": 0, "align": 1, "points": "", "role": role,
    })
}

#[test]
fn a_database_page_keeps_its_type_and_settings() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Shop", "kind": "diagram", "diagram": "database" }),
        )
        .await;
        assert_eq!(made.status, StatusCode::OK);
        let page = made.json();
        assert_eq!(page["kind"], json!("diagram"));
        assert_eq!(page["diagram"], json!("database"));
        assert_eq!(page["settings"], json!({ "dialect": "generic" }));
        let id = page["id"].as_i64().expect("an id");

        // Refused: a diagram with no type, a type not built, a type on a whiteboard
        for body in [
            json!({ "section": 1, "kind": "diagram" }),
            json!({ "section": 1, "kind": "diagram", "diagram": "flowchart" }),
            json!({ "section": 1, "diagram": "database" }),
            json!({ "section": 1, "kind": "diagram", "diagram": "database", "settings": { "dialect": "cobol" } }),
        ] {
            let refused = send_json(&app, "POST", "/v1/pages", &body).await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{body}");
        }

        // Its dialect changes; its kind and type never do
        let set = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{id}"),
            &json!({ "settings": { "dialect": "postgresql" } }),
        )
        .await;
        assert_eq!(set.json()["settings"], json!({ "dialect": "postgresql" }));

        for body in [
            json!({ "kind": "whiteboard" }),
            json!({ "diagram": "class" }),
            json!({ "settings": { "dialect": "cobol" } }),
        ] {
            let refused = send_json(&app, "PATCH", &format!("/v1/pages/{id}"), &body).await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{body}");
        }

        // A whiteboard has no settings
        let refused = send_json(
            &app,
            "PATCH",
            "/v1/pages/1",
            &json!({ "settings": { "dialect": "mysql" } }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        // Deleted, then given back whole: its type and settings come back with it
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{id}"), &json!({})).await;
        let restored = send_json(&app, "POST", "/v1/pages", &deleted.json()).await;
        assert_eq!(restored.json()["diagram"], json!("database"));
        assert_eq!(
            restored.json()["settings"],
            json!({ "dialect": "postgresql" })
        );
    });
}

#[test]
fn a_database_pages_problems_are_its_rules_on_what_is_saved() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let _held = app.baker.hold();
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "kind": "diagram", "diagram": "database" }),
        )
        .await
        .json();
        let (id, region) = (
            page["id"].as_i64().expect("an id"),
            page["region"].as_i64().expect("a region") as u32,
        );
        let none = get(&app, &format!("/v1/pages/{id}/problems"), &[]).await;
        assert_eq!(none.json(), json!({ "problems": [] }));

        // A table with no key, and a note beside it, which is not checked
        let saved = post_changes(
            &app,
            &version_of(&board),
            json!([
                { "op": "create", "ref": "t", "brick": brick(region, 1, (0.0, 0.0, 240.0, 64.0), "") },
                { "op": "create", "ref": "h", "brick": brick(region, 2, (0.0, 0.0, 240.0, 34.0), "**refunds**") },
                { "op": "create", "ref": "c", "brick": brick(region, 3, (0.0, 34.0, 240.0, 30.0), "reason text") },
                { "op": "create", "ref": "n", "brick": brick(region, 0, (400.0, 0.0, 200.0, 200.0), "who has no key") },
            ]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK);
        let found = get(&app, &format!("/v1/pages/{id}/problems"), &[])
            .await
            .json();
        assert_eq!(found["problems"].as_array().map(Vec::len), Some(1));
        assert_eq!(
            found["problems"][0]["message"],
            json!("refunds has no primary key")
        );
        assert_eq!(found["problems"][0]["severity"], json!("error"));

        // A whiteboard has none; a page that is not there is 404
        let board_page = get(&app, "/v1/pages/1/problems", &[]).await;
        assert_eq!(board_page.json(), json!({ "problems": [] }));
        assert_eq!(
            get(&app, "/v1/pages/999/problems", &[]).await.status,
            StatusCode::NOT_FOUND
        );
    });
}
