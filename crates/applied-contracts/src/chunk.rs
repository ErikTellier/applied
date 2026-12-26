// A chunk of the board as the server bakes it (docs/specs/brick.md, Baked assets), byte for byte
// as packages/contracts/src/board.chunk.ts encodes it: a header of 20 bytes ("BRK1", the version,
// the count, cx, cy), the ids' differences (u32), x, y, width, height (u16, 1/32 unit), the texts'
// offsets (u32, count + 1), cell, paint (the fill in bits 0–2, the colour in bits 3–5,
// docs/specs/diamond-and-colours.md), style (u8), lettering (the text's size in bits 0–2, its
// alignment in bits 3–4, free text in bit 5, docs/specs/free-text.md, a frame in bit 6,
// docs/specs/frames.md), then the texts in UTF-8. Versions 3 to 6 had no lettering column (19
// bytes a brick), their size in style's bits 3–4; they are still read, centred; version 7 had no
// frame. From version 9 (docs/specs/pencil.md) the lettering's bit 7 marks a brick drawn apart, a
// stroke, whose style's shape bits hold its shape less SHAPE_STROKE, and the texts are followed by
// the strokes' points: padding to a multiple of 4, their offsets (u32, count + 1), their bytes.
// From version 10 (docs/specs/stacking-order.md) the bricks are by order then id: the ids are
// stored as they are, and the points are followed by padding to a multiple of 4 and the orders
// (u32, one a brick). From version 11 (docs/specs/groups.md) the orders are followed by the
// bricks' groups: their offsets (u32, count + 1), then the groups' ids (u32), from the outermost
// to the innermost. From version 12 (docs/specs/rotation.md) the groups are followed by the
// bricks' angles (u16, one a brick, in 1/ANGLE_STEPS of a turn). Decoded too, for the tests.
// From version 14 (docs/specs/images.md) the angles are followed by zero to two bytes, then the
// chunk's images: their count (u32), their hashes (32 bytes each), their average colours (u32,
// 0xRRGGBB), then one index into them a brick (u16, NO_IMAGE_INDEX for none). From version 15
// (docs/specs/insides.md) the image indexes are followed by zero to three bytes, so the next
// column starts on a multiple of 4, then the frames' insides: their count (u32), the index in the
// chunk of each frame that has one (u32), its inside's id (u32) and its scale (f32), one column
// after the other. The bricks' corners are float64 here, so a brick of an inside's region, past
// 2^30, comes back to its exact 1/32 step. From version 16 (docs/specs/container-layout.md) the
// insides are followed by the frames' layouts: their count (u32), the index in the chunk of each
// frame that has one (u32), then its layout, packed (u32, layout.rs). From version 17
// (docs/specs/shape-settings.md) the layouts are followed by the bricks' looks: their count (u32),
// the index in the chunk of each brick whose look is not 0 (u32), then its look, packed (u16,
// look.rs), then zero or two bytes so the chunk ends on a multiple of 4. From version 18
// (docs/specs/free-values.md) the looks are followed by the bricks painted in a board's own colours:
// their count (u32), the index in the chunk of each brick whose fill or colour is 8 or more (u32),
// then its fill and its colour (u8 each), then zero or two bytes so the chunk ends on a multiple of
// 4; such a brick's paint byte holds 0 in their place. From version 19 a look is a u32, as a look
// of free values needs (docs/specs/free-values.md, look.rs), the looks then ending on a multiple of
// 4 with no padding; version 18 is read with its u16 looks. From version 20 the paints are
// followed by the bricks of free sizes (docs/specs/free-values.md): their count (u32), the index in
// the chunk of each brick whose border has a width of its own or whose text a size of its own
// (u32), then that width in half units and that size's code (u8 each, 0 for the preset's),
// then zero or two bytes so the chunk ends on a multiple of 4; such a brick's style holds the
// preset nearest its width, its lettering the preset of its size's band. The style's bit 3, written
// 0 from version 7 to the first chunks of version 17, marks a rich text (docs/specs/rich-text.md):
// a chunk written before reads as plain texts, so the version did not change; before version 7
// that bit was the text size's, and is read as no rich text. From version 21
// (docs/specs/figma-like-pocs.md, the Storage) the sizes are followed by the bricks' extras: their
// count (u32), the index of each brick with a font, a line height, a sizing, an image fit, a shadow
// or a dotted border (u32), then four u8 columns, its font, its line height, its sizing and its fit
// (bit 0 the image's fit, bit 1 a dotted border, whose style then says dashed), then its shadow
// (u32); a brick with none is not listed. From version 21 an image index applies to any shape: a
// rectangle, an ellipse or a diamond filled with a picture has one too. From version 22
// (docs/specs/stroke-colour.md) the extras are followed by the borders' own colours: their count
// (u32), the index of each brick whose border has one (u32), then that colour (u8), then zero to
// three bytes so the chunk ends on a multiple of 4; its paint keeps its text's colour. From version
// 23 (docs/specs/layouts-without-limits.md) those colours are followed by the bricks with a side past
// MAX_USUAL_SIDE: their count (u32), the index of each (u32), their widths, then their heights (f32);
// such a brick's u16 sides hold what they can, 65535 at most. From version 24 the large bricks are
// followed by the bricks a frame holds and the frames that clip: their count (u32), the index of each
// (u32), its frame's id (u32, 0 for none) and its flags (u8): bit 0 one its layout leaves where it
// is, bit 1 a frame that clips, bit 2 one with layout settings past the packed ones (layout_more.rs);
// then zero to three bytes to a multiple of 4; then, for each with bit 2 in their order, the length
// of its settings in bytes (u16) and the settings, zero to three bytes ending the chunk on a multiple
// of 4. A chunk with no such brick holds what it held before that bit, so the version did not change.
// The same list holds the bricks hidden and those given a name (docs/specs/layers-and-modes.md): bit 3
// a hidden one, bit 4 one with a name, which follows its settings (or stands in their place) written
// as they are. A chunk with neither is byte for byte what it was. So does bit 5, one whose look says
// more than its columns (docs/specs/inspector-looks.md), its text (style_more.rs) after its name; and
// bit 6, a table, an enum or a group of a database page (docs/specs/database-diagram.md), its
// definition last, after its length on four bytes. A table and an enum are drawn apart and free at
// once in the lettering, a pair of bits no other brick has.

use crate::brick::{
    BORDER_WIDTHS, Bricks, DASH_DOTTED, FIRST_BOARD_COLOR, MAX_ALIGN, MAX_BRICK_SIDE, MAX_FONT,
    MAX_IMAGE_FIT, MAX_INSIDE_ID, MAX_INSIDE_SCALE, MAX_ORDER, MAX_PAINT, MAX_SHAPE,
    MAX_TEXT_LENGTH, MAX_USUAL_SIDE, MIN_INSIDE_SCALE, MIN_STROKE_SIDE, ORDER_STEP, SHAPE_CARD,
    SHAPE_ENUM, SHAPE_FRAME, SHAPE_GRID, SHAPE_IMAGE, SHAPE_STROKE, SHAPE_TABLE, SHAPE_TEXT,
    TEXT_SIZES, group_rule, has_image_fill, has_stroke_color, is_border_width, is_image_hash,
    is_line_height, is_shadow, is_sizing, is_text_px,
};
use crate::grid::MAX_GRID_LENGTH;
use crate::layout::{NO_LAYOUT, is_layout};
use crate::look::{NO_LOOK, is_look, look_rule};
use crate::numbers::js_round;
use crate::rich_text::has_rich_text;

/// The first four bytes of a chunk.
pub const CHUNK_MAGIC: &[u8; 4] = b"BRK1";

/// The version of the format.
pub const CHUNK_VERSION: u32 = 24;

/// The version before the stored parents (docs/specs/layouts-without-limits.md, step 2): none after
/// the large bricks, read as bricks in no frame.
pub const CHUNK_VERSION_BEFORE_PARENTS: u32 = 23;

/// The version before the large bricks (docs/specs/layouts-without-limits.md): none after the
/// borders' colours, every side in its u16.
pub const CHUNK_VERSION_BEFORE_LARGE: u32 = 22;

/// The version before the borders' own colours (docs/specs/stroke-colour.md): none after the
/// extras.
pub const CHUNK_VERSION_BEFORE_STROKE_COLORS: u32 = 21;

/// The version before the extras (docs/specs/figma-like-pocs.md): no extras after the sizes.
pub const CHUNK_VERSION_BEFORE_EXTRAS: u32 = 20;

// The extras' fit bit marking a dotted border
const DOTTED_FIT: u8 = 2;

// The flags of a brick the parents' list holds, past its placing: settings past the packed layout, a
// brick hidden, one with a name
const PLACING_MORE: u8 = 4;
const PLACING_HIDDEN: u8 = 8;
const PLACING_NAMED: u8 = 16;
const PLACING_STYLED: u8 = 32;
// A table, an enum or a group with its definition, last of its brick's texts and the only one whose
// length takes four bytes (docs/specs/database-diagram.md)
const PLACING_DEFINED: u8 = 64;

/// The version before the free sizes (docs/specs/free-values.md): no sizes after the paints.
pub const CHUNK_VERSION_BEFORE_SIZES: u32 = 19;

/// The version before the looks of 32 bits (docs/specs/free-values.md): its looks u16.
pub const CHUNK_VERSION_BEFORE_WIDE_LOOKS: u32 = 18;

/// The version before the board's own colours (docs/specs/free-values.md): no paints after the
/// looks, read as bricks of the theme's fills and colours.
pub const CHUNK_VERSION_BEFORE_PAINTS: u32 = 17;

/// The version before the looks (docs/specs/shape-settings.md): no looks after the layouts, read
/// as bricks of today's look.
pub const CHUNK_VERSION_BEFORE_LOOKS: u32 = 16;

/// The version before the layouts (docs/specs/container-layout.md): no layouts after the insides,
/// read as frames with none.
pub const CHUNK_VERSION_BEFORE_LAYOUTS: u32 = 15;

/// The version before the insides (docs/specs/insides.md): no insides after the image indexes,
/// read as bricks of no inside.
pub const CHUNK_VERSION_BEFORE_INSIDES: u32 = 14;

/// The version before the images (docs/specs/images.md): no image table after the angles, read
/// as bricks that are not images.
pub const CHUNK_VERSION_BEFORE_IMAGES: u32 = 13;

/// A brick's image index when it is not an image.
pub const NO_IMAGE_INDEX: u16 = 0xffff;

/// The version before the locks (docs/specs/lock.md): the same layout, its paint's bit 6 always 0,
/// so it is read as bricks unlocked.
pub const CHUNK_VERSION_BEFORE_LOCKS: u32 = 12;

/// The version before the angles (docs/specs/rotation.md): no angles after the groups, read as
/// bricks not turned.
pub const CHUNK_VERSION_BEFORE_ANGLES: u32 = 11;

/// The version before the groups (docs/specs/groups.md): no groups after the orders, read as
/// bricks in no group.
pub const CHUNK_VERSION_BEFORE_GROUPS: u32 = 10;

/// The version before the stacking order (docs/specs/stacking-order.md): the ids as their
/// differences, in increasing order, no order column; read with each brick's place in the chunk,
/// ORDER_STEP apart, as its order.
pub const CHUNK_VERSION_BEFORE_ORDER: u32 = 9;

