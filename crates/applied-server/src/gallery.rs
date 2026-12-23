// The gallery (docs/specs/gallery.md): one project that presents the app, shows a whole product made in it,
// and checks every feature on sheets. Its contents are in gallery/: contents.json, its folders and pages,
// and a file a page, the steps that draw it, run as an agent would (gallery_steps.rs). It is kept current on
// a board that shows it (`applied-server gallery`, which `pnpm dev` runs each time it starts the server):
// what is seeded is fingerprinted, the fingerprint kept in the board's meta, and the board seeded again
// when it differs, so the development board always shows the latest one. A board that is not the gallery is
// left alone; edits made on the gallery last until it changes.

use std::collections::HashMap;

use applied_contracts::brick::Bricks;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::agents::page_style::set_page_style;
use crate::agents::variables::set_variables_tool;
use crate::db::{DbError, nested};
use crate::gallery_photos::{PHOTOS, photo};
use crate::gallery_steps::Drawing;
use crate::images::{decode_picture, keep_picture};
use crate::notebook::{create_page, create_section, update_page};
use crate::store::{BoardSummary, replace_bricks, write_title};
use crate::variables::{set_variables, variable_in};

/// The meta key holding the fingerprint of the gallery a board was seeded with.
pub const GALLERY_KEY: &str = "gallery";

/// The gallery's title, its project's name.
pub const GALLERY_TITLE: &str = "Applied, the tour";

// The title older galleries had, before the fingerprint was kept
const OLD_TITLE: &str = "Diagram gallery";

/// The folder of the check sheets.
pub const SHEETS_FOLDER: &str = "Every feature";

// The folders and their pages
const CONTENTS: &str = include_str!("gallery/contents.json");

// A page's file, by the name contents.json gives it
macro_rules! files {
    ($($name:literal),* $(,)?) => {
        [$(($name, include_str!(concat!("gallery/", $name, ".json")))),*]
    };
}

// What a formula that draws calls, but a surface
const PLOTS: [&str; 7] = [
    "plot(",
    "polar(",
    "scatter(",
    "histogram(",
    "boxplot(",
    "bars(",
    "pie(",
];

const FILES: [(&str, &str); 36] = files![
    "welcome",
    "presentation",
    "idea",
    "airframe",
    "numbers",
    "flight-time",
    "test-flights",
    "flight-log",
    "line",
    "station",
    "app",
    "tokens",
    "app-night",
    "system",
    "sorting",
    "judging",
    "data",
    "states",
    "plan",
    "handbook",
    "shapes",
    "fills",
    "texts",
    "arrows",
    "layouts",
    "pictures",
    "prefabs",
    "play",
    "formulas",
    "formula-page",
    "plots",
    "statistics",
    "chance",
    "exact",
    "hand",
    "around"
];

// A new project's first page (project.rs), drawn the same way
const NEW_PROJECT: &str = include_str!("gallery/new-project.json");

// What draws the pages: a change of it draws another gallery
const DRAWN_BY: [&str; 4] = [
    include_str!("gallery.rs"),
    include_str!("gallery_photos.rs"),
    include_str!("gallery_sheets.rs"),
    include_str!("gallery_steps.rs"),
];

// FNV-1a, 64 bits: a stable hash, the same in every build of the same gallery
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

/// fingerprint
///
/// Returns: a hash of all that is seeded, as SQLite stores an integer: the contents, the pages' files and
///          the code that draws them
/// Purpose: telling the gallery a board holds from the one the code draws now
pub fn fingerprint() -> i64 {
    let files = FILES.iter().flat_map(|(name, file)| [*name, *file]);
    let hash = [CONTENTS]
        .into_iter()
        .chain(files)
        .chain(DRAWN_BY)
        .flat_map(str::bytes)
        .fold(FNV_OFFSET, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(FNV_PRIME)
        });

    i64::from_ne_bytes(hash.to_ne_bytes())
}

/// seed_gallery
///
/// Args:    connection: migrated; step: told each step of the seed and its time, in ms
/// Returns: the board written: the gallery, titled, its fingerprint kept
pub fn seed_gallery(
    connection: &mut Connection,
    step: &mut dyn FnMut(&str, f64),
) -> Result<BoardSummary, DbError> {
    let mut summary = replace_bricks(connection, &Bricks::default(), &[], step)?;
    let started = std::time::Instant::now();
    write_title(connection, GALLERY_TITLE)?;
    // Kept in a transaction of their own, as an upload's are
    let photos = keep_photos(connection)?;
    let transaction = nested(connection)?;
    let pages = make_pages(&transaction, &photos)?;
    let titles: HashMap<String, i64> = pages
        .iter()
        .map(|page| (page.title.clone(), page.id))
        .collect();

    // The lines first: the whiteboards read them
    for page in pages.iter().filter(|page| page.kind == "variables") {
        lines_page(&transaction, page).map_err(|error| at(&page.title, &error))?;
    }

    // Then the whiteboards, those that draw the least first and those with a surface last: each formula
    // written says again what every block shows (blocks.rs), and a plot is long to say. The first folder's come
    // after the others that draw as much: they show prefabs that these make
    let mut boards: Vec<_> = pages
        .iter()
        .filter(|page| page.kind != "variables")
        .collect();
    boards.sort_by_cached_key(|page| {
        let given = page.given.to_string();
        let plots: usize = PLOTS.iter().map(|call| given.matches(call).count()).sum();
        (given.contains("plot3d("), plots, page.first)
    });

    for page in boards {
        draw_page(&transaction, page.id, &page.given, &titles)
            .map_err(|error| at(&page.title, &error))?;
    }

    // Nothing of it is the person's to undo
    transaction.execute("DELETE FROM agent_step", [])?;
    transaction.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (GALLERY_KEY, fingerprint()),
    )?;
    summary.count = transaction.query_row("SELECT count(*) FROM brick", [], |row| {
        row.get::<_, i64>(0).map(|count| count as usize)
    })?;
    transaction.commit()?;
    step("pages", started.elapsed().as_secs_f64() * 1000.0);

    Ok(summary)
}

