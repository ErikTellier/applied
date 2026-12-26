// The board's tables (docs/specs/board-tiles.md and docs/specs/brick.md, Database), ported from
// apps/api's board.schema.int-spec.ts to SQLite: a brick's cell follows its top-left corner (the
// server writes it, where PostgreSQL generated it), a cell's bricks are read through the index in
// id order, a brick keeps within its limits, the board holds one row at most, its versions never
// repeat, nor those of a file made again in its place, and the preview atlas is one row at most. The note's migration rebuilds the brick table
// keeping its rows, its index and its ids (docs/specs/note.md); the label's migration gives every
// arrow there an empty label at the middle and holds a label within its limits
// (docs/specs/arrow-text.md). The colours' migration rebuilds it again for the diamond, every
// brick and arrow there in Ink (docs/specs/diamond-and-colours.md); the free text's rebuilds it
// once more, every brick there centred (docs/specs/free-text.md). Then the server's start: a new file migrated
// and given an empty board, a file opened again kept as it was.

use crate::common;

use applied_contracts::change::parse_changes;
use applied_server::changes::save_changes;
use applied_server::db::{MIGRATIONS, board_version, migrate, migrate_with};
use applied_server::http::App;
use applied_server::seed::generate_bricks;
use applied_server::store::{ensure_board, replace_bricks};
use common::{TempBoard, describe, serve, serve_new_file};
use rusqlite::Connection;
use serde_json::json;

// The migrations before the one named, to set up a board as it was then
fn migrations_before(name: &str) -> &'static [(&'static str, &'static str)] {
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == name)
        .unwrap_or_else(|| panic!("no migration {name}"));
    &MIGRATIONS[..at]
}

// A board row, its version given
const BOARD_ROW: &str = "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y) VALUES (1, 1, 1, 0, 0, 40, 40)";

fn refused(connection: &Connection, sql: &str) -> String {
    connection
        .execute(sql, [])
        .err()
        .unwrap_or_else(|| panic!("not refused: {sql}"))
        .to_string()
}

#[test]
fn puts_a_brick_in_the_cell_of_its_top_left_corner_2048_units_a_side() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    replace_bricks(&mut connection, &generate_bricks(0, 1), &[], &mut |_, _| {}).expect("seed");
    let version = board_version(&connection).expect("read").expect("a board");
    let xs = [0.0, 2047.5, 2048.0, 4096.25, -0.5, -2048.0, -2048.5];
    let changes: Vec<_> = xs
        .iter()
        .enumerate()
        .map(|(i, x)| {
            json!({ "op": "create", "ref": i.to_string(), "brick": {
                "x": x, "y": 5000, "width": 40, "height": 40, "fill": 0, "border": 1,
                "dashed": false, "text": "", "textSize": 1,
            } })
        })
        .collect();
    let changes = parse_changes(&json!({ "changes": changes })).expect("a batch");

    save_changes(&mut connection, version, &changes).expect("saved");

    let rows: Vec<(f64, i64, i64)> = connection
        .prepare("SELECT x, cell_x, cell_y FROM brick ORDER BY id")
        .expect("prepare")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows");
    let cells: Vec<(f64, i64)> = rows.iter().map(|row| (row.0, row.1)).collect();

    assert_eq!(
        cells,
        [
            (0.0, 0),
            (2047.5, 0),
            (2048.0, 1),
            (4096.25, 2),
            (-0.5, -1),
            (-2048.0, -1),
            (-2048.5, -2)
        ]
    );
    assert!(rows.iter().all(|row| row.2 == 2));

    // A move takes the brick to its new cell
    let moved = parse_changes(&json!({ "changes": [
        { "op": "update", "id": 1, "fields": { "x": 6200, "y": -10 } },
    ] }))
    .expect("a batch");
    save_changes(&mut connection, version, &moved).expect("saved");
    let cell: (i64, i64) = connection
        .query_row("SELECT cell_x, cell_y FROM brick WHERE id = 1", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .expect("a cell");
    assert_eq!(cell, (3, -1));
}

