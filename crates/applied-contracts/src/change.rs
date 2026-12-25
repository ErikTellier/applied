// The changes of a batch (docs/specs/live-layer.md, docs/specs/arrows.md), checked as
// packages/contracts/src/board.change.ts checks them, with the same messages: a brick or an arrow
// created, updated or deleted, places and sizes rounded to the chunks' step.

use serde_json::{Map, Value};

use crate::arrow::{
    ARROW_TEXT_SIZE, ARROW_THICK, ARROW_THIN, ArrowEnd, ArrowFields, HEAD_ARROW, HEAD_KINDS,
    HEAD_NONE, LABEL_MIDDLE, MAX_BENDS, ROUTE_ELBOW, ROUTES, SIDE_W,
};
use crate::brick::{
    BORDER_THICK, INSIDE_END_X, INSIDE_END_Y, INSIDE_ORIGIN, MAX_ALIGN, MAX_BORDER_HALVES,
    MAX_BRICK_SIDE, MAX_FONT, MAX_GROUP_DEPTH, MAX_GROUP_ID, MAX_IMAGE_FIT, MAX_INSIDE_ID,
    MAX_INSIDE_SCALE, MAX_LABEL_TEXT_SIZE, MAX_LINE_HEIGHT, MAX_NAME_LENGTH, MAX_ORDER, MAX_PAINT,
    MAX_SHAPE, MAX_TEXT_LENGTH, MAX_TEXT_PX, MAX_USUAL_SIDE, MIN_INSIDE_SCALE, MIN_LINE_HEIGHT,
    MIN_STROKE_SIDE, MIN_TEXT_PX, MIN_TEXT_SIDE, SHAPE_CARD, SHAPE_ENUM, SHAPE_FRAME, SHAPE_GRID,
    SHAPE_ICON, SHAPE_IMAGE, SHAPE_RECTANGLE, SHAPE_STROKE, SHAPE_TABLE, SHAPE_TEXT, TEXT_SIZES,
    angle_of, angle_step, border_of_width, group_rule, has_image_fill, has_stroke_color,
    is_icon_name, is_image_hash, is_line_height, is_shadow, is_sizing, text_of_size, text_units,
};
use crate::chunk::CHUNK_STEP;
use crate::database::{definition_kind, is_definition};
use crate::grid::{GRID_MARK, read_grid};
use crate::layout::{NO_LAYOUT, is_layout};
use crate::layout_more::is_layout_more;
use crate::look::{NO_LOOK, is_look, look_rule};
use crate::numbers::js_round;
use crate::rich_text::has_rich_text;
use crate::stroke::{from_base64, stroke_rule};
use crate::style_more::is_style_more;

/// The farthest a brick's corner may lie from the origin, in board units.
pub const BOARD_EXTENT: f64 = 262_144.0;

/// The most changes a batch holds.
pub const MAX_BATCH: usize = 500;

/// BrickFields
///
/// Usage:  a brick's values as a change carries them and the store keeps them; a stroke's points
/// as bytes (the change carries them as base64, docs/specs/pencil.md), empty for another shape;
/// its order (docs/specs/stacking-order.md), None for a create without one, which goes on top;
/// the groups holding it, from the outermost to the innermost (docs/specs/groups.md); how far it
/// is turned about its centre, in turns from 0 to 1, clockwise on the screen
/// (docs/specs/rotation.md); a frame's inside and its scale (docs/specs/insides.md), None when
/// the change leaves them out: no inside, at scale 1; a frame's layout, packed (layout.rs,
/// docs/specs/container-layout.md), None when the change leaves it out: none; its look, packed
/// (look.rs, docs/specs/shape-settings.md), None when the change leaves it out: today's look;
/// whether its text is rich (rich_text.rs, docs/specs/rich-text.md), None when the change leaves
/// it out: a text drawn as typed; its border's own width in half units, 0 for its preset's
/// (docs/specs/free-values.md: a pair border_of_width gives). A place lies on the board (within
/// BOARD_EXTENT of its origin) or in an inside's region, from INSIDE_ORIGIN to INSIDE_END_X and
/// INSIDE_END_Y.
#[derive(Clone, Debug, PartialEq)]
pub struct BrickFields {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub fill: u8,
    pub color: u8,
    pub border: u8,
    pub border_width: u8,
    /// The text's own size's code, 0 for its preset's (a pair text_of_size gives).
    pub text_px: u8,
    pub dashed: bool,
    pub text: String,
    pub text_size: u8,
    pub align: u8,
    pub shape: u8,
    pub hand_sized: bool,
    pub points: Vec<u8>,
    pub order: Option<u32>,
    pub groups: Vec<u32>,
    pub angle: f64,
    /// Whether it is locked (docs/specs/lock.md).
    pub locked: bool,
    /// An image's hash, empty for any other shape (docs/specs/images.md).
    pub image: String,
    pub inside: Option<u32>,
    pub inside_scale: Option<f32>,
    pub layout: Option<u32>,
    pub look: Option<u32>,
    pub rich: Option<bool>,
    /// The POCs' values (docs/specs/figma-like-pocs.md, the Storage), each 0 (false) for today's
    /// look: the text's font (font_of), its line height in percent (100 to 200), the drop shadow
    /// (pack_shadow), the sizing along each axis (sizing_of), how a picture fills the box, and a
    /// dashed border's dots (the column's DASH_DOTTED).
    pub font: u8,
    pub line_height: u8,
    pub shadow: u32,
    pub sizing: u8,
    pub image_fit: u8,
    pub dotted: bool,
    /// The border's own colour (docs/specs/stroke-colour.md), none for one that follows `color`.
    pub stroke_color: Option<u8>,
    /// The frame holding it (docs/specs/layouts-without-limits.md, step 2): its id, or in a change
    /// the reference of a frame the same batch creates. The brick is its child wherever it lies, and
    /// drawn over it.
    pub parent: BrickRef,
    /// Whether its frame's layout leaves it where it is, its place kept from the frame's corner.
    pub absolute: bool,
    /// Whether a frame draws what it holds within its outline alone (step 3).
    pub clip: bool,
    /// What its layout says past its number, and what it asks of its frame's (layout_more.rs, step
    /// 4), empty for none.
    pub layout_more: String,
    /// What its look says past its other fields (style_more.rs, docs/specs/inspector-looks.md),
    /// empty for nothing
    pub style_more: String,
    /// A table's, an enum's or a group's definition (database.rs, docs/specs/database-diagram.md),
    /// empty for none
    pub definition: String,
    /// Whether it is hidden, and the name it was given in the layers, empty for none
    /// (docs/specs/layers-and-modes.md). A frame's name is its text, its title.
    pub hidden: bool,
    pub name: String,
}

impl BrickFields {
    /// parent_id
    ///
    /// Returns: its parent's id, none for a brick in no frame
    pub fn parent_id(&self) -> Option<u64> {
        match self.parent {
            BrickRef::Id(id) => Some(id),
            _ => None,
        }
    }
}

