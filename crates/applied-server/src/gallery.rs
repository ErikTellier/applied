// The diagram gallery kept current on a board that shows it (`applied-server gallery`, which
// `pnpm dev` runs each time it starts the server): the gallery the code draws (diagrams.rs) is
// fingerprinted, the fingerprint kept in the board's meta when the gallery is seeded, and the
// board seeded again when the code draws a different gallery, so the development board always
// shows the latest one. A board that is not the gallery is left alone; edits made on the gallery
// last until its code changes.

use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::agents::ToolError;
use crate::agents::board::edit_whiteboard;
use crate::agents::page_style::set_page_style;
use crate::agents::tools::create_page_tool;
use crate::db::{DbError, nested};
use crate::diagrams::{
    DIAGRAMS_TITLE, Diagrams, MEETING_INSIDE, SKETCH_INSIDE, WELCOME_INSIDE, diagram_board,
};
use crate::gallery_features::features_folder;
use crate::gallery_photos::{PHOTOS, photo};
use crate::gallery_steps::Drawing;
use crate::images::{decode_picture, keep_picture};
use crate::notebook::{pages_for_cards, update_page};
use crate::store::{BoardSummary, replace_bricks, write_title};

/// The meta key holding the fingerprint of the gallery a board was seeded with.
pub const GALLERY_KEY: &str = "gallery";

/// The title of the page holding the visual proof of concept: a product whole, its website, its app,
/// its team's desk, its components and the way through it.
pub const POC_TITLE: &str = "Visual POC";

/// The title of the page under it, with the product's phones in the variables' dark values.
pub const DARK_TITLE: &str = "Northbound, dark";

/// The title of the next page, with the use cases of the looks one by one.
pub const LOOKS_TITLE: &str = "Looks";

// The calls that draw them, their photos named by PHOTOS between braces: the product's page style, then
// its steps (gallery_steps.rs) and which of them draw its dark page; the looks' page style, then its
// changes
const POC: &str = include_str!("gallery-poc.json");
const LOOKS: &str = include_str!("gallery-looks.json");
// What the folder "Features" holds (gallery_features.rs)
const FEATURES: &str = include_str!("gallery-features.json");

// What draws the photos and runs the steps: a change of either draws another gallery
const DRAWN_BY: [&str; 3] = [
    include_str!("gallery_features.rs"),
    include_str!("gallery_photos.rs"),
    include_str!("gallery_steps.rs"),
];

// FNV-1a, 64 bits: a stable hash, the same in every build of the same gallery
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

/// fingerprint
///
/// Args:    diagrams: a gallery
/// Returns: a hash of all that is seeded, as SQLite stores an integer: its bricks, its arrows and
///          its pictures, the visual proofs of concept's calls and titles, and the code that paints
///          their photos and runs their steps
/// Purpose: telling the gallery a board holds from the one the code draws now
pub fn fingerprint(diagrams: &Diagrams) -> i64 {
    let drawn = format!(
        "{:?}{:?}{POC}{LOOKS}{FEATURES}{POC_TITLE}{DARK_TITLE}{LOOKS_TITLE}{}",
        diagrams.bricks,
        diagrams.arrows,
        DRAWN_BY.concat()
    );
    let pictures = diagrams
        .pictures
        .iter()
        .flat_map(|(file, name)| file.iter().copied().chain(name.bytes()));
    let hash = drawn
        .bytes()
        .chain(pictures)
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
    let diagrams = diagram_board();

    // Its pictures kept first, as an upload keeps them, so its images are drawn at once
    for (file, name) in &diagrams.pictures {
        let picture = decode_picture(file, "image/png")?;
        keep_picture(connection, &picture, file, name)?;
    }

    let summary = replace_bricks(connection, &diagrams.bricks, &diagrams.arrows, step)?;
    write_title(connection, DIAGRAMS_TITLE)?;
    // Its one page and its section named after it (docs/specs/notebook.md); its diagrams become
    // pages of their own with the page cards
    connection.execute("UPDATE page SET title = ?1", [DIAGRAMS_TITLE])?;
    connection.execute("UPDATE section SET name = 'Diagrams'", [])?;
    pages_for_cards(connection)?;
    notes_section(connection)?;
    visual_pages(connection)?;
    connection.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (GALLERY_KEY, fingerprint(&diagrams)),
    )?;

    Ok(summary)
}

