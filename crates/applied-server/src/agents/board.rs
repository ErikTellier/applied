// The whiteboards as agents see and change them (docs/specs/mcp.md, Key functionality 4 and 5):
// bricks and arrows named in words (a "box" with a "diamond" shape, a "blue" fill, an arrow from a
// brick's "right" side), in the page's own coordinates rather than the board's, and changes
// written through the page's own format and checks (changes.rs), so a brick an agent makes is one
// a person could have drawn. Every write records what it touched (journal.rs) and lays the layout
// frames it touched out again (layout.rs).

use crate::changes::MAX_FRAME_DEPTH;
use crate::clips::{ClipBox, Clips, cuts, hides};
use crate::colours::colour_id;
use std::collections::{BTreeMap, BTreeSet, HashMap};

use applied_contracts::arrow::{
    ARROW_THIN, ArrowFields, HEAD_ARROW, HEAD_KINDS, HEAD_NONE, ROUTE_ELBOW, ROUTE_STRAIGHT,
    SIDE_E, SIDE_N, SIDE_S, SIDE_W,
};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, BRICK_COLORS, BRICK_FILLS, MAX_BRICK_SIDE, MAX_NAME_LENGTH,
    MAX_TEXT_LENGTH, MAX_USUAL_SIDE, MIN_BRICK_SIDE, Paints, SHAPE_CARD, SHAPE_DIAMOND,
    SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_GRID, SHAPE_ICON, SHAPE_IMAGE, SHAPE_NOTE, SHAPE_RECTANGLE,
    SHAPE_STROKE, SHAPE_TEXT, SIZING_FILL, SIZING_FIXED, SIZING_HUG, hex_of, parse_hex,
    text_size_code, text_units,
};
use applied_contracts::change::{BrickFields, BrickRef, MAX_BATCH, parse_changes};
use applied_contracts::chunk::cell_of;
use applied_contracts::layout::{
    LAYOUT_COLUMN, LAYOUT_GRID, LAYOUT_NONE, LAYOUT_RADIAL, LAYOUT_ROW, Layout, Sizes,
    is_graph_mode, sizes_of, stored_sizes, unpack_layout,
};
use applied_contracts::look::{
    CORNERS_LARGE, CORNERS_PILL, DEFAULT_LOOK, FIGURE_NONE, FreeLook, Look, LookBox, NO_LOOK,
    PILL_RADIUS, anchor_on, drawn_look, free_look_of, min_side_of, pack_free_look, pack_look,
};
use applied_contracts::rich_text::has_rich_text;
use rusqlite::{Connection, params};
use serde_json::{Map, Value, json};

use super::grids::{apply_grid, grid_view, height_of, no_grid};
use super::journal::{Recorder, brick_difference, read_arrow, record};
use super::layout::{hugged_box, relayout};
use super::layout_args::{apply_child, child_view, layout_named, layout_view, suit_sizes};
use super::page_style::page_style;
use super::play_args::{apply_play, link_given, play_view, write_links};
use super::prefab_tools::{CopyTree, copy_tree, placed_root, read_copies};
use super::text_looks::{LETTERING, apply_pins, text_looks_view};
use super::tree::Touch;
use super::visual::{
    TextStyle, apply_sizing, apply_visual, arrow_visual, arrow_visual_view, hugs_text, icon_given,
    picture_size, text_styles, visual_view,
};
use super::{
    Page, Region, ToolError, ToolResult, flag_arg, integer_arg, number_arg, refuse,
    required_integer, text_arg, whiteboard_of,
};
use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::{BRICK_COLUMNS, SavedBatch, apply_changes_with, brick_of_row, read_brick};
use crate::lettering::{
    FREE_TEXT_PADDING, TEXT_PADDING, TextFont, layout_text, line_ratio, written_width,
};
use crate::prefabs::Parts;

/// The most objects one call changes: a larger job takes several calls.
pub const MAX_OBJECTS: usize = 2_000;

/// The most objects read_whiteboard gives at once.
pub const READ_LIMIT: i64 = 500;

/// Two places closer than this are the same (as the front's layouts compare them).
pub use crate::containers::SAME;

/// The fills' names, by their index in BRICK_FILLS.
pub const FILL_NAMES: [&str; 8] = [
    "white", "grey", "blue", "green", "yellow", "orange", "pink", "violet",
];

/// The lines' and texts' colours' names, by their index in BRICK_COLORS.
pub const COLOR_NAMES: [&str; 8] = [
    "ink", "grey", "blue", "green", "amber", "orange", "red", "violet",
];

/// The sides' names, by their number (SIDE_N to SIDE_W).
pub const SIDE_NAMES: [&str; 4] = ["top", "right", "bottom", "left"];

/// The heads' names, by their number (HEAD_NONE to HEAD_ZERO_OR_MANY).
pub const HEAD_NAMES: [&str; 14] = [
    "none",
    "arrow",
    "open arrow",
    "triangle",
    "diamond",
    "open diamond",
    "dot",
    "circle",
    "bar",
    "many",
    "one",
    "zero or one",
    "one or many",
    "zero or many",
];

/// The routes' names, by their number (ROUTE_ELBOW to ROUTE_CURVED).
pub const ROUTE_NAMES: [&str; 3] = ["elbow", "straight", "curved"];

/// The layouts' names, by their mode (LAYOUT_NONE to LAYOUT_RADIAL).
pub const LAYOUT_NAMES: [&str; 7] = ["none", "column", "row", "grid", "tree", "layers", "radial"];

/// The shapes a box may take, by name: the figures last (docs/specs/more-shapes.md).
pub const BOX_SHAPES: [&str; 15] = [
    "rectangle",
    "rounded",
    "pill",
    "parallelogram",
    "hexagon",
    "ellipse",
    "diamond",
    "triangle",
    "star",
    "cross",
    "arrow",
    "callout",
    "document",
    "cylinder",
    "cloud",
];

// A new box's size before it fits its text, and the widest it grows to by itself
const BOX_MIN: (f64, f64) = (120.0, 56.0);
const BOX_MAX_WIDTH: f64 = 240.0;
// A new note's (a sticky note's) side, as a click makes one
const NOTE_SIDE: f64 = 200.0;
// A new frame's size, as a click makes one
const FRAME_SIZE: (f64, f64) = (800.0, 600.0);
// An icon's side, as the library places one, and a picture's widest (images.ts, IMAGE_MAX_WIDTH)
const ICON_SIDE: f64 = 64.0;
const PICTURE_WIDTH: f64 = 800.0;
// A page card's size, as a page dropped on a whiteboard makes one
const CARD_SIZE: (f64, f64) = (320.0, 200.0);
// How far below a page's content new things go, and how far apart along it
const BELOW_CONTENT: f64 = 80.0;
const ALONG_GAP: f64 = 40.0;
// The text size of a new box, a frame (M) and a note (L), by index in TEXT_SIZES
const BOX_TEXT_SIZE: u8 = 1;
const NOTE_TEXT_SIZE: u8 = 2;
// A frame's border colour (Grey) and a note's fill (Yellow), as the front makes them
const FRAME_COLOR: u8 = 1;
const NOTE_FILL: u8 = 4;
const BORDER_NONE: u8 = 0;
const BORDER_THIN: u8 = 1;

/// save_changes_json
///
/// Args:    connection: in the step's transaction; recorder: the step's, if it is journalled;
///          changes: in the page's format (the JSON /v1/board/changes takes)
/// Returns: what was created, by reference; the changes checked as the page's are, those that
///          change or delete a brick or an arrow recorded first
pub fn save_changes_json(
    connection: &Connection,
    recorder: Option<&mut Recorder>,
    changes: Vec<Value>,
) -> Result<SavedBatch, ToolError> {
    save_changes_json_with(connection, recorder, changes, &Parts::default())
}

/// save_changes_json_with
///
/// Args:    as save_changes_json; parts: the bricks created that are a prefab's copy's, by
///          reference, with the original's brick each follows
/// Returns: as save_changes_json
pub fn save_changes_json_with(
    connection: &Connection,
    mut recorder: Option<&mut Recorder>,
    changes: Vec<Value>,
    parts: &Parts,
) -> Result<SavedBatch, ToolError> {
    if changes.is_empty() {
        return Ok(SavedBatch {
            seq: 0,
            ids: Vec::new(),
        });
    }

    let mut arrow_refs: BTreeSet<String> = BTreeSet::new();

    for change in &changes {
        let arrow = change.get("kind").and_then(Value::as_str) == Some("arrow");
        let op = change.get("op").and_then(Value::as_str);

        if let Some(recorder) = recorder.as_deref_mut()
            && matches!(op, Some("update" | "delete"))
            && let Some(id) = change.get("id").and_then(Value::as_i64)
        {
            if arrow {
                recorder.touch_arrow(connection, id)?;
            } else {
                recorder.touch_brick(connection, id)?;
            }
        }

        if arrow
            && op == Some("create")
            && let Some(reference) = change.get("ref").and_then(Value::as_str)
        {
            arrow_refs.insert(reference.to_owned());
        }
    }

    let mut parsed = Vec::with_capacity(changes.len());

    for chunk in changes.chunks(MAX_BATCH) {
        match parse_changes(&json!({ "changes": chunk })) {
            Ok(checked) => parsed.extend(checked),
            Err(refused) => return refuse(format!("A change was refused: {}", refused.0)),
        }
    }

    let saved = apply_changes_with(connection, &parsed, parts)?;

    if let Some(recorder) = recorder {
        for (reference, id) in &saved.ids {
            if arrow_refs.contains(reference) {
                recorder.created_arrow(*id);
            } else {
                recorder.created_brick(*id);
            }
        }
    }

    Ok(saved)
}

/// bricks_in
///
/// Args:    connection; min, max: a box on the board; filter: more SQL conditions (" AND ...")
/// Returns: the bricks whose top-left corner lies in the box, by id, read through the cells'
///          index
pub fn bricks_in(
    connection: &Connection,
    min: (f64, f64),
    max: (f64, f64),
    filter: &str,
) -> Result<Vec<(i64, BrickFields)>, ToolError> {
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {BRICK_COLUMNS} FROM brick
         WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
           AND x >= ?5 AND x <= ?6 AND y >= ?7 AND y <= ?8{filter}
         ORDER BY id"
    ))?;
    let rows = statement
        .query_map(
            params![
                cell_of(min.1),
                cell_of(max.1),
                cell_of(min.0),
                cell_of(max.0),
                min.0,
                max.0,
                min.1,
                max.1
            ],
            |row| Ok((row.get::<_, i64>(0)?, brick_of_row(row, 1)?)),
        )?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(rows)
}

/// content_bounds
///
/// Args:    connection; region: a page's
/// Returns: the box its bricks cover, in the board's units, None when it holds none
pub fn content_bounds(
    connection: &Connection,
    region: &Region,
) -> Result<Option<(f64, f64, f64, f64)>, ToolError> {
    let bounds: (Option<f64>, Option<f64>, Option<f64>, Option<f64>) = connection.query_row(
        "SELECT min(x), min(y), max(x + width), max(y + height) FROM brick
         WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
           AND x >= ?5 AND x < ?6 AND y >= ?7 AND y < ?8",
        params![
            cell_of(region.min.1),
            cell_of(region.max.1),
            cell_of(region.min.0),
            cell_of(region.max.0),
            region.min.0,
            region.max.0,
            region.min.1,
            region.max.1
        ],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
    )?;

    Ok(match bounds {
        (Some(min_x), Some(min_y), Some(max_x), Some(max_y)) => Some((min_x, min_y, max_x, max_y)),
        _ => None,
    })
}

/// Placer
///
/// Usage:  where the next thing an agent adds without a place goes on a page: below what the page
/// holds, from its left edge, each one after the last along a row.
pub struct Placer {
    x: f64,
    y: f64,
}

impl Placer {
    /// new
    ///
    /// Args:    connection; region: the page's
    /// Returns: the placer, at the left of the page's content and below it (the page's origin on
    ///          an empty page)
    pub fn new(connection: &Connection, region: &Region) -> Result<Self, ToolError> {
        Ok(match content_bounds(connection, region)? {
            Some((min_x, _, _, max_y)) => Self {
                x: min_x,
                y: max_y + BELOW_CONTENT,
            },
            None => Self {
                x: region.origin.0,
                y: region.origin.1,
            },
        })
    }