/// The version before the strokes (docs/specs/pencil.md): no points after the texts, the
/// lettering's bit 7 always 0, read as version 9 of no stroke.
pub const CHUNK_VERSION_BEFORE_STROKES: u32 = 8;

/// The version before the frames (docs/specs/frames.md): the same layout, its lettering bit 6
/// always 0, read as version 8 of no frame.
pub const CHUNK_VERSION_BEFORE_FRAMES: u32 = 7;

/// The version before the lettering column (docs/specs/free-text.md): 19 bytes a brick, the text's
/// size in style's bits 3–4, read as version 7 of centred texts and no free text.
pub const CHUNK_VERSION_BEFORE_LETTERING: u32 = 6;

/// The version before the colours (docs/specs/diamond-and-colours.md): the same layout, its paint
/// bits 3–5 always 0, read as version 6 of bricks in Ink.
pub const CHUNK_VERSION_BEFORE_COLORS: u32 = 5;

/// The version before the bricks sized by hand (docs/specs/note.md): the same layout, its bit 7
/// always 0, read as version 5 of bricks that follow their text.
pub const CHUNK_VERSION_BEFORE_HAND_SIZED: u32 = 4;

/// The version before the shapes (docs/specs/ellipse.md): the same layout, its shape bits always 0,
/// read as version 5 of rectangles alone, until the chunk is baked again.
pub const CHUNK_VERSION_BEFORE_SHAPES: u32 = 3;

/// The size of a chunk's header, and of one brick across the columns, its text aside.
pub const CHUNK_HEADER_BYTES: usize = 20;
pub const CHUNK_BRICK_BYTES: usize = 20;

/// One brick's bytes in the versions before the lettering column.
pub const CHUNK_BRICK_BYTES_BEFORE_LETTERING: usize = 19;

/// The side of a cell, in board units; the cells a chunk holds a side; the side of a chunk.
pub const CELL_SIZE: f64 = 2048.0;
pub const CHUNK_CELLS: i64 = 16;
pub const CHUNK_SIZE: f64 = CELL_SIZE * 16.0;

/// The side of a chunk's preview tile, in pixels: 64 board units a pixel, so the preview and the
/// bricks meet at 1/64 px per unit. Halved on a board too wide for it (applied-server, bake.rs,
/// preview_tile_px).
pub const PREVIEW_TILE_PX: usize = 512;

/// The step of the positions and sizes, in board units.
pub const CHUNK_STEP: f64 = 1.0 / 32.0;

/// The colour under the bricks, 0xRRGGBB.
pub const BOARD_BACKGROUND: u32 = 0xf8f9fa;

// Steps a chunk holds a side, and the bits of a corner's place within its cell
const CHUNK_STEPS: f64 = CHUNK_SIZE / CHUNK_STEP;
const CELL_BITS: u32 = 16;
const CELL_MASK: u32 = 0xffff;

/// ChunkError
///
/// Usage:  a brick the format cannot hold, or bytes that are not a chunk; says why.
#[derive(Debug, Clone, PartialEq)]
pub struct ChunkError(pub String);

impl std::fmt::Display for ChunkError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ChunkError {}

/// chunk_of
///
/// Args:    x, y: a board point
/// Returns: the chunk holding it
pub fn chunk_of(x: f64, y: f64) -> (i64, i64) {
    (
        (x / CHUNK_SIZE).floor() as i64,
        (y / CHUNK_SIZE).floor() as i64,
    )
}

/// cell_of
///
/// Args:    v: a board coordinate
/// Returns: the cell holding it along that axis
pub fn cell_of(v: f64) -> i64 {
    (v / CELL_SIZE).floor() as i64
}

/// paint_of
///
/// Args:    fill, color: a brick's indices in BRICK_FILLS and BRICK_COLORS
/// Returns: them packed in the chunk's `fill` byte: the fill in bits 0–2, the colour in bits 3–5,
/// bit 6 set for a locked brick (docs/specs/lock.md)
pub fn paint_of(fill: u8, color: u8, locked: u8) -> u8 {
    (fill & 0b111) | ((color & 0b111) << 3) | ((locked & 1) << 6)
}

/// style_of
///
/// Args:    border, dashed, text_size, shape, hand_sized, rich: a brick's
/// Returns: them packed in one byte (hand_sized in bit 7, docs/specs/note.md; rich in bit 3,
/// docs/specs/rich-text.md, which held the text size's low bit before version 7: a chunk of a
/// version before the lettering column is read as no rich text)
pub fn style_of(border: u8, dashed: u8, text_size: u8, shape: u8, hand_sized: u8, rich: u8) -> u8 {
    (border & 0b11)
        | ((dashed & 1) << 2)
        | ((text_size & 0b11) << 3)
        | ((rich & 1) << 3)
        | ((shape & 0b11) << 5)
        | ((hand_sized & 1) << 7)
}

/// lettering_of
///
/// Args:    text_size, align: a brick's; free: whether it is a free text; frame: whether it is a
///          frame (docs/specs/frames.md)
/// Returns: them packed in the chunk's lettering byte: the size in bits 0–2, the alignment in
/// bits 3–4, free text in bit 5, a frame in bit 6, a brick drawn apart (a stroke) in bit 7
pub fn lettering_of(text_size: u8, align: u8, free: bool, frame: bool, apart: bool) -> u8 {
    (text_size & 0b111)
        | ((align & 0b11) << 3)
        | (u8::from(free) << 5)
        | (u8::from(frame) << 6)
        | (u8::from(apart) << 7)
}

// Where the orders start (version 10): after the points, on the next multiple of 4
fn order_offset_at(points_at: usize, count: usize, point_length: usize) -> usize {
    (points_at + (count + 1) * 4 + point_length).div_ceil(4) * 4
}

// Where the points' offsets start: after the texts, on the next multiple of 4
fn point_offsets_at(count: usize, text_length: usize) -> usize {
    (CHUNK_HEADER_BYTES + count * CHUNK_BRICK_BYTES + 4 + text_length).div_ceil(4) * 4
}

// The alignment no text has, which says a brick is a grid (its columns have their own)
const GRID_ALIGN: u8 = 0b11;

