// The SQLite file of a board (docs/specs/tauri-rust-sqlite.md, Key functionality 4): opened with
// the same settings everywhere (WAL, so the bakes read while a batch writes; a wait on a lock
// rather than an error), and migrated at the start. The migrations are the SQL files of
// migrations/, built into the binary; schema_migrations records each one applied with its
// checksum, so an applied file edited or missing, or a new one older than the last applied, stops
// the start, as apps/api's migrations did.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};

/// The migrations, in their order: their file name and their SQL.
pub const MIGRATIONS: &[(&str, &str)] = &[
    (
        "20261210000000_create_board.sql",
        include_str!("../migrations/20261210000000_create_board.sql"),
    ),
    (
        "20261211000000_english_default_title.sql",
        include_str!("../migrations/20261211000000_english_default_title.sql"),
    ),
    (
        "20261212000000_brick_shape.sql",
        include_str!("../migrations/20261212000000_brick_shape.sql"),
    ),
    (
        "20261213000000_note_hand_sized.sql",
        include_str!("../migrations/20261213000000_note_hand_sized.sql"),
    ),
    (
        "20261214000000_arrow_text.sql",
        include_str!("../migrations/20261214000000_arrow_text.sql"),
    ),
    (
        "20261215000000_diamond_and_colours.sql",
        include_str!("../migrations/20261215000000_diamond_and_colours.sql"),
    ),
    (
        "20261216000000_free_text.sql",
        include_str!("../migrations/20261216000000_free_text.sql"),
    ),
    (
        "20261217000000_frames.sql",
        include_str!("../migrations/20261217000000_frames.sql"),
    ),
    (
        "20261218000000_arrow_heads_curves.sql",
        include_str!("../migrations/20261218000000_arrow_heads_curves.sql"),
    ),
    (
        "20261219000000_strokes.sql",
        include_str!("../migrations/20261219000000_strokes.sql"),
    ),
    (
        "20261220000000_stacking_order.sql",
        include_str!("../migrations/20261220000000_stacking_order.sql"),
    ),
    (
        "20261221000000_groups.sql",
        include_str!("../migrations/20261221000000_groups.sql"),
    ),
    (
        "20261222000000_rotation.sql",
        include_str!("../migrations/20261222000000_rotation.sql"),
    ),
    (
        "20261223000000_lock.sql",
        include_str!("../migrations/20261223000000_lock.sql"),
    ),
    (
        "20261224000000_images.sql",
        include_str!("../migrations/20261224000000_images.sql"),
    ),
    (
        "20261225000000_icons.sql",
        include_str!("../migrations/20261225000000_icons.sql"),
    ),
    (
        "20261226000000_insides.sql",
        include_str!("../migrations/20261226000000_insides.sql"),
    ),
    (
        "20261227000000_portals.sql",
        include_str!("../migrations/20261227000000_portals.sql"),
    ),
    (
        "20261228000000_layouts.sql",
        include_str!("../migrations/20261228000000_layouts.sql"),
    ),
    (
        "20261229000000_free_anchors.sql",
        include_str!("../migrations/20261229000000_free_anchors.sql"),
    ),
    (
        "20261230000000_looks.sql",
        include_str!("../migrations/20261230000000_looks.sql"),
    ),
    (
        "20261231000000_rich_text.sql",
        include_str!("../migrations/20261231000000_rich_text.sql"),
    ),
    (
        "20270101000000_notebook.sql",
        include_str!("../migrations/20270101000000_notebook.sql"),
    ),
    (
        "20270103000000_page_folded.sql",
        include_str!("../migrations/20270103000000_page_folded.sql"),
    ),
    (
        "20270105000000_agent_journal.sql",
        include_str!("../migrations/20270105000000_agent_journal.sql"),
    ),
    (
        "20270107000000_section_parent.sql",
        include_str!("../migrations/20270107000000_section_parent.sql"),
    ),
    (
        "20270109000000_page_cards.sql",
        include_str!("../migrations/20270109000000_page_cards.sql"),
    ),
    (
        "20270111000000_free_colours.sql",
        include_str!("../migrations/20270111000000_free_colours.sql"),
    ),
    (
        "20270112000000_free_border_width.sql",
        include_str!("../migrations/20270112000000_free_border_width.sql"),
    ),
    (
        "20270113000000_free_text_size.sql",
        include_str!("../migrations/20270113000000_free_text_size.sql"),
    ),
    (
        "20270114000000_pocs_storage.sql",
        include_str!("../migrations/20270114000000_pocs_storage.sql"),
    ),
    (
        "20270116000000_page_settings.sql",
        include_str!("../migrations/20270116000000_page_settings.sql"),
    ),
    (
        "20270118000000_stroke_colour.sql",
        include_str!("../migrations/20270118000000_stroke_colour.sql"),
    ),
    (
        "20270120000000_any_size.sql",
        include_str!("../migrations/20270120000000_any_size.sql"),
    ),
    (
        "20270122000000_containers.sql",
        include_str!("../migrations/20270122000000_containers.sql"),
    ),
    (
        "20270124000000_clip_content.sql",
        include_str!("../migrations/20270124000000_clip_content.sql"),
    ),
    (
        "20270126000000_layout_more.sql",
        include_str!("../migrations/20270126000000_layout_more.sql"),
    ),
    (
        "20270128000000_layers.sql",
        include_str!("../migrations/20270128000000_layers.sql"),
    ),
    (
        "20270130000000_style_more.sql",
        include_str!("../migrations/20270130000000_style_more.sql"),
    ),
    (
        "20270130100000_styled_frames.sql",
        include_str!("../migrations/20270130100000_styled_frames.sql"),
    ),
    (
        "20270202000000_variables.sql",
        include_str!("../migrations/20270202000000_variables.sql"),
    ),
    (
        "20270203000000_prefabs.sql",
        include_str!("../migrations/20270203000000_prefabs.sql"),
    ),
    (
        "20270204000000_brick_action.sql",
        include_str!("../migrations/20270204000000_brick_action.sql"),
    ),
    (
        "20270205000000_versions.sql",
        include_str!("../migrations/20270205000000_versions.sql"),
    ),
    (
        "20270206000000_remarks.sql",
        include_str!("../migrations/20270206000000_remarks.sql"),
    ),
    (
        "20270207000000_page_guides.sql",
        include_str!("../migrations/20270207000000_page_guides.sql"),
    ),
    (
        "20270208000000_variables_pages.sql",
        include_str!("../migrations/20270208000000_variables_pages.sql"),
    ),
    (
        "20270214000000_prefab_gone.sql",
        include_str!("../migrations/20270214000000_prefab_gone.sql"),
    ),
    (
        "20270216000000_blocks.sql",
        include_str!("../migrations/20270216000000_blocks.sql"),
    ),
    (
        "20270217000000_calculations.sql",
        include_str!("../migrations/20270217000000_calculations.sql"),
    ),
    (
        "20270218000000_cases.sql",
        include_str!("../migrations/20270218000000_cases.sql"),
    ),
    (
        "20270220000000_box_titles.sql",
        include_str!("../migrations/20270220000000_box_titles.sql"),
    ),
    (
        "20270221000000_formulas_set.sql",
        include_str!("../migrations/20270221000000_formulas_set.sql"),
    ),
    (
        "20270222000000_text_formulas.sql",
        include_str!("../migrations/20270222000000_text_formulas.sql"),
    ),
    (
        "20270223000000_no_remarks.sql",
        include_str!("../migrations/20270223000000_no_remarks.sql"),
    ),
    (
        "20270224000000_lists.sql",
        include_str!("../migrations/20270224000000_lists.sql"),
    ),
    (
        "20270225000000_plot_views.sql",
        include_str!("../migrations/20270225000000_plot_views.sql"),
    ),
    (
        "20270226000000_exact_forms.sql",
        include_str!("../migrations/20270226000000_exact_forms.sql"),
    ),
    (
        "20270227000000_database_pages.sql",
        include_str!("../migrations/20270227000000_database_pages.sql"),
    ),
    (
        "20270228000000_database_sizes.sql",
        include_str!("../migrations/20270228000000_database_sizes.sql"),
    ),
    (
        "20270301000000_database_behaviour.sql",
        include_str!("../migrations/20270301000000_database_behaviour.sql"),
    ),
    (
        "20270302000000_grids.sql",
        include_str!("../migrations/20270302000000_grids.sql"),
    ),
    (
        "20270303000000_remark_pins.sql",
        include_str!("../migrations/20270303000000_remark_pins.sql"),
    ),
    (
        "20270304000000_text_checkboxes.sql",
        include_str!("../migrations/20270304000000_text_checkboxes.sql"),
    ),
];

