// A page's guides (docs/specs/variables-and-prefabs.md, item 8): set by the page's PATCH with its
// other settings, carried by the description in their order, read again by a server started anew
// on the same file, checked, and given back with a deleted page by its undo.

use crate::common;

use axum::http::StatusCode;
use common::{TempBoard, describe, send_json, serve};
use serde_json::{Value, json};

// The guides of a page, as the description carries them
async fn guides_of(app: &std::sync::Arc<applied_server::http::App>, id: i64) -> Value {
    describe(app).await["notebook"]["pages"]
        .as_array()
        .expect("pages")
        .iter()
        .find(|page| page["id"] == json!(id))
        .map(|page| page["guides"].clone())
        .expect("the page")
}

#[test]
fn keeps_a_pages_guides_across_a_restart_and_a_deletion() {
    let board = TempBoard::new();
    let guides = json!([{ "axis": "x", "at": 120 }, { "axis": "y", "at": -40.5 }]);

    serve(&board, async |app| {
        assert_eq!(guides_of(&app, 1).await, json!([]));

        let set = send_json(&app, "PATCH", "/v1/pages/1", &json!({ "guides": guides })).await;
        assert_eq!(set.status, StatusCode::OK);
        assert_eq!(set.json()["guides"], guides);
        // The other settings are left as they were
        assert_eq!(set.json()["snap"], json!(false));
    });

    // A server started again on the file reads them
    serve(&board, async |app| {
        assert_eq!(guides_of(&app, 1).await, guides);

        let page = send_json(&app, "POST", "/v1/pages", &json!({ "section": 1 }))
            .await
            .json();
        let id = page["id"].as_i64().expect("an id");
        let url = format!("/v1/pages/{id}");
        send_json(&app, "PATCH", &url, &json!({ "guides": guides })).await;

        // Deleted, then given back by its undo
        let deleted = send_json(&app, "DELETE", &url, &json!({})).await.json();
        let left: i64 = board
            .connect()
            .query_row(
                "SELECT count(*) FROM page_guide WHERE page = ?1",
                [id],
                |row| row.get(0),
            )
            .expect("a count");
        assert_eq!(left, 0);
        let restored = send_json(&app, "POST", "/v1/pages", &deleted).await;
        assert_eq!(restored.json()["guides"], guides);

        // An empty list takes them away
        send_json(&app, "PATCH", &url, &json!({ "guides": [] })).await;
        assert_eq!(guides_of(&app, id).await, json!([]));
    });
}

#[test]
fn refuses_a_guide_that_is_not_one_and_changes_nothing() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let refused = [
            (json!({ "guides": {} }), "guides: not a list"),
            (
                json!({ "guides": [{ "axis": "z", "at": 1 }] }),
                "guides.0.axis",
            ),
            (json!({ "guides": [{ "axis": "x" }] }), "guides.0.at"),
            (
                json!({ "guides": [{ "axis": "y", "at": 2_000_000 }] }),
                "guides.0.at",
            ),
            (
                json!({ "guides": vec![json!({ "axis": "x", "at": 0 }); 201] }),
                "guides: more than 200",
            ),
        ];

        for (body, reason) in refused {
            let answer = send_json(&app, "PATCH", "/v1/pages/1", &body).await;
            assert_eq!(answer.status, StatusCode::BAD_REQUEST, "{body}");
            let message = answer.json()["message"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
            assert!(message.starts_with(reason), "{message}");
        }

        assert_eq!(guides_of(&app, 1).await, json!([]));
    });
}