    /// next
    ///
    /// Args:    width: what is placed
    /// Returns: its top-left corner, on the board
    pub fn next(&mut self, width: f64) -> (f64, f64) {
        let at = (self.x, self.y);
        self.x += width + ALONG_GAP;
        at
    }
}

/// fill_named
///
/// Args:    connection: in the step's transaction; name: a fill's name, or any colour as
///          `#RRGGBB` or `#RRGGBBAA` (docs/specs/free-values.md)
/// Returns: its index: the theme's, or the board's own, numbered when new; or a refusal listing
///          the names
pub fn fill_named(connection: &Connection, name: &str) -> Result<u8, ToolError> {
    painted(connection, name, &FILL_NAMES, &BRICK_FILLS, "fill")
}

/// color_named
///
/// Args:    connection: in the step's transaction; name: a colour's name, or any colour as a hex
/// Returns: its index: the theme's, or the board's own, numbered when new; or a refusal listing
///          the names
pub fn color_named(connection: &Connection, name: &str) -> Result<u8, ToolError> {
    painted(connection, name, &COLOR_NAMES, &BRICK_COLORS, "color")
}

// A colour by its name in the theme, or by its hex: one the theme holds keeps its index
fn painted(
    connection: &Connection,
    name: &str,
    names: &[&str],
    theme: &[u32],
    what: &str,
) -> Result<u8, ToolError> {
    // A colour variable: the brick paints with its own colour, and follows it
    // (docs/specs/variables-and-prefabs.md, item 47)
    if name.trim().starts_with('$') {
        return match crate::variables::variable_named(connection, name.trim())? {
            Some(crate::variables::Variable {
                colour: Some(colour),
                ..
            }) => Ok(colour),
            _ => refuse(format!(
                "{what}: \"{name}\" is no colour variable (read_variables lists them)"
            )),
        };
    }

    if name.trim().starts_with('#') {
        let Some(rgba) = parse_hex(name.trim()) else {
            return refuse(format!(
                "{what}: \"{name}\" is not a colour: give #RRGGBB, #RRGGBBAA or one of {}",
                names.join(", ")
            ));
        };

        return Ok(colour_id(connection, rgba, theme)?);
    }

    named(name, names, what)
        .map_err(|refused| ToolError(format!("{}, or any colour as #RRGGBB", refused.0)))
}

/// head_named
///
/// Args:    name: a head's name
/// Returns: its number, or a refusal listing the names
pub fn head_named(name: &str) -> Result<u8, ToolError> {
    let head = named(name, &HEAD_NAMES, "head")?;
    debug_assert!(head < HEAD_KINDS);
    Ok(head)
}

/// route_named
///
/// Args:    name: a route's name
/// Returns: its number, or a refusal listing the names
pub fn route_named(name: &str) -> Result<u8, ToolError> {
    named(name, &ROUTE_NAMES, "route")
}

/// side_named
///
/// Args:    name: a side's name
/// Returns: its number, or a refusal listing the names
pub fn side_named(name: &str) -> Result<u8, ToolError> {
    named(name, &SIDE_NAMES, "side")
}

pub(super) fn named(name: &str, names: &[&str], what: &str) -> Result<u8, ToolError> {
    let wanted = name.trim().to_lowercase().replace(['_', '-'], " ");

    match names.iter().position(|candidate| *candidate == wanted) {
        Some(index) => Ok(index as u8),
        None => refuse(format!(
            "{what}: \"{name}\" is not one of {}",
            names.join(", ")
        )),
    }
}

/// shape_named
///
/// Args:    name: one of BOX_SHAPES
/// Returns: the brick's shape and look, or a refusal listing the names
pub fn shape_named(name: &str) -> Result<(u8, u32), ToolError> {
    let look = |look: Look| pack_look(look);
    let base = DEFAULT_LOOK;

    Ok(match named(name, &BOX_SHAPES, "shape")? {
        0 => (SHAPE_RECTANGLE, NO_LOOK),
        1 => (
            SHAPE_RECTANGLE,
            look(Look {
                corners: CORNERS_LARGE,
                ..base
            }),
        ),
        2 => (
            SHAPE_RECTANGLE,
            look(Look {
                corners: CORNERS_PILL,
                ..base
            }),
        ),
        3 => (SHAPE_RECTANGLE, look(Look { slant: 1, ..base })),
        4 => (SHAPE_RECTANGLE, look(Look { points: 2, ..base })),
        5 => (SHAPE_ELLIPSE, NO_LOOK),
        6 => (SHAPE_DIAMOND, NO_LOOK),
        index => (
            SHAPE_RECTANGLE,
            pack_free_look(FreeLook {
                // The figures in BOX_SHAPES' order from "triangle" (docs/specs/more-shapes.md)
                figure: index as u32 - 6,
                ..free_look_of(NO_LOOK)
            }),
        ),
    })
}

// A box's shape's name, from its shape and look
fn shape_name(shape: u8, look: u32) -> &'static str {
    match shape {
        SHAPE_ELLIPSE => "ellipse",
        SHAPE_DIAMOND => "diamond",
        _ => {
            // Free values (docs/specs/free-values.md) named by what they draw
            let look = free_look_of(look);

            if look.figure != FIGURE_NONE {
                BOX_SHAPES
                    .get(look.figure as usize + 6)
                    .copied()
                    .unwrap_or("rectangle")
            } else if look.points != 0 {
                "hexagon"
            } else if look.slant != 0 {
                "parallelogram"
            } else if look.radius == PILL_RADIUS {
                "pill"
            } else if look.radius >= 16 {
                "rounded"
            } else {
                "rectangle"
            }
        }
    }
}

/// fit_box
///
/// Args:    text, text_size: a box's text and its size (index in TEXT_SIZES); shape, look: its
///          shape and look (a pill, hexagon or parallelogram is wider by its ends); least: the
///          size it keeps at least; lettered: its font, its line height and its look's words
/// Returns: the size that holds its text: as wide as its longest line (up to a few words more
///          than a short label), then as tall as its lines at that width, on 8 units
/// Purpose: a box an agent adds fits its text, as one a person types in grows to it
pub fn fit_box(
    text: &str,
    text_size: u8,
    shape: u8,
    look: u32,
    least: (f64, f64),
    lettered: TextFont,
) -> (f64, f64) {
    // A size code: a preset's index or a size of its own (docs/specs/free-values.md)
    let font = text_units(text_size);
    let line_height = font * line_ratio(lettered.line_height);

    if shape == SHAPE_TEXT {
        let longest = text
            .split('\n')
            .map(|line| written_width(lettered, line).unwrap_or(0.0) * font)
            .fold(0.0, f64::max);
        let lines = lettered.looks.most(text.split('\n').count()).max(1) as f64;

        return (
            on_eight(longest + 2.0 * FREE_TEXT_PADDING + 1.0)
                .clamp(MIN_BRICK_SIDE / 4.0, MAX_BRICK_SIDE),
            on_eight(lines * line_height + 2.0 * FREE_TEXT_PADDING).min(MAX_BRICK_SIDE),
        );
    }

    let share = match shape {
        SHAPE_ELLIPSE => std::f64::consts::FRAC_1_SQRT_2,
        SHAPE_DIAMOND => 0.5,
        _ => 1.0,
    };
    let longest = text
        .split('\n')
        .map(|paragraph| {
            let words: Vec<&str> = paragraph.split_whitespace().collect();
            written_width(lettered, &words.join(" ")).unwrap_or(0.0) * font
        })
        .fold(0.0, f64::max);
    let wanted = ((longest + 2.0 * TEXT_PADDING) / share + 0.01).ceil();
    let widest = (BOX_MAX_WIDTH / share).max(least.0);
    let width = on_eight(wanted.clamp(least.0, widest)).min(MAX_BRICK_SIDE);
    let lines = layout_text(
        text,
        text_size,
        width,
        MAX_BRICK_SIDE,
        shape,
        ALIGN_CENTER,
        lettered,
    )
    .map_or(1, |layout| layout.lines.len().max(1)) as f64;
    let height = ((lines * line_height + 2.0 * TEXT_PADDING + line_height / 2.0) / share).ceil();
    let height = on_eight(height.max(least.1)).min(MAX_BRICK_SIDE);
    // A pill's round ends, a hexagon's points and a parallelogram's slant take half the height
    // on each side, where the text is not drawn: the box is as much wider
    let ends = free_look_of(look);
    let width = if ends.radius == PILL_RADIUS || ends.points != 0 || ends.slant != 0 {
        on_eight((width + height).max(least.0)).min(MAX_BRICK_SIDE)
    } else {
        width
    };

    (width, height)
}

// A length rounded up to 8 units
fn on_eight(value: f64) -> f64 {
    (value / 8.0).ceil() * 8.0
}

/// anchor_point
///
/// Args:    brick: a brick's values; side: one of its sides
/// Returns: the middle of that side, on its outline, as an arrow's end anchored there lies
pub fn anchor_point(brick: &BrickFields, side: u8) -> (f64, f64) {
    anchor_at(brick, side, 0.5)
}

// The point at `at` (0 to 1) along one of a brick's sides, on its outline, where an arrow's end
// anchored there lies
fn anchor_at(brick: &BrickFields, side: u8, at: f64) -> (f64, f64) {
    let look = brick.look.unwrap_or(NO_LOOK);

    if let Some(look) = drawn_look(brick.shape, look) {
        let point = anchor_on(
            LookBox {
                x: brick.x,
                y: brick.y,
                width: brick.width,
                height: brick.height,
            },
            look,
            side,
            at,
        );
        return (point.x, point.y);
    }

    match side {
        SIDE_N => (brick.x + at * brick.width, brick.y),
        SIDE_E => (brick.x + brick.width, brick.y + at * brick.height),
        SIDE_S => (brick.x + at * brick.width, brick.y + brick.height),
        _ => (brick.x, brick.y + at * brick.height),
    }
}

/// facing_sides
///
/// Args:    from, to: two bricks' values
/// Returns: the sides an arrow between them leaves and reaches: across when they lie more side by
///          side than one above the other, down or up otherwise
pub fn facing_sides(from: &BrickFields, to: &BrickFields) -> (u8, u8) {
    let dx = (to.x + to.width / 2.0) - (from.x + from.width / 2.0);
    let dy = (to.y + to.height / 2.0) - (from.y + from.height / 2.0);

    if dx.abs() > dy.abs() {
        if dx >= 0.0 {
            (SIDE_E, SIDE_W)
        } else {
            (SIDE_W, SIDE_E)
        }
    } else if dy >= 0.0 {
        (SIDE_S, SIDE_N)
    } else {
        (SIDE_N, SIDE_S)
    }
}

// A number as JSON: whole when it is, to a hundredth otherwise
pub(super) fn number(value: f64) -> Value {
    let rounded = (value * 100.0).round() / 100.0;

    if rounded.fract() == 0.0 && rounded.abs() < 9.0e15 {
        json!(rounded as i64)
    } else {
        json!(rounded)
    }
}

/// fill_view
///
/// Args:    fill: a paint; paints: the board's colours
/// Returns: its name as a fill, or its hex when it is a colour of the board's own
pub fn fill_view(fill: u8, paints: &Paints) -> Value {
    FILL_NAMES
        .get(usize::from(fill))
        .map_or_else(|| json!(hex_of(paints.fill(fill))), |name| json!(name))
}