// How long a statement waits for another connection's lock, in ms: a seed of a million bricks
// holds the write lock some seconds
const BUSY_TIMEOUT_MS: u32 = 60_000;

// The statements a connection keeps prepared: a batch on a board with prefabs uses some thirty for each
// brick, and the driver's default of 16 prepared most of them again at every one
const KEPT_STATEMENTS: usize = 128;

/// Nested
///
/// Usage:  a transaction that may run inside another: BEGIN on a connection outside any, a
/// savepoint inside one (an agent's step, docs/specs/mcp.md, runs the notebook's own writes
/// in its transaction). Rolled back when dropped uncommitted.
pub struct Nested<'a> {
    connection: &'a Connection,
    inner: bool,
    done: bool,
}

/// nested
///
/// Args:    connection
/// Returns: a transaction on it, nested in the one it is in, if one
pub fn nested(connection: &Connection) -> Result<Nested<'_>, DbError> {
    let inner = !connection.is_autocommit();
    connection.execute_batch(if inner {
        "SAVEPOINT nested"
    } else {
        "BEGIN DEFERRED"
    })?;

    Ok(Nested {
        connection,
        inner,
        done: false,
    })
}

impl Nested<'_> {
    /// commit
    ///
    /// Returns: once its writes are kept: committed, or released into the transaction it is in
    pub fn commit(mut self) -> Result<(), DbError> {
        self.done = true;
        self.connection.execute_batch(if self.inner {
            "RELEASE nested"
        } else {
            "COMMIT"
        })?;

        Ok(())
    }
}

