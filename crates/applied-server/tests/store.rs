// Filling the board (criterion 8 of docs/specs/whiteboard-engine.md, criteria 3 and 7 of
// engine-optimisation.md, criterion 5 of brick.md), ported from apps/api's
// board.store.int-spec.ts to SQLite: the board holds exactly the bricks generated, in their
// order; the `board` row describes them; the chunks and the preview atlas are baked the same for
// the same arguments; a failure leaves the previous board as it was. Then the description read
// again only when the board's state changed, and the cache of the current version's assets.

use crate::common;

use std::sync::Arc;

use applied_contracts::brick::{Bricks, MAX_BRICK_SIDE, MIN_BRICK_SIDE};
use applied_contracts::chunk::{PREVIEW_TILE_PX, decode_chunk};
use applied_contracts::title::DEFAULT_TITLE;
use applied_server::bake::sort_into_chunks;
use applied_server::png::decode_png;
use applied_server::seed::{MAX_HEIGHT, board_side, generate_bricks};
use applied_server::store::{
    Asset, AssetCache, BoardSummary, KnownBoard, ensure_board, read_board_since, replace_bricks,
    write_title,
};
use common::{TempBoard, gunzip, read_all_bricks, stored_chunk, stored_preview};
use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;

fn seed(connection: &mut Connection, bricks: &Bricks) -> BoardSummary {
    replace_bricks(connection, bricks, &[], &mut |_, _| {}).expect("seed")
}

// A brick row as stored: id, then every column
type BrickRow = (i64, f64, f64, f64, f64, i64, i64, i64, String, i64, i64);

fn read_rows(connection: &Connection) -> Vec<BrickRow> {
    connection
        .prepare(
            "SELECT id, x, y, width, height, fill, border, dashed, text, text_size, shape FROM brick ORDER BY id",
        )
        .expect("prepare")
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
                row.get(6)?,
                row.get(7)?,
                row.get(8)?,
                row.get(9)?,
                row.get(10)?,
            ))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows")
}

// The `board` row: version, count, min_x, min_y, max_x, max_y
type BoardRow = (i64, i64, f64, f64, f64, f64);

fn read_board_row(connection: &Connection) -> Option<BoardRow> {
    connection
        .query_row(
            "SELECT version, count, min_x, min_y, max_x, max_y FROM board",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .optional()
        .expect("board")
}

fn count_of(connection: &Connection, sql: &str) -> i64 {
    connection
        .query_row(sql, [], |row| row.get(0))
        .expect("count")
}

fn title_of(connection: &Connection) -> Option<String> {
    connection
        .query_row("SELECT title FROM board", [], |row| row.get(0))
        .optional()
        .expect("title")
}

fn description(known: &KnownBoard) -> Value {
    serde_json::from_slice(&known.clone().body(None)).expect("JSON")
}

// replace_bricks

#[test]
fn fills_the_board_with_exactly_the_bricks_generated_in_their_order() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let bricks = generate_bricks(25_000, 7);

    seed(&mut connection, &bricks);
    let rows = read_rows(&connection);

    assert_eq!(rows.len(), 25_000);
    assert!(
        rows.iter()
            .enumerate()
            .all(|(i, row)| row.0 == i as i64 + 1)
    );
    // Read back as the columns they were: every value the same float32 or integer
    assert_eq!(read_all_bricks(&connection), bricks);
}

#[test]
fn keeps_every_brick_within_a_bricks_limits() {
    let board = TempBoard::new();
    let mut connection = board.migrated();

    seed(&mut connection, &generate_bricks(5_000, 3));

    assert!(
        read_rows(&connection).iter().all(|row| {
            row.3.min(row.4) >= MIN_BRICK_SIDE && row.3.max(row.4) <= MAX_BRICK_SIDE
        })
    );
}

