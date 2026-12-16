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
use crate::images::{decode_picture, keep_picture};
use crate::notebook::pages_for_cards;
use crate::store::{BoardSummary, replace_bricks, write_title};

/// The meta key holding the fingerprint of the gallery a board was seeded with.
pub const GALLERY_KEY: &str = "gallery";

/// The title of the page holding the visual proof of concept.
pub const POC_TITLE: &str = "Visual POC";

// The calls that draw it: its page's style, then its changes
const POC: &str = include_str!("gallery-poc.json");

// Where those calls name its photo
const PICTURE: &str = "{picture}";

// FNV-1a, 64 bits: a stable hash, the same in every build of the same gallery
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

/// fingerprint
///
/// Args:    diagrams: a gallery
/// Returns: a hash of all its bricks and arrows, and of the visual proof of concept's calls, as
///          SQLite stores an integer
/// Purpose: telling the gallery a board holds from the one the code draws now
pub fn fingerprint(diagrams: &Diagrams) -> i64 {
    let drawn = format!("{:?}{:?}{POC}", diagrams.bricks, diagrams.arrows);
    let hash = drawn.bytes().fold(FNV_OFFSET, |hash, byte| {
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
    poc_page(connection)?;
    connection.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (GALLERY_KEY, fingerprint(&diagrams)),
    )?;

    Ok(summary)
}

// The proof of concept's photo: a sun low over dunes, each ridge with its ripples so that a blur over
// it is seen, the same every time
fn landscape() -> Vec<u8> {
    let mix = |from: [f64; 3], to: [f64; 3], share: f64| {
        let share = share.clamp(0.0, 1.0);
        image::Rgb([0, 1, 2].map(|c| (from[c] + (to[c] - from[c]) * share).round() as u8))
    };
    let picture = image::RgbImage::from_fn(1050, 540, |column, row| {
        let (x, y) = (f64::from(column), f64::from(row));

        for (top, height, wave, dark) in [
            (430.0, 46.0, 170.0, [96.0, 44.0, 58.0]),
            (360.0, 40.0, 230.0, [168.0, 78.0, 66.0]),
            (300.0, 26.0, 310.0, [214.0, 122.0, 86.0]),
        ] {
            let ridge = top + height * (x / wave + top).sin();

            if y > ridge {
                let ripple =
                    (((y - ridge) / 9.0 + (x / 60.0).sin() * 2.0).sin() * 0.5 + 0.5) * 0.35;
                return mix(dark, [255.0, 190.0, 130.0], ripple);
            }
        }

        if (x - 760.0).hypot(y - 190.0) < 54.0 {
            return image::Rgb([255, 244, 214]);
        }

        mix([72.0, 96.0, 168.0], [255.0, 186.0, 138.0], y / 320.0)
    });
    let mut file = std::io::Cursor::new(Vec::new());
    picture
        .write_to(&mut file, image::ImageFormat::Png)
        .expect("a picture in memory encodes");
    file.into_inner()
}

// A visual proof of concept (docs/specs/mcp-visual-settings.md), a page under the gallery's: two
// screens, then the use cases of the looks (docs/specs/inspector-looks.md), drawn as an agent draws
// them, by the MCP's own tools, from the calls kept in gallery-poc.json. They leave no step for the person to undo
fn poc_page(connection: &Connection) -> Result<(), DbError> {
    let refused = |error: ToolError| DbError::from(format!("the gallery's POC: {}", error.0));
    // Its photo kept as an upload keeps one, then named by its hash in the calls
    let file = landscape();
    let photo = decode_picture(&file, "image/png")?;
    keep_picture(connection, &photo, &file, "dunes.png")?;
    let mut calls: Value = serde_json::from_str(&POC.replace(PICTURE, &photo.hash))?;
    let transaction = nested(connection)?;
    let made = create_page_tool(&transaction, &json!({ "title": POC_TITLE, "parent": 1 }))
        .map_err(refused)?;
    calls["style"]["page"] = made["page"].clone();
    set_page_style(&transaction, &calls["style"]).map_err(refused)?;
    let drawn = edit_whiteboard(
        &transaction,
        &json!({ "page": made["page"], "changes": calls["changes"] }),
    )
    .map_err(refused)?;
    // Then its search bar made wider, for its pins to place what it holds
    let mut change = calls["later"]["change"].clone();
    let bar = calls["later"]["key"].as_str().unwrap_or_default();
    change["id"] = drawn["ids"][bar].clone();
    edit_whiteboard(
        &transaction,
        &json!({ "page": made["page"], "changes": [change] }),
    )
    .map_err(refused)?;
    transaction.execute("DELETE FROM agent_step", [])?;

    transaction.commit()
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
