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

/// The first id of a board's own colours (docs/specs/free-values.md): 0 to 7 are the theme's fills
/// or colours, as the field says; 8 to MAX_PAINT one of the board's colours.
pub const FIRST_BOARD_COLOR: u8 = 8;

/// The highest fill or colour a brick or an arrow may have. 255 is kept for the page's preview of a
/// colour being picked, and is never stored.
pub const MAX_PAINT: u8 = 254;

/// The colours a board may hold of its own.
pub const MAX_BOARD_COLORS: usize = (MAX_PAINT - FIRST_BOARD_COLOR + 1) as usize;

/// parse_hex
///
/// Args:    text: a colour as `#RRGGBB` or `#RRGGBBAA`, either case
/// Returns: it as 0xRRGGBBAA (opaque when no alpha is given), None when it is not one
/// Purpose: the colours agents and the page send by their hex (docs/specs/free-values.md).
pub fn parse_hex(text: &str) -> Option<u32> {
    let digits = text.strip_prefix('#')?;

    if !digits.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }

    match digits.len() {
        6 => u32::from_str_radix(digits, 16)
            .ok()
            .map(|rgb| (rgb << 8) | 0xff),
        8 => u32::from_str_radix(digits, 16).ok(),
        _ => None,
    }
}

/// hex_of
///
/// Args:    rgba: a colour, 0xRRGGBBAA
/// Returns: it as `#RRGGBB` when opaque, else `#RRGGBBAA`, in capitals
pub fn hex_of(rgba: u32) -> String {
    if rgba & 0xff == 0xff {
        format!("#{:06X}", rgba >> 8)
    } else {
        format!("#{rgba:08X}")
    }
}

/// Paints
///
/// Usage:  a board's colours by id, 0xRRGGBBAA, for painting its bricks and arrows on the server:
/// the theme's for ids 0 to 7, the board's own above, black where an id holds none.
#[derive(Clone, Debug)]
pub struct Paints {
    own: Vec<u32>,
}

impl Default for Paints {
    fn default() -> Self {
        Self {
            own: vec![0x0000_00ff; 256],
        }
    }
}

impl Paints {
    /// Args:    colours: the board's own colours, (id, 0xRRGGBBAA)
    /// Returns: the paints of a board holding them
    pub fn new(colours: &[(u8, u32)]) -> Self {
        let mut paints = Self::default();

        for &(id, rgba) in colours {
            paints.own[usize::from(id)] = rgba;
        }

        paints
    }

    /// Returns: a fill's colour, 0xRRGGBBAA
    pub fn fill(&self, fill: u8) -> u32 {
        BRICK_FILLS
            .get(usize::from(fill))
            .map_or(self.own[usize::from(fill)], |rgb| (rgb << 8) | 0xff)
    }

    /// Returns: a line's or a border's colour, 0xRRGGBBAA
    pub fn color(&self, color: u8) -> u32 {
        BRICK_COLORS
            .get(usize::from(color))
            .map_or(self.own[usize::from(color)], |rgb| (rgb << 8) | 0xff)
    }

    /// Returns: a fill's colour without its opacity, 0xRRGGBB, for pictures painted opaque
    pub fn fill_rgb(&self, fill: u8) -> u32 {
        self.fill(fill) >> 8
    }

    /// Returns: a line's or a border's colour without its opacity, 0xRRGGBB
    pub fn color_rgb(&self, color: u8) -> u32 {
        self.color(color) >> 8
    }

    /// Returns: a text's colour, 0xRRGGBBAA: a theme colour's darker shade, a board's colour itself
    pub fn text(&self, color: u8) -> u32 {
        BRICK_TEXT_COLORS
            .get(usize::from(color))
            .map_or(self.own[usize::from(color)], |rgb| (rgb << 8) | 0xff)
    }
}

/// The borders' widths, by value (none, thin, thick).
pub const BORDER_WIDTHS: [f64; 3] = [0.0, 1.5, 3.0];

/// The thick border's value.
pub const BORDER_THICK: u8 = 2;

/// The widest border, in half units (docs/specs/free-values.md): 12 units.
pub const MAX_BORDER_HALVES: u8 = 24;

/// The presets' widths in half units (none, thin, thick), as BORDER_WIDTHS holds them in units.
pub const BORDER_HALVES: [u8; 3] = [0, 3, 6];