impl std::ops::Deref for Nested<'_> {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        self.connection
    }
}

impl Drop for Nested<'_> {
    fn drop(&mut self) {
        if !self.done {
            let _ = self.connection.execute_batch(if self.inner {
                "ROLLBACK TO nested; RELEASE nested"
            } else {
                "ROLLBACK"
            });
        }
    }
}

/// DbError
///
/// Usage:  what went wrong with the database, said in words.
pub type DbError = Box<dyn std::error::Error + Send + Sync>;

/// open
///
/// Args:    path: the board's file, created when missing
/// Returns: a connection with the board's settings
pub fn open(path: &Path) -> Result<Connection, DbError> {
    // A board's first run: its folder made too
    if let Some(folder) = path
        .parent()
        .filter(|folder| !folder.as_os_str().is_empty())
    {
        std::fs::create_dir_all(folder)?;
    }

    let connection = Connection::open(path)?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.pragma_update(None, "synchronous", "NORMAL")?;
    connection.pragma_update(None, "busy_timeout", BUSY_TIMEOUT_MS)?;
    connection.pragma_update(None, "cache_size", -64_000)?;
    connection.set_prepared_statement_cache_capacity(KEPT_STATEMENTS);

    Ok(connection)
}

// The pages of the log past which it is copied into the file: SQLite's own measure
const LOG_PAGES: i64 = 1_000;

// The pages past which the writer copies it all the same, 64 MB: the baker is late, or its copies fail
const LOG_PAGES_LATE: i64 = 16_000;

/// leave_log
///
/// Args:    writer: the connection the requests write with
/// Returns: once it leaves the log to `settle_log`
/// Purpose: SQLite copies the log into the file at the end of the write that brings it to 1 000 pages, and
///          that write waits for the disk twice: 7 to 40 ms and more on a busy one, the writer held, for a
///          write of 0.3 ms. A request or a bake paid it, and all that waited behind
pub fn leave_log(writer: &Connection) -> Result<(), DbError> {
    writer.pragma_update(None, "wal_autocheckpoint", LOG_PAGES_LATE)?;

    Ok(())
}