/// draw_new_project
///
/// Args:    connection: a new project's, its one page empty
/// Returns: once that page says how the notebook works
pub fn draw_new_project(connection: &Connection) -> Result<(), DbError> {
    let given: Value = serde_json::from_str(NEW_PROJECT)?;
    let page =
        connection.query_row("SELECT id FROM page WHERE region = 0", [], |row| row.get(0))?;
    let transaction = nested(connection)?;
    draw_page(&transaction, page, &given, &HashMap::new())?;
    transaction.execute("DELETE FROM agent_step", [])?;
    transaction.commit()?;

    Ok(())
}

fn at(title: &str, error: &DbError) -> DbError {
    format!("the gallery's {title}: {error}").into()
}

// A page made, with what its file says
struct Made {
    id: i64,
    section: i64,
    title: String,
    kind: String,
    // In the first folder
    first: bool,
    given: Value,
}

// Every folder and page, in the tree's order; the first page is the board's own
fn make_pages(connection: &Connection, photos: &[(String, String)]) -> Result<Vec<Made>, DbError> {
    let contents: Value = serde_json::from_str(CONTENTS)?;
    let mut made = Vec::new();

    for (index, folder) in list(&contents).enumerate() {
        let body = json!({ "name": folder["folder"], "colour": folder["colour"], "parent": 0 });
        let section = if index == 0 {
            connection.execute(
                "UPDATE section SET name = ?1, colour = ?2",
                (text(&folder["folder"]), folder["colour"].as_i64()),
            )?;
            connection.query_row("SELECT id FROM section", [], |row| row.get(0))?
        } else {
            id_of(create_section(connection, &body)?.map_err(|refused| refused.message)?)?
        };

        for page in list(&folder["pages"]) {
            add_page(connection, (section, 0), page, photos, &mut made)?;
        }
    }

    Ok(made)
}

fn add_page(
    connection: &Connection,
    (section, parent): (i64, i64),
    page: &Value,
    photos: &[(String, String)],
    made: &mut Vec<Made>,
) -> Result<(), DbError> {
    let title = text(&page["title"]);
    let kind = page["kind"].as_str().unwrap_or("whiteboard");
    let id = if made.is_empty() {
        connection.execute("UPDATE page SET title = ?1", [title])?;
        connection.query_row("SELECT id FROM page", [], |row| row.get(0))?
    } else {
        let body = json!({ "section": section, "parent": parent, "title": title, "kind": kind });
        id_of(create_page(connection, &body)?.map_err(|refused| refused.message)?)?
    };
    made.push(Made {
        id,
        title: title.to_owned(),
        kind: kind.to_owned(),
        first: made.first().is_none_or(|first| first.section == section),
        section,
        given: file_of(text(&page["file"]), photos).map_err(|error| at(title, &error))?,
    });

    for inner in list(&page["pages"]) {
        add_page(connection, (section, id), inner, photos, made)?;
    }

    Ok(())
}

// The photos the pages name, kept as an upload keeps them: each one's place in the files, and its hash
fn keep_photos(connection: &Connection) -> Result<Vec<(String, String)>, DbError> {
    let mut kept = Vec::new();

    for name in PHOTOS {
        let place = format!("{{{name}}}");

        if FILES.iter().any(|(_, file)| file.contains(&place)) {
            let bytes = photo(name);
            let picture = decode_picture(bytes, "image/png")?;
            keep_picture(connection, &picture, bytes, &format!("{name}.png"))?;
            kept.push((place, picture.hash));
        }
    }

    Ok(kept)
}

// What a page's file says, its photos named by their hashes
fn file_of(name: &str, photos: &[(String, String)]) -> Result<Value, DbError> {
    let mut file = FILES
        .iter()
        .find(|(one, _)| *one == name)
        .ok_or_else(|| format!("no file {name}"))?
        .1
        .to_owned();

    for (place, hash) in photos {
        file = file.replace(place, hash);
    }

    Ok(serde_json::from_str(&file)?)
}