/// encode_chunk
///
/// Args:
///   - cx, cy: the chunk
///   - bricks: its bricks, in drawing order, each with its top-left corner in the chunk
///   - ids:    their ids; the bricks by order, then by id
///
/// Returns: the chunk's bytes, places and sizes rounded to the nearest 1/32 unit; an error for a
/// brick outside the chunk or out of a brick's limits, or bricks out of drawing order
pub fn encode_chunk(cx: i64, cy: i64, bricks: &Bricks, ids: &[u64]) -> Result<Vec<u8>, ChunkError> {
    let count = bricks.len();

    if ids.len() != count {
        return Err(ChunkError(format!("{} ids for {count} bricks.", ids.len())));
    }

    for (i, text) in bricks.text.iter().enumerate() {
        // A grid's holds its cells
        let most = if bricks.shape[i] == SHAPE_GRID {
            MAX_GRID_LENGTH
        } else {
            MAX_TEXT_LENGTH
        };

        if text.chars().count() > most {
            return Err(ChunkError(format!("Brick {i}: a text longer than {most}.")));
        }
    }

    let text_length: usize = bricks.text.iter().map(String::len).sum();
    let point_length: usize = bricks.points.iter().map(Vec::len).sum();
    let points_at = point_offsets_at(count, text_length);
    let order_at = order_offset_at(points_at, count, point_length);

    for (i, groups) in bricks.groups.iter().enumerate() {
        if let Some(why) = group_rule(groups) {
            return Err(ChunkError(format!("Brick {i}: no such groups, {why}.")));
        }
    }

    let group_length: usize = bricks.groups.iter().map(Vec::len).sum();
    let groups_at = order_at + count * 4;
    let angles_at = groups_at + (count + 1 + group_length) * 4;
    // The chunk's images, each once, in the order the bricks name them (docs/specs/images.md)
    let mut images: Vec<(&str, u32)> = Vec::new();
    let mut indexes = Vec::with_capacity(count);

    for (i, hash) in bricks.image.iter().enumerate() {
        let image = bricks.shape[i] == SHAPE_IMAGE;
        let held = !hash.is_empty();

        // An image has a picture; a box's shape may (docs/specs/shadow-and-image-fill.md)
        if (image && !held)
            || (held && !image && !has_image_fill(bricks.shape[i]))
            || (held && !is_image_hash(hash))
        {
            return Err(ChunkError(format!("Brick {i}: no such image {hash}.")));
        }

        indexes.push(if held {
            match images.iter().position(|(known, _)| *known == hash) {
                Some(index) => index as u16,
                None => {
                    images.push((hash, bricks.image_average[i] & 0xff_ffff));
                    (images.len() - 1) as u16
                }
            }
        } else {
            NO_IMAGE_INDEX
        });
    }

    if images.len() >= usize::from(NO_IMAGE_INDEX) {
        return Err(ChunkError(format!("A chunk of {} images.", images.len())));
    }

    // The cards with an inside, their page's region, in the chunk's order
    // (docs/specs/page-cards-tile.md)
    let mut insides = Vec::new();

    for (i, &inside) in bricks.inside.iter().enumerate() {
        if inside == 0 {
            continue;
        }

        let scale = bricks.inside_scale[i];

        if bricks.shape[i] != SHAPE_CARD
            || inside > MAX_INSIDE_ID
            || !(MIN_INSIDE_SCALE..=MAX_INSIDE_SCALE).contains(&scale)
        {
            return Err(ChunkError(format!("Brick {i}: no such inside {inside}.")));
        }

        insides.push(i);
    }

    // The frames with a layout, in the chunk's order (docs/specs/container-layout.md)
    let mut layouts = Vec::new();

    for (i, &layout) in bricks.layout.iter().enumerate() {
        if layout == NO_LAYOUT {
            continue;
        }

        if bricks.shape[i] != SHAPE_FRAME || !is_layout(layout) {
            return Err(ChunkError(format!("Brick {i}: no such layout {layout}.")));
        }

        layouts.push(i);
    }

    // The bricks with a look, in the chunk's order (docs/specs/shape-settings.md)
    let mut looks = Vec::new();

    for (i, &look) in bricks.look.iter().enumerate() {
        if look == NO_LOOK {
            continue;
        }

        if !is_look(i64::from(look)) || look_rule(bricks.shape[i], look).is_some() {
            return Err(ChunkError(format!("Brick {i}: no such look {look}.")));
        }

        looks.push(i);
    }

    // The bricks painted in a board's own colours, in the chunk's order (docs/specs/free-values.md)
    let painted: Vec<usize> = (0..count)
        .filter(|&i| bricks.fill[i] >= FIRST_BOARD_COLOR || bricks.color[i] >= FIRST_BOARD_COLOR)
        .collect();

    // The bricks of free sizes, in the chunk's order (docs/specs/free-values.md)
    let mut sized = Vec::new();

    for i in 0..count {
        if !is_border_width(bricks.border[i], bricks.border_width[i]) {
            return Err(ChunkError(format!("Brick {i}: no such border width.")));
        }

        if !is_text_px(bricks.text_px[i]) {
            return Err(ChunkError(format!("Brick {i}: no such text size.")));
        }

        if bricks.border_width[i] != 0 || bricks.text_px[i] != 0 {
            sized.push(i);
        }
    }

    // The bricks with extras, in the chunk's order (docs/specs/figma-like-pocs.md)
    let mut extended = Vec::new();

    for i in 0..count {
        if bricks.font[i] > MAX_FONT
            || !is_line_height(bricks.line_height[i])
            || !is_sizing(bricks.sizing[i])
            || bricks.image_fit[i] > MAX_IMAGE_FIT
            || (bricks.image_fit[i] != 0 && !has_image_fill(bricks.shape[i]))
            || !is_shadow(bricks.shadow[i])
        {
            return Err(ChunkError(format!(
                "Brick {i}: no such font, line height, sizing, fit or shadow."
            )));
        }

        if bricks.font[i] != 0
            || bricks.line_height[i] != 0
            || bricks.sizing[i] != 0
            || bricks.image_fit[i] != 0
            || bricks.shadow[i] != 0
            || bricks.dashed[i] == DASH_DOTTED
        {
            extended.push(i);
        }
    }

    // The bricks whose border has a colour of its own, in the chunk's order
    // (docs/specs/stroke-colour.md)
    let mut stroked = Vec::new();

    for i in 0..count {
        let Some(color) = bricks.stroke_color[i] else {
            continue;
        };

        if color > MAX_PAINT || !has_stroke_color(bricks.shape[i]) {
            return Err(ChunkError(format!(
                "Brick {i}: no such colour for its border."
            )));
        }

        stroked.push((i, color));
    }

    // The bricks too large for their u16 sides, in the chunk's order
    // (docs/specs/layouts-without-limits.md)
    let large: Vec<usize> = (0..count)
        .filter(|&i| f64::from(bricks.width[i].max(bricks.height[i])) > MAX_USUAL_SIDE)
        .collect();

    // The bricks a frame holds, the frames that clip, the layouts' settings past the packed ones
    // (docs/specs/layouts-without-limits.md), the bricks hidden and the named ones
    // (docs/specs/layers-and-modes.md), in the chunk's order
    let held: Vec<usize> = (0..count)
        .filter(|&i| {
            bricks.parent[i] != 0
                || bricks.clip[i] != 0
                || !bricks.layout_more[i].is_empty()
                || bricks.hidden[i] != 0
                || !bricks.name[i].is_empty()
                || !bricks.style_more[i].is_empty()
                || !bricks.definition(i).is_empty()
        })
        .collect();

    let table_at = (angles_at + count * 2).div_ceil(4) * 4;
    let hashes_at = table_at + 4;
    let averages_at = hashes_at + images.len() * 32;
    let indexes_at = averages_at + images.len() * 4;
    let insides_at = (indexes_at + count * 2).div_ceil(4) * 4;
    let layouts_at = insides_at + 4 + insides.len() * 12;
    let looks_at = layouts_at + 4 + layouts.len() * 8;
    let paints_at = looks_end(looks_at, looks.len(), true);
    let sizes_at = paints_end(paints_at, painted.len());
    let extras_at = paints_end(sizes_at, sized.len());
    let stroke_colors_at = extras_end(extras_at, extended.len());
    let large_at = stroke_colors_end(stroke_colors_at, stroked.len());
    let parents_at = large_end(large_at, large.len());
    let mores_at = parents_end(parents_at, held.len());
    let mores: usize = held
        .iter()
        .flat_map(|&i| {
            [
                bricks.layout_more[i].len(),
                bricks.name[i].len(),
                bricks.style_more[i].len(),
            ]
        })
        .filter(|&length| length > 0)
        .map(|length| 2 + length)
        .chain(bricks.definitions.iter().map(|(_, text)| 4 + text.len()))
        .sum();
    let mut out = vec![0u8; (mores_at + mores).div_ceil(4) * 4];
    out[0..4].copy_from_slice(CHUNK_MAGIC);
    out[4..8].copy_from_slice(&CHUNK_VERSION.to_le_bytes());
    out[8..12].copy_from_slice(&(count as u32).to_le_bytes());
    out[12..16].copy_from_slice(&(cx as i32).to_le_bytes());
    out[16..20].copy_from_slice(&(cy as i32).to_le_bytes());

    let wide = |index: usize| CHUNK_HEADER_BYTES + count * 4 + index * count * 2;
    let offsets_at = CHUNK_HEADER_BYTES + count * 12;
    let narrow = |index: usize| offsets_at + (count + 1) * 4 + index * count;
    let origin_x = cx as f64 * CHUNK_SIZE;
    let origin_y = cy as f64 * CHUNK_SIZE;
    let mut offset = 0usize;
    let mut last: Option<(u32, u64)> = None;

    for i in 0..count {
        let id = ids[i];
        let order = bricks.order[i];

        if order > MAX_ORDER {
            return Err(ChunkError(format!("Brick {i}: no such order {order}.")));
        }

        // In drawing order: by order, then by id
        if id == 0 || id > u64::from(u32::MAX) || last.is_some_and(|before| (order, id) <= before) {
            return Err(ChunkError(format!(
                "Brick {i}: id {id} of order {order} does not follow {last:?}."
            )));
        }

        put_u32(&mut out, CHUNK_HEADER_BYTES + i * 4, id as u32);
        put_u32(&mut out, order_at + i * 4, order);
        last = Some((order, id));
        let x = steps(bricks.x[i], origin_x, i)?;
        let y = steps(bricks.y[i], origin_y, i)?;
        let fill = bricks.fill[i];
        let color = bricks.color[i];
        let border = bricks.border[i];
        let dashed = bricks.dashed[i];
        let text_size = bricks.text_size[i];
        let align = bricks.align[i];
        let shape = bricks.shape[i];
        let hand_sized = bricks.hand_sized[i];
        let rich = bricks.rich[i];

        if fill > MAX_PAINT
            || color > MAX_PAINT
            || usize::from(border) >= BORDER_WIDTHS.len()
            || dashed > DASH_DOTTED
        {
            return Err(ChunkError(format!(
                "Brick {i}: no such fill, colour, border or dash."
            )));
        }

        if usize::from(text_size) >= TEXT_SIZES.len() || align > MAX_ALIGN {
            return Err(ChunkError(format!(
                "Brick {i}: no such text size or alignment."
            )));
        }

        if shape > MAX_SHAPE || hand_sized > 1 {
            return Err(ChunkError(format!(
                "Brick {i}: no such shape or hand-sized flag."
            )));
        }

        // A rich text is a text's: a stroke, an image and an icon have none (docs/specs/rich-text.md)
        if rich > 1 || (rich == 1 && !has_rich_text(shape)) {
            return Err(ChunkError(format!("Brick {i}: no such rich flag.")));
        }

        put_u16(&mut out, wide(0) + i * 2, (x & CELL_MASK) as u16);
        put_u16(&mut out, wide(1) + i * 2, (y & CELL_MASK) as u16);
        put_u16(
            &mut out,
            wide(2) + i * 2,
            side(f64::from(bricks.width[i]), i)?,
        );
        put_u16(
            &mut out,
            wide(3) + i * 2,
            side(f64::from(bricks.height[i]), i)?,
        );
        out[narrow(0) + i] = ((y >> CELL_BITS) * CHUNK_CELLS as u32 + (x >> CELL_BITS)) as u8;
        out[narrow(1) + i] = if fill >= FIRST_BOARD_COLOR || color >= FIRST_BOARD_COLOR {
            paint_of(0, 0, bricks.locked[i])
        } else {
            paint_of(fill, color, bricks.locked[i])
        };
        // A free text's or a frame's style holds a rectangle (the shape's two bits are full): its
        // lettering byte says what it is; a stroke's says it is drawn apart
        let block = shape == SHAPE_TABLE || shape == SHAPE_ENUM;
        let free = shape == SHAPE_TEXT || block;
        let frame = shape == SHAPE_FRAME;
        let grid = shape == SHAPE_GRID;
        let apart = shape >= SHAPE_STROKE && !grid;
        let styled = if grid {
            0
        } else if block {
            (shape - SHAPE_TABLE) << 1
        } else if free || frame {
            0
        } else if apart {
            shape - SHAPE_STROKE
        } else {
            shape
        };
        // A dotted border says dashed in the style, its dots in the extras
        let dashed = u8::from(dashed != 0);
        out[narrow(2) + i] = style_of(border, dashed, 0, styled, hand_sized, rich);
        out[narrow(3) + i] = lettering_of(
            text_size,
            if grid { GRID_ALIGN } else { align },
            free,
            frame,
            apart,
        );
        put_u32(&mut out, offsets_at + i * 4, offset as u32);
        let text = bricks.text[i].as_bytes();
        let texts_at = narrow(4);
        out[texts_at + offset..texts_at + offset + text.len()].copy_from_slice(text);
        offset += text.len();
    }

    put_u32(&mut out, offsets_at + count * 4, offset as u32);
    let mut point_offset = 0usize;
    let point_bytes_at = points_at + (count + 1) * 4;

    for (i, points) in bricks.points.iter().enumerate() {
        put_u32(&mut out, points_at + i * 4, point_offset as u32);
        let at = point_bytes_at + point_offset;
        out[at..at + points.len()].copy_from_slice(points);
        point_offset += points.len();
    }

    put_u32(&mut out, points_at + count * 4, point_offset as u32);
    let mut group_offset = 0usize;
    let group_ids_at = groups_at + (count + 1) * 4;

    for (i, groups) in bricks.groups.iter().enumerate() {
        put_u32(&mut out, groups_at + i * 4, group_offset as u32);

        for (k, &id) in groups.iter().enumerate() {
            put_u32(&mut out, group_ids_at + (group_offset + k) * 4, id);
        }

        group_offset += groups.len();
    }

    put_u32(&mut out, groups_at + count * 4, group_offset as u32);

    for (i, &angle) in bricks.angle.iter().enumerate() {
        put_u16(&mut out, angles_at + i * 2, angle);
    }

    put_u32(&mut out, table_at, images.len() as u32);

    for (k, (hash, average)) in images.iter().enumerate() {
        for b in 0..32 {
            out[hashes_at + k * 32 + b] = u8::from_str_radix(&hash[b * 2..b * 2 + 2], 16)
                .map_err(|_| ChunkError(format!("No such image {hash}.")))?;
        }

        put_u32(&mut out, averages_at + k * 4, *average);
    }

    for (i, &index) in indexes.iter().enumerate() {
        put_u16(&mut out, indexes_at + i * 2, index);
    }

    put_u32(&mut out, insides_at, insides.len() as u32);
    let n = insides.len();

    for (k, &i) in insides.iter().enumerate() {
        put_u32(&mut out, insides_at + 4 + k * 4, i as u32);
        put_u32(&mut out, insides_at + 4 + (n + k) * 4, bricks.inside[i]);
        put_u32(
            &mut out,
            insides_at + 4 + (n * 2 + k) * 4,
            bricks.inside_scale[i].to_bits(),
        );
    }

    put_u32(&mut out, layouts_at, layouts.len() as u32);
    let n = layouts.len();

    for (k, &i) in layouts.iter().enumerate() {
        put_u32(&mut out, layouts_at + 4 + k * 4, i as u32);
        put_u32(&mut out, layouts_at + 4 + (n + k) * 4, bricks.layout[i]);
    }

    put_u32(&mut out, looks_at, looks.len() as u32);
    let n = looks.len();

    for (k, &i) in looks.iter().enumerate() {
        put_u32(&mut out, looks_at + 4 + k * 4, i as u32);
        put_u32(&mut out, looks_at + 4 + (n + k) * 4, bricks.look[i]);
    }

    put_u32(&mut out, paints_at, painted.len() as u32);
    let n = painted.len();

    for (k, &i) in painted.iter().enumerate() {
        put_u32(&mut out, paints_at + 4 + k * 4, i as u32);
        out[paints_at + 4 + n * 4 + k * 2] = bricks.fill[i];
        out[paints_at + 4 + n * 4 + k * 2 + 1] = bricks.color[i];
    }

    // Laid out as the paints: an index, then two bytes
    put_u32(&mut out, sizes_at, sized.len() as u32);
    let n = sized.len();

    for (k, &i) in sized.iter().enumerate() {
        put_u32(&mut out, sizes_at + 4 + k * 4, i as u32);
        out[sizes_at + 4 + n * 4 + k * 2] = bricks.border_width[i];
        out[sizes_at + 4 + n * 4 + k * 2 + 1] = bricks.text_px[i];
    }

    // The extras: an index, four bytes, then a shadow (docs/specs/figma-like-pocs.md)
    put_u32(&mut out, extras_at, extended.len() as u32);
    let n = extended.len();
    let columns_at = extras_at + 4 + n * 4;

    for (k, &i) in extended.iter().enumerate() {
        put_u32(&mut out, extras_at + 4 + k * 4, i as u32);
        out[columns_at + k] = bricks.font[i];
        out[columns_at + n + k] = bricks.line_height[i];
        out[columns_at + n * 2 + k] = bricks.sizing[i];
        out[columns_at + n * 3 + k] = bricks.image_fit[i]
            | if bricks.dashed[i] == DASH_DOTTED {
                DOTTED_FIT
            } else {
                0
            };
        put_u32(&mut out, columns_at + n * 4 + k * 4, bricks.shadow[i]);
    }

    put_u32(&mut out, stroke_colors_at, stroked.len() as u32);

    for (k, &(i, color)) in stroked.iter().enumerate() {
        put_u32(&mut out, stroke_colors_at + 4 + k * 4, i as u32);
        out[stroke_colors_at + 4 + stroked.len() * 4 + k] = color;
    }

    put_u32(&mut out, large_at, large.len() as u32);

    for (k, &i) in large.iter().enumerate() {
        let stepped = |side: f32| (js_round(f64::from(side) / CHUNK_STEP) * CHUNK_STEP) as f32;
        put_u32(&mut out, large_at + 4 + k * 4, i as u32);
        put_u32(
            &mut out,
            large_at + 4 + (large.len() + k) * 4,
            stepped(bricks.width[i]).to_bits(),
        );
        put_u32(
            &mut out,
            large_at + 4 + (large.len() * 2 + k) * 4,
            stepped(bricks.height[i]).to_bits(),
        );
    }

    put_u32(&mut out, parents_at, held.len() as u32);

    let mut more_at = mores_at;

    for (k, &i) in held.iter().enumerate() {
        put_u32(&mut out, parents_at + 4 + k * 4, i as u32);
        put_u32(
            &mut out,
            parents_at + 4 + (held.len() + k) * 4,
            bricks.parent[i],
        );
        // Bit 0 a child its layout leaves where it is, bit 1 a frame that clips, bit 2 settings past
        // the packed layout
        let absolute = if bricks.parent[i] == 0 {
            0
        } else {
            bricks.absolute[i]
        };
        let more = bricks.layout_more[i].as_bytes();
        let name = bricks.name[i].as_bytes();
        let style = bricks.style_more[i].as_bytes();
        let definition = bricks.definition(i).as_bytes();
        // Bit 3 a brick hidden, bit 4 one with a name, bit 5 one whose look says more, bit 6 one with
        // a definition
        out[parents_at + 4 + held.len() * 8 + k] = absolute
            | (bricks.clip[i] << 1)
            | (u8::from(!more.is_empty()) * PLACING_MORE)
            | (bricks.hidden[i] * PLACING_HIDDEN)
            | (u8::from(!name.is_empty()) * PLACING_NAMED)
            | (u8::from(!style.is_empty()) * PLACING_STYLED)
            | (u8::from(!definition.is_empty()) * PLACING_DEFINED);

        for text in [more, name, style]
            .into_iter()
            .filter(|text| !text.is_empty())
        {
            out[more_at..more_at + 2].copy_from_slice(&(text.len() as u16).to_le_bytes());
            out[more_at + 2..more_at + 2 + text.len()].copy_from_slice(text);
            more_at += 2 + text.len();
        }

        if !definition.is_empty() {
            put_u32(&mut out, more_at, definition.len() as u32);
            out[more_at + 4..more_at + 4 + definition.len()].copy_from_slice(definition);
            more_at += 4 + definition.len();
        }
    }

    Ok(out)
}