/// settle_log
///
/// Args:    connection: any but the writer's, outside a transaction
/// Returns: whether the log was copied into the file: only once it holds LOG_PAGES not copied yet
/// Purpose: done by the baker after its bakes. Neither a write nor a read waits for it (SQLite's PASSIVE), and
///          what the log holds is as safe there as in the file if the server is killed
pub fn settle_log(connection: &Connection) -> Result<bool, DbError> {
    // NOOP counts and copies nothing: the pages in the log, and those of them in the file
    let (pages, copied): (i64, i64) =
        connection.query_row("PRAGMA wal_checkpoint(NOOP)", [], |row| {
            Ok((row.get(1)?, row.get(2)?))
        })?;

    if pages - copied < LOG_PAGES {
        return Ok(false);
    }

    connection.query_row("PRAGMA wal_checkpoint(PASSIVE)", [], |_| Ok(()))?;

    Ok(true)
}

/// migrate
///
/// Args:    connection: an open connection
/// Returns: once every migration is applied, and what they left to do in Rust done; an error when the
/// applied ones do not match the files
pub fn migrate(connection: &mut Connection) -> Result<(), DbError> {
    migrate_with(connection, MIGRATIONS)?;
    crate::database::fit_old_pages(connection)?;
    crate::text_links::keep_old_brackets(connection)
}

/// migrate_with
///
/// Args:    connection; migrations: name and SQL, in order
/// Returns: as migrate, for these migrations (the tests give their own)
pub fn migrate_with(
    connection: &mut Connection,
    migrations: &[(&str, &str)],
) -> Result<(), DbError> {
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
           version  INTEGER PRIMARY KEY,
           name     TEXT NOT NULL,
           checksum TEXT NOT NULL,
           applied  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         )",
    )?;
    let transaction =
        connection.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let applied: Vec<(i64, String, String)> = transaction
        .prepare("SELECT version, name, checksum FROM schema_migrations ORDER BY version")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    let mut checked = Vec::with_capacity(migrations.len());

    for (name, sql) in migrations {
        checked.push((version_of(name)?, *name, *sql, checksum(sql)));
    }

    for (version, name, sum) in &applied {
        match checked.iter().find(|migration| migration.0 == *version) {
            None => return Err(format!("The applied migration {name} is missing.").into()),
            Some(migration) if migration.3 != *sum => {
                return Err(format!("The applied migration {name} was edited.").into());
            }
            Some(_) => {}
        }
    }

    let last = applied.last().map_or(0, |migration| migration.0);

    for (version, name, sql, sum) in &checked {
        if applied.iter().any(|migration| migration.0 == *version) {
            continue;
        }

        if *version < last {
            return Err(format!("The migration {name} is older than the last applied.").into());
        }

        transaction.execute_batch(sql)?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, name, checksum) VALUES (?1, ?2, ?3)",
            params![version, name, sum],
        )?;
    }

    transaction.commit()?;

    Ok(())
}

/// to_migrate
///
/// Args:    connection: on a project's file, which may be read only
/// Returns: whether it was written by an older app and has migrations to come; false for a new file
pub fn to_migrate(connection: &Connection) -> Result<bool, DbError> {
    let known: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations')",
        [],
        |row| row.get(0),
    )?;

    if !known {
        return Ok(false);
    }

    let last: i64 = connection.query_row(
        "SELECT coalesce(max(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;
    let newest = MIGRATIONS
        .last()
        .map_or(Ok(0), |(name, _)| version_of(name))?;

    Ok(last > 0 && last < newest)
}

/// next_value
///
/// Args:    connection: in a write transaction; key: a counter of meta
/// Returns: the counter plus one, written
pub fn next_value(connection: &Connection, key: &str) -> Result<i64, DbError> {
    Ok(connection
        .prepare_cached("UPDATE meta SET value = value + 1 WHERE key = ?1 RETURNING value")?
        .query_row([key], |row| row.get(0))?)
}

/// next_board_version
///
/// Args:    connection: in the write transaction that writes the board
/// Returns: the board's next version: one more than its last, or for a file that never had a board
///          a number drawn at random, up to 2^31
/// Purpose: the page keeps what it reads under `/v1/board/{version}/…` for good (immutable), by its
///          address, which does not say the file. A file made again from scratch in place of another
///          would give the same versions from 1 on, and the page would show the old one's board. The
///          prefabs' pictures are kept the same way by the prefabs' revision, which starts there too
pub fn next_board_version(connection: &Connection) -> Result<i64, DbError> {
    let last: i64 = connection.query_row(
        "SELECT value FROM meta WHERE key = 'board_version'",
        [],
        |row| row.get(0),
    )?;

    if last == 0 {
        connection.execute(
            "UPDATE meta SET value = (SELECT random() & 2147483647)
             WHERE key IN ('board_version', 'prefab_rev')",
            [],
        )?;
    }

    next_value(connection, "board_version")
}