#[test]
fn reads_a_cells_bricks_through_the_cell_index_in_id_order() {
    let board = TempBoard::new();
    let connection = board.migrated();
    connection
        .execute_batch(
            "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 9999)
             INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y)
             SELECT (i % 100) * 500, (i / 100) * 500, 40, 40, 0, 1, 0, '', 1,
                    ((i % 100) * 500) / 2048, ((i / 100) * 500) / 2048
             FROM n;
             ANALYZE;",
        )
        .expect("bricks");

    let plan: Vec<String> = connection
        .prepare(
            "EXPLAIN QUERY PLAN SELECT id FROM brick WHERE cell_y = 3 AND cell_x = 4 ORDER BY id",
        )
        .expect("prepare")
        .query_map([], |row| row.get::<_, String>(3))
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("plan");
    let plan = plan.join("\n");

    assert!(plan.contains("brick_cell_idx"), "{plan}");
    assert!(!plan.contains("TEMP B-TREE"), "{plan}");
}

#[test]
fn keeps_within_a_bricks_limits() {
    let board = TempBoard::new();
    let connection = board.migrated();
    let insert = |column: &str, value: &str| {
        let mut values = [
            ("x", "0"),
            ("y", "0"),
            ("width", "40"),
            ("height", "32000"),
            ("fill", "7"),
            ("border", "2"),
            ("dashed", "2"),
            ("text", "(SELECT replace(printf('%.5000c', 'x'), 'x', 'é'))"),
            ("text_size", "7"),
            ("shape", "5"),
            ("hand_sized", "1"),
            ("color", "7"),
            ("align", "2"),
            ("points", "zeroblob(5124)"),
            ("cell_x", "0"),
            ("cell_y", "0"),
            // The POCs' values at their limits (docs/specs/figma-like-pocs.md)
            ("font", "15"),
            ("line_height", "200"),
            ("shadow", "4294967295"),
            ("sizing", "10"),
            ("image_fit", "1"),
            ("stroke_color", "254"),
        ];
        for pair in &mut values {
            if pair.0 == column {
                pair.1 = value;
            }
        }
        let columns: Vec<&str> = values.iter().map(|pair| pair.0).collect();
        let values: Vec<&str> = values.iter().map(|pair| pair.1).collect();

        format!(
            "INSERT INTO brick ({}) VALUES ({})",
            columns.join(", "),
            values.join(", ")
        )
    };

    connection
        .execute(&insert("x", "0"), [])
        .expect("a brick at its limits");
    let text: String = connection
        .query_row("SELECT text FROM brick", [], |row| row.get(0))
        .expect("text");
    assert_eq!(text.chars().count(), 5000);

    for (column, value, check) in [
        ("width", "0.9", "width BETWEEN 1 AND 32000"),
        ("height", "32001", "height BETWEEN 1 AND 32000"),
        ("fill", "255", "fill BETWEEN 0 AND 254"),
        ("border", "3", "border BETWEEN 0 AND 2"),
        ("dashed", "3", "dashed BETWEEN 0 AND 2"),
        ("text", "printf('%.100001c', 'a')", "length(text) <= 100000"),
        ("text_size", "8", "text_size BETWEEN 0 AND 7"),
        ("shape", "13", "shape BETWEEN 0 AND 12"),
        ("points", "zeroblob(5125)", "length(points) <= 5124"),
        ("hand_sized", "2", "hand_sized IN (0, 1)"),
        ("color", "255", "color BETWEEN 0 AND 254"),
        ("align", "3", "align BETWEEN 0 AND 2"),
        ("font", "16", "font BETWEEN 0 AND 15"),
        ("line_height", "99", "line_height = 0 OR"),
        ("shadow", "4294967296", "shadow BETWEEN 0 AND"),
        ("sizing", "3", "(sizing & 3) < 3"),
        ("sizing", "11", "sizing BETWEEN 0 AND 10"),
        ("image_fit", "2", "image_fit IN (0, 1)"),
        ("stroke_color", "255", "stroke_color BETWEEN 0 AND 254"),
    ] {
        let message = refused(&connection, &insert(column, value));
        assert!(message.contains(check), "{column}: {message}");
    }
}