/// brick_view
///
/// Args:    id, brick: a brick; region: its page's; frame: the frame holding it, if one; cards:
///          the pages shown by region (a frame showing one is a page card); paints: the board's
///          colours, a colour of its own given by its hex (docs/specs/free-values.md); styles: the
///          page's text styles; clips: what the frames above it let show of it (clips.rs)
/// Returns: the brick as agents read it, in the page's coordinates, each setting that is not its
///          default named as edit_whiteboard takes it (visual.rs)
#[allow(clippy::too_many_arguments)]
pub fn brick_view(
    id: i64,
    brick: &BrickFields,
    region: &Region,
    frame: Option<(i64, &BrickFields)>,
    cards: &HashMap<u32, i64>,
    paints: &Paints,
    styles: &[TextStyle],
    clips: &[ClipBox],
) -> Value {
    let inside = brick.inside.unwrap_or(0);
    let kind = match brick.shape {
        SHAPE_NOTE => "note",
        SHAPE_TEXT => "text",
        SHAPE_CARD => "card",
        SHAPE_FRAME => "frame",
        SHAPE_STROKE => "stroke",
        SHAPE_IMAGE => "image",
        SHAPE_ICON => "icon",
        SHAPE_GRID => "table",
        _ => "box",
    };
    let mut value = Map::new();
    value.insert("id".into(), json!(id));
    value.insert("kind".into(), json!(kind));

    if let Some((kind, name)) = super::database::database_block(brick) {
        value.insert("kind".into(), json!(kind));
        value.insert("name".into(), json!(name));
        value.insert(
            "note".into(),
            json!("Of the page's database: read_database, edit_database."),
        );
    } else if kind == "box" {
        value.insert(
            "shape".into(),
            json!(shape_name(brick.shape, brick.look.unwrap_or(NO_LOOK))),
        );
    }

    if !brick.name.is_empty() {
        value.insert("name".into(), json!(brick.name));
    }

    if brick.shape == SHAPE_GRID {
        grid_view(brick, paints, &mut value);
    } else if !brick.text.is_empty() && !matches!(brick.shape, SHAPE_STROKE | SHAPE_ICON) {
        value.insert(
            "text".into(),
            json!(crate::text_links::to_words(&brick.text)),
        );
    }

    if brick.rich == Some(true) {
        value.insert("rich".into(), json!(true));
    }

    // One out of its frame's layout has its place from the frame's corner, as it is given
    // (docs/specs/layouts-without-limits.md, item 8)
    let origin = frame
        .filter(|(_, frame)| brick.absolute && frame.layout.unwrap_or(0) != 0)
        .map(|(_, frame)| (frame.x, frame.y));
    let (left, top) = origin.unwrap_or(region.origin);
    value.insert("x".into(), number(brick.x - left));
    value.insert("y".into(), number(brick.y - top));

    if origin.is_some() {
        value.insert("position".into(), json!("absolute"));
    }

    value.insert("width".into(), number(brick.width));
    value.insert("height".into(), number(brick.height));

    if matches!(kind, "box" | "note" | "frame") || brick.shape == SHAPE_GRID {
        value.insert("fill".into(), fill_view(brick.fill, paints));
    }

    if brick.color != 0 {
        value.insert(
            "color".into(),
            COLOR_NAMES.get(usize::from(brick.color)).map_or_else(
                || json!(hex_of(paints.color(brick.color))),
                |name| json!(name),
            ),
        );
    }

    if !matches!(kind, "stroke" | "image" | "icon") {
        value.insert(
            "textSize".into(),
            number(text_units(text_size_code(brick.text_size, brick.text_px))),
        );
    }

    if brick.dashed {
        value.insert("dashed".into(), json!(true));
    }

    if let Some(layout) = brick.layout.filter(|&layout| layout != 0)
        && kind == "frame"
    {
        value.insert("layout".into(), layout_view(layout, &brick.layout_more));
    }

    child_view(brick, &mut value);
    text_looks_view(brick, &mut value);
    play_view(brick, &mut value);

    if brick.clip && kind == "frame" {
        value.insert("clip".into(), json!(true));
    }

    visual_view(brick, paints, styles, &mut value);

    if kind == "card"
        && let Some(page) = cards.get(&inside)
    {
        value.insert("page".into(), json!(page));
    }

    if let Some((frame, _)) = frame {
        value.insert("frame".into(), json!(frame));
    }

    // A part of it, or all of it, is hidden by a frame that clips (item 14)
    let place = (brick.x, brick.y, brick.width, brick.height, brick.angle);

    if hides(clips) {
        value.insert("hiddenByFrame".into(), json!(true));
    } else if cuts(clips, place) {
        value.insert("clipped".into(), json!(true));
    }

    if brick.hidden {
        value.insert("hidden".into(), json!(true));
    }

    if brick.locked {
        value.insert("locked".into(), json!(true));
    }

    Value::Object(value)
}

// How far inside a brick's box a line must pass to count as crossing it: a line along its edge,
// or touching its corner, does not
const CROSS_INSET: f64 = 2.0;
// Two coordinates this close are the same, for lines squared off
const ALIGNED: f64 = 1e-6;

// An arrow's line as applied draws it, its points, and the ids of the bricks it crosses
type Drawn = (Vec<(f64, f64)>, Vec<i64>);

// An arrow's line as applied draws it, start to end, when the server knows it: a straight
// arrow's, or an elbow's through its stored bends (a Layers lane, a route shaped by hand), each
// join to an end that is not in line with its bend squared off along the end's side, as the page
// routes it (docs/specs/arrow-shaping.md). None for a computed elbow or a curve, which the page
// routes itself around the bricks in its way (docs/specs/routing-around-bricks.md), and for an
// end on another arrow or on a brick not found.
fn arrow_line(
    arrow: &ArrowFields,
    brick_of: &mut dyn FnMut(i64) -> Option<BrickFields>,
) -> Option<Vec<(f64, f64)>> {
    let straight = arrow.route == ROUTE_STRAIGHT;

    if !straight && !(arrow.route == ROUTE_ELBOW && arrow.bends.len() >= 2) {
        return None;
    }

    let mut end_of = |end: &applied_contracts::arrow::ArrowEnd| -> Option<(f64, f64)> {
        if end.arrow.is_some() {
            return None;
        }

        match end.brick {
            Some(id) => brick_of(id as i64).map(|brick| anchor_at(&brick, end.side, end.at)),
            None => Some((end.x, end.y)),
        }
    };
    let (mut start, mut end) = (end_of(&arrow.start)?, end_of(&arrow.end)?);

    // A carried end's place is its offset from the other end's (docs/specs/free-anchors.md)
    if arrow.start.carried {
        start = (end.0 + arrow.start.x, end.1 + arrow.start.y);
    } else if arrow.end.carried {
        end = (start.0 + arrow.end.x, start.1 + arrow.end.y);
    }

    if straight {
        return Some(vec![start, end]);
    }

    let apart =
        |a: (f64, f64), b: (f64, f64)| (a.0 - b.0).abs() > ALIGNED && (a.1 - b.1).abs() > ALIGNED;
    // An anchored end on its top or bottom leaves and arrives up and down
    let upright = |end: &applied_contracts::arrow::ArrowEnd| {
        end.brick.is_some() && (end.side == SIDE_N || end.side == SIDE_S)
    };
    let bends: Vec<(f64, f64)> = arrow
        .bends
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&[x, y]| (x, y))
        .collect();
    let mut line = vec![start];
    let mut last = start;

    for (k, &bend) in bends.iter().enumerate() {
        if apart(last, bend) {
            line.push(if k == 0 && upright(&arrow.start) {
                (last.0, bend.1)
            } else {
                (bend.0, last.1)
            });
        }

        line.push(bend);
        last = bend;
    }

    if apart(last, end) {
        line.push(if upright(&arrow.end) {
            (end.0, last.1)
        } else {
            (last.0, end.1)
        });
    }

    line.push(end);
    Some(line)
}

// The bricks among `bricks` a line passes through, by their boxes: their ids, but the arrow's own
// two bricks', frames' (containers behind it), strokes' and hidden ones'
fn crossed(line: &[(f64, f64)], arrow: &ArrowFields, bricks: &[(i64, BrickFields)]) -> Vec<i64> {
    let own = [arrow.start.brick, arrow.end.brick];

    bricks
        .iter()
        .filter(|(id, brick)| {
            brick.shape != SHAPE_FRAME
                && brick.shape != SHAPE_STROKE
                && !brick.hidden
                && !own.contains(&Some(*id as u64))
                && brick.width > CROSS_INSET * 2.0
                && brick.height > CROSS_INSET * 2.0
        })
        .filter(|(_, brick)| {
            let inner = (
                brick.x + CROSS_INSET,
                brick.y + CROSS_INSET,
                brick.x + brick.width - CROSS_INSET,
                brick.y + brick.height - CROSS_INSET,
            );

            line.windows(2)
                .any(|pair| segment_enters(pair[0], pair[1], inner))
        })
        .map(|(id, _)| *id)
        .collect()
}

// Whether the segment from a to b passes through the inside of a box (left, top, right, bottom):
// its part within the box, clipped by Liang and Barsky's method, has a length
fn segment_enters(a: (f64, f64), b: (f64, f64), inner: (f64, f64, f64, f64)) -> bool {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let (mut low, mut high) = (0.0_f64, 1.0_f64);

    for (p, q) in [
        (-dx, a.0 - inner.0),
        (dx, inner.2 - a.0),
        (-dy, a.1 - inner.1),
        (dy, inner.3 - a.1),
    ] {
        if p == 0.0 {
            if q <= 0.0 {
                return false;
            }
        } else {
            let r = q / p;

            if p < 0.0 {
                low = low.max(r);
            } else {
                high = high.min(r);
            }
        }
    }

    low < high
}

/// arrow_view
///
/// Args:    id, arrow: an arrow; region: its page's; drawn: the line applied draws for it and the
///          bricks it passes through, when the server knows them (None otherwise); paints: the
///          board's, to give a colour of the board's own by its hex
/// Returns: the arrow as agents read it: its ends (a brick and a side, another arrow, or a point
///          of the page), its label, route, dash and heads, and its path: the line's points and
///          the bricks it crosses, or "auto" for a route the page draws around the bricks itself
pub fn arrow_view(
    id: i64,
    arrow: &ArrowFields,
    region: &Region,
    drawn: Option<&Drawn>,
    paints: &Paints,
) -> Value {
    let end = |end: &applied_contracts::arrow::ArrowEnd| -> Value {
        if let Some(brick) = end.brick {
            json!({ "brick": brick, "side": SIDE_NAMES[usize::from(end.side).min(3)] })
        } else if let Some(host) = end.arrow {
            json!({ "arrow": host })
        } else {
            json!({ "x": number(end.x - region.origin.0), "y": number(end.y - region.origin.1) })
        }
    };
    let mut value = Map::new();
    value.insert("id".into(), json!(id));
    value.insert("from".into(), end(&arrow.start));
    value.insert("to".into(), end(&arrow.end));

    if !arrow.name.is_empty() {
        value.insert("name".into(), json!(arrow.name));
    }

    if !arrow.text.is_empty() {
        value.insert("text".into(), json!(arrow.text));
    }

    value.insert(
        "route".into(),
        json!(ROUTE_NAMES[usize::from(arrow.route).min(2)]),
    );

    match drawn {
        Some((line, crosses)) => {
            value.insert(
                "path".into(),
                json!(
                    line.iter()
                        .map(|&(x, y)| json!([
                            number(x - region.origin.0),
                            number(y - region.origin.1)
                        ]))
                        .collect::<Vec<_>>()
                ),
            );
            value.insert("crosses".into(), json!(crosses));
        }
        None if arrow.start.arrow.is_none() && arrow.end.arrow.is_none() => {
            value.insert("path".into(), json!("auto"));
        }
        None => {}
    }

    if arrow.dashed {
        value.insert("dashed".into(), json!(true));
    }

    arrow_visual_view(arrow, &mut value);

    value.insert(
        "startHead".into(),
        json!(HEAD_NAMES[usize::from(arrow.start_head).min(13)]),
    );
    value.insert(
        "endHead".into(),
        json!(HEAD_NAMES[usize::from(arrow.end_head).min(13)]),
    );

    if arrow.color != 0 {
        value.insert(
            "color".into(),
            COLOR_NAMES.get(usize::from(arrow.color)).map_or_else(
                || json!(hex_of(paints.color(arrow.color))),
                |name| json!(name),
            ),
        );
    }

    if arrow.locked {
        value.insert("locked".into(), json!(true));
    }

    if arrow.hidden {
        value.insert("hidden".into(), json!(true));
    }

    Value::Object(value)
}

// The pages shown by a card, by their region
fn cards_by_region(connection: &Connection) -> Result<HashMap<u32, i64>, ToolError> {
    let pages: Vec<(i64, i64)> = connection
        .prepare_cached("SELECT region, id FROM page WHERE region > 0")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    Ok(pages
        .into_iter()
        .map(|(region, id)| (region.clamp(0, i64::from(u32::MAX)) as u32, id))
        .collect())
}

