// The pages' settings (docs/specs/page-settings.md): a page of before reads none; its background,
// grid, snap, colours and text styles are set by the page's PATCH, checked, carried by the
// description, and given back with a deleted page; its thumbnail is painted on its background; the
// preview atlas is seen through where nothing lies, an opaque one of before baked whole again.

use crate::common;

use applied_contracts::brick::{Paints, inside_origin};
use applied_contracts::chunk::BOARD_BACKGROUND;
use applied_server::bake::bake_preview;
use applied_server::clips::Clips;
use applied_server::db::{MIGRATIONS, migrate, migrate_with};
use applied_server::palette::to_palette_image;
use applied_server::png::{FAST, decode_png, encode_png};
use applied_server::seed::generate_bricks;
use applied_server::store::replace_bricks;
use axum::http::StatusCode;
use common::{
    Alone, TempBoard, describe, get, pixels_within, plain, send_json, serve, stored_preview,
};
use serde_json::{Value, json};

// The notebook's page of an id, as the description carries it
async fn page_on(app: &std::sync::Arc<applied_server::http::App>, id: i64) -> Value {
    describe(app).await["notebook"]["pages"]
        .as_array()
        .expect("pages")
        .iter()
        .find(|page| page["id"] == json!(id))
        .cloned()
        .expect("the page")
}

// What a page without settings reads
fn none() -> Value {
    json!({ "background": 0, "grid": 0, "gridStep": 0, "snap": false, "colours": [], "textStyles": [] })
}

// A page's settings alone
fn settings(page: &Value) -> Value {
    let mut kept = none();

    for (key, value) in kept.as_object_mut().expect("an object") {
        *value = page[key].clone();
    }

    kept
}

// A page with every setting
fn styled() -> Value {
    json!({
        "background": 0x0f17_2aff_u32,
        "grid": 2,
        "gridStep": 8,
        "snap": true,
        "colours": [
            { "name": "Brand", "rgba": 0x2563_ebff_u32 },
            { "name": "Ink", "rgba": 0x1d21_2880 },
        ],
        "textStyles": [{ "name": "H1", "font": 8, "size": 32, "lineHeight": 120 }],
    })
}

#[test]
fn keeps_a_pages_settings_and_gives_them_back_with_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        assert_eq!(settings(&page_on(&app, 1).await), none());

        let page = send_json(&app, "POST", "/v1/pages", &json!({ "section": 1 }))
            .await
            .json();
        let id = page["id"].as_i64().expect("an id");
        let url = format!("/v1/pages/{id}");
        assert_eq!(settings(&page), none());

        let before = get(&app, "/v1/board", &[]).await;
        let set = send_json(&app, "PATCH", &url, &styled()).await;
        assert_eq!(set.status, StatusCode::OK);
        assert_eq!(settings(&set.json()), styled());
        // Every page open reads it at its next poll
        let after = get(&app, "/v1/board", &[]).await;
        assert_ne!(before.header("etag"), after.header("etag"));
        assert_eq!(settings(&page_on(&app, id).await), styled());
        assert_eq!(settings(&page_on(&app, 1).await), none());

        // One setting alone leaves the others; a background's opacity is ignored
        let set = send_json(
            &app,
            "PATCH",
            &url,
            &json!({ "background": 0x1100, "snap": false }),
        )
        .await;
        let mut wanted = styled();
        wanted["background"] = json!(0x11ff);
        wanted["snap"] = json!(false);
        assert_eq!(settings(&set.json()), wanted);

        // Deleted, then given back by its undo
        let deleted = send_json(&app, "DELETE", &url, &json!({})).await.json();
        let left: i64 = board
            .connect()
            .query_row(
                "SELECT (SELECT count(*) FROM page_colour) + (SELECT count(*) FROM page_text_style)",
                [],
                |row| row.get(0),
            )
            .expect("a count");
        assert_eq!(left, 0);
        let restored = send_json(&app, "POST", "/v1/pages", &deleted).await;
        assert_eq!(settings(&restored.json()), wanted);

        // With its section
        let section = send_json(&app, "POST", "/v1/sections", &json!({ "name": "Kit" }))
            .await
            .json();
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": section["id"] }),
        )
        .await
        .json();
        let made = made["id"].as_i64().expect("an id");
        send_json(&app, "PATCH", &format!("/v1/pages/{made}"), &styled()).await;
        let gone = send_json(
            &app,
            "DELETE",
            &format!("/v1/sections/{}", section["id"]),
            &json!({}),
        )
        .await
        .json();
        send_json(&app, "POST", "/v1/sections", &gone).await;
        assert_eq!(settings(&page_on(&app, made).await), styled());
    });
}

