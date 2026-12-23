// Page thumbnails (docs/specs/page-thumbs.md): every whiteboard page's region is baked as a portal's
// inside is, shown by a portal or not, so its page has its picture. The description
// lists them in `pageThumbs`, served by the insides' route; a deleted page leaves the list at once
// and its row at the next bake.

use crate::common;

use applied_contracts::brick::inside_origin;
use applied_server::thumbs::Shown;
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, get, plain, post_changes, send_json, serve};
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

// A whiteboard page made by the route: its id, its region, and where its region begins
async fn a_page(app: &std::sync::Arc<applied_server::http::App>) -> (i64, i64, (i64, i64)) {
    let page = send_json(app, "POST", "/v1/pages", &json!({ "section": 1 }))
        .await
        .json();
    let region = page["region"].as_i64().expect("a region");
    let (x, y) = inside_origin(u32::try_from(region).expect("a region"));

    (
        page["id"].as_i64().expect("an id"),
        region,
        (x as i64, y as i64),
    )
}

fn picture(connection: &rusqlite::Connection, region: i64) -> Vec<u8> {
    connection
        .query_row(
            "SELECT png FROM inside_thumb WHERE inside = ?1",
            [region],
            |row| row.get(0),
        )
        .expect("a thumbnail")
}

#[test]
fn shows_every_change_of_a_page_in_its_thumbnail() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (page, region, (x, y)) = a_page(&app).await;
        let colours = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "name": "Main", "kind": "colour", "value": "#7C3AED" }] }),
        )
        .await
        .json();
        let main = &colours["variables"][0];
        let (variable, paint) = (main["id"].clone(), main["colour"].clone());
        let connection = board.connect();
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let mut one = plain(x + 40, y + 40);
        one["fill"] = paint;
        // What the baker remembers, from one bake to the next
        let mut shown = Shown::default();
        let made = {
            let mut alone = Alone::new(&app, &board);
            let made = alone.save(
                version,
                json!([
                    { "op": "create", "ref": "a", "brick": one },
                    { "op": "create", "ref": "b", "brick": plain(x + 400, y + 40) },
                ]),
            );
            alone.bake();
            // The variables' own page is given its picture too
            assert!(alone.bake_thumbs_since(&mut shown) >= 1);
            made
        };
        let (a, b) = (made.ids[0].1, made.ids[1].1);
        let mut before = picture(&connection, region);
        let on_a = |fields: Value| json!([{ "op": "update", "id": a, "fields": fields }]);

        for (what, changes) in [
            ("moved", on_a(json!({ "x": x + 60, "y": y + 300 }))),
            ("widened", on_a(json!({ "width": 300, "height": 200 }))),
            ("filled", on_a(json!({ "fill": 5 }))),
            ("written", on_a(json!({ "text": "Quite another text" }))),
            ("turned", on_a(json!({ "angle": 0.125 }))),
            ("hidden", on_a(json!({ "hidden": true }))),
            ("shown", on_a(json!({ "hidden": false }))),
            (
                "painted",
                json!([{ "op": "update", "id": b, "fields": { "color": 4 } }]),
            ),
            ("deleted", json!([{ "op": "delete", "id": b }])),
        ] {
            let mut alone = Alone::new(&app, &board);
            alone.save(version, changes);
            alone.bake();
            assert_eq!(alone.bake_thumbs_since(&mut shown), 1, "{what}");
            let now = picture(&connection, region);
            assert!(now != before, "{what}: the picture is the one of before");
            before = now;
        }

        // Neither of these touches a brick: the page's background, then the value of a colour drawn with
        let refill = json!({ "variables": [{ "id": variable, "value": "#16A34A" }] });
        {
            let mut alone = Alone::new(&app, &board);
            alone.save(version, on_a(json!({ "fill": main["colour"] })));
            alone.bake();
            assert_eq!(alone.bake_thumbs_since(&mut shown), 1);
            before = picture(&connection, region);
        }

        for (what, method, uri, body) in [
            (
                "background",
                "PATCH",
                format!("/v1/pages/{page}"),
                json!({ "background": 0x0f17_2aff_u32 }),
            ),
            ("colour", "POST", "/v1/variables".to_owned(), refill),
        ] {
            // The writer held as the route answers would stop it: the bake that follows it may be the baker's
            assert_eq!(send_json(&app, method, &uri, &body).await.status, 200);
            let mut alone = Alone::new(&app, &board);
            alone.bake_thumbs_since(&mut shown);
            let now = picture(&connection, region);
            assert!(now != before, "{what}: the picture is the one of before");
            before = now;
        }

        // And each picture is the one a server that remembers nothing paints
        let mut alone = Alone::new(&app, &board);
        connection
            .execute("UPDATE inside_thumb SET src = ''", [])
            .expect("every signature forgotten");
        assert_eq!(alone.bake_thumbs(), 0);
    });
}

