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
        "dashed": false, "text": text, "textSize": 0, "shape": if role == 5 { SHAPE_FRAME } else { 0 },
        "handSized": true, "color": 0, "align": 1, "points": "", "role": role,
    })
}

// A page's problems when it has none (docs/specs/database-design-checks.md)
fn no_problems() -> Value {
    json!({ "problems": [], "ignored": [],
            "counts": { "error": 0, "warning": 0, "hint": 0, "ignored": 0 } })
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
        assert_eq!(page["settings"], json!({}));
        let id = page["id"].as_i64().expect("an id");

        // Refused: a diagram with no type, a type not built, a type on a whiteboard
        for body in [
            json!({ "section": 1, "kind": "diagram" }),
            json!({ "section": 1, "kind": "diagram", "diagram": "flowchart" }),
            json!({ "section": 1, "diagram": "database" }),
            json!({ "section": 1, "kind": "diagram", "diagram": "database", "settings": { "size": 2 } }),
        ] {
            let refused = send_json(&app, "POST", "/v1/pages", &body).await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{body}");
        }

        // An old page's dialect is dropped (the dialects were, docs/specs/database-editor.md);
        // its kind and type never change
        let set = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{id}"),
            &json!({ "settings": { "dialect": "postgresql" } }),
        )
        .await;
        assert_eq!(set.json()["settings"], json!({}));

        for body in [
            json!({ "kind": "whiteboard" }),
            json!({ "diagram": "class" }),
            json!({ "settings": { "size": 2 } }),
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
        assert_eq!(restored.json()["settings"], json!({}));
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
        assert_eq!(none.json(), no_problems());

        // A table with no key and a column with no type, its definition its brick's text, and a
        // note beside it, which is not checked
        let table = r#"{"v":1,"name":"refunds","icon":null,"note":null,"next":3,"columns":[{"id":1,"name":"reason","type":"text"},{"id":2,"name":"amount"}]}"#;
        let saved = post_changes(
            &app,
            &version_of(&board),
            json!([
                { "op": "create", "ref": "t", "brick": brick(region, 1, (0.0, 0.0, 280.0, 136.0), table) },
                { "op": "create", "ref": "n", "brick": brick(region, 0, (400.0, 0.0, 200.0, 200.0), "who has no key") },
            ]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK);
        let found = get(&app, &format!("/v1/pages/{id}/problems"), &[])
            .await
            .json();
        let table_id = saved.json()["ids"]["t"].clone();
        assert_eq!(found["problems"].as_array().map(Vec::len), Some(2));
        assert_eq!(
            found["problems"][0],
            json!({ "rule": "no-primary-key", "severity": "error",
                    "message": "refunds has no primary key",
                    "bricks": [table_id], "arrows": [], "columns": [],
                    "owner": { "brick": table_id }, "fixes": [] })
        );
        // A column's problem names its table's brick and the column's id
        assert_eq!(
            found["problems"][1],
            json!({ "rule": "no-type", "severity": "error",
                    "message": "refunds.amount has no type",
                    "bricks": [table_id], "arrows": [],
                    "columns": [{ "brick": table_id, "id": 2 }],
                    "owner": { "brick": table_id, "column": 2 }, "fixes": [] })
        );

        // A whiteboard has none; a page that is not there is 404
        let board_page = get(&app, "/v1/pages/1/problems", &[]).await;
        assert_eq!(board_page.json(), no_problems());
        assert_eq!(
            get(&app, "/v1/pages/999/problems", &[]).await.status,
            StatusCode::NOT_FOUND
        );
    });
}