#[test]
fn holds_one_board_row_at_most_never_a_negative_count() {
    let board = TempBoard::new();
    let connection = board.migrated();
    connection.execute(BOARD_ROW, []).expect("a board");

    assert!(refused(&connection, BOARD_ROW).contains("UNIQUE constraint failed: board.id"));
    assert!(
        refused(
            &connection,
            "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y) VALUES (2, 2, 1, 0, 0, 40, 40)"
        )
        .contains("id = 1")
    );
    connection.execute("DELETE FROM board", []).expect("delete");
    assert!(
        refused(
            &connection,
            "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y) VALUES (1, 1, -1, 0, 0, 0, 0)"
        )
        .contains("count >= 0")
    );
    assert!(
        refused(
            &connection,
            "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y, title) VALUES (1, 1, 0, 0, 0, 0, 0, '')"
        )
        .contains("length(title)")
    );
}

#[test]
fn never_gives_a_version_twice_even_once_emptied() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    ensure_board(&mut connection).expect("a board");
    let first = board_version(&connection).expect("read").expect("a board");

    connection.execute("DELETE FROM board", []).expect("delete");
    ensure_board(&mut connection).expect("a board");
    let second = board_version(&connection).expect("read").expect("a board");

    assert!(second > first);
}

// What a page reads under a version is kept by its browser for good, by its address
#[test]
fn a_file_made_again_in_anothers_place_takes_other_versions() {
    let board = TempBoard::new();
    let seeded = || {
        let mut connection = board.migrated();
        replace_bricks(&mut connection, &generate_bricks(5, 1), &[], &mut |_, _| {})
            .expect("seed")
            .version
    };
    let first = seeded();
    // The same file seeded again goes on from its last version
    assert_eq!(seeded(), first + 1);

    for suffix in ["", "-wal", "-shm"] {
        let mut name = board.path.as_os_str().to_os_string();
        name.push(suffix);
        let _ = std::fs::remove_file(name);
    }

    assert!(!board.path.exists());
    let again = seeded();
    assert!(![first, first + 1].contains(&again), "{first}, {again}");
}

// The new bricks take the ids of the old ones: they are not linked to what those were
#[test]
fn a_seed_leaves_no_link_nor_action_of_the_board_before() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let bricks = generate_bricks(5, 1);
    replace_bricks(&mut connection, &bricks, &[], &mut |_, _| {}).expect("seed");
    connection
        .execute_batch(
            "INSERT INTO brick_link (brick, field, variable) VALUES (1, 'fill', 1);
             INSERT INTO brick_action (brick, event, action) VALUES (1, 0, 'back');
             INSERT INTO play_start (page, brick) VALUES (1, 1);",
        )
        .expect("linked");

    replace_bricks(&mut connection, &bricks, &[], &mut |_, _| {}).expect("seed");

    for table in ["brick_link", "brick_action", "play_start"] {
        let left: i64 = connection
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .expect("a count");
        assert_eq!(left, 0, "{table}");
    }
}

#[test]
fn holds_one_preview_atlas_at_most_of_one_tile_at_least() {
    let board = TempBoard::new();
    let connection = board.migrated();
    let preview = "INSERT INTO board_preview (id, cx, cy, columns, rows, png) VALUES (1, 0, 0, 2, 2, x'89504e47')";

    connection.execute(preview, []).expect("a preview");

    assert!(refused(&connection, preview).contains("UNIQUE constraint failed: board_preview.id"));
    assert!(
        refused(
            &connection,
            "INSERT INTO board_preview (id, cx, cy, columns, rows, png) VALUES (0, 0, 0, 2, 2, x'00')"
        )
        .contains("id = 1")
    );
    connection
        .execute("DELETE FROM board_preview", [])
        .expect("delete");
    assert!(
        refused(
            &connection,
            "INSERT INTO board_preview (id, cx, cy, columns, rows, png) VALUES (1, 0, 0, 0, 1, x'00')"
        )
        .contains("columns > 0")
    );
}

#[test]
fn starts_on_a_new_file_migrated_with_an_empty_board_and_keeps_it_when_opened_again() {
    let board = TempBoard::new();
    let mut first = None;

    // On no file at all: the server makes it and migrates it itself
    serve_new_file(&board, async |app| {
        let body = describe(&app).await;
        assert_eq!(body["count"], json!(0));
        assert_eq!(body["title"], json!("My notebook"));
        assert_eq!(body["chunks"], json!([]));
        first = body["version"].as_i64();
    });

    // Opened again: migrated already, its board kept
    serve(&board, async |app| {
        assert_eq!(describe(&app).await["version"].as_i64(), first);
    });

    let applied: Vec<String> = board
        .connect()
        .prepare("SELECT name FROM schema_migrations ORDER BY version")
        .expect("prepare")
        .query_map([], |row| row.get(0))
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("names");
    let expected: Vec<&str> = MIGRATIONS.iter().map(|migration| migration.0).collect();
    assert_eq!(applied, expected);
}