#[test]
fn paints_nothing_when_nothing_shown_has_changed() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (_, region, (x, y)) = a_page(&app).await;
        let connection = board.connect();
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let mut shown = Shown::default();
        let mut alone = Alone::new(&app, &board);
        let made = alone.save(
            version,
            json!([{ "op": "create", "ref": "a", "brick": plain(x + 40, y + 40) }]),
        );
        let a = made.ids[0].1;
        alone.bake();
        assert_eq!(alone.bake_thumbs_since(&mut shown), 1);
        // Another picture in its place: a bake that paints finds it different, and gives it a new revision
        connection
            .execute(
                "UPDATE inside_thumb SET png = x'00' WHERE inside = ?1",
                [region],
            )
            .expect("marked");
        let on_a = |fields: Value| json!([{ "op": "update", "id": a, "fields": fields }]);

        for changes in [
            on_a(json!({ "name": "The first one" })),
            on_a(json!({ "locked": true })),
            on_a(json!({ "locked": false })),
        ] {
            alone.save(version, changes);
            assert_eq!(alone.bake().map(|baked| baked.chunks), Some(1));
            assert_eq!(alone.bake_thumbs_since(&mut shown), 0);
        }

        // Moved, then put back before the bake
        alone.save(version, on_a(json!({ "x": x + 90, "y": y + 40 })));
        alone.save(version, on_a(json!({ "x": x + 40, "y": y + 40 })));
        alone.bake();
        assert_eq!(alone.bake_thumbs_since(&mut shown), 0);
        assert_eq!(picture(&connection, region), [0]);

        // Its signature was brought up to date all the same: a server started again paints nothing either
        assert_eq!(alone.bake_thumbs(), 0);
        assert_eq!(picture(&connection, region), [0]);
    });
}

#[test]
fn a_colour_changed_reaches_the_thumbnail_by_the_server_s_own_bakes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (_, region, (x, y)) = a_page(&app).await;
        let made = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "name": "Main", "kind": "colour", "value": "#7C3AED" }] }),
        )
        .await
        .json();
        let main = &made["variables"][0];
        let version = get(&app, "/v1/board", &[]).await.json()["version"].to_string();
        let mut brick = plain(x + 40, y + 40);
        brick["fill"] = main["colour"].clone();
        let change = json!([{ "op": "create", "ref": "a", "brick": brick }]);
        assert_eq!(post_changes(&app, &version, change).await.status, 200);
        let connection = board.connect();
        let shown = async |before: Option<Vec<u8>>| {
            // About two seconds; far more on a busy PC
            for _ in 0..200 {
                let now: Option<Vec<u8>> = connection
                    .query_row(
                        "SELECT png FROM inside_thumb WHERE inside = ?1",
                        [region],
                        |row| row.get(0),
                    )
                    .unwrap_or_default();

                if now.is_some() && now != before {
                    return now;
                }

                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }

            panic!("the thumbnail never changed");
        };
        let violet = shown(None).await;
        // The bakes of the brick over, so that the colour is all there is to bake
        tokio::time::sleep(std::time::Duration::from_secs(3)).await;
        let green = json!({ "variables": [{ "id": main["id"], "value": "#16A34A" }] });
        assert_eq!(
            send_json(&app, "POST", "/v1/variables", &green)
                .await
                .status,
            200
        );
        shown(violet).await;
    });
}