#[test]
fn gives_back_a_text_holding_the_characters_copy_escaped() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let mut bricks = generate_bricks(4, 1);
    bricks.text[0] = "a\\b\tc\nd\re".into();
    bricks.text[1] = "\\N".into();
    bricks.text[2] = String::new();
    bricks.text[3] = "'; DROP TABLE brick; -- é".into();

    seed(&mut connection, &bricks);

    let texts: Vec<String> = read_rows(&connection)
        .into_iter()
        .map(|row| row.8)
        .collect();
    assert_eq!(texts, bricks.text);
}

#[test]
fn replaces_the_previous_board_whatever_it_held() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(3_000, 1));

    seed(&mut connection, &generate_bricks(10, 1));

    assert_eq!(read_rows(&connection).len(), 10);
    // The ids start from 1 again
    assert_eq!(read_rows(&connection)[0].0, 1);
}

#[test]
fn gives_identical_rows_for_the_same_count_and_seed() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(2_000, 42));
    let first = read_rows(&connection);

    seed(&mut connection, &generate_bricks(2_000, 42));

    assert_eq!(read_rows(&connection), first);
}

#[test]
fn writes_no_brick_for_a_count_of_0() {
    let board = TempBoard::new();
    let mut connection = board.migrated();

    seed(&mut connection, &generate_bricks(0, 1));

    assert!(read_rows(&connection).is_empty());
}

// replace_bricks, the board row

#[test]
fn describes_the_bricks_written_count_and_extents() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let bricks = generate_bricks(3_000, 8);
    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;

    for i in 0..bricks.len() {
        min_x = min_x.min(bricks.x[i]);
        max_x = max_x.max(bricks.x[i] + f64::from(bricks.width[i]));
    }

    let summary = seed(&mut connection, &bricks);
    let row = read_board_row(&connection).expect("a board");

    assert_eq!(row.1, 3_000);
    assert!((row.2 - min_x).abs() < 0.01);
    assert!((row.4 - max_x).abs() < 0.01);
    assert!(row.5 <= board_side(3_000) + MAX_HEIGHT);
    assert_eq!(summary.version, row.0);
    assert_eq!(summary.count, 3_000);
}

#[test]
fn gives_each_seed_a_new_version() {
    let board = TempBoard::new();
    let mut connection = board.migrated();

    let first = seed(&mut connection, &generate_bricks(10, 1));
    let second = seed(&mut connection, &generate_bricks(10, 1));

    assert!(second.version > first.version);
}

#[test]
fn writes_an_empty_board_count_0_bounds_0_no_chunk_a_preview_of_the_background() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(10, 1));

    let summary = seed(&mut connection, &generate_bricks(0, 1));
    let row = read_board_row(&connection).expect("a board");

    assert_eq!((summary.count, summary.chunks), (0, 0));
    assert_eq!((summary.columns, summary.rows), (1, 1));
    assert_eq!(
        count_of(
            &connection,
            "SELECT count(*) FROM board_preview WHERE cx = 0 AND cy = 0"
        ),
        1
    );
    assert_eq!((row.1, row.2, row.3, row.4, row.5), (0, 0.0, 0.0, 0.0, 0.0));
    assert_eq!(
        count_of(&connection, "SELECT count(*) FROM board_preview"),
        1
    );
    assert_eq!(count_of(&connection, "SELECT count(*) FROM board_chunk"), 0);
}

#[test]
// A seed makes a new project (docs/specs/notebook.md): the name before it is not kept
fn names_every_board_it_seeds_with_the_default() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(10, 1));
    connection.execute("DELETE FROM board", []).expect("delete");
    seed(&mut connection, &generate_bricks(10, 1));

    assert_eq!(title_of(&connection).as_deref(), Some(DEFAULT_TITLE));

    write_title(&connection, "Architecture du paiement").expect("title");
    seed(&mut connection, &generate_bricks(20, 1));

    assert_eq!(title_of(&connection).as_deref(), Some(DEFAULT_TITLE));
}

