// The brick (docs/specs/brick.md), as packages/contracts/src/board.brick.ts defines it: its fills,
// colours, borders, text sizes and alignments, shapes (docs/specs/ellipse.md, docs/specs/note.md,
// docs/specs/diamond-and-colours.md, docs/specs/free-text.md, docs/specs/frames.md) and limits, and the bricks of a board held as columns of the same length.

use crate::numbers::js_round;

/// The fills a brick may have, 0xRRGGBB, by index.
pub const BRICK_FILLS: [u32; 8] = [
    0xffffff, 0xeceef1, 0xdce8ff, 0xddf3e4, 0xfff1c2, 0xffe6d1, 0xfde0e6, 0xece3ff,
];

/// The colours a brick or an arrow may have, 0xRRGGBB, by index (docs/specs/diamond-and-colours.md):
/// Ink, Grey, Blue, Green, Amber, Orange, Red, Violet. A border or a line takes the colour.
pub const BRICK_COLORS: [u32; 8] = [
    0x3b4250, 0x868e9c, 0x3366d6, 0x2f9e5b, 0xd19a1a, 0xe8590c, 0xe03131, 0x7048e8,
];

/// The texts' shades of BRICK_COLORS, darker so they read on the colour's own fill.
pub const BRICK_TEXT_COLORS: [u32; 8] = [
    0x1d2128, 0x5c6370, 0x2b57b8, 0x237a46, 0x8f6610, 0xb8460a, 0xb32525, 0x5a38c2,
];

/// The borders' widths, by value (none, thin, thick).
pub const BORDER_WIDTHS: [f64; 3] = [0.0, 1.5, 3.0];

/// The thick border's value.
pub const BORDER_THICK: u8 = 2;

/// The text sizes, by value (S, M, L, XL, H3, H2, H1, Display), in board units
/// (docs/specs/free-text.md).
pub const TEXT_SIZES: [f64; 8] = [12.0, 14.0, 18.0, 24.0, 32.0, 48.0, 64.0, 96.0];

/// The largest size of an arrow's label: XL, as its two bits hold (docs/specs/free-text.md).
pub const MAX_LABEL_TEXT_SIZE: u8 = 3;

/// The alignments of a brick's text: centred (every brick before, so 0), left or right.
pub const ALIGN_CENTER: u8 = 0;
pub const ALIGN_LEFT: u8 = 1;
pub const ALIGN_RIGHT: u8 = 2;

/// The highest alignment.
pub const MAX_ALIGN: u8 = ALIGN_RIGHT;

/// The shapes a brick may have: a rectangle, the ellipse inscribed in its box, a note, or the
/// diamond whose corners are the middles of its box's sides.
pub const SHAPE_RECTANGLE: u8 = 0;
pub const SHAPE_ELLIPSE: u8 = 1;
pub const SHAPE_NOTE: u8 = 2;
pub const SHAPE_DIAMOND: u8 = 3;

/// A free text (docs/specs/free-text.md): no fill, no border, only its text.
pub const SHAPE_TEXT: u8 = 4;

/// A frame (docs/specs/frames.md): a titled rectangle drawn behind the other bricks, its text its
/// title above it, that carries what lies inside it.
pub const SHAPE_FRAME: u8 = 5;

/// The room between a frame's title and its top side, in board units: the title's line ends this
/// far above the frame (docs/specs/frames.md).
pub const FRAME_TITLE_GAP: f64 = 6.0;

/// A stroke (docs/specs/pencil.md): a line drawn by hand with the Pencil, its points kept with it
/// (stroke.rs); no text, no fill, no border.
pub const SHAPE_STROKE: u8 = 6;

/// An image (docs/specs/images.md): a picture the server keeps, named by its hash, drawn over its
/// box; no text, no fill, a border.
pub const SHAPE_IMAGE: u8 = 7;

/// An icon (docs/specs/icon-library.md): a line icon of the library, its name its text, drawn in
/// its colour; no fill, no border, its sides equal.
pub const SHAPE_ICON: u8 = 8;

/// The longest name an icon may have, in characters.
pub const MAX_ICON_NAME: usize = 64;

/// The smallest side an icon may have, in board units.
pub const MIN_ICON_SIDE: f64 = 16.0;

/// The highest shape a brick may have.
pub const MAX_SHAPE: u8 = SHAPE_ICON;

