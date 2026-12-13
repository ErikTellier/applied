// The project a server holds (docs/specs/notebook.md, Key functionality 1, step 4): one file, its
// name (the board's title), and, in the desktop app, what the window asks of the app: a new
// project, another opened, one of the recent ones, a copy saved. The window reaches the app
// through HTTP only (docs/specs/tauri-rust-sqlite.md): the app gives the server a `Desktop`, and
// the routes below hand it the action, answered at once; the app shows its dialogs and, for
// another project, starts another server and reloads the window. A server without one (the
// development server, the tests, the bench) answers 404, and the front hides the commands.
// The search (use case 8) is here too: pages by title, bricks by text, in the whole project.
// The app's version and its update's state (docs/specs/releases.md) come with the project too, and
// the window asks for a check or for the update's install as it asks for a project.

use std::path::{Path, PathBuf};

use applied_contracts::brick::inside_at;
use applied_contracts::fold::{fold, fold_into};
use rusqlite::Connection;
use rusqlite::functions::FunctionFlags;
use serde_json::{Value, json};

use crate::agents::{AgentLink, AgentMode};
use crate::db::DbError;
use crate::diagram_rules::model::{read_enum, read_table};
use crate::diagrams::welcome_board;
use crate::store::{replace_bricks, write_title};

/// ProjectAction
///
/// Usage:  what the window asks the desktop app: a new project (where, asked by the app), another
/// opened, a recent one by its file, a copy of this one saved, a recent one taken off the list
/// (its file left as it is), a check for a newer version, the version downloaded installed (the
/// app then starts again).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectAction {
    New,
    Open,
    Recent(PathBuf),
    SaveCopy,
    Forget(PathBuf),
    CheckUpdates,
    InstallUpdate,
}

/// UpdateState
///
/// Usage:  where the desktop app's update stands (docs/specs/releases.md): not checked yet, being
/// checked, the latest already, a newer version being downloaded, one ready to install (its notes),
/// or the check failed (offline, the releases unreachable).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum UpdateState {
    #[default]
    Unknown,
    Checking,
    Current,
    Downloading {
        version: String,
    },
    Ready {
        version: String,
        notes: String,
    },
    Failed,
}

/// RecentProject
///
/// Usage:  a project opened lately: its file, its name as the file names it, and whether it is the
/// one open.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RecentProject {
    pub path: PathBuf,
    pub name: String,
    pub open: bool,
}

/// Desktop
///
/// Usage:  the app around a server: its recent projects, and what it does for the window. `act`
/// returns at once; its work (a dialog, another server) runs on the app's own threads, since it
/// may stop the server answering.
pub trait Desktop: Send + Sync {
    fn recent(&self) -> Vec<RecentProject>;
    fn act(&self, action: ProjectAction);

    /// The app's version, as its installer gave it.
    fn version(&self) -> String {
        String::new()
    }

    /// Where its update stands.
    fn update(&self) -> UpdateState {
        UpdateState::Unknown
    }

    /// What agents may do at start, as the person last chose on this computer
    /// (docs/specs/mcp.md): nothing unless they chose otherwise.
    fn agent_mode(&self) -> AgentMode {
        AgentMode::Off
    }

    /// The agents' state changed (their mode, or the server they reach): the app keeps the mode
    /// and writes where agents reach the server (agents.json), or removes it while they are off.
    fn agents_changed(&self, _link: &AgentLink) {}

    /// The app's own program, which relays an MCP client started by it (`applied.exe mcp`).
    fn relay(&self) -> Option<PathBuf> {
        None
    }
}