#[test]
fn rebuilds_the_cell_index() {
    let board = TempBoard::new();
    let mut connection = board.migrated();

    seed(&mut connection, &generate_bricks(10, 1));

    assert_eq!(
        count_of(
            &connection,
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'brick_cell_idx'"
        ),
        1
    );
}

#[test]
fn leaves_the_previous_board_as_it_was_when_a_brick_is_refused() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(500, 3));
    let before = read_board_row(&connection);
    let chunks = count_of(&connection, "SELECT count(*) FROM board_chunk");
    let mut broken = generate_bricks(100, 4);
    // A width of 0 breaks the table's CHECK
    broken.width[99] = 0.0;

    let refused = replace_bricks(&mut connection, &broken, &[], &mut |_, _| {});

    let message = refused.err().expect("refused").to_string();
    assert!(message.contains("width"), "{message}");
    assert_eq!(read_rows(&connection).len(), 500);
    assert_eq!(read_board_row(&connection), before);
    assert_eq!(
        count_of(&connection, "SELECT count(*) FROM board_chunk"),
        chunks
    );
    // The index the seed drops first is back with the rest
    assert_eq!(
        count_of(
            &connection,
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'brick_cell_idx'"
        ),
        1
    );
}

// replace_bricks, the baked board

type ChunkRow = (i64, i64, i64, Vec<u8>);

fn read_chunks(connection: &Connection) -> Vec<ChunkRow> {
    connection
        .prepare("SELECT cx, cy, count, bytes FROM board_chunk ORDER BY cy, cx")
        .expect("prepare")
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows")
}

type PreviewRow = (i64, i64, i64, i64, Vec<u8>);

fn read_previews(connection: &Connection) -> Vec<PreviewRow> {
    connection
        .prepare("SELECT cx, cy, columns, rows, png FROM board_preview")
        .expect("prepare")
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows")
}

#[test]
fn stores_every_brick_in_the_gzipped_chunk_of_its_top_left_corner_in_id_order() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    // 20 000 bricks: a board 33 941 units a side, 2 × 2 chunks
    let bricks = generate_bricks(20_000, 5);

    let summary = seed(&mut connection, &bricks);
    let chunks = read_chunks(&connection);

    let places: Vec<(i64, i64)> = chunks.iter().map(|chunk| (chunk.0, chunk.1)).collect();
    assert_eq!(places, [(0, 0), (1, 0), (0, 1), (1, 1)]);
    assert_eq!(chunks.iter().map(|chunk| chunk.2).sum::<i64>(), 20_000);
    assert_eq!(summary.chunks, 4);
    assert_eq!(
        summary.chunk_bytes,
        chunks.iter().map(|chunk| chunk.3.len()).sum::<usize>()
    );

    let sorted = sort_into_chunks(&bricks);
    for (cx, cy, count, bytes) in &chunks {
        let chunk = decode_chunk(&gunzip(bytes)).expect("a chunk");
        let expected = sorted
            .iter()
            .find(|c| c.cx == *cx && c.cy == *cy)
            .expect("expected chunk");

        assert_eq!(
            (chunk.cx, chunk.cy, chunk.bricks.len() as i64),
            (*cx, *cy, *count)
        );
        let fills: Vec<u8> = expected
            .indices
            .iter()
            .map(|&i| bricks.fill[i as usize])
            .collect();
        let texts: Vec<&String> = expected
            .indices
            .iter()
            .map(|&i| &bricks.text[i as usize])
            .collect();
        assert_eq!(chunk.bricks.fill, fills);
        assert_eq!(chunk.bricks.text.iter().collect::<Vec<_>>(), texts);
    }
}