/// brick_rule
///
/// Args:    brick: a brick as created, or as stored once updated; was: its shape before the
///          update, none for a create
/// Returns: why it breaks a rule no field alone can say (docs/specs/free-text.md), or none: a
/// free text has no fill and no border; a brick is MIN_SIDE a side at least, a free text
/// MIN_TEXT_SIDE; a free text never becomes a shape, nor a shape a free text; a
/// frame's title is one line, and a frame never becomes another shape, nor another shape a frame
/// (docs/specs/frames.md); a stroke has points, no text, no fill and no border, goes down to
/// MIN_STROKE_SIDE, and never becomes another shape, nor another shape a stroke; any other shape
/// has no points (docs/specs/pencil.md); a frame is not turned (docs/specs/rotation.md); an image
/// has a hash, no text and no fill, never becomes another shape nor another shape an image, and
/// no other shape has a hash (docs/specs/images.md); an icon has a name of its form, no fill and
/// no border, is square, and never becomes another shape nor
/// another shape an icon (docs/specs/icon-library.md); only a card has an inside, its page's
/// region, and a card always has one (docs/specs/page-cards-tile.md); only a frame has a layout
/// (docs/specs/container-layout.md); corners, a slant and
/// points are a rectangle's, a fill opacity a filled shape's (docs/specs/shape-settings.md); a stroke, an image and an icon have no rich text
/// (docs/specs/rich-text.md); a rectangle (its figures too), an ellipse and a diamond may hold
/// a picture, as their fill, and its fit (docs/specs/shadow-and-image-fill.md); a frame and a card
/// have no name but their title (docs/specs/layers-and-modes.md); a table and an enum have their
/// definition, no text, no fill, no border and no angle, and keep their shape; of the others, only a
/// frame may have a definition, a group's (docs/specs/database-diagram.md); a grid's text is its cells and
/// no other brick's is, it is not turned, and it keeps its shape (docs/specs/one-simple-app.md, item 21)
pub fn brick_rule(brick: &BrickFields, was: Option<u8>) -> Option<&'static str> {
    let block = |shape: u8| shape == SHAPE_TABLE || shape == SHAPE_ENUM;

    if was.is_some_and(|was| was != brick.shape && (block(was) || block(brick.shape))) {
        return Some("a table or an enum cannot become another shape, nor another shape one");
    }

    let kind = match brick.shape {
        SHAPE_TABLE => "table",
        SHAPE_ENUM => "enum",
        SHAPE_FRAME if !brick.definition.is_empty() => "group",
        _ => "",
    };

    // An enum's block may be a named type's or a view's: the three are drawn by one kind of block
    let own = definition_kind(&brick.definition);

    if own != kind && !(kind == "enum" && (own == "type" || own == "view")) {
        return Some(
            "a table, an enum and a group have a definition of their kind, no other brick",
        );
    }

    if block(brick.shape)
        && (!brick.text.is_empty()
            || brick.fill != 0
            || brick.border != 0
            || !brick.name.is_empty()
            || !brick.points.is_empty()
            || brick.angle != 0.0)
    {
        return Some("a table and an enum have no text, name, fill, border, points nor angle");
    }

    let grid = brick.shape == SHAPE_GRID;

    if was.is_some_and(|was| (was == SHAPE_GRID) != grid) {
        return Some("a grid cannot become another shape, nor another shape a grid");
    }

    if brick.text.starts_with(GRID_MARK) != grid {
        return Some("a grid's text is its cells, no other brick's is");
    }

    if grid && brick.angle != 0.0 {
        return Some("a grid is not turned");
    }

    // A picture fills a box's shapes too (docs/specs/shadow-and-image-fill.md)
    if brick.image_fit != 0 && !has_image_fill(brick.shape) {
        return Some("only a rectangle, an ellipse or a diamond has an image fit");
    }

    if !brick.name.is_empty() && matches!(brick.shape, SHAPE_FRAME | SHAPE_CARD) {
        return Some("a frame and a page card have their title for a name");
    }

    if brick.stroke_color.is_some() && !has_stroke_color(brick.shape) {
        return Some("this brick has no colour of its own for its border");
    }

    if brick.inside.is_some_and(|inside| inside != 0) && brick.shape != SHAPE_CARD {
        return Some("only a card has an inside");
    }

    if brick.shape == SHAPE_CARD && brick.inside.unwrap_or(0) == 0 {
        return Some("a card has an inside");
    }

    if brick.layout.is_some_and(|layout| layout != NO_LAYOUT) && brick.shape != SHAPE_FRAME {
        return Some("only a frame has a layout");
    }

    if let Some(refused) = brick
        .look
        .filter(|&look| look != NO_LOOK)
        .and_then(|look| look_rule(brick.shape, look))
    {
        return Some(refused);
    }

    if brick.rich == Some(true) && !has_rich_text(brick.shape) {
        return Some("this brick has no rich text");
    }

    let image = brick.shape == SHAPE_IMAGE;

    if was.is_some_and(|was| (was == SHAPE_IMAGE) != image) {
        return Some("an image cannot become another shape, nor another shape an image");
    }

    if image {
        if brick.image.is_empty() {
            return Some("an image has a hash");
        }

        if !brick.text.is_empty() {
            return Some("an image has no text");
        }

        if !brick.points.is_empty() {
            return Some("only a stroke has points");
        }

        if brick.fill != 0 {
            return Some("an image has no fill");
        }

        return None;
    }

    if !brick.image.is_empty() && !has_image_fill(brick.shape) {
        return Some("only an image, a rectangle, an ellipse or a diamond has a hash");
    }

    let icon = brick.shape == SHAPE_ICON;

    if was.is_some_and(|was| (was == SHAPE_ICON) != icon) {
        return Some("an icon cannot become another shape, nor another shape an icon");
    }

    if icon {
        if !is_icon_name(&brick.text) {
            return Some("an icon is named by 1 to 64 of a-z, 0-9 and -");
        }

        if !brick.points.is_empty() {
            return Some("only a stroke has points");
        }

        if brick.fill != 0 || brick.border != 0 {
            return Some("an icon has no fill and no border");
        }

        if brick.width != brick.height {
            return Some("an icon is square");
        }

        return None;
    }

    let free = brick.shape == SHAPE_TEXT;
    let frame = brick.shape == SHAPE_FRAME;
    let stroke = brick.shape == SHAPE_STROKE;

    if frame && brick.angle != 0.0 {
        return Some("a frame is not turned");
    }

    if was.is_some_and(|was| (was == SHAPE_STROKE) != stroke) {
        return Some("a stroke cannot become another shape, nor another shape a stroke");
    }

    if stroke {
        if brick.points.is_empty() {
            return Some("a stroke has points");
        }

        if !brick.text.is_empty() {
            return Some("a stroke has no text");
        }

        return (brick.fill != 0 || brick.border != 0)
            .then_some("a stroke has no fill and no border");
    }

    if !brick.points.is_empty() {
        return Some("only a stroke has points");
    }

    if was.is_some_and(|was| (was == SHAPE_TEXT) != free) {
        return Some("a free text cannot become a shape, nor a shape a free text");
    }

    // A frame and a page card turn into one another (docs/specs/page-cards-tile.md, item 9:
    // Ctrl+Alt+F on a frame, its undo, a page deleted), into no other shape
    let framed = |shape: u8| shape == SHAPE_FRAME || shape == SHAPE_CARD;

    if was.is_some_and(|was| framed(was) != framed(brick.shape)) {
        return Some("a frame cannot become another shape, nor another shape a frame");
    }

    if frame && brick.text.contains(char::from(10)) {
        return Some("a frame's title is one line");
    }

    if free && (brick.fill != 0 || brick.border != 0) {
        return Some("a free text has no fill and no border");
    }

    (free && (brick.width < MIN_TEXT_SIDE || brick.height < MIN_TEXT_SIDE))
        .then_some("a free text is 16 a side at least")
}

