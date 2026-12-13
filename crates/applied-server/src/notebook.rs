// The notebook (docs/specs/notebook.md): a project's sections and pages, as the description
// carries them and as the routes change them. A page is a free whiteboard whose bricks live in a
// region of the plane: the board itself for region 0, else an inside's region (insides.md), so a
// page's bricks are bricks like any other and every tool works on them unchanged. Each change of
// the notebook bumps `board.notebook_rev`, which changes the description's tag: every page open on
// the board reads the notebook again at its next poll. Undo is the page's: a deleted page or
// section is given back whole (its id, its region, its pages), and an arrangement written again.

use applied_contracts::brick::{INSIDE_COLUMNS, INSIDE_ORIGIN, INSIDE_SIDE, inside_at};
use applied_contracts::chunk::cell_of;
use applied_contracts::numbers::json_number;
use applied_contracts::title::{
    DEFAULT_PAGE_TITLE, DEFAULT_SECTION_NAME, DELETED_PAGE_TITLE, MAX_TITLE_LENGTH,
};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::{Map, Value, json};

use crate::changes::{retitle_cards, set_card};
use crate::db::DbError;
use crate::notes::ink_rule;
use crate::store::reserve_groups;

/// The deepest a page is indented: under a page under a page, three levels as OneNote's.
pub const MAX_PAGE_DEPTH: usize = 2;

/// The colours a section may take: the bricks' palette (Ink to Violet).
pub const SECTION_COLOURS: i64 = 8;

/// The colour of a section made without one: Blue.
pub const DEFAULT_SECTION_COLOUR: i64 = 2;

/// Refused
///
/// Usage:  a change of the notebook refused, with the HTTP status and the reason to answer.
#[derive(Debug, PartialEq, Eq)]
pub struct Refused {
    pub status: u16,
    pub message: String,
}

fn refused<T>(status: u16, message: impl Into<String>) -> Outcome<T> {
    Ok(Err(Refused {
        status,
        message: message.into(),
    }))
}

/// What a change of the notebook gives: its answer, a refusal, or the file's error.
pub type Outcome<T = Value> = Result<Result<T, Refused>, DbError>;

// One page as read, its columns in the table's order
struct PageRow {
    id: i64,
    section: i64,
    parent: i64,
    ord: i64,
    title: String,
    created: String,
    kind: String,
    region: i64,
    view: Option<(f64, f64, f64)>,
    // A note's first characters, for its cards (docs/specs/notes.md); empty for a whiteboard
    excerpt: String,
    // Whether its subpages are folded in the pages list (docs/specs/page-tree.md)
    folded: bool,
    // A diagram page's type and its options (docs/specs/diagram-pages.md); None and {} otherwise
    diagram: Option<String>,
    settings: Value,
}

/// The kinds a page may be (docs/specs/notes.md).
pub const PAGE_KINDS: [&str; 3] = ["whiteboard", "note", "diagram"];

/// The types of diagram a page may be created with (docs/specs/diagram-pages.md): those built,
/// the others listed by the front as "Soon". A page of a type a newer version made is read as it
/// is, and the front opens it read-only.
pub const DIAGRAM_TYPES: [&str; 1] = ["database"];

// The settings a page of a type has when it is made: none yet for any type
fn default_settings(_diagram: &str) -> Value {
    json!({})
}

// A type's settings as a body gives them, checked against the type: a Database page's design
// checks (docs/specs/database-design-checks.md, item 21), written whole. A Database page's old
// dialect is dropped, so a page deleted before it went comes back (the dialects were dropped,
// docs/specs/database-editor.md)
fn settings_rule(diagram: &str, settings: &Value) -> Result<Value, Refused> {
    let refuse = |message: &str| {
        Err(Refused {
            status: 400,
            message: message.into(),
        })
    };
    let Some(fields) = settings.as_object() else {
        return refuse("settings: not an object");
    };
    let mut kept = default_settings(diagram);

    for (name, value) in fields {
        match (diagram, name.as_str()) {
            ("database", "dialect") => {}
            ("database", "checks") => {
                match crate::diagram_rules::database_design::Checks::checked(value) {
                    Ok(checks) => kept["checks"] = checks.json(),
                    Err(message) => return refuse(&message),
                }
            }
            _ => return refuse("settings: not a setting of this page's type"),
        }
    }

    Ok(kept)
}

// A note's first characters, EXCERPT_LENGTH of them, read with the page for its cards
const PAGE_COLUMNS: &str = "id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom, substr(body, 1, 300), folded, diagram, settings";

fn page_row(row: &Row) -> rusqlite::Result<PageRow> {
    let view = match (
        row.get::<_, Option<f64>>(8)?,
        row.get::<_, Option<f64>>(9)?,
        row.get::<_, Option<f64>>(10)?,
    ) {
        (Some(x), Some(y), Some(zoom)) => Some((x, y, zoom)),
        _ => None,
    };

    Ok(PageRow {
        id: row.get(0)?,
        section: row.get(1)?,
        parent: row.get(2)?,
        ord: row.get(3)?,
        title: row.get(4)?,
        created: row.get(5)?,
        kind: row.get(6)?,
        region: row.get(7)?,
        view,
        excerpt: row.get(11)?,
        folded: row.get::<_, i64>(12)? != 0,
        diagram: row.get(13)?,
        settings: serde_json::from_str(&row.get::<_, String>(14)?).unwrap_or_else(|_| json!({})),
    })
}

fn page_json(page: &PageRow) -> Value {
    json!({
        "id": page.id,
        "section": page.section,
        "parent": page.parent,
        "ord": page.ord,
        "title": page.title,
        "created": page.created,
        "kind": page.kind,
        "region": page.region,
        "view": page.view.map_or(Value::Null, |(x, y, zoom)| json!({ "x": json_number(x), "y": json_number(y), "zoom": json_number(zoom) })),
        "excerpt": page.excerpt,
        "folded": page.folded,
        "diagram": page.diagram,
        "settings": page.settings,
    })
}