#[test]
fn stores_one_png_preview_atlas_a_512_pixel_tile_a_chunk_its_bricks_reach() {
    let board = TempBoard::new();
    let mut connection = board.migrated();

    let summary = seed(&mut connection, &generate_bricks(20_000, 5));
    let previews = read_previews(&connection);

    assert_eq!(previews.len(), 1);
    let (cx, cy, columns, rows, png) = &previews[0];
    // Chunks (0..1, 0..1) and the neighbours right and below their bricks may overhang
    assert_eq!((*cx, *cy, *columns, *rows), (0, 0, 2, 2));
    let (_, width, height) = decode_png(png).expect("a PNG");
    assert_eq!((width, height), (2 * PREVIEW_TILE_PX, 2 * PREVIEW_TILE_PX));
    assert_eq!((summary.columns, summary.rows), (2, 2));
    assert_eq!(summary.preview_bytes, png.len());
}

#[test]
fn bakes_identical_chunks_and_preview_for_the_same_count_and_seed() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(20_000, 9));
    let chunks = read_chunks(&connection);
    let previews = read_previews(&connection);

    seed(&mut connection, &generate_bricks(20_000, 9));

    assert_eq!(read_chunks(&connection), chunks);
    assert_eq!(read_previews(&connection), previews);
}

// read_board_since

#[test]
fn keeps_the_description_it_was_given_while_the_boards_state_is_the_same() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(1_000, 2));
    let known = read_board_since(&mut connection, None)
        .expect("read")
        .expect("a board");

    assert_eq!(description(&known)["count"], 1_000);
    let again = read_board_since(&mut connection, Some(&known))
        .expect("read")
        .expect("a board");
    assert_eq!(again.state, known.state);
    assert_eq!(again.body(None), known.body(None));
}

#[test]
fn reads_the_description_again_once_a_seed_wrote_a_new_version_or_emptied_the_board() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(1_000, 2));
    let known = read_board_since(&mut connection, None)
        .expect("read")
        .expect("a board");
    let summary = seed(&mut connection, &generate_bricks(2_000, 2));

    let read = read_board_since(&mut connection, Some(&known))
        .expect("read")
        .expect("a board");

    assert_eq!(description(&read)["version"], summary.version);
    assert_eq!(description(&read)["count"], 2_000);

    let emptied = seed(&mut connection, &generate_bricks(0, 2));
    let empty = read_board_since(&mut connection, Some(&read))
        .expect("read")
        .expect("a board");

    assert_eq!(description(&empty)["version"], emptied.version);
    assert_eq!(description(&empty)["count"], 0);
}

#[test]
fn reads_the_description_again_once_the_title_changed_its_tag_too() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed(&mut connection, &generate_bricks(10, 2));
    let known = read_board_since(&mut connection, None)
        .expect("read")
        .expect("a board");

    assert_eq!(
        write_title(&connection, "Flux de commande")
            .expect("title")
            .as_deref(),
        Some("Flux de commande")
    );
    let read = read_board_since(&mut connection, Some(&known))
        .expect("read")
        .expect("a board");

    assert_eq!(description(&read)["title"], "Flux de commande");
    assert_ne!(read.state.tag, known.state.tag);
    assert_eq!(read.state.title_rev, known.state.title_rev + 1);
    assert_eq!(description(&read)["titleRev"], read.state.title_rev);
}

#[test]
fn reads_none_while_there_is_no_board_ensure_board_writes_an_empty_one_once() {
    let board = TempBoard::new();
    let mut connection = board.migrated();

    assert!(
        read_board_since(&mut connection, None)
            .expect("read")
            .is_none()
    );
    assert_eq!(
        write_title(&connection, "Sans tableau").expect("title"),
        None
    );

    ensure_board(&mut connection).expect("ensured");
    let first = read_board_since(&mut connection, None)
        .expect("read")
        .expect("a board");
    ensure_board(&mut connection).expect("ensured");

    assert_eq!(description(&first)["count"], 0);
    assert_eq!(description(&first)["title"], DEFAULT_TITLE);
    let again = read_board_since(&mut connection, None)
        .expect("read")
        .expect("a board");
    assert_eq!(
        description(&again)["version"],
        description(&first)["version"]
    );
}

