// The whiteboards as agents see and change them (docs/specs/mcp.md, Key functionality 4 and 5):
// bricks and arrows named in words (a "box" with a "diamond" shape, a "blue" fill, an arrow from a
// brick's "right" side), in the page's own coordinates rather than the board's, and changes
// written through the page's own format and checks (changes.rs), so a brick an agent makes is one
// a person could have drawn. Every write records what it touched (journal.rs) and lays the layout
// frames it touched out again (layout.rs).

use crate::colours::colour_id;
use std::collections::{BTreeMap, BTreeSet, HashMap};

use applied_contracts::arrow::{
    ARROW_THIN, ArrowFields, HEAD_ARROW, HEAD_KINDS, HEAD_NONE, ROUTE_ELBOW, ROUTE_STRAIGHT,
    SIDE_E, SIDE_N, SIDE_S, SIDE_W,
};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, BRICK_COLORS, BRICK_FILLS, MAX_BRICK_SIDE, MAX_TEXT_LENGTH,
    MAX_TEXT_PX, MIN_BRICK_SIDE, MIN_TEXT_PX, Paints, SHAPE_CARD, SHAPE_DIAMOND, SHAPE_ELLIPSE,
    SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_NOTE, SHAPE_RECTANGLE, SHAPE_STROKE, SHAPE_TEXT,
    hex_of, parse_hex, text_of_size, text_size_code, text_units,
};
use applied_contracts::change::{BrickFields, MAX_BATCH, parse_changes};
use applied_contracts::chunk::cell_of;
use applied_contracts::layout::{
    CHILDREN_FILL, DIRECTION_DOWN, DIRECTION_RIGHT, GRAPH_GAPS, LAYOUT_COLUMN, LAYOUT_GAPS,
    LAYOUT_GRID, LAYOUT_LAYERS, LAYOUT_NONE, LAYOUT_PADDINGS, LAYOUT_RADIAL, LAYOUT_ROW,
    LAYOUT_TREE, Layout, MAX_LAYOUT_COLUMNS, MIN_LAYOUT_COLUMNS, is_graph_mode, pack_layout,
    unpack_layout,
};
use applied_contracts::look::{
    CORNERS_LARGE, CORNERS_PILL, DEFAULT_LOOK, FIGURE_NONE, FreeLook, Look, LookBox, NO_LOOK,
    PILL_RADIUS, anchor_on, free_look_of, has_outline, pack_free_look, pack_look,
};
use rusqlite::{Connection, params};
use serde_json::{Map, Value, json};

use super::journal::{Recorder, read_arrow, record};
use super::layout::{Touch, relayout};
use super::{
    Page, Region, ToolError, ToolResult, flag_arg, integer_arg, number_arg, refuse,
    required_integer, text_arg, whiteboard_of,
};
use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::{BRICK_COLUMNS, SavedBatch, apply_changes, brick_of_row, read_brick};
use crate::lettering::{
    FREE_TEXT_PADDING, TEXT_PADDING, TextFont, face_of, layout_text, line_ratio, measure_in,
};

/// The most objects one call changes: a larger job takes several calls.
pub const MAX_OBJECTS: usize = 2_000;

/// The most objects read_whiteboard gives at once.
pub const READ_LIMIT: i64 = 500;

/// Two places closer than this are the same (as the front's layouts compare them).
pub const SAME: f64 = 1.0 / 64.0;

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
    mut recorder: Option<&mut Recorder>,
    changes: Vec<Value>,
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

    let saved = apply_changes(connection, &parsed)?;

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

/// within
///
/// Args:    frame: a frame's values; brick: another brick's
/// Returns: whether the brick is in the frame's contents (docs/specs/frames.md, item 4): its box
///          wholly within the frame's, and drawn over it (any brick but a frame, or a frame later
///          than it)
pub fn within(frame: &BrickFields, brick: &BrickFields) -> bool {
    (brick.shape != SHAPE_FRAME || brick.order > frame.order)
        && brick.x >= frame.x - SAME
        && brick.y >= frame.y - SAME
        && brick.x + brick.width <= frame.x + frame.width + SAME
        && brick.y + brick.height <= frame.y + frame.height + SAME
}

