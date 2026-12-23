// Portals (docs/specs/portals.md): a page card has a thumbnail of what its inside holds, baked by
// the server. A seed bakes them; a change inside bakes its inside again, and not the pages that
// show its card, which is drawn as a tile there (docs/specs/page-cards-tile.md); an inside whose
// sources did not change keeps its revision; a card deleted takes its inside's thumbnail with it. The description lists the
// portals with their thumbnails, and the route serves a thumbnail, immutable, at its revision only,
// and its sharp version painted on demand (docs/specs/portal-zoom.md).

use crate::common;

use applied_contracts::arrow::{
    ARROW_TEXT_SIZE, ArrowEnd, ArrowFields, HEAD_ARROW, HEAD_NONE, LABEL_MIDDLE, ROUTE_STRAIGHT,
    SIDE_E, SIDE_W,
};
use applied_contracts::brick::{Brick, Bricks, SHAPE_CARD, inside_origin};
use applied_server::png::decode_png;
use applied_server::store::json_place;
use applied_server::thumbs::{SHARP_SIDE, THUMB_SIDE};
use axum::http::StatusCode;
use common::{Alone, TempBoard, describe, get, same_pixels, serve};
use rusqlite::Connection;
use serde_json::{Value, json};

// A portal at the root holding a box, a portal of its own (holding a box) and an arrow; and an
// empty portal beside it. Ids: 1 the portal "API" (inside 1), 2 its box, 3 the portal "Billing"
// within it (inside 2), 4 Billing's box, 5 the empty portal (inside 3)
fn nested_board() -> (Bricks, Vec<ArrowFields>) {
    let (x1, y1) = inside_origin(1);
    let (x2, y2) = inside_origin(2);
    let mut bricks = Bricks::default();
    let frame = |x: f64, y: f64, width: f32, height: f32, inside: u32, title: &str| Brick {
        x,
        y,
        width,
        height,
        fill: 0,
        shape: SHAPE_CARD,
        text: title.into(),
        text_size: 1,
        inside,
        ..Brick::default()
    };
    let boxed = |x: f64, y: f64, width: f32, height: f32| Brick {
        x,
        y,
        width,
        height,
        fill: 0,
        border: 1,
        ..Brick::default()
    };
    bricks.push(&frame(0.0, 0.0, 1600.0, 1000.0, 1, "API"));
    bricks.push(&boxed(x1 + 100.0, y1 + 100.0, 300.0, 200.0));
    bricks.push(&frame(x1 + 600.0, y1 + 100.0, 900.0, 600.0, 2, "Billing"));
    bricks.push(&boxed(x2, y2, 400.0, 300.0));
    bricks.push(&frame(2000.0, 0.0, 400.0, 300.0, 3, "Empty"));
    let end = |side, x, y| ArrowEnd {
        brick: None,
        side,
        at: 0.5,
        x,
        y,
        arrow: None,
        carried: false,
    };
    let arrow = ArrowFields {
        start: end(SIDE_E, x1 + 100.0, y1 + 800.0),
        end: end(SIDE_W, x1 + 1500.0, y1 + 800.0),
        width: 1,
        dashed: false,
        start_head: HEAD_NONE,
        end_head: HEAD_ARROW,
        route: ROUTE_STRAIGHT,
        bends: Vec::new(),
        text: String::new(),
        text_size: ARROW_TEXT_SIZE,
        label_at: LABEL_MIDDLE,
        color: 2,
        groups: Vec::new(),
        locked: false,
        line_width: 0,
        text_px: 0,
        line_height: 0,
        dotted: false,
        order: None,
        hidden: false,
        name: String::new(),
        definition: String::new(),
    };

    (bricks, vec![arrow])
}

// An inside's thumbnail as stored: its revision, its PNG, its count
fn thumb_of(connection: &Connection, inside: u32) -> Option<(i64, Option<Vec<u8>>, i64)> {
    rusqlite::OptionalExtension::optional(connection.query_row(
        "SELECT rev, png, count FROM inside_thumb WHERE inside = ?1",
        [inside],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    ))
    .expect("a thumbnail read")
}

fn rev_of(connection: &Connection, inside: u32) -> i64 {
    thumb_of(connection, inside).expect("a thumbnail").0
}

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

fn portal_of(body: &Value, inside: u32) -> Value {
    body["portals"]
        .as_array()
        .expect("portals")
        .iter()
        .find(|portal| portal["inside"] == json!(inside))
        .expect("the portal")
        .clone()
}