/// BrickPatch
///
/// Usage:  the fields an update changes, one at least.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BrickPatch {
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub fill: Option<u8>,
    pub color: Option<u8>,
    pub border: Option<u8>,
    /// Set with the border whenever either is given (border_of_width): a preset clears the width.
    pub border_width: Option<u8>,
    /// Set with the text size whenever either is given (text_of_size): a preset clears it.
    pub text_px: Option<u8>,
    pub dashed: Option<bool>,
    pub text: Option<String>,
    pub text_size: Option<u8>,
    pub align: Option<u8>,
    pub shape: Option<u8>,
    pub hand_sized: Option<bool>,
    pub points: Option<Vec<u8>>,
    pub order: Option<u32>,
    pub groups: Option<Vec<u32>>,
    pub angle: Option<f64>,
    pub locked: Option<bool>,
    pub image: Option<String>,
    pub inside: Option<u32>,
    pub inside_scale: Option<f32>,
    pub layout: Option<u32>,
    pub look: Option<u32>,
    pub rich: Option<bool>,
    pub font: Option<u8>,
    pub line_height: Option<u8>,
    pub shadow: Option<u32>,
    pub sizing: Option<u8>,
    pub image_fit: Option<u8>,
    /// Set false with `dashed` whenever it is given alone: a dash clears the dots.
    pub dotted: Option<bool>,
    /// The border's own colour, some none to have it follow `color` (docs/specs/stroke-colour.md).
    pub stroke_color: Option<Option<u8>>,
    /// The frame holding it, some none to take it out (docs/specs/layouts-without-limits.md).
    pub parent: Option<BrickRef>,
    pub absolute: Option<bool>,
    pub clip: Option<bool>,
    pub layout_more: Option<String>,
    pub style_more: Option<String>,
    pub definition: Option<String>,
    pub hidden: Option<bool>,
    pub name: Option<String>,
}

/// BrickRef
///
/// Usage:  an arrow's end's brick, or a brick's parent, in a change: none, an id, or the reference
/// of a brick created earlier in the batch.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum BrickRef {
    #[default]
    None,
    Id(u64),
    Ref(String),
}

/// ArrowPatch
///
/// Usage:  the fields an arrow's update changes, one at least, an end whole.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ArrowPatch {
    pub start: Option<ArrowEnd<BrickRef>>,
    pub end: Option<ArrowEnd<BrickRef>>,
    pub width: Option<u8>,
    pub dashed: Option<bool>,
    pub start_head: Option<u8>,
    pub end_head: Option<u8>,
    pub route: Option<u8>,
    pub bends: Option<Vec<f64>>,
    pub text: Option<String>,
    pub text_size: Option<u8>,
    pub label_at: Option<f64>,
    pub color: Option<u8>,
    pub groups: Option<Vec<u32>>,
    pub locked: Option<bool>,
    pub line_width: Option<u8>,
    pub text_px: Option<u8>,
    pub line_height: Option<u8>,
    /// Set false with `dashed` whenever it is given alone: a dash clears the dots.
    pub dotted: Option<bool>,
    /// Its place among the bricks, some none to have it over them all
    /// (docs/specs/layouts-without-limits.md).
    pub order: Option<Option<u32>>,
    pub hidden: Option<bool>,
    pub name: Option<String>,
    pub definition: Option<String>,
}

/// BoardChange
///
/// Usage:  one change of a batch.
#[derive(Clone, Debug, PartialEq)]
pub enum BoardChange {
    CreateBrick {
        reference: String,
        brick: BrickFields,
    },
    UpdateBrick {
        id: u64,
        fields: BrickPatch,
    },
    DeleteBrick {
        id: u64,
    },
    CreateArrow {
        reference: String,
        arrow: ArrowFields<BrickRef>,
    },
    UpdateArrow {
        id: u64,
        fields: ArrowPatch,
    },
    DeleteArrow {
        id: u64,
    },
}

/// ChangeError
///
/// Usage:  the first value of a batch refused: "path: reason".
#[derive(Debug, Clone, PartialEq)]
pub struct ChangeError(pub String);

impl std::fmt::Display for ChangeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ChangeError {}

type Checked<T> = Result<T, ChangeError>;

fn refuse<T>(path: &str, reason: &str) -> Checked<T> {
    Err(ChangeError(format!("{path}: {reason}")))
}

/// parse_changes
///
/// Args:    body: a batch as received, `{ changes: [...] }`
/// Returns: its changes, checked, places and sizes rounded; the first value refused otherwise
pub fn parse_changes(body: &Value) -> Checked<Vec<BoardChange>> {
    let Some(changes) = body
        .as_object()
        .and_then(|record| record.get("changes"))
        .and_then(Value::as_array)
    else {
        return refuse("changes", "not a list");
    };

    if changes.is_empty() || changes.len() > MAX_BATCH {
        return refuse("changes", &format!("not 1 to {MAX_BATCH} changes"));
    }

    changes
        .iter()
        .enumerate()
        .map(|(index, change)| parse_change(change, &index.to_string()))
        .collect()
}

fn parse_change(change: &Value, path: &str) -> Checked<BoardChange> {
    let Some(change) = change.as_object() else {
        return refuse(path, "not an object");
    };

    if let Some(kind) = change.get("kind") {
        if kind.as_str() != Some("arrow") {
            return refuse(&format!("{path}.kind"), "not arrow");
        }

        return parse_arrow_change(change, path);
    }

    match change.get("op").and_then(Value::as_str) {
        Some("create") => {
            only(change, path, &["op", "ref", "brick"])?;
            let reference = reference(change.get("ref"), &format!("{path}.ref"))?;
            let brick = parse_brick(change.get("brick"), &format!("{path}.brick"))?;

            Ok(BoardChange::CreateBrick { reference, brick })
        }
        Some("update") => {
            only(change, path, &["op", "id", "fields"])?;
            let id = brick_id(change.get("id"), &format!("{path}.id"))?;
            let fields = parse_patch(change.get("fields"), &format!("{path}.fields"))?;

            Ok(BoardChange::UpdateBrick { id, fields })
        }
        Some("delete") => {
            only(change, path, &["op", "id"])?;

            Ok(BoardChange::DeleteBrick {
                id: brick_id(change.get("id"), &format!("{path}.id"))?,
            })
        }
        _ => refuse(&format!("{path}.op"), "not create, update or delete"),
    }
}

const BRICK_FIELDS: [&str; 41] = [
    "x",
    "y",
    "width",
    "height",
    "fill",
    "border",
    "dashed",
    "text",
    "textSize",
    "align",
    "shape",
    "color",
    "handSized",
    "points",
    "order",
    "groups",
    "angle",
    "locked",
    "image",
    "inside",
    "insideScale",
    "layout",
    "look",
    "rich",
    "borderWidth",
    "textPx",
    "font",
    "lineHeight",
    "shadow",
    "sizing",
    "imageFit",
    "dotted",
    "strokeColor",
    "parent",
    "absolute",
    "clip",
    "layoutMore",
    "hidden",
    "name",
    "styleMore",
    "definition",
];

