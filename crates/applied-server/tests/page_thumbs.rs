// Page thumbnails (docs/specs/page-thumbs.md): every whiteboard page's region is baked as a portal's
// inside is, shown by a portal or not, so its card in a note has its picture. The description
// lists them in `pageThumbs`, served by the insides' route; a deleted page leaves the list at once
// and its row at the next bake.

mod common;

use applied_contracts::brick::inside_origin;
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, get, plain, send_json, serve};
use serde_json::{Value, json};

// The thumbnail the description lists for a region, if any
fn page_thumb(body: &Value, region: i64) -> Option<Value> {
    body["pageThumbs"]
        .as_array()
        .expect("pageThumbs")
        .iter()
        .find(|thumb| thumb["region"] == json!(region))
        .cloned()
}

#[test]
fn bakes_a_whiteboard_page_no_portal_shows_and_describes_its_thumbnail() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // A whiteboard page made from the lists: no frame anywhere points at its region
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Sketch" }),
        )
        .await;
        assert_eq!(page.status, StatusCode::OK);
        let page = page.json();
        let (id, region) = (
            page["id"].as_i64().expect("an id"),
            page["region"].as_i64().expect("a region"),
        );
        assert!(region > 0);
        assert_eq!(describe(&app).await["portals"], json!([]));
        assert_eq!(page_thumb(&describe(&app).await, region), None);

        // A box drawn in it, baked as the baker bakes: its thumbnail painted
        let connection = board.connect();
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let (x, y) = inside_origin(u32::try_from(region).expect("a region"));
        {
            let mut alone = Alone::new(&app, &board);
            alone.save(
                version,
                json!([{ "op": "create", "ref": "b", "brick": plain(x as i64 + 40, y as i64 + 40) }]),
            );
            alone.bake();
            assert_eq!(alone.bake_thumbs(), 1);
            // Nothing changed since: nothing painted again
            assert_eq!(alone.bake_thumbs(), 0);
        }

        let (rev, count): (i64, i64) = connection
            .query_row(
                "SELECT rev, count FROM inside_thumb WHERE inside = ?1 AND png IS NOT NULL",
                [region],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("the page's thumbnail");
        assert_eq!(count, 1);

        // The description lists it, and the insides' route serves it
        let body = describe(&app).await;
        let thumb = page_thumb(&body, region).expect("listed");
        assert_eq!(thumb["rev"], json!(rev));
        assert!(thumb["width"].as_i64().unwrap_or(0) > 0);
        let png = get(
            &app,
            &format!("/v1/board/{}/inside/{region}/{rev}.png", body["version"]),
            &[],
        )
        .await;
        assert_eq!(png.status, StatusCode::OK);

        // The page deleted: out of the list at once, its row gone at the next bake
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{id}"), &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK);
        assert_eq!(page_thumb(&describe(&app).await, region), None);
        {
            let mut alone = Alone::new(&app, &board);
            alone.bake_thumbs();
        }
        let left: i64 = connection
            .query_row(
                "SELECT count(*) FROM inside_thumb WHERE inside = ?1",
                [region],
                |row| row.get(0),
            )
            .expect("a count");
        assert_eq!(left, 0);
    });
}
