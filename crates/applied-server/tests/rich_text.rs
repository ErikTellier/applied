// Rich text (docs/specs/rich-text.md): a brick carries whether its text is read as a small
// Markdown, one style a line. The server keeps the flag, checks it with the contracts' messages (a
// stroke has no rich text), sends it live only when set and bakes it in the style's bit 3 of the
// brick's chunk; a portal's thumbnail lays a rich text out a line at a time, a divider drawn as a
// rule across the box, and the preview paints a rich free text as its lines' bars.

use crate::common;

use applied_contracts::brick::{Brick, Bricks, SHAPE_CARD, SHAPE_TEXT, inside_origin};
use applied_contracts::chunk::decode_chunk;
use applied_server::lettering::{TextFont, layout_rich};
use applied_server::png::decode_png;
use axum::http::StatusCode;
use common::{
    Alone, TempBoard, describe, gunzip, plain, post_changes, serve, stored_chunk, stored_preview,
};
use rusqlite::Connection;
use serde_json::json;

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

fn stored_rich(board: &TempBoard, id: i64) -> i64 {
    board
        .connect()
        .query_row("SELECT rich FROM brick WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .expect("a flag")
}

#[test]
fn keeps_the_rich_flag_sends_it_live_bakes_it_and_refuses_it_on_a_stroke() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let version = version_of(&board).to_string();
        // The baker held: the batches below stay live until this test bakes them itself
        let _held = app.baker.hold();

        // Refused with the contracts' messages: a rich stroke, a flag that is not a boolean
        let mut stroke = plain(100, 200);
        stroke["shape"] = json!(6);
        stroke["fill"] = json!(0);
        stroke["border"] = json!(0);
        stroke["text"] = json!("");
        stroke["width"] = json!(1);
        stroke["points"] = json!("AQIAAAAA//8zAIAAAP///wBAmQ==");
        stroke["rich"] = json!(true);
        let mut flag = plain(100, 200);
        flag["rich"] = json!(1);

        for (brick, message) in [
            (stroke, "this brick has no rich text"),
            (flag, "not a boolean"),
        ] {
            let refused = post_changes(
                &app,
                &version,
                json!([{ "op": "create", "ref": "a", "brick": brick }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{message}");
            let said = refused.json()["message"].to_string();
            assert!(said.contains(message), "{said} rather than {message}");
        }

        // Saved as the route saves it, the baker not told: the bricks stay live until baked here
        let mut alone = Alone::new(&app, &board);
        let mut class = plain(100, 200);
        class["text"] = json!("# Order\n---\n`id`");
        class["rich"] = json!(true);
        let mut free = plain(600, 200);
        free["shape"] = json!(SHAPE_TEXT);
        free["fill"] = json!(0);
        free["border"] = json!(0);
        free["text"] = json!("- typed as a bullet");
        free["rich"] = json!(true);
        let saved = alone.save(
            version_of(&board),
            json!([
                { "op": "create", "ref": "class", "brick": class },
                { "op": "create", "ref": "free", "brick": free },
                { "op": "create", "ref": "plain", "brick": plain(900, 200) },
            ]),
        );
        let id_of = |name: &str| {
            saved
                .ids
                .iter()
                .find(|(reference, _)| reference == name)
                .map(|(_, id)| *id)
                .expect("an id")
        };
        let (class_id, free_id, plain_id) = (id_of("class"), id_of("free"), id_of("plain"));
        assert_eq!(stored_rich(&board, class_id), 1);
        assert_eq!(stored_rich(&board, free_id), 1);
        assert_eq!(stored_rich(&board, plain_id), 0);

        // Live: the rich bricks with the flag and their Markdown as typed, the plain one without
        let live = describe(&app).await["live"].clone();
        let brick_of = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(brick_of(class_id)["rich"], json!(true));
        assert_eq!(brick_of(class_id)["text"], json!("# Order\n---\n`id`"));
        assert_eq!(brick_of(free_id)["rich"], json!(true));
        assert!(brick_of(plain_id).get("rich").is_none());

        // Baked: each flag read back from the style's bit 3
        alone.bake();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&board.connect(), 0, 0).expect("the chunk"),
        ))
        .expect("decoded");
        let at = |id: i64| {
            chunk
                .ids
                .iter()
                .position(|&each| each == id as u64)
                .expect("in the chunk")
        };
        assert_eq!(chunk.bricks.rich[at(class_id)], 1);
        assert_eq!(chunk.bricks.rich[at(free_id)], 1);
        assert_eq!(chunk.bricks.rich[at(plain_id)], 0);
        drop(alone);

        // An update turning a text plain again: no flag sent live; one making a plain brick rich
        for (id, rich) in [(class_id, false), (plain_id, true)] {
            let changed = post_changes(
                &app,
                &version,
                json!([{ "op": "update", "id": id, "fields": { "rich": rich } }]),
            )
            .await;
            assert_eq!(changed.status, StatusCode::OK);
            assert_eq!(stored_rich(&board, id), i64::from(rich));
        }

        let live = describe(&app).await["live"].clone();
        let entry = |id: i64| {
            live.as_array()
                .expect("live bricks")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert!(entry(class_id).get("rich").is_none());
        assert_eq!(entry(plain_id)["rich"], json!(true));

        // A deletion logs a plain text, the column being NOT NULL
        let deleted =
            post_changes(&app, &version, json!([{ "op": "delete", "id": free_id }])).await;
        assert_eq!(deleted.status, StatusCode::OK);
    });
}