// The brick fields present, checked in their order, after the keys are checked; `all` when every
// one is required
fn brick_values(value: Option<&Value>, path: &str, all: bool) -> Checked<BrickPatch> {
    let Some(record) = value.and_then(Value::as_object) else {
        return refuse(path, "not an object");
    };

    for key in record.keys() {
        if !BRICK_FIELDS.contains(&key.as_str()) {
            return refuse(&format!("{path}.{key}"), "unknown field");
        }
    }

    let mut patch = BrickPatch::default();
    let mut any = false;

    for name in BRICK_FIELDS {
        let Some(field) = record.get(name) else {
            // A create without a shape makes a rectangle, as every brick was before ellipses; one
            // without the hand-sized flag follows its text (docs/specs/note.md); one without a
            // colour is Ink (docs/specs/diamond-and-colours.md); one without an alignment is
            // centred (docs/specs/free-text.md)
            // A create without points is not a stroke (docs/specs/pencil.md); one without an
            // order goes on top (docs/specs/stacking-order.md); one without groups is in none;
            // one without an angle is not turned (docs/specs/rotation.md); one without the flag is
            // not locked (docs/specs/lock.md); one without an image is not one
            // (docs/specs/images.md); one without an inside has none, at scale 1, the fields left
            // out (docs/specs/insides.md); one without a layout has none, the field left out
            // (docs/specs/container-layout.md); nor a look: today's look
            // (docs/specs/shape-settings.md); nor the rich flag: a text drawn as typed
            // (docs/specs/rich-text.md)
            if all
                && ![
                    "shape",
                    "handSized",
                    "color",
                    "align",
                    "points",
                    "order",
                    "groups",
                    "angle",
                    "locked",
                    "image",
                    "inside",
                    "insideScale",
                    "layout",
                    "look",
                    "rich",
                    "borderWidth",
                    "textPx",
                    // Nor the POCs' values: today's look (docs/specs/figma-like-pocs.md)
                    "font",
                    "lineHeight",
                    "shadow",
                    "sizing",
                    "imageFit",
                    "dotted",
                    // Nor a border's colour of its own: it follows the brick's
                    // (docs/specs/stroke-colour.md)
                    "strokeColor",
                    // Nor a frame: it lies on the board (docs/specs/layouts-without-limits.md)
                    "parent",
                    "absolute",
                    "clip",
                    "layoutMore",
                    // Nor hidden, nor a name of its own (docs/specs/layers-and-modes.md)
                    "hidden",
                    "name",
                    // Nor a look past its other fields (docs/specs/inspector-looks.md)
                    "styleMore",
                    // Nor a definition (docs/specs/database-diagram.md)
                    "definition",
                ]
                .contains(&name)
            {
                return refuse(&format!("{path}.{name}"), "missing");
            }

            continue;
        };
        let at = format!("{path}.{name}");
        any = true;

        match name {
            "x" => patch.x = Some(placed(field, &at, MAX_USUAL_SIDE, INSIDE_END_X)?),
            "y" => patch.y = Some(placed(field, &at, MAX_USUAL_SIDE, INSIDE_END_Y)?),
            "width" => patch.width = Some(rounded(field, &at, MIN_STROKE_SIDE, MAX_BRICK_SIDE)?),
            "height" => patch.height = Some(rounded(field, &at, MIN_STROKE_SIDE, MAX_BRICK_SIDE)?),
            "fill" => patch.fill = Some(integer(field, &at, MAX_PAINT)?),
            "border" => patch.border = Some(integer(field, &at, BORDER_THICK)?),
            "dashed" => patch.dashed = Some(boolean(field, &at)?),
            "text" => patch.text = Some(text_value(field, &at)?),
            "textSize" => {
                patch.text_size = Some(integer(field, &at, TEXT_SIZES.len() as u8 - 1)?);
            }
            "align" => patch.align = Some(integer(field, &at, MAX_ALIGN)?),
            "shape" => patch.shape = Some(integer(field, &at, MAX_SHAPE)?),
            "color" => patch.color = Some(integer(field, &at, MAX_PAINT)?),
            "handSized" => patch.hand_sized = Some(boolean(field, &at)?),
            "points" => patch.points = Some(points_value(field, &at)?),
            "order" => patch.order = Some(order_value(field, &at)?),
            "angle" => patch.angle = Some(angle_value(field, &at)?),
            "locked" => patch.locked = Some(boolean(field, &at)?),
            "image" => patch.image = Some(image_value(field, &at)?),
            "inside" => patch.inside = Some(inside_value(field, &at)?),
            "insideScale" => patch.inside_scale = Some(inside_scale_value(field, &at)?),
            "layout" => patch.layout = Some(layout_value(field, &at)?),
            "look" => patch.look = Some(look_value(field, &at)?),
            "rich" => patch.rich = Some(boolean(field, &at)?),
            "borderWidth" => {
                patch.border_width = Some(integer(field, &at, MAX_BORDER_HALVES)?);
            }
            "textPx" => patch.text_px = Some(text_px_value(field, &at)?),
            "font" => patch.font = Some(integer(field, &at, MAX_FONT)?),
            "lineHeight" => patch.line_height = Some(line_height_value(field, &at)?),
            "shadow" => patch.shadow = Some(shadow_value(field, &at)?),
            "sizing" => patch.sizing = Some(sizing_value(field, &at)?),
            "imageFit" => patch.image_fit = Some(integer(field, &at, MAX_IMAGE_FIT)?),
            "dotted" => patch.dotted = Some(boolean(field, &at)?),
            "strokeColor" => {
                patch.stroke_color = Some(if field.is_null() {
                    None
                } else {
                    Some(integer(field, &at, MAX_PAINT)?)
                });
            }
            "parent" => patch.parent = Some(brick_ref(field, &at)?),
            "absolute" => patch.absolute = Some(boolean(field, &at)?),
            "clip" => patch.clip = Some(boolean(field, &at)?),
            "layoutMore" => patch.layout_more = Some(layout_more_value(field, &at)?),
            "styleMore" => patch.style_more = Some(style_more_value(field, &at)?),
            "definition" => {
                patch.definition = Some(definition_value(
                    field,
                    &at,
                    &["table", "enum", "type", "view", "group"],
                )?);
            }
            "hidden" => patch.hidden = Some(boolean(field, &at)?),
            "name" => patch.name = Some(name_value(field, &at)?),
            _ => patch.groups = Some(groups_value(field, &at)?),
        }
    }

    if !any {
        return refuse(path, "no field");
    }

    // A width of its own sets the border with it, a preset's as that preset; a width of 0 keeps
    // the border given, its preset's; a border alone clears the width (docs/specs/free-values.md)
    match patch.border_width {
        Some(halves) if halves != 0 => {
            let (border, width) = border_of_width(halves);
            patch.border = Some(border);
            patch.border_width = Some(width);
        }
        None if patch.border.is_some() => patch.border_width = Some(0),
        _ => {}
    }

    // As the border: a text's own size sets its band with it, a preset's as that preset; a size
    // of 0 keeps the size given; a size alone clears its own (docs/specs/free-values.md)
    match patch.text_px {
        Some(px) if px != 0 => {
            let (size, own) = text_of_size(text_units(px));
            patch.text_size = Some(size);
            patch.text_px = Some(own);
        }
        None if patch.text_size.is_some() => patch.text_px = Some(0),
        _ => {}
    }

    // Dots are a dashed line's: dotted sets the dash; a dash given alone clears the dots
    // (docs/specs/figma-like-pocs.md)
    match patch.dotted {
        Some(true) => patch.dashed = Some(true),
        None if patch.dashed.is_some() && !all => patch.dotted = Some(false),
        _ => {}
    }

    Ok(patch)
}

