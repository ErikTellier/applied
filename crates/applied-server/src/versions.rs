// The project's versions (docs/specs/variables-and-prefabs.md, step 6, items 39 to 42): a version is
// a copy of the project's SQLite file, made by SQLite's backup API while the project is in use, in
// the folder beside the file (`<project>.versions/`, not in it: the project's file is the one copied
// to another PC, and it would grow by its whole size at each version). The project lists them
// (`project_version`: name, day, size, who saved it).
//
// A version is looked at read only on an address of its own: the same server opens its file as a
// second App, kept open while it is looked at, and answers its reads under
// `/v1/versions/{id}/view/…`; every write there is refused. Going back first saves today's state as
// a version, so nothing is lost, then copies the version's tables over the project's in one
// transaction; the board's version moves on, so every open page loads again.
//
// A project written by an older app is saved as a version before it is brought up to date
// (docs/specs/releases.md), so an update loses nothing. A version's own file is never brought up to date: one
// of an older app is read through a copy of it (`<file>.view`).

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use axum::Router;
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use serde_json::{Value, json};

use crate::db::{DbError, migrate, next_board_version, open, to_migrate};
use crate::http::{App, lock};
use crate::trace::{mark, reading, writing};

/// The longest name a version may have, in characters.
pub const MAX_VERSION_NAME: usize = 100;

/// How many versions are kept open to be looked at at once: the one shown and the one before.
pub const KEPT_OPEN: usize = 2;

/// Who saved a version: a person from the project's menu, or an agent (save_version).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SavedBy {
    Person,
    Agent,
}

impl SavedBy {
    fn word(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Agent => "agent",
        }
    }
}

/// Refused
///
/// Usage:  a request about versions refused, with its status and its words.
#[derive(Debug)]
pub struct Refused {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for Refused {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for Refused {}

fn refused(status: u16, message: impl Into<String>) -> DbError {
    Box::new(Refused {
        status,
        message: message.into(),
    })
}

/// folder_of
///
/// Args:    project: the project's file
/// Returns: the folder its versions are kept in, beside it: the file's name and `.versions`
pub fn folder_of(project: &Path) -> PathBuf {
    let mut name = project.file_name().unwrap_or_default().to_os_string();
    name.push(".versions");
    project.with_file_name(name)
}

/// version_name
///
/// Args:    given: the name the person or the agent gave
/// Returns: it trimmed; refused when empty or longer than MAX_VERSION_NAME
pub fn version_name(given: &str) -> Result<String, DbError> {
    let name = given.trim();

    if name.is_empty() {
        return Err(refused(400, "name: a version needs a name"));
    }

    if name.chars().count() > MAX_VERSION_NAME {
        return Err(refused(
            400,
            format!("name: longer than {MAX_VERSION_NAME} characters"),
        ));
    }

    Ok(name.to_owned())
}

/// copy_project
///
/// Args:    project: the project's file; source: a connection to it (its own, for a save in the
///          background; the writer, held, when going back)
/// Returns: the copy's file name in the versions' folder and its size in bytes
/// Purpose: the backup is made in one step, so it reads one snapshot of the project (a step at a
///          time would start again at each write of another connection, and might never end
///          while a page saves); in WAL the project's writes go on meanwhile. It is written under
///          another name, then renamed, so a copy half made is never listed
pub fn copy_project(project: &Path, source: &Connection) -> Result<(String, u64), DbError> {
    let mut step = mark("version save");
    let folder = folder_of(project);
    std::fs::create_dir_all(&folder)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis());
    let mut file = format!("version-{stamp}.sqlite");
    let mut extra = 1;

    while folder.join(&file).exists() {
        file = format!("version-{stamp}-{extra}.sqlite");
        extra += 1;
    }

    let part = folder.join(format!("{file}.part"));
    {
        let mut copy = Connection::open(&part)?;
        let backup = rusqlite::backup::Backup::new(source, &mut copy)?;
        backup.step(-1)?;
    }
    let path = folder.join(&file);
    std::fs::rename(&part, &path)?;
    let size = std::fs::metadata(&path)?.len();
    step.count("bytes", size);