/// DecodedChunk
///
/// Usage:  a chunk read back: its place, its bricks' ids and values in board units.
#[derive(Debug, Clone, PartialEq)]
pub struct DecodedChunk {
    pub cx: i64,
    pub cy: i64,
    pub ids: Vec<u64>,
    pub bricks: Bricks,
}

/// decode_chunk
///
/// Args:    bytes: a chunk
/// Returns: its place, ids and bricks; an error when the magic, version or length is wrong
pub fn decode_chunk(bytes: &[u8]) -> Result<DecodedChunk, ChunkError> {
    if bytes.len() < CHUNK_HEADER_BYTES + 4 || &bytes[0..4] != CHUNK_MAGIC {
        return Err(ChunkError("Not a chunk.".into()));
    }

    let version = get_u32(bytes, 4);

    let parented = version == CHUNK_VERSION;
    let enlarged = parented || version == CHUNK_VERSION_BEFORE_PARENTS;
    let outlined = enlarged || version == CHUNK_VERSION_BEFORE_LARGE;
    let extended = outlined || version == CHUNK_VERSION_BEFORE_STROKE_COLORS;
    let sized = extended || version == CHUNK_VERSION_BEFORE_EXTRAS;
    let wide_looks = sized || version == CHUNK_VERSION_BEFORE_SIZES;
    let painted = wide_looks || version == CHUNK_VERSION_BEFORE_WIDE_LOOKS;
    let looked = painted || version == CHUNK_VERSION_BEFORE_PAINTS;
    let layouted = looked || version == CHUNK_VERSION_BEFORE_LOOKS;
    let insided = layouted || version == CHUNK_VERSION_BEFORE_LAYOUTS;
    let imaged = insided || version == CHUNK_VERSION_BEFORE_INSIDES;
    let angled =
        imaged || version == CHUNK_VERSION_BEFORE_IMAGES || version == CHUNK_VERSION_BEFORE_LOCKS;
    let grouped = angled || version == CHUNK_VERSION_BEFORE_ANGLES;
    let ordered = grouped || version == CHUNK_VERSION_BEFORE_GROUPS;
    let pointed = ordered || version == CHUNK_VERSION_BEFORE_ORDER;
    let lettered = pointed
        || version == CHUNK_VERSION_BEFORE_STROKES
        || version == CHUNK_VERSION_BEFORE_FRAMES;

    if !lettered
        && version != CHUNK_VERSION_BEFORE_LETTERING
        && version != CHUNK_VERSION_BEFORE_COLORS
        && version != CHUNK_VERSION_BEFORE_HAND_SIZED
        && version != CHUNK_VERSION_BEFORE_SHAPES
    {
        return Err(ChunkError("Unknown chunk version.".into()));
    }

    let count = get_u32(bytes, 8) as usize;
    let cx = i64::from(get_u32(bytes, 12) as i32);
    let cy = i64::from(get_u32(bytes, 16) as i32);
    let brick_bytes = if lettered {
        CHUNK_BRICK_BYTES
    } else {
        CHUNK_BRICK_BYTES_BEFORE_LETTERING
    };
    let fixed = CHUNK_HEADER_BYTES + count * brick_bytes + 4;

    if bytes.len() < fixed {
        return Err(ChunkError("A chunk too short for its count.".into()));
    }

    let offsets_at = CHUNK_HEADER_BYTES + count * 12;
    let text_length = get_u32(bytes, offsets_at + count * 4) as usize;

    let points_at = point_offsets_at(count, text_length);
    let length = if pointed {
        if bytes.len() < points_at + (count + 1) * 4 {
            return Err(ChunkError("A chunk without its points' offsets.".into()));
        }

        let point_length = get_u32(bytes, points_at + count * 4) as usize;

        if ordered {
            order_offset_at(points_at, count, point_length) + count * 4
        } else {
            points_at + (count + 1) * 4 + point_length
        }
    } else {
        fixed + text_length
    };
    let order_at = length - count * 4;
    let groups_at = length;
    let length = if grouped {
        if bytes.len() < groups_at + (count + 1) * 4 {
            return Err(ChunkError("A chunk without its groups' offsets.".into()));
        }

        groups_at + (count + 1 + get_u32(bytes, groups_at + count * 4) as usize) * 4
    } else {
        length
    };
    let angles_at = length;
    let length = if angled { length + count * 2 } else { length };
    let table_at = length.div_ceil(4) * 4;
    let images = if imaged {
        if bytes.len() < table_at + 4 {
            return Err(ChunkError("A chunk without its images.".into()));
        }

        get_u32(bytes, table_at) as usize
    } else {
        0
    };
    let averages_at = table_at + 4 + images * 32;
    let indexes_at = averages_at + images * 4;
    let length = if imaged {
        indexes_at + count * 2
    } else {
        length
    };
    let insides_at = length.div_ceil(4) * 4;
    let insides = if insided {
        if bytes.len() < insides_at + 4 {
            return Err(ChunkError("A chunk without its insides.".into()));
        }

        get_u32(bytes, insides_at) as usize
    } else {
        0
    };
    let length = if insided {
        insides_at + 4 + insides * 12
    } else {
        length
    };
    let layouts_at = length;
    let layouts = if layouted {
        if bytes.len() < layouts_at + 4 {
            return Err(ChunkError("A chunk without its layouts.".into()));
        }

        get_u32(bytes, layouts_at) as usize
    } else {
        0
    };
    let length = if layouted {
        layouts_at + 4 + layouts * 8
    } else {
        length
    };
    let looks_at = length;
    let looks = if looked {
        if bytes.len() < looks_at + 4 {
            return Err(ChunkError("A chunk without its looks.".into()));
        }

        get_u32(bytes, looks_at) as usize
    } else {
        0
    };
    let length = if looked {
        looks_end(looks_at, looks, wide_looks)
    } else {
        length
    };
    let paints_at = length;
    let paints = if painted {
        if bytes.len() < paints_at + 4 {
            return Err(ChunkError("A chunk without its paints.".into()));
        }

        get_u32(bytes, paints_at) as usize
    } else {
        0
    };
    let length = if painted {
        paints_end(paints_at, paints)
    } else {
        length
    };
    let sizes_at = length;
    let sizes = if sized {
        if bytes.len() < sizes_at + 4 {
            return Err(ChunkError("A chunk without its sizes.".into()));
        }

        get_u32(bytes, sizes_at) as usize
    } else {
        0
    };
    let length = if sized {
        paints_end(sizes_at, sizes)
    } else {
        length
    };
    let extras_at = length;
    let extras = if extended {
        if bytes.len() < extras_at + 4 {
            return Err(ChunkError("A chunk without its extras.".into()));
        }

        get_u32(bytes, extras_at) as usize
    } else {
        0
    };
    let length = if extended {
        extras_end(extras_at, extras)
    } else {
        length
    };
    let stroke_colors_at = length;
    let stroke_colors = if outlined {
        if bytes.len() < stroke_colors_at + 4 {
            return Err(ChunkError("A chunk without its borders' colours.".into()));
        }

        get_u32(bytes, stroke_colors_at) as usize
    } else {
        0
    };
    let length = if outlined {
        stroke_colors_end(stroke_colors_at, stroke_colors)
    } else {
        length
    };
    let large_at = length;
    let large = if enlarged {
        if bytes.len() < large_at + 4 {
            return Err(ChunkError("A chunk without its large bricks.".into()));
        }

        get_u32(bytes, large_at) as usize
    } else {
        0
    };
    let length = if enlarged {
        large_end(large_at, large)
    } else {
        length
    };
    let parents_at = length;
    let parents = if parented {
        if bytes.len() < parents_at + 4 {
            return Err(ChunkError("A chunk without its parents.".into()));
        }

        get_u32(bytes, parents_at) as usize
    } else {
        0
    };
    let mores_at = if parented {
        parents_end(parents_at, parents)
    } else {
        length
    };
    // Where the settings past the packed layouts are, then the names, then the looks' settings, one for
    // each brick flagged
    let mut mores: Vec<(usize, u8, &[u8])> = Vec::new();
    let mut length = mores_at;

    if bytes.len() > mores_at {
        for k in 0..parents {
            let placing = bytes[parents_at + 4 + parents * 8 + k];

            for bit in [PLACING_MORE, PLACING_NAMED, PLACING_STYLED, PLACING_DEFINED] {
                if placing & bit == 0 {
                    continue;
                }

                let text = sized_text(bytes, length, bit == PLACING_DEFINED).ok_or_else(|| {
                    ChunkError("A chunk without its layouts' settings or its names.".into())
                })?;
                mores.push((k, bit, text));
                length += if bit == PLACING_DEFINED { 4 } else { 2 } + text.len();
            }
        }

        length = length.div_ceil(4) * 4;
    }

    if bytes.len() != length {
        return Err(ChunkError("A chunk of the wrong length.".into()));
    }

    let wide = |index: usize| CHUNK_HEADER_BYTES + count * 4 + index * count * 2;
    let narrow = |index: usize| offsets_at + (count + 1) * 4 + index * count;
    let origin_x = cx as f64 * CHUNK_SIZE;
    let origin_y = cy as f64 * CHUNK_SIZE;
    let mut ids = Vec::with_capacity(count);
    let mut bricks = Bricks::with_capacity(count);
    let mut id = 0u64;

    for i in 0..count {
        // The ids as they are from version 10, their differences before
        let stored = u64::from(get_u32(bytes, CHUNK_HEADER_BYTES + i * 4));
        id = if ordered { stored } else { id + stored };
        ids.push(id);
        bricks.order.push(if ordered {
            get_u32(bytes, order_at + i * 4)
        } else {
            i as u32 * ORDER_STEP
        });
        let cell = i64::from(bytes[narrow(0) + i]);
        let style = bytes[narrow(2) + i];
        bricks.x.push(
            origin_x
                + (cell % CHUNK_CELLS) as f64 * CELL_SIZE
                + f64::from(get_u16(bytes, wide(0) + i * 2)) * CHUNK_STEP,
        );
        bricks.y.push(
            origin_y
                + (cell / CHUNK_CELLS) as f64 * CELL_SIZE
                + f64::from(get_u16(bytes, wide(1) + i * 2)) * CHUNK_STEP,
        );
        bricks
            .width
            .push((f64::from(get_u16(bytes, wide(2) + i * 2)) * CHUNK_STEP) as f32);
        bricks
            .height
            .push((f64::from(get_u16(bytes, wide(3) + i * 2)) * CHUNK_STEP) as f32);
        let paint = bytes[narrow(1) + i];
        bricks.fill.push(paint & 0b111);
        bricks.color.push((paint >> 3) & 0b111);
        bricks.locked.push((paint >> 6) & 1);
        bricks.border.push(style & 0b11);
        bricks.border_width.push(0);
        bricks.text_px.push(0);
        bricks.dashed.push((style >> 2) & 1);
        // Bit 3 is the rich flag from version 7, the text size's low bit before
        bricks
            .rich
            .push(if lettered { (style >> 3) & 1 } else { 0 });
        if lettered {
            let lettering = bytes[narrow(3) + i];
            bricks.text_size.push(lettering & 0b111);
            let align = (lettering >> 3) & 0b11;
            bricks
                .align
                .push(if align == GRID_ALIGN { 0 } else { align });
            bricks.shape.push(shape_of(style, lettering));
        } else {
            bricks.text_size.push((style >> 3) & 0b11);
            bricks.align.push(0);
            bricks.shape.push((style >> 5) & 0b11);
        }

        bricks.hand_sized.push(style >> 7);
        let from = get_u32(bytes, offsets_at + i * 4) as usize;
        let to = get_u32(bytes, offsets_at + (i + 1) * 4) as usize;
        let texts = &bytes[narrow(if lettered { 4 } else { 3 })..];
        bricks.text.push(
            String::from_utf8(texts[from..to].to_vec())
                .map_err(|_| ChunkError("A text that is not UTF-8.".into()))?,
        );
        bricks.points.push(if pointed {
            let from = get_u32(bytes, points_at + i * 4) as usize;
            let to = get_u32(bytes, points_at + (i + 1) * 4) as usize;
            let at = points_at + (count + 1) * 4;
            bytes
                .get(at + from..at + to)
                .ok_or_else(|| ChunkError("Points beyond the chunk.".into()))?
                .to_vec()
        } else {
            Vec::new()
        });
        bricks.groups.push(if grouped {
            let from = get_u32(bytes, groups_at + i * 4) as usize;
            let to = get_u32(bytes, groups_at + (i + 1) * 4) as usize;
            let at = groups_at + (count + 1) * 4;

            if from > to || at + to * 4 > bytes.len() {
                return Err(ChunkError("Groups beyond the chunk.".into()));
            }

            (from..to).map(|k| get_u32(bytes, at + k * 4)).collect()
        } else {
            Vec::new()
        });
        bricks.angle.push(if angled {
            get_u16(bytes, angles_at + i * 2)
        } else {
            0
        });
        let index = if imaged {
            get_u16(bytes, indexes_at + i * 2)
        } else {
            NO_IMAGE_INDEX
        };

        if index == NO_IMAGE_INDEX {
            bricks.image.push(String::new());
            bricks.image_average.push(0);
        } else if usize::from(index) < images {
            let at = table_at + 4 + usize::from(index) * 32;
            bricks.image.push(
                bytes[at..at + 32]
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect(),
            );
            bricks
                .image_average
                .push(get_u32(bytes, averages_at + usize::from(index) * 4));
        } else {
            return Err(ChunkError("An image beyond the chunk's.".into()));
        }

        bricks.inside.push(0);
        bricks.inside_scale.push(1.0);
        bricks.layout.push(0);
        bricks.look.push(0);
        bricks.push_extras(0, 0, 0, 0, 0, None);
        bricks.push_parent(0, 0, 0, "");
        bricks.push_layer(0, "");
        bricks.push_style("");
    }

    for k in 0..insides {
        let i = get_u32(bytes, insides_at + 4 + k * 4) as usize;

        if i >= count {
            return Err(ChunkError("An inside beyond the chunk's bricks.".into()));
        }

        bricks.inside[i] = get_u32(bytes, insides_at + 4 + (insides + k) * 4);
        bricks.inside_scale[i] =
            f32::from_bits(get_u32(bytes, insides_at + 4 + (insides * 2 + k) * 4));
    }

    for k in 0..layouts {
        let i = get_u32(bytes, layouts_at + 4 + k * 4) as usize;

        if i >= count {
            return Err(ChunkError("A layout beyond the chunk's bricks.".into()));
        }

        bricks.layout[i] = get_u32(bytes, layouts_at + 4 + (layouts + k) * 4);
    }

    for k in 0..looks {
        let i = get_u32(bytes, looks_at + 4 + k * 4) as usize;

        if i >= count {
            return Err(ChunkError("A look beyond the chunk's bricks.".into()));
        }

        bricks.look[i] = if wide_looks {
            get_u32(bytes, looks_at + 4 + (looks + k) * 4)
        } else {
            u32::from(get_u16(bytes, looks_at + 4 + looks * 4 + k * 2))
        };
    }

    for k in 0..paints {
        let i = get_u32(bytes, paints_at + 4 + k * 4) as usize;
        let fill = bytes[paints_at + 4 + paints * 4 + k * 2];
        let color = bytes[paints_at + 4 + paints * 4 + k * 2 + 1];

        if i >= count || fill > MAX_PAINT || color > MAX_PAINT {
            return Err(ChunkError(
                "A paint beyond the chunk's bricks or colours.".into(),
            ));
        }

        bricks.fill[i] = fill;
        bricks.color[i] = color;
    }

    for k in 0..sizes {
        let i = get_u32(bytes, sizes_at + 4 + k * 4) as usize;
        let width = bytes[sizes_at + 4 + sizes * 4 + k * 2];
        let px = bytes[sizes_at + 4 + sizes * 4 + k * 2 + 1];

        if i >= count
            || (width == 0 && px == 0)
            || !is_border_width(bricks.border[i], width)
            || !is_text_px(px)
        {
            return Err(ChunkError(
                "A size beyond the chunk's bricks, its border's widths or its text's sizes.".into(),
            ));
        }

        bricks.border_width[i] = width;
        bricks.text_px[i] = px;
    }

    let columns_at = extras_at + 4 + extras * 4;

    for k in 0..extras {
        let i = get_u32(bytes, extras_at + 4 + k * 4) as usize;

        if i >= count {
            return Err(ChunkError("An extra beyond the chunk's bricks.".into()));
        }

        let fit = bytes[columns_at + extras * 3 + k];
        bricks.font[i] = bytes[columns_at + k];
        bricks.line_height[i] = bytes[columns_at + extras + k];
        bricks.sizing[i] = bytes[columns_at + extras * 2 + k];
        bricks.image_fit[i] = fit & 1;
        bricks.shadow[i] = get_u32(bytes, columns_at + extras * 4 + k * 4);

        if fit & DOTTED_FIT != 0 {
            bricks.dashed[i] = DASH_DOTTED;
        }
    }

    for k in 0..stroke_colors {
        let i = get_u32(bytes, stroke_colors_at + 4 + k * 4) as usize;
        let color = bytes[stroke_colors_at + 4 + stroke_colors * 4 + k];

        if i >= count || color > MAX_PAINT {
            return Err(ChunkError(
                "A border's colour beyond the chunk's bricks or the colours.".into(),
            ));
        }

        bricks.stroke_color[i] = Some(color);
    }

    for k in 0..large {
        let i = get_u32(bytes, large_at + 4 + k * 4) as usize;
        let width = f32::from_bits(get_u32(bytes, large_at + 4 + (large + k) * 4));
        let height = f32::from_bits(get_u32(bytes, large_at + 4 + (large * 2 + k) * 4));
        let sides = MIN_STROKE_SIDE..=MAX_BRICK_SIDE;

        if i >= count || !sides.contains(&width.into()) || !sides.contains(&height.into()) {
            return Err(ChunkError(
                "A large brick beyond the chunk's bricks or the largest side.".into(),
            ));
        }

        bricks.width[i] = width;
        bricks.height[i] = height;
    }

    for k in 0..parents {
        let i = get_u32(bytes, parents_at + 4 + k * 4) as usize;

        if i >= count {
            return Err(ChunkError("A child beyond the chunk's bricks.".into()));
        }

        bricks.parent[i] = get_u32(bytes, parents_at + 4 + (parents + k) * 4);
        let placing = bytes[parents_at + 4 + parents * 8 + k];
        bricks.absolute[i] = placing & 1;
        bricks.clip[i] = (placing >> 1) & 1;
        bricks.hidden[i] = u8::from(placing & PLACING_HIDDEN != 0);
    }

    for (k, bit, text) in mores {
        let i = get_u32(bytes, parents_at + 4 + k * 4) as usize;
        let text = String::from_utf8(text.to_vec())
            .map_err(|_| ChunkError("A layout's settings or a name that are no text.".into()))?;

        match bit {
            PLACING_NAMED => bricks.name[i] = text,
            PLACING_STYLED => bricks.style_more[i] = text,
            PLACING_DEFINED => bricks.definitions.push((i as u32, text)),
            _ => bricks.layout_more[i] = text,
        }
    }

    Ok(DecodedChunk {
        cx,
        cy,
        ids,
        bricks,
    })
}