fn parse_brick(value: Option<&Value>, path: &str) -> Checked<BrickFields> {
    let patch = brick_values(value, path, true)?;
    let brick = BrickFields {
        x: patch.x.unwrap_or_default(),
        y: patch.y.unwrap_or_default(),
        width: patch.width.unwrap_or_default(),
        height: patch.height.unwrap_or_default(),
        fill: patch.fill.unwrap_or_default(),
        color: patch.color.unwrap_or_default(),
        border: patch.border.unwrap_or_default(),
        border_width: patch.border_width.unwrap_or_default(),
        text_px: patch.text_px.unwrap_or_default(),
        dashed: patch.dashed.unwrap_or_default(),
        text: patch.text.unwrap_or_default(),
        text_size: patch.text_size.unwrap_or_default(),
        align: patch.align.unwrap_or_default(),
        shape: patch.shape.unwrap_or(SHAPE_RECTANGLE),
        hand_sized: patch.hand_sized.unwrap_or_default(),
        points: patch.points.unwrap_or_default(),
        order: patch.order,
        groups: patch.groups.unwrap_or_default(),
        angle: patch.angle.unwrap_or_default(),
        locked: patch.locked.unwrap_or_default(),
        image: patch.image.unwrap_or_default(),
        inside: patch.inside,
        inside_scale: patch.inside_scale,
        layout: patch.layout,
        look: patch.look,
        rich: patch.rich,
        font: patch.font.unwrap_or_default(),
        line_height: patch.line_height.unwrap_or_default(),
        shadow: patch.shadow.unwrap_or_default(),
        sizing: patch.sizing.unwrap_or_default(),
        image_fit: patch.image_fit.unwrap_or_default(),
        dotted: patch.dotted.unwrap_or_default(),
        stroke_color: patch.stroke_color.flatten(),
        parent: patch.parent.unwrap_or_default(),
        absolute: patch.absolute.unwrap_or_default(),
        clip: patch.clip.unwrap_or_default(),
        layout_more: patch.layout_more.unwrap_or_default(),
        style_more: patch.style_more.unwrap_or_default(),
        definition: patch.definition.unwrap_or_default(),
        hidden: patch.hidden.unwrap_or_default(),
        name: patch.name.unwrap_or_default(),
    };

    match brick_rule(&brick, None) {
        Some(reason) => refuse(path, reason),
        None => Ok(brick),
    }
}

fn parse_patch(value: Option<&Value>, path: &str) -> Checked<BrickPatch> {
    brick_values(value, path, false)
}

// A stroke's points: base64 of points stroke_rule accepts, or '' for none
fn points_value(field: &Value, at: &str) -> Checked<Vec<u8>> {
    let Some(text) = field.as_str() else {
        return refuse(at, "not a string");
    };

    if text.is_empty() {
        return Ok(Vec::new());
    }

    let Some(bytes) = from_base64(text) else {
        return refuse(at, "not base64");
    };

    match stroke_rule(&bytes) {
        Some(reason) => refuse(at, &reason),
        None => Ok(bytes),
    }
}

// An image's hash, or '' for none (docs/specs/images.md)
fn image_value(field: &Value, at: &str) -> Checked<String> {
    match field.as_str() {
        Some(hash) if hash.is_empty() || is_image_hash(hash) => Ok(hash.to_owned()),
        _ => refuse(at, "not an image's hash"),
    }
}

// A layout's settings past its number, as layout_more.rs writes them, "" for none
fn layout_more_value(field: &Value, at: &str) -> Checked<String> {
    match field.as_str() {
        Some(text) if is_layout_more(text) => Ok(text.to_owned()),
        _ => refuse(at, "not a layout's settings"),
    }
}

// A look's settings past its other fields, as style_more.rs writes them, "" for none
fn style_more_value(field: &Value, at: &str) -> Checked<String> {
    match field.as_str() {
        Some(text) if is_style_more(text) => Ok(text.to_owned()),
        _ => refuse(at, "not a look's settings"),
    }
}

// A definition, as database.rs writes it, of one of the kinds given, "" for none
fn definition_value(field: &Value, at: &str, kinds: &[&str]) -> Checked<String> {
    match field.as_str() {
        Some(text)
            if text.is_empty()
                || (kinds.contains(&definition_kind(text)) && is_definition(text)) =>
        {
            Ok(text.to_owned())
        }
        _ => refuse(at, "not a definition"),
    }
}

// A name, a brick's or an arrow's: one line of MAX_NAME_LENGTH characters at most, "" for none
fn name_value(field: &Value, at: &str) -> Checked<String> {
    match field.as_str() {
        Some(name) if name.chars().count() <= MAX_NAME_LENGTH && !name.contains(char::from(10)) => {
            Ok(name.to_owned())
        }
        _ => refuse(
            at,
            &format!("not a line of {MAX_NAME_LENGTH} characters at most"),
        ),
    }
}

// A text, a brick's or a label's: a string of MAX_TEXT_LENGTH characters at most
fn text_value(field: &Value, at: &str) -> Checked<String> {
    let Some(text) = field.as_str() else {
        return refuse(at, "not a string");
    };

    // A grid's cells (docs/specs/one-simple-app.md, item 21): checked whole, longer than a text may be
    if text.starts_with(GRID_MARK) {
        return if read_grid(text).is_some() {
            Ok(text.to_owned())
        } else {
            refuse(at, "not a grid")
        };
    }

    if text.chars().count() > MAX_TEXT_LENGTH {
        return refuse(at, &format!("longer than {MAX_TEXT_LENGTH} characters"));
    }

    Ok(text.to_owned())
}

fn parse_arrow_change(change: &Map<String, Value>, path: &str) -> Checked<BoardChange> {
    match change.get("op").and_then(Value::as_str) {
        Some("create") => {
            only(change, path, &["op", "kind", "ref", "arrow"])?;
            let reference = reference(change.get("ref"), &format!("{path}.ref"))?;
            let patch = arrow_values(change.get("arrow"), &format!("{path}.arrow"), true)?;
            let (Some(start), Some(end), Some(width), Some(dashed), Some(bends)) = (
                patch.start,
                patch.end,
                patch.width,
                patch.dashed,
                patch.bends,
            ) else {
                return refuse(path, "missing");
            };

            Ok(BoardChange::CreateArrow {
                reference,
                arrow: ArrowFields {
                    start,
                    end,
                    width,
                    dashed,
                    // A create without heads or a route has none and is an elbow
                    // (docs/specs/arrow-heads-and-curves.md)
                    start_head: patch.start_head.unwrap_or(HEAD_NONE),
                    end_head: patch.end_head.unwrap_or(HEAD_NONE),
                    route: patch.route.unwrap_or(ROUTE_ELBOW),
                    bends,
                    // A create without a label has none, at the middle (docs/specs/arrow-text.md)
                    text: patch.text.unwrap_or_default(),
                    text_size: patch.text_size.unwrap_or(ARROW_TEXT_SIZE),
                    label_at: patch.label_at.unwrap_or(LABEL_MIDDLE),
                    // A create without a colour is Ink (docs/specs/diamond-and-colours.md)
                    color: patch.color.unwrap_or_default(),
                    // A create without groups is in none (docs/specs/groups.md)
                    groups: patch.groups.unwrap_or_default(),
                    // A create without the flag is not locked (docs/specs/lock.md)
                    locked: patch.locked.unwrap_or_default(),
                    // Nor the POCs' values: today's look (docs/specs/figma-like-pocs.md)
                    line_width: patch.line_width.unwrap_or_default(),
                    text_px: patch.text_px.unwrap_or_default(),
                    line_height: patch.line_height.unwrap_or_default(),
                    dotted: patch.dotted.unwrap_or_default(),
                    // Nor a place among the bricks: over them all
                    order: patch.order.flatten(),
                    hidden: patch.hidden.unwrap_or_default(),
                    name: patch.name.unwrap_or_default(),
                    definition: patch.definition.unwrap_or_default(),
                },
            })
        }
        Some("update") => {
            only(change, path, &["op", "kind", "id", "fields"])?;
            let id = brick_id(change.get("id"), &format!("{path}.id"))?;
            let fields = arrow_values(change.get("fields"), &format!("{path}.fields"), false)?;

            Ok(BoardChange::UpdateArrow { id, fields })
        }
        Some("delete") => {
            only(change, path, &["op", "kind", "id"])?;

            Ok(BoardChange::DeleteArrow {
                id: brick_id(change.get("id"), &format!("{path}.id"))?,
            })
        }
        _ => refuse(&format!("{path}.op"), "not create, update or delete"),
    }
}