fn read_pages(connection: &Connection, filter: &str, id: i64) -> Result<Vec<PageRow>, DbError> {
    let mut statement = connection.prepare(&format!(
        "SELECT {PAGE_COLUMNS} FROM page WHERE {filter}
         ORDER BY (SELECT section.ord FROM section WHERE section.id = page.section), ord, id"
    ))?;
    let rows = statement
        .query_map([id], page_row)?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(rows)
}

fn all_pages(connection: &Connection) -> Result<Vec<PageRow>, DbError> {
    read_pages(connection, "?1 = ?1", 0)
}

fn bump(connection: &Connection) -> Result<(), DbError> {
    connection.execute("UPDATE board SET notebook_rev = notebook_rev + 1", [])?;
    Ok(())
}

/// region_bounds
///
/// Args:    connection; region: an inside's id, past 0
/// Returns: the bounds of the bricks in its region, None when it holds none: read through the
///          cells' index, the region's square of cells
pub fn region_bounds(connection: &Connection, region: i64) -> Result<Option<Value>, DbError> {
    let index = (region - 1).max(0);
    let columns = i64::from(INSIDE_COLUMNS);
    let min_x = INSIDE_ORIGIN + (index % columns) as f64 * INSIDE_SIDE;
    let min_y = INSIDE_ORIGIN + (index / columns) as f64 * INSIDE_SIDE;
    let bounds = connection.query_row(
        "SELECT min(x), min(y), max(x + width), max(y + height) FROM brick
         WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4",
        params![
            cell_of(min_y),
            cell_of(min_y + INSIDE_SIDE) - 1,
            cell_of(min_x),
            cell_of(min_x + INSIDE_SIDE) - 1
        ],
        |row| {
            Ok((
                row.get::<_, Option<f64>>(0)?,
                row.get::<_, Option<f64>>(1)?,
                row.get::<_, Option<f64>>(2)?,
                row.get::<_, Option<f64>>(3)?,
            ))
        },
    )?;

    Ok(match bounds {
        (Some(min_x), Some(min_y), Some(max_x), Some(max_y)) => Some(json!({
            "minX": json_number(min_x),
            "minY": json_number(min_y),
            "maxX": json_number(max_x),
            "maxY": json_number(max_y),
        })),
        _ => None,
    })
}

/// notebook_json
///
/// Args:    connection
/// Returns: the notebook as the description carries it: the sections in their order, the pages
///          in theirs (by section), each page of a region past the board with its bricks' bounds
pub fn notebook_json(connection: &Connection) -> Result<Value, DbError> {
    let sections: Vec<Value> = connection
        .prepare("SELECT id, name, colour, ord FROM section ORDER BY ord, id")?
        .query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "name": row.get::<_, String>(1)?,
                "colour": row.get::<_, i64>(2)?,
                "ord": row.get::<_, i64>(3)?,
            }))
        })?
        .collect::<Result<_, _>>()?;
    let mut pages = Vec::new();

    for page in all_pages(connection)? {
        let mut value = page_json(&page);

        if page.region > 0
            && let Some(fields) = value.as_object_mut()
        {
            fields.insert(
                "bounds".into(),
                region_bounds(connection, page.region)?.unwrap_or(Value::Null),
            );
        }

        pages.push(value);
    }

    Ok(json!({ "sections": sections, "pages": pages }))
}

/// reset_notebook
///
/// Args:    connection: in the transaction replacing the board
/// Returns: once the notebook is a new project's: one section, "Notes", and one page on the
///          board, "Untitled page" (or `title`)
pub fn reset_notebook(connection: &Connection, title: Option<&str>) -> Result<(), DbError> {
    connection.execute_batch(
        "DELETE FROM page; DELETE FROM section;
         DELETE FROM sqlite_sequence WHERE name IN ('page', 'section');",
    )?;
    connection.execute(
        "INSERT INTO section (name, colour, ord) VALUES (?1, ?2, 0)",
        params![DEFAULT_SECTION_NAME, DEFAULT_SECTION_COLOUR],
    )?;
    let section = connection.last_insert_rowid();
    connection.execute(
        "INSERT INTO page (section, ord, title, region) VALUES (?1, 0, ?2, 0)",
        params![section, title.unwrap_or(DEFAULT_PAGE_TITLE)],
    )?;
    bump(connection)?;

    Ok(())
}

// A name or a title: a string, trimmed, at most MAX_TITLE_LENGTH characters; empty only when
// `empty` allows it
fn text_field(body: &Value, field: &str, empty: bool) -> Result<Option<String>, Refused> {
    match body.get(field) {
        None => Ok(None),
        Some(Value::String(text)) => {
            let trimmed = text.trim();

            if trimmed.is_empty() && !empty {
                Err(Refused {
                    status: 400,
                    message: format!("{field}: empty"),
                })
            } else if trimmed.chars().count() > MAX_TITLE_LENGTH {
                Err(Refused {
                    status: 400,
                    message: format!("{field}: longer than {MAX_TITLE_LENGTH} characters"),
                })
            } else {
                Ok(Some(trimmed.to_owned()))
            }
        }
        Some(_) => Err(Refused {
            status: 400,
            message: format!("{field}: not a string"),
        }),
    }
}

fn integer_field(body: &Value, field: &str, min: i64, max: i64) -> Result<Option<i64>, Refused> {
    match body.get(field) {
        None => Ok(None),
        Some(value) => value
            .as_i64()
            .filter(|n| (min..=max).contains(n))
            .map(Some)
            .ok_or_else(|| Refused {
                status: 400,
                message: format!("{field}: not an integer from {min} to {max}"),
            }),
    }
}