// The arrows with an end on any of the bricks given, by id
fn arrows_on(
    connection: &Connection,
    bricks: &[i64],
) -> Result<BTreeMap<i64, ArrowFields>, ToolError> {
    let mut found = BTreeMap::new();

    for chunk in bricks.chunks(400) {
        let marks = vec!["?"; chunk.len()].join(", ");
        let mut statement = connection.prepare(&format!(
            "SELECT id, {ARROW_COLUMNS} FROM arrow
             WHERE start_brick IN ({marks}) OR end_brick IN ({marks})"
        ))?;
        let values: Vec<i64> = chunk.iter().chain(chunk.iter()).copied().collect();
        let rows = statement.query_map(rusqlite::params_from_iter(values.iter()), |row| {
            Ok((row.get::<_, i64>(0)?, fields_of(row, 1)?))
        })?;

        for row in rows {
            let (id, arrow) = row?;
            found.insert(id, arrow);
        }
    }

    Ok(found)
}

// The free arrows whose start lies in a box: no brick at either end
fn free_arrows_in(
    connection: &Connection,
    min: (f64, f64),
    max: (f64, f64),
) -> Result<BTreeMap<i64, ArrowFields>, ToolError> {
    let mut statement = connection.prepare(&format!(
        "SELECT id, {ARROW_COLUMNS} FROM arrow
         WHERE start_brick IS NULL AND end_brick IS NULL
           AND start_x >= ?1 AND start_x <= ?2 AND start_y >= ?3 AND start_y <= ?4"
    ))?;
    let rows = statement.query_map(params![min.0, max.0, min.1, max.1], |row| {
        Ok((row.get::<_, i64>(0)?, fields_of(row, 1)?))
    })?;
    let mut found = BTreeMap::new();

    for row in rows {
        let (id, arrow) = row?;
        found.insert(id, arrow);
    }

    Ok(found)
}

/// read_whiteboard
///
/// Args:    connection: the reader; args: `{ page, frame?, x?, y?, width?, height?, offset?,
///          limit? }`
/// Returns: the page's bricks (READ_LIMIT at most, by id, from `offset`) and the arrows on them,
///          within a frame or a box when one is given, how many there are in all, and where the
///          next part starts when there is more
pub fn read_whiteboard(connection: &Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let paints = crate::colours::board_paints(connection)?;
    let offset = integer_arg(args, "offset")?.unwrap_or(0).max(0);
    let limit = integer_arg(args, "limit")?
        .unwrap_or(READ_LIMIT)
        .clamp(1, READ_LIMIT);
    let (min, max, frame) = match integer_arg(args, "frame")? {
        Some(id) => {
            let Some(frame) = read_brick(connection, id)?
                .filter(|brick| brick.shape == SHAPE_FRAME && region.holds(brick.x, brick.y))
            else {
                return refuse(format!("frame: there is no frame {id} on page {}", page.id));
            };
            drop(frame);
            (region.min, region.max, Some(id))
        }
        None => {
            let x = number_arg(args, "x")?;
            let y = number_arg(args, "y")?;
            let width = number_arg(args, "width")?;
            let height = number_arg(args, "height")?;

            match (x, y, width, height) {
                (Some(x), Some(y), Some(width), Some(height)) => {
                    let min = (region.origin.0 + x, region.origin.1 + y);
                    ((min), (min.0 + width, min.1 + height), None)
                }
                (None, None, None, None) => (region.min, region.max, None),
                _ => return refuse("x, y, width and height: give all four, or none"),
            }
        }
    };
    let min = (min.0.max(region.min.0), min.1.max(region.min.1));
    let max = (max.0.min(region.max.0), max.1.min(region.max.1));
    // In a box: wholly inside it; on the whole page: every brick of its region
    let filter = if let Some(frame) = frame {
        // What the frame holds, at any depth, wherever it lies
        format!(
            " AND id IN (WITH RECURSIVE held(id) AS (
                SELECT id FROM brick WHERE parent = {frame}
                UNION SELECT brick.id FROM brick JOIN held ON brick.parent = held.id)
              SELECT id FROM held)"
        )
    } else if min != region.min || max != region.max {
        format!(
            " AND x + width <= {} AND y + height <= {}",
            max.0 + SAME,
            max.1 + SAME
        )
    } else {
        String::new()
    };
    let cells = params![
        cell_of(min.1),
        cell_of(max.1),
        cell_of(min.0),
        cell_of(max.0),
        min.0,
        max.0,
        min.1,
        max.1
    ];
    let total: i64 = connection.query_row(
        &format!(
            "SELECT count(*) FROM brick
             WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
               AND x >= ?5 AND x <= ?6 AND y >= ?7 AND y <= ?8{filter}"
        ),
        cells,
        |row| row.get(0),
    )?;
    let mut statement = connection.prepare(&format!(
        "SELECT id, {BRICK_COLUMNS} FROM brick
         WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
           AND x >= ?5 AND x <= ?6 AND y >= ?7 AND y <= ?8{filter}
         ORDER BY id LIMIT ?9 OFFSET ?10"
    ))?;
    let bricks: Vec<(i64, BrickFields)> = statement
        .query_map(
            params![
                cell_of(min.1),
                cell_of(max.1),
                cell_of(min.0),
                cell_of(max.0),
                min.0,
                max.0,
                min.1,
                max.1,
                limit,
                offset
            ],
            |row| Ok((row.get::<_, i64>(0)?, brick_of_row(row, 1)?)),
        )?
        .collect::<Result<_, _>>()?;
    // The frames they are in
    let mut frames: HashMap<i64, BrickFields> = HashMap::new();

    for (_, brick) in &bricks {
        if let Some(parent) = brick.parent_id().map(|parent| parent as i64)
            && !frames.contains_key(&parent)
            && let Some(frame) =
                read_brick(connection, parent)?.filter(|frame| frame.shape == SHAPE_FRAME)
        {
            frames.insert(parent, frame);
        }
    }

    let holder = |brick: &BrickFields| {
        let parent = brick.parent_id()? as i64;

        frames.get(&parent).map(|frame| (parent, frame))
    };
    let cards = cards_by_region(connection)?;
    let styles = text_styles(connection, page.id)?;
    let parents: Vec<u32> = bricks
        .iter()
        .map(|(_, brick)| brick.parent_id().unwrap_or(0) as u32)
        .collect();
    let clips = Clips::read(connection, &parents)?;
    let ids: Vec<i64> = bricks.iter().map(|(id, _)| *id).collect();
    // A copy of a prefab is one object, its bricks left out, unless it is opened
    let copies = read_copies(connection, &ids, args.get("open"))?;
    let mut arrows = arrows_on(connection, &ids)?;

    if offset == 0 {
        arrows.extend(free_arrows_in(connection, min, max)?);
    }

    // Each arrow's line, where the server knows it, and the bricks read that it crosses
    let known: HashMap<i64, &BrickFields> = bricks.iter().map(|(id, brick)| (*id, brick)).collect();
    let mut brick_of = |id: i64| -> Option<BrickFields> {
        match known.get(&id) {
            Some(brick) => Some((*brick).clone()),
            None => read_brick(connection, id).ok().flatten(),
        }
    };
    let drawn: Vec<Option<Drawn>> = arrows
        .values()
        .map(|arrow| {
            arrow_line(arrow, &mut brick_of).map(|line| {
                let crosses = crossed(&line, arrow, &bricks);
                (line, crosses)
            })
        })
        .collect();
    let shown = bricks.len() as i64;
    let mut answer = json!({
        "page": { "id": page.id, "title": page.title, "style": page_style(connection, page.id)? },
        "total": total,
        "offset": offset,
        "bricks": bricks
            .iter()
            .enumerate()
            .filter(|(_, (id, _))| !copies.inside.contains(id))
            .map(|(i, (id, brick))| {
                let mut view = brick_view(*id, brick, &region, holder(brick), &cards, &paints, &styles, clips.at(i));
                if let (Some(account), Some(record)) = (copies.roots.get(id), view.as_object_mut()) {
                    record.insert("copy".into(), account.clone());
                }
                view
            })
            .collect::<Vec<_>>(),
        "arrows": arrows
            .iter()
            .zip(&drawn)
            .map(|((id, arrow), drawn)| arrow_view(*id, arrow, &region, drawn.as_ref(), &paints))
            .collect::<Vec<_>>(),
    });

    // Its bricks' links in Play, read only when the board has some (play.rs)
    if crate::play::any_links(connection)?
        && let Some(views) = answer.get_mut("bricks").and_then(Value::as_array_mut)
    {
        // By the id each view says: the bricks within a copy left closed have none
        for view in views.iter_mut() {
            let id = view.get("id").and_then(Value::as_i64).unwrap_or(0);

            if let (Some(links), Some(view)) =
                (crate::play::links_of(connection, id)?, view.as_object_mut())
            {
                view.insert("link".into(), links);
            }
        }
    }

    if offset + limit < total
        && let Some(record) = answer.as_object_mut()
    {
        record.insert("nextOffset".into(), json!(offset + limit));
        record.insert(
            "note".into(),
            json!(format!(
                "{shown} of {total} bricks shown: call again with offset {} for more, or read a frame or a box",
                offset + limit
            )),
        );
    }

    Ok(answer)
}

// A copy's frame as an agent's add places it: the original's frame, at x and y when both are
// given, else where the call places what it adds
fn copy_brick(change: &Value, copy: &CopyTree, region: &Region) -> Result<NewBrick, ToolError> {
    let mut fields = placed_root(copy);
    let x = number_arg(change, "x")?;
    let y = number_arg(change, "y")?;

    if let (Some(x), Some(y)) = (x, y) {
        fields.x = region.origin.0 + x;
        fields.y = region.origin.1 + y;
    }

    Ok(NewBrick {
        fields,
        placed: x.is_some() && y.is_some(),
    })
}

/// NewBrick
///
/// Usage:  a brick an agent adds, read from its arguments: its kind and values, where it goes
/// (a point of the page, or none: after the page's content), and the layout frame it joins.
pub struct NewBrick {
    pub fields: BrickFields,
    pub placed: bool,
}