#[test]
fn refuses_to_start_on_a_file_whose_applied_migration_was_edited() {
    let board = TempBoard::new();
    let connection = board.migrated();
    connection
        .execute("UPDATE schema_migrations SET checksum = 'edited'", [])
        .expect("edited");
    drop(connection);

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .expect("runtime");
    let opened = runtime.block_on(async { App::open(&board.path).map(|_| ()) });
    drop(runtime);

    let message = opened.expect_err("refused").to_string();
    assert!(message.contains("was edited"), "{message}");
}

// The whiteboard alone (docs/specs/whiteboard-1-0.md, acceptance criterion 4): a new file's pages
// hold no note's text, ink, diagram type nor settings, and its bricks and arrows no role
#[test]
fn makes_a_new_file_whose_pages_bricks_and_arrows_are_the_whiteboards_alone() {
    let board = TempBoard::new();
    let connection = board.migrated();
    let columns = |table: &str| -> Vec<String> {
        connection
            .prepare(&format!("SELECT name FROM pragma_table_info('{table}')"))
            .expect("prepare")
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("columns")
    };

    for (table, gone) in [
        (
            "page",
            &["body", "revision", "ink", "diagram", "settings"][..],
        ),
        ("brick", &["role"][..]),
        ("arrow", &["role"][..]),
        ("brick_change", &["role"][..]),
        ("arrow_change", &["role"][..]),
    ] {
        let found = columns(table);
        assert!(!found.is_empty(), "{table}");

        for column in gone {
            assert!(!found.iter().any(|name| name == column), "{table}.{column}");
        }
    }
}

// A file made by a version with notes or database pages has applied migrations this one no longer
// has: it is refused, untouched (docs/specs/whiteboard-1-0.md, Open questions)
#[test]
fn refuses_to_start_on_a_file_that_applied_a_migration_no_longer_here() {
    let board = TempBoard::new();
    let connection = board.migrated();
    connection
        .execute(
            "INSERT INTO schema_migrations (version, name, checksum)
             VALUES (20270102000000, '20270102000000_notes.sql', 'notes')",
            [],
        )
        .expect("an old migration");
    drop(connection);

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .expect("runtime");
    let opened = runtime.block_on(async { App::open(&board.path).map(|_| ()) });
    drop(runtime);

    let message = opened.expect_err("refused").to_string();
    assert!(
        message.contains("The applied migration 20270102000000_notes.sql is missing."),
        "{message}"
    );
}

#[test]
fn rebuilds_the_brick_table_for_the_note_keeping_its_rows_index_and_ids() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // The board as it was before the note: three bricks, the last deleted
    let before = migrations_before("20261213000000_note_hand_sized.sql");
    migrate_with(&mut connection, before).expect("migrated before the note");
    for (x, shape) in [(0, 0), (100, 1), (200, 0)] {
        connection
            .execute(
                "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, cell_x, cell_y)
                 VALUES (?1, 0, 40, 40, 0, 1, 0, 'Avant', 1, ?2, 0, 0)",
                [x, shape],
            )
            .expect("a brick");
    }
    connection
        .execute("DELETE FROM brick WHERE id = 3", [])
        .expect("deleted");

    migrate(&mut connection).expect("migrated");

    let rows: Vec<(i64, i64, i64, String)> = connection
        .prepare("SELECT id, shape, hand_sized, text FROM brick ORDER BY id")
        .expect("prepare")
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows");
    assert_eq!(
        rows,
        [(1, 0, 0, "Avant".to_owned()), (2, 1, 0, "Avant".to_owned())]
    );
    let index: i64 = connection
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'brick_cell_idx' AND tbl_name = 'brick'",
            [],
            |row| row.get(0),
        )
        .expect("index");
    assert_eq!(index, 1);

    // A note is accepted, and the deleted brick's id is not given again
    let id: i64 = connection
        .query_row(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, cell_x, cell_y)
             VALUES (0, 0, 200, 200, 4, 0, 0, '', 2, 2, 1, 0, 0) RETURNING id",
            [],
            |row| row.get(0),
        )
        .expect("a note");
    assert_eq!(id, 4);
}

