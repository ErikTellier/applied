// Notes (docs/specs/notes.md): a page made as a note carries its kind; its text is read and saved
// with its revision, a save from an older revision refused with the text as it is now; the
// description's page carries the note's first lines; the search finds a note by its text and
// names the line; a deleted note comes back with its text; a kind the API does not know is refused.
// Its ink (docs/specs/ribbon-unified.md) is saved with its text at one revision, refused with it.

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
        assert_eq!(
            empty.json(),
            json!({ "text": "", "revision": 0, "ink": [] })
        );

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
        assert_eq!(
            stale.json(),
            json!({ "text": text, "revision": 1, "ink": [] })
        );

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

// A stroke of the note's ink: a pen's two points (format 1, Medium, a pen), on the anchor's line
fn stroke(anchor: i64) -> serde_json::Value {
    // Header 1, 1, 0, 0; points (0, 0, full) and (65535, 65535, full)
    let points = "AQEAAAAAAAD///////8=";
    json!({ "anchor": anchor, "x": 12.5, "y": -3, "width": 80, "height": 20, "color": 6, "points": points })
}

#[test]
fn saves_a_notes_ink_with_its_text_at_one_revision() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let id = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Marked", "kind": "note" }),
        )
        .await
        .json()["id"]
            .as_i64()
            .expect("an id");
        let uri = format!("/v1/pages/{id}/body");

        // Text and ink saved at once, read back together
        let ink = json!([stroke(0), stroke(6)]);
        let saved = send_json(
            &app,
            "PUT",
            &uri,
            &json!({ "text": "Line one\nLine two", "revision": 0, "ink": ink }),
        )
        .await;
        assert_eq!(saved.json(), json!({ "revision": 1 }));
        let read = get(&app, &uri, &[]).await.json();
        assert_eq!(read["ink"], ink);

        // A save without ink keeps it; the same text and ink again change nothing
        send_json(
            &app,
            "PUT",
            &uri,
            &json!({ "text": "Line one!\nLine two", "revision": 1 }),
        )
        .await;
        assert_eq!(get(&app, &uri, &[]).await.json()["ink"], ink);
        let same = send_json(
            &app,
            "PUT",
            &uri,
            &json!({ "text": "Line one!\nLine two", "revision": 2, "ink": ink }),
        )
        .await;
        assert_eq!(same.json(), json!({ "revision": 2 }));

        // From an older revision: the ink refused with the text, both told as they are
        let stale = send_json(
            &app,
            "PUT",
            &uri,
            &json!({ "text": "x", "revision": 0, "ink": [] }),
        )
        .await;
        assert_eq!(stale.status, StatusCode::CONFLICT);
        assert_eq!(stale.json()["ink"], ink);

        // Ink that is not a note's is refused
        for bad in [
            json!({}),
            json!([{ "anchor": -1, "x": 0, "y": 0, "width": 1, "height": 1, "color": 0, "points": "AQEAAAAAAAD///////8=" }]),
            json!([{ "anchor": 0, "x": 0, "y": 0, "width": 1, "height": 1, "color": 9, "points": "AQEAAAAAAAD///////8=" }]),
            json!([{ "anchor": 0, "x": 0, "y": 0, "width": 1, "height": 1, "color": 0, "points": "AQ==" }]),
        ] {
            let refused = send_json(
                &app,
                "PUT",
                &uri,
                &json!({ "text": "x", "revision": 2, "ink": bad }),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{bad}");
        }

        // Deleted and given back: its ink with it
        let page = send_json(&app, "DELETE", &format!("/v1/pages/{id}"), &json!({}))
            .await
            .json();
        assert_eq!(page["ink"], ink);
        send_json(&app, "POST", "/v1/pages", &page).await;
        assert_eq!(get(&app, &uri, &[]).await.json()["ink"], ink);
    });
}