#[test]
fn bakes_the_thumbnails_of_a_seed_innermost_first_with_their_counts() {
    let (bricks, arrows) = nested_board();
    let board = TempBoard::seeded(&bricks, &arrows);
    let connection = board.connect();

    // Billing's inside first, then the API's, which draws it; the empty one last, with no picture
    let (billing, api, empty) = (
        thumb_of(&connection, 2).expect("Billing's thumbnail"),
        thumb_of(&connection, 1).expect("the API's thumbnail"),
        thumb_of(&connection, 3).expect("the empty portal's row"),
    );
    assert!(billing.0 < api.0);
    assert_eq!((billing.2, api.2, empty.2), (1, 3, 0));
    assert!(empty.1.is_none());

    // The API's thumbnail: as wide as THUMB_SIDE (its contents are wider than high), opaque
    let (_, width, height) = decode_png(api.1.as_ref().expect("a picture")).expect("a PNG");
    assert_eq!(width, THUMB_SIDE);
    assert!(height < THUMB_SIDE && height > 0);
}

#[test]
fn describes_the_portals_and_serves_their_thumbnails_at_their_revision() {
    let (bricks, arrows) = nested_board();
    let board = TempBoard::seeded(&bricks, &arrows);
    let (x1, y1) = inside_origin(1);

    serve(&board, async |app| {
        let version = version_of(&board);
        let body = describe(&app).await;
        let connection = board.connect();
        assert_eq!(body["portals"].as_array().map(Vec::len), Some(3));
        // What each page holds itself, not the pages it leads to (docs/specs/page-cards-names.md)
        let own = |inside| portal_of(&body, inside)["own"].clone();
        assert_eq!([own(1), own(2), own(3)], [json!(2), json!(1), json!(0)]);

        let api = portal_of(&body, 1);
        let (rev, width, height): (i64, i64, i64) = connection
            .query_row(
                "SELECT rev, width, height FROM inside_thumb WHERE inside = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("the API's thumbnail");
        assert_eq!(
            [
                &api["frame"],
                &api["x"],
                &api["y"],
                &api["width"],
                &api["height"],
                &api["title"],
                &api["fill"],
                &api["parent"],
                &api["count"],
            ],
            [
                &json!(1),
                &json!(0),
                &json!(0),
                &json!(1600),
                &json!(1000),
                &json!("API"),
                &json!(0),
                &json!(0),
                &json!(3),
            ]
        );
        assert_eq!(
            api["thumb"],
            json!({ "rev": rev, "width": width, "height": height })
        );
        // The bounds the picture shows, in the region's units: around its contents, with the
        // picture's own ratio
        let bounds = &api["bounds"];
        let [min_x, min_y, max_x, max_y] =
            ["minX", "minY", "maxX", "maxY"].map(|key| bounds[key].as_f64().expect(key));
        assert!(min_x < x1 + 100.0 && max_x > x1 + 1500.0);
        assert!(min_y < y1 + 100.0 && max_y > y1 + 800.0);
        let ratio = (max_x - min_x) / (max_y - min_y);
        assert!((ratio - width as f64 / height as f64).abs() < 1e-9);

        // Billing lies in the API's inside, at its place there
        let billing = portal_of(&body, 2);
        assert_eq!(billing["frame"], json!(3));
        assert_eq!(billing["parent"], json!(1));
        assert_eq!(billing["x"], json_place(x1 + 600.0));
        assert_eq!(billing["count"], json!(1));

        // The empty portal: no picture, no bounds, nothing counted
        let empty = portal_of(&body, 3);
        assert_eq!(
            [&empty["thumb"], &empty["bounds"], &empty["count"]],
            [&Value::Null, &Value::Null, &json!(0)]
        );

        // The route: the thumbnail at its revision, immutable; any other revision, an inside with
        // no picture, another version or another file answered 404
        let served = get(
            &app,
            &format!("/v1/board/{version}/inside/1/{rev}.png"),
            &[],
        )
        .await;
        assert_eq!(served.status, StatusCode::OK);
        assert_eq!(served.header("content-type"), Some("image/png"));
        assert_eq!(
            served.header("cache-control"),
            Some("public, max-age=31536000, immutable")
        );
        let stored: Vec<u8> = connection
            .query_row("SELECT png FROM inside_thumb WHERE inside = 1", [], |row| {
                row.get(0)
            })
            .expect("the PNG");
        assert_eq!(served.body, stored);

        let empty_rev = rev_of(&connection, 3);
        for uri in [
            format!("/v1/board/{version}/inside/1/{}.png", rev + 100),
            format!("/v1/board/{version}/inside/2/{rev}.png"),
            format!("/v1/board/{version}/inside/3/{empty_rev}.png"),
            format!("/v1/board/{}/inside/1/{rev}.png", version + 1),
            format!("/v1/board/{version}/inside/1/{rev}.gif"),
        ] {
            assert_eq!(
                get(&app, &uri, &[]).await.status,
                StatusCode::NOT_FOUND,
                "{uri}"
            );
        }
    });
}

#[test]
fn paints_a_sharp_thumbnail_on_demand_over_the_same_bounds() {
    let (bricks, arrows) = nested_board();
    let board = TempBoard::seeded(&bricks, &arrows);

    serve(&board, async |app| {
        let version = version_of(&board);
        let connection = board.connect();
        let (rev, width, height): (i64, i64, i64) = connection
            .query_row(
                "SELECT rev, width, height FROM inside_thumb WHERE inside = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("the API's thumbnail");
        let uri = format!("/v1/board/{version}/inside/1/{rev}-sharp.png");
        let served = get(&app, &uri, &[]).await;
        assert_eq!(served.status, StatusCode::OK);
        assert_eq!(served.header("content-type"), Some("image/png"));
        assert_eq!(
            served.header("cache-control"),
            Some("public, max-age=31536000, immutable")
        );

        // SHARP_SIDE long, the thumbnail's ratio kept (both show the same bounds)
        let (_, sharp_width, sharp_height) = decode_png(&served.body).expect("a PNG");
        assert_eq!(sharp_width.max(sharp_height), SHARP_SIDE);
        let ratio = width as f64 / height as f64;
        assert!((sharp_width as f64 / sharp_height as f64 - ratio).abs() < 0.01);

        // Asked again: the same picture, kept; another revision or an empty inside: 404
        assert_eq!(get(&app, &uri, &[]).await.body, served.body);
        let empty_rev = rev_of(&connection, 3);
        for uri in [
            format!("/v1/board/{version}/inside/1/{}-sharp.png", rev + 100),
            format!("/v1/board/{version}/inside/3/{empty_rev}-sharp.png"),
        ] {
            assert_eq!(
                get(&app, &uri, &[]).await.status,
                StatusCode::NOT_FOUND,
                "{uri}"
            );
        }
    });
}

#[test]
fn bakes_a_changed_inside_again_then_its_ancestors_and_keeps_the_others() {
    let (bricks, arrows) = nested_board();
    let board = TempBoard::seeded(&bricks, &arrows);

    serve(&board, async |app| {
        let version = version_of(&board);
        let connection = board.connect();
        let before = describe(&app).await;
        let etag_before = get(&app, "/v1/board", &[]).await;
        let (api_rev, billing_rev, empty_rev) = (
            rev_of(&connection, 1),
            rev_of(&connection, 2),
            rev_of(&connection, 3),
        );
        let api_png = thumb_of(&connection, 1)
            .and_then(|t| t.1)
            .expect("a picture");
        let billing_png = thumb_of(&connection, 2)
            .and_then(|t| t.1)
            .expect("a picture");
        let mut alone = Alone::new(&app, &board);

        // Nothing changed: nothing painted, every revision kept
        assert_eq!(alone.bake_thumbs(), 0);
        assert_eq!(
            [
                rev_of(&connection, 1),
                rev_of(&connection, 2),
                rev_of(&connection, 3)
            ],
            [api_rev, billing_rev, empty_rev]
        );

        // Billing's box made red and larger: Billing's thumbnail alone, the API's kept, as it shows
        // Billing's card as a tile and not its page's picture (docs/specs/page-cards-tile.md)
        alone.save(
            version,
            json!([{ "op": "update", "id": 4, "fields": { "fill": 6, "width": 800, "height": 600 } }]),
        );
        alone.bake();
        assert_eq!(alone.bake_thumbs(), 1);
        let billing_again = rev_of(&connection, 2);
        assert!(billing_again > billing_rev);
        assert_eq!(rev_of(&connection, 1), api_rev);
        assert_eq!(rev_of(&connection, 3), empty_rev);
        let billing_now = thumb_of(&connection, 2)
            .and_then(|t| t.1)
            .expect("a picture");
        assert!(!same_pixels(&billing_now, &billing_png));

        // A change in the API's inside alone: its thumbnail again, Billing's kept
        alone.save(
            version,
            json!([{ "op": "update", "id": 2, "fields": { "fill": 4 } }]),
        );
        alone.bake();
        assert_eq!(alone.bake_thumbs(), 1);
        assert!(rev_of(&connection, 1) > api_rev);
        assert_eq!(rev_of(&connection, 2), billing_again);
        let api_now = thumb_of(&connection, 1)
            .and_then(|t| t.1)
            .expect("a picture");
        assert!(!same_pixels(&api_now, &api_png));

        // The description says the new revisions, under a new ETag
        let after = describe(&app).await;
        assert_eq!(
            portal_of(&after, 1)["thumb"]["rev"],
            json!(rev_of(&connection, 1))
        );
        assert_ne!(
            portal_of(&after, 1)["thumb"],
            portal_of(&before, 1)["thumb"]
        );
        let etag_after = get(&app, "/v1/board", &[]).await;
        assert_ne!(etag_after.header("etag"), etag_before.header("etag"));

        // Billing's frame deleted: its inside's thumbnail goes, the API's counts its box alone
        alone.save(version, json!([{ "op": "delete", "id": 3 }]));
        alone.bake();
        assert_eq!(alone.bake_thumbs(), 1);
        assert!(thumb_of(&connection, 2).is_none());
        assert_eq!(thumb_of(&connection, 1).map(|t| t.2), Some(1));
        drop(alone);
        assert_eq!(
            describe(&app).await["portals"].as_array().map(Vec::len),
            Some(2)
        );
    });
}