/// new_brick
///
/// Args:    connection: in the step's transaction; args: `{ kind?, shape?, text?, x?, y?, width?,
///          height?, fill?, color?, textSize?, dashed?, layout?, clip?, name?, hidden?, icon?,
///          image? }` and the
///          inspector's values (visual.rs); region: the page's; page: its id; parent: the layout of
///          the frame it joins, if it joins one and takes a place in it
/// Returns: the brick's values, its place in the board's units when one was given
pub fn new_brick(
    connection: &Connection,
    args: &Value,
    region: &Region,
    page: i64,
    parent: Option<Layout>,
) -> Result<NewBrick, ToolError> {
    let kind = text_arg(args, "kind")?.unwrap_or_else(|| "box".into());
    let (shape, look) = match kind.as_str() {
        "box" => match text_arg(args, "shape")? {
            Some(name) => shape_named(&name)?,
            None => (SHAPE_RECTANGLE, NO_LOOK),
        },
        "note" => (SHAPE_NOTE, NO_LOOK),
        "text" => (SHAPE_TEXT, NO_LOOK),
        "table" => (SHAPE_GRID, NO_LOOK),
        "frame" => (SHAPE_FRAME, NO_LOOK),
        "icon" => (SHAPE_ICON, NO_LOOK),
        "picture" | "image" => (SHAPE_IMAGE, NO_LOOK),
        other => {
            return refuse(format!(
                "kind: \"{other}\" is not box, note, text, table, frame, icon or picture (page cards: place_page_card)"
            ));
        }
    };
    let frame = shape == SHAPE_FRAME;
    let note = shape == SHAPE_NOTE;
    let free = shape == SHAPE_TEXT;
    let bare = matches!(shape, SHAPE_ICON | SHAPE_IMAGE);
    let grid = shape == SHAPE_GRID;
    let text = brick_text(args, shape)?;
    let text = match (shape, icon_given(args)?) {
        (SHAPE_ICON, Some(icon)) => icon,
        (SHAPE_ICON, None) => {
            return refuse("icon: missing (the library's name: \"database\", \"aws/lambda\")");
        }
        (_, Some(_)) => return refuse("icon: only for kind icon"),
        _ => text.unwrap_or_default(),
    };
    let (text, rich) = linked_text(connection, text, shape)?;

    if shape == SHAPE_IMAGE && text_arg(args, "image")?.is_none() {
        return refuse("image: missing (the hash upload_image gives)");
    }

    let x = number_arg(args, "x")?;
    let y = number_arg(args, "y")?;
    let placed = match (x, y) {
        (Some(_), Some(_)) => true,
        (None, None) => false,
        _ => {
            return refuse(
                "x and y: give both, or neither (then it goes after the page's content)",
            );
        }
    };
    let width = number_arg(args, "width")?;
    let height = number_arg(args, "height")?;
    let sized = width.is_some() || height.is_some();
    let (layout, layout_more) = match args.get("layout").filter(|value| !value.is_null()) {
        Some(value) if frame => layout_named(value, None, "")?,
        Some(_) => return refuse("layout: only a frame has one"),
        None => (0, String::new()),
    };
    let mut brick = BrickFields {
        x: region.origin.0 + x.unwrap_or(0.0),
        y: region.origin.1 + y.unwrap_or(0.0),
        width: 0.0,
        height: 0.0,
        fill: match text_arg(args, "fill")? {
            Some(_) if free || bare => return refuse(format!("fill: {kind}s have none")),
            Some(name) => fill_named(connection, &name)?,
            None if note => NOTE_FILL,
            None => 0,
        },
        color: match text_arg(args, "color")? {
            Some(name) => color_named(connection, &name)?,
            None if frame => FRAME_COLOR,
            None => 0,
        },
        border: if note || free || bare {
            BORDER_NONE
        } else {
            BORDER_THIN
        },
        // A table's lines, lighter than its words, as the board draws a new one
        border_width: if grid { 2 } else { 0 },
        text_px: 0,
        dashed: flag_arg(args, "dashed")?.unwrap_or(false),
        text,
        text_size: if note { NOTE_TEXT_SIZE } else { BOX_TEXT_SIZE },
        align: if frame || free {
            ALIGN_LEFT
        } else {
            ALIGN_CENTER
        },
        shape,
        hand_sized: sized && !bare,
        points: Vec::new(),
        order: None,
        groups: Vec::new(),
        angle: 0.0,
        locked: false,
        image: String::new(),
        inside: None,
        inside_scale: None,
        layout: (layout != 0).then_some(layout),
        look: (look != NO_LOOK).then_some(look),
        rich,
        font: 0,
        line_height: 0,
        shadow: 0,
        sizing: 0,
        image_fit: 0,
        dotted: false,
        stroke_color: grid.then_some(1),
        parent: BrickRef::None,
        absolute: false,
        clip: flag_arg(args, "clip")?.unwrap_or(false),
        layout_more,
        style_more: String::new(),
        definition: String::new(),
        hidden: flag_arg(args, "hidden")?.unwrap_or(false),
        name: match name_arg(args)? {
            Some(name) if !frame => name,
            _ => String::new(),
        },
    };

    if brick.clip && !frame {
        return refuse(NOT_A_FRAME);
    }

    apply_visual(connection, page, args, &mut brick)?;

    if grid {
        brick.width = width.unwrap_or(0.0).clamp(0.0, MAX_BRICK_SIDE);
        apply_grid(connection, args, &mut brick, width.is_some())?;
    } else {
        no_grid(args)?;
    }

    let fitted = if frame {
        FRAME_SIZE
    } else if note {
        (NOTE_SIDE, NOTE_SIDE)
    } else if shape == SHAPE_ICON {
        (ICON_SIDE, ICON_SIDE)
    } else if shape == SHAPE_IMAGE {
        picture_side(picture_size(connection, &brick.image)?)
    } else if grid {
        (brick.width, brick.height)
    } else {
        fit_box(
            &brick.text,
            text_size_code(brick.text_size, brick.text_px),
            shape,
            brick.look.unwrap_or(NO_LOOK),
            BOX_MIN,
            TextFont::of(brick.font, brick.line_height, &brick.style_more),
        )
    };
    // A table is as tall as its rows, whatever it is given
    let height = height.filter(|_| !grid);
    (brick.width, brick.height) = sides_of(&brick, width, height, fitted);

    // Given a width alone, it is as tall as its text wrapped in it
    if width.is_some() && height.is_none() && hugs_text(shape) {
        let wrapped = wrapped_height(&brick);
        brick.height = if free {
            wrapped
        } else {
            brick.height.max(wrapped)
        };
    }

    size_brick(args, &mut brick, parent, true)?;

    Ok(NewBrick {
        fields: brick,
        placed,
    })
}

/// name_arg
///
/// Args:    args: what an agent gave a brick or an arrow
/// Returns: the name it gives it in the layers, on one line, "" to take it away; None for none given
pub fn name_arg(args: &Value) -> Result<Option<String>, ToolError> {
    let Some(name) = text_arg(args, "name")? else {
        return Ok(None);
    };
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");

    if name.chars().count() > MAX_NAME_LENGTH {
        return refuse(format!("name: {MAX_NAME_LENGTH} characters at most"));
    }

    Ok(Some(name))
}

// A text an agent gives a brick of a shape: short enough, a frame's on one line; a refusal for a
// brick without one
fn brick_text(args: &Value, shape: u8) -> Result<Option<String>, ToolError> {
    let text = match text_arg(args, "text")? {
        // A frame's title is its name (docs/specs/layers-and-modes.md, item 21)
        None if shape == SHAPE_FRAME => name_arg(args)?,
        text => text,
    };
    let Some(text) = text else {
        return Ok(None);
    };

    if shape == SHAPE_GRID {
        return refuse("text: a table's texts are its rows");
    }

    if matches!(shape, SHAPE_ICON | SHAPE_IMAGE | SHAPE_STROKE) {
        return if text.is_empty() {
            Ok(None)
        } else {
            refuse("text: this brick has none; put a free text beside it")
        };
    }

    if text.chars().count() > MAX_TEXT_LENGTH {
        return refuse(format!(
            "text: {MAX_TEXT_LENGTH} characters at most on a whiteboard; split longer texts into several bricks"
        ));
    }

    Ok(Some(if shape == SHAPE_FRAME {
        text.replace('\n', " ")
    } else {
        text
    }))
}

// A text an agent gives, its links as a text holds them, and the rich flag it takes for them or for its checkboxes
// (docs/specs/one-simple-app.md, items 23 to 25); a frame's title has none
fn linked_text(
    connection: &Connection,
    text: String,
    shape: u8,
) -> Result<(String, Option<bool>), ToolError> {
    if !has_rich_text(shape) || shape == SHAPE_FRAME {
        return Ok((text, None));
    }

    match crate::text_links::from_words(connection, &text)? {
        Ok((text, _)) if text.chars().count() > MAX_TEXT_LENGTH => refuse(format!(
            "text: {MAX_TEXT_LENGTH} characters at most with its links; split it into several bricks"
        )),
        Ok((text, rich)) => Ok((text, rich.then_some(true))),
        Err(refused) => refuse(format!("text: {refused}")),
    }
}

// A picture's size on the board, from its file's in pixels, as one a person drops lands
// (images.ts, boardSize)
fn picture_side((width, height): (u32, u32)) -> (f64, f64) {
    let (w, h) = (f64::from(width.max(1)), f64::from(height.max(1)));
    let down = (PICTURE_WIDTH / w).min(MAX_USUAL_SIDE / h).min(1.0);
    let up = (MIN_BRICK_SIDE / (w * down))
        .max(MIN_BRICK_SIDE / (h * down))
        .max(1.0);
    let fit = |side: f64| {
        (side * down * up)
            .round()
            .clamp(MIN_BRICK_SIDE, MAX_USUAL_SIDE)
    };

    (fit(w), fit(h))
}

// A brick's sides from those given, the others from `kept`: held to its shape's least, an icon
// square, a picture in its proportions when one side alone is given
fn sides_of(
    brick: &BrickFields,
    width: Option<f64>,
    height: Option<f64>,
    kept: (f64, f64),
) -> (f64, f64) {
    let least = min_side_of(brick.shape);
    let held = |side: f64| side.clamp(least, MAX_BRICK_SIDE);

    match (brick.shape, width, height) {
        (SHAPE_ICON, _, _) => {
            let side = held(width.or(height).unwrap_or(kept.0));
            (side, side)
        }
        (SHAPE_IMAGE, Some(width), None) => (held(width), held((width * kept.1 / kept.0).round())),
        (SHAPE_IMAGE, None, Some(height)) => {
            (held((height * kept.0 / kept.1).round()), held(height))
        }
        _ => (
            held(width.unwrap_or(kept.0)),
            held(height.unwrap_or(kept.1)),
        ),
    }
}

// How tall a brick must be for its text wrapped in its width
pub(crate) fn wrapped_height(brick: &BrickFields) -> f64 {
    let sizes = Sizes {
        width: SIZING_FIXED,
        height: SIZING_HUG,
    };

    hugged_box(brick, Some(sizes), Some(brick.width)).1
}

// How a brick is sized settled, and its sides along the axes it hugs its text's; its layout then
// sizes what fills it
fn size_brick(
    args: &Value,
    brick: &mut BrickFields,
    parent: Option<Layout>,
    fresh: bool,
) -> Result<(), ToolError> {
    apply_sizing(args, brick, parent, fresh)?;
    apply_child(args, brick, parent)?;
    suit_sizes(args, brick, parent);
    apply_pins(args, brick)?;
    apply_play(args, brick)?;

    if let Some(sizes) = sizes_of(brick.sizing, brick.hand_sized) {
        (brick.width, brick.height) = hugged_box(brick, Some(sizes), None);
    }

    Ok(())
}

// A brick with an update's values on it, from an agent's arguments
fn brick_update(
    connection: &Connection,
    args: &Value,
    brick: &BrickFields,
    region: &Region,
    page: &Page,
) -> Result<BrickFields, ToolError> {
    let mut after = brick.clone();

    if let Some(text) = brick_text(args, brick.shape)? {
        // A rich text written again by an agent is plain text, but for its links and its checkboxes
        (after.text, after.rich) = linked_text(connection, text, brick.shape)?;
    }

    if let Some(icon) = icon_given(args)? {
        if brick.shape != SHAPE_ICON {
            return refuse("icon: only for an icon");
        }

        after.text = icon;
    }

    if let Some(x) = number_arg(args, "x")? {
        after.x = region.origin.0 + x;
    }

    if let Some(y) = number_arg(args, "y")? {
        after.y = region.origin.1 + y;
    }

    if let Some(name) = text_arg(args, "shape")? {
        if !matches!(brick.shape, SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND) {
            return refuse("shape: only a box changes its shape");
        }

        let (shape, look) = shape_named(&name)?;
        // Its fill keeps its opacity
        let look = pack_free_look(FreeLook {
            opacity: free_look_of(brick.look.unwrap_or(NO_LOOK)).opacity,
            ..free_look_of(look)
        });
        after.shape = shape;
        after.look = (look != NO_LOOK).then_some(look);
    }

    if let Some(name) = text_arg(args, "fill")? {
        after.fill = fill_named(connection, &name)?;
    }

    if let Some(name) = text_arg(args, "color")? {
        after.color = color_named(connection, &name)?;
    }

    if let Some(dashed) = flag_arg(args, "dashed")? {
        after.dashed = dashed;
        after.dotted = false;
    }

    if let Some(layout) = args.get("layout").filter(|value| !value.is_null()) {
        if brick.shape != SHAPE_FRAME || brick.inside.unwrap_or(0) != 0 {
            return refuse("layout: only a frame has one");
        }

        let (layout, more) = layout_named(layout, brick.layout, &brick.layout_more)?;
        after.layout = (layout != 0).then_some(layout);
        after.layout_more = more;
    }

    if let Some(clip) = flag_arg(args, "clip")? {
        if brick.shape != SHAPE_FRAME {
            return refuse(NOT_A_FRAME);
        }

        after.clip = clip;
    }

    if let Some(hidden) = flag_arg(args, "hidden")? {
        after.hidden = hidden;
    }

    if let Some(name) = name_arg(args)?.filter(|_| brick.shape != SHAPE_FRAME) {
        if brick.shape == SHAPE_CARD {
            return refuse("name: a page card has its page's title");
        }

        after.name = name;
    }

    apply_visual(connection, page.id, args, &mut after)?;

    let width = number_arg(args, "width")?;
    let height = number_arg(args, "height")?;
    let given = |name: &str| args.get(name).is_some_and(|value| !value.is_null());
    let lettered = ["text", "textSize", "font", "lineHeight", "style"]
        .into_iter()
        .chain(LETTERING)
        .any(given);

    if width.is_some() || height.is_some() {
        (after.width, after.height) = sides_of(&after, width, height, (brick.width, brick.height));
        // Given the size it has, as it was read, it is no more sized by hand than it was
        after.hand_sized |= !matches!(brick.shape, SHAPE_ICON | SHAPE_IMAGE)
            && ((after.width - brick.width).abs() >= SAME
                || (after.height - brick.height).abs() >= SAME);
    } else if lettered && brick.sizing == 0 && !brick.hand_sized {
        if matches!(after.shape, SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND) {
            // A box whose text or size changes, not sized by hand, grows to hold its text
            (after.width, after.height) = fit_box(
                &after.text,
                text_size_code(after.text_size, after.text_px),
                after.shape,
                after.look.unwrap_or(NO_LOOK),
                (brick.width, brick.height),
                TextFont::of(after.font, after.line_height, &after.style_more),
            );
        } else if after.shape == SHAPE_TEXT {
            // A free text follows its lines, shorter as well as longer
            let sizes = Sizes {
                width: SIZING_HUG,
                height: SIZING_HUG,
            };
            (after.width, after.height) = hugged_box(&after, Some(sizes), None);
        }
    }

    if after.shape == SHAPE_GRID {
        if ["rows", "columns", "cells"].into_iter().any(given) {
            apply_grid(connection, args, &mut after, width.is_some())?;
        } else {
            after.height = height_of(&after);
        }
    } else {
        no_grid(args)?;
    }

    // A free text of a width of its own is as tall as its lines in it
    if after.shape == SHAPE_TEXT
        && after.hand_sized
        && brick.sizing == 0
        && height.is_none()
        && (lettered || width.is_some())
    {
        after.height = wrapped_height(&after);
    }

    let sized = given("sizing") || given("alignSelf") || given("layout");
    let parent = if sized && !after.absolute {
        layout_around(connection, &after)?
    } else {
        None
    };
    size_brick(args, &mut after, parent, false)?;

    Ok(after)
}