/// border_of_width
///
/// Args:    halves: a border's width in half units, held to MAX_BORDER_HALVES
/// Returns: the brick's border and border width for it: a preset's width as that preset and a
///          border width of 0, as a brick made before holds it; any other as the preset it is
///          nearest (so the border shows, and a reader of the presets alone draws one near it) and
///          its width (docs/specs/free-values.md)
pub fn border_of_width(halves: u8) -> (u8, u8) {
    let halves = halves.min(MAX_BORDER_HALVES);

    match BORDER_HALVES.iter().position(|&preset| preset == halves) {
        Some(preset) => (preset as u8, 0),
        None => (if halves < 5 { 1 } else { BORDER_THICK }, halves),
    }
}

/// border_halves
///
/// Args:    border: a brick's border, a preset; border_width: its own width in half units, 0 for
///          the preset's
/// Returns: the border's width in half units
pub fn border_halves(border: u8, border_width: u8) -> u8 {
    if border_width != 0 {
        border_width
    } else {
        BORDER_HALVES.get(usize::from(border)).copied().unwrap_or(0)
    }
}

/// is_border_width
///
/// Args:    border: a brick's border; border_width: its own width in half units
/// Returns: whether the pair is one border_of_width gives: no width of its own, or one within
///          MAX_BORDER_HALVES that is no preset's, on a brick with a border
pub fn is_border_width(border: u8, border_width: u8) -> bool {
    border_width == 0
        || (border_width <= MAX_BORDER_HALVES
            && border != 0
            && !BORDER_HALVES.contains(&border_width))
}

/// The text sizes, by value (S, M, L, XL, H3, H2, H1, Display), in board units
/// (docs/specs/free-text.md).
pub const TEXT_SIZES: [f64; 8] = [12.0, 14.0, 18.0, 24.0, 32.0, 48.0, 64.0, 96.0];

/// The smallest text size of its own, in board units (docs/specs/free-values.md).
pub const MIN_TEXT_PX: u8 = 8;

/// The largest text size of its own, in board units (docs/specs/layouts-without-limits.md).
pub const MAX_TEXT_UNITS: f64 = 512.0;

// Up to here a text's own size is its code, a unit a step; past it, a code is a step of 4 units,
// so the largest size still fits the byte a chunk and the GPU hold it in
const UNIT_TEXT_PX: u8 = 128;
const LARGE_TEXT_STEP: f64 = 4.0;

/// The highest code of a text's own size: MAX_TEXT_UNITS's.
pub const MAX_TEXT_PX: u8 = 224;

/// text_size_code
///
/// Args:    text_size: a brick's text size, an index in TEXT_SIZES; text_px: its own size's
///          code (text_of_size), 0 for its preset's
/// Returns: its size code: an index in TEXT_SIZES (0 to 7), or its own size's (8 to MAX_TEXT_PX).
///          The two ranges never meet, so a function that took an index takes the code
///          (docs/specs/free-values.md)
pub fn text_size_code(text_size: u8, text_px: u8) -> u8 {
    if text_px != 0 { text_px } else { text_size }
}

/// text_units
///
/// Args:    code: a text's size code (text_size_code)
/// Returns: its font size, in board units: its preset's (the largest past them), or its own
pub fn text_units(code: u8) -> f64 {
    if code > UNIT_TEXT_PX {
        f64::from(UNIT_TEXT_PX) + f64::from(code - UNIT_TEXT_PX) * LARGE_TEXT_STEP
    } else if usize::from(code) >= TEXT_SIZES.len() {
        f64::from(code)
    } else {
        TEXT_SIZES[usize::from(code)]
    }
}

/// text_band
///
/// Args:    code: a text's size code (text_size_code)
/// Returns: the preset it is drawn with on the screen, an index in TEXT_SIZES: its own, or for a
///          size of its own the largest preset at or below it (S below S)
pub fn text_band(code: u8) -> u8 {
    if usize::from(code) < TEXT_SIZES.len() {
        return code;
    }

    TEXT_SIZES
        .iter()
        .rposition(|&size| size <= f64::from(code))
        .unwrap_or(0) as u8
}

/// text_size_up
///
/// Args:    code: a text's size code (text_size_code)
/// Returns: the code a size up, for a rich text's title line (docs/specs/rich-text.md): the next
///          preset, or the first preset above a size of its own; the largest stays the largest
pub fn text_size_up(code: u8) -> u8 {
    if usize::from(code) < TEXT_SIZES.len() {
        return (code + 1).min(TEXT_SIZES.len() as u8 - 1);
    }

    TEXT_SIZES
        .iter()
        .find(|&&size| size > f64::from(code))
        .map_or(code, |&size| size as u8)
}

