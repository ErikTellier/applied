// The project a server holds (docs/specs/notebook.md, Key functionality 1, step 4): one file, its
// name (the board's title), and, in the desktop app, what the window asks of the app: a new
// project, another opened, one of the recent ones, a copy saved, the example project. The window reaches the app
// through HTTP only (docs/specs/tauri-rust-sqlite.md): the app gives the server a `Desktop`, and
// the routes below hand it the action, answered at once; the app shows its dialogs and, for
// another project, starts another server and reloads the window. A server without one (the
// development server, the tests, the bench) answers 404, and the front hides the commands.
// The search (use case 8) is here too: pages by title, bricks by text, in the whole project.
// The app's version and its update's state (docs/specs/releases.md) come with the project too, and
// the window asks for a check or for the update's install as it asks for a project.

use std::path::{Path, PathBuf};

use applied_contracts::brick::{Bricks, inside_at};
use applied_contracts::fold::{fold, fold_into};
use applied_contracts::grid::{GRID_MARK, grid_plain};
use applied_contracts::rich_text::rich_plain;
use rusqlite::Connection;
use rusqlite::functions::FunctionFlags;
use serde_json::{Value, json};

use crate::agents::{AgentLink, AgentMode};
use crate::database_search::{DatabaseHit, find_in_databases};
use crate::db::{DbError, migrate, open};
use crate::gallery::{GALLERY_TITLE, draw_new_project, holds_gallery, seed_gallery};
use crate::notebook::create_page;
use crate::rebake::bake_changes;
use crate::store::{replace_bricks, write_title};

/// NewProject
///
/// Usage:  a new project as it is asked for (docs/specs/one-simple-app.md, item 13): its name, empty when it
/// is given with its file, and the pages it starts with, `{ title, kind }` each: none for the welcome page.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NewProject {
    pub name: String,
    pub pages: Vec<Value>,
}

/// ProjectAction
///
/// Usage:  what the window asks the desktop app: a new project (where, asked by the app), another
/// opened, a recent one by its file, a copy of this one saved, the example project (made the first
/// time), a recent one taken off the list (its file left as it is), a check for a newer version, the version downloaded installed (the
/// app then starts again).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectAction {
    New(NewProject),
    Open,
    Recent(PathBuf),
    SaveCopy,
    Example,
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

    /// Where the recordings of a session go (docs/specs/session-recorder.md), in the app's own data; None
    /// for beside the project's file.
    fn sessions(&self) -> Option<PathBuf> {
        None
    }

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
///          showing how the notebook works (gallery/new-project.json)
/// Purpose: a new project opens on how to use it rather than on an empty page
pub fn write_new_project(connection: &mut Connection, name: &str) -> Result<(), DbError> {
    replace_bricks(connection, &Bricks::default(), &[], &mut |_, _| {})?;
    write_title(connection, name)?;
    connection.execute("UPDATE page SET title = 'Welcome' WHERE region = 0", [])?;

    draw_new_project(connection)
}