/// ChunkPaints
///
/// Usage:  what a chunk's bricks paint with, read by chunk_paints: their ids, fills, colours, borders'
/// own colours (None for the brick's colour) and shapes, one a brick; then the looks past the columns
/// (style_more.rs), each with its brick's index, the few bricks that have one.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ChunkPaints {
    pub ids: Vec<u64>,
    pub fill: Vec<u8>,
    pub color: Vec<u8>,
    pub stroke_color: Vec<Option<u8>>,
    pub shape: Vec<u8>,
    pub styles: Vec<(usize, String)>,
}

/// chunk_paints
///
/// Args:    bytes: a chunk
/// Returns: what its bricks paint with, as decode_chunk reads it; an error when it is not a chunk
/// Purpose: the colours of a page counted (docs/specs/variables-and-prefabs.md, The colours in use)
///          from a few bytes a brick: the texts, the points and the other columns are skipped, where
///          decode_chunk makes every brick whole. A chunk of an older version is decoded whole.
pub fn chunk_paints(bytes: &[u8]) -> Result<ChunkPaints, ChunkError> {
    if bytes.len() < CHUNK_HEADER_BYTES + 4 || get_u32(bytes, 4) != CHUNK_VERSION {
        let DecodedChunk { ids, bricks, .. } = decode_chunk(bytes)?;

        return Ok(ChunkPaints {
            ids,
            fill: bricks.fill,
            color: bricks.color,
            stroke_color: bricks.stroke_color,
            shape: bricks.shape,
            styles: bricks
                .style_more
                .into_iter()
                .enumerate()
                .filter(|(_, style)| !style.is_empty())
                .collect(),
        });
    }

    if &bytes[0..4] != CHUNK_MAGIC {
        return Err(ChunkError("Not a chunk.".into()));
    }

    let short = || ChunkError("A chunk too short for its paints.".into());
    let read = |at: usize| -> Result<usize, ChunkError> {
        bytes
            .get(at..at + 4)
            .map(|four| get_u32(four, 0) as usize)
            .ok_or_else(short)
    };
    let count = read(8)?;
    let offsets_at = CHUNK_HEADER_BYTES + count * 12;
    let narrow = |index: usize| {
        let at = offsets_at + (count + 1) * 4 + index * count;
        bytes.get(at..at + count).ok_or_else(short)
    };
    let (paints, styles, letterings) = (narrow(1)?, narrow(2)?, narrow(3)?);
    let mut found = ChunkPaints {
        ids: bytes[CHUNK_HEADER_BYTES..CHUNK_HEADER_BYTES + count * 4]
            .as_chunks::<4>()
            .0
            .iter()
            .map(|id| u64::from(u32::from_le_bytes(*id)))
            .collect(),
        fill: paints.iter().map(|paint| paint & 0b111).collect(),
        color: paints.iter().map(|paint| (paint >> 3) & 0b111).collect(),
        stroke_color: vec![None; count],
        shape: styles
            .iter()
            .zip(letterings)
            .map(|(&style, &lettering)| shape_of(style, lettering))
            .collect(),
        styles: Vec::new(),
    };

    // Past the columns, from one list to the next, each starting where the one before ends
    let points_at = point_offsets_at(count, read(offsets_at + count * 4)?);
    let order_at = order_offset_at(points_at, count, read(points_at + count * 4)?);
    let groups_at = order_at + count * 4;
    let angles_at = groups_at + (count + 1 + read(groups_at + count * 4)?) * 4;
    let images_at = (angles_at + count * 2).div_ceil(4) * 4;
    let indexes_at = images_at + 4 + read(images_at)? * 36;
    let insides_at = (indexes_at + count * 2).div_ceil(4) * 4;
    let layouts_at = insides_at + 4 + read(insides_at)? * 12;
    let looks_at = layouts_at + 4 + read(layouts_at)? * 8;
    let paints_at = looks_end(looks_at, read(looks_at)?, true);
    let painted = read(paints_at)?;

    for k in 0..painted {
        let i = read(paints_at + 4 + k * 4)?;
        let at = paints_at + 4 + painted * 4 + k * 2;
        let (Some(&[fill, color]), true) = (bytes.get(at..at + 2), i < count) else {
            return Err(short());
        };
        (found.fill[i], found.color[i]) = (fill, color);
    }

    let sizes_at = paints_end(paints_at, painted);
    let extras_at = paints_end(sizes_at, read(sizes_at)?);
    let strokes_at = extras_end(extras_at, read(extras_at)?);
    let stroked = read(strokes_at)?;

    for k in 0..stroked {
        let i = read(strokes_at + 4 + k * 4)?;
        let color = bytes.get(strokes_at + 4 + stroked * 4 + k);
        *found.stroke_color.get_mut(i).ok_or_else(short)? = Some(*color.ok_or_else(short)?);
    }

    let large_at = stroke_colors_end(strokes_at, stroked);
    let parents_at = large_end(large_at, read(large_at)?);
    let parents = read(parents_at)?;
    let mut at = parents_end(parents_at, parents);

    for k in 0..parents {
        let placing = *bytes
            .get(parents_at + 4 + parents * 8 + k)
            .ok_or_else(short)?;

        for bit in [PLACING_MORE, PLACING_NAMED, PLACING_STYLED, PLACING_DEFINED] {
            if placing & bit == 0 {
                continue;
            }

            let text = sized_text(bytes, at, bit == PLACING_DEFINED).ok_or_else(short)?;
            at += if bit == PLACING_DEFINED { 4 } else { 2 } + text.len();

            if bit == PLACING_STYLED {
                let text = String::from_utf8(text.to_vec())
                    .map_err(|_| ChunkError("A look that is no text.".into()))?;
                found.styles.push((read(parents_at + 4 + k * 4)?, text));
            }
        }
    }

    Ok(found)
}