#[test]
fn gives_the_arrows_there_an_empty_label_at_the_middle_and_keeps_a_label_within_its_limits() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // The board as it was before the labels: one arrow, and its change logged
    let before = migrations_before("20261214000000_arrow_text.sql");
    migrate_with(&mut connection, before).expect("migrated before the labels");
    const ARROW: &str = "INSERT INTO arrow (start_side, start_at, start_x, start_y, end_side, end_at, end_x, end_y, width, dashed, heads)
         VALUES (1, 0.5, 0, 0, 3, 0.5, 300, 0, 1, 0, 2)";
    connection.execute(ARROW, []).expect("an arrow");
    connection
        .execute(
            "INSERT INTO arrow_change (seq, arrow_id, op, width) VALUES (1, 1, 0, 1)",
            [],
        )
        .expect("a change");

    migrate(&mut connection).expect("migrated");

    let label: (String, i64, f64) = connection
        .query_row(
            "SELECT text, text_size, label_at FROM arrow WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("the arrow");
    assert_eq!(label, (String::new(), 1, 0.5));
    let logged: Option<String> = connection
        .query_row("SELECT text FROM arrow_change WHERE seq = 1", [], |row| {
            row.get(0)
        })
        .expect("the change");
    assert_eq!(logged, None);

    // A label within its limits is kept; past them, refused
    connection
        .execute(
            "UPDATE arrow SET text = 'HTTPS', text_size = 3, label_at = 1 WHERE id = 1",
            [],
        )
        .expect("a label");
    for sql in [
        "UPDATE arrow SET text_size = 4 WHERE id = 1",
        "UPDATE arrow SET label_at = 1.5 WHERE id = 1",
        "UPDATE arrow SET label_at = -0.1 WHERE id = 1",
        "UPDATE arrow SET text = printf('%.5001c', 'a') WHERE id = 1",
    ] {
        assert!(refused(&connection, sql).contains("CHECK"), "{sql}");
    }
}

#[test]
fn rebuilds_the_brick_table_for_the_diamond_every_brick_and_arrow_there_in_ink() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // The board as it was before the colours: two bricks, a note sized by hand and a rectangle
    // deleted, one arrow, and a brick's change logged
    let before = migrations_before("20261215000000_diamond_and_colours.sql");
    migrate_with(&mut connection, before).expect("migrated before the colours");
    for (x, shape, hand_sized) in [(0, 2, 1), (100, 0, 0)] {
        connection
            .execute(
                "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, cell_x, cell_y)
                 VALUES (?1, 0, 40, 40, 4, 0, 0, 'Avant', 1, ?2, ?3, 0, 0)",
                [x, shape, hand_sized],
            )
            .expect("a brick");
    }
    connection
        .execute("DELETE FROM brick WHERE id = 2", [])
        .expect("deleted");
    connection
        .execute(
            "INSERT INTO arrow (start_side, start_at, start_x, start_y, end_side, end_at, end_x, end_y, width, dashed, heads)
             VALUES (1, 0.5, 0, 0, 3, 0.5, 300, 0, 1, 0, 2)",
            [],
        )
        .expect("an arrow");
    connection
        .execute(
            "INSERT INTO brick_change (seq, brick_id, op, x) VALUES (1, 1, 0, 0)",
            [],
        )
        .expect("a change");

    migrate(&mut connection).expect("migrated");

    let rows: Vec<(i64, i64, i64, i64)> = connection
        .prepare("SELECT id, shape, hand_sized, color FROM brick ORDER BY id")
        .expect("prepare")
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows");
    assert_eq!(rows, [(1, 2, 1, 0)]);
    let arrow: i64 = connection
        .query_row("SELECT color FROM arrow WHERE id = 1", [], |row| row.get(0))
        .expect("the arrow");
    assert_eq!(arrow, 0);
    let logged: Option<i64> = connection
        .query_row("SELECT color FROM brick_change WHERE seq = 1", [], |row| {
            row.get(0)
        })
        .expect("the change");
    assert_eq!(logged, None);
    let index: i64 = connection
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'brick_cell_idx' AND tbl_name = 'brick'",
            [],
            |row| row.get(0),
        )
        .expect("index");
    assert_eq!(index, 1);

    // A red diamond is accepted, and the deleted brick's id is not given again
    let id: i64 = connection
        .query_row(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, color, cell_x, cell_y)
             VALUES (0, 0, 200, 120, 6, 2, 0, 'OK?', 1, 3, 6, 0, 0) RETURNING id",
            [],
            |row| row.get(0),
        )
        .expect("a diamond");
    assert_eq!(id, 3);
    assert!(refused(&connection, "UPDATE arrow SET color = 255 WHERE id = 1").contains("CHECK"));
}