// Whether an agent asks that a child keep its place in its frame's layout
// (docs/specs/layouts-without-limits.md, item 8): None when it says nothing
fn position_arg(args: &Value) -> Result<Option<bool>, ToolError> {
    match text_arg(args, "position")?.as_deref() {
        None => Ok(None),
        Some("absolute") => Ok(Some(true)),
        Some("auto") => Ok(Some(false)),
        Some(other) => refuse(format!("position: \"{other}\" is not auto or absolute")),
    }
}

// What an update says of a brick's frame, on the brick: the frame it goes in, and whether it keeps
// its place there. A child out of its layout has its x and y from its frame's corner; one that
// fills it is then Fixed, as there is nothing left to fill
fn frame_update(
    connection: &Connection,
    args: &Value,
    plan: &Plan,
    region: &Region,
    after: &mut BrickFields,
) -> Result<bool, ToolError> {
    let named = args.get("frame").filter(|value| !value.is_null());
    let position = position_arg(args)?;

    if let Some(frame) = named {
        let (reference, _) = frame_of(connection, plan, region, frame)?;

        if args.get("id") == Some(&reference) {
            return refuse("frame: a frame is not in itself");
        }

        after.parent = parent_ref(&reference);
        after.absolute = false;
    }

    if let Some(absolute) = position {
        after.absolute = absolute;
    }

    let moved = args.get("x").is_some() || args.get("y").is_some();

    if !after.absolute && named.is_none() {
        return Ok(position.is_some());
    }

    let frame = match &after.parent {
        BrickRef::None => None,
        BrickRef::Id(id) => match plan.bricks.get(&id.to_string()) {
            Some(frame) => Some(frame.clone()),
            None => read_brick(connection, *id as i64)?,
        },
        BrickRef::Ref(reference) => plan.bricks.get(reference).cloned(),
    };
    let laid = frame
        .as_ref()
        .is_some_and(|frame| frame.layout.unwrap_or(0) != 0);

    if after.absolute {
        let Some(frame) = frame.filter(|_| laid) else {
            if position == Some(true) {
                return refuse(NOT_LAID_OUT);
            }

            // Its frame has lost its layout: a place like any other
            after.absolute = false;

            return Ok(named.is_some());
        };

        // As its x and y were read: from the page's corner, taken from the frame's
        if let Some(x) = number_arg(args, "x")? {
            after.x = frame.x + x;
        }

        if let Some(y) = number_arg(args, "y")? {
            after.y = frame.y + y;
        }

        let sizes = sizes_of(after.sizing, after.hand_sized);

        if let Some(sizes) = sizes {
            let fixed = |side: u8| {
                if side == SIZING_FILL {
                    SIZING_FIXED
                } else {
                    side
                }
            };
            (after.sizing, after.hand_sized) = stored_sizes(Sizes {
                width: fixed(sizes.width),
                height: fixed(sizes.height),
            });
        }
    } else if let Some(frame) = frame.filter(|_| laid && !moved) {
        // At the frame's end: the layout takes it as its last child
        after.x = frame.x;
        after.y = frame.y + frame.height + 1.0;
    }

    Ok(true)
}

// Why a brick out of a layout was refused
// A brick that holds nothing cuts nothing (docs/specs/layouts-without-limits.md, item 12)
const NOT_A_FRAME: &str = "clip: only a frame clips what it holds";

const NOT_LAID_OUT: &str = "position: only a brick in a frame with a layout is absolute (name that frame with frame); elsewhere x and y place it already";

// A frame named in a plan, as a brick's parent
fn parent_ref(frame: &Value) -> BrickRef {
    match frame {
        Value::String(reference) => BrickRef::Ref(reference.clone()),
        other => other.as_u64().map_or(BrickRef::None, BrickRef::Id),
    }
}

// The layout of the frame a brick is in, None when that one has none
fn layout_around(
    connection: &Connection,
    brick: &BrickFields,
) -> Result<Option<Layout>, ToolError> {
    let Some(parent) = brick.parent_id() else {
        return Ok(None);
    };

    Ok(read_brick(connection, parent as i64)?
        .filter(|frame| frame.shape == SHAPE_FRAME)
        .map(|frame| unpack_layout(frame.layout.unwrap_or(0)))
        .filter(|layout| layout.mode != LAYOUT_NONE))
}

/// Target
///
/// Usage:  what an arrow's end names: a brick by id or by the key it was added under in the same
/// call, or a point of the page.
pub enum Target {
    Brick(Value),
    Point(f64, f64),
}

// A brick named by an agent: an id of the page, or a key added earlier in the call
fn target_of(
    value: Option<&Value>,
    keys: &HashMap<String, String>,
    what: &str,
) -> Result<Target, ToolError> {
    match value {
        Some(Value::String(key)) => match keys.get(key) {
            Some(reference) => Ok(Target::Brick(json!(reference))),
            None => refuse(format!(
                "{what}: no brick was added under the key \"{key}\" before in this call"
            )),
        },
        Some(Value::Number(id)) => match id.as_i64() {
            Some(id) => Ok(Target::Brick(json!(id))),
            None => refuse(format!("{what}: not a brick's id")),
        },
        Some(Value::Object(point)) => {
            let point = Value::Object(point.clone());

            match (number_arg(&point, "x")?, number_arg(&point, "y")?) {
                (Some(x), Some(y)) => Ok(Target::Point(x, y)),
                _ => refuse(format!("{what}: a point is {{ x, y }}")),
            }
        }
        _ => refuse(format!(
            "{what}: a brick's id, the key of a brick added before in this call, or {{ x, y }}"
        )),
    }
}

/// Plan
///
/// Usage:  a call's changes being gathered: the page's changes in its format, the keys given to
/// what it adds, what it touches (for the frames and their layouts), and its counts for the answer.
#[derive(Default)]
pub struct Plan {
    pub changes: Vec<Value>,
    pub keys: HashMap<String, String>,
    pub bricks: HashMap<String, BrickFields>,
    pub touch: Touch,
    pub locked: Vec<i64>,
    pub added: usize,
    pub changed: usize,
    pub deleted: usize,
    /// Whether the arrows it adds turn to face their bricks once the layouts have placed them.
    pub face_arrows: bool,
    /// The prefabs' copies it places: each brick's reference and the original's brick it follows
    /// (prefab_tools.rs).
    pub parts: Parts,
    /// The links its bricks are given, by the brick (an id, or a reference to be made), written
    /// once the ids are known (play_args.rs).
    pub links: Vec<(Value, Value)>,
    next: usize,
}

impl Plan {
    /// reference
    ///
    /// Args:    key: the agent's key for what it adds, if it gave one
    /// Returns: the reference the change carries
    pub fn reference(&mut self, key: Option<&str>, arrow: bool) -> Result<String, ToolError> {
        self.next += 1;
        let reference = format!("{}{}", if arrow { "na" } else { "nb" }, self.next);

        if let Some(key) = key {
            if self.keys.contains_key(key) {
                return refuse(format!("key: \"{key}\" is given twice in this call"));
            }

            self.keys.insert(key.to_owned(), reference.clone());
        }

        Ok(reference)
    }

    /// add_brick
    ///
    /// Args:    key: the agent's, if any; brick: its values, the frame it joins in `parent`
    /// Returns: the reference it is created under
    pub fn add_brick(
        &mut self,
        key: Option<&str>,
        brick: BrickFields,
    ) -> Result<String, ToolError> {
        let reference = self.reference(key, false)?;
        self.changes.push(json!({
            "op": "create",
            "ref": reference,
            "brick": super::journal::brick_json(&brick),
        }));
        let named = json!(reference);

        if brick.shape == SHAPE_FRAME {
            self.touch.made.push(named.clone());
            self.touch.grown.push(named.clone());
            self.touch.frames.push(named.clone());
        }

        if brick.parent == BrickRef::None {
            self.touch.placed.push(named);
        } else {
            self.touch.joined.push(named);
        }

        self.bricks.insert(reference.clone(), brick);
        self.added += 1;

        Ok(reference)
    }

    /// add_arrow
    ///
    /// Args:    key: the agent's, if any; from, to: its ends; style: `{ text?, dashed?, route?,
    ///          startHead?, endHead?, color?, fromSide?, toSide? }`; connection, region: to find
    ///          the bricks it joins
    /// Returns: the reference it is created under
    pub fn add_arrow(
        &mut self,
        connection: &Connection,
        region: &Region,
        key: Option<&str>,
        from: Target,
        to: Target,
        style: &Value,
    ) -> Result<String, ToolError> {
        let start_brick = self.brick_of(connection, region, &from)?;
        let end_brick = self.brick_of(connection, region, &to)?;
        let (mut start_side, mut end_side) = match (&start_brick, &end_brick) {
            (Some(start), Some(end)) => facing_sides(start, end),
            _ => (SIDE_E, SIDE_W),
        };

        if let Some(side) = text_arg(style, "fromSide")? {
            start_side = side_named(&side)?;
        }

        if let Some(side) = text_arg(style, "toSide")? {
            end_side = side_named(&side)?;
        }

        let end = |target: &Target, brick: &Option<BrickFields>, side: u8| -> Value {
            match (target, brick) {
                (Target::Brick(id), Some(brick)) => {
                    let (x, y) = anchor_point(brick, side);
                    json!({ "brick": id, "side": side, "at": 0.5, "x": x, "y": y })
                }
                (Target::Point(x, y), _) => json!({
                    "brick": null, "side": SIDE_E, "at": 0.5,
                    "x": region.origin.0 + x, "y": region.origin.1 + y,
                }),
                (Target::Brick(id), None) => {
                    json!({ "brick": id, "side": side, "at": 0.5, "x": 0, "y": 0 })
                }
            }
        };
        // Its label: "text", or "label" as agents often name it
        let text = match text_arg(style, "text")? {
            Some(text) => text,
            None => text_arg(style, "label")?.unwrap_or_default(),
        };

        if text.chars().count() > MAX_TEXT_LENGTH {
            return refuse(format!("text: {MAX_TEXT_LENGTH} characters at most"));
        }

        let mut arrow = json!({
            "start": end(&from, &start_brick, start_side),
            "end": end(&to, &end_brick, end_side),
            "width": ARROW_THIN,
            "dashed": flag_arg(style, "dashed")?.unwrap_or(false),
            "startHead": match text_arg(style, "startHead")? {
                Some(name) => head_named(&name)?,
                None => HEAD_NONE,
            },
            "endHead": match text_arg(style, "endHead")? {
                Some(name) => head_named(&name)?,
                None => HEAD_ARROW,
            },
            "route": match text_arg(style, "route")? {
                Some(name) => route_named(&name)?,
                None => ROUTE_ELBOW,
            },
            "bends": [],
            "text": text,
            "color": match text_arg(style, "color")? {
                Some(name) => color_named(connection, &name)?,
                None => 0,
            },
        });

        if let Some(record) = arrow.as_object_mut() {
            record.extend(arrow_visual(connection, style)?);
        }

        let reference = self.reference(key, true)?;

        // An arrow drawn between two children of a graph lays it out again
        for end in [&from, &to] {
            if let Target::Brick(brick) = end {
                self.touch.changed.push(brick.clone());
            }
        }

        self.changes.push(json!({
            "kind": "arrow", "op": "create", "ref": reference, "arrow": arrow,
        }));
        self.added += 1;

        Ok(reference)
    }