// A text kept after its length, on two bytes or four (a definition's), none past the end
fn sized_text(bytes: &[u8], at: usize, wide: bool) -> Option<&[u8]> {
    let from = at + if wide { 4 } else { 2 };
    let size = bytes.get(at..from)?;
    let length = if wide {
        get_u32(size, 0) as usize
    } else {
        usize::from(get_u16(size, 0))
    };

    bytes.get(from..from.checked_add(length)?)
}

// A brick's shape, from its style and lettering bytes (version 7 on)
fn shape_of(style: u8, lettering: u8) -> u8 {
    if (lettering >> 3) & 0b11 == GRID_ALIGN {
        SHAPE_GRID
    } else if lettering & 0b1010_0000 == 0b1010_0000 {
        // Drawn apart and free at once: a table (bits 0) or an enum (bits 2)
        SHAPE_TABLE + ((style >> 6) & 1)
    } else if lettering & 0b1000_0000 != 0 {
        SHAPE_STROKE + ((style >> 5) & 0b11)
    } else if lettering & 0b10_0000 != 0 {
        SHAPE_TEXT
    } else if lettering & 0b100_0000 != 0 {
        SHAPE_FRAME
    } else {
        (style >> 5) & 0b11
    }
}

// Where the looks end: their count, their indexes (u32), their looks (u32 from version 19; before,
// u16 then two bytes when the looks are odd in number), so they end on a multiple of 4
fn looks_end(looks_at: usize, looks: usize, wide: bool) -> usize {
    if wide {
        looks_at + 4 + looks * 8
    } else {
        (looks_at + 4 + looks * 6).div_ceil(4) * 4
    }
}

// Where a chunk of version 18 ends: its paints' count, their indexes (u32), their fills and colours
// (u8 each), then two bytes when the paints are odd in number, so the chunk ends on a multiple of 4
fn paints_end(paints_at: usize, paints: usize) -> usize {
    (paints_at + 4 + paints * 6).div_ceil(4) * 4
}

// Where a chunk of version 21 ends: its extras' count, their indexes (u32), four u8 columns and
// their shadows (u32), twelve bytes a brick, so it ends on a multiple of 4
fn extras_end(extras_at: usize, extras: usize) -> usize {
    extras_at + 4 + extras * 12
}

// Where a chunk of version 22 ends: its borders' own colours' count, their indexes (u32), their
// colours (u8), then up to three bytes, so it ends on a multiple of 4
fn stroke_colors_end(stroke_colors_at: usize, stroke_colors: usize) -> usize {
    (stroke_colors_at + 4 + stroke_colors * 5).div_ceil(4) * 4
}

// Where a chunk of version 23 ends: its large bricks' count, then their indexes (u32), widths and
// heights (f32); they start where the borders' colours end, already on a multiple of 4
fn large_end(large_at: usize, large: usize) -> usize {
    large_at + 4 + large * 12
}

// Where a chunk of version 24 ends: its children's count, their indexes and their parents' ids
// (u32), whether each is absolute (u8), then up to three bytes, so it ends on a multiple of 4
fn parents_end(parents_at: usize, parents: usize) -> usize {
    (parents_at + 4 + parents * 9).div_ceil(4) * 4
}

// A coordinate in steps from the chunk's origin, rounded; an error when outside the chunk; one
// that rounds onto the far edge kept on the last step
fn steps(value: f64, origin: f64, index: usize) -> Result<u32, ChunkError> {
    let exact = (value - origin) / CHUNK_STEP;

    if !(0.0..CHUNK_STEPS).contains(&exact) {
        return Err(ChunkError(format!(
            "Brick {index}: {value} lies outside its chunk."
        )));
    }

    Ok(js_round(exact).min(CHUNK_STEPS - 1.0) as u32)
}