/// text_of_size
///
/// Args:    px: a text size in board units, held to MIN_TEXT_PX to MAX_TEXT_UNITS, past 128 to a
///          multiple of 4
/// Returns: the pair a brick stores, (text_size, text_px): a preset's size as that preset,
///          another as its own size's code with the preset of its band (docs/specs/free-values.md)
pub fn text_of_size(px: f64) -> (u8, u8) {
    let units = js_round(px).clamp(f64::from(MIN_TEXT_PX), MAX_TEXT_UNITS);
    let unit = f64::from(UNIT_TEXT_PX);
    let held = if units > unit {
        UNIT_TEXT_PX + js_round((units - unit) / LARGE_TEXT_STEP) as u8
    } else {
        units as u8
    };

    match TEXT_SIZES.iter().position(|&size| size == f64::from(held)) {
        Some(preset) => (preset as u8, 0),
        None => (text_band(held), held),
    }
}

/// is_text_px
///
/// Args:    text_px: a brick's own text size's code
/// Returns: whether it may be stored: 0, or a code from MIN_TEXT_PX to MAX_TEXT_PX that is no
///          preset's
pub fn is_text_px(text_px: u8) -> bool {
    text_px == 0
        || ((MIN_TEXT_PX..=MAX_TEXT_PX).contains(&text_px)
            && !TEXT_SIZES.contains(&f64::from(text_px)))
}

/// The families a text may be set in (docs/specs/figma-like-pocs.md, the Storage), by value: a
/// brick's `font` holds one in its bits 0-1. Inter, 0, is the face every text had before.
pub const FONT_FAMILIES: [&str; 4] = ["Inter", "Source Serif 4", "JetBrains Mono", "Caveat"];

/// The weights a text may have, by value: a brick's `font` holds one in its bits 2-3.
pub const FONT_WEIGHTS: [u16; 4] = [400, 500, 600, 700];

/// The highest `font`: its bits 4-7 are free, so they are 0.
pub const MAX_FONT: u8 = 15;

/// font_of
///
/// Args:    family, weight: indexes in FONT_FAMILIES and FONT_WEIGHTS
/// Returns: a text's font packed in one byte
pub fn font_of(family: u8, weight: u8) -> u8 {
    (family & 3) | ((weight & 3) << 2)
}

/// The line heights a text may have of its own, in percent of its size: 0 is the default (20/14
/// of the size), else MIN_LINE_HEIGHT to MAX_LINE_HEIGHT (docs/specs/figma-like-pocs.md).
pub const MIN_LINE_HEIGHT: u8 = 100;
pub const MAX_LINE_HEIGHT: u8 = 200;

/// is_line_height
///
/// Args:    value: a brick's or an arrow's line height
/// Returns: whether it may be stored: 0, or a percent from MIN_LINE_HEIGHT to MAX_LINE_HEIGHT
pub fn is_line_height(value: u8) -> bool {
    value == 0 || (MIN_LINE_HEIGHT..=MAX_LINE_HEIGHT).contains(&value)
}

/// A brick's drop shadow (docs/specs/figma-like-pocs.md), packed in 32 bits: its x offset (bits
/// 0-7) and y offset (8-15) as i8 in board units, MIN_SHADOW_OFFSET to MAX_SHADOW_OFFSET, its
/// blur (16-23) in board units, 0 to MAX_SHADOW_BLUR, and its colour (24-31), a paint id (0 to
/// MAX_PAINT). 0 is none.
pub const NO_SHADOW: u32 = 0;
pub const MIN_SHADOW_OFFSET: i8 = -64;
pub const MAX_SHADOW_OFFSET: i8 = 63;
pub const MAX_SHADOW_BLUR: u8 = 64;

/// Shadow
///
/// Usage:  a drop shadow, unpacked: its offsets and blur in board units, its colour a paint id.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shadow {
    pub x: i8,
    pub y: i8,
    pub blur: u8,
    pub color: u8,
}