#[test]
fn rebuilds_the_brick_table_for_the_free_text_every_brick_there_centred() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // The board as it was before the free text: a red diamond, a rectangle deleted, a change logged
    let before = migrations_before("20261216000000_free_text.sql");
    migrate_with(&mut connection, before).expect("migrated before the free text");
    for (x, shape, color) in [(0, 3, 6), (100, 0, 0)] {
        connection
            .execute(
                "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, color, cell_x, cell_y)
                 VALUES (?1, 0, 200, 120, 4, 1, 0, 'Avant', 3, ?2, 0, ?3, 0, 0)",
                [x, shape, color],
            )
            .expect("a brick");
    }
    connection
        .execute("DELETE FROM brick WHERE id = 2", [])
        .expect("deleted");
    connection
        .execute(
            "INSERT INTO brick_change (seq, brick_id, op, x) VALUES (1, 1, 0, 0)",
            [],
        )
        .expect("a change");

    migrate(&mut connection).expect("migrated");

    let rows: Vec<(i64, i64, i64, i64, i64)> = connection
        .prepare("SELECT id, shape, color, text_size, align FROM brick ORDER BY id")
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
        .expect("rows");
    assert_eq!(rows, [(1, 3, 6, 3, 0)]);
    let logged: Option<i64> = connection
        .query_row("SELECT align FROM brick_change WHERE seq = 1", [], |row| {
            row.get(0)
        })
        .expect("the change");
    assert_eq!(logged, None);
    let index: i64 = connection
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'brick_cell_idx' AND tbl_name = 'brick'",
            [],
            |row| row.get(0),
        )
        .expect("index");
    assert_eq!(index, 1);

    // A free text of one line in Display, 16 units high, is accepted, and the deleted brick's id
    // is not given again
    let id: i64 = connection
        .query_row(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, align, cell_x, cell_y)
             VALUES (0, 0, 300, 16, 0, 0, 0, 'Title', 7, 4, 1, 0, 0) RETURNING id",
            [],
            |row| row.get(0),
        )
        .expect("a free text");
    assert_eq!(id, 3);
}

#[test]
fn rebuilds_the_brick_table_for_the_frames_every_brick_kept() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // The board as it was before the frames: a free text aligned right, a box deleted
    let before = migrations_before("20261217000000_frames.sql");
    migrate_with(&mut connection, before).expect("migrated before the frames");
    for (x, shape, align) in [(0, 4, 2), (100, 0, 0)] {
        connection
            .execute(
                "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, align, color, cell_x, cell_y)
                 VALUES (?1, 0, 200, 40, 0, 0, 0, 'Avant', 6, ?2, ?3, 5, 0, 0)",
                [x, shape, align],
            )
            .expect("a brick");
    }
    connection
        .execute("DELETE FROM brick WHERE id = 2", [])
        .expect("deleted");

    migrate(&mut connection).expect("migrated");

    let rows: Vec<(i64, i64, i64, i64, i64, String)> = connection
        .prepare("SELECT id, shape, align, color, text_size, text FROM brick ORDER BY id")
        .expect("prepare")
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
            ))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows");
    assert_eq!(rows, [(1, 4, 2, 5, 6, "Avant".to_string())]);
    let index: i64 = connection
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'brick_cell_idx' AND tbl_name = 'brick'",
            [],
            |row| row.get(0),
        )
        .expect("index");
    assert_eq!(index, 1);

    // A frame is accepted, and the deleted brick's id is not given again
    let id: i64 = connection
        .query_row(
            "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, cell_x, cell_y)
             VALUES (0, 0, 800, 600, 0, 1, 0, 'Services', 1, 5, 0, 0) RETURNING id",
            [],
            |row| row.get(0),
        )
        .expect("a frame");
    assert_eq!(id, 3);
}