/// is_icon_name
///
/// Args:    name: an icon's
/// Returns: whether it has an icon name's form: 1 to MAX_ICON_NAME of a to z, 0 to 9 and "-" (the
/// library may not hold it: an unknown name draws as "?")
pub fn is_icon_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_ICON_NAME
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// is_image_hash
///
/// Args:    value: a string
/// Returns: whether it is an image's hash: the SHA-256 of its bytes, 64 lowercase hexadecimal
/// digits
pub fn is_image_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The smallest and the largest side of a brick, in board units.
pub const MIN_BRICK_SIDE: f64 = 40.0;
pub const MAX_BRICK_SIDE: f64 = 2047.0;

/// The smallest side of a free text, in board units: under a line of size S and its padding, so
/// a text of one line is never refused (docs/specs/free-text.md).
pub const MIN_TEXT_SIDE: f64 = 16.0;

/// The smallest side of a stroke, in board units: a dot, or a straight line, is as thin as that
/// (docs/specs/pencil.md).
pub const MIN_STROKE_SIDE: f64 = 1.0;

/// The highest order a brick may have (docs/specs/stacking-order.md): 2^22 orders, the depth
/// buffer's half (the frames take the other half).
pub const MAX_ORDER: u32 = (1 << 22) - 1;

/// The step between the orders given in turn: a free one always lies between two of them.
pub const ORDER_STEP: u32 = 2;

/// Where a board's orders start when they are numbered (a migration, a seed, a renumbering): a
/// quarter of the range up, so bricks sent to the back have room as those brought to the front do.
pub const ORDER_START: u32 = 1 << 20;

/// The steps of a turn a brick's angle is kept in (docs/specs/rotation.md): its changes give the
/// angle in turns, from 0 inclusive to 1 exclusive, rounded to 1/ANGLE_STEPS; a chunk holds it as
/// a u16 of steps.
pub const ANGLE_STEPS: f64 = 65_536.0;

/// angle_step, angle_of
///
/// Usage:  an angle in turns rounded to its step (a whole turn back to 0), and a step back in
/// turns; the same rounding as the front's (half away from zero, as JavaScript's for positives).
pub fn angle_step(turns: f64) -> u16 {
    (js_round(turns * ANGLE_STEPS).rem_euclid(ANGLE_STEPS)) as u16
}

pub fn angle_of(step: u16) -> f64 {
    f64::from(step) / ANGLE_STEPS
}

/// How far a brick may reach from its top-left corner's cell, turned (docs/specs/rotation.md): the
/// diagonal of the largest brick, ceil(MAX_BRICK_SIDE × √2).
pub const MAX_REACH: f64 = 2895.0;

/// turned_box
///
/// Args:    x, y, width, height: a brick's place and size, unturned; angle: its angle, in turns
/// Returns: the box square to the board that holds it turned about its centre: left, top, right,
/// bottom; its own box when it is not turned
/// Purpose: the chunks and tiles a turned brick covers (docs/specs/rotation.md)
pub fn turned_box(x: f64, y: f64, width: f64, height: f64, angle: f64) -> (f64, f64, f64, f64) {
    if angle == 0.0 {
        return (x, y, x + width, y + height);
    }

    let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
    let half_width = (width * cos.abs() + height * sin.abs()) / 2.0;
    let half_height = (width * sin.abs() + height * cos.abs()) / 2.0;
    let (center_x, center_y) = (x + width / 2.0, y + height / 2.0);

    (
        center_x - half_width,
        center_y - half_height,
        center_x + half_width,
        center_y + half_height,
    )
}

/// numbered_order
///
/// Args:    i: a brick's place among the bricks numbered in drawing order
/// Returns: its order: ORDER_START, then every other integer, MAX_ORDER past the end
/// Purpose: the orders a seed or the diagrams' gallery gives, so that each lies between two free
/// ones and bricks sent to the back have room (docs/specs/stacking-order.md)
pub fn numbered_order(i: usize) -> u32 {
    (ORDER_START as usize + i * ORDER_STEP as usize).min(MAX_ORDER as usize) as u32
}

/// The deepest a brick or an arrow may lie in groups (docs/specs/groups.md): its groups, the ids
/// of the groups holding it from the outermost to the innermost, hold this many at most.
pub const MAX_GROUP_DEPTH: usize = 16;

/// The highest id a group may have: the ids run from 1 to it (0 is none).
pub const MAX_GROUP_ID: u32 = (1 << 31) - 1;