/// pack_shadow
///
/// Args:    shadow: its fields in their ranges
/// Returns: the shadow packed in the brick's 32 bits
pub fn pack_shadow(shadow: Shadow) -> u32 {
    u32::from(shadow.x as u8)
        | (u32::from(shadow.y as u8) << 8)
        | (u32::from(shadow.blur) << 16)
        | (u32::from(shadow.color) << 24)
}

/// unpack_shadow
///
/// Args:    value: a packed shadow
/// Returns: its fields
pub fn unpack_shadow(value: u32) -> Shadow {
    Shadow {
        x: value as u8 as i8,
        y: (value >> 8) as u8 as i8,
        blur: (value >> 16) as u8,
        color: (value >> 24) as u8,
    }
}

/// is_shadow
///
/// Args:    value: a packed shadow
/// Returns: whether its offsets, blur and colour are in their ranges (0, none, is one)
pub fn is_shadow(value: u32) -> bool {
    let shadow = unpack_shadow(value);
    (MIN_SHADOW_OFFSET..=MAX_SHADOW_OFFSET).contains(&shadow.x)
        && (MIN_SHADOW_OFFSET..=MAX_SHADOW_OFFSET).contains(&shadow.y)
        && shadow.blur <= MAX_SHADOW_BLUR
        && shadow.color <= MAX_PAINT
}

/// How a brick is sized along an axis (docs/specs/figma-like-pocs.md): its own size (fixed), its
/// content's (hug), or its frame's room (fill). A brick's `sizing` holds the width's in bits 0-1
/// and the height's in bits 2-3; 0 is fixed both ways, as every brick before.
pub const SIZING_FIXED: u8 = 0;
pub const SIZING_HUG: u8 = 1;
pub const SIZING_FILL: u8 = 2;

/// The highest `sizing`: fill both ways.
pub const MAX_SIZING: u8 = SIZING_FILL | (SIZING_FILL << 2);

/// sizing_of
///
/// Args:    width, height: each SIZING_FIXED to SIZING_FILL
/// Returns: a brick's sizing, packed
pub fn sizing_of(width: u8, height: u8) -> u8 {
    (width & 3) | ((height & 3) << 2)
}

/// is_sizing
///
/// Args:    value: a brick's sizing
/// Returns: whether it may be stored: each axis SIZING_FIXED to SIZING_FILL, bits 4-7 clear
pub fn is_sizing(value: u8) -> bool {
    value <= MAX_SIZING && value & 3 <= SIZING_FILL && (value >> 2) & 3 <= SIZING_FILL
}

/// How a picture fills a box (docs/specs/figma-like-pocs.md): cropped to cover it (0, the
/// default), or whole inside it (1).
pub const IMAGE_FIT_COVER: u8 = 0;
pub const IMAGE_FIT_CONTAIN: u8 = 1;
pub const MAX_IMAGE_FIT: u8 = IMAGE_FIT_CONTAIN;

/// The lines a border or an arrow may be drawn with, as the `dashed` column holds them: solid,
/// dashed, dotted (docs/specs/figma-like-pocs.md). A change carries them as `dashed` and `dotted`,
/// two booleans.
pub const DASH_SOLID: u8 = 0;
pub const DASH_DASHED: u8 = 1;
pub const DASH_DOTTED: u8 = 2;

/// has_image_fill
///
/// Args:    shape: a brick's
/// Returns: whether a picture may fill it (docs/specs/shadow-and-image-fill.md): a box's shape, a
///          rectangle, its figures included, an ellipse or a diamond
pub fn has_image_fill(shape: u8) -> bool {
    shape == SHAPE_RECTANGLE || shape == SHAPE_ELLIPSE || shape == SHAPE_DIAMOND
}

/// has_stroke_color
///
/// Args:    shape: a brick's
/// Returns: whether its border may have a colour apart from its text's
///          (docs/specs/stroke-colour.md): a brick with both, a box's shape, a note or a frame; the
///          others have one colour, `color`
pub fn has_stroke_color(shape: u8) -> bool {
    matches!(
        shape,
        SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND | SHAPE_NOTE | SHAPE_FRAME | SHAPE_GRID
    )
}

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

/// A page card (docs/specs/page-cards-tile.md): a link to a page, its `inside` the page's region
/// and its text the page's title, drawn as a tile in its fill with the page's icon, name and type.
pub const SHAPE_CARD: u8 = 9;

/// The longest name an icon may have, in characters.
pub const MAX_ICON_NAME: usize = 64;