    Ok((file, size))
}

/// record
///
/// Args:    connection: the writer; name, file, size: the version's; by: who saved it
/// Returns: the version as the list gives it
pub fn record(
    connection: &Connection,
    name: &str,
    file: &str,
    size: u64,
    by: SavedBy,
) -> Result<Value, DbError> {
    let id: i64 = connection.query_row(
        "INSERT INTO project_version (name, file, size, by) VALUES (?1, ?2, ?3, ?4) RETURNING id",
        params![name, file, i64::try_from(size)?, by.word()],
        |row| row.get(0),
    )?;

    found(connection, id)?
        .map(|row| row.json())
        .ok_or_else(|| "The version just saved is missing.".into())
}

/// VersionRow
///
/// Usage:  a version as the project lists it.
pub struct VersionRow {
    pub id: i64,
    pub name: String,
    pub file: String,
    pub made: String,
    pub size: i64,
    pub by: String,
}

impl VersionRow {
    fn json(&self) -> Value {
        json!({
            "id": self.id,
            "name": self.name,
            "made": self.made,
            "size": self.size,
            "by": self.by,
        })
    }
}

const ROW_SQL: &str = "SELECT id, name, file, made, size, by FROM project_version";

fn row_of(row: &rusqlite::Row<'_>) -> rusqlite::Result<VersionRow> {
    Ok(VersionRow {
        id: row.get(0)?,
        name: row.get(1)?,
        file: row.get(2)?,
        made: row.get(3)?,
        size: row.get(4)?,
        by: row.get(5)?,
    })
}

/// found
///
/// Args:    connection; id: a version's
/// Returns: the version, None when the project has none of that id
pub fn found(connection: &Connection, id: i64) -> Result<Option<VersionRow>, DbError> {
    Ok(connection
        .query_row(&format!("{ROW_SQL} WHERE id = ?1"), [id], row_of)
        .optional()?)
}

/// list
///
/// Args:    connection
/// Returns: `{ versions }`, the latest first: each one's id, name, day (made, UTC), size and who
///          saved it
pub fn list(connection: &Connection) -> Result<Value, DbError> {
    let rows: Vec<Value> = connection
        .prepare(&format!("{ROW_SQL} ORDER BY id DESC"))?
        .query_map([], row_of)?
        .map(|row| row.map(|row| row.json()))
        .collect::<Result<_, _>>()?;

    Ok(json!({ "versions": rows }))
}

/// save
///
/// Args:    app: the project's; name: the version's (trimmed, checked); by: who asks
/// Returns: the version saved, as the list gives it
/// Purpose: the copy is read on a connection of its own, so the writer is taken only for the row
///          that lists it: the pages' saves go on while a large project is copied
pub fn save(app: &App, name: &str, by: SavedBy) -> Result<Value, DbError> {
    let name = version_name(name)?;
    let source = open(&app.path)?;
    let (file, size) = copy_project(&app.path, &source)?;
    drop(source);
    let writer = writing(&app.writer)?;

    record(&writer, &name, &file, size, by)
}

/// keep_before_update
///
/// Args:    project: the project's file; connection: open on it, its migrations not applied yet
/// Returns: the copy's file name and size when the project is an older app's, to be listed once its
///          tables are up to date (`list_update`); None for one up to date, or new
pub fn keep_before_update(
    project: &Path,
    connection: &Connection,
) -> Result<Option<(String, u64)>, DbError> {
    if !to_migrate(connection)? {
        return Ok(None);
    }

    copy_project(project, connection)
        .map(Some)
        .map_err(|error| {
            format!("No copy of the project could be kept before its update, so it was left as it was: {error}")
                .into()
        })
}

/// list_update
///
/// Args:    connection: the writer, up to date; kept: keep_before_update's
/// Returns: the version listed, named after the app that brought the project up to date
pub fn list_update(connection: &Connection, kept: &(String, u64)) -> Result<Value, DbError> {
    let name = format!("Before the update to {}", env!("CARGO_PKG_VERSION"));

    record(connection, &name, &kept.0, kept.1, SavedBy::Person)
}

// The file a version is read through: its own, or for an older app's a copy of it, which may be
// brought up to date while the version stays as it was saved
fn readable(path: &Path) -> Result<PathBuf, DbError> {
    let older = to_migrate(&Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?)?;

    if !older {
        return Ok(path.to_path_buf());
    }

    let view = view_of(path);

    if !view.exists() {
        let part = view.with_extension("part");
        std::fs::copy(path, &part)?;
        std::fs::rename(&part, &view)?;
    }

    Ok(view)
}

fn view_of(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".view");
    PathBuf::from(name)
}