/// group_rule
///
/// Args:    groups: a brick's or an arrow's groups
/// Returns: why they are refused (too deep, an id out of range, a group twice), or None
pub fn group_rule(groups: &[u32]) -> Option<&'static str> {
    if groups.len() > MAX_GROUP_DEPTH {
        return Some("deeper than 16 groups");
    }

    if groups.iter().any(|&id| id == 0 || id > MAX_GROUP_ID) {
        return Some("a group id out of range");
    }

    if groups
        .iter()
        .enumerate()
        .any(|(i, id)| groups[..i].contains(id))
    {
        return Some("a group twice");
    }

    None
}

/// groups_to_blob, groups_from_blob
///
/// Usage:  a brick's or an arrow's groups as SQLite stores them: u32 ids, little-endian, from the
/// outermost to the innermost; empty for none (docs/specs/groups.md).
pub fn groups_to_blob(groups: &[u32]) -> Vec<u8> {
    groups.iter().flat_map(|id| id.to_le_bytes()).collect()
}

pub fn groups_from_blob(blob: &[u8]) -> Vec<u32> {
    blob.as_chunks::<4>()
        .0
        .iter()
        .map(|bytes| u32::from_le_bytes(*bytes))
        .collect()
}

/// Where the insides' regions start, on each axis (docs/specs/insides.md): a frame's inside is a
/// far region of the same plane, past 2^30 on both axes, where nothing of the board itself lies.
pub const INSIDE_ORIGIN: f64 = 1_073_741_824.0;

/// The side of one inside's region, in board units: 2^20.
pub const INSIDE_SIDE: f64 = 1_048_576.0;

/// The regions laid in a row before the next row starts.
pub const INSIDE_COLUMNS: u32 = 1024;

/// The room left around an inside's origin in its region, so its contents may also reach up and
/// left of it: 2^18.
pub const INSIDE_PAD: f64 = 262_144.0;

/// The smallest and the largest scale a frame's inside may be drawn at, its contents times the
/// scale within the frame.
pub const MIN_INSIDE_SCALE: f32 = 1.0 / 256.0;
pub const MAX_INSIDE_SCALE: f32 = 16.0;

/// The highest id an inside may have: they are reserved as the groups' are (1 to it; 0 is none).
pub const MAX_INSIDE_ID: u32 = MAX_GROUP_ID;

/// Where the regions end, on each axis: the last column's and the last row's far side.
pub const INSIDE_END_X: f64 = INSIDE_ORIGIN + INSIDE_COLUMNS as f64 * INSIDE_SIDE;
pub const INSIDE_END_Y: f64 =
    INSIDE_ORIGIN + (MAX_INSIDE_ID as f64 / INSIDE_COLUMNS as f64).ceil() * INSIDE_SIDE;

/// inside_origin
///
/// Args:    id: an inside's, 1 to MAX_INSIDE_ID
/// Returns: the point of its region its frame's top-left corner maps to: its region's corner, past
/// INSIDE_PAD on each axis
pub fn inside_origin(id: u32) -> (f64, f64) {
    let index = id.saturating_sub(1);

    (
        INSIDE_ORIGIN + f64::from(index % INSIDE_COLUMNS) * INSIDE_SIDE + INSIDE_PAD,
        INSIDE_ORIGIN + f64::from(index / INSIDE_COLUMNS) * INSIDE_SIDE + INSIDE_PAD,
    )
}

/// inside_at
///
/// Args:    x, y: a board point
/// Returns: the id of the inside whose region holds it, 0 for the board itself
pub fn inside_at(x: f64, y: f64) -> u32 {
    if !(x >= INSIDE_ORIGIN && y >= INSIDE_ORIGIN) {
        return 0;
    }

    let column = ((x - INSIDE_ORIGIN) / INSIDE_SIDE).floor();

    if column >= f64::from(INSIDE_COLUMNS) {
        return 0;
    }

    let id = ((y - INSIDE_ORIGIN) / INSIDE_SIDE).floor() * f64::from(INSIDE_COLUMNS) + column + 1.0;

    if id <= f64::from(MAX_INSIDE_ID) {
        id as u32
    } else {
        0
    }
}

/// in_inside
///
/// Args:    x, y: a brick's corner
/// Returns: whether it lies in an inside's region rather than on the board: the bounds and the
/// preview pass over such a brick (docs/specs/insides.md)
pub fn in_inside(x: f64, y: f64) -> bool {
    x >= INSIDE_ORIGIN || y >= INSIDE_ORIGIN
}

/// The longest text of a brick, in characters (code points).
pub const MAX_TEXT_LENGTH: usize = 500;