/// board_version
///
/// Args:    connection
/// Returns: the board's version, None when there is no board
pub fn board_version(connection: &Connection) -> Result<Option<i64>, DbError> {
    Ok(connection
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .optional()?)
}

// The version of a file name: its 14-digit timestamp
fn version_of(name: &str) -> Result<i64, DbError> {
    let digits = name
        .get(0..14)
        .filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()));

    match (digits, name.as_bytes().get(14), name.ends_with(".sql")) {
        (Some(digits), Some(b'_'), true) => Ok(digits.parse()?),
        _ => Err(format!("Not a migration's name: {name}").into()),
    }
}

fn checksum(sql: &str) -> String {
    Sha256::digest(sql.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // The pages of a file's log, and those copied into the file
    fn log_of(connection: &Connection) -> (i64, i64) {
        connection
            .query_row("PRAGMA wal_checkpoint(NOOP)", [], |row| {
                Ok((row.get(1)?, row.get(2)?))
            })
            .unwrap()
    }

    #[test]
    fn copies_the_log_from_another_connection_and_never_in_a_write() {
        let path = std::env::temp_dir().join(format!("applied-log-{}", std::process::id()));
        {
            let writer = open(&path).unwrap();
            leave_log(&writer).unwrap();
            let baker = open(&path).unwrap();
            writer
                .execute_batch("CREATE TABLE big (id INTEGER PRIMARY KEY, bytes BLOB)")
                .unwrap();
            let write = |id: i64| {
                writer
                    .execute("INSERT INTO big VALUES (?1, zeroblob(400000))", [id])
                    .unwrap();
            };
            write(0);
            assert!(!settle_log(&baker).unwrap(), "a short log is left");

            for id in 1..15 {
                write(id);
            }

            let (pages, copied) = log_of(&baker);
            assert!(pages > LOG_PAGES, "{pages}");
            assert_eq!(copied, 0, "a write copied the log");

            assert!(settle_log(&baker).unwrap());
            assert_eq!(log_of(&baker), (pages, pages));
            assert!(!settle_log(&baker).unwrap());
        }

        for end in ["", "-wal", "-shm"] {
            let mut file = path.clone().into_os_string();
            file.push(end);
            let _ = std::fs::remove_file(file);
        }
    }

    #[test]
    fn migrates_once_and_refuses_an_edited_migration() {
        let mut connection = Connection::open_in_memory().unwrap();
        let first = [("20260101000000_one.sql", "CREATE TABLE one (a INTEGER);")];
        migrate_with(&mut connection, &first).unwrap();
        migrate_with(&mut connection, &first).unwrap();
        let edited = [("20260101000000_one.sql", "CREATE TABLE one (b INTEGER);")];
        assert!(migrate_with(&mut connection, &edited).is_err());
        let older = [
            ("20250101000000_zero.sql", "SELECT 1;"),
            ("20260101000000_one.sql", "CREATE TABLE one (a INTEGER);"),
        ];
        assert!(migrate_with(&mut connection, &older).is_err());
        assert!(migrate_with(&mut connection, &[]).is_err());
    }

    #[test]
    fn applies_the_board_schema() {
        let mut connection = Connection::open_in_memory().unwrap();
        migrate(&mut connection).unwrap();
        assert_eq!(next_value(&connection, "change_seq").unwrap(), 1);
    }

    #[test]
    fn draws_a_new_files_first_version_then_counts() {
        let first = || {
            let mut connection = Connection::open_in_memory().unwrap();
            migrate(&mut connection).unwrap();
            let first = next_board_version(&connection).unwrap();
            assert!((1..=1 << 31).contains(&first), "{first}");
            assert_eq!(next_board_version(&connection).unwrap(), first + 1);
            let prefabs: i64 = connection
                .query_row(
                    "SELECT value FROM meta WHERE key = 'prefab_rev'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            (first, prefabs)
        };
        let (one, other) = (first(), first());

        assert_ne!(one.0, other.0);
        assert_ne!(one.1, other.1);
    }
}