    // The brick an end names: added in this call, or on the page
    fn brick_of(
        &self,
        connection: &Connection,
        region: &Region,
        target: &Target,
    ) -> Result<Option<BrickFields>, ToolError> {
        match target {
            Target::Point(..) => Ok(None),
            Target::Brick(Value::String(reference)) => Ok(self.bricks.get(reference).cloned()),
            Target::Brick(id) => {
                let id = id.as_i64().unwrap_or(0);

                // As an update of this call leaves it
                if let Some(brick) = self.bricks.get(&id.to_string()) {
                    return Ok(Some(brick.clone()));
                }

                match read_brick(connection, id)? {
                    Some(brick) if region.holds(brick.x, brick.y) => Ok(Some(brick)),
                    _ => refuse(format!("There is no brick {id} on this page.")),
                }
            }
        }
    }
}

/// box_of
///
/// Args:    brick: a brick's values
/// Returns: its box
pub fn box_of(brick: &BrickFields) -> (f64, f64, f64, f64) {
    (brick.x, brick.y, brick.width, brick.height)
}

/// edit_whiteboard
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, changes: [...] }`
/// Returns: what was added (by key), changed and deleted, and the locked bricks left as they are;
///          the step recorded in the journal
pub fn edit_whiteboard(connection: &Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let Some(list) = args.get("changes").and_then(Value::as_array) else {
        return refuse("changes: not a list");
    };

    if list.is_empty() {
        return refuse("changes: empty");
    }

    if list.len() > MAX_OBJECTS {
        return refuse(format!(
            "changes: {MAX_OBJECTS} at most in one call; make several calls"
        ));
    }

    let mut plan = Plan::default();
    let mut placer: Option<Placer> = None;
    let mut deleted_bricks: BTreeSet<i64> = BTreeSet::new();
    let mut deleted_arrows: BTreeSet<i64> = BTreeSet::new();

    for (index, change) in list.iter().enumerate() {
        let at = |error: ToolError| ToolError(format!("changes[{index}]: {}", error.0));
        let op = text_arg(change, "op").map_err(at)?.unwrap_or_default();

        match op.as_str() {
            "add" => {
                let frame = match change.get("frame").filter(|value| !value.is_null()) {
                    Some(frame) => Some(frame_of(connection, &plan, &region, frame).map_err(at)?),
                    None => None,
                };
                let absolute = position_arg(change).map_err(at)? == Some(true);
                let layout = frame
                    .as_ref()
                    .map(|(_, frame)| unpack_layout(frame.layout.unwrap_or(0)))
                    .filter(|layout| layout.mode != LAYOUT_NONE);

                if absolute && layout.is_none() {
                    return Err(at(ToolError(NOT_LAID_OUT.into())));
                }

                let parent = layout.filter(|_| !absolute);
                // A prefab's copy (prefab_tools.rs): its original's bricks, its frame placed as a
                // brick is
                let copy = copy_tree(connection, change).map_err(at)?;
                let mut brick = match &copy {
                    Some(copy) => copy_brick(change, copy, &region).map_err(at)?,
                    None => new_brick(connection, change, &region, page.id, parent).map_err(at)?,
                };

                if let Some((reference, frame)) = &frame {
                    brick.fields.parent = parent_ref(reference);
                    brick.fields.absolute = absolute;

                    if absolute {
                        // Its place is from the frame's corner, and follows it
                        brick.fields.x = frame.x + number_arg(change, "x")?.unwrap_or(0.0);
                        brick.fields.y = frame.y + number_arg(change, "y")?.unwrap_or(0.0);
                    } else if layout.is_some() {
                        // At the frame's end: the layout takes it as its last child
                        brick.fields.x = frame.x;
                        brick.fields.y = frame.y + frame.height + 1.0;
                    } else if !brick.placed {
                        return Err(at(ToolError(
                            "x and y: missing (the frame has no layout to place it)".into(),
                        )));
                    }
                } else if !brick.placed {
                    if placer.is_none() {
                        placer = Some(Placer::new(connection, &region)?);
                    }

                    if let Some(placer) = placer.as_mut() {
                        let (x, y) = placer.next(brick.fields.width);
                        brick.fields.x = x;
                        brick.fields.y = y;
                    }
                }

                let key = text_arg(change, "key").map_err(at)?;

                let reference = match copy {
                    Some(copy) => plan.add_copy(key.as_deref(), brick.fields, copy),
                    None => plan.add_brick(key.as_deref(), brick.fields),
                }
                .map_err(at)?;

                if let Some(link) = link_given(change, &plan.keys).map_err(at)? {
                    plan.links.push((json!(reference), link));
                }
            }
            "update" => {
                let id = required_integer(change, "id").map_err(at)?;
                let brick = own_brick(connection, &region, id).map_err(at)?;

                if brick.locked || locked_around(connection, &brick)? {
                    plan.locked.push(id);
                    continue;
                }

                // Over what an update before it in the call left
                let brick = plan.bricks.get(&id.to_string()).cloned().unwrap_or(brick);
                let mut after =
                    brick_update(connection, change, &brick, &region, &page).map_err(at)?;
                let said =
                    frame_update(connection, change, &plan, &region, &mut after).map_err(at)?;
                let fields = brick_difference(&brick, &after);

                // Its layout given again, though the same, places what it holds again; so does
                // another size, as when a person drags its edge
                let sized = (after.width - brick.width).abs() >= SAME
                    || (after.height - brick.height).abs() >= SAME;

                if brick.shape == SHAPE_FRAME
                    && (sized
                        || [
                            "layout",
                            "sizing",
                            "minWidth",
                            "maxWidth",
                            "minHeight",
                            "maxHeight",
                        ]
                        .iter()
                        .any(|name| change.get(*name).is_some_and(|value| !value.is_null())))
                {
                    plan.touch.frames.push(json!(id));
                }

                plan.touch.changed.push(json!(id));

                if let Some(link) = link_given(change, &plan.keys).map_err(at)? {
                    plan.links.push((json!(id), link));
                }

                if fields.is_empty() {
                    continue;
                }

                plan.touch
                    .frames
                    .extend(brick.parent_id().map(|parent| json!(parent)));
                let (dx, dy) = (after.x - brick.x, after.y - brick.y);
                let moved = dx.abs() >= SAME || dy.abs() >= SAME;
                let larger =
                    after.width >= brick.width + SAME || after.height >= brick.height + SAME;

                if moved {
                    plan.touch.own.insert(id);

                    if brick.shape == SHAPE_FRAME {
                        plan.touch.carried.push((id, dx, dy));
                    }
                }

                if said || after.absolute {
                    plan.touch.joined.push(json!(id));
                } else if moved {
                    plan.touch.placed.push(json!(id));
                }

                if brick.shape == SHAPE_FRAME && (moved || larger) {
                    plan.touch.grown.push(json!(id));
                }

                plan.bricks.insert(id.to_string(), after);
                plan.changes
                    .push(json!({ "op": "update", "id": id, "fields": fields }));
                plan.changed += 1;
            }
            "delete" => {
                let id = required_integer(change, "id").map_err(at)?;
                let brick = own_brick(connection, &region, id).map_err(at)?;

                if brick.locked || locked_around(connection, &brick)? {
                    plan.locked.push(id);
                    continue;
                }

                if !deleted_bricks.insert(id) {
                    continue;
                }

                // Its arrows go with it, as when a person deletes it
                for (arrow, fields) in arrows_on(connection, &[id])? {
                    if deleted_arrows.insert(arrow) {
                        plan.changes
                            .push(json!({ "kind": "arrow", "op": "delete", "id": arrow }));

                        for end in [fields.start.brick, fields.end.brick].into_iter().flatten() {
                            plan.touch.changed.push(json!(end));
                        }
                    }
                }

                // What a frame deleted held goes to the one holding it
                if brick.shape == SHAPE_FRAME {
                    for child in children_of(connection, id)? {
                        plan.changes.push(json!({
                            "op": "update",
                            "id": child,
                            "fields": { "parent": brick.parent_id(), "absolute": false },
                        }));
                        plan.touch.joined.push(json!(child));
                    }
                }

                plan.touch
                    .frames
                    .extend(brick.parent_id().map(|parent| json!(parent)));
                plan.changes.push(json!({ "op": "delete", "id": id }));
                plan.deleted += 1;
            }
            "add_arrow" => {
                let from = target_of(change.get("from"), &plan.keys, "from").map_err(at)?;
                let to = target_of(change.get("to"), &plan.keys, "to").map_err(at)?;
                let key = text_arg(change, "key").map_err(at)?;
                plan.add_arrow(connection, &region, key.as_deref(), from, to, change)
                    .map_err(at)?;
            }
            "update_arrow" => {
                let id = required_integer(change, "id").map_err(at)?;
                let Some(arrow) = read_arrow(connection, id)? else {
                    return Err(at(ToolError(format!("There is no arrow {id}."))));
                };

                if arrow.locked || arrow_held(connection, &arrow)? {
                    plan.locked.push(id);
                    continue;
                }

                let fields = arrow_update(connection, change, &arrow).map_err(at)?;

                if !fields.is_empty() {
                    plan.changes.push(
                        json!({ "kind": "arrow", "op": "update", "id": id, "fields": fields }),
                    );
                    plan.changed += 1;
                }
            }
            "delete_arrow" => {
                let id = required_integer(change, "id").map_err(at)?;
                let Some(arrow) = read_arrow(connection, id)? else {
                    return Err(at(ToolError(format!("There is no arrow {id}."))));
                };

                if arrow.locked || arrow_held(connection, &arrow)? {
                    plan.locked.push(id);
                    continue;
                }

                if deleted_arrows.insert(id) {
                    for end in [arrow.start.brick, arrow.end.brick].into_iter().flatten() {
                        plan.touch.changed.push(json!(end));
                    }

                    plan.changes
                        .push(json!({ "kind": "arrow", "op": "delete", "id": id }));
                    plan.deleted += 1;
                }
            }
            other => {
                return Err(at(ToolError(format!(
                    "op: \"{other}\" is not add, update, delete, add_arrow, update_arrow or delete_arrow"
                ))));
            }
        }
    }

    let summary = format!(
        "Edited “{}”: {} added, {} changed, {} deleted",
        page.title, plan.added, plan.changed, plan.deleted
    );
    let answer = run_plan(
        connection,
        &page,
        &region,
        plan,
        "edit_whiteboard",
        &summary,
    )?;

    Ok(answer)
}

/// run_plan
///
/// Args:    connection: the writer, in the step's transaction; page, region: the page's; plan:
///          the call's changes; tool, summary: the journal's
/// Returns: the answer: the ids made for each key, the counts, the locked bricks left alone;
///          the changes saved, the layout frames they touch laid out again, the step recorded
pub fn run_plan(
    connection: &Connection,
    page: &Page,
    region: &Region,
    plan: Plan,
    tool: &str,
    summary: &str,
) -> ToolResult {
    let mut recorder = Recorder::start(connection)?;
    let saved = save_changes_json_with(connection, Some(&mut recorder), plan.changes, &plan.parts)?;
    let ids: HashMap<String, i64> = saved.ids.into_iter().collect();
    let resolve = |value: &Value| -> Option<i64> {
        match value {
            Value::String(reference) => ids.get(reference).copied(),
            other => other.as_i64(),
        }
    };
    let touched = plan.touch.resolve(&resolve);
    write_links(connection, &plan.links, &resolve, &mut recorder)?;
    let stopped = relayout(connection, region, &touched, &mut recorder)?;

    if plan.face_arrows {
        let arrows: Vec<i64> = ids
            .iter()
            .filter(|(reference, _)| reference.starts_with("na"))
            .map(|(_, id)| *id)
            .collect();
        face_arrows(connection, &mut recorder, &arrows)?;
    }

    let made: BTreeMap<String, i64> = plan
        .keys
        .iter()
        .filter_map(|(key, reference)| ids.get(reference).map(|id| (key.clone(), *id)))
        .collect();

    if !recorder.is_empty() {
        let undo = json!({ "board": recorder.undo(connection)? });
        record(connection, tool, Some(page.id), summary, &undo)?;
    }

    let mut answer = json!({
        "page": page.id,
        "added": plan.added,
        "changed": plan.changed,
        "deleted": plan.deleted,
        "ids": made,
    });

    let mut notes: Vec<String> = Vec::new();

    if let Some(record) = answer.as_object_mut() {
        if !plan.locked.is_empty() {
            record.insert("locked".into(), json!(plan.locked));
            notes.push(
                "Locked bricks and arrows were left as they are: the person locked them.".into(),
            );
        }

        // Done all the same (docs/specs/layouts-without-limits.md, item 2)
        if !stopped.is_empty() {
            record.insert("stopped".into(), json!(stopped));
            notes.push(format!(
                "The frames in stopped are {MAX_BRICK_SIDE:.0} units long, the longest a frame goes: what they hold goes on past their edge."
            ));
        }

        if !notes.is_empty() {
            record.insert("note".into(), json!(notes.join(" ")));
        }
    }

    Ok(answer)
}

// A brick of the page, or a refusal
fn own_brick(connection: &Connection, region: &Region, id: i64) -> Result<BrickFields, ToolError> {
    match read_brick(connection, id)? {
        Some(brick) if region.holds(brick.x, brick.y) => Ok(brick),
        _ => refuse(format!(
            "There is no brick {id} on this page: read_whiteboard gives the ids."
        )),
    }
}

// The bricks a frame holds itself
fn children_of(connection: &Connection, id: i64) -> Result<Vec<i64>, ToolError> {
    Ok(connection
        .prepare_cached("SELECT id FROM brick WHERE parent = ?1 ORDER BY id")?
        .query_map([id], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

// The frame a brick goes in: an id of the page, or a key added before; its reference and values
fn frame_of(
    connection: &Connection,
    plan: &Plan,
    region: &Region,
    frame: &Value,
) -> Result<(Value, BrickFields), ToolError> {
    let (reference, brick) = match frame {
        Value::String(key) => match plan.keys.get(key) {
            Some(reference) => (
                json!(reference),
                plan.bricks
                    .get(reference)
                    .cloned()
                    .unwrap_or_default_brick(),
            ),
            None => {
                return refuse(format!(
                    "frame: no frame was added under the key \"{key}\" before in this call"
                ));
            }
        },
        other => {
            let id = other.as_i64().unwrap_or(0);
            let brick = own_brick(connection, region, id)?;

            // As an update of this call leaves it
            (
                json!(id),
                plan.bricks.get(&id.to_string()).cloned().unwrap_or(brick),
            )
        }
    };

    if brick.shape != SHAPE_FRAME {
        return refuse("frame: not a frame");
    }

    if brick.locked || locked_around(connection, &brick)? {
        return refuse("frame: the person locked it, with all it holds");
    }

    Ok((reference, brick))
}

// Whether a frame around a brick is locked: what it holds is locked with it (docs/specs/lock.md)
pub(crate) fn locked_around(
    connection: &Connection,
    brick: &BrickFields,
) -> Result<bool, ToolError> {
    let mut at = brick.parent_id();

    for _ in 0..MAX_FRAME_DEPTH {
        let Some(frame) = (match at {
            Some(id) => read_brick(connection, id as i64)?,
            None => None,
        }) else {
            return Ok(false);
        };

        if frame.locked {
            return Ok(true);
        }

        at = frame.parent_id();
    }

    Ok(false)
}

// Whether both ends of an arrow are on bricks locked frames hold
pub(crate) fn arrow_held(connection: &Connection, arrow: &ArrowFields) -> Result<bool, ToolError> {
    for end in [arrow.start.brick, arrow.end.brick] {
        let held = match end {
            Some(id) => match read_brick(connection, id as i64)? {
                Some(brick) => locked_around(connection, &brick)?,
                None => false,
            },
            None => false,
        };

        if !held {
            return Ok(false);
        }
    }

    Ok(true)
}

trait DefaultBrick {
    fn unwrap_or_default_brick(self) -> BrickFields;
}

impl DefaultBrick for Option<BrickFields> {
    fn unwrap_or_default_brick(self) -> BrickFields {
        self.unwrap_or(BrickFields {
            x: 0.0,
            y: 0.0,
            width: MIN_BRICK_SIDE,
            height: MIN_BRICK_SIDE,
            fill: 0,
            color: 0,
            border: 0,
            border_width: 0,
            text_px: 0,
            dashed: false,
            text: String::new(),
            text_size: 0,
            align: 0,
            shape: SHAPE_RECTANGLE,
            hand_sized: false,
            points: Vec::new(),
            order: None,
            groups: Vec::new(),
            angle: 0.0,
            locked: false,
            image: String::new(),
            inside: None,
            inside_scale: None,
            layout: None,
            look: None,
            rich: None,
            font: 0,
            line_height: 0,
            shadow: 0,
            sizing: 0,
            image_fit: 0,
            dotted: false,
            stroke_color: None,
            parent: BrickRef::None,
            absolute: false,
            clip: false,
            layout_more: String::new(),
            style_more: String::new(),
            definition: String::new(),
            hidden: false,
            name: String::new(),
        })
    }
}

// The fields an arrow's update changes, from an agent's arguments
fn arrow_update(
    connection: &Connection,
    args: &Value,
    arrow: &ArrowFields,
) -> Result<Map<String, Value>, ToolError> {
    let mut fields = Map::new();

    if let Some(text) = text_arg(args, "text")? {
        if text.chars().count() > MAX_TEXT_LENGTH {
            return refuse(format!("text: {MAX_TEXT_LENGTH} characters at most"));
        }

        fields.insert("text".into(), json!(text));
    }

    if let Some(dashed) = flag_arg(args, "dashed")? {
        fields.insert("dashed".into(), json!(dashed));
        fields.insert("dotted".into(), json!(false));
    }

    if let Some(name) = text_arg(args, "route")? {
        fields.insert("route".into(), json!(route_named(&name)?));
        fields.insert("bends".into(), json!([]));
    }

    if let Some(name) = text_arg(args, "startHead")? {
        fields.insert("startHead".into(), json!(head_named(&name)?));
    }

    if let Some(name) = text_arg(args, "endHead")? {
        fields.insert("endHead".into(), json!(head_named(&name)?));
    }

    if let Some(name) = text_arg(args, "color")? {
        fields.insert("color".into(), json!(color_named(connection, &name)?));
    }

    fields.extend(arrow_visual(connection, args)?);

    if flag_arg(args, "reverse")? == Some(true) {
        let end = |end: &applied_contracts::arrow::ArrowEnd| {
            let value = crate::store::arrow_json(&ArrowFields {
                start: end.clone(),
                ..arrow.clone()
            });
            value.get("start").cloned().unwrap_or(Value::Null)
        };
        fields.insert("start".into(), end(&arrow.end));
        fields.insert("end".into(), end(&arrow.start));
    }

    Ok(fields)
}

/// place_page_card
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, card, x?, y? }`
/// Returns: the card made on the page, showing the other whiteboard; the step recorded
pub fn place_page_card(connection: &Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let shown = super::page_of(connection, required_integer(args, "card")?)?;

    if shown.region == 0 || shown.id == page.id {
        return refuse("card: a page card shows another whiteboard, not the project's first page");
    }

    let region = Region::of(page.region);
    let (x, y) = match (number_arg(args, "x")?, number_arg(args, "y")?) {
        (Some(x), Some(y)) => (region.origin.0 + x, region.origin.1 + y),
        (None, None) => Placer::new(connection, &region)?.next(CARD_SIZE.0),
        _ => return refuse("x and y: give both, or neither"),
    };
    let mut plan = Plan::default();
    // In its page's folder colour (docs/specs/page-cards-tile.md, item 8)
    let fill: u8 = connection
        .query_row(
            "SELECT section.colour FROM page JOIN section ON section.id = page.section
             WHERE page.id = ?1",
            [shown.id],
            |row| row.get(0),
        )
        .unwrap_or(0);
    let card = BrickFields {
        x,
        y,
        width: CARD_SIZE.0,
        height: CARD_SIZE.1,
        fill,
        color: FRAME_COLOR,
        border: BORDER_NONE,
        border_width: 0,
        text_px: 0,
        dashed: false,
        text: shown.title.clone(),
        text_size: BOX_TEXT_SIZE,
        align: ALIGN_LEFT,
        shape: SHAPE_CARD,
        hand_sized: true,
        points: Vec::new(),
        order: None,
        groups: Vec::new(),
        angle: 0.0,
        locked: false,
        image: String::new(),
        inside: Some(shown.region),
        inside_scale: Some(1.0),
        layout: None,
        look: None,
        rich: None,
        font: 0,
        line_height: 0,
        shadow: 0,
        sizing: 0,
        image_fit: 0,
        dotted: false,
        stroke_color: None,
        parent: BrickRef::None,
        absolute: false,
        clip: false,
        layout_more: String::new(),
        style_more: String::new(),
        definition: String::new(),
        hidden: false,
        name: String::new(),
    };
    plan.add_brick(Some("card"), card)?;
    let summary = format!("Placed a card of “{}” on “{}”", shown.title, page.title);

    run_plan(
        connection,
        &page,
        &region,
        plan,
        "place_page_card",
        &summary,
    )
}