/// project_name
///
/// Args:    path: a project's file
/// Returns: its name as the file says it: the file's name without `.applied`
pub fn project_name(path: &Path) -> String {
    path.file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// write_new_project
///
/// Args:    connection: a new project's file, migrated; name: the project's (its file's)
/// Returns: once it holds the board of a new project: named `name`, its first page "Welcome",
///          showing how the notebook works (diagrams.rs, welcome_board)
/// Purpose: a new project opens on how to use it rather than on an empty page
pub fn write_new_project(connection: &mut Connection, name: &str) -> Result<(), DbError> {
    let welcome = welcome_board();
    replace_bricks(connection, &welcome.bricks, &welcome.arrows, &mut |_, _| {})?;
    write_title(connection, name)?;
    connection.execute("UPDATE page SET title = 'Welcome' WHERE region = 0", [])?;

    Ok(())
}

/// check_project_file
///
/// Args:    path: a file about to be opened as a project
/// Returns: Ok when it is a project's (or new, or empty); an error saying so for any other
///          SQLite file, which is never migrated, and for a file that is no database at all
/// Purpose: File › Open may be pointed at anything; nothing but a project is ever written
pub fn check_project_file(path: &Path) -> Result<(), DbError> {
    let size = std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);

    if size == 0 {
        return Ok(());
    }

    let refused = || -> DbError { "This file is not an Applied project.".into() };
    let connection = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| refused())?;
    let tables: Vec<String> = connection
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .and_then(|mut statement| {
            statement
                .query_map([], |row| row.get(0))?
                .collect::<Result<_, _>>()
        })
        .map_err(|_| refused())?;

    if tables.is_empty() || tables.iter().any(|table| table == "schema_migrations") {
        Ok(())
    } else {
        Err(refused())
    }
}

/// action_named
///
/// Args:    name: the route's last part; body: its JSON (a recent project's `path`)
/// Returns: the action, None for a name the API does not know or a recent one with no path
pub fn action_named(name: &str, body: &Value) -> Option<ProjectAction> {
    match name {
        "new" => Some(ProjectAction::New),
        "open" => Some(ProjectAction::Open),
        "copy" => Some(ProjectAction::SaveCopy),
        "check" => Some(ProjectAction::CheckUpdates),
        "update" => Some(ProjectAction::InstallUpdate),
        "recent" | "forget" => body
            .get("path")
            .and_then(Value::as_str)
            .filter(|path| !path.is_empty())
            .map(PathBuf::from)
            .map(|path| {
                if name == "recent" {
                    ProjectAction::Recent(path)
                } else {
                    ProjectAction::Forget(path)
                }
            }),
        _ => None,
    }
}

/// project_json
///
/// Args:    desktop: the app's, if any
/// Returns: what the window shows of the project's commands: whether the app is there, its
///          recent projects, its version and its update's state
pub fn project_json(desktop: Option<&dyn Desktop>) -> Value {
    match desktop {
        None => json!({ "desktop": false, "recent": [] }),
        Some(desktop) => json!({
            "desktop": true,
            "version": desktop.version(),
            "update": update_json(&desktop.update()),
            "recent": desktop
                .recent()
                .iter()
                .map(|project| json!({
                    "path": project.path.to_string_lossy(),
                    "name": project.name,
                    "open": project.open,
                }))
                .collect::<Vec<_>>(),
        }),
    }
}

// An update's state as the window reads it: its name, and the version and notes it is about
fn update_json(state: &UpdateState) -> Value {
    match state {
        UpdateState::Unknown => json!({ "state": "unknown" }),
        UpdateState::Checking => json!({ "state": "checking" }),
        UpdateState::Current => json!({ "state": "current" }),
        UpdateState::Downloading { version } => {
            json!({ "state": "downloading", "version": version })
        }
        UpdateState::Ready { version, notes } => {
            json!({ "state": "ready", "version": version, "notes": notes })
        }
        UpdateState::Failed => json!({ "state": "failed" }),
    }
}

/// The most results of each kind a search answers.
pub const SEARCH_LIMIT: usize = 20;

/// search
///
/// Args:    connection; query: the words typed
/// Returns: `{ pages: [{ id, title }], bricks: [{ id, text, x, y, width, height, page }],
///          notes: [{ page, line, text }] }`: the pages whose title holds the query, the bricks
///          whose text does, each with the page its region is (a brick of no page left out), and
///          the notes whose text does with the first line holding it, SEARCH_LIMIT of each; all
///          folded alike (applied_contracts::fold: case and Latin accents ignored)
pub fn search(connection: &Connection, query: &str) -> Result<Value, DbError> {
    search_from(connection, query, None)
}

