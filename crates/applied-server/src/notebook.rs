// The notebook (docs/specs/notebook.md): a project's sections and pages, as the description
// carries them and as the routes change them. A page is a free whiteboard whose bricks live in a
// region of the plane: the board itself for region 0, else an inside's region (insides.md), so a
// page's bricks are bricks like any other and every tool works on them unchanged. Each change of
// the notebook bumps `board.notebook_rev`, which changes the description's tag: every page open on
// the board reads the notebook again at its next poll. Undo is the page's: a deleted page or
// section is given back whole (its id, its region, its pages), and an arrangement written again.
// Folders nest in folders and pages under pages without limit (docs/specs/page-tree-nesting.md):
// a section's `parent` is the folder it lies in, 0 for the first level; every walk up a chain
// stops at a row already met, so a broken chain cannot loop. A page also carries its settings
// (docs/specs/page-settings.md): its background, its grid, the snap to it, its colours and its
// text styles, and its guides (docs/specs/variables-and-prefabs.md, item 8), set by its PATCH,
// kept by a deletion and given back by its undo.

use applied_contracts::brick::{INSIDE_COLUMNS, INSIDE_ORIGIN, INSIDE_SIDE, MAX_FONT, inside_at};
use applied_contracts::chunk::cell_of;
use applied_contracts::database::{Level, is_page_def};
use applied_contracts::numbers::json_number;
use applied_contracts::title::{
    DEFAULT_PAGE_TITLE, DEFAULT_SECTION_NAME, DELETED_PAGE_TITLE, MAX_TITLE_LENGTH,
};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::{Value, json};

use crate::changes::{retitle_cards, set_card};
use crate::db::DbError;
use crate::store::reserve_groups;

/// The colours a section may take: the bricks' palette (Ink to Violet).
pub const SECTION_COLOURS: i64 = 8;

/// The colour of a section made without one: Blue.
pub const DEFAULT_SECTION_COLOUR: i64 = 2;

/// The most colours and text styles a page holds (docs/specs/page-settings.md).
pub const MAX_PAGE_COLOURS: usize = 24;
pub const MAX_PAGE_STYLES: usize = 12;

/// The longest name of a page's colour or text style, in characters.
pub const MAX_SETTING_NAME: usize = 40;

/// The most guides a page holds, and the farthest one lies from its origin, in units.
pub const MAX_PAGE_GUIDES: usize = 200;
pub const MAX_GUIDE_AT: f64 = 1_048_576.0;

/// A page's grids: dots, none or lines, and the range of its step, in units (0 for the default, 20).
pub const MAX_GRID: i64 = 2;
pub const MIN_GRID_STEP: i64 = 4;
pub const MAX_GRID_STEP: i64 = 128;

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
    region: i64,
    view: Option<(f64, f64, f64)>,
    // Whether its subpages are folded in the pages list (docs/specs/page-tree.md)
    folded: bool,
    // Its settings (docs/specs/page-settings.md): its background (0 for none), its grid, the grid's
    // step (0 for the default), the snap to it, then its colours and text styles as they are sent
    background: i64,
    grid: i64,
    grid_step: i64,
    snap: bool,
    // Drawn in its colour variables' dark values (docs/specs/variables-and-prefabs.md, item 14)
    dark: bool,
    // Its drawing's scale, the board units of a millimetre (docs/specs/formulas.md, item 23)
    mm: f64,
    // A whiteboard, a list of variables (docs/specs/variables-pages.md) or a database
    // (docs/specs/database-diagram.md), by its place in KINDS
    kind: usize,
    // How much of its tables a database page shows, by its place in LEVELS
    level: usize,
    // How many times its own definition was written (docs/specs/database-behaviour.md)
    database_rev: i64,
    colours: Vec<Value>,
    styles: Vec<Value>,
    // Its guides, `{ axis: "x" | "y", at }`, in their order
    guides: Vec<Value>,
}

const PAGE_COLUMNS: &str = "id, section, parent, ord, title, created, region, view_x, view_y, view_zoom, folded, background, grid, grid_step, snap, dark, kind, mm, level, database_rev";

// The pages' kinds as the API names them, each at the number the file keeps
const KINDS: [&str; 3] = ["whiteboard", "variables", "database"];
const VARIABLES: usize = 1;

/// The kind of a database page (docs/specs/database-diagram.md), as the file keeps it.
pub const DATABASE: i64 = 2;

// The levels of detail of a database page, each at the number the file keeps
const LEVELS: [Level; 3] = [Level::All, Level::Keys, Level::Names];