// AssetCache

const CHUNK_SQL: &str = "SELECT bytes FROM board_chunk WHERE rev = ?1 AND cx = ?2 AND cy = ?3";
const PREVIEW_SQL: &str = "SELECT png FROM board_preview WHERE rev = ?1";

fn chunk(
    cache: &mut AssetCache,
    connection: &Connection,
    version: i64,
    cx: i64,
    cy: i64,
    rev: i64,
) -> Asset {
    cache
        .read(
            connection,
            version,
            &format!("chunk {cx},{cy}"),
            rev,
            CHUNK_SQL,
            &[cx, cy],
        )
        .expect("read")
}

fn found(asset: Asset) -> Arc<Vec<u8>> {
    match asset {
        Asset::Found(bytes) => bytes,
        Asset::Stale => panic!("stale"),
        Asset::Missing => panic!("missing"),
    }
}

// 20 000 bricks: chunks (0..1, 0..1)
fn cache_board() -> Bricks {
    generate_bricks(20_000, 6)
}

#[test]
fn answers_the_stored_chunk_then_the_same_bytes_from_memory() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let summary = seed(&mut connection, &cache_board());
    let stored = stored_chunk(&connection, 1, 0).expect("chunk (1, 0)");
    let mut cache = AssetCache::default();

    let first = found(chunk(&mut cache, &connection, summary.version, 1, 0, 0));
    let again = found(chunk(&mut cache, &connection, summary.version, 1, 0, 0));

    assert_eq!(*first, stored);
    // The same bytes, kept in memory: not read again
    assert!(Arc::ptr_eq(&first, &again));
}

#[test]
fn answers_stale_for_another_version_missing_for_a_chunk_that_does_not_exist() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let summary = seed(&mut connection, &cache_board());
    let mut cache = AssetCache::default();

    assert!(matches!(
        chunk(&mut cache, &connection, summary.version - 1, 0, 0, 0),
        Asset::Stale
    ));
    assert!(matches!(
        chunk(&mut cache, &connection, summary.version, 50, 50, 0),
        Asset::Missing
    ));
    assert!(matches!(
        chunk(&mut cache, &connection, summary.version, 0, 0, 1),
        Asset::Missing
    ));
}

#[test]
fn answers_the_new_versions_chunks_once_a_seed_replaced_the_board_the_old_ones_no_more() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let before = seed(&mut connection, &cache_board());
    let mut cache = AssetCache::default();
    found(chunk(&mut cache, &connection, before.version, 0, 0, 0));
    let after = seed(&mut connection, &generate_bricks(20_000, 7));

    assert!(matches!(
        chunk(&mut cache, &connection, before.version, 0, 0, 0),
        Asset::Stale
    ));
    assert_eq!(
        *found(chunk(&mut cache, &connection, after.version, 0, 0, 0)),
        stored_chunk(&connection, 0, 0).expect("chunk (0, 0)")
    );
}

#[test]
fn keeps_the_preview_atlas_as_well_apart_from_the_chunks() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let summary = seed(&mut connection, &cache_board());
    let version = summary.version;
    let stored = stored_preview(&connection);
    let mut cache = AssetCache::default();
    let a_chunk = found(chunk(&mut cache, &connection, version, 0, 0, 0));
    let preview = |cache: &mut AssetCache, version: i64| {
        cache
            .read(&connection, version, "preview", 0, PREVIEW_SQL, &[])
            .expect("read")
    };

    let first = found(preview(&mut cache, version));
    let again = found(preview(&mut cache, version));

    assert_eq!(*first, stored);
    assert!(Arc::ptr_eq(&first, &again));
    assert!(Arc::ptr_eq(
        &a_chunk,
        &found(chunk(&mut cache, &connection, version, 0, 0, 0))
    ));
    assert!(matches!(preview(&mut cache, version - 1), Asset::Stale));
}