const ARROW_FIELDS: [&str; 23] = [
    "start",
    "end",
    "width",
    "dashed",
    "heads",
    "startHead",
    "endHead",
    "route",
    "bends",
    "text",
    "textSize",
    "labelAt",
    "color",
    "groups",
    "locked",
    "lineWidth",
    "textPx",
    "lineHeight",
    "dotted",
    "order",
    "hidden",
    "name",
    "definition",
];

// The fields an arrow's create may leave out; "heads", a head's bit at each end, is what a page
// opened before the heads' kinds still sends
const ARROW_OPTIONAL: [&str; 18] = [
    "heads",
    "startHead",
    "endHead",
    "route",
    "text",
    "textSize",
    "labelAt",
    "color",
    "groups",
    "locked",
    "lineWidth",
    "textPx",
    "lineHeight",
    "dotted",
    "order",
    "hidden",
    "name",
    "definition",
];

fn arrow_values(value: Option<&Value>, path: &str, all: bool) -> Checked<ArrowPatch> {
    let Some(record) = value.and_then(Value::as_object) else {
        return refuse(path, "not an object");
    };

    only(record, path, &ARROW_FIELDS)?;
    let mut patch = ArrowPatch::default();
    let mut any = false;

    for name in ARROW_FIELDS {
        let at = format!("{path}.{name}");
        let Some(received) = record.get(name) else {
            if all && !ARROW_OPTIONAL.contains(&name) {
                return refuse(&at, "missing");
            }

            continue;
        };
        any = true;

        match name {
            "start" => patch.start = Some(parse_end(received, &at)?),
            "end" => patch.end = Some(parse_end(received, &at)?),
            "width" => {
                let width = received.as_f64();

                if width != Some(f64::from(ARROW_THIN)) && width != Some(f64::from(ARROW_THICK)) {
                    return refuse(&at, &format!("not {ARROW_THIN} or {ARROW_THICK}"));
                }

                patch.width = width.map(|w| w as u8);
            }
            "dashed" => patch.dashed = Some(boolean(received, &at)?),
            "heads" => {
                // Bit 0 an Arrow at the start, bit 1 at the end, unless the kinds are named too
                let bits = integer(received, &at, 3)?;
                let arrow_if = |bit: u8| {
                    if bits & bit != 0 {
                        HEAD_ARROW
                    } else {
                        HEAD_NONE
                    }
                };
                patch.start_head.get_or_insert(arrow_if(1));
                patch.end_head.get_or_insert(arrow_if(2));
            }
            "startHead" => patch.start_head = Some(integer(received, &at, HEAD_KINDS - 1)?),
            "endHead" => patch.end_head = Some(integer(received, &at, HEAD_KINDS - 1)?),
            "route" => patch.route = Some(integer(received, &at, ROUTES - 1)?),
            "text" => patch.text = Some(text_value(received, &at)?),
            "textSize" => {
                patch.text_size = Some(integer(received, &at, MAX_LABEL_TEXT_SIZE)?);
            }
            "color" => {
                // The theme's or the board's own (docs/specs/free-values.md)
                patch.color = Some(integer(received, &at, MAX_PAINT)?);
            }
            "groups" => patch.groups = Some(groups_value(received, &at)?),
            "locked" => patch.locked = Some(boolean(received, &at)?),
            // The POCs' values (docs/specs/figma-like-pocs.md): the line's own width in half units
            // (0 keeps Thin or Thick), the label's own size (0, or any 8 to 128 units: a label's
            // presets are its own) and line height, dots
            "lineWidth" => patch.line_width = Some(integer(received, &at, MAX_BORDER_HALVES)?),
            "textPx" => patch.text_px = Some(text_px_value(received, &at)?),
            "lineHeight" => patch.line_height = Some(line_height_value(received, &at)?),
            "dotted" => patch.dotted = Some(boolean(received, &at)?),
            "definition" => {
                patch.definition = Some(definition_value(received, &at, &["relation"])?);
            }
            "hidden" => patch.hidden = Some(boolean(received, &at)?),
            "name" => patch.name = Some(name_value(received, &at)?),
            // Its place among the bricks, null for over them all
            "order" => {
                patch.order = Some(if received.is_null() {
                    None
                } else {
                    Some(order_value(received, &at)?)
                });
            }
            "labelAt" => {
                patch.label_at = match received.as_f64() {
                    Some(place) if (0.0..=1.0).contains(&place) => Some(place),
                    _ => return refuse(&at, "not a number from 0 to 1"),
                };
            }
            _ => {
                let Some(list) = received
                    .as_array()
                    .filter(|list| list.len() % 2 == 0 && list.len() <= MAX_BENDS * 2)
                else {
                    return refuse(
                        &at,
                        &format!("not a list of x, y pairs, {MAX_BENDS} at most"),
                    );
                };

                patch.bends = Some(
                    list.iter()
                        .enumerate()
                        .map(|(k, place)| {
                            let end = if k % 2 == 0 {
                                INSIDE_END_X
                            } else {
                                INSIDE_END_Y
                            };
                            placed(place, &format!("{at}.{k}"), 0.0, end)
                        })
                        .collect::<Checked<Vec<f64>>>()?,
                );
            }
        }
    }

    // As a brick's border: dotted sets the dash, a dash given alone clears the dots
    match patch.dotted {
        Some(true) => patch.dashed = Some(true),
        None if patch.dashed.is_some() && !all => patch.dotted = Some(false),
        _ => {}
    }

    // Both ends given: a carried end needs the other anchored (an update of one end alone is
    // checked by the server against the arrow it changes)
    if let (Some(start), Some(end)) = (&patch.start, &patch.end) {
        check_carried(start, end, path)?;
    }

    if !any {
        return refuse(path, "no field");
    }

    Ok(patch)
}

/// is_anchored
///
/// Args:    end: an arrow's end in a change
/// Returns: whether it is on a brick or on another arrow (docs/specs/free-anchors.md)
/// Purpose: a carried end keeps its offset from an anchored end, so the checks ask it of the other
pub fn is_anchored(end: &ArrowEnd<BrickRef>) -> bool {
    end.brick != BrickRef::None || end.arrow != BrickRef::None
}

/// check_carried
///
/// Args:    start, end: an arrow's two ends; path: where they are, for the error
/// Returns: a ChangeError for a carried end whose other end is not anchored
/// Purpose: a carried end keeps its offset from an anchored end (docs/specs/free-anchors.md), as
///          packages/contracts' checkCarried refuses it
pub fn check_carried(
    start: &ArrowEnd<BrickRef>,
    end: &ArrowEnd<BrickRef>,
    path: &str,
) -> Checked<()> {
    for (carried, other, name) in [(start, end, "start"), (end, start, "end")] {
        if carried.carried && !is_anchored(other) {
            return refuse(
                &format!("{path}.{name}.carried"),
                "carried by an end not anchored",
            );
        }
    }

    Ok(())
}