// A variables page: its lines, then its cases
fn lines_page(connection: &Connection, page: &Made) -> Result<(), DbError> {
    let given = &page.given;
    let body = json!({
        "page": page.id,
        "calculations": given["calculations"],
        "variables": given["variables"],
    });
    set_variables_tool(connection, &body).map_err(|error| error.0)?;

    cases(connection, page.id, &given["cases"])
}

// A page's cases side by side, their values given by the lines' names: no tool of the agents sets them
fn cases(connection: &Connection, page: i64, given: &Value) -> Result<(), DbError> {
    let mut cases = given.clone();

    for case in cases.as_array_mut().into_iter().flatten() {
        let mut values = Map::new();

        for (name, value) in case["values"].as_object().into_iter().flatten() {
            let line = variable_in(connection, page, name)?
                .ok_or_else(|| format!("the cases: no line {name}"))?;
            values.insert(line.id.to_string(), value.clone());
        }

        case["values"] = Value::Object(values);
    }

    if cases.is_array() {
        let whole = json!({ "page": page, "cases": cases });
        set_variables(connection, &json!({ "cases": [whole] }))?;
    }

    Ok(())
}

// A whiteboard: its style, its settings (its guides, whether it is dark), what is drawn on it, then the
// screen its Play starts from when it has one
fn draw_page(
    connection: &Connection,
    page: i64,
    given: &Value,
    titles: &HashMap<String, i64>,
) -> Result<(), DbError> {
    if given["style"].is_object() {
        let mut style = given["style"].clone();
        style["page"] = json!(page);
        set_page_style(connection, &style).map_err(|error| error.0)?;
    }

    if given["settings"].is_object() {
        update_page(connection, page, &given["settings"])?.map_err(|refused| refused.message)?;
    }

    let mut drawing = Drawing::new(connection, page);

    for step in list(&given["steps"]) {
        drawing
            .draw(&with_pages(step, titles))
            .map_err(|error| format!("{}: {}", text(&step["name"]), error.0))?;
    }

    if let Some(start) = given["start"].as_str() {
        drawing.start(start)?;
    }

    Ok(())
}

fn id_of(made: Value) -> Result<i64, DbError> {
    made["id"]
        .as_i64()
        .ok_or_else(|| DbError::from("not made".to_owned()))
}

// A step whose links to a page, written "{page:Its title}", name it by its id, known once it is made
fn with_pages(value: &Value, pages: &HashMap<String, i64>) -> Value {
    match value {
        Value::Object(fields) => fields
            .iter()
            .map(|(name, inner)| (name.clone(), with_pages(inner, pages)))
            .collect::<serde_json::Map<_, _>>()
            .into(),
        Value::Array(inner) => inner.iter().map(|one| with_pages(one, pages)).collect(),
        Value::String(given) => given
            .strip_prefix("{page:")
            .and_then(|rest| rest.strip_suffix('}'))
            .and_then(|title| pages.get(title))
            .map_or_else(|| value.clone(), |id| json!(id)),
        _ => value.clone(),
    }
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("")
}

/// forget_gallery
///
/// Args:    connection: migrated
/// Returns: once the board no longer counts as the gallery (another board was seeded over it)
pub fn forget_gallery(connection: &Connection) -> Result<(), DbError> {
    connection.execute("DELETE FROM meta WHERE key = ?1", [GALLERY_KEY])?;

    Ok(())
}

/// holds_gallery
///
/// Args:    connection: any SQLite file's
/// Returns: whether it holds the gallery as the code draws it now; false for an older one, for
///          another board, and for a file that is no project
pub fn holds_gallery(connection: &Connection) -> bool {
    connection
        .query_row(
            "SELECT value FROM meta WHERE key = ?1",
            [GALLERY_KEY],
            |row| row.get::<_, i64>(0),
        )
        .is_ok_and(|kept| kept == fingerprint())
}

/// Gallery
///
/// Usage:  what keep_gallery_current found: not the gallery, the latest gallery already, or a
/// gallery seeded again, with what was written.
pub enum Gallery {
    NotGallery,
    Current,
    Refreshed(BoardSummary),
}

/// keep_gallery_current
///
/// Args:    connection: migrated; step: told each step of a seed and its time, in ms
/// Returns: the board seeded again with the gallery when it holds an older one; a board is the
/// gallery when it was seeded as one, or, seeded before the fingerprint was kept, when it bears
/// the gallery's title
pub fn keep_gallery_current(
    connection: &mut Connection,
    step: &mut dyn FnMut(&str, f64),
) -> Result<Gallery, DbError> {
    let kept: Option<i64> = connection
        .query_row(
            "SELECT value FROM meta WHERE key = ?1",
            [GALLERY_KEY],
            |row| row.get(0),
        )
        .optional()?;
    let title: Option<String> = connection
        .query_row("SELECT title FROM board", [], |row| row.get(0))
        .optional()?;

    if kept.is_none() && title.as_deref() != Some(OLD_TITLE) {
        return Ok(Gallery::NotGallery);
    }

    if kept == Some(fingerprint()) {
        return Ok(Gallery::Current);
    }

    Ok(Gallery::Refreshed(seed_gallery(connection, step)?))
}