fn section_json(connection: &Connection, id: i64) -> Result<Option<Value>, DbError> {
    Ok(connection
        .query_row(
            "SELECT id, name, colour, ord FROM section WHERE id = ?1",
            [id],
            |row| {
                Ok(json!({
                    "id": row.get::<_, i64>(0)?,
                    "name": row.get::<_, String>(1)?,
                    "colour": row.get::<_, i64>(2)?,
                    "ord": row.get::<_, i64>(3)?,
                }))
            },
        )
        .optional()?)
}

/// diagram_of
///
/// Args:    connection; id: a page's
/// Returns: its type of diagram (None for a whiteboard or a note), its settings and its region;
///          None when there is no such page
pub fn diagram_of(
    connection: &Connection,
    id: i64,
) -> Result<Option<(Option<String>, Value, u32)>, DbError> {
    Ok(connection
        .query_row(
            "SELECT diagram, settings, region FROM page WHERE id = ?1",
            [id],
            |row| {
                let settings: String = row.get(1)?;
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    serde_json::from_str(&settings).unwrap_or_else(|_| json!({})),
                    u32::try_from(row.get::<_, i64>(2)?).unwrap_or(0),
                ))
            },
        )
        .optional()?)
}

// A page's kind as a body gives it: one of PAGE_KINDS, a whiteboard when it names none
fn kind_field(body: &Value) -> Result<&'static str, Refused> {
    match body.get("kind") {
        None | Some(Value::Null) => Ok(PAGE_KINDS[0]),
        Some(kind) => PAGE_KINDS
            .iter()
            .find(|candidate| kind.as_str() == Some(**candidate))
            .copied()
            .ok_or_else(|| Refused {
                status: 400,
                message: "kind: not \"whiteboard\", \"note\" nor \"diagram\"".into(),
            }),
    }
}

// A page's type of diagram as a body gives it: one of DIAGRAM_TYPES for a diagram page, none for
// the other kinds. A page given back (undo) may carry a type this version does not build: it was
// made by this project, so it is kept as it was.
fn diagram_field(body: &Value, kind: &str, restored: bool) -> Result<Option<String>, Refused> {
    let refuse = |message: &str| {
        Err(Refused {
            status: 400,
            message: message.into(),
        })
    };

    match (kind, body.get("diagram")) {
        ("diagram", Some(Value::String(diagram)))
            if restored || DIAGRAM_TYPES.contains(&diagram.as_str()) =>
        {
            Ok(Some(diagram.clone()))
        }
        ("diagram", _) => refuse("diagram: not a type of diagram this version makes"),
        (_, None | Some(Value::Null)) => Ok(None),
        _ => refuse("diagram: only a diagram page has one"),
    }
}