fn page_row(row: &Row) -> rusqlite::Result<PageRow> {
    let view = match (
        row.get::<_, Option<f64>>(7)?,
        row.get::<_, Option<f64>>(8)?,
        row.get::<_, Option<f64>>(9)?,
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
        region: row.get(6)?,
        view,
        folded: row.get::<_, i64>(10)? != 0,
        background: row.get(11)?,
        grid: row.get(12)?,
        grid_step: row.get(13)?,
        snap: row.get::<_, i64>(14)? != 0,
        dark: row.get::<_, i64>(15)? != 0,
        kind: usize::from(row.get::<_, u8>(16)?).min(KINDS.len() - 1),
        mm: row.get(17)?,
        level: usize::from(row.get::<_, u8>(18)?).min(LEVELS.len() - 1),
        database_rev: row.get(19)?,
        colours: Vec::new(),
        styles: Vec::new(),
        guides: Vec::new(),
    })
}

fn page_json(page: &PageRow) -> Value {
    let mut value = json!({
        "id": page.id,
        "section": page.section,
        "parent": page.parent,
        "ord": page.ord,
        "title": page.title,
        "created": page.created,
        "region": page.region,
        "view": page.view.map_or(Value::Null, |(x, y, zoom)| json!({ "x": json_number(x), "y": json_number(y), "zoom": json_number(zoom) })),
        "folded": page.folded,
        "background": page.background,
        "grid": page.grid,
        "gridStep": page.grid_step,
        "snap": page.snap,
        "dark": page.dark,
        "mm": json_number(page.mm),
        "kind": KINDS[page.kind],
        "level": LEVELS[page.level].name(),
        "colours": page.colours,
        "textStyles": page.styles,
        "guides": page.guides,
    });

    // Only where something was ever written there: every page's description would carry it
    if page.database_rev > 0 {
        value["databaseRev"] = json!(page.database_rev);
    }

    value
}