// The visual proofs of concept (docs/specs/mcp-visual-settings.md), pages under the gallery's: a whole
// product made of variables and prefabs (docs/specs/variables-and-prefabs.md), then under it its phones on
// a Dark page, and two screens and the use cases of the looks (docs/specs/inspector-looks.md). Drawn as an
// agent draws them, by the MCP's own tools; they leave no step for the person to undo. Then the folder of
// the features none of them shows (gallery_features.rs)
fn visual_pages(connection: &Connection) -> Result<(), DbError> {
    let product = with_photos(connection, POC)?;
    let looks = with_photos(connection, LOOKS)?;
    let features = with_photos(connection, FEATURES)?;
    let transaction = nested(connection)?;
    let steps: Vec<&Value> = product["steps"].as_array().into_iter().flatten().collect();

    let poc = styled_page(&transaction, POC_TITLE, 1, &product["style"])?;
    draw_steps(&transaction, POC_TITLE, poc, &steps, &product["start"])?;

    // The same phones, by the same steps: their variables give the dark values. No tool sets a page to
    // Dark, so the page's own settings do
    let dark = &product["dark"];
    let page = styled_page(&transaction, DARK_TITLE, poc, &dark["style"])?;
    update_page(&transaction, page, &json!({ "dark": true }))?
        .map_err(|refused| format!("the gallery's {DARK_TITLE}: {}", refused.message))?;
    let again: Vec<&Value> = steps
        .iter()
        .copied()
        .filter(|step| {
            dark["steps"]
                .as_array()
                .is_some_and(|names| names.contains(&step["name"]))
        })
        .collect();
    draw_steps(&transaction, DARK_TITLE, page, &again, &dark["start"])?;

    let page = styled_page(&transaction, LOOKS_TITLE, poc, &looks["style"])?;
    looks_page(&transaction, page, &looks)
        .map_err(|error| format!("the gallery's {LOOKS_TITLE}: {}", error.0))?;

    features_folder(&transaction, &features)?;

    transaction.execute("DELETE FROM agent_step", [])?;
    transaction.commit()?;

    Ok(())
}

// The calls drawing pages, their photos kept as an upload keeps them, then named by their hashes
fn with_photos(connection: &Connection, calls: &str) -> Result<Value, DbError> {
    let mut calls = calls.to_owned();

    for name in PHOTOS {
        let place = format!("{{{name}}}");

        if calls.contains(&place) {
            let file = photo(name);
            let picture = decode_picture(file, "image/png")?;
            keep_picture(connection, &picture, file, &format!("{name}.png"))?;
            calls = calls.replace(&place, &picture.hash);
        }
    }

    Ok(serde_json::from_str(&calls)?)
}

// A page made under another, with its style
fn styled_page(
    connection: &Connection,
    title: &str,
    parent: i64,
    style: &Value,
) -> Result<i64, DbError> {
    let refused = |error: ToolError| DbError::from(format!("the gallery's {title}: {}", error.0));
    let made = create_page_tool(connection, &json!({ "title": title, "parent": parent }))
        .map_err(refused)?;
    let mut style = style.clone();
    style["page"] = made["page"].clone();
    set_page_style(connection, &style).map_err(refused)?;

    made["page"]
        .as_i64()
        .ok_or_else(|| DbError::from(format!("the gallery's {title}: no page made")))
}

// Steps drawn on a page, then the screen its Play starts from
fn draw_steps(
    connection: &Connection,
    title: &str,
    page: i64,
    steps: &[&Value],
    start: &Value,
) -> Result<(), DbError> {
    let mut drawing = Drawing::new(connection, page);

    for step in steps {
        drawing.draw(step).map_err(|error| {
            let name = step["name"].as_str().or(step["tool"].as_str());
            format!("the gallery's {title}, {}: {}", name.unwrap_or(""), error.0)
        })?;
    }

    drawing.start(start.as_str().unwrap_or(""))
}

// The looks drawn in one call, then a change to a brick it drew: the search bar made wider, for its
// pins to place what it holds
fn looks_page(connection: &Connection, page: i64, calls: &Value) -> Result<(), ToolError> {
    let drawn = edit_whiteboard(
        connection,
        &json!({ "page": page, "changes": calls["changes"] }),
    )?;

    if let Some(key) = calls["later"]["key"].as_str() {
        let mut change = calls["later"]["change"].clone();
        change["id"] = drawn["ids"][key].clone();
        edit_whiteboard(connection, &json!({ "page": page, "changes": [change] }))?;
    }

    Ok(())
}

// The notebook's own pages (diagrams.rs) in a section of their own, "Notes", after the diagrams:
// the welcome page, which no card shows, made here, and the two pages its cards show (made under
// the first page by pages_for_cards, no page holding their cards then) moved under it
fn notes_section(connection: &Connection) -> Result<(), DbError> {
    connection.execute(
        "INSERT INTO section (name, colour, ord)
           VALUES ('Notes', 4, (SELECT coalesce(max(ord) + 1, 0) FROM section))",
        [],
    )?;
    let section = connection.last_insert_rowid();
    connection.execute(
        "INSERT INTO page (section, parent, ord, title, region) VALUES (?1, 0, 0, 'Welcome', ?2)",
        (section, WELCOME_INSIDE),
    )?;
    let welcome = connection.last_insert_rowid();

    for (ord, region) in [(1, MEETING_INSIDE), (2, SKETCH_INSIDE)] {
        connection.execute(
            "UPDATE page SET section = ?1, parent = ?2, ord = ?3 WHERE region = ?4",
            (section, welcome, ord, region),
        )?;
    }

    Ok(())
}

/// forget_gallery
///
/// Args:    connection: migrated
/// Returns: once the board no longer counts as the gallery (another board was seeded over it)
pub fn forget_gallery(connection: &Connection) -> Result<(), DbError> {
    connection.execute("DELETE FROM meta WHERE key = ?1", [GALLERY_KEY])?;

    Ok(())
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

    if kept.is_none() && title.as_deref() != Some(DIAGRAMS_TITLE) {
        return Ok(Gallery::NotGallery);
    }

    if kept == Some(fingerprint(&diagram_board())) {
        return Ok(Gallery::Current);
    }

    Ok(Gallery::Refreshed(seed_gallery(connection, step)?))
}