/// The longest definition of a Database page's object (docs/specs/database-editor.md): a table's,
/// an enum's or a relation's text is a JSON object starting `{"v":`, about 150 characters a
/// column, so it may be longer than a written text.
pub const MAX_DEFINITION_LENGTH: usize = 20_000;

/// max_text_length
///
/// Args:    text: a brick's or a label's text
/// Returns: the most characters it may have: MAX_DEFINITION_LENGTH for a definition (a text
///          starting `{"v":`), MAX_TEXT_LENGTH otherwise
pub fn max_text_length(text: &str) -> usize {
    if text.starts_with("{\"v\":") {
        MAX_DEFINITION_LENGTH
    } else {
        MAX_TEXT_LENGTH
    }
}

/// A brick's or an arrow's role on a diagram page (docs/specs/diagram-pages.md): NO_ROLE for none,
/// an annotation, as every brick of a whiteboard, or one of its page's type's roles, up to
/// MAX_ROLE. The contracts check only the range: a role's meaning is its type's.
pub const NO_ROLE: u8 = 0;
pub const MAX_ROLE: u8 = u8::MAX;

/// Bricks
///
/// Usage:  the bricks of a board or a chunk, as columns of the same length, in drawing order:
/// the corner in board units (float64, so a brick of an inside's region, past 2^30, keeps its
/// 1/32 step; docs/specs/insides.md), the size (float32), the fill, border, text size, alignment and shape
/// by value, dashed and hand-sized 0 or 1 (docs/specs/note.md), the text, and a stroke's points
/// (stroke.rs, docs/specs/pencil.md; empty for any other shape), and its place in the stacking
/// order (0 to MAX_ORDER, the higher drawn over; docs/specs/stacking-order.md), and the groups
/// holding it, from the outermost to the innermost (docs/specs/groups.md).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Bricks {
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub width: Vec<f32>,
    pub height: Vec<f32>,
    pub fill: Vec<u8>,
    pub color: Vec<u8>,
    pub border: Vec<u8>,
    pub dashed: Vec<u8>,
    pub text_size: Vec<u8>,
    pub align: Vec<u8>,
    pub shape: Vec<u8>,
    pub hand_sized: Vec<u8>,
    pub text: Vec<String>,
    pub points: Vec<Vec<u8>>,
    pub order: Vec<u32>,
    pub groups: Vec<Vec<u32>>,
    pub angle: Vec<u16>,
    /// 1 for a locked brick (docs/specs/lock.md), 0 otherwise.
    pub locked: Vec<u8>,
    /// An image's hash, empty for any other shape (docs/specs/images.md).
    pub image: Vec<String>,
    /// An image's average colour, 0xRRGGBB; 0 for any other shape.
    pub image_average: Vec<u32>,
    /// A frame's inside (docs/specs/insides.md), 0 for none and for any other shape.
    pub inside: Vec<u32>,
    /// The scale its inside is drawn at within the frame, 1 when it has none.
    pub inside_scale: Vec<f32>,
    /// A frame's layout, packed (layout.rs, docs/specs/container-layout.md), 0 for none and for any
    /// other shape.
    pub layout: Vec<u32>,
    /// Its look, packed (look.rs, docs/specs/shape-settings.md): a rectangle's corners, slant and
    /// points, a filled shape's fill opacity; 0 for today's look.
    pub look: Vec<u16>,
    /// 1 for a brick whose text is read as rich text (rich_text.rs, docs/specs/rich-text.md), 0
    /// for a text drawn as typed.
    pub rich: Vec<u8>,
    /// Its role on a diagram page (docs/specs/diagram-pages.md): a table, a column, a relation…,
    /// whose meaning is its page's type's; 0 for none, as every brick of a whiteboard.
    pub role: Vec<u8>,
}

impl Bricks {
    /// with_capacity
    ///
    /// Args:    count: the bricks to come
    /// Returns: no brick, room for `count`
    pub fn with_capacity(count: usize) -> Self {
        Self {
            x: Vec::with_capacity(count),
            y: Vec::with_capacity(count),
            width: Vec::with_capacity(count),
            height: Vec::with_capacity(count),
            fill: Vec::with_capacity(count),
            color: Vec::with_capacity(count),
            border: Vec::with_capacity(count),
            dashed: Vec::with_capacity(count),
            text_size: Vec::with_capacity(count),
            align: Vec::with_capacity(count),
            shape: Vec::with_capacity(count),
            hand_sized: Vec::with_capacity(count),
            text: Vec::with_capacity(count),
            points: Vec::with_capacity(count),
            order: Vec::with_capacity(count),
            groups: Vec::with_capacity(count),
            angle: Vec::with_capacity(count),
            locked: Vec::with_capacity(count),
            image: Vec::with_capacity(count),
            image_average: Vec::with_capacity(count),
            inside: Vec::with_capacity(count),
            inside_scale: Vec::with_capacity(count),
            layout: Vec::with_capacity(count),
            look: Vec::with_capacity(count),
            rich: Vec::with_capacity(count),
            role: Vec::with_capacity(count),
        }
    }