/// page_definition
///
/// Args:    connection; id: a page's
/// Returns: what it holds of its database that is no block, as it is stored, and how many times that was
///          written (docs/specs/database-behaviour.md); "" and 0 when there is no such page
pub fn page_definition(connection: &Connection, id: i64) -> Result<(String, i64), DbError> {
    Ok(connection
        .query_row(
            "SELECT database, database_rev FROM page WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .unwrap_or_default())
}

fn read_pages(connection: &Connection, filter: &str, id: i64) -> Result<Vec<PageRow>, DbError> {
    let mut statement = connection.prepare(&format!(
        "SELECT {PAGE_COLUMNS} FROM page WHERE {filter}
         ORDER BY (SELECT section.ord FROM section WHERE section.id = page.section), ord, id"
    ))?;
    let mut rows = statement
        .query_map([id], page_row)?
        .collect::<Result<Vec<_>, _>>()?;
    read_colours_and_styles(connection, &mut rows)?;

    Ok(rows)
}

// The pages' colours and text styles, in their order: the variables made from their lists or by
// their settings (docs/specs/variables-and-prefabs.md, item 13), read once whatever the number of
// pages
fn read_colours_and_styles(connection: &Connection, pages: &mut [PageRow]) -> Result<(), DbError> {
    let mut lists = crate::variables::page_lists(connection)?;

    for page in pages.iter_mut() {
        if let Some((colours, styles)) = lists.remove(&page.id) {
            page.colours = colours;
            page.styles = styles;
        }
    }

    // Their guides (docs/specs/variables-and-prefabs.md, item 8)
    let places: std::collections::HashMap<i64, usize> = pages
        .iter()
        .enumerate()
        .map(|(at, page)| (page.id, at))
        .collect();
    let mut guides =
        connection.prepare_cached("SELECT page, axis, at FROM page_guide ORDER BY page, ord")?;
    let mut rows = guides.query([])?;

    while let Some(row) = rows.next()? {
        if let Some(&at) = places.get(&row.get(0)?) {
            let axis = if row.get::<_, i64>(1)? == 0 { "x" } else { "y" };
            pages[at]
                .guides
                .push(json!({ "axis": axis, "at": json_number(row.get::<_, f64>(2)?) }));
        }
    }

    Ok(())
}

fn all_pages(connection: &Connection) -> Result<Vec<PageRow>, DbError> {
    read_pages(connection, "?1 = ?1", 0)
}

fn bump(connection: &Connection) -> Result<(), DbError> {
    connection.execute("UPDATE board SET notebook_rev = notebook_rev + 1", [])?;
    // A page renamed, deleted or back: the texts that cite it say so (docs/specs/one-simple-app.md, item 24)
    crate::text_links::refresh(connection, None)?;
    Ok(())
}

/// region_bounds
///
/// Args:    connection; region: an inside's id, past 0
/// Returns: the bounds of the bricks in its region, None when it holds none: read through the
///          cells' index, the region's square of cells. Those hidden are left out
///          (docs/specs/layers-and-modes.md)
pub fn region_bounds(connection: &Connection, region: i64) -> Result<Option<Value>, DbError> {
    let index = (region - 1).max(0);
    let columns = i64::from(INSIDE_COLUMNS);
    let min_x = INSIDE_ORIGIN + (index % columns) as f64 * INSIDE_SIDE;
    let min_y = INSIDE_ORIGIN + (index / columns) as f64 * INSIDE_SIDE;
    let hidden = crate::layers::HIDDEN_HELD;
    let bounds = connection.query_row(
        &format!(
            "{hidden} SELECT min(x), min(y), max(x + width), max(y + height) FROM brick
             WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
               AND id NOT IN (SELECT id FROM held)"
        ),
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
        .prepare(&format!(
            "SELECT {SECTION_COLUMNS} FROM section ORDER BY ord, id"
        ))?
        .query_map([], section_row)?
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

// A true or a false, None when the body does not give it
fn switch_field(body: &Value, field: &str) -> Result<Option<bool>, Refused> {
    match body.get(field) {
        None => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        Some(_) => Err(Refused {
            status: 400,
            message: format!("{field}: not true or false"),
        }),
    }
}

// A page's settings as a body gives them (docs/specs/page-settings.md), each checked, None for one
// left as it is; the colours and the text styles are given whole, in their order
struct PageSettings {
    background: Option<i64>,
    grid: Option<i64>,
    grid_step: Option<i64>,
    snap: Option<bool>,
    dark: Option<bool>,
    mm: Option<f64>,
    level: Option<i64>,
    database: Option<String>,
    colours: Option<Vec<(String, i64)>>,
    styles: Option<Vec<(String, i64, i64, i64)>>,
    guides: Option<Vec<(i64, f64)>>,
}

impl PageSettings {
    fn is_empty(&self) -> bool {
        self.background.is_none()
            && self.grid.is_none()
            && self.grid_step.is_none()
            && self.snap.is_none()
            && self.dark.is_none()
            && self.mm.is_none()
            && self.level.is_none()
            && self.database.is_none()
            && self.colours.is_none()
            && self.styles.is_none()
            && self.guides.is_none()
    }
}

// A list of named entries of a body, each read by `entry`: None when the body does not give it,
// refused past `most` entries, the entry named in the refusal
fn named_list<T>(
    body: &Value,
    field: &str,
    most: usize,
    entry: impl Fn(&Value, String) -> Result<T, Refused>,
) -> Result<Option<Vec<T>>, Refused> {
    let refusal = |message: String| Refused {
        status: 400,
        message,
    };
    let Some(given) = body.get(field) else {
        return Ok(None);
    };
    let Some(list) = given.as_array() else {
        return Err(refusal(format!("{field}: not a list")));
    };

    if list.len() > most {
        return Err(refusal(format!("{field}: more than {most}")));
    }

    list.iter()
        .enumerate()
        .map(|(at, value)| {
            let place = format!("{field}.{at}");
            let name = value
                .get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|name| (1..=MAX_SETTING_NAME).contains(&name.chars().count()))
                .ok_or_else(|| {
                    refusal(format!(
                        "{place}.name: not a name of 1 to {MAX_SETTING_NAME} characters"
                    ))
                })?;

            entry(value, name.to_owned()).map_err(|reason| Refused {
                status: reason.status,
                message: format!("{place}.{}", reason.message),
            })
        })
        .collect::<Result<_, _>>()
        .map(Some)
}

// A field every entry of a list must give
fn needed(entry: &Value, field: &str, min: i64, max: i64) -> Result<i64, Refused> {
    integer_field(entry, field, min, max)?.ok_or_else(|| Refused {
        status: 400,
        message: format!("{field}: missing"),
    })
}

// A value of 0 (the default) or within its range
fn zero_or_within(
    value: i64,
    field: &str,
    range: std::ops::RangeInclusive<i64>,
) -> Result<i64, Refused> {
    if value == 0 || range.contains(&value) {
        Ok(value)
    } else {
        Err(Refused {
            status: 400,
            message: format!(
                "{field}: neither 0 nor from {} to {}",
                range.start(),
                range.end()
            ),
        })
    }
}

// A page's guides as a body gives them, `[{ axis: "x" | "y", at }]`: None when it does not
fn guides_field(body: &Value) -> Result<Option<Vec<(i64, f64)>>, Refused> {
    let refusal = |message: String| Refused {
        status: 400,
        message,
    };
    let Some(given) = body.get("guides") else {
        return Ok(None);
    };
    let Some(list) = given.as_array() else {
        return Err(refusal("guides: not a list".into()));
    };

    if list.len() > MAX_PAGE_GUIDES {
        return Err(refusal(format!("guides: more than {MAX_PAGE_GUIDES}")));
    }

    list.iter()
        .enumerate()
        .map(|(place, guide)| {
            let axis = match guide.get("axis").and_then(Value::as_str) {
                Some("x") => 0,
                Some("y") => 1,
                _ => return Err(refusal(format!("guides.{place}.axis: neither x nor y"))),
            };
            let at = guide
                .get("at")
                .and_then(Value::as_f64)
                .filter(|at| at.is_finite() && at.abs() <= MAX_GUIDE_AT)
                .ok_or_else(|| {
                    refusal(format!(
                        "guides.{place}.at: not a number within {MAX_GUIDE_AT} of the origin"
                    ))
                })?;

            Ok((axis, at))
        })
        .collect::<Result<_, _>>()
        .map(Some)
}

// The kind a body names, as the file keeps it: a whiteboard without one, None for no kind there is
fn kind_of(body: &Value) -> Option<i64> {
    let Some(name) = body.get("kind").and_then(Value::as_str) else {
        return Some(0);
    };

    KINDS
        .iter()
        .position(|kind| *kind == name)
        .map(|kind| kind as i64)
}

// The level of detail a body names, as the file keeps it (docs/specs/database-diagram.md)
fn level_field(body: &Value) -> Result<Option<i64>, Refused> {
    match body.get("level") {
        None | Some(Value::Null) => Ok(None),
        Some(level) => LEVELS
            .iter()
            .position(|known| level.as_str() == Some(known.name()))
            .map(|level| Some(level as i64))
            .ok_or_else(|| Refused {
                status: 400,
                message: "level: all, keys or names".into(),
            }),
    }
}

// What a page holds of its database that is no block, as its one writing (docs/specs/database-behaviour.md)
fn database_field(body: &Value) -> Result<Option<String>, Refused> {
    match body.get("database") {
        None => Ok(None),
        Some(text) => text
            .as_str()
            .filter(|text| is_page_def(text))
            .map(|text| Some(text.to_owned()))
            .ok_or_else(|| Refused {
                status: 400,
                message: "database: not a page's definition".into(),
            }),
    }
}

// A page's scale, the board units of a millimetre: 0.001 to 1000 of them
fn scale_field(body: &Value) -> Result<Option<f64>, Refused> {
    match body.get("mm") {
        None | Some(Value::Null) => Ok(None),
        Some(scale) => scale
            .as_f64()
            .filter(|scale| (0.001..=1000.0).contains(scale))
            .map(Some)
            .ok_or_else(|| Refused {
                status: 400,
                message: "mm: not a number from 0.001 to 1000".into(),
            }),
    }
}

fn page_settings(body: &Value) -> Result<PageSettings, Refused> {
    let rgba = i64::from(u32::MAX);

    Ok(PageSettings {
        // A background is opaque: its opacity is ignored, so black seen through is not taken for none
        background: integer_field(body, "background", 0, rgba)?
            .map(|colour| if colour == 0 { 0 } else { colour | 0xff }),
        grid: integer_field(body, "grid", 0, MAX_GRID)?,
        grid_step: integer_field(body, "gridStep", 0, MAX_GRID_STEP)?
            .map(|step| zero_or_within(step, "gridStep", MIN_GRID_STEP..=MAX_GRID_STEP))
            .transpose()?,
        snap: switch_field(body, "snap")?,
        dark: switch_field(body, "dark")?,
        mm: scale_field(body)?,
        level: level_field(body)?,
        database: database_field(body)?,
        colours: named_list(body, "colours", MAX_PAGE_COLOURS, |entry, name| {
            Ok((name, needed(entry, "rgba", 0, rgba)?))
        })?,
        styles: named_list(body, "textStyles", MAX_PAGE_STYLES, |entry, name| {
            Ok((
                name,
                needed(entry, "font", 0, i64::from(MAX_FONT))?,
                needed(entry, "size", 8, 512)?,
                zero_or_within(
                    needed(entry, "lineHeight", 0, 200)?,
                    "lineHeight",
                    100..=200,
                )?,
            ))
        })?,
        guides: guides_field(body)?,
    })
}

// A page's settings written, those given alone
fn write_settings(
    connection: &Connection,
    id: i64,
    settings: &PageSettings,
) -> Result<(), DbError> {
    connection.execute(
        "UPDATE page SET background = coalesce(?2, background), grid = coalesce(?3, grid),
         grid_step = coalesce(?4, grid_step), snap = coalesce(?5, snap),
         dark = coalesce(?6, dark), mm = coalesce(?7, mm), level = coalesce(?8, level)
         WHERE id = ?1",
        params![
            id,
            settings.background,
            settings.grid,
            settings.grid_step,
            settings.snap.map(i64::from),
            settings.dark.map(i64::from),
            settings.mm,
            settings.level
        ],
    )?;

    if let Some(database) = &settings.database {
        connection.execute(
            "UPDATE page SET database = ?2, database_rev = database_rev + 1
             WHERE id = ?1 AND database <> ?2",
            params![id, database],
        )?;
    }

    // Its tables are as tall as what they show
    if settings.level.is_some() {
        crate::database::fit_page(connection, id)?;
    }

    // What is linked to a length is drawn again
    if settings.mm.is_some() {
        crate::variables::write_lengths(connection)?;
    }

    // Its colours and styles are variables of the project, in a group of its title
    // (docs/specs/variables-and-prefabs.md, item 13)
    if let Some(colours) = &settings.colours {
        crate::variables::write_page_colours(connection, id, colours)?;
    }

    if let Some(guides) = &settings.guides {
        connection.execute("DELETE FROM page_guide WHERE page = ?1", [id])?;

        for (ord, (axis, at)) in guides.iter().enumerate() {
            connection.execute(
                "INSERT INTO page_guide (page, ord, axis, at) VALUES (?1, ?2, ?3, ?4)",
                params![id, ord as i64, axis, at],
            )?;
        }
    }

    if let Some(styles) = &settings.styles {
        crate::variables::write_page_styles(connection, id, styles)?;
    }

    Ok(())
}

/// page_backgrounds
///
/// Args:    connection
/// Returns: the background (0xRRGGBB) of each page that has one, by its region
/// Purpose: the thumbnails painted on their page's background (docs/specs/page-settings.md)
pub fn page_backgrounds(
    connection: &Connection,
) -> Result<std::collections::HashMap<u32, u32>, DbError> {
    let backgrounds = connection
        .prepare_cached("SELECT region, background FROM page WHERE background <> 0")?
        .query_map([], |row| {
            Ok((row.get::<_, u32>(0)?, row.get::<_, u32>(1)? >> 8))
        })?
        .collect::<Result<_, _>>()?;

    Ok(backgrounds)
}

const SECTION_COLUMNS: &str = "id, name, colour, ord, parent";

fn section_row(row: &Row) -> rusqlite::Result<Value> {
    Ok(json!({
        "id": row.get::<_, i64>(0)?,
        "name": row.get::<_, String>(1)?,
        "colour": row.get::<_, i64>(2)?,
        "ord": row.get::<_, i64>(3)?,
        "parent": row.get::<_, i64>(4)?,
    }))
}

fn section_json(connection: &Connection, id: i64) -> Result<Option<Value>, DbError> {
    Ok(connection
        .query_row(
            &format!("SELECT {SECTION_COLUMNS} FROM section WHERE id = ?1"),
            [id],
            section_row,
        )
        .optional()?)
}

// Every section's id and parent, in the project's order
fn section_parents(connection: &Connection) -> Result<Vec<(i64, i64)>, DbError> {
    Ok(connection
        .prepare("SELECT id, parent FROM section ORDER BY ord, id")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?)
}

// A folder and every folder inside it, at any depth, the folder first
fn section_subtree(sections: &[(i64, i64)], id: i64) -> Vec<i64> {
    let mut found = vec![id];
    let mut at = 0;

    while at < found.len() {
        let holder = found[at];

        for &(child, parent) in sections {
            if parent == holder && !found.contains(&child) {
                found.push(child);
            }
        }

        at += 1;
    }

    found
}

// A section put right after its parent's last folder (at the project's end for the first level),
// every section numbered again in that order
fn place_section(connection: &Connection, id: i64, parent: i64) -> Result<(), DbError> {
    let sections = section_parents(connection)?;
    let mut order: Vec<i64> = sections
        .iter()
        .map(|&(other, _)| other)
        .filter(|&other| other != id)
        .collect();
    let at = if parent == 0 {
        order.len()
    } else {
        let inside = section_subtree(&sections, parent);
        order
            .iter()
            .rposition(|other| inside.contains(other))
            .map_or(order.len(), |last| last + 1)
    };
    order.insert(at, id);

    for (ord, section) in order.iter().enumerate() {
        connection.execute(
            "UPDATE section SET ord = ?2 WHERE id = ?1",
            params![section, ord as i64],
        )?;
    }

    Ok(())
}

// A page's description as a delete answers it, for its undo: its cards made plain
fn deleted_json(connection: &Connection, page: &PageRow, cards: &[i64]) -> Result<Value, DbError> {
    let mut value = page_json(page);
    let (database, _) = page_definition(connection, page.id)?;

    if let Some(fields) = value.as_object_mut() {
        fields.insert("cards".into(), json!(cards));

        if !database.is_empty() {
            fields.insert("database".into(), json!(database));
        }
    }

    Ok(value)
}

// A page given back (undo of a delete): its row as the description carried it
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
    let settings = match page_settings(page) {
        Ok(settings) => settings,
        Err(refusal) => return Ok(Err(refusal)),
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
        "INSERT INTO page (id, section, parent, ord, title, created, region, view_x, view_y, view_zoom, kind)
         VALUES (?1, ?2, ?3, ?4, ?5, coalesce(?6, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), ?7, ?8, ?9, ?10, ?11)",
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
            kind_of(page).unwrap_or(0),
        ],
    )?;

    write_settings(connection, id, &settings)?;

    // A variables page's sections and lines, with what followed them (docs/specs/variables-pages.md,
    // item 18)
    if let Some(lines) = page.get("lines").filter(|lines| lines.is_object()) {
        crate::lines::give_back(connection, id, lines)?;
    }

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
/// Args:    connection; body: `{ name, colour?, parent? }` for a new section, after its parent's
///          last folder (at the end for the first level); or a section given back whole,
///          `{ id, name, colour, parent, pages: [...], sections: [...] }` (undo of a delete), its
///          folders inside it given back the same way
/// Returns: the section as the description carries it; 404 when its parent is not a folder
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
    let parent = match integer_field(body, "parent", 0, i64::MAX) {
        Ok(parent) => parent.unwrap_or(0),
        Err(refusal) => return Ok(Err(refusal)),
    };
    let transaction = crate::db::nested(connection)?;

    if let Some(id) = id
        && section_json(&transaction, id)?.is_some()
    {
        return refused(409, "That section is there already.");
    }

    if parent != 0 && section_json(&transaction, parent)?.is_none() {
        return refused(404, "No such folder to hold it.");
    }

    transaction.execute(
        "INSERT INTO section (id, name, colour, ord, parent) VALUES (?1, ?2, ?3, 0, ?4)",
        params![id, name, colour, parent],
    )?;
    let section = transaction.last_insert_rowid();
    place_section(&transaction, section, parent)?;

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

    // Its folders, given back inside it with theirs
    for inner in body
        .get("sections")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let mut inner = inner.clone();

        if let Some(fields) = inner.as_object_mut() {
            fields.insert("parent".into(), json!(section));
        }

        if let Err(refusal) = create_section(&transaction, &inner)? {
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
/// Returns: the section deleted with its pages and its folders, each with theirs, as
///          create_section takes them back; 404 when there is none, 409 for the project's last
///          section of the first level. The pages' bricks stay in their regions, unseen, as a
///          deleted frame's inside does
pub fn delete_section(connection: &Connection, id: i64) -> Outcome {
    let Some(section) = section_json(connection, id)? else {
        return refused(404, "No such section.");
    };
    let first_level: i64 =
        connection.query_row("SELECT count(*) FROM section WHERE parent = 0", [], |row| {
            row.get(0)
        })?;

    if section["parent"] == json!(0) && first_level <= 1 {
        return refused(409, "The last section cannot be deleted.");
    }

    let transaction = crate::db::nested(connection)?;
    let sections = section_parents(&transaction)?;
    let deleted = deleted_section(&transaction, section, &sections)?;

    for gone in section_subtree(&sections, id) {
        transaction.execute("DELETE FROM page WHERE section = ?1", [gone])?;
        transaction.execute("DELETE FROM section WHERE id = ?1", [gone])?;
    }

    renumber_sections(&transaction)?;
    bump(&transaction)?;
    transaction.commit()?;

    Ok(Ok(deleted))
}

// A section about to be deleted, as its undo gives it back: its pages (their cards made plain) and
// its folders, each the same way
fn deleted_section(
    connection: &Connection,
    mut section: Value,
    sections: &[(i64, i64)],
) -> Result<Value, DbError> {
    let id = section["id"].as_i64().unwrap_or(0);
    let mut pages: Vec<Value> = Vec::new();

    for page in read_pages(connection, "section = ?1", id)? {
        let cards = unbind_cards(connection, page.region)?;
        pages.push(deleted_json(connection, &page, &cards)?);
    }

    let mut inner: Vec<Value> = Vec::new();

    for &(child, parent) in sections {
        if parent == id
            && child != id
            && let Some(found) = section_json(connection, child)?
        {
            inner.push(deleted_section(connection, found, sections)?);
        }
    }

    if let Some(fields) = section.as_object_mut() {
        fields.insert("pages".into(), Value::Array(pages));
        fields.insert("sections".into(), Value::Array(inner));
    }

    Ok(section)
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

/// create_page
///
/// Args:    connection; body: `{ section, title?, parent? }` for a new page, at the end of its
///          section or, with a parent, after the parent's last subpage; or a page given back whole,
///          `{ id, region, section, ... }` (undo of a delete), at the section's end
/// Returns: the page as the description carries it, a new one with a region of its own taken
///          from the groups' reservation (as a frame's inside is)
pub fn create_page(connection: &Connection, body: &Value) -> Outcome {
    let section = match integer_field(body, "section", 1, i64::MAX) {
        Ok(Some(section)) => section,
        Ok(None) => return refused(400, "section: missing"),
        Err(refusal) => return Ok(Err(refusal)),
    };

    if section_json(connection, section)?.is_none() {
        return refused(404, "No such section.");
    }

    let transaction = crate::db::nested(connection)?;

    let id = if body.get("id").is_some() {
        match restore_page(&transaction, body, section)? {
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
        let Some(kind) = kind_of(body) else {
            return refused(400, format!("kind: {}", KINDS.join(", ")));
        };
        let pages = read_pages(&transaction, "section = ?1", section)?;
        let mut order: Vec<i64> = pages.iter().map(|page| page.id).collect();
        // First when asked (the variables of before, docs/specs/variables-pages.md, item 19), else
        // after the parent and its subpages, or at the end
        let at = if body.get("first").and_then(Value::as_bool) == Some(true) {
            0
        } else if parent == 0 {
            order.len()
        } else {
            let Some(start) = order.iter().position(|&id| id == parent) else {
                return refused(400, "parent: not a page of that section");
            };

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
            "INSERT INTO page (section, parent, ord, title, region, kind)
             VALUES (?1, ?2, 0, ?3, ?4, ?5)",
            params![section, parent, title, region, kind],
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

// Whether a page lies under another, at any depth (a broken chain stops after every page)
fn is_under(pages: &[PageRow], id: i64, ancestor: i64) -> bool {
    let mut at = id;

    for _ in 0..pages.len() {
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

/// page_level
///
/// Args:    connection; id: a page's
/// Returns: its region and the level of detail of its tables (docs/specs/database-diagram.md, item
///          14); None when there is no such page
pub fn page_level(connection: &Connection, id: i64) -> Result<Option<(i64, Level)>, DbError> {
    Ok(connection
        .query_row(
            "SELECT region, level FROM page WHERE id = ?1",
            [id],
            |row| {
                let level: u8 = row.get(1)?;
                Ok((
                    row.get(0)?,
                    LEVELS.get(usize::from(level)).copied().unwrap_or_default(),
                ))
            },
        )
        .optional()?)
}

/// read_page_settings
///
/// Args:    connection; id: a page's
/// Returns: its settings alone, as update_page takes them back; null when there is no such page
/// Purpose: an agent's change of a page's style, and its undo (agents/page_style.rs)
pub fn read_page_settings(connection: &Connection, id: i64) -> Result<Value, DbError> {
    let (database, _) = page_definition(connection, id)?;

    Ok(read_pages(connection, "id = ?1", id)?
        .first()
        .map_or(Value::Null, |page| {
            json!({
                "database": database,
                "background": page.background,
                "grid": page.grid,
                "gridStep": page.grid_step,
                "snap": page.snap,
                "dark": page.dark,
                "mm": json_number(page.mm),
                "level": LEVELS[page.level].name(),
                "colours": page.colours,
                "textStyles": page.styles,
                "guides": page.guides,
            })
        }))
}

/// update_page
///
/// Args:    connection; id: the page's; body: `{ title?, view?: { x, y, zoom }, folded? }`
///          and its settings (docs/specs/page-settings.md), `{ background?, grid?, gridStep?, snap?,
///          colours?: [{ name, rgba }], textStyles?: [{ name, font, size, lineHeight }] }`, and its
///          guides (docs/specs/variables-and-prefabs.md, item 8), `guides?: [{ axis, at }]`; and what a
///          database page holds that is no block (docs/specs/database-behaviour.md), `database?`, with
///          `databaseRev?`, the one it was made from: 409 when it was written since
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

    let folded = match switch_field(body, "folded") {
        Ok(folded) => folded,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let settings = match page_settings(body) {
        Ok(settings) => settings,
        Err(refusal) => return Ok(Err(refusal)),
    };

    let Some(was) = read_pages(connection, "id = ?1", id)?.pop() else {
        return refused(404, "No such page.");
    };

    if settings.database.is_some() {
        if was.kind != DATABASE as usize {
            return refused(400, "database: not a database page");
        }

        if body
            .get("databaseRev")
            .is_some_and(|rev| rev.as_i64() != Some(was.database_rev))
        {
            return refused(409, "The page's database was changed meanwhile.");
        }
    }

    if let Some(folded) = folded {
        connection.execute(
            "UPDATE page SET folded = ?2 WHERE id = ?1",
            params![id, i64::from(folded)],
        )?;
        bump(connection)?;
    }

    if !settings.is_empty() {
        let transaction = crate::db::nested(connection)?;
        write_settings(&transaction, id, &settings)?;
        bump(&transaction)?;
        transaction.commit()?;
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
    let Some(page) = read_pages(connection, "id = ?1", id)?.pop() else {
        return refused(404, "No such page.");
    };
    let count: i64 = connection.query_row("SELECT count(*) FROM page", [], |row| row.get(0))?;

    if count <= 1 {
        return refused(409, "The last page cannot be deleted.");
    }

    let transaction = crate::db::nested(connection)?;
    let mut value = deleted_json(&transaction, &page, &[])?;
    // A whiteboard's lines, its blocks', go with it too (docs/specs/formulas.md, step 3)
    let lines = if page.kind == VARIABLES || crate::lines::has_lines(&transaction, id)? {
        Some(crate::lines::take_page(&transaction, id)?)
    } else {
        None
    };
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

        if let Some(lines) = lines {
            fields.insert("lines".into(), lines);
        }
    }

    Ok(Ok(value))
}

/// write_order
///
/// Args:    connection; body: `{ sections: [{ id, parent }...], pages: [{ id, section, parent }...] }`,
///          every section and every page of the project, in the order they are listed (a bare
///          section id stands for `{ id, parent: 0 }`, as older callers send them)
/// Returns: the notebook as it is now; 400 when the arrangement does not hold every section and
///          page once, or puts a folder in one that is not before it (so never in itself or in its
///          own folders), or a page under one that is not before it in its section. One request
///          for every move: a drag, its undo and its redo
pub fn write_order(connection: &Connection, body: &Value) -> Outcome {
    let Some(sections) = body.get("sections").and_then(Value::as_array) else {
        return refused(400, "sections: not a list");
    };
    let Some(pages) = body.get("pages").and_then(Value::as_array) else {
        return refused(400, "pages: not a list");
    };
    let mut folders: Vec<(i64, i64)> = Vec::with_capacity(sections.len());

    for entry in sections {
        let (id, parent) = match entry {
            Value::Object(_) => (
                entry.get("id").and_then(Value::as_i64),
                entry.get("parent").and_then(Value::as_i64).unwrap_or(0),
            ),
            _ => (entry.as_i64(), 0),
        };
        let Some(id) = id else {
            return refused(400, "sections: an entry is not an id or { id, parent }");
        };

        if parent != 0 && !folders.iter().any(|&(before, _)| before == parent) {
            return refused(400, "sections: a folder in one that is not before it");
        }

        folders.push((id, parent));
    }

    let sections: Vec<i64> = folders.iter().map(|&(id, _)| id).collect();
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

        if parent != 0
            && !placed
                .iter()
                .any(|(other, other_section, _)| *other == parent && *other_section == section)
        {
            return refused(400, "pages: a parent is not before its page in its section");
        }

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

    for (ord, (id, parent)) in folders.iter().enumerate() {
        transaction.execute(
            "UPDATE section SET ord = ?2, parent = ?3 WHERE id = ?1",
            params![id, ord as i64, parent],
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
///          item 4): titled as its first card, under the page holding that card, at any depth
///          (docs/specs/page-tree-nesting.md), each listed after its parent. The frames are then
///          its cards, their titles its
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
    // card on a region no page shows) goes under the first page
    let mut left = cards;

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
            add_card_page(connection, section, holding, region, &text)?;
        }

        if waiting.len() == before {
            for (region, text, _, _) in waiting {
                add_card_page(connection, section, 0, region, &text)?;
            }

            break;
        }

        left = waiting;
    }

    // Each page listed after its parent, in the order they were made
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
        children.sort_unstable();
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