// A page's description as a delete answers it, for its undo: its cards made plain, and a note's
// text and ink, so the page given back loses nothing
fn deleted_json(connection: &Connection, page: &PageRow, cards: &[i64]) -> Result<Value, DbError> {
    let (body, ink): (String, String) = connection
        .query_row(
            "SELECT body, ink FROM page WHERE id = ?1",
            [page.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .unwrap_or_else(|| (String::new(), "[]".into()));
    let mut value = page_json(page);

    if let Some(fields) = value.as_object_mut() {
        fields.insert("cards".into(), json!(cards));
        fields.insert("body".into(), json!(body));
        // The note's ink as kept: its rule was checked when it was saved
        fields.insert(
            "ink".into(),
            serde_json::from_str(&ink).unwrap_or_else(|_| json!([])),
        );
    }

    Ok(value)
}

// A page given back (undo of a delete): its row as the description carried it, a note with its
// text and ink
fn restore_page(connection: &Connection, page: &Value, section: i64) -> Outcome<i64> {
    let id = match integer_field(page, "id", 1, i64::MAX) {
        Ok(Some(id)) => id,
        Ok(None) => return refused(400, "id: missing"),
        Err(refusal) => return Ok(Err(refusal)),
    };
    let region = match integer_field(page, "region", 0, i64::from(u32::MAX)) {
        Ok(Some(region)) => region,
        Ok(None) => return refused(400, "region: missing"),
        Err(refusal) => return Ok(Err(refusal)),
    };
    let title = match text_field(page, "title", true) {
        Ok(title) => title.unwrap_or_default(),
        Err(refusal) => return Ok(Err(refusal)),
    };
    let kind = match kind_field(page) {
        Ok(kind) => kind,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let diagram = match diagram_field(page, kind, true) {
        Ok(diagram) => diagram,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let settings = page
        .get("settings")
        .filter(|settings| settings.is_object())
        .map_or_else(|| "{}".to_owned(), Value::to_string);
    let body = page.get("body").and_then(Value::as_str).unwrap_or("");
    let ink = match page.get("ink").map(ink_rule) {
        None => "[]".to_owned(),
        Some(Ok(ink)) => ink,
        Some(Err(message)) => return refused(400, message),
    };
    let taken: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM page WHERE id = ?1 OR region = ?2)",
        params![id, region],
        |row| row.get(0),
    )?;

    if taken {
        return refused(409, "That page or its region is there already.");
    }

    let ord: i64 = connection.query_row(
        "SELECT coalesce(max(ord) + 1, 0) FROM page WHERE section = ?1",
        [section],
        |row| row.get(0),
    )?;
    let view = page.get("view").filter(|view| view.is_object());
    connection.execute(
        "INSERT INTO page (id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom, body, ink, diagram, settings)
         VALUES (?1, ?2, ?3, ?4, ?5, coalesce(?6, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), ?11, ?7, ?8, ?9, ?10, ?12, ?13, ?14, ?15)",
        params![
            id,
            section,
            page.get("parent").and_then(Value::as_i64).unwrap_or(0),
            ord,
            title,
            page.get("created").and_then(Value::as_str),
            region,
            view.and_then(|view| view.get("x")).and_then(Value::as_f64),
            view.and_then(|view| view.get("y")).and_then(Value::as_f64),
            view.and_then(|view| view.get("zoom")).and_then(Value::as_f64).filter(|zoom| *zoom > 0.0),
            kind,
            body,
            ink,
            diagram,
            settings,
        ],
    )?;

    // Its cards turned back from "Deleted page" frames, those still there and still plain
    for card in page
        .get("cards")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(card) = card.as_i64() else { continue };
        let plain: bool = connection.query_row(
            "SELECT EXISTS (SELECT 1 FROM brick WHERE id = ?1 AND inside = 0)",
            [card],
            |row| row.get(0),
        )?;

        if plain {
            set_card(connection, card, &title, region)?;
        }
    }

    Ok(Ok(id))
}

/// create_section
///
/// Args:    connection; body: `{ name, colour? }` for a new section, at the end; or a section
///          given back whole, `{ id, name, colour, pages: [...] }` (undo of a delete)
/// Returns: the section as the description carries it
pub fn create_section(connection: &Connection, body: &Value) -> Outcome {
    let name = match text_field(body, "name", false) {
        Ok(Some(name)) => name,
        Ok(None) => return refused(400, "name: missing"),
        Err(refusal) => return Ok(Err(refusal)),
    };
    let colour = match integer_field(body, "colour", 0, SECTION_COLOURS - 1) {
        Ok(colour) => colour.unwrap_or(DEFAULT_SECTION_COLOUR),
        Err(refusal) => return Ok(Err(refusal)),
    };
    let id = match integer_field(body, "id", 1, i64::MAX) {
        Ok(id) => id,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let transaction = crate::db::nested(connection)?;

    if let Some(id) = id
        && section_json(&transaction, id)?.is_some()
    {
        return refused(409, "That section is there already.");
    }

    let ord: i64 =
        transaction.query_row("SELECT coalesce(max(ord) + 1, 0) FROM section", [], |row| {
            row.get(0)
        })?;
    transaction.execute(
        "INSERT INTO section (id, name, colour, ord) VALUES (?1, ?2, ?3, ?4)",
        params![id, name, colour, ord],
    )?;
    let section = transaction.last_insert_rowid();

    for page in body
        .get("pages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Err(refusal) = restore_page(&transaction, page, section)? {
            return Ok(Err(refusal));
        }
    }

    bump(&transaction)?;
    let made = section_json(&transaction, section)?.unwrap_or(Value::Null);
    transaction.commit()?;

    Ok(Ok(made))
}

/// update_section
///
/// Args:    connection; id: the section's; body: `{ name?, colour? }`
/// Returns: the section as it is now; 404 when there is none
pub fn update_section(connection: &Connection, id: i64, body: &Value) -> Outcome {
    let name = match text_field(body, "name", false) {
        Ok(name) => name,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let colour = match integer_field(body, "colour", 0, SECTION_COLOURS - 1) {
        Ok(colour) => colour,
        Err(refusal) => return Ok(Err(refusal)),
    };

    if section_json(connection, id)?.is_none() {
        return refused(404, "No such section.");
    }

    connection.execute(
        "UPDATE section SET name = coalesce(?2, name), colour = coalesce(?3, colour) WHERE id = ?1",
        params![id, name, colour],
    )?;
    bump(connection)?;

    Ok(Ok(section_json(connection, id)?.unwrap_or(Value::Null)))
}

/// delete_section
///
/// Args:    connection; id: the section's
/// Returns: the section deleted with its pages, as create_section takes them back; 404 when there
///          is none, 409 for the project's last section. The pages' bricks stay in their regions,
///          unseen, as a deleted frame's inside does
pub fn delete_section(connection: &Connection, id: i64) -> Outcome {
    let Some(mut section) = section_json(connection, id)? else {
        return refused(404, "No such section.");
    };
    let count: i64 = connection.query_row("SELECT count(*) FROM section", [], |row| row.get(0))?;

    if count <= 1 {
        return refused(409, "The last section cannot be deleted.");
    }

    let transaction = crate::db::nested(connection)?;
    let mut pages: Vec<Value> = Vec::new();

    for page in read_pages(&transaction, "section = ?1", id)? {
        let cards = unbind_cards(&transaction, page.region)?;
        pages.push(deleted_json(&transaction, &page, &cards)?);
    }

    transaction.execute("DELETE FROM page WHERE section = ?1", [id])?;
    transaction.execute("DELETE FROM section WHERE id = ?1", [id])?;
    renumber_sections(&transaction)?;
    bump(&transaction)?;
    transaction.commit()?;

    if let Some(fields) = section.as_object_mut() {
        fields.insert("pages".into(), Value::Array(pages));
    }

    Ok(Ok(section))
}

fn renumber_sections(connection: &Connection) -> Result<(), DbError> {
    let ids: Vec<i64> = connection
        .prepare("SELECT id FROM section ORDER BY ord, id")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    for (ord, id) in ids.iter().enumerate() {
        connection.execute(
            "UPDATE section SET ord = ?2 WHERE id = ?1",
            params![id, ord as i64],
        )?;
    }

    Ok(())
}

// A section's pages written in the order given, numbered from 0
fn write_section_order(connection: &Connection, ids: &[i64]) -> Result<(), DbError> {
    for (ord, id) in ids.iter().enumerate() {
        connection.execute(
            "UPDATE page SET ord = ?2 WHERE id = ?1",
            params![id, ord as i64],
        )?;
    }

    Ok(())
}

// How deep a page is: 0 at the section's level, 1 under a page, 2 under a page under a page
fn depth_of(pages: &[PageRow], id: i64) -> usize {
    let mut depth = 0;
    let mut at = id;

    while let Some(page) = pages.iter().find(|page| page.id == at) {
        if page.parent == 0 || depth > MAX_PAGE_DEPTH {
            break;
        }

        depth += 1;
        at = page.parent;
    }

    depth
}

/// create_page
///
/// Args:    connection; body: `{ section, title?, parent?, kind?, diagram?, settings? }` for a
///          new page (a whiteboard unless kind says "note" or "diagram"; a diagram page names its
///          type, DIAGRAM_TYPES', and may give its settings), at the end of its
///          section or, with a parent, after the parent's last subpage; or a page given back whole,
///          `{ id, region, section, ... }` (undo of a delete), at the section's end
/// Returns: the page as the description carries it, a new one with a region of its own taken
///          from the groups' reservation (as a frame's inside is)
pub fn create_page(connection: &Connection, body: &Value) -> Outcome {
    let section = match integer_field(body, "section", 1, i64::MAX) {
        Ok(Some(section)) => section,
        // A view needs none: it takes its main page's (docs/specs/database-model-pages.md, item 2)
        Ok(None) if body.get("view_of").is_some() => {
            let of = body.get("view_of").and_then(Value::as_i64).unwrap_or(0);
            let found: Option<i64> = connection
                .query_row("SELECT section FROM page WHERE id = ?1", [of], |row| {
                    row.get(0)
                })
                .optional()?;
            match found {
                Some(section) => section,
                None => return refused(404, "No such page."),
            }
        }
        Ok(None) => return refused(400, "section: missing"),
        Err(refusal) => return Ok(Err(refusal)),
    };

    if section_json(connection, section)?.is_none() {
        return refused(404, "No such section.");
    }

    let transaction = crate::db::nested(connection)?;

    let id = if body.get("id").is_some() {
        match restore_page(&transaction, body, section)? {
            Ok(id) => {
                // A view given back takes its model's definitions as they are now
                // (docs/specs/database-model-pages.md, item 20)
                let follow = crate::models::follow_restored(&transaction, id)?;
                crate::changes::apply_changes(&transaction, &follow)?;
                id
            }
            Err(refusal) => return Ok(Err(refusal)),
        }
    } else if let Some(of) = body.get("view_of") {
        match create_view(&transaction, body, of)? {
            Ok(id) => id,
            Err(refusal) => return Ok(Err(refusal)),
        }
    } else {
        let title = match text_field(body, "title", true) {
            Ok(title) => title.unwrap_or_else(|| DEFAULT_PAGE_TITLE.to_owned()),
            Err(refusal) => return Ok(Err(refusal)),
        };
        let parent = match integer_field(body, "parent", 0, i64::MAX) {
            Ok(parent) => parent.unwrap_or(0),
            Err(refusal) => return Ok(Err(refusal)),
        };
        let kind = match kind_field(body) {
            Ok(kind) => kind,
            Err(refusal) => return Ok(Err(refusal)),
        };
        let diagram = match diagram_field(body, kind, false) {
            Ok(diagram) => diagram,
            Err(refusal) => return Ok(Err(refusal)),
        };
        let settings = match (&diagram, body.get("settings")) {
            (Some(diagram), Some(settings)) => match settings_rule(diagram, settings) {
                Ok(settings) => settings,
                Err(refusal) => return Ok(Err(refusal)),
            },
            (Some(diagram), None) => default_settings(diagram),
            (None, None | Some(Value::Null)) => json!({}),
            (None, Some(_)) => return refused(400, "settings: only a diagram page has them"),
        };
        let pages = read_pages(&transaction, "section = ?1", section)?;
        let mut order: Vec<i64> = pages.iter().map(|page| page.id).collect();
        // After the parent and its subpages, or at the end
        let at = if parent == 0 {
            order.len()
        } else {
            let Some(start) = order.iter().position(|&id| id == parent) else {
                return refused(400, "parent: not a page of that section");
            };

            if depth_of(&pages, parent) >= MAX_PAGE_DEPTH {
                return refused(400, "parent: a page may not be indented deeper");
            }

            let mut end = start + 1;

            while end < pages.len() && is_under(&pages, pages[end].id, parent) {
                end += 1;
            }

            end
        };
        let Some(region) = reserve_groups(&transaction, 1)? else {
            return refused(409, "No region left for a page.");
        };
        transaction.execute(
            "INSERT INTO page (section, parent, ord, title, region, kind, diagram, settings)
             VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7)",
            params![
                section,
                parent,
                title,
                region,
                kind,
                diagram,
                settings.to_string()
            ],
        )?;
        let id = transaction.last_insert_rowid();
        order.insert(at, id);
        write_section_order(&transaction, &order)?;
        id
    };

    bump(&transaction)?;
    let made = read_pages(&transaction, "id = ?1", id)?;
    transaction.commit()?;

    Ok(Ok(made.first().map_or(Value::Null, page_json)))
}

// A view of a Database page's model (docs/specs/database-model-pages.md, item 2): a Database page
// whose settings name the model's main page, indented under it after its subpages (beside it when
// it is at the deepest level), titled "<main page> – view" unless a title is given. The model's
// first view gives every object of the main page a key, so the copies made from them carry it.
fn create_view(connection: &Connection, body: &Value, of: &Value) -> Outcome<i64> {
    let Some(of) = of.as_i64() else {
        return refused(400, "view_of: not a page's id");
    };
    let Some(model) = crate::models::model_of_page(connection, of)? else {
        return refused(400, "view_of: not a Database page");
    };
    let Some(main) = read_pages(connection, "id = ?1", model.id)?.pop() else {
        return refused(404, "No such page.");
    };
    let title = match text_field(body, "title", true) {
        Ok(Some(title)) => title,
        Ok(None) => {
            let made = format!("{} – view", main.title);
            made.chars().take(MAX_TITLE_LENGTH).collect()
        }
        Err(refusal) => return Ok(Err(refusal)),
    };
    let pages = read_pages(connection, "section = ?1", main.section)?;
    let mut order: Vec<i64> = pages.iter().map(|page| page.id).collect();
    let parent = if depth_of(&pages, main.id) < MAX_PAGE_DEPTH {
        main.id
    } else {
        main.parent
    };
    let Some(start) = order.iter().position(|&id| id == main.id) else {
        return refused(404, "No such page.");
    };
    let mut at = start + 1;

    while at < pages.len() && is_under(&pages, pages[at].id, main.id) {
        at += 1;
    }

    let Some(region) = reserve_groups(connection, 1)? else {
        return refused(409, "No region left for a page.");
    };

    if !model.has_views() {
        let keys = crate::models::key_page(connection, &model.pages[0])?;
        crate::changes::apply_changes(connection, &keys)?;
    }

    connection.execute(
        "INSERT INTO page (section, parent, ord, title, region, kind, diagram, settings)
         VALUES (?1, ?2, 0, ?3, ?4, 'diagram', 'database', ?5)",
        params![
            main.section,
            parent,
            title,
            region,
            json!({ "model": main.id }).to_string()
        ],
    )?;
    let id = connection.last_insert_rowid();
    order.insert(at, id);
    write_section_order(connection, &order)?;

    Ok(Ok(id))
}

// Whether a page lies under another, at any depth
fn is_under(pages: &[PageRow], id: i64, ancestor: i64) -> bool {
    let mut at = id;

    for _ in 0..=MAX_PAGE_DEPTH {
        let Some(page) = pages.iter().find(|page| page.id == at) else {
            return false;
        };

        if page.parent == ancestor {
            return true;
        }

        if page.parent == 0 {
            return false;
        }

        at = page.parent;
    }

    false
}

/// update_page
///
/// Args:    connection; id: the page's; body: `{ title?, view?: { x, y, zoom }, folded?,
///          settings? }` (settings: a diagram page's, docs/specs/diagram-pages.md)
/// Returns: the page as it is now; 404 when there is none. A view kept changes nothing others
///          see, so it does not change the description; a fold (docs/specs/page-tree.md) does, as
///          the description carries the notebook and a reload must find the tree as it was left
pub fn update_page(connection: &Connection, id: i64, body: &Value) -> Outcome {
    let title = match text_field(body, "title", true) {
        Ok(title) => title,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let view = match body.get("view") {
        None => None,
        Some(view) => {
            let read = |field: &str| {
                view.get(field)
                    .and_then(Value::as_f64)
                    .filter(|v| v.is_finite())
            };

            match (read("x"), read("y"), read("zoom")) {
                (Some(x), Some(y), Some(zoom)) if zoom > 0.0 => Some((x, y, zoom)),
                _ => return refused(400, "view: not { x, y, zoom } of finite numbers"),
            }
        }
    };

    let folded = match body.get("folded") {
        None => None,
        Some(Value::Bool(folded)) => Some(*folded),
        Some(_) => return refused(400, "folded: not true or false"),
    };

    let Some(page) = read_pages(connection, "id = ?1", id)?.pop() else {
        return refused(404, "No such page.");
    };

    if body.get("kind").is_some() || body.get("diagram").is_some() {
        return refused(400, "A page's kind and type are set when it is made.");
    }

    // A diagram page's options, checked against its type; they change the description, as every
    // page open on it reads them (a type's options)
    if let Some(settings) = body.get("settings") {
        let Some(diagram) = &page.diagram else {
            return refused(400, "settings: only a diagram page has them");
        };
        let settings = match settings_rule(diagram, settings) {
            Ok(settings) => settings,
            Err(refusal) => return Ok(Err(refusal)),
        };
        connection.execute(
            "UPDATE page SET settings = ?2 WHERE id = ?1",
            params![id, settings.to_string()],
        )?;
        bump(connection)?;
    }

    if let Some(folded) = folded {
        connection.execute(
            "UPDATE page SET folded = ?2 WHERE id = ?1",
            params![id, i64::from(folded)],
        )?;
        bump(connection)?;
    }

    if let Some(title) = &title {
        let transaction = crate::db::nested(connection)?;
        transaction.execute(
            "UPDATE page SET title = ?2 WHERE id = ?1",
            params![id, title],
        )?;
        let region: i64 =
            transaction.query_row("SELECT region FROM page WHERE id = ?1", [id], |row| {
                row.get(0)
            })?;

        if region > 0 {
            retitle_cards(&transaction, region, title, 0)?;
        }

        bump(&transaction)?;
        transaction.commit()?;
    }

    if let Some((x, y, zoom)) = view {
        connection.execute(
            "UPDATE page SET view_x = ?2, view_y = ?3, view_zoom = ?4 WHERE id = ?1",
            params![id, x, y, zoom],
        )?;
    }

    let page = read_pages(connection, "id = ?1", id)?;

    Ok(Ok(page.first().map_or(Value::Null, page_json)))
}

/// delete_page
///
/// Args:    connection; id: the page's
/// Returns: the page deleted, as create_page takes it back, with the subpages it held (moved up a
///          level); 404 when there is none, 409 for the project's last page. Its bricks stay in
///          its region, unseen
pub fn delete_page(connection: &Connection, id: i64) -> Outcome {
    delete_page_with(connection, id, false)
}

/// delete_page_with
///
/// Args:    connection; id: the page's; with_views: whether a main page's views go with it
/// Returns: as delete_page; for the main page of a model with views
///          (docs/specs/database-model-pages.md, item 21), 409 unless `with_views`, else the page
///          with `views`, each view deleted as delete_page answers it, to be given back after it
pub fn delete_page_with(connection: &Connection, id: i64, with_views: bool) -> Outcome {
    let views: Vec<i64> = match crate::models::model_of_page(connection, id)? {
        Some(model) if model.id == id && model.has_views() => {
            model.pages.iter().skip(1).map(|page| page.id).collect()
        }
        _ => Vec::new(),
    };

    if views.is_empty() {
        return delete_one_page(connection, id);
    }

    if !with_views {
        return refused(409, "This page has views: delete them with it.");
    }

    let count: i64 = connection.query_row("SELECT count(*) FROM page", [], |row| row.get(0))?;

    if count <= views.len() as i64 + 1 {
        return refused(409, "The last page cannot be deleted.");
    }

    let transaction = crate::db::nested(connection)?;
    let mut deleted = Vec::new();

    for view in views {
        match delete_one_page(&transaction, view)? {
            Ok(value) => deleted.push(value),
            Err(refusal) => return Ok(Err(refusal)),
        }
    }

    let mut value = match delete_one_page(&transaction, id)? {
        Ok(value) => value,
        Err(refusal) => return Ok(Err(refusal)),
    };
    transaction.commit()?;

    if let Some(fields) = value.as_object_mut() {
        fields.insert("views".into(), json!(deleted));
    }

    Ok(Ok(value))
}

// One page deleted, its subpages moved up a level
fn delete_one_page(connection: &Connection, id: i64) -> Outcome {
    let Some(page) = read_pages(connection, "id = ?1", id)?.pop() else {
        return refused(404, "No such page.");
    };
    let count: i64 = connection.query_row("SELECT count(*) FROM page", [], |row| row.get(0))?;

    if count <= 1 {
        return refused(409, "The last page cannot be deleted.");
    }

    let transaction = crate::db::nested(connection)?;
    // Read before the row goes: a note's text is in it
    let mut value = deleted_json(&transaction, &page, &[])?;
    let children: Vec<i64> = transaction
        .prepare("SELECT id FROM page WHERE parent = ?1 ORDER BY ord")?
        .query_map([id], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    transaction.execute(
        "UPDATE page SET parent = ?2 WHERE parent = ?1",
        params![id, page.parent],
    )?;
    transaction.execute("DELETE FROM page WHERE id = ?1", [id])?;
    let cards = unbind_cards(&transaction, page.region)?;
    let order: Vec<i64> = read_pages(&transaction, "section = ?1", page.section)?
        .iter()
        .map(|page| page.id)
        .collect();
    write_section_order(&transaction, &order)?;
    bump(&transaction)?;
    transaction.commit()?;

    if let Some(fields) = value.as_object_mut() {
        fields.insert("children".into(), json!(children));
        fields.insert("cards".into(), json!(cards));
    }

    Ok(Ok(value))
}

/// write_order
///
/// Args:    connection; body: `{ sections: [id...], pages: [{ id, section, parent }...] }`, every
///          section and every page of the project, in the order they are listed
/// Returns: the notebook as it is now; 400 when the arrangement does not hold every section and
///          page once, or puts a page under one that is not before it in its section, or deeper
///          than MAX_PAGE_DEPTH. One request for every move: a drag, its undo and its redo
pub fn write_order(connection: &Connection, body: &Value) -> Outcome {
    let Some(sections) = body.get("sections").and_then(Value::as_array) else {
        return refused(400, "sections: not a list");
    };
    let Some(pages) = body.get("pages").and_then(Value::as_array) else {
        return refused(400, "pages: not a list");
    };
    let sections: Vec<i64> = sections.iter().filter_map(Value::as_i64).collect();
    let mut known_sections: Vec<i64> = connection
        .prepare("SELECT id FROM section")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut given = sections.clone();
    given.sort_unstable();
    known_sections.sort_unstable();

    if given != known_sections {
        return refused(400, "sections: not every section once");
    }

    let mut placed: Vec<(i64, i64, i64)> = Vec::with_capacity(pages.len());
    let mut depths: Map<String, Value> = Map::new();

    for page in pages {
        let (Some(id), Some(section), Some(parent)) = (
            page.get("id").and_then(Value::as_i64),
            page.get("section").and_then(Value::as_i64),
            page.get("parent").and_then(Value::as_i64),
        ) else {
            return refused(400, "pages: an entry is not { id, section, parent }");
        };

        if !sections.contains(&section) {
            return refused(400, "pages: a page in no section");
        }

        let depth = if parent == 0 {
            0
        } else {
            match placed
                .iter()
                .find(|(other, other_section, _)| *other == parent && *other_section == section)
            {
                Some(_) => {
                    depths
                        .get(&parent.to_string())
                        .and_then(Value::as_u64)
                        .unwrap_or(0)
                        + 1
                }
                None => {
                    return refused(400, "pages: a parent is not before its page in its section");
                }
            }
        };

        if depth > MAX_PAGE_DEPTH as u64 {
            return refused(400, "pages: indented deeper than three levels");
        }

        depths.insert(id.to_string(), json!(depth));
        placed.push((id, section, parent));
    }

    let mut given: Vec<i64> = placed.iter().map(|(id, _, _)| *id).collect();
    let mut known: Vec<i64> = all_pages(connection)?.iter().map(|page| page.id).collect();
    given.sort_unstable();
    known.sort_unstable();

    if given != known {
        return refused(400, "pages: not every page once");
    }

    let transaction = crate::db::nested(connection)?;

    for (ord, id) in sections.iter().enumerate() {
        transaction.execute(
            "UPDATE section SET ord = ?2 WHERE id = ?1",
            params![id, ord as i64],
        )?;
    }

    for (ord, (id, section, parent)) in placed.iter().enumerate() {
        transaction.execute(
            "UPDATE page SET section = ?2, parent = ?3, ord = ?4 WHERE id = ?1",
            params![id, section, parent, ord as i64],
        )?;
    }

    bump(&transaction)?;
    let notebook = notebook_json(&transaction)?;
    transaction.commit()?;

    Ok(Ok(notebook))
}

// A deleted page's cards turned into plain frames titled DELETED_PAGE_TITLE (docs/specs/notebook.md,
// item 4): their ids, kept with the page so that undoing the deletion turns them back
fn unbind_cards(connection: &Connection, region: i64) -> Result<Vec<i64>, DbError> {
    if region <= 0 {
        return Ok(Vec::new());
    }

    let cards: Vec<i64> = connection
        .prepare("SELECT id FROM brick WHERE inside = ?1 ORDER BY id")?
        .query_map([region], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    for &card in &cards {
        set_card(connection, card, DELETED_PAGE_TITLE, 0)?;
    }

    Ok(cards)
}

/// title_from_card
///
/// Args:    connection: in the transaction of a batch; id: a brick whose text the batch wrote
/// Returns: the last change's number written for the page's other cards, None when none was
/// Purpose: a card's title renames its page (docs/specs/notebook.md, item 4), and its page's
///          other cards with it; an empty title gives the page DEFAULT_PAGE_TITLE, which the card
///          then shows. A brick that is not a card, or a card of no page, changes nothing
pub fn title_from_card(connection: &Connection, id: i64) -> Result<Option<i64>, DbError> {
    let card: Option<(i64, String)> = connection
        .query_row(
            "SELECT inside, text FROM brick WHERE id = ?1 AND inside > 0",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((region, text)) = card else {
        return Ok(None);
    };
    let page: Option<(i64, String)> = connection
        .query_row(
            "SELECT id, title FROM page WHERE region = ?1",
            [region],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((page, title)) = page else {
        return Ok(None);
    };
    let trimmed = text.trim();
    let wanted: String = if trimmed.is_empty() {
        DEFAULT_PAGE_TITLE.to_owned()
    } else {
        trimmed.chars().take(MAX_TITLE_LENGTH).collect()
    };

    if wanted != title {
        connection.execute(
            "UPDATE page SET title = ?2 WHERE id = ?1",
            params![page, wanted],
        )?;
        bump(connection)?;
    }

    // The card itself too when its text is not the title as kept (empty, or with spaces around)
    let except = if wanted == text { id } else { 0 };
    retitle_cards(connection, region, &wanted, except)
}

/// pages_for_cards
///
/// Args:    connection: in the transaction seeding the board, its notebook a new project's
/// Returns: once every inside a frame shows is a page of the first section (docs/specs/notebook.md,
///          item 4): titled as its first card, under the page holding that card (or that page's
///          parent, past MAX_PAGE_DEPTH, then listed right after the page holding it), each listed
///          after its parent. The frames are then its cards, their titles its
/// Purpose: a seed draws portals as frames with an inside; this makes them pages and cards
pub fn pages_for_cards(connection: &Connection) -> Result<(), DbError> {
    let section: i64 = connection.query_row("SELECT min(id) FROM section", [], |row| row.get(0))?;
    let mut cards: Vec<(i64, String, f64, f64)> = connection
        .prepare("SELECT inside, text, x, y FROM brick WHERE inside > 0 ORDER BY id")?
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })?
        .collect::<Result<_, _>>()?;
    let mut seen = std::collections::HashSet::new();
    cards.retain(|card| seen.insert(card.0));

    // Parents first: a card waits until the page holding it is made; what is left (a loop, or a
    // card on a region no page shows) goes under the first page. A page lifted past the depth
    // keeps the page holding its card, to be listed after it
    let mut left = cards;
    let mut lifted_from = std::collections::HashMap::new();

    while !left.is_empty() {
        let pages = all_pages(connection)?;
        let before = left.len();
        let mut waiting = Vec::new();

        for (region, text, x, y) in left {
            let holder = i64::from(inside_at(x, y));
            let Some(holding) = pages
                .iter()
                .find(|page| page.region == holder)
                .map(|page| page.id)
            else {
                waiting.push((region, text, x, y));
                continue;
            };
            let mut parent = holding;

            while depth_of(&pages, parent) >= MAX_PAGE_DEPTH {
                parent = pages
                    .iter()
                    .find(|page| page.id == parent)
                    .map_or(0, |page| page.parent);
            }

            let made = add_card_page(connection, section, parent, region, &text)?;

            if parent != holding {
                lifted_from.insert(made, holding);
            }
        }

        if waiting.len() == before {
            for (region, text, _, _) in waiting {
                add_card_page(connection, section, 0, region, &text)?;
            }

            break;
        }

        left = waiting;
    }

    // Each page listed after its parent, in the order they were made; a lifted page after the
    // page holding its card (that page's own anchor first, when it was lifted too)
    let anchor = |mut id: i64| {
        while let Some(&holding) = lifted_from.get(&id) {
            id = holding;
        }

        id
    };
    let pages = read_pages(connection, "section = ?1", section)?;
    let mut order = Vec::new();
    let mut stack: Vec<i64> = pages
        .iter()
        .filter(|page| page.parent == 0)
        .map(|page| page.id)
        .rev()
        .collect();

    while let Some(id) = stack.pop() {
        order.push(id);
        let mut children: Vec<i64> = pages
            .iter()
            .filter(|page| page.parent == id)
            .map(|page| page.id)
            .collect();
        children.sort_unstable_by_key(|&child| (anchor(child), child));
        stack.extend(children.into_iter().rev());
    }

    write_section_order(connection, &order)?;
    bump(connection)
}

// A page made for a card's inside, its cards titled as it is; its id
fn add_card_page(
    connection: &Connection,
    section: i64,
    parent: i64,
    region: i64,
    text: &str,
) -> Result<i64, DbError> {
    let trimmed = text.trim();
    let title: String = if trimmed.is_empty() {
        DEFAULT_PAGE_TITLE.to_owned()
    } else {
        trimmed.chars().take(MAX_TITLE_LENGTH).collect()
    };
    connection.execute(
        "INSERT INTO page (section, parent, ord, title, region) VALUES (?1, ?2, 0, ?3, ?4)",
        params![section, parent, title, region],
    )?;
    let id = connection.last_insert_rowid();
    retitle_cards(connection, region, &title, 0)?;

    Ok(id)
}