fn parse_end(value: &Value, path: &str) -> Checked<ArrowEnd<BrickRef>> {
    let Some(record) = value.as_object() else {
        return refuse(path, "not an object");
    };

    only(
        record,
        path,
        &["brick", "side", "at", "x", "y", "arrow", "carried"],
    )?;
    let at = match record.get("at").and_then(Value::as_f64) {
        Some(at) if (0.0..=1.0).contains(&at) => at,
        _ => return refuse(&format!("{path}.at"), "not a number from 0 to 1"),
    };
    let brick = brick_ref(
        record.get("brick").unwrap_or(&Value::Bool(false)),
        &format!("{path}.brick"),
    )?;

    let mut end = ArrowEnd {
        brick,
        side: integer(
            record.get("side").unwrap_or(&Value::Null),
            &format!("{path}.side"),
            SIDE_W,
        )?,
        at,
        x: placed(
            record.get("x").unwrap_or(&Value::Null),
            &format!("{path}.x"),
            0.0,
            INSIDE_END_X,
        )?,
        y: placed(
            record.get("y").unwrap_or(&Value::Null),
            &format!("{path}.y"),
            0.0,
            INSIDE_END_Y,
        )?,
        arrow: BrickRef::None,
        carried: false,
    };

    // An end on another arrow (docs/specs/free-anchors.md): on it, not on a brick, side 0
    match record.get("arrow") {
        None | Some(Value::Null) => {}
        Some(host) => {
            if end.brick != BrickRef::None {
                return refuse(
                    &format!("{path}.arrow"),
                    "an end on both a brick and an arrow",
                );
            }

            if end.side != 0 {
                return refuse(&format!("{path}.side"), "not 0 for an end on an arrow");
            }

            end.arrow = match host {
                Value::String(_) => BrickRef::Ref(reference(Some(host), &format!("{path}.arrow"))?),
                _ => BrickRef::Id(brick_id(Some(host), &format!("{path}.arrow"))?),
            };
        }
    }

    // A carried end is free: its place is an offset from the other end; false is not carried
    if let Some(carried) = record.get("carried")
        && boolean(carried, &format!("{path}.carried"))?
    {
        if is_anchored(&end) {
            return refuse(&format!("{path}.carried"), "a carried end anchored");
        }

        end.carried = true;
    }

    Ok(end)
}

fn reference(value: Option<&Value>, path: &str) -> Checked<String> {
    match value.and_then(Value::as_str) {
        Some(text) if (1..=64).contains(&text.encode_utf16().count()) => Ok(text.to_owned()),
        _ => refuse(path, "not a reference of 1 to 64 characters"),
    }
}

// Refuses any key but those listed, the first met
fn only(value: &Map<String, Value>, path: &str, keys: &[&str]) -> Checked<()> {
    for key in value.keys() {
        if !keys.contains(&key.as_str()) {
            return refuse(&format!("{path}.{key}"), "unknown field");
        }
    }

    Ok(())
}

fn brick_id(value: Option<&Value>, path: &str) -> Checked<u64> {
    match value.and_then(Value::as_f64) {
        Some(id) if id.fract() == 0.0 && (1.0..=9_007_199_254_740_991.0).contains(&id) => {
            Ok(id as u64)
        }
        _ => refuse(path, "not a brick id"),
    }
}

// A brick named by a change: null for none, an id, or the reference of one the batch creates
fn brick_ref(value: &Value, path: &str) -> Checked<BrickRef> {
    Ok(match value {
        Value::Null => BrickRef::None,
        Value::String(_) => BrickRef::Ref(reference(Some(value), path)?),
        _ => BrickRef::Id(brick_id(Some(value), path)?),
    })
}

fn boolean(value: &Value, path: &str) -> Checked<bool> {
    value
        .as_bool()
        .map_or_else(|| refuse(path, "not a boolean"), Ok)
}

fn rounded(value: &Value, path: &str, min: f64, max: f64) -> Checked<f64> {
    let Some(number) = value.as_f64().filter(|n| n.is_finite()) else {
        return refuse(path, "not a number");
    };
    let result = js_round(number / CHUNK_STEP) * CHUNK_STEP;

    if result < min || result > max {
        return refuse(
            path,
            &format!("not within {} and {}", js_string(min), js_string(max)),
        );
    }

    Ok(result)
}

// A coordinate rounded to the step, on the board (within BOARD_EXTENT, less `reach`: a brick's
// side) or in the insides' regions (from INSIDE_ORIGIN to `end`, less `reach`;
// docs/specs/insides.md)
fn placed(value: &Value, path: &str, reach: f64, end: f64) -> Checked<f64> {
    let Some(number) = value.as_f64().filter(|n| n.is_finite()) else {
        return refuse(path, "not a number");
    };
    let result = js_round(number / CHUNK_STEP) * CHUNK_STEP;

    if (result < -BOARD_EXTENT || result > BOARD_EXTENT - reach)
        && (result < INSIDE_ORIGIN || result > end - reach)
    {
        return refuse(
            path,
            &format!(
                "not within {} and {}, nor in an inside",
                js_string(-BOARD_EXTENT),
                js_string(BOARD_EXTENT - reach)
            ),
        );
    }

    Ok(result)
}

// A frame's inside: 0 for none, or an id to MAX_INSIDE_ID (docs/specs/insides.md)
fn inside_value(value: &Value, path: &str) -> Checked<u32> {
    match value.as_f64() {
        Some(n) if n.fract() == 0.0 && n >= 0.0 && n <= f64::from(MAX_INSIDE_ID) => Ok(n as u32),
        _ => refuse(path, &format!("not an integer from 0 to {MAX_INSIDE_ID}")),
    }
}

// A frame's layout, packed: 0 for none, or a value is_layout accepts
// (docs/specs/container-layout.md)
fn layout_value(value: &Value, path: &str) -> Checked<u32> {
    match value.as_f64() {
        Some(n)
            if n.fract() == 0.0 && n >= 0.0 && n <= f64::from(u32::MAX) && is_layout(n as u32) =>
        {
            Ok(n as u32)
        }
        _ => refuse(path, "not a layout"),
    }
}

// A brick's look, packed: 0 for today's, or a value is_look accepts (docs/specs/shape-settings.md)
fn look_value(value: &Value, path: &str) -> Checked<u32> {
    match value.as_f64() {
        Some(n) if n.fract() == 0.0 && n.abs() <= f64::from(u32::MAX) && is_look(n as i64) => {
            Ok(n as u32)
        }
        _ => refuse(path, "not a look"),
    }
}

// The scale a frame's inside is drawn at, kept to a float32 as a chunk holds it
fn inside_scale_value(value: &Value, path: &str) -> Checked<f32> {
    match value.as_f64() {
        Some(n)
            if n.is_finite()
                && n >= f64::from(MIN_INSIDE_SCALE)
                && n <= f64::from(MAX_INSIDE_SCALE) =>
        {
            Ok(n as f32)
        }
        _ => refuse(
            path,
            &format!(
                "not a scale from {} to {}",
                js_string(f64::from(MIN_INSIDE_SCALE)),
                js_string(f64::from(MAX_INSIDE_SCALE))
            ),
        ),
    }
}

// A brick's or an arrow's groups: MAX_GROUP_DEPTH group ids at most, 1 to MAX_GROUP_ID, none
// twice (docs/specs/groups.md)
fn groups_value(value: &Value, path: &str) -> Checked<Vec<u32>> {
    let ids = value
        .as_array()
        .filter(|list| list.len() <= MAX_GROUP_DEPTH)
        .and_then(|list| {
            list.iter()
                .map(|id| match id.as_f64() {
                    Some(n) if n.fract() == 0.0 && n >= 1.0 && n <= f64::from(MAX_GROUP_ID) => {
                        Some(n as u32)
                    }
                    _ => None,
                })
                .collect::<Option<Vec<u32>>>()
        });
    let Some(ids) = ids else {
        return refuse(
            path,
            &format!("not a list of {MAX_GROUP_DEPTH} group ids at most, from 1 to {MAX_GROUP_ID}"),
        );
    };

    if group_rule(&ids).is_some() {
        return refuse(path, "a group twice");
    }

    Ok(ids)
}

// An angle: a number of turns from 0 inclusive to 1 exclusive, kept to its step
// (docs/specs/rotation.md)
fn angle_value(value: &Value, path: &str) -> Checked<f64> {
    match value.as_f64() {
        Some(n) if (0.0..1.0).contains(&n) => Ok(angle_of(angle_step(n))),
        _ => refuse(path, "not an angle from 0 to 1 (a turn)"),
    }
}