#[test]
fn numbers_the_bricks_in_the_order_they_were_drawn_every_other_order_from_2_to_the_20() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // Bricks before the stacking order, drawn chunk by chunk (by row, then column), then by id:
    // id 1 in chunk (1, 0), id 2 in chunk (-1, 0), id 3 in chunk (0, -1), id 4 in chunk (0, 0)
    let before = migrations_before("20261220000000_stacking_order.sql");
    migrate_with(&mut connection, before).expect("migrated before the stacking order");
    for (x, y, cell_x, cell_y) in [
        (33_000, 0, 16, 0),
        (-100, 0, -1, 0),
        (0, -100, 0, -1),
        (5_000, 0, 2, 0),
    ] {
        connection
            .execute(
                "INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, cell_x, cell_y)
                 VALUES (?1, ?2, 100, 40, 0, 1, 0, '', 1, 0, ?3, ?4)",
                [x, y, cell_x, cell_y],
            )
            .expect("a brick");
    }

    migrate(&mut connection).expect("migrated");

    let orders: Vec<(i64, i64)> = connection
        .prepare("SELECT id, ord FROM brick ORDER BY ord")
        .expect("prepare")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("rows");
    let start = 1 << 20;
    assert_eq!(
        orders,
        [(3, start), (2, start + 2), (4, start + 4), (1, start + 6)]
    );
    assert!(
        refused(&connection, "UPDATE brick SET ord = 4194304 WHERE id = 1").contains("CHECK"),
        "an order past 2^22 - 1"
    );
}

#[test]
fn turns_the_heads_bits_into_arrow_heads_on_elbows_and_keeps_heads_and_routes_within_limits() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    // The board as it was before the heads' kinds: arrows with each of the four head bits, and a
    // change logged with a head at the end, one deleted
    let before = migrations_before("20261218000000_arrow_heads_curves.sql");
    migrate_with(&mut connection, before).expect("migrated before the heads' kinds");
    for heads in 0..4 {
        connection
            .execute(
                "INSERT INTO arrow (start_side, start_at, start_x, start_y, end_side, end_at, end_x, end_y, width, dashed, heads)
                 VALUES (1, 0.5, 0, 0, 3, 0.5, 300, 0, 1, 0, ?1)",
                [heads],
            )
            .expect("an arrow");
    }
    connection
        .execute(
            "INSERT INTO arrow_change (seq, arrow_id, op, width, heads) VALUES (1, 1, 0, 1, 2), (2, 2, 1, NULL, NULL)",
            [],
        )
        .expect("the changes");

    migrate(&mut connection).expect("migrated");

    let mut statement = connection
        .prepare("SELECT start_head, end_head, route FROM arrow ORDER BY id")
        .expect("a statement");
    let arrows: Vec<(i64, i64, i64)> = statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("the arrows")
        .collect::<Result<_, _>>()
        .expect("read");
    assert_eq!(arrows, [(0, 0, 0), (1, 0, 0), (0, 1, 0), (1, 1, 0)]);
    let logged: Vec<(Option<i64>, Option<i64>, Option<i64>)> = connection
        .prepare("SELECT start_head, end_head, route FROM arrow_change ORDER BY seq")
        .expect("a statement")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("the changes")
        .collect::<Result<_, _>>()
        .expect("read");
    assert_eq!(logged, [(Some(0), Some(1), Some(0)), (None, None, None)]);

    // A head and a route within their limits are kept; past them, refused
    connection
        .execute(
            "UPDATE arrow SET start_head = 13, end_head = 9, route = 2 WHERE id = 1",
            [],
        )
        .expect("heads and a route");
    for sql in [
        "UPDATE arrow SET start_head = 14 WHERE id = 1",
        "UPDATE arrow SET end_head = -1 WHERE id = 1",
        "UPDATE arrow SET route = 3 WHERE id = 1",
    ] {
        assert!(refused(&connection, sql).contains("CHECK"), "{sql}");
    }
}