/// delete
///
/// Args:    app; id: a version's
/// Returns: once it is off the list and its file gone; refused (404) when there is none
pub fn delete(app: &App, id: i64) -> Result<Value, DbError> {
    let row = {
        let writer = writing(&app.writer)?;
        let Some(row) = found(&writer, id)? else {
            return Err(refused(404, "No such version."));
        };
        writer.execute("DELETE FROM project_version WHERE id = ?1", [id])?;
        row
    };
    app.versions.close(id);
    let path = folder_of(&app.path).join(&row.file);
    remove_file(&path);
    remove_file(&view_of(&path));

    Ok(json!({ "deleted": id }))
}

// A version's file removed, with its WAL files: tried again a few times, as a version just looked
// at is let go by its baker once its bake under way ends (Windows does not remove a file still open)
fn remove_file(path: &Path) {
    for suffix in ["", "-wal", "-shm"] {
        let mut name = path.as_os_str().to_os_string();
        name.push(suffix);
        let one = PathBuf::from(name);

        for _ in 0..20 {
            if !one.exists() || std::fs::remove_file(&one).is_ok() {
                break;
            }

            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    }
}

/// go_back
///
/// Args:    app; id: a version's
/// Returns: `{ saved }`: the version that holds today's state, saved first; refused (404) when
///          there is no such version or its file is gone
/// Purpose: the writer is held from the copy of today's state to the end, so no page's save falls
///          between them and is lost; the open pages load again, the board's version having moved
pub fn go_back(app: &App, id: i64) -> Result<Value, DbError> {
    let Some(row) = found(&*reading(&app.reader)?, id)? else {
        return Err(refused(404, "No such version."));
    };
    let path = folder_of(&app.path).join(&row.file);

    if !path.exists() {
        return Err(refused(404, "This version’s file is missing."));
    }

    // Let go while it is copied, then given today's tables, so its own bakes never race the copy
    app.versions.close(id);
    let path = readable(&path)?;
    {
        let mut version = open(&path)?;
        migrate(&mut version)?;
    }

    let saved = {
        let writer = writing(&app.writer)?;
        let (file, size) = copy_project(&app.path, &writer)?;
        let saved = record(
            &writer,
            &format!("Before going back to “{}”", row.name),
            &file,
            size,
            SavedBy::Person,
        )?;
        copy_over(&writer, &path)?;
        saved
    };
    app.forget_board();
    app.baker.changed();
    app.baker.page_painted();

    Ok(json!({ "saved": saved }))
}

// The tables of the project that a version does not replace: the list of versions (the project's,
// not the copy's of then), the migrations applied, and meta, merged apart: its counters
// (board_version, the `_seq`s and the `_rev`s) never go back, so an id, a revision or a version
// handed out after the version was saved is never handed out again (the pages keep assets by
// revision, the prefabs' pictures too)
const KEPT_TABLES: [&str; 3] = ["project_version", "schema_migrations", "meta"];

/// copy_over
///
/// Args:    connection: the project's writer, held; version: a version's file, migrated
/// Returns: once every table of the project holds what the version's holds, in one transaction,
///          the board's version moved on
pub fn copy_over(connection: &Connection, version: &Path) -> Result<(), DbError> {
    connection.execute(
        "ATTACH DATABASE ?1 AS kept",
        [version.to_string_lossy().as_ref()],
    )?;
    let copied = copy_tables(connection);
    let detached = connection.execute_batch("DETACH DATABASE kept");
    copied?;
    detached?;

    Ok(())
}

fn copy_tables(connection: &Connection) -> Result<(), DbError> {
    let transaction = crate::db::nested(connection)?;
    // The keys between tables checked once every table is copied, not table by table
    transaction.execute_batch("PRAGMA defer_foreign_keys = ON")?;
    let names = |schema: &str| -> Result<Vec<String>, DbError> {
        Ok(transaction
            .prepare(&format!(
                "SELECT name FROM {schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ))?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?)
    };
    let columns = |schema: &str, table: &str| -> Result<Vec<String>, DbError> {
        Ok(transaction
            .prepare("SELECT name FROM pragma_table_info(?1, ?2)")?
            .query_map([table, schema], |row| row.get(0))?
            .collect::<Result<_, _>>()?)
    };
    let theirs = names("kept")?;
    let tables: Vec<String> = names("main")?
        .into_iter()
        .filter(|table| !KEPT_TABLES.contains(&table.as_str()))
        .collect();

    // Every row taken out first, then put back: a trigger that deletes with a page finds nothing
    // left to delete once the version's rows are in
    for table in &tables {
        transaction.execute(&format!("DELETE FROM main.\"{table}\""), [])?;
    }

    for table in tables.iter().filter(|table| theirs.contains(table)) {
        let kept = columns("kept", table)?;
        let shared: Vec<String> = columns("main", table)?
            .into_iter()
            .filter(|column| kept.contains(column))
            .map(|column| format!("\"{column}\""))
            .collect();

        if shared.is_empty() {
            continue;
        }

        let list = shared.join(", ");
        transaction.execute(
            &format!("INSERT INTO main.\"{table}\" ({list}) SELECT {list} FROM kept.\"{table}\""),
            [],
        )?;
    }

    // The settings of meta are the version's; its counters, the larger of the two, and the
    // revisions one more, as what they number is not what it was
    transaction.execute_batch(
        "UPDATE main.meta SET value = max(value, (SELECT value FROM kept.meta WHERE key = main.meta.key))
           WHERE (key = 'board_version' OR key LIKE '%\\_seq' ESCAPE '\\' OR key LIKE '%\\_rev' ESCAPE '\\')
             AND key IN (SELECT key FROM kept.meta);
         UPDATE main.meta SET value = value + 1 WHERE key LIKE '%\\_rev' ESCAPE '\\';
         INSERT INTO main.meta (key, value)
           SELECT key, value FROM kept.meta
           WHERE NOT (key = 'board_version' OR key LIKE '%\\_seq' ESCAPE '\\' OR key LIKE '%\\_rev' ESCAPE '\\')
           ON CONFLICT (key) DO UPDATE SET value = excluded.value;",
    )?;

    let version = next_board_version(&transaction)?;
    transaction.execute("UPDATE main.board SET version = ?1", [version])?;
    transaction.commit()
}

/// Opened
///
/// Usage:  the versions open to be looked at, each a second App on its file (read only through
/// its routes), the last looked at last; KEPT_OPEN at most, the oldest let go.
#[derive(Default)]
pub struct Opened {
    open: Mutex<Vec<(i64, Arc<App>, Router)>>,
}

impl Opened {
    /// view
    ///
    /// Args:    project: the project's App; id: a version's
    /// Returns: the routes that read it, the version opened when it was not; refused (404) when
    ///          there is no such version or its file is gone
    pub fn view(&self, project: &App, id: i64) -> Result<Router, DbError> {
        {
            let mut open = lock(&self.open)?;

            if let Some(at) = open.iter().position(|(one, _, _)| *one == id) {
                let entry = open.remove(at);
                let router = entry.2.clone();
                open.push(entry);
                return Ok(router);
            }
        }

        let Some(row) = found(&*reading(&project.reader)?, id)? else {
            return Err(refused(404, "No such version."));
        };
        let path = folder_of(&project.path).join(&row.file);

        if !path.exists() {
            return Err(refused(404, "This version’s file is missing."));
        }

        let app = App::open_with(&readable(&path)?, None)?;
        let router = crate::http::version_router(app.clone());
        let mut open = lock(&self.open)?;
        open.retain(|(one, _, _)| *one != id);
        open.push((id, app, router.clone()));

        let over = open.len().saturating_sub(KEPT_OPEN);
        open.drain(..over);

        Ok(router)
    }

    /// close
    ///
    /// Args:    id: a version's
    /// Returns: once it is no longer kept open (its baker lets go of its file after the bake under
    ///          way)
    pub fn close(&self, id: i64) {
        if let Ok(mut open) = self.open.lock() {
            open.retain(|(one, _, _)| *one != id);
        }
    }
}