/// write_started_project
///
/// Args:    connection: a new project's file, migrated; name: the project's; pages: `{ title, kind }` each,
///          one at least
/// Returns: once it holds these pages, empty, in their order; an error for one that is not a page
/// Purpose: a project starts with the pages of what it is about (docs/specs/one-simple-app.md, item 13)
pub fn write_started_project(
    connection: &mut Connection,
    name: &str,
    pages: &[Value],
) -> Result<(), DbError> {
    replace_bricks(connection, &Bricks::default(), &[], &mut |_, _| {})?;
    write_title(connection, name)?;
    let (first, section): (i64, i64) =
        connection.query_row("SELECT id, section FROM page WHERE region = 0", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;

    for (at, page) in pages.iter().enumerate() {
        let title = page.get("title").and_then(Value::as_str);
        let kind = page.get("kind").and_then(Value::as_str);

        // The page every file has is the first, a whiteboard
        if at == 0 && matches!(kind, None | Some("whiteboard")) {
            connection.execute(
                "UPDATE page SET title = ?2 WHERE id = ?1",
                rusqlite::params![
                    first,
                    title.unwrap_or(applied_contracts::title::DEFAULT_PAGE_TITLE)
                ],
            )?;
            continue;
        }

        let asked = json!({ "section": section, "title": title, "kind": kind });
        create_page(connection, &asked)?.map_err(|refused| refused.message)?;
    }

    Ok(())
}

/// bake_project
///
/// Args:    path: a project's file just written, that no server holds
/// Returns: once its chunks and its bounds are baked, as the server's baker would do after the start
/// Purpose: the page a project opens on is framed by its contents' bounds, which the bake writes: opened
///          before, it would show at 100 % on the origin, its contents cut
pub fn bake_project(path: &Path) -> Result<(), DbError> {
    let mut reader = open(path)?;
    let writer = std::sync::Mutex::new(open(path)?);
    bake_changes(&mut reader, &writer)?;

    Ok(())
}

// The end of the example's file while it is made: one left by an app closed meanwhile is not taken
// for the example
const MAKING: &str = "making";

/// example_project
///
/// Args:    folder: where projects are kept, made when missing
/// Returns: the example project's file (docs/specs/gallery.md), "Applied, the tour.applied": the one
///          made before, with what the person changed in it, else a new one, which takes a few
///          seconds. A file of that name holding an older gallery, or anything else, is left as it
///          is, and the next name taken: "Applied, the tour 2.applied"
pub fn example_project(folder: &Path) -> Result<PathBuf, DbError> {
    std::fs::create_dir_all(folder)?;

    for number in 1.. {
        let name = if number == 1 {
            GALLERY_TITLE.to_owned()
        } else {
            format!("{GALLERY_TITLE} {number}")
        };
        let path = folder.join(format!("{name}.applied"));

        if path.is_file() {
            if Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .is_ok_and(|connection| holds_gallery(&connection))
            {
                return Ok(path);
            }

            continue;
        }

        let making = folder.join(format!("{name}.{MAKING}"));

        for suffix in ["", "-wal", "-shm"] {
            let left = PathBuf::from(format!("{}{suffix}", making.display()));

            if left.is_file() {
                std::fs::remove_file(left)?;
            }
        }

        let mut connection = open(&making)?;
        migrate(&mut connection)?;
        seed_gallery(&mut connection, &mut |_, _| {})?;
        // Closed, so that its log is in the file before it takes its name
        connection.close().map_err(|(_, error)| error)?;
        bake_project(&making)?;
        std::fs::rename(&making, &path)?;

        return Ok(path);
    }

    unreachable!("there is always a next number")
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
/// Args:    name: the route's last part; body: its JSON (a recent project's `path`, a new one's `name`
///          and `pages`)
/// Returns: the action, None for a name the API does not know or a recent one with no path
pub fn action_named(name: &str, body: &Value) -> Option<ProjectAction> {
    match name {
        "new" => Some(ProjectAction::New(NewProject {
            name: body
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned(),
            pages: body
                .get("pages")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default(),
        })),
        "open" => Some(ProjectAction::Open),
        "copy" => Some(ProjectAction::SaveCopy),
        "example" => Some(ProjectAction::Example),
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
/// Returns: `{ pages: [{ id, title }], bricks: [{ id, text, x, y, width, height, page }] }`: the
///          pages whose title holds the query and the bricks whose text does, each with the page
///          its region is (a brick of no page left out), SEARCH_LIMIT of each; all folded alike
///          (applied_contracts::fold: case and Latin accents ignored)
pub fn search(connection: &Connection, query: &str) -> Result<Value, DbError> {
    let wanted = fold(query.trim());

    if wanted.is_empty() {
        return Ok(json!({ "pages": [], "bricks": [] }));
    }

    let (pages, _, regions) = pages_titled(connection, &wanted)?;
    let page_of = |region: i64| page_of(&regions, region);
    register_fold(connection)?;
    let mut bricks = Vec::new();
    let mut statement = connection.prepare(
        "SELECT id, text, x, y, width, height FROM brick
         WHERE text <> '' AND holds_folded(text, ?1) ORDER BY id",
    )?;
    let mut rows = statement.query([&wanted])?;

    while let Some(row) = rows.next()? {
        let (x, y): (f64, f64) = (row.get(2)?, row.get(3)?);
        let Some(page) = page_of(i64::from(inside_at(x, y))) else {
            continue;
        };
        bricks.push(json!({
            "id": row.get::<_, i64>(0)?,
            "text": row.get::<_, String>(1)?,
            "x": x,
            "y": y,
            "width": row.get::<_, f64>(4)?,
            "height": row.get::<_, f64>(5)?,
            "page": page,
        }));

        if bricks.len() >= SEARCH_LIMIT {
            break;
        }
    }

    for hit in find_in_databases(connection, &wanted)? {
        if bricks.len() >= SEARCH_LIMIT {
            break;
        }

        // The arrows are not in this list: what a relation is for is the tree's search's
        if let (false, Some(page)) = (hit.arrow, page_of_hit(&hit, &regions)) {
            bricks.push(hit_json(hit, page));
        }
    }

    Ok(json!({ "pages": pages, "bricks": bricks }))
}

// The page something found in a database is on: the one that holds it, or that of its place on the board
fn page_of_hit(hit: &DatabaseHit, regions: &Regions) -> Option<i64> {
    match hit.held {
        Some((_, page)) => Some(page),
        None => page_of(regions, i64::from(inside_at(hit.at[0], hit.at[1]))),
    }
}

// What is found in a database, as a brick found by its text is, with what it is said of and its column. What
// is no block has its `kind` in the place of a box: "role", "function" or "extension"
fn hit_json(hit: DatabaseHit, page: i64) -> Value {
    let mut result = json!({ "id": hit.id, "text": hit.text, "page": page });

    if let Some((kind, _)) = hit.held {
        result["kind"] = kind.into();
    } else {
        for (name, value) in ["x", "y", "width", "height"].into_iter().zip(hit.at) {
            result[name] = json!(value);
        }
    }

    if !hit.of.is_empty() {
        result["of"] = hit.of.into();
    }

    if let Some(column) = hit.column {
        result["column"] = column.into();
    }

    result
}

// A page's region and its id, every page's
type Regions = Vec<(i64, i64)>;

// The page a region is, None for a region of no page
fn page_of(regions: &Regions, region: i64) -> Option<i64> {
    regions
        .iter()
        .find(|(candidate, _)| *candidate == region)
        .map(|(_, id)| *id)
}

// The pages whose title holds the words, SEARCH_LIMIT at most, whether there are more, and every
// page's region
fn pages_titled(
    connection: &Connection,
    wanted: &str,
) -> Result<(Vec<Value>, bool, Regions), DbError> {
    let mut pages = Vec::new();
    let mut more = false;
    let mut regions = Vec::new();
    let mut statement =
        connection.prepare("SELECT id, title, region FROM page ORDER BY section, ord")?;
    let mut rows = statement.query([])?;

    while let Some(row) = rows.next()? {
        let (id, title, region): (i64, String, i64) = (row.get(0)?, row.get(1)?, row.get(2)?);
        regions.push((region, id));

        if fold(&title).contains(wanted) {
            if pages.len() < SEARCH_LIMIT {
                pages.push(json!({ "id": id, "title": title }));
            } else {
                more = true;
            }
        }
    }

    Ok((pages, more, regions))
}

// The texts folded by SQLite as it reads them, one buffer for them all, so a text that does not
// hold the words is never copied out
pub(crate) fn register_fold(connection: &Connection) -> Result<(), DbError> {
    connection.create_scalar_function(
        "holds_folded",
        2,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            // A small table's words alone, not how it is stored
            let text = grid_plain(context.get_raw(0).as_str().unwrap_or(""));
            let wanted = context.get_raw(1).as_str().unwrap_or("");
            Ok(FOLDED.with(|folded| {
                let mut folded = folded.borrow_mut();
                fold_into(text, &mut folded);
                folded.contains(wanted)
            }))
        },
    )?;

    Ok(())
}

// A group of the tree's search: its first SEARCH_LIMIT results, and whether there are more
#[derive(Default)]
struct Group {
    found: Vec<Value>,
    more: bool,
}

impl Group {
    fn push(&mut self, result: Value) {
        if self.found.len() < SEARCH_LIMIT {
            self.found.push(result);
        } else {
            self.more = true;
        }
    }

    fn json(self) -> Value {
        json!({ "found": self.found, "more": self.more })
    }
}

// The objects whose name or text holds the words: the bricks, then the arrows by their label. An arrow's
// box goes from one end to the other, an anchored end at its brick's middle: the place kept with
// it is the one it had when it was last written
pub(crate) const BRICKS_HOLDING: &str =
    "SELECT b.id, b.text, b.x, b.y, b.width, b.height, f.text, b.rich, b.name
     FROM brick b LEFT JOIN brick f ON f.id = b.parent
     WHERE (b.text <> '' AND holds_folded(b.text, ?1))
        OR (b.name <> '' AND holds_folded(b.name, ?1)) ORDER BY b.id";
pub(crate) const ARROWS_HOLDING: &str =
    "SELECT id, text, min(ax, bx), min(ay, by), abs(ax - bx), abs(ay - by), NULL, 0, name
     FROM (SELECT a.id, a.text, a.name,
                  coalesce(s.x + s.width / 2, a.start_x) AS ax,
                  coalesce(s.y + s.height / 2, a.start_y) AS ay,
                  coalesce(e.x + e.width / 2, a.end_x) AS bx,
                  coalesce(e.y + e.height / 2, a.end_y) AS by
             FROM arrow a
             LEFT JOIN brick s ON s.id = a.start_brick
             LEFT JOIN brick e ON e.id = a.end_brick
            WHERE (a.text <> '' AND holds_folded(a.text, ?1))
               OR (a.name <> '' AND holds_folded(a.name, ?1)))
     ORDER BY id";

/// search_from
///
/// Args:    connection; query: the words typed; page: the page shown
/// Returns: what the tree's search lists (docs/specs/layers-and-modes.md, item 17):
///          `{ pages, here, elsewhere }`, each `{ found, more }`, SEARCH_LIMIT found at most: the
///          pages by title, then the bricks by name or text and the arrows by name or label, `{ kind, id, text, x,
///          y, width, height, page }`, those of the page shown apart, with their frame's title
///          (`frame`) when they are in one; then what the databases hold (database_search.rs), with what
///          a text is said of (`of`) and the column it is about (`column`)
pub fn search_from(connection: &Connection, query: &str, page: i64) -> Result<Value, DbError> {
    let wanted = fold(query.trim());
    let mut here = Group::default();
    let mut elsewhere = Group::default();

    if wanted.is_empty() {
        return Ok(json!({
            "pages": Group::default().json(),
            "here": here.json(),
            "elsewhere": elsewhere.json(),
        }));
    }

    let (pages, more, regions) = pages_titled(connection, &wanted)?;
    register_fold(connection)?;

    for (kind, sql) in [("brick", BRICKS_HOLDING), ("arrow", ARROWS_HOLDING)] {
        let mut statement = connection.prepare(sql)?;
        let mut rows = statement.query([&wanted])?;

        while let Some(row) = rows.next()? {
            let (x, y): (f64, f64) = (row.get(2)?, row.get(3)?);
            let Some(on) = page_of(&regions, i64::from(inside_at(x, y))) else {
                continue;
            };
            // A rich text as it reads, its markers taken away
            let mut text: String = row.get(1)?;
            if row.get::<_, i64>(7)? != 0 {
                text = rich_plain(&text);
            } else if text.starts_with(GRID_MARK) {
                text = grid_plain(&text).to_owned();
            }
            // Its name, when that is what was found
            let name: String = row.get(8)?;
            if fold(&name).contains(&wanted) {
                text = name;
            }
            let mut result = json!({
                "kind": kind,
                "id": row.get::<_, i64>(0)?,
                "text": text,
                "x": x,
                "y": y,
                "width": row.get::<_, f64>(4)?,
                "height": row.get::<_, f64>(5)?,
                "page": on,
            });

            if on == page {
                if let Some(frame) = row.get::<_, Option<String>>(6)? {
                    result["frame"] = frame.into();
                }

                here.push(result);
            } else {
                elsewhere.push(result);
            }

            if here.more && elsewhere.more {
                break;
            }
        }
    }

    for hit in find_in_databases(connection, &wanted)? {
        let Some(on) = page_of_hit(&hit, &regions) else {
            continue;
        };
        let kind = match hit.held {
            Some((kind, _)) => kind,
            None if hit.arrow => "arrow",
            None => "brick",
        };
        let group = hit.group.clone();
        let mut result = hit_json(hit, on);
        result["kind"] = kind.into();

        if on == page {
            if let Some(group) = group {
                result["frame"] = group.into();
            }

            here.push(result);
        } else {
            elsewhere.push(result);
        }
    }

    Ok(json!({
        "pages": Group { found: pages, more }.json(),
        "here": here.json(),
        "elsewhere": elsewhere.json(),
    }))
}

// The buffer the search folds each brick's text into
thread_local! {
    static FOLDED: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}