// An order: an integer from 0 to MAX_ORDER (docs/specs/stacking-order.md)
fn order_value(value: &Value, path: &str) -> Checked<u32> {
    match value.as_f64() {
        Some(n) if n.fract() == 0.0 && n >= 0.0 && n <= f64::from(MAX_ORDER) => Ok(n as u32),
        _ => refuse(path, &format!("not an integer from 0 to {MAX_ORDER}")),
    }
}

// A text's own size's code: 0, or a whole one from MIN_TEXT_PX to MAX_TEXT_PX
fn text_px_value(value: &Value, path: &str) -> Checked<u8> {
    match integer(value, path, MAX_TEXT_PX) {
        Ok(px) if px != 0 && px < MIN_TEXT_PX => refuse(
            path,
            &format!("not 0 nor an integer from {MIN_TEXT_PX} to {MAX_TEXT_PX}"),
        ),
        checked => checked,
    }
}

// A line height (docs/specs/figma-like-pocs.md): 0 for the default, else 100 to 200 percent
fn line_height_value(value: &Value, path: &str) -> Checked<u8> {
    match integer(value, path, MAX_LINE_HEIGHT) {
        Ok(height) if !is_line_height(height) => refuse(
            path,
            &format!("not 0 nor an integer from {MIN_LINE_HEIGHT} to {MAX_LINE_HEIGHT}"),
        ),
        checked => checked,
    }
}

// A drop shadow, packed (docs/specs/figma-like-pocs.md): offsets, blur and paint in their ranges
fn shadow_value(value: &Value, path: &str) -> Checked<u32> {
    match value.as_f64() {
        Some(n)
            if n.fract() == 0.0 && n >= 0.0 && n <= f64::from(u32::MAX) && is_shadow(n as u32) =>
        {
            Ok(n as u32)
        }
        _ => refuse(
            path,
            "not a shadow: x and y -64 to 63, a blur 0 to 64 and a paint 0 to 254, packed",
        ),
    }
}

// A sizing, packed (docs/specs/figma-like-pocs.md): each axis fixed, hug or fill
fn sizing_value(value: &Value, path: &str) -> Checked<u8> {
    match integer(value, path, u8::MAX) {
        Ok(sizing) if !is_sizing(sizing) => {
            refuse(path, "not a sizing: 0 to 2 a side, the width in bits 0-1")
        }
        checked => checked,
    }
}

fn integer(value: &Value, path: &str, max: u8) -> Checked<u8> {
    match value.as_f64() {
        Some(n) if n.fract() == 0.0 && n >= 0.0 && n <= f64::from(max) => Ok(n as u8),
        _ => refuse(path, &format!("not an integer from 0 to {max}")),
    }
}

/// js_string
///
/// Args:    value: a number
/// Returns: it as JavaScript's String() writes it (an integer without a fraction)
pub fn js_string(value: f64) -> String {
    crate::numbers::json_number(value).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn error(body: Value) -> String {
        parse_changes(&body).unwrap_err().0
    }

    #[test]
    fn checks_a_brick_create_rounding_its_places() {
        let changes = parse_changes(
            &json!({ "changes": [{ "op": "create", "ref": "n1", "brick": {
            "x": 10.01, "y": -5, "width": 160, "height": 80, "fill": 2, "border": 1,
            "dashed": false, "text": "Note", "textSize": 1 } }] }),
        )
        .unwrap();
        let BoardChange::CreateBrick { brick, .. } = &changes[0] else {
            panic!("not a create")
        };
        assert_eq!(brick.x, 10.0);
        assert_eq!(brick.text_size, 1);
    }

    #[test]
    fn turns_a_frame_and_a_page_card_into_one_another_and_neither_into_another_shape() {
        let card = match &parse_changes(&json!({ "changes": [{ "op": "create", "ref": "c",
            "brick": { "x": 0, "y": 0, "width": 320, "height": 200, "fill": 0, "border": 0,
            "dashed": false, "text": "Plans", "textSize": 1, "shape": SHAPE_CARD, "inside": 3 } }] }))
        .unwrap()[0]
        {
            BoardChange::CreateBrick { brick, .. } => brick.clone(),
            _ => panic!("not a create"),
        };
        let frame = BrickFields {
            shape: SHAPE_FRAME,
            inside: None,
            ..card.clone()
        };
        let rectangle = BrickFields {
            shape: SHAPE_RECTANGLE,
            inside: None,
            ..card.clone()
        };
        let refused = Some("a frame cannot become another shape, nor another shape a frame");

        assert_eq!(brick_rule(&card, Some(SHAPE_FRAME)), None);
        assert_eq!(brick_rule(&frame, Some(SHAPE_CARD)), None);
        assert_eq!(brick_rule(&rectangle, Some(SHAPE_CARD)), refused);
        assert_eq!(brick_rule(&card, Some(SHAPE_RECTANGLE)), refused);
    }

    #[test]
    fn says_which_value_it_refuses() {
        assert_eq!(error(json!({})), "changes: not a list");
        assert_eq!(
            error(json!({ "changes": [] })),
            "changes: not 1 to 500 changes"
        );
        assert_eq!(
            error(json!({ "changes": [{ "op": "move" }] })),
            "0.op: not create, update or delete"
        );
        assert_eq!(
            error(
                json!({ "changes": [{ "op": "update", "id": 3, "fields": { "width": 33000 } }] })
            ),
            "0.fields.width: not within 1 and 32000"
        );
        assert_eq!(
            error(json!({ "changes": [{ "op": "update", "id": 3, "fields": { "colour": 1 } }] })),
            "0.fields.colour: unknown field"
        );
        assert_eq!(
            error(json!({ "changes": [{ "op": "delete", "id": 0 }] })),
            "0.id: not a brick id"
        );
        assert_eq!(
            error(json!({ "changes": [{ "op": "update", "id": 1, "fields": {} }] })),
            "0.fields: no field"
        );
    }

    #[test]
    fn checks_an_arrow_change() {
        let end = json!({ "brick": "n1", "side": 1, "at": 0.5, "x": 10, "y": 20 });
        let changes = parse_changes(
            &json!({ "changes": [{ "op": "create", "kind": "arrow", "ref": "a1", "arrow": {
            "start": end, "end": { "brick": null, "side": 3, "at": 0, "x": 300, "y": 20 },
            "width": 2, "dashed": true, "heads": 2, "bends": [100, 20, 100, 40] } }] }),
        )
        .unwrap();
        let BoardChange::CreateArrow { arrow, .. } = &changes[0] else {
            panic!("not an arrow")
        };
        assert_eq!(arrow.start.brick, BrickRef::Ref("n1".into()));
        assert_eq!(arrow.end.brick, BrickRef::None);
        // The heads' bits of an older page: an Arrow at the end, on an elbow
        assert_eq!(
            (arrow.start_head, arrow.end_head, arrow.route),
            (HEAD_NONE, HEAD_ARROW, ROUTE_ELBOW)
        );
        assert_eq!(
            error(
                json!({ "changes": [{ "op": "update", "kind": "arrow", "id": 1, "fields": { "route": 3 } }] })
            ),
            "0.fields.route: not an integer from 0 to 2"
        );
        assert_eq!(
            error(
                json!({ "changes": [{ "op": "update", "kind": "arrow", "id": 1, "fields": { "bends": [1, 2, 3] } }] })
            ),
            "0.fields.bends: not a list of x, y pairs, 16 at most"
        );
        assert_eq!(
            error(
                json!({ "changes": [{ "op": "update", "kind": "arrow", "id": 1, "fields": { "width": 3 } }] })
            ),
            "0.fields.width: not 1 or 2"
        );
    }
}
