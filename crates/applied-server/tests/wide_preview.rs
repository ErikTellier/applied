// The preview of a board past 8 chunks on an axis (docs/specs/wide-preview.md): the widest board
// there can be has one, in tiles of half the usual side; a tile painted again on it leaves nothing
// behind; a board that grows past 8 chunks, then fits in them again, changes its tiles' side both
// ways; and a preview the version before gave up is baked by itself once the server starts.

use crate::common;

use std::time::{Duration, Instant};

use applied_contracts::brick::{Bricks, Paints};
use applied_contracts::chunk::PREVIEW_TILE_PX;
use applied_server::bake::{BakedPreview, MAX_ATLAS_PX, bake_preview};
use applied_server::clips::Clips;
use applied_server::png::decode_png;
use common::{Alone, TempBoard, plain, read_all_bricks, same_pixels, serve};
use rusqlite::Connection;
use serde_json::{Value, json};

const WIDE_TILE_PX: usize = PREVIEW_TILE_PX / 2;

fn version_of(connection: &Connection) -> i64 {
    connection
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

// A grey box of 2 000 units a side to create, large enough to be several pixels of any tile
fn create(x: i64, y: i64) -> Value {
    let mut brick = plain(x, y);

    for (key, value) in [("width", 2_000), ("height", 2_000), ("fill", 1)] {
        brick[key] = json!(value);
    }

    json!({ "op": "create", "ref": format!("{x}:{y}"), "brick": brick })
}

fn move_to(id: i64, x: i64, y: i64) -> Value {
    json!({ "op": "update", "id": id, "fields": { "x": x, "y": y } })
}

fn stored(connection: &Connection) -> BakedPreview {
    connection
        .query_row(
            "SELECT cx, cy, columns, rows, png FROM board_preview",
            [],
            |row| {
                Ok(BakedPreview {
                    cx: row.get(0)?,
                    cy: row.get(1)?,
                    columns: row.get(2)?,
                    rows: row.get(3)?,
                    png: row.get(4)?,
                })
            },
        )
        .expect("a preview")
}

fn whole(connection: &Connection) -> BakedPreview {
    bake_preview(
        &read_all_bricks(connection),
        &Clips::default(),
        &Paints::default(),
    )
    .expect("baked")
    .expect("a preview")
}

// The side of a preview's tiles, the same across and down
fn tile_side(preview: &BakedPreview) -> usize {
    let (_, width, height) = decode_png(&preview.png).expect("a PNG");
    let side = width / preview.columns as usize;
    assert_eq!(
        (width, height),
        (
            side * preview.columns as usize,
            side * preview.rows as usize
        )
    );

    side
}

// Whether the preview shows something at a board point
fn painted(preview: &BakedPreview, x: i64, y: i64) -> bool {
    let (image, width, _) = decode_png(&preview.png).expect("a PNG");
    let side = width / preview.columns as usize;
    let pixel = |units: i64, first: i64| (units - first * 32_768) as usize * side / 32_768;
    let index = image.indices[pixel(y, preview.cy) * width + pixel(x, preview.cx)];

    image.alphas.get(usize::from(index)).copied().unwrap_or(255) != 0
}

#[test]
fn bakes_a_preview_of_4_096_px_for_the_widest_board_its_four_corners_shown() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let connection = board.connect();
        let mut alone = Alone::new(&app, &board);
        let corners = [
            (-262_144, -262_144),
            (260_000, -262_144),
            (-262_144, 260_000),
            (260_000, 260_000),
        ];
        let made: Vec<Value> = corners.iter().map(|&(x, y)| create(x, y)).collect();
        alone.save(version_of(&connection), json!(made));
        alone.bake();
        assert!(alone.bake_preview());

        let preview = stored(&connection);
        let (_, width, height) = decode_png(&preview.png).expect("a PNG");
        assert_eq!((width, height), (MAX_ATLAS_PX, MAX_ATLAS_PX));
        assert_eq!(
            (preview.cx, preview.cy, preview.columns, preview.rows),
            (-8, -8, 16, 16)
        );
        for (x, y) in corners {
            assert!(painted(&preview, x + 1_000, y + 1_000), "{x}, {y}");
        }
        assert!(!painted(&preview, 0, 0));
    });
}