// A thumbnail's pixel at a point of its inside's region: its colour, read through its palette
fn thumb_pixel(connection: &Connection, inside: u32, x: f64, y: f64) -> [u8; 3] {
    let (png, min_x, min_y, max_x): (Vec<u8>, f64, f64, f64) = connection
        .query_row(
            "SELECT png, min_x, min_y, max_x FROM inside_thumb WHERE inside = ?1",
            [inside],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("a thumbnail");
    let (image, width, _) = decode_png(&png).expect("a PNG");
    let scale = width as f64 / (max_x - min_x);
    let column = ((x - min_x) * scale) as usize;
    let row = ((y - min_y) * scale) as usize;
    let index = usize::from(image.indices[row * width + column]) * 3;

    [
        image.palette[index],
        image.palette[index + 1],
        image.palette[index + 2],
    ]
}

// A portal's board: a frame whose inside holds one white box of the text given, rich or not
fn portal_of(text: &str, rich: u8) -> (Bricks, Brick) {
    let (x, y) = inside_origin(1);
    let mut bricks = Bricks::default();
    bricks.push(&Brick {
        x: 0.0,
        y: 0.0,
        width: 800.0,
        height: 600.0,
        shape: SHAPE_CARD,
        text: "Classes".into(),
        text_size: 1,
        inside: 1,
        ..Brick::default()
    });
    let class = Brick {
        x,
        y,
        width: 1000.0,
        height: 600.0,
        border: 1,
        text_size: 5,
        text: text.into(),
        rich,
        ..Brick::default()
    };
    bricks.push(&class);

    (bricks, class)
}

#[test]
fn draws_a_rich_texts_divider_as_a_rule_across_a_portals_thumbnail() {
    let text = "# Order\n---\n`id`";
    let (rich, class) = portal_of(text, 1);
    let (plain, _) = portal_of(text, 0);
    let rich = TempBoard::seeded(&rich, &[]);
    let plain = TempBoard::seeded(&plain, &[]);

    // Where the divider's rule lies: the middle of its row, the rows centred on the box
    let layout = layout_rich(
        text,
        class.text_size,
        f64::from(class.width),
        f64::from(class.height),
        0,
        0,
        TextFont::default(),
    )
    .expect("the fonts are built in");
    let total: f64 = layout.rows.iter().map(|row| row.height).sum();
    let rule = class.y
        + (f64::from(class.height) - total) / 2.0
        + layout.rows[0].height
        + layout.rows[1].height / 2.0;
    assert!(layout.rows[1].divider);

    // Near the box's left edge, far from the centred words: the rule's ink on the rich text's
    // thumbnail, the white of the box on the plain one's, whose "---" is three centred dashes
    let marked = |board: &TempBoard| {
        [-2.0, 0.0, 2.0]
            .iter()
            .any(|dy| thumb_pixel(&board.connect(), 1, class.x + 100.0, rule + dy) != [0xff; 3])
    };
    assert!(marked(&rich));
    assert!(!marked(&plain));
}

#[test]
fn paints_a_rich_free_text_as_its_lines_bars_in_the_preview() {
    // A free text as tall as a tile's pixels make its lines' gaps show: a title, a gap, a line
    let free = |rich: u8| {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 1600.0,
            height: 600.0,
            shape: SHAPE_TEXT,
            text_size: 6,
            text: "# Plan\n\nship it".into(),
            rich,
            ..Brick::default()
        });
        bricks
    };
    let rich = TempBoard::seeded(&free(1), &[]);
    let plain = TempBoard::seeded(&free(0), &[]);

    // A plain free text paints its box whole; a rich one, its lines' bars and nothing between
    assert_ne!(
        stored_preview(&rich.connect()),
        stored_preview(&plain.connect())
    );
}