    /// len
    ///
    /// Returns: the number of bricks
    pub fn len(&self) -> usize {
        self.x.len()
    }

    /// is_empty
    ///
    /// Returns: whether there is no brick
    pub fn is_empty(&self) -> bool {
        self.x.is_empty()
    }

    /// push
    ///
    /// Args:    brick: one brick's values
    /// Returns: nothing; the brick added last
    pub fn push(&mut self, brick: &Brick) {
        self.x.push(brick.x);
        self.y.push(brick.y);
        self.width.push(brick.width);
        self.height.push(brick.height);
        self.fill.push(brick.fill);
        self.color.push(brick.color);
        self.border.push(brick.border);
        self.dashed.push(brick.dashed);
        self.text_size.push(brick.text_size);
        self.align.push(brick.align);
        self.shape.push(brick.shape);
        self.hand_sized.push(brick.hand_sized);
        self.text.push(brick.text.clone());
        self.points.push(brick.points.clone());
        self.order.push(brick.order);
        self.groups.push(brick.groups.clone());
        self.angle.push(brick.angle);
        self.locked.push(brick.locked);
        self.image.push(brick.image.clone());
        self.image_average.push(brick.image_average);
        self.inside.push(brick.inside);
        self.inside_scale.push(brick.inside_scale);
        self.layout.push(brick.layout);
        self.look.push(brick.look);
        self.rich.push(brick.rich);
        self.role.push(brick.role);
    }

    /// subset_shapes
    ///
    /// Args:    indices: bricks of these columns, in the order wanted
    /// Returns: those bricks' places, sizes and fills, in that order, their texts left empty but a
    /// frame's title and a rich free text's, whose bars the preview paints (docs/specs/rich-text.md;
    /// what the preview paints, copying no other text)
    pub fn subset_shapes(&self, indices: &[u32]) -> Bricks {
        let mut picked = Bricks::with_capacity(indices.len());

        for &index in indices {
            let i = index as usize;
            picked.x.push(self.x[i]);
            picked.y.push(self.y[i]);
            picked.width.push(self.width[i]);
            picked.height.push(self.height[i]);
            picked.fill.push(self.fill[i]);
            picked.color.push(self.color[i]);
            picked.border.push(self.border[i]);
            picked.dashed.push(self.dashed[i]);
            picked.text_size.push(self.text_size[i]);
            picked.align.push(self.align[i]);
            picked.shape.push(self.shape[i]);
            picked.hand_sized.push(self.hand_sized[i]);
            picked.text.push(
                if self.shape[i] == SHAPE_FRAME
                    || (self.shape[i] == SHAPE_TEXT && self.rich[i] != 0)
                {
                    self.text[i].clone()
                } else {
                    String::new()
                },
            );
            // A stroke's line the preview paints too
            picked.points.push(self.points[i].clone());
            picked.order.push(self.order[i]);
            picked.groups.push(self.groups[i].clone());
            picked.angle.push(self.angle[i]);
            picked.locked.push(self.locked[i]);
            // An image painted as its average colour
            picked.image.push(self.image[i].clone());
            picked.image_average.push(self.image_average[i]);
            picked.inside.push(self.inside[i]);
            picked.inside_scale.push(self.inside_scale[i]);
            picked.layout.push(self.layout[i]);
            picked.look.push(self.look[i]);
            picked.rich.push(self.rich[i]);
            picked.role.push(self.role[i]);
        }

        picked
    }