// The arrows given turned to face the bricks they join, as those now lie
fn face_arrows(
    connection: &Connection,
    recorder: &mut Recorder,
    arrows: &[i64],
) -> Result<(), ToolError> {
    let mut changes = Vec::new();

    for &id in arrows {
        let Some(arrow) = read_arrow(connection, id)? else {
            continue;
        };
        let (Some(start), Some(end)) = (arrow.start.brick, arrow.end.brick) else {
            continue;
        };
        let (Some(from), Some(to)) = (
            read_brick(connection, start as i64)?,
            read_brick(connection, end as i64)?,
        ) else {
            continue;
        };
        let (start_side, end_side) = facing_sides(&from, &to);

        if start_side == arrow.start.side && end_side == arrow.end.side {
            continue;
        }

        let value = crate::store::arrow_json(&arrow);
        let side = |name: &str, side: u8, brick: &BrickFields| -> Value {
            let mut end = value.get(name).cloned().unwrap_or(Value::Null);
            let (x, y) = anchor_point(brick, side);

            if let Some(record) = end.as_object_mut() {
                record.insert("side".into(), json!(side));
                record.insert("at".into(), json!(0.5));
                record.insert("x".into(), json!(x));
                record.insert("y".into(), json!(y));
            }

            end
        };
        changes.push(json!({
            "kind": "arrow", "op": "update", "id": id,
            "fields": {
                "start": side("start", start_side, &from),
                "end": side("end", end_side, &to),
            },
        }));
    }

    save_changes_json(connection, Some(recorder), changes)?;

    Ok(())
}

/// is_graph
///
/// Args:    layout: packed
/// Returns: whether it is a graph mode (Tree, Layers or Radial)
pub fn is_graph(layout: u32) -> bool {
    is_graph_mode(unpack_layout(layout).mode)
}

/// shown_layout
///
/// Args:    layout: packed
/// Returns: its mode's name, for the journal's lines
pub fn shown_layout(layout: u32) -> &'static str {
    LAYOUT_NAMES
        .get(unpack_layout(layout).mode as usize)
        .copied()
        .unwrap_or("none")
}

/// is_table
///
/// Args:    layout: packed
/// Returns: whether it is a column, a row or a grid (a layout whose links the layouts leave be)
pub fn is_table(layout: u32) -> bool {
    matches!(
        unpack_layout(layout).mode,
        LAYOUT_COLUMN | LAYOUT_ROW | LAYOUT_GRID
    )
}

/// is_radial
///
/// Args:    layout: packed
/// Returns: whether it places around a centre
pub fn is_radial(layout: u32) -> bool {
    unpack_layout(layout).mode == LAYOUT_RADIAL
}