#[test]
fn paints_a_wide_board_again_where_a_brick_left_and_where_it_went() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let connection = board.connect();
        let version = version_of(&connection);
        let mut alone = Alone::new(&app, &board);
        let saved = alone.save(
            version,
            json!([
                create(-200_000, 0),
                create(150_000, 0),
                create(-190_000, 10_000)
            ]),
        );
        let moved = saved.ids[2].1;
        alone.bake();
        assert!(alone.bake_preview());
        assert!(painted(&stored(&connection), -189_000, 11_000));

        alone.save(version, json!([move_to(moved, 140_000, 10_000)]));
        alone.bake();
        assert!(alone.bake_preview());

        let preview = stored(&connection);
        assert_eq!(tile_side(&preview), WIDE_TILE_PX);
        assert!(!painted(&preview, -189_000, 11_000));
        assert!(painted(&preview, 141_000, 11_000));
        assert!(painted(&preview, -199_000, 1_000) && painted(&preview, 151_000, 1_000));
        assert!(same_pixels(&preview.png, &whole(&connection).png));
    });
}

#[test]
fn halves_the_tiles_past_8_chunks_and_gives_them_their_side_back_within() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let connection = board.connect();
        let version = version_of(&connection);
        let mut alone = Alone::new(&app, &board);
        // 8 chunks down, the most of 512 px
        let saved = alone.save(version, json!([create(0, 0), create(0, 7 * 32_768)]));
        let (first, far) = (saved.ids[0].1, saved.ids[1].1);

        // Down to 8 chunks, up to 9, back to 8; then 9 once more, and no brick left
        for (y, rows, side) in [
            (0, 8, PREVIEW_TILE_PX),
            (-32_768, 9, WIDE_TILE_PX),
            (0, 8, PREVIEW_TILE_PX),
            (-32_768, 9, WIDE_TILE_PX),
        ] {
            alone.save(version, json!([move_to(first, 0, y)]));
            alone.bake();
            assert!(alone.bake_preview());
            let preview = stored(&connection);
            assert_eq!((preview.rows, tile_side(&preview)), (rows, side), "{y}");
            assert!(painted(&preview, 1_000, y + 1_000));
            assert!(painted(&preview, 1_000, 7 * 32_768 + 1_000));
            assert_eq!(preview.png, whole(&connection).png);
        }

        alone.save(
            version,
            json!([{ "op": "delete", "id": first }, { "op": "delete", "id": far }]),
        );
        alone.bake();
        assert!(alone.bake_preview());
        let preview = stored(&connection);
        assert!(!painted(&preview, 1_000, -31_768));
        assert!(!painted(&preview, 1_000, 7 * 32_768 + 1_000));
    });
}

#[test]
fn bakes_at_start_a_preview_left_behind() {
    let board = TempBoard::seeded(&Bricks::default(), &[]);

    // As the version before left it: the chunks baked, the preview refused, its places to paint
    serve(&board, async |app| {
        let connection = board.connect();
        let mut alone = Alone::new(&app, &board);
        alone.save(
            version_of(&connection),
            json!([create(-200_000, 0), create(150_000, 0)]),
        );
        alone.bake();
    });

    serve(&board, async |_app| {
        let connection = board.connect();
        let until = Instant::now() + Duration::from_secs(30);

        while stored(&connection).columns == 1 {
            assert!(Instant::now() < until, "the preview was not baked");
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        let preview = stored(&connection);
        assert!(painted(&preview, -199_000, 1_000) && painted(&preview, 151_000, 1_000));
    });
}