    /// subset
    ///
    /// Args:    indices: bricks of these columns, in the order wanted
    /// Returns: those bricks, in that order
    pub fn subset(&self, indices: &[u32]) -> Bricks {
        let mut picked = Bricks::with_capacity(indices.len());

        for &index in indices {
            let i = index as usize;
            picked.x.push(self.x[i]);
            picked.y.push(self.y[i]);
            picked.width.push(self.width[i]);
            picked.height.push(self.height[i]);
            picked.fill.push(self.fill[i]);
            picked.color.push(self.color[i]);
            picked.border.push(self.border[i]);
            picked.dashed.push(self.dashed[i]);
            picked.text_size.push(self.text_size[i]);
            picked.align.push(self.align[i]);
            picked.shape.push(self.shape[i]);
            picked.hand_sized.push(self.hand_sized[i]);
            picked.text.push(self.text[i].clone());
            picked.points.push(self.points[i].clone());
            picked.order.push(self.order[i]);
            picked.groups.push(self.groups[i].clone());
            picked.angle.push(self.angle[i]);
            picked.locked.push(self.locked[i]);
            picked.image.push(self.image[i].clone());
            picked.image_average.push(self.image_average[i]);
            picked.inside.push(self.inside[i]);
            picked.inside_scale.push(self.inside_scale[i]);
            picked.layout.push(self.layout[i]);
            picked.look.push(self.look[i]);
            picked.rich.push(self.rich[i]);
            picked.role.push(self.role[i]);
        }

        picked
    }
}

/// Brick
///
/// Usage:  one brick's values, as a row holds them; by default an empty brick at the origin, of no
/// inside (scale 1).
#[derive(Clone, Debug, PartialEq)]
pub struct Brick {
    pub x: f64,
    pub y: f64,
    pub width: f32,
    pub height: f32,
    pub fill: u8,
    pub color: u8,
    pub border: u8,
    pub dashed: u8,
    pub text_size: u8,
    pub align: u8,
    pub shape: u8,
    pub hand_sized: u8,
    pub text: String,
    pub points: Vec<u8>,
    pub order: u32,
    pub groups: Vec<u32>,
    pub angle: u16,
    pub locked: u8,
    pub image: String,
    pub image_average: u32,
    pub inside: u32,
    pub inside_scale: f32,
    pub layout: u32,
    pub look: u16,
    pub rich: u8,
    pub role: u8,
}

impl Default for Brick {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 0.0,
            fill: 0,
            color: 0,
            border: 0,
            dashed: 0,
            text_size: 0,
            align: 0,
            shape: 0,
            hand_sized: 0,
            text: String::new(),
            points: Vec::new(),
            order: 0,
            groups: Vec::new(),
            angle: 0,
            locked: 0,
            image: String::new(),
            image_average: 0,
            inside: 0,
            inside_scale: 1.0,
            layout: 0,
            look: 0,
            rich: 0,
            role: 0,
        }
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn lets_a_database_definition_run_longer_than_a_written_text() {
        assert_eq!(super::max_text_length("a note"), super::MAX_TEXT_LENGTH);
        assert_eq!(
            super::max_text_length("{\"v\":1,\"name\":\"orders\"}"),
            super::MAX_DEFINITION_LENGTH
        );
    }

    use super::*;

    #[test]
    fn places_each_inside_in_its_cell_past_its_padding() {
        let first = INSIDE_ORIGIN + INSIDE_PAD;
        assert_eq!(inside_origin(1), (first, first));
        assert_eq!(inside_origin(2), (first + INSIDE_SIDE, first));
        assert_eq!(
            inside_origin(INSIDE_COLUMNS + 1),
            (first, first + INSIDE_SIDE)
        );
    }

    #[test]
    fn finds_the_inside_a_point_lies_in_and_none_on_the_board() {
        for id in [
            1,
            2,
            INSIDE_COLUMNS,
            INSIDE_COLUMNS + 1,
            123_457,
            MAX_INSIDE_ID,
        ] {
            let (x, y) = inside_origin(id);
            assert_eq!(inside_at(x, y), id);
            assert_eq!(inside_at(x - INSIDE_PAD, y - INSIDE_PAD), id);
            assert_eq!(inside_at(x + INSIDE_SIDE - INSIDE_PAD - 1.0, y), id);
        }

        assert_eq!(inside_at(0.0, 0.0), 0);
        assert_eq!(inside_at(INSIDE_ORIGIN - 1.0, INSIDE_ORIGIN), 0);
        assert_eq!(inside_at(INSIDE_ORIGIN, -5.0), 0);
        assert_eq!(inside_at(INSIDE_END_X, INSIDE_ORIGIN), 0);
        assert!(in_inside(INSIDE_ORIGIN, 0.0));
        assert!(!in_inside(INSIDE_ORIGIN - 1.0, 0.0));
    }
}