#[test]
fn refuses_a_setting_out_of_its_range_and_changes_nothing() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let colour = |name: &str| json!({ "name": name, "rgba": 1 });
        let style = |field: &str, value: i64| {
            let mut style = json!({ "name": "H1", "font": 0, "size": 20, "lineHeight": 0 });
            style[field] = json!(value);
            json!({ "snap": true, "textStyles": [style] })
        };
        let refused = [
            (
                json!({ "snap": true, "background": "#000000" }),
                "background",
            ),
            (json!({ "snap": true, "grid": 3 }), "grid"),
            (json!({ "snap": true, "gridStep": 3 }), "gridStep"),
            (json!({ "snap": true, "gridStep": 129 }), "gridStep"),
            (json!({ "snap": 1 }), "snap"),
            (json!({ "snap": true, "colours": {} }), "colours"),
            (
                json!({ "snap": true, "colours": vec![colour("Brand"); 25] }),
                "colours: more than 24",
            ),
            (
                json!({ "snap": true, "colours": [colour(" ")] }),
                "colours.0.name",
            ),
            (
                json!({ "snap": true, "colours": [colour("Brand"), { "name": "Ink" }] }),
                "colours.1.rgba: missing",
            ),
            (style("font", 16), "textStyles.0.font"),
            (style("size", 7), "textStyles.0.size"),
            (style("lineHeight", 99), "textStyles.0.lineHeight"),
            (
                json!({ "textStyles": vec![json!({ "name": "H1", "font": 0, "size": 20, "lineHeight": 0 }); 13] }),
                "textStyles: more than 12",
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

        assert_eq!(settings(&page_on(&app, 1).await), none());
    });
}

#[test]
fn paints_a_pages_thumbnail_on_its_background() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(&app, "POST", "/v1/pages", &json!({ "section": 1 }))
            .await
            .json();
        let region = page["region"].as_i64().expect("a region");
        let connection = board.connect();
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let (x, y) = inside_origin(u32::try_from(region).expect("a region"));
        let corner = || {
            let png: Vec<u8> = connection
                .query_row(
                    "SELECT png FROM inside_thumb WHERE inside = ?1",
                    [region],
                    |row| row.get(0),
                )
                .expect("a thumbnail");
            let (image, _, _) = decode_png(&png).expect("a PNG");
            let at = usize::from(image.indices[0]) * 3;
            image.palette[at..at + 3].to_vec()
        };
        {
            let mut alone = Alone::new(&app, &board);
            alone.save(
                version,
                json!([{ "op": "create", "ref": "b", "brick": plain(x as i64 + 40, y as i64 + 40) }]),
            );
            alone.bake();
            assert_eq!(alone.bake_thumbs(), 1);
        }
        assert_eq!(corner(), [255, 255, 255]);

        // Its background set: painted again on it, no brick of it changed; then once only
        let url = format!("/v1/pages/{}", page["id"]);
        send_json(
            &app,
            "PATCH",
            &url,
            &json!({ "background": 0x0f17_2aff_u32 }),
        )
        .await;
        {
            let mut alone = Alone::new(&app, &board);
            alone.bake_thumbs();
            assert_eq!(alone.bake_thumbs(), 0);
        }
        assert_eq!(corner(), [0x0f, 0x17, 0x2a]);
    });
}

#[test]
fn leaves_a_page_of_before_without_settings_and_has_its_preview_baked_again() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == "20270116000000_page_settings.sql")
        .expect("the migration");
    migrate_with(&mut connection, &MIGRATIONS[..at]).expect("migrated as before");
    connection
        .execute_batch(
            "INSERT INTO section (name, ord) VALUES ('Notes', 0);
             INSERT INTO page (section, ord, region) SELECT max(id), 0, 0 FROM section;
             INSERT INTO board_preview (id, cx, cy, columns, rows, png, rev) VALUES (1, 0, 0, 1, 1, x'00', 5);",
        )
        .expect("a board of before");
    migrate(&mut connection).expect("migrated");
    let read = |sql: &str| -> i64 {
        connection
            .query_row(sql, [], |row| row.get(0))
            .expect("a number")
    };
    assert_eq!(
        read("SELECT background + grid + grid_step + snap FROM page"),
        0
    );
    assert_eq!(read("SELECT rev FROM board_preview"), 4);
}

#[test]
fn bakes_the_opaque_preview_of_before_again_seen_through() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    migrate(&mut connection).expect("migrated");
    let bricks = generate_bricks(200, 1);
    replace_bricks(&mut connection, &bricks, &[], &mut |_, _| {}).expect("seed");
    let seen_through = stored_preview(&connection);
    let (image, width, height) = decode_png(&seen_through).expect("a PNG");
    assert_eq!(
        (image.alphas[0], &image.palette[0..3]),
        (0, &[0xf8, 0xf9, 0xfa][..])
    );
    let looks = image.over(BOARD_BACKGROUND);
    let pixels: Vec<u8> = image
        .indices
        .iter()
        .flat_map(|&index| {
            let k = usize::from(index) * 3;
            [looks[k], looks[k + 1], looks[k + 2], 255]
        })
        .collect();
    let opaque = encode_png(&to_palette_image(&pixels, 0), width, height, FAST).expect("a PNG");
    connection
        .execute(
            "UPDATE board_preview SET png = ?1, rev = rev - 1",
            [&opaque],
        )
        .expect("written as the migration leaves it");
    let rev = |connection: &rusqlite::Connection| -> (i64, i64) {
        connection
            .query_row(
                "SELECT board_preview.rev, board.baked FROM board_preview, board",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("revisions")
    };
    drop(connection);

    serve(&board, async |app| {
        // The baker's own bake, at the server's start, may have done it already
        Alone::new(&app, &board).bake_preview();
        let connection = board.connect();
        let (preview_rev, baked) = rev(&connection);
        assert_eq!(preview_rev, baked);
        let baked_again = stored_preview(&connection);
        let whole = bake_preview(&bricks, &Clips::default(), &Paints::default())
            .expect("baked")
            .expect("a preview");
        assert_eq!(baked_again, whole.png);
        // As it looked, on the board's own background
        assert!(pixels_within(&baked_again, &opaque, 0));
    });
}