/// A table of a database page, and one of its enums (docs/specs/database-diagram.md): blocks of a kind
/// of their own, that draw themselves from their definition (database.rs); no text, no fill, no border.
pub const SHAPE_TABLE: u8 = 10;
pub const SHAPE_ENUM: u8 = 11;

/// A small table of a whiteboard (docs/specs/one-simple-app.md, items 21 and 22): its cells, its columns
/// and their fills are its text (grid.rs); a box, never turned. Not a database's table.
pub const SHAPE_GRID: u8 = 12;

/// The highest shape a brick may have.
pub const MAX_SHAPE: u8 = SHAPE_GRID;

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

/// The side a box's text grows it to at least, in board units, and a picture lands at.
pub const MIN_BRICK_SIDE: f64 = 40.0;

/// The smallest side a brick may have, in board units (docs/specs/layouts-without-limits.md); a
/// free text's is MIN_TEXT_SIDE.
pub const MIN_SIDE: f64 = 1.0;

/// The largest side of a brick, in board units (docs/specs/layouts-without-limits.md): under a
/// chunk's, so a brick reaches no further than the chunk after its own.
pub const MAX_BRICK_SIDE: f64 = 32_000.0;

/// The largest side of most bricks, in board units: the one a chunk holds in a u16, by 1/32 of a
/// unit. A larger brick is listed apart, and the places looked around for the others stay small.
pub const MAX_USUAL_SIDE: f64 = 2047.0;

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

/// How far a brick of MAX_USUAL_SIDE at most may reach from its top-left corner's cell, turned
/// (docs/specs/rotation.md): its diagonal, ceil(MAX_USUAL_SIDE × √2).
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
pub const MAX_TEXT_LENGTH: usize = 5000;

/// The longest name of a brick or of an arrow, in characters (docs/specs/layers-and-modes.md).
pub const MAX_NAME_LENGTH: usize = 200;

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
    /// The border's own width in half units (docs/specs/free-values.md), 0 for its preset's.
    pub border_width: Vec<u8>,
    pub dashed: Vec<u8>,
    /// The text's own size in board units (docs/specs/free-values.md), 0 for its preset's.
    pub text_px: Vec<u8>,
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
    pub look: Vec<u32>,
    /// 1 for a brick whose text is read as rich text (rich_text.rs, docs/specs/rich-text.md), 0
    /// for a text drawn as typed.
    pub rich: Vec<u8>,
    /// The POCs' values (docs/specs/figma-like-pocs.md, the Storage), each 0 for today's look:
    /// the text's font (font_of), its line height in percent, the drop shadow (pack_shadow), the
    /// sizing along each axis (sizing_of) and how a picture fills the box (IMAGE_FIT_COVER or
    /// IMAGE_FIT_CONTAIN). `dashed` holds DASH_SOLID, DASH_DASHED or DASH_DOTTED.
    pub font: Vec<u8>,
    pub line_height: Vec<u8>,
    pub shadow: Vec<u32>,
    pub sizing: Vec<u8>,
    pub image_fit: Vec<u8>,
    /// The border's own colour, none for one that follows `color` (docs/specs/stroke-colour.md).
    pub stroke_color: Vec<Option<u8>>,
    /// The frame holding it, 0 for none (docs/specs/layouts-without-limits.md, step 2).
    pub parent: Vec<u32>,
    /// 1 for a child its frame's layout leaves where it is, 0 otherwise.
    pub absolute: Vec<u8>,
    /// 1 for a frame that clips what it holds (step 3), 0 otherwise.
    pub clip: Vec<u8>,
    /// What its layout says past its number, and what it asks of its frame's (layout_more.rs, step
    /// 4), empty for none.
    pub layout_more: Vec<String>,
    /// 1 for a brick hidden, 0 otherwise, and the name it was given in the layers, empty for none
    /// (docs/specs/layers-and-modes.md).
    pub hidden: Vec<u8>,
    pub name: Vec<String>,
    /// What its look says past its columns (style_more.rs, docs/specs/inspector-looks.md), "" for
    /// none
    pub style_more: Vec<String>,
    /// The definitions of the tables, the enums and the groups (database.rs,
    /// docs/specs/database-diagram.md), each with its brick's index, ascending. The few bricks that have
    /// one, not a column of them all, so that a board without tables holds and writes nothing more.
    pub definitions: Vec<(u32, String)>,
}