/// search_from
///
/// Args:    connection; query: the words typed; open: the page open, whose results rank first
/// Returns: as `search`, but a Database page's tables and enums matched on their names only
///          (docs/specs/database-detail-levels.md, items 14 and 15): one entry per name found,
///          with `kind` (table, column, enum, value), `label` (`orders.cust_id`), and `column`
///          (its id) and `type`, or `value` (its index); a group gets `kind` group. The schema's
///          entries come first, those of the page open first, then names starting with the
///          words, then by label; they count with the bricks towards SEARCH_LIMIT.
/// Purpose: "name" or "type" no longer finds every table by its JSON, and `cust_id` finds the
///          columns of that name in a schema of 500 tables
pub fn search_from(
    connection: &Connection,
    query: &str,
    open: Option<i64>,
) -> Result<Value, DbError> {
    let wanted = fold(query.trim());

    if wanted.is_empty() {
        return Ok(json!({ "pages": [], "bricks": [], "notes": [] }));
    }

    let mut pages = Vec::new();
    let mut regions = Vec::new();
    let mut statement =
        connection.prepare("SELECT id, title, region FROM page ORDER BY section, ord")?;
    let mut rows = statement.query([])?;

    while let Some(row) = rows.next()? {
        let (id, title, region): (i64, String, i64) = (row.get(0)?, row.get(1)?, row.get(2)?);
        regions.push((region, id));

        if pages.len() < SEARCH_LIMIT && fold(&title).contains(&wanted) {
            pages.push(json!({ "id": id, "title": title }));
        }
    }

    let page_of = |region: i64| {
        regions
            .iter()
            .find(|(candidate, _)| *candidate == region)
            .map(|(_, id)| *id)
    };

    // The bricks' texts folded by SQLite as it reads them, one buffer for them all, so a text
    // that does not hold the words is never copied out
    connection.create_scalar_function(
        "holds_folded",
        2,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let text = context.get_raw(0).as_str().unwrap_or("");
            let wanted = context.get_raw(1).as_str().unwrap_or("");
            Ok(FOLDED.with(|folded| {
                let mut folded = folded.borrow_mut();
                fold_into(text, &mut folded);
                folded.contains(wanted)
            }))
        },
    )?;
    // The tables and enums first: every one holding the words is read and matched on its names
    // only, the SQL filter on the folded text kept, so a definition without them is never read
    let mut found: Vec<(bool, bool, String, Value)> = Vec::new();
    let mut statement = connection.prepare(
        "SELECT id, text, x, y, width, height, role FROM brick
         WHERE role IN (1, 6) AND text LIKE '{\"v\":%' AND holds_folded(text, ?1) ORDER BY id",
    )?;
    let mut rows = statement.query([&wanted])?;

    while let Some(row) = rows.next()? {
        let (x, y): (f64, f64) = (row.get(2)?, row.get(3)?);
        let Some(page) = page_of(i64::from(inside_at(x, y))) else {
            continue;
        };
        let text: String = row.get(1)?;
        let brick = json!({
            "id": row.get::<_, i64>(0)?,
            "x": x,
            "y": y,
            "width": row.get::<_, f64>(4)?,
            "height": row.get::<_, f64>(5)?,
            "page": page,
        });

        for (label, name, extra) in schema_names(&text, row.get::<_, i64>(6)?) {
            // A column matched on its own name, not on its table's that its label starts with
            let Some(at) = fold(&name).find(&wanted) else {
                continue;
            };
            let folded = fold(&label);
            let mut entry = brick.clone();
            entry["text"] = json!(label);
            entry["label"] = json!(label);

            for (key, value) in extra {
                entry[key] = value;
            }

            found.push((Some(page) != open, at != 0, folded, entry));
        }
    }

    found.sort_by(|a, b| (a.0, a.1, &a.2).cmp(&(b.0, b.1, &b.2)));
    let mut bricks: Vec<Value> = found
        .into_iter()
        .take(SEARCH_LIMIT)
        .map(|(_, _, _, entry)| entry)
        .collect();
    let mut statement = connection.prepare(
        "SELECT id, text, x, y, width, height, role FROM brick
         WHERE text <> '' AND role NOT IN (1, 6) AND holds_folded(text, ?1) ORDER BY id",
    )?;
    let mut rows = statement.query([&wanted])?;

    while bricks.len() < SEARCH_LIMIT
        && let Some(row) = rows.next()?
    {
        let (x, y): (f64, f64) = (row.get(2)?, row.get(3)?);
        let Some(page) = page_of(i64::from(inside_at(x, y))) else {
            continue;
        };

        if row.get::<_, i64>(6)? == 5 {
            let text: String = row.get(1)?;
            bricks.push(json!({
                "id": row.get::<_, i64>(0)?,
                "text": text,
                "kind": "group",
                "label": text,
                "x": x,
                "y": y,
                "width": row.get::<_, f64>(4)?,
                "height": row.get::<_, f64>(5)?,
                "page": page,
            }));
            continue;
        }

        bricks.push(json!({
            "id": row.get::<_, i64>(0)?,
            "text": row.get::<_, String>(1)?,
            "x": x,
            "y": y,
            "width": row.get::<_, f64>(4)?,
            "height": row.get::<_, f64>(5)?,
            "page": page,
        }));
    }

    // The notes whose text holds the words, each with the line that holds them (notes.md)
    let mut notes = Vec::new();
    let mut statement = connection.prepare(
        "SELECT id, body FROM page WHERE kind = 'note' AND holds_folded(body, ?1)
         ORDER BY section, ord",
    )?;
    let mut rows = statement.query([&wanted])?;

    while let Some(row) = rows.next()? {
        let body: String = row.get(1)?;
        let Some((index, line)) = body
            .lines()
            .enumerate()
            .find(|(_, line)| fold(line).contains(&wanted))
        else {
            continue;
        };
        notes.push(json!({ "page": row.get::<_, i64>(0)?, "line": index, "text": line }));

        if notes.len() >= SEARCH_LIMIT {
            break;
        }
    }

    Ok(json!({ "pages": pages, "bricks": bricks, "notes": notes }))
}