/// contents_of
///
/// Args:    connection; id, frame: a frame's
/// Returns: its contents, as `within` says
pub fn contents_of(
    connection: &Connection,
    id: i64,
    frame: &BrickFields,
) -> Result<Vec<(i64, BrickFields)>, ToolError> {
    Ok(bricks_in(
        connection,
        (frame.x - SAME, frame.y - SAME),
        (frame.x + frame.width, frame.y + frame.height),
        "",
    )?
    .into_iter()
    .filter(|(other, brick)| *other != id && within(frame, brick))
    .collect())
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

fn named(name: &str, names: &[&str], what: &str) -> Result<u8, ToolError> {
    let wanted = name.trim().to_lowercase().replace(['_', '-'], " ");

    match names.iter().position(|candidate| *candidate == wanted) {
        Some(index) => Ok(index as u8),
        None => refuse(format!(
            "{what}: \"{name}\" is not one of {}",
            names.join(", ")
        )),
    }
}

/// text_size_of
///
/// Args:    size: a font size in board units
/// Returns: the pair a brick stores, (text_size, text_px): the size rounded and held to 8 to 128,
///          a preset's as that preset, another as its own (docs/specs/free-values.md)
pub fn text_size_of(size: f64) -> (u8, u8) {
    let held = size
        .round()
        .clamp(f64::from(MIN_TEXT_PX), f64::from(MAX_TEXT_PX));
    text_of_size(held as u8)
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

/// layout_named
///
/// Args:    value: a layout as agents give it: a mode's name, or `{ mode, gap?, padding?,
///          direction?, columns? }` (gap and padding in board units)
/// Returns: the layout packed, or a refusal
pub fn layout_named(value: &Value) -> Result<u32, ToolError> {
    let (mode, settings) = match value {
        Value::String(mode) => (mode.clone(), &Value::Null),
        Value::Object(record) => match record.get("mode").and_then(Value::as_str) {
            Some(mode) => (mode.to_owned(), value),
            None => return refuse("layout.mode: missing"),
        },
        _ => return refuse("layout: not a mode's name nor { mode, ... }"),
    };
    let mode = u32::from(named(&mode, &LAYOUT_NAMES, "layout")?);

    if mode == LAYOUT_NONE {
        return Ok(0);
    }

    let graph = is_graph_mode(mode);
    let nearest = |wanted: Option<f64>, values: &[f64], default: usize| -> u32 {
        let Some(wanted) = wanted else {
            return default as u32;
        };
        let mut best = 0;

        for (index, value) in values.iter().enumerate() {
            if (value - wanted).abs() < (values[best] - wanted).abs() {
                best = index;
            }
        }

        best as u32
    };
    let gap = number_arg(settings, "gap")?;
    let padding = number_arg(settings, "padding")?;
    let direction = match text_arg(settings, "direction")?.as_deref() {
        None | Some("down") => DIRECTION_DOWN,
        Some("right") => DIRECTION_RIGHT,
        Some(other) => {
            return refuse(format!(
                "layout.direction: \"{other}\" is not down or right"
            ));
        }
    };
    let columns = integer_arg(settings, "columns")?
        .unwrap_or(i64::from(MIN_LAYOUT_COLUMNS))
        .clamp(i64::from(MIN_LAYOUT_COLUMNS), i64::from(MAX_LAYOUT_COLUMNS))
        as u32;

    Ok(pack_layout(Layout {
        mode,
        // A graph's gap is the space its siblings need to read apart; a table's rows touch
        gap: if graph {
            nearest(gap, &GRAPH_GAPS, 2)
        } else {
            nearest(gap, &LAYOUT_GAPS, 2)
        },
        padding: nearest(padding, &LAYOUT_PADDINGS, 2),
        columns,
        children: CHILDREN_FILL,
        direction,
        free: false,
    }))
}

// A frame's layout as agents read it
fn layout_view(layout: u32) -> Value {
    let layout = unpack_layout(layout);
    let mode = layout.mode as usize;
    let gaps: &[f64] = if is_graph_mode(layout.mode) {
        &GRAPH_GAPS
    } else {
        &LAYOUT_GAPS
    };
    let mut value = json!({
        "mode": LAYOUT_NAMES.get(mode).copied().unwrap_or("none"),
        "gap": gaps.get(layout.gap as usize).copied().unwrap_or(0.0),
        "padding": LAYOUT_PADDINGS.get(layout.padding as usize).copied().unwrap_or(0.0),
    });

    if let Some(record) = value.as_object_mut() {
        if matches!(layout.mode, LAYOUT_TREE | LAYOUT_LAYERS) {
            let direction = if layout.direction == DIRECTION_RIGHT {
                "right"
            } else {
                "down"
            };
            record.insert("direction".into(), json!(direction));
        }

        if layout.mode == LAYOUT_GRID {
            record.insert("columns".into(), json!(layout.columns));
        }
    }

    value
}

/// fit_box
///
/// Args:    text, text_size: a box's text and its size (index in TEXT_SIZES); shape, look: its
///          shape and look (a pill, hexagon or parallelogram is wider by its ends); least: the
///          size it keeps at least; lettered: its font and line height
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
    let face = face_of(lettered.font, false, false, false);

    if shape == SHAPE_TEXT {
        let longest = text
            .split('\n')
            .map(|line| measure_in(face, line).unwrap_or(0.0) * font)
            .fold(0.0, f64::max);
        let lines = text.split('\n').count().max(1) as f64;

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
            measure_in(face, &words.join(" ")).unwrap_or(0.0) * font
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

    if brick.shape == SHAPE_RECTANGLE && has_outline(look) {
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
fn number(value: f64) -> Value {
    let rounded = (value * 100.0).round() / 100.0;

    if rounded.fract() == 0.0 && rounded.abs() < 9.0e15 {
        json!(rounded as i64)
    } else {
        json!(rounded)
    }
}

/// brick_view
///
/// Args:    id, brick: a brick; region: its page's; frame: the frame holding it, if one; cards:
///          the pages shown by region (a frame showing one is a page card); paints: the board's
///          colours, a colour of its own given by its hex (docs/specs/free-values.md)
/// Returns: the brick as agents read it, in the page's coordinates
pub fn brick_view(
    id: i64,
    brick: &BrickFields,
    region: &Region,
    frame: Option<i64>,
    cards: &HashMap<u32, i64>,
    paints: &Paints,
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
        _ => "box",
    };
    let mut value = Map::new();
    value.insert("id".into(), json!(id));
    value.insert("kind".into(), json!(kind));

    if kind == "box" {
        value.insert(
            "shape".into(),
            json!(shape_name(brick.shape, brick.look.unwrap_or(NO_LOOK))),
        );
    }

    if !brick.text.is_empty() && brick.shape != SHAPE_STROKE {
        value.insert("text".into(), json!(brick.text));
    }

    if brick.rich == Some(true) {
        value.insert("rich".into(), json!(true));
    }

    value.insert("x".into(), number(brick.x - region.origin.0));
    value.insert("y".into(), number(brick.y - region.origin.1));
    value.insert("width".into(), number(brick.width));
    value.insert("height".into(), number(brick.height));

    if matches!(kind, "box" | "note" | "frame") {
        value.insert(
            "fill".into(),
            FILL_NAMES.get(usize::from(brick.fill)).map_or_else(
                || json!(hex_of(paints.fill(brick.fill))),
                |name| json!(name),
            ),
        );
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
        value.insert("layout".into(), layout_view(layout));
    }

    if kind == "card"
        && let Some(page) = cards.get(&inside)
    {
        value.insert("page".into(), json!(page));
    }

    if let Some(frame) = frame {
        value.insert("frame".into(), json!(frame));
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
// two bricks', frames' (containers behind it) and strokes'
fn crossed(line: &[(f64, f64)], arrow: &ArrowFields, bricks: &[(i64, BrickFields)]) -> Vec<i64> {
    let own = [arrow.start.brick, arrow.end.brick];

    bricks
        .iter()
        .filter(|(id, brick)| {
            brick.shape != SHAPE_FRAME
                && brick.shape != SHAPE_STROKE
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
            (
                (frame.x - SAME, frame.y - SAME),
                (frame.x + frame.width, frame.y + frame.height),
                Some((id, frame)),
            )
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
    // Within a frame or a box: wholly inside it; on the whole page: every brick of its region
    let filter = if frame.is_some() || min != region.min || max != region.max {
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
    let bricks: Vec<(i64, BrickFields)> = bricks
        .into_iter()
        .filter(|(id, brick)| {
            frame
                .as_ref()
                .is_none_or(|(frame_id, frame)| *id != *frame_id && within(frame, brick))
        })
        .collect();

    // The frames that may hold them: a frame holding a brick has its corner at most a brick's
    // largest side up and left of the brick's
    let frames: Vec<(i64, BrickFields)> = match bricks_bounds(&bricks) {
        Some((low, high)) => bricks_in(
            connection,
            (low.0 - MAX_BRICK_SIDE, low.1 - MAX_BRICK_SIDE),
            high,
            &format!(" AND shape = {SHAPE_FRAME}"),
        )?,
        None => Vec::new(),
    };
    let holder = |id: i64, brick: &BrickFields| -> Option<i64> {
        frames
            .iter()
            .filter(|(frame_id, frame)| *frame_id != id && within(frame, brick))
            .min_by(|a, b| (a.1.width * a.1.height).total_cmp(&(b.1.width * b.1.height)))
            .map(|(frame_id, _)| *frame_id)
    };
    let cards = cards_by_region(connection)?;
    let ids: Vec<i64> = bricks.iter().map(|(id, _)| *id).collect();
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
        "page": { "id": page.id, "title": page.title },
        "total": total,
        "offset": offset,
        "bricks": bricks
            .iter()
            .map(|(id, brick)| brick_view(*id, brick, &region, holder(*id, brick), &cards, &paints))
            .collect::<Vec<_>>(),
        "arrows": arrows
            .iter()
            .zip(&drawn)
            .map(|((id, arrow), drawn)| arrow_view(*id, arrow, &region, drawn.as_ref(), &paints))
            .collect::<Vec<_>>(),
    });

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

fn bricks_bounds(bricks: &[(i64, BrickFields)]) -> Option<((f64, f64), (f64, f64))> {
    let mut found: Option<((f64, f64), (f64, f64))> = None;

    for (_, brick) in bricks {
        let (low, high) = found.unwrap_or(((brick.x, brick.y), (brick.x, brick.y)));
        found = Some((
            (low.0.min(brick.x), low.1.min(brick.y)),
            (high.0.max(brick.x), high.1.max(brick.y)),
        ));
    }

    found
}

/// NewBrick
///
/// Usage:  a brick an agent adds, read from its arguments: its kind and values, where it goes
/// (a point of the page, or none: after the page's content), and the layout frame it joins.
pub struct NewBrick {
    pub fields: BrickFields,
    pub placed: bool,
    pub sized: bool,
}

/// new_brick
///
/// Args:    args: `{ kind?, shape?, text?, x?, y?, width?, height?, fill?, color?, textSize?,
///          dashed?, layout? }`; region: the page's
/// Returns: the brick's values, its place in the board's units when one was given
pub fn new_brick(
    connection: &Connection,
    args: &Value,
    region: &Region,
) -> Result<NewBrick, ToolError> {
    let kind = text_arg(args, "kind")?.unwrap_or_else(|| "box".into());
    let text = text_arg(args, "text")?.unwrap_or_default();

    if text.chars().count() > MAX_TEXT_LENGTH {
        return refuse(format!(
            "text: {MAX_TEXT_LENGTH} characters at most on a whiteboard; split longer texts into several bricks"
        ));
    }

    let (shape, look) = match kind.as_str() {
        "box" => match text_arg(args, "shape")? {
            Some(name) => shape_named(&name)?,
            None => (SHAPE_RECTANGLE, NO_LOOK),
        },
        "note" => (SHAPE_NOTE, NO_LOOK),
        "text" => (SHAPE_TEXT, NO_LOOK),
        "frame" => (SHAPE_FRAME, NO_LOOK),
        other => {
            return refuse(format!(
                "kind: \"{other}\" is not box, note, text or frame (page cards: place_page_card)"
            ));
        }
    };
    let frame = shape == SHAPE_FRAME;
    let note = shape == SHAPE_NOTE;
    let free = shape == SHAPE_TEXT;
    let (text_size, text_px) = match number_arg(args, "textSize")? {
        Some(size) => text_size_of(size),
        None if note => (NOTE_TEXT_SIZE, 0),
        None => (BOX_TEXT_SIZE, 0),
    };
    let fill = match text_arg(args, "fill")? {
        Some(name) if !free => fill_named(connection, &name)?,
        Some(_) => return refuse("fill: a free text has none"),
        None if note => NOTE_FILL,
        None => 0,
    };
    let color = match text_arg(args, "color")? {
        Some(name) => color_named(connection, &name)?,
        None if frame => FRAME_COLOR,
        None => 0,
    };
    let layout = match args.get("layout").filter(|value| !value.is_null()) {
        Some(value) if frame => layout_named(value)?,
        Some(_) => return refuse("layout: only a frame has one"),
        None => 0,
    };
    let least = if note {
        (NOTE_SIDE, NOTE_SIDE)
    } else if frame {
        FRAME_SIZE
    } else {
        BOX_MIN
    };
    let width = number_arg(args, "width")?;
    let height = number_arg(args, "height")?;
    let sized = width.is_some() || height.is_some();
    let fitted = if frame || note {
        least
    } else {
        fit_box(
            &text,
            text_size_code(text_size, text_px),
            shape,
            look,
            least,
            TextFont::default(),
        )
    };
    let side = |value: Option<f64>, fitted: f64| -> f64 {
        value.unwrap_or(fitted).clamp(
            if free {
                MIN_BRICK_SIDE / 4.0
            } else {
                MIN_BRICK_SIDE
            },
            MAX_BRICK_SIDE,
        )
    };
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

    Ok(NewBrick {
        fields: BrickFields {
            x: region.origin.0 + x.unwrap_or(0.0),
            y: region.origin.1 + y.unwrap_or(0.0),
            width: side(width, fitted.0),
            height: side(height, fitted.1),
            fill,
            color,
            border: if note || free {
                BORDER_NONE
            } else {
                BORDER_THIN
            },
            border_width: 0,
            text_px,
            dashed: flag_arg(args, "dashed")?.unwrap_or(false),
            text: if frame { text.replace('\n', " ") } else { text },
            text_size,
            align: if frame || free {
                ALIGN_LEFT
            } else {
                ALIGN_CENTER
            },
            shape,
            hand_sized: sized,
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
            rich: None,
            font: 0,
            line_height: 0,
            shadow: 0,
            sizing: 0,
            image_fit: 0,
            dotted: false,
        },
        placed,
        sized,
    })
}

// The fields an update changes, from an agent's arguments, with the brick as it is
fn brick_update(
    connection: &Connection,
    args: &Value,
    brick: &BrickFields,
    region: &Region,
) -> Result<Map<String, Value>, ToolError> {
    let mut fields = Map::new();
    let text = text_arg(args, "text")?;

    if let Some(text) = &text {
        if text.chars().count() > MAX_TEXT_LENGTH {
            return refuse(format!(
                "text: {MAX_TEXT_LENGTH} characters at most on a whiteboard; split longer texts into several bricks"
            ));
        }

        let text = if brick.shape == SHAPE_FRAME {
            text.replace('\n', " ")
        } else {
            text.clone()
        };
        fields.insert("text".into(), json!(text));

        // A rich text written again by an agent is plain text
        if brick.rich == Some(true) {
            fields.insert("rich".into(), json!(false));
        }
    }

    if let Some(x) = number_arg(args, "x")? {
        fields.insert("x".into(), json!(region.origin.0 + x));
    }

    if let Some(y) = number_arg(args, "y")? {
        fields.insert("y".into(), json!(region.origin.1 + y));
    }

    let width = number_arg(args, "width")?;
    let height = number_arg(args, "height")?;
    let text_size = number_arg(args, "textSize")?.map(text_size_of);

    if let Some((size, px)) = text_size {
        fields.insert("textSize".into(), json!(size));
        fields.insert("textPx".into(), json!(px));
    }

    let mut shape = brick.shape;
    let mut look = brick.look.unwrap_or(NO_LOOK);

    if let Some(name) = text_arg(args, "shape")? {
        if !matches!(brick.shape, SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND) {
            return refuse("shape: only a box changes its shape");
        }

        let (new_shape, new_look) = shape_named(&name)?;
        shape = new_shape;
        look = new_look;
        fields.insert("shape".into(), json!(new_shape));
        fields.insert("look".into(), json!(new_look));
    }

    // A box whose text or size changes, not sized by hand, grows to hold its text
    let grows = (text.is_some() || text_size.is_some())
        && width.is_none()
        && height.is_none()
        && !brick.hand_sized
        && matches!(shape, SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND);

    if grows {
        let (fit_width, fit_height) = fit_box(
            text.as_deref().unwrap_or(&brick.text),
            text_size.map_or(
                text_size_code(brick.text_size, brick.text_px),
                |(size, px)| text_size_code(size, px),
            ),
            shape,
            look,
            (brick.width, brick.height),
            TextFont {
                font: brick.font,
                line_height: brick.line_height,
            },
        );
        fields.insert("width".into(), json!(fit_width));
        fields.insert("height".into(), json!(fit_height));
    }

    if let Some(width) = width {
        fields.insert(
            "width".into(),
            json!(width.clamp(MIN_BRICK_SIDE, MAX_BRICK_SIDE)),
        );
        fields.insert("handSized".into(), json!(true));
    }

    if let Some(height) = height {
        fields.insert(
            "height".into(),
            json!(height.clamp(MIN_BRICK_SIDE, MAX_BRICK_SIDE)),
        );
        fields.insert("handSized".into(), json!(true));
    }

    if let Some(name) = text_arg(args, "fill")? {
        fields.insert("fill".into(), json!(fill_named(connection, &name)?));
    }

    if let Some(name) = text_arg(args, "color")? {
        fields.insert("color".into(), json!(color_named(connection, &name)?));
    }

    if let Some(dashed) = flag_arg(args, "dashed")? {
        fields.insert("dashed".into(), json!(dashed));
    }

    if let Some(layout) = args.get("layout").filter(|value| !value.is_null()) {
        if brick.shape != SHAPE_FRAME || brick.inside.unwrap_or(0) != 0 {
            return refuse("layout: only a frame has one");
        }

        fields.insert("layout".into(), json!(layout_named(layout)?));
    }

    Ok(fields)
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
/// what it adds, the boxes it touches (for the layouts), and its counts for the answer.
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
    /// Args:    key: the agent's, if any; brick: its values; joins: the layout frame it joins
    /// Returns: the reference it is created under
    pub fn add_brick(
        &mut self,
        key: Option<&str>,
        brick: BrickFields,
        joins: Option<Value>,
    ) -> Result<String, ToolError> {
        let reference = self.reference(key, false)?;
        self.touch.boxes.push(box_of(&brick));
        self.changes.push(json!({
            "op": "create",
            "ref": reference,
            "brick": super::journal::brick_json(&brick),
        }));

        if let Some(frame) = joins {
            self.touch.joining.push((frame, json!(reference)));
        }

        if brick.shape == SHAPE_FRAME && brick.layout.unwrap_or(0) != 0 {
            self.touch.frames.push(json!(reference));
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

        let arrow = json!({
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
        let reference = self.reference(key, true)?;

        // An arrow drawn between two children of a graph lays it out again
        for brick in [&start_brick, &end_brick].into_iter().flatten() {
            self.touch.boxes.push(box_of(brick));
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
                let mut brick = new_brick(connection, change, &region).map_err(at)?;
                let joins = match change.get("frame").filter(|value| !value.is_null()) {
                    Some(frame) => {
                        Some(layout_frame_of(connection, &plan, &region, frame).map_err(at)?)
                    }
                    None => None,
                };

                if let Some((frame_ref, frame)) = &joins {
                    // At the frame's end: the layout takes it as its last child
                    brick.fields.x = frame.x;
                    brick.fields.y = frame.y + frame.height + 1.0;
                    plan.touch.frames.push(frame_ref.clone());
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
                plan.add_brick(
                    key.as_deref(),
                    brick.fields,
                    joins.map(|(frame_ref, _)| frame_ref),
                )
                .map_err(at)?;
            }
            "update" => {
                let id = required_integer(change, "id").map_err(at)?;
                let brick = own_brick(connection, &region, id).map_err(at)?;

                if brick.locked {
                    plan.locked.push(id);
                    continue;
                }

                let fields = brick_update(connection, change, &brick, &region).map_err(at)?;

                if fields.is_empty() {
                    continue;
                }

                plan.touch.boxes.push(box_of(&brick));
                let mut after = brick.clone();
                let number = |name: &str, kept: f64| {
                    fields.get(name).and_then(Value::as_f64).unwrap_or(kept)
                };
                after.x = number("x", brick.x);
                after.y = number("y", brick.y);
                after.width = number("width", brick.width);
                after.height = number("height", brick.height);
                plan.touch.boxes.push(box_of(&after));

                if brick.shape == SHAPE_FRAME && fields.contains_key("layout") {
                    plan.touch.frames.push(json!(id));
                }

                plan.changes
                    .push(json!({ "op": "update", "id": id, "fields": fields }));
                plan.changed += 1;
            }
            "delete" => {
                let id = required_integer(change, "id").map_err(at)?;
                let brick = own_brick(connection, &region, id).map_err(at)?;

                if brick.locked {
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
                            if let Some(other) = read_brick(connection, end as i64)? {
                                plan.touch.boxes.push(box_of(&other));
                            }
                        }
                    }
                }

                plan.touch.boxes.push(box_of(&brick));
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

                if arrow.locked {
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

                if arrow.locked {
                    plan.locked.push(id);
                    continue;
                }

                if deleted_arrows.insert(id) {
                    for end in [arrow.start.brick, arrow.end.brick].into_iter().flatten() {
                        if let Some(other) = read_brick(connection, end as i64)? {
                            plan.touch.boxes.push(box_of(&other));
                        }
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
    let saved = save_changes_json(connection, Some(&mut recorder), plan.changes)?;
    let ids: HashMap<String, i64> = saved.ids.into_iter().collect();
    let resolve = |value: &Value| -> Option<i64> {
        match value {
            Value::String(reference) => ids.get(reference).copied(),
            other => other.as_i64(),
        }
    };
    let mut touch = plan.touch;
    touch.resolve(&resolve);
    relayout(connection, region, &touch, &mut recorder)?;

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

    if !plan.locked.is_empty()
        && let Some(record) = answer.as_object_mut()
    {
        record.insert("locked".into(), json!(plan.locked));
        record.insert(
            "note".into(),
            json!("Locked bricks and arrows were left as they are: the person locked them."),
        );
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

// The layout frame a brick joins: an id of the page, or a key added before; its reference and
// values
fn layout_frame_of(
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
            (json!(id), own_brick(connection, region, id)?)
        }
    };

    if brick.shape != SHAPE_FRAME
        || brick.layout.unwrap_or(0) == 0
        || brick.inside.unwrap_or(0) != 0
    {
        return refuse(
            "frame: not a frame with a layout; set its layout first, or place the brick with x and y",
        );
    }

    Ok((reference, brick))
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
    };
    plan.add_brick(Some("card"), card, None)?;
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
