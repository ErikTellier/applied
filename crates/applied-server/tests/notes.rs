// Notes (docs/specs/notes.md): a page made as a note carries its kind; its text is read and saved
// with its revision, a save from an older revision refused with the text as it is now; the
// description's page carries the note's first lines; the search finds a note by its text and
// names the line; a deleted note comes back with its text; a kind the API does not know is refused.

mod common;

use axum::http::StatusCode;
use common::{TempBoard, describe, get, send_json, serve};
use serde_json::json;

#[test]
fn saves_a_notes_text_by_revision_and_refuses_an_older_one() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Course", "kind": "note" }),
        )
        .await;
        assert_eq!(made.status, StatusCode::OK);
        assert_eq!(made.json()["kind"], json!("note"));
        let id = made.json()["id"].as_i64().expect("an id");
        let uri = format!("/v1/pages/{id}/body");

        let empty = get(&app, &uri, &[]).await;
        assert_eq!(empty.json(), json!({ "text": "", "revision": 0 }));

        // Saved from revision 0: now at 1, its first lines in the description
        let text = "# First law\n\nEnergy is kept.";
        let saved = send_json(&app, "PUT", &uri, &json!({ "text": text, "revision": 0 })).await;
        assert_eq!(saved.status, StatusCode::OK);
        assert_eq!(saved.json(), json!({ "revision": 1 }));
        let pages = describe(&app).await["notebook"]["pages"].clone();
        let page = pages
            .as_array()
            .expect("pages")
            .iter()
            .find(|page| page["id"] == json!(id))
            .cloned()
            .expect("the note");
        assert_eq!(page["excerpt"], json!(text));

        // Another window still at 0: refused, told the text as it is
        let stale = send_json(&app, "PUT", &uri, &json!({ "text": "mine", "revision": 0 })).await;
        assert_eq!(stale.status, StatusCode::CONFLICT);
        assert_eq!(stale.json(), json!({ "text": text, "revision": 1 }));

        // A whiteboard has no text to read or save; a kind not known is refused
        assert_eq!(
            get(&app, "/v1/pages/1/body", &[]).await.status,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            send_json(
                &app,
                "PUT",
                "/v1/pages/1/body",
                &json!({ "text": "x", "revision": 0 })
            )
            .await
            .status,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            send_json(
                &app,
                "POST",
                "/v1/pages",
                &json!({ "section": 1, "kind": "table" })
            )
            .await
            .status,
            StatusCode::BAD_REQUEST
        );
    });
}

#[test]
fn finds_a_note_by_its_text_and_gives_a_deleted_note_back_with_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let id = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Welds", "kind": "note" }),
        )
        .await
        .json()["id"]
            .as_i64()
            .expect("an id");
        let uri = format!("/v1/pages/{id}/body");
        let text = "Parts\n- TIG weld, 2 mm, soudé\n- Bolts";
        send_json(&app, "PUT", &uri, &json!({ "text": text, "revision": 0 })).await;

        // Accents and case ignored; the line holding the words named
        let found = get(&app, "/v1/search?q=SOUDE", &[]).await.json();
        assert_eq!(
            found["notes"],
            json!([{ "page": id, "line": 1, "text": "- TIG weld, 2 mm, soudé" }])
        );

        // Deleted: its text in the answer; given back: its text again
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{id}"), &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK);
        let page = deleted.json();
        assert_eq!(page["body"], json!(text));
        assert_eq!(page["kind"], json!("note"));
        let back = send_json(&app, "POST", "/v1/pages", &page).await;
        assert_eq!(back.status, StatusCode::OK);
        assert_eq!(get(&app, &uri, &[]).await.json()["text"], json!(text));
    });
}