// A width or a height in steps, rounded, held to a u16 for a large brick, whose own sizes are listed
// apart; an error when out of a brick's limits (a stroke's smallest: the changes hold a free text to
// its own)
fn side(value: f64, index: usize) -> Result<u16, ChunkError> {
    if !(MIN_STROKE_SIDE..=MAX_BRICK_SIDE).contains(&value) {
        return Err(ChunkError(format!(
            "Brick {index}: a side of {value} is out of range."
        )));
    }

    Ok(js_round(value / CHUNK_STEP).min(f64::from(u16::MAX)) as u16)
}

fn put_u32(out: &mut [u8], at: usize, value: u32) {
    out[at..at + 4].copy_from_slice(&value.to_le_bytes());
}

fn put_u16(out: &mut [u8], at: usize, value: u16) {
    out[at..at + 2].copy_from_slice(&value.to_le_bytes());
}

fn get_u32(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

fn get_u16(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brick::Brick;

    fn two() -> Bricks {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 100.0,
            y: 200.03125,
            width: 160.0,
            height: 80.0,
            fill: 2,
            color: 6,
            border: 1,
            border_width: 0,
            text_px: 0,
            dashed: 1,
            text_size: 6,
            align: 2,
            shape: 1,
            hand_sized: 1,
            text: "Échéance".into(),
            points: Vec::new(),
            order: 2,
            groups: vec![3, 90],
            angle: 12_288,
            locked: 1,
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
            style_more: String::new(),
            definition: String::new(),
            hidden: 0,
            name: String::new(),
        });
        bricks.push(&Brick {
            x: 32767.5,
            y: 4096.0,
            width: 40.0,
            height: 2047.0,
            fill: 7,
            color: 0,
            border: 0,
            border_width: 0,
            text_px: 0,
            dashed: 0,
            text_size: 0,
            align: 1,
            shape: 4,
            hand_sized: 0,
            text: String::new(),
            points: Vec::new(),
            order: 6,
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
            style_more: String::new(),
            definition: String::new(),
            hidden: 0,
            name: String::new(),
        });
        bricks.push(&Brick {
            x: 5000.0,
            y: 7.0,
            width: 1.0,
            height: 300.0,
            shape: SHAPE_STROKE,
            color: 3,
            points: vec![1, 0, 1, 0, 9, 0, 9, 0, 200, 4, 0, 4, 0, 100],
            order: 6,
            ..Brick::default()
        });
        bricks
    }

    #[test]
    fn keeps_each_image_once_with_its_average() {
        let mut bricks = two();
        let first = "ab".repeat(32);
        bricks.push(&Brick {
            x: 600.0,
            y: 600.0,
            width: 120.0,
            height: 80.0,
            shape: SHAPE_IMAGE,
            order: 7,
            image: first.clone(),
            image_average: 0x12_3456,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: 900.0,
            y: 600.0,
            width: 120.0,
            height: 80.0,
            shape: SHAPE_IMAGE,
            order: 8,
            image: first.clone(),
            image_average: 0x12_3456,
            ..Brick::default()
        });
        let bytes = encode_chunk(0, 0, &bricks, &[11, 3, 10, 12, 13]).unwrap();
        let back = decode_chunk(&bytes).unwrap().bricks;

        assert_eq!(
            back.image,
            vec![
                String::new(),
                String::new(),
                String::new(),
                first.clone(),
                first
            ]
        );
        assert_eq!(back.image_average, vec![0, 0, 0, 0x12_3456, 0x12_3456]);
        assert_eq!(back.shape[3], SHAPE_IMAGE);

        // A picture filling a rectangle keeps its hash (docs/specs/figma-like-pocs.md)
        let mut filled = bricks.clone();
        filled.image[0] = "ab".repeat(32);
        filled.image_average[0] = 0x65_4321;
        let bytes = encode_chunk(0, 0, &filled, &[11, 3, 10, 12, 13]).unwrap();
        assert_eq!(
            decode_chunk(&bytes).unwrap().bricks.image[0],
            "ab".repeat(32)
        );

        // A hash on a shape no picture fills, an image without a hash
        let mut wrong = bricks.clone();
        wrong.shape[0] = crate::brick::SHAPE_NOTE;
        wrong.image[0] = "ab".repeat(32);
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12, 13]).is_err());
        wrong = bricks;
        wrong.image[3] = String::new();
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12, 13]).is_err());
    }

    #[test]
    fn encodes_and_decodes_a_chunk() {
        // By order, then by id: the ids need not increase (docs/specs/stacking-order.md)
        let bytes = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let texts_end = 20 + 3 * 20 + 4 + "Échéance".len();
        let points_end = texts_end.div_ceil(4) * 4 + 4 * 4 + 14;
        // The orders, then the groups: four offsets and the first brick's two; the angles, two
        // bytes to the next multiple of 4, no image and the three indexes, two bytes to the next
        // multiple of 4, no inside, no layout, no look, no paint, no large brick and no child
        assert_eq!(
            bytes.len(),
            points_end.div_ceil(4) * 4
                + 4
                + 3 * 4
                + 4 * 4
                + 2 * 4
                + 3 * 2
                + 2
                + 4
                + 3 * 2
                + 2
                + 4
                + 4
                + 4
                + 4
                + 4
                + 4
                + 4
                + 4
        );
        let chunk = decode_chunk(&bytes).unwrap();
        assert_eq!(chunk.ids, vec![11, 3, 10]);
        assert_eq!(chunk.bricks, two());
    }

    #[test]
    fn refuses_a_brick_outside_its_chunk_and_ids_out_of_order() {
        assert!(encode_chunk(1, 0, &two(), &[3, 10, 11]).is_err());
        // Two bricks of one order out of their ids' order
        assert!(encode_chunk(0, 0, &two(), &[3, 11, 10]).is_err());
        let mut far = two();
        far.order[2] = MAX_ORDER + 1;
        assert!(encode_chunk(0, 0, &far, &[3, 10, 11]).is_err());
    }

    #[test]
    fn reads_a_chunk_before_the_lettering_centred() {
        // One ellipse of size L as version 6 wrote it: 19 bytes, the size in style's bits 3–4
        let mut bytes = Vec::new();
        bytes.extend_from_slice(CHUNK_MAGIC);

        for value in [6u32, 1, 0, 0, 5] {
            bytes.extend_from_slice(&value.to_le_bytes());
        }

        for value in [32u16, 64, 1280, 1280] {
            bytes.extend_from_slice(&value.to_le_bytes());
        }

        bytes.extend_from_slice(&0u32.to_le_bytes());
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&[0, paint_of(1, 2, 0), style_of(1, 0, 2, 1, 0, 0)]);
        bytes.extend_from_slice(b"Hi");
        let chunk = decode_chunk(&bytes).unwrap();
        assert_eq!(chunk.ids, vec![5]);
        assert_eq!(chunk.bricks.text_size, vec![2]);
        assert_eq!(chunk.bricks.align, vec![0]);
        assert_eq!(chunk.bricks.shape, vec![1]);
        assert_eq!(chunk.bricks.text, vec!["Hi".to_string()]);

        // A size whose low bit is set, in bit 3, is no rich flag in a chunk before version 7
        let at = bytes.len() - 3;
        bytes[at] = style_of(1, 0, 3, 1, 0, 0);
        let chunk = decode_chunk(&bytes).unwrap();
        assert_eq!(chunk.bricks.text_size, vec![3]);
        assert_eq!(chunk.bricks.rich, vec![0]);
    }

    #[test]
    fn keeps_a_rich_text_in_the_styles_bit_3() {
        let mut bricks = two();
        bricks.rich[0] = 1;
        let bytes = encode_chunk(0, 0, &bricks, &[11, 3, 10]).unwrap();
        // The same bytes as a plain text's but the first style's bit 3: no version, no column
        let plain = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let differ: Vec<usize> = (0..bytes.len()).filter(|&i| bytes[i] != plain[i]).collect();
        assert_eq!(differ.len(), 1);
        assert_eq!(bytes[differ[0]] ^ plain[differ[0]], 0b1000);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, bricks);

        // A stroke has no rich text, nor is a flag more than 1
        let mut wrong = two();
        wrong.rich[2] = 1;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10]).is_err());
        wrong = two();
        wrong.rich[0] = 2;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10]).is_err());
    }

    #[test]
    fn keeps_a_cards_inside_and_reads_version_14_with_none() {
        let mut bricks = two();
        bricks.push(&Brick {
            x: 900.0,
            y: 600.0,
            width: 800.0,
            height: 600.0,
            shape: SHAPE_CARD,
            order: 9,
            inside: MAX_INSIDE_ID,
            inside_scale: 0.125,
            ..Brick::default()
        });
        let bytes = encode_chunk(0, 0, &bricks, &[11, 3, 10, 12]).unwrap();
        let back = decode_chunk(&bytes).unwrap().bricks;
        assert_eq!(back.inside, vec![0, 0, 0, MAX_INSIDE_ID]);
        assert_eq!(back.inside_scale, vec![1.0, 1.0, 1.0, 0.125]);

        // Version 14 ends with its image indexes: three of them, two bytes of padding, no inside,
        // no layout, no look
        let mut v14 = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        v14.truncate(v14.len() - 4 - 4 - 4 - 4 - 4 - 4 - 2 - 4 - 4 - 4);
        v14[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_INSIDES.to_le_bytes());
        assert_eq!(decode_chunk(&v14).unwrap().bricks, two());

        // An inside on a brick that is not a card, or of a scale out of range
        let mut wrong = bricks.clone();
        wrong.inside[0] = 3;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12]).is_err());
        wrong = bricks;
        wrong.inside_scale[3] = 1.0 / 512.0;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12]).is_err());
    }

    #[test]
    fn keeps_a_frames_layout_and_reads_version_15_with_none() {
        use crate::layout::{DEFAULT_LAYOUT, LAYOUT_GRID, Layout, pack_layout};

        let grid = pack_layout(Layout {
            mode: LAYOUT_GRID,
            gap: 2,
            padding: 1,
            columns: 12,
            children: 3,
            direction: 0,
            free: false,
        });
        let mut bricks = two();
        bricks.push(&Brick {
            x: 900.0,
            y: 600.0,
            width: 800.0,
            height: 600.0,
            shape: SHAPE_FRAME,
            order: 9,
            layout: grid,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: 100.0,
            y: 600.0,
            width: 300.0,
            height: 200.0,
            shape: SHAPE_FRAME,
            order: 10,
            layout: pack_layout(DEFAULT_LAYOUT),
            ..Brick::default()
        });
        let bytes = encode_chunk(0, 0, &bricks, &[11, 3, 10, 12, 13]).unwrap();
        let back = decode_chunk(&bytes).unwrap().bricks;
        assert_eq!(
            back.layout,
            vec![0, 0, 0, grid, pack_layout(DEFAULT_LAYOUT)]
        );
        assert_eq!(back.inside, vec![0, 0, 0, 0, 0]);
        assert_eq!(back, bricks);

        // Version 15 ends with its insides: no layout, no look
        let mut v15 = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        v15.truncate(v15.len() - 32);
        v15[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_LAYOUTS.to_le_bytes());
        assert_eq!(decode_chunk(&v15).unwrap().bricks, two());

        // A layout on a brick that is not a frame, or out of its ranges
        let mut wrong = bricks.clone();
        wrong.layout[0] = grid;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12, 13]).is_err());
        wrong = bricks;
        wrong.layout[3] = 1 | (5 << 2);
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12, 13]).is_err());
    }

    #[test]
    fn keeps_a_bricks_look_and_reads_version_16_with_none() {
        use crate::look::{CORNERS_PILL, Look, pack_look};

        let pill = pack_look(Look {
            corners: CORNERS_PILL,
            slant: 2,
            points: 3,
            opacity: 0,
        });
        let seen = pack_look(Look {
            corners: 0,
            slant: 0,
            points: 0,
            opacity: 2,
        });
        let mut bricks = two();
        // The ellipse seen through
        bricks.look[0] = seen;
        bricks.push(&Brick {
            x: 900.0,
            y: 600.0,
            width: 8.0,
            height: 8.0,
            order: 9,
            look: pill,
            ..Brick::default()
        });
        let bytes = encode_chunk(0, 0, &bricks, &[11, 3, 10, 12]).unwrap();
        assert_eq!(bytes.len() % 4, 0);
        let back = decode_chunk(&bytes).unwrap().bricks;
        assert_eq!(back.look, vec![seen, 0, 0, pill]);
        assert_eq!(back, bricks);

        // One look: its six bytes padded by two
        let mut one = two();
        one.look[0] = seen;
        let plain = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let odd = encode_chunk(0, 0, &one, &[11, 3, 10]).unwrap();
        assert_eq!(odd.len() - plain.len(), 8);
        assert_eq!(decode_chunk(&odd).unwrap().bricks, one);

        // Version 16 ends with its layouts
        let mut v16 = plain;
        v16.truncate(v16.len() - 28);
        v16[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_LOOKS.to_le_bytes());
        assert_eq!(decode_chunk(&v16).unwrap().bricks, two());

        // A look a shape cannot have, or out of its ranges
        let mut wrong = bricks.clone();
        wrong.look[0] = pill;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12]).is_err());
        wrong = bricks;
        wrong.look[3] = 5 << 2;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10, 12]).is_err());
    }

    #[test]
    fn keeps_a_board_colour_and_reads_version_17_with_none() {
        let mut painted = two();
        painted.fill[0] = 8;
        painted.color[1] = MAX_PAINT;
        painted.locked[1] = 1;
        let plain = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let bytes = encode_chunk(0, 0, &painted, &[11, 3, 10]).unwrap();
        // Two paints: their indexes and their two bytes each, a multiple of 4
        assert_eq!(bytes.len() - plain.len(), 2 * 4 + 2 * 2);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, painted);

        // One paint: its six bytes padded by two
        let mut one = two();
        one.color[0] = 200;
        let odd = encode_chunk(0, 0, &one, &[11, 3, 10]).unwrap();
        assert_eq!(odd.len() - plain.len(), 8);
        assert_eq!(decode_chunk(&odd).unwrap().bricks, one);

        // Version 19 ends with its paints: no free size, no extras, no border's colour
        let mut v19 = plain.clone();
        v19.truncate(v19.len() - 20);
        v19[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_SIZES.to_le_bytes());
        assert_eq!(decode_chunk(&v19).unwrap().bricks, two());

        // A border of its own width: 6 bytes more and padding (docs/specs/free-values.md); one that
        // is a preset's, or on a brick of no border, is no width of its own
        let mut wide = two();
        (wide.border[0], wide.border_width[0]) = crate::brick::border_of_width(4);
        let sized = encode_chunk(0, 0, &wide, &[11, 3, 10]).unwrap();
        assert_eq!(sized.len() - plain.len(), 8);
        assert_eq!(decode_chunk(&sized).unwrap().bricks, wide);
        let mut preset = two();
        preset.border[0] = 1;
        preset.border_width[0] = 3;
        assert!(encode_chunk(0, 0, &preset, &[11, 3, 10]).is_err());
        preset.border[0] = 0;
        preset.border_width[0] = 4;
        assert!(encode_chunk(0, 0, &preset, &[11, 3, 10]).is_err());

        // Version 17 ends with its looks
        let mut v17 = plain;
        v17.truncate(v17.len() - 24);
        v17[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_PAINTS.to_le_bytes());
        assert_eq!(decode_chunk(&v17).unwrap().bricks, two());

        // 255 is the page's preview, never stored
        let mut wrong = two();
        wrong.fill[0] = 255;
        assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10]).is_err());
    }

    #[test]
    fn keeps_a_borders_own_colour_and_reads_version_21_with_none() {
        let plain = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let mut outlined = two();
        // Ink is a colour as another, not the absence of one
        outlined.stroke_color[0] = Some(0);
        let bytes = encode_chunk(0, 0, &outlined, &[11, 3, 10]).unwrap();
        // An index and a colour, then three bytes to a multiple of 4
        assert_eq!(bytes.len() - plain.len(), 8);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, outlined);

        // Version 21 ends with its extras
        let mut v21 = plain;
        v21.truncate(v21.len() - 12);
        v21[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_STROKE_COLORS.to_le_bytes());
        assert_eq!(decode_chunk(&v21).unwrap().bricks, two());

        // 255 is the page's preview; a free text and a stroke have one colour
        for (brick, color) in [(0, 255), (1, 3), (2, 3)] {
            let mut wrong = two();
            wrong.stroke_color[brick] = Some(color);
            assert!(encode_chunk(0, 0, &wrong, &[11, 3, 10]).is_err());
        }
    }

    #[test]
    fn keeps_a_large_brick_and_reads_version_22_with_none() {
        let plain = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let mut large = two();
        (large.width[0], large.height[0]) = (32_000.0, 1.0);
        let bytes = encode_chunk(0, 0, &large, &[11, 3, 10]).unwrap();
        assert_eq!(bytes.len() - plain.len(), 12);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, large);

        // Version 22 ends with its borders' colours
        let mut v22 = plain;
        v22.truncate(v22.len() - 8);
        v22[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_LARGE.to_le_bytes());
        assert_eq!(decode_chunk(&v22).unwrap().bricks, two());

        large.width[0] = 32_001.0;
        assert!(encode_chunk(0, 0, &large, &[11, 3, 10]).is_err());
    }

    #[test]
    fn keeps_a_child_and_reads_version_23_with_none() {
        let plain = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        let mut held = two();
        (held.parent[1], held.absolute[1]) = (u32::MAX, 1);
        // A frame that clips, in no frame itself (step 3)
        held.clip[0] = 1;
        let bytes = encode_chunk(0, 0, &held, &[11, 3, 10]).unwrap();
        // Two indexes, two ids and two flags, then two bytes to a multiple of 4
        assert_eq!(bytes.len() - plain.len(), 20);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, held);

        // Settings past the packed layout (step 4), of a child and of a brick of the board
        held.layout_more[1] = "align:2".into();
        held.layout_more[2] = "wrap:1 gap:600".into();
        let bytes = encode_chunk(0, 0, &held, &[11, 3, 10]).unwrap();
        assert_eq!(bytes.len() % 4, 0);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, held);
        assert!(decode_chunk(&bytes[..bytes.len() - 4]).is_err());

        // A hidden brick, one given a name, and both beside the settings
        // (docs/specs/layers-and-modes.md)
        held.hidden[1] = 1;
        held.name[1] = "Étape 1".into();
        held.name[0] = "Écran".into();
        // A look that says more, beside them and alone (docs/specs/inspector-looks.md)
        held.style_more[1] = "fills:c,12,50 corners:8,8,0,0".into();
        held.style_more[2] = "opacity:40".into();
        let bytes = encode_chunk(0, 0, &held, &[11, 3, 10]).unwrap();
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, held);
        let mut hidden = two();
        hidden.hidden[0] = 1;
        let bytes = encode_chunk(0, 0, &hidden, &[11, 3, 10]).unwrap();
        // An index, an id and a flag, then three bytes to a multiple of 4
        assert_eq!(bytes.len() - plain.len(), 12);
        assert_eq!(decode_chunk(&bytes).unwrap().bricks, hidden);

        // Version 23 ends with its large bricks
        let mut v23 = plain;
        v23.truncate(v23.len() - 4);
        v23[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_PARENTS.to_le_bytes());
        assert_eq!(decode_chunk(&v23).unwrap().bricks, two());
    }

    #[test]
    fn reads_the_paints_as_the_whole_chunk_does() {
        // Every list between the columns and the looks' settings with something in it, of sizes that
        // need padding, so a list misplaced would be read wrong
        let mut bricks = two();
        (bricks.fill[0], bricks.color[0]) = (12, 254);
        bricks.stroke_color[0] = Some(9);
        bricks.border_width[0] = 5;
        bricks.font[1] = 1;
        bricks.width[0] = 32_000.0;
        (bricks.parent[1], bricks.hidden[2]) = (7, 1);
        bricks.layout_more[1] = "align:2".into();
        bricks.name[1] = "Étape 1".into();
        bricks.style_more[1] = "fills:c,12,50 corners:8,8,0,0".into();
        bricks.style_more[2] = "opacity:40".into();
        bricks.push(&Brick {
            x: 9.0,
            y: 9.0,
            width: 80.0,
            height: 80.0,
            shape: SHAPE_IMAGE,
            image: "ab".repeat(32),
            order: 8,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: 9.0,
            y: 9.0,
            width: 80.0,
            height: 80.0,
            shape: SHAPE_CARD,
            inside: 4,
            fill: 3,
            order: 10,
            ..Brick::default()
        });
        let bytes = encode_chunk(0, 0, &bricks, &[11, 3, 10, 12, 13]).unwrap();
        let whole = decode_chunk(&bytes).unwrap();
        let paints = chunk_paints(&bytes).unwrap();
        assert_eq!(paints.ids, whole.ids);
        assert_eq!(paints.fill, whole.bricks.fill);
        assert_eq!(paints.color, whole.bricks.color);
        assert_eq!(paints.stroke_color, whole.bricks.stroke_color);
        assert_eq!(paints.shape, whole.bricks.shape);
        assert_eq!(
            paints.styles,
            [
                (1, whole.bricks.style_more[1].clone()),
                (2, whole.bricks.style_more[2].clone())
            ]
        );

        // Cut anywhere, refused rather than read past its end
        for length in 0..bytes.len() - 4 {
            let _ = chunk_paints(&bytes[..length]);
        }

        assert!(chunk_paints(&bytes[..40]).is_err());

        // A version before is read whole
        let mut v23 = encode_chunk(0, 0, &two(), &[11, 3, 10]).unwrap();
        v23.truncate(v23.len() - 4);
        v23[4..8].copy_from_slice(&CHUNK_VERSION_BEFORE_PARENTS.to_le_bytes());
        assert_eq!(chunk_paints(&v23).unwrap().color, two().color);
    }

    #[test]
    fn keeps_a_brick_of_an_inside_past_2_30_to_the_step() {
        let (x, y) = crate::brick::inside_origin(5_000);
        let (cx, cy) = chunk_of(x, y);
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: x + 0.03125,
            y: y + 1.5,
            width: 40.0,
            height: 40.0,
            ..Brick::default()
        });
        let back = decode_chunk(&encode_chunk(cx, cy, &bricks, &[1]).unwrap())
            .unwrap()
            .bricks;
        assert_eq!((back.x[0], back.y[0]), (x + 0.03125, y + 1.5));
    }

    #[test]
    fn places_negative_chunks() {
        assert_eq!(chunk_of(-1.0, 32768.0), (-1, 1));
    }
}