impl Bricks {
    /// text_code
    ///
    /// Args:    i: a brick
    /// Returns: its text's size code (text_size_code): its preset's index, or its own size; a
    ///          brick read without its own sizes has its preset's
    pub fn text_code(&self, i: usize) -> u8 {
        text_size_code(
            self.text_size.get(i).copied().unwrap_or(0),
            self.text_px.get(i).copied().unwrap_or(0),
        )
    }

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
            border_width: Vec::with_capacity(count),
            text_px: Vec::with_capacity(count),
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
            font: Vec::with_capacity(count),
            line_height: Vec::with_capacity(count),
            shadow: Vec::with_capacity(count),
            sizing: Vec::with_capacity(count),
            image_fit: Vec::with_capacity(count),
            stroke_color: Vec::with_capacity(count),
            parent: Vec::with_capacity(count),
            absolute: Vec::with_capacity(count),
            clip: Vec::with_capacity(count),
            layout_more: Vec::with_capacity(count),
            hidden: Vec::with_capacity(count),
            name: Vec::with_capacity(count),
            style_more: Vec::with_capacity(count),
            definitions: Vec::new(),
        }
    }

    /// push_extras
    ///
    /// Args:    font, line_height, shadow, sizing, image_fit: one brick's POCs' values;
    ///          stroke_color: its border's own colour, if one (docs/specs/stroke-colour.md)
    /// Returns: nothing; the values of the brick pushed last on the other columns
    pub fn push_extras(
        &mut self,
        font: u8,
        line_height: u8,
        shadow: u32,
        sizing: u8,
        image_fit: u8,
        stroke_color: Option<u8>,
    ) {
        self.font.push(font);
        self.line_height.push(line_height);
        self.shadow.push(shadow);
        self.sizing.push(sizing);
        self.image_fit.push(image_fit);
        self.stroke_color.push(stroke_color);
    }

    /// push_parent
    ///
    /// Args:    parent: the frame holding the brick pushed last on the other columns, 0 for none;
    ///          absolute: 1 when its layout leaves it where it is; clip: 1 for a frame that clips
    ///          what it holds; layout_more: its layout's settings past the packed ones, "" for none
    ///          (docs/specs/layouts-without-limits.md, steps 2 to 4)
    /// Returns: nothing
    pub fn push_parent(&mut self, parent: u32, absolute: u8, clip: u8, layout_more: &str) {
        self.parent.push(parent);
        self.absolute.push(absolute);
        self.clip.push(clip);
        self.layout_more.push(layout_more.to_owned());
    }

    /// push_layer
    ///
    /// Args:    hidden: 1 when the brick pushed last on the other columns is hidden; name: the one it
    ///          was given, "" for none (docs/specs/layers-and-modes.md)
    /// Returns: nothing
    pub fn push_layer(&mut self, hidden: u8, name: &str) {
        self.hidden.push(hidden);
        self.name.push(name.to_owned());
    }

    /// push_style
    ///
    /// Args:    style_more: what the look of the brick pushed last on the other columns says past
    ///          them, "" for none (docs/specs/inspector-looks.md)
    /// Returns: nothing
    pub fn push_style(&mut self, style_more: &str) {
        self.style_more.push(style_more.to_owned());
    }

    /// push_definition
    ///
    /// Args:    definition: the one of the brick pushed last on the other columns, "" for none
    ///          (docs/specs/database-diagram.md)
    /// Returns: nothing
    pub fn push_definition(&mut self, definition: &str) {
        if !definition.is_empty() {
            self.definitions
                .push((self.x.len() as u32 - 1, definition.to_owned()));
        }
    }

    /// definition
    ///
    /// Args:    i: a brick
    /// Returns: its definition, "" for none
    pub fn definition(&self, i: usize) -> &str {
        match self
            .definitions
            .binary_search_by_key(&(i as u32), |(index, _)| *index)
        {
            Ok(found) => &self.definitions[found].1,
            Err(_) => "",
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
        self.border_width.push(brick.border_width);
        self.text_px.push(brick.text_px);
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
        self.push_extras(
            brick.font,
            brick.line_height,
            brick.shadow,
            brick.sizing,
            brick.image_fit,
            brick.stroke_color,
        );
        self.push_parent(brick.parent, brick.absolute, brick.clip, &brick.layout_more);
        self.push_layer(brick.hidden, &brick.name);
        self.push_style(&brick.style_more);
        self.push_definition(&brick.definition);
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
            picked.border_width.push(self.border_width[i]);
            picked.text_px.push(self.text_px[i]);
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
            picked.push_extras(
                self.font[i],
                self.line_height[i],
                self.shadow[i],
                self.sizing[i],
                self.image_fit[i],
                self.stroke_color[i],
            );
            picked.push_parent(
                self.parent[i],
                self.absolute[i],
                self.clip[i],
                &self.layout_more[i],
            );
            picked.push_layer(self.hidden[i], &self.name[i]);
            picked.push_style(&self.style_more[i]);
            picked.push_definition(self.definition(i));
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
            picked.border_width.push(self.border_width[i]);
            picked.text_px.push(self.text_px[i]);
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
            picked.push_extras(
                self.font[i],
                self.line_height[i],
                self.shadow[i],
                self.sizing[i],
                self.image_fit[i],
                self.stroke_color[i],
            );
            picked.push_parent(
                self.parent[i],
                self.absolute[i],
                self.clip[i],
                &self.layout_more[i],
            );
            picked.push_layer(self.hidden[i], &self.name[i]);
            picked.push_style(&self.style_more[i]);
            picked.push_definition(self.definition(i));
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
    pub border_width: u8,
    /// The text's own size in board units (docs/specs/free-values.md), 0 for its preset's.
    pub text_px: u8,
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
    pub look: u32,
    pub rich: u8,
    pub font: u8,
    pub line_height: u8,
    pub shadow: u32,
    pub sizing: u8,
    pub image_fit: u8,
    pub stroke_color: Option<u8>,
    pub parent: u32,
    pub absolute: u8,
    pub clip: u8,
    pub layout_more: String,
    pub hidden: u8,
    pub name: String,
    pub style_more: String,
    /// A table's, an enum's or a group's definition (database.rs), "" for none.
    pub definition: String,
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
            border_width: 0,
            text_px: 0,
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
            font: 0,
            line_height: 0,
            shadow: 0,
            sizing: 0,
            image_fit: 0,
            stroke_color: None,
            parent: 0,
            absolute: 0,
            clip: 0,
            layout_more: String::new(),
            hidden: 0,
            name: String::new(),
            style_more: String::new(),
            definition: String::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_and_writes_hex_colours() {
        assert_eq!(parse_hex("#0B5FFF"), Some(0x0b5f_ffff));
        assert_eq!(parse_hex("#0b5fff80"), Some(0x0b5f_ff80));
        assert_eq!(parse_hex("0B5FFF"), None);
        assert_eq!(parse_hex("#0B5FF"), None);
        assert_eq!(parse_hex("#0B5FFG"), None);
        assert_eq!(parse_hex("#+B5FFF"), None);
        assert_eq!(hex_of(0x0b5f_ffff), "#0B5FFF");
        assert_eq!(hex_of(0x0b5f_ff80), "#0B5FFF80");
    }

    #[test]
    fn paints_the_theme_and_the_board_colours() {
        let paints = Paints::new(&[(8, 0x0b5f_ff80)]);

        assert_eq!(paints.fill(2), 0xdce8_ffff);
        assert_eq!(paints.color(8), 0x0b5f_ff80);
        assert_eq!(paints.text(0), 0x1d21_28ff);
        assert_eq!(paints.text(8), 0x0b5f_ff80);
        assert_eq!(paints.fill(9), 0x0000_00ff);
    }

    #[test]
    fn packs_a_shadow_a_sizing_and_a_font_as_the_page_does() {
        let shadow = Shadow {
            x: -64,
            y: 63,
            blur: 64,
            color: 254,
        };
        assert_eq!(unpack_shadow(pack_shadow(shadow)), shadow);
        assert!(is_shadow(pack_shadow(shadow)));
        assert!(!is_shadow(pack_shadow(Shadow { blur: 65, ..shadow })));
        assert!(!is_shadow(pack_shadow(Shadow { x: -65, ..shadow })));
        assert!(!is_shadow(pack_shadow(Shadow {
            color: 255,
            ..shadow
        })));
        assert_eq!(sizing_of(SIZING_FILL, SIZING_HUG), 6);
        assert!(is_sizing(MAX_SIZING) && !is_sizing(3) && !is_sizing(16));
        assert_eq!(font_of(3, 2), 11);
        assert!(is_line_height(0) && is_line_height(200) && !is_line_height(99));
    }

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