// The names a table's or an enum's definition is found by (items 14 and 15 of
// docs/specs/database-detail-levels.md): its own, then its columns' or its values', each with
// what the search's entry carries for it; none when the text is not a definition
fn schema_names(text: &str, role: i64) -> Vec<SchemaName> {
    let mut names = Vec::new();

    if role == 1 {
        if let Some(table) = read_table(text) {
            names.push((
                table.name.clone(),
                table.name.clone(),
                vec![("kind", json!("table"))],
            ));

            for column in &table.columns {
                names.push((
                    format!("{}.{}", table.name, column.name),
                    column.name.clone(),
                    vec![
                        ("kind", json!("column")),
                        ("column", json!(column.id)),
                        ("type", json!(column.kind)),
                    ],
                ));
            }
        }
    } else if let Some(enumeration) = read_enum(text) {
        names.push((
            enumeration.name.clone(),
            enumeration.name.clone(),
            vec![("kind", json!("enum"))],
        ));

        for (index, value) in enumeration.values.iter().enumerate() {
            names.push((
                format!("{}.{}", enumeration.name, value.name),
                value.name.clone(),
                vec![("kind", json!("value")), ("value", json!(index))],
            ));
        }
    }

    names
}

// A name the search matches (the second, the name alone) and lists (the first, its label), with
// the fields its entry carries
type SchemaName = (String, String, Vec<(&'static str, Value)>);

// The buffer the search folds each brick's text into
thread_local! {
    static FOLDED: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}
