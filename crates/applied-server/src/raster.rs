// The raster tiles' pixels (docs/specs/board-tiles.md, Geometry), as apps/api's board.raster.ts
// painted them: a tile of level 0 painted from bricks, a tile of level z + 1 reduced from its four
// children. 256 × 256 RGBA pixels, not premultiplied; None for a tile with nothing on it. An
// ellipse (docs/specs/ellipse.md) paints the pixels whose centre lies inside it, and so does a
// diamond (docs/specs/diamond-and-colours.md). A free text (docs/specs/free-text.md) has no fill:
// it paints its box in the Grey fill, the bar a far text is, whatever its colour. A frame
// (docs/specs/frames.md) is painted under every other brick, its title a Grey bar above it. A
// stroke (docs/specs/pencil.md) paints its line in its colour, a pixel wide at least; a
// highlighter's, a tint of it. A turned brick (docs/specs/rotation.md) paints the pixels whose
// centre, turned back about the brick's centre, lies in its shape; a turned stroke, its points
// turned about its box's centre. A rectangle with corners, a slant or points
// (docs/specs/shape-settings.md) paints the pixels whose centre lies in its outline (look.rs), and
// a shape with a fill opacity blends its fill at it over what is under it. A rich free text
// (docs/specs/rich-text.md) paints a bar a line instead of its box, a title's thicker, a divider's
// thin and across it; a rich frame's title is the bar of its line, its markers not counted. A box
// filled with a picture (docs/specs/shadow-and-image-fill.md) paints the picture's average colour in
// its outline; a shadow is left out, less than a pixel wide at a tile's scale. A brick in a frame that
// clips (docs/specs/layouts-without-limits.md, step 3) paints the pixels whose centre lies within
// its clips (clips.rs) alone, at the opacity the frames it is in give it. What a look says past its
// columns (docs/specs/inspector-looks.md) is read through looks.rs: several fills, gradients among
// them, as their average colour, its corners one by one, its flip and its whole opacity.

use applied_contracts::brick::{
    ALIGN_LEFT, ALIGN_RIGHT, BRICK_FILLS, Bricks, FRAME_TITLE_GAP, Paints, SHAPE_DIAMOND,
    SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE, SHAPE_TEXT, angle_of,
    has_image_fill, text_units, turned_box,
};
use applied_contracts::chunk::CELL_SIZE;
use applied_contracts::look::{LookBox, opacity_of};
use applied_contracts::numbers::js_round;
use applied_contracts::rich_text::{
    LINE_BULLET, LINE_DIVIDER, LINE_DONE, LINE_TITLE, LINE_TODO, parse_lines, untoned,
};

use crate::clips::{ClipBox, fade_of, shown};
use crate::lettering::{FREE_TEXT_PADDING, RULE_WIDTH, rich_line_size};
use crate::looks::{Body, Fills, style_of};
use applied_contracts::stroke::{STROKE_HIGHLIGHTER, stroke_points};

/// The side of a tile, in pixels.
pub const TILE_PX: usize = 256;

// Board units a pixel of level 0 covers
const UNITS_PER_PX: f64 = CELL_SIZE / TILE_PX as f64;

const CHANNELS: usize = 4;

// A character's width, roughly, in font sizes: a title's bar is as wide as its text about is
const CHARACTER_WIDTH: f64 = 0.55;

// A free text's bar: the Grey fill, already in every preview's palette, so a tile patched later
// finds it there
pub(crate) const TEXT_BAR: u32 = BRICK_FILLS[1];

/// A tile's pixels: TILE_PX × TILE_PX × RGBA.
pub type TilePixels = Vec<u8>;

/// paint_tile
///
/// Args:    bricks: in drawing order, those off the tile clipped (a frame's text kept, the others'
///          left empty); clips: each one's (clips.rs), or none when nothing is clipped; origin_x,
///          origin_y: the board point at the tile's top-left corner
/// Returns: the tile of level 0 there, or None when no brick touches it: each brick's fill over
/// the whole pixels between its rounded edges, one at least, opaque, a later brick over an earlier;
/// for an ellipse or a diamond, those of them whose centre lies in the shape inscribed in these
/// edges; a frame has its title's bar above it (docs/specs/frames.md)
pub fn paint_tile(
    bricks: &Bricks,
    clips: &[&[ClipBox]],
    paints: &Paints,
    origin_x: f64,
    origin_y: f64,
) -> Option<TilePixels> {
    let mut pixels: Option<TilePixels> = None;

    for i in 0..bricks.len() {
        let shape = bricks.shape.get(i).copied().unwrap_or(0);

        let x = (bricks.x[i] - origin_x) / UNITS_PER_PX;
        let y = (bricks.y[i] - origin_y) / UNITS_PER_PX;
        let width = f64::from(bricks.width[i]) / UNITS_PER_PX;
        let height = f64::from(bricks.height[i]) / UNITS_PER_PX;
        let angle = angle_of(bricks.angle.get(i).copied().unwrap_or(0));
        // Its clips in the tile's pixels
        let clips: Vec<ClipBox> = clips.get(i).map_or_else(Vec::new, |clips| {
            clips
                .iter()
                .map(|clip| clip.on((origin_x, origin_y), 1.0 / UNITS_PER_PX))
                .collect()
        });

        let style = style_of(bricks, i);
        // The whole object's opacity: its own and the frames' it is in
        let whole = fade_of(&clips) * f64::from(style.opacity.unwrap_or(100)) / 100.0;

        if shape == SHAPE_STROKE {
            let points = bricks.points.get(i).map_or(&[][..], Vec::as_slice);
            let place = (x, y, width, height, angle);
            let ink = Fill::opaque(paints.color(bricks.color[i]) >> 8).within(&clips);

            if whole >= 1.0 {
                paint_stroke(&mut pixels, place, points, ink);
            } else {
                // Its line crosses itself: painted whole, then laid at its opacity
                let mut line = None;
                paint_stroke(&mut line, place, points, ink);
                lay(&mut pixels, line, whole);
            }

            continue;
        }

        // A picture as its average colour (docs/specs/images.md); an icon as a light square
        // of its colour (docs/specs/icon-library.md), a logo or a cloud icon in Ink, drawn
        // in its own colours, as a light grey one (docs/specs/icon-sets.md)
        let color = if shape == SHAPE_TEXT {
            TEXT_BAR
        } else if shape == SHAPE_IMAGE {
            bricks.image_average.get(i).copied().unwrap_or(0xff_ffff)
        } else if shape == SHAPE_ICON
            && bricks.color[i] == 0
            && is_own_coloured_icon(bricks.text.get(i).map_or("", String::as_str))
        {
            OWN_COLOURED_ICON
        } else if shape == SHAPE_ICON {
            tint(paints.color(bricks.color[i]) >> 8, ICON_TINT)
        } else if is_pictured(bricks, i) {
            bricks.image_average.get(i).copied().unwrap_or(0xff_ffff)
        } else {
            // The preview paints a fill opaque: its opacity is the look's
            // (docs/specs/free-values.md)
            paints.fill(bricks.fill[i]) >> 8
        };
        // A rectangle's outline, in board units from the tile's origin, and the fill's opacity
        // (docs/specs/shape-settings.md)
        let look = bricks.look.get(i).copied().unwrap_or(0);
        let (wide, tall) = (f64::from(bricks.width[i]), f64::from(bricks.height[i]));
        let drawn = Body::of(
            shape,
            look,
            &style,
            LookBox {
                x: bricks.x[i] - origin_x,
                y: bricks.y[i] - origin_y,
                width: wide,
                height: tall,
            },
        );
        let (color, opacity) = Fills::of(bricks, i, &style, paints)
            .map_or((color, opacity_of(look)), |fills| fills.average(wide, tall));
        let fill = Fill {
            color,
            opacity: opacity * whole,
            clips: &clips,
        };

        // A rich free text, upright, as its lines' bars
        let bars = (shape == SHAPE_TEXT && angle == 0.0 && is_rich(bricks, i))
            .then(|| rich_bars(bricks, i));

        if let Some(bars) = bars {
            for (dx, dy, bar_width, bar_height) in bars {
                let place = (
                    x + dx / UNITS_PER_PX,
                    y + dy / UNITS_PER_PX,
                    bar_width / UNITS_PER_PX,
                    bar_height / UNITS_PER_PX,
                );
                paint_shape(&mut pixels, place, fill, SHAPE_FRAME, None);
            }
        } else if angle == 0.0 {
            paint_shape(
                &mut pixels,
                (x, y, width, height),
                fill,
                shape,
                drawn.as_ref(),
            );
        } else {
            paint_turned(
                &mut pixels,
                (x, y, width, height, angle),
                fill,
                shape,
                drawn.as_ref(),
            );
        }

        if let Some((dx, dy, bar_width, bar_height)) = (shape == SHAPE_FRAME)
            .then(|| title_bar(bricks, i))
            .flatten()
        {
            let place = (
                x + dx / UNITS_PER_PX,
                y + dy / UNITS_PER_PX,
                bar_width / UNITS_PER_PX,
                bar_height / UNITS_PER_PX,
            );
            paint_shape(
                &mut pixels,
                place,
                Fill {
                    opacity: whole,
                    ..Fill::opaque(TEXT_BAR).within(&clips)
                },
                SHAPE_FRAME,
                None,
            );
        }
    }

    pixels
}

/// is_pictured
///
/// Args:    bricks: bricks, i: one of them
/// Returns: whether it is a box filled with a picture (docs/specs/shadow-and-image-fill.md), painted
///          in the picture's average colour; not a picture itself, whose shape says it
pub fn is_pictured(bricks: &Bricks, i: usize) -> bool {
    has_image_fill(bricks.shape[i]) && bricks.image.get(i).is_some_and(|hash| !hash.is_empty())
}

// The bar a frame's title paints above it, from the frame's top-left corner, in board units: as
// high as a line of its size, ending FRAME_TITLE_GAP above the frame, as wide as its characters
// roughly are and no wider than the frame; none for an empty title
pub(crate) fn title_bar(bricks: &Bricks, i: usize) -> Option<(f64, f64, f64, f64)> {
    if is_rich(bricks, i) {
        return rich_title_bar(bricks, i);
    }

    let characters = bricks.text.get(i).map_or(0, |text| text.chars().count());

    if characters == 0 {
        return None;
    }

    let size = text_units(bricks.text_code(i));
    let line = size * 20.0 / 14.0;
    let width = (characters as f64 * size * CHARACTER_WIDTH).min(f64::from(bricks.width[i]));

    Some((0.0, -FRAME_TITLE_GAP - line, width, line))
}

// Whether a brick's text is rich (docs/specs/rich-text.md)
pub(crate) fn is_rich(bricks: &Bricks, i: usize) -> bool {
    bricks.rich.get(i).is_some_and(|&rich| rich != 0)
}

// A rich frame's title bar: its line's, its markers not counted, as high as a line of its kind
// (a title's one size up); a divider's a thin bar as wide as the frame; none for an empty line
fn rich_title_bar(bricks: &Bricks, i: usize) -> Option<(f64, f64, f64, f64)> {
    let lines = parse_lines(bricks.text.get(i).map_or("", String::as_str));
    let line = &lines[0];
    // One line, which takes no line height of its own (docs/specs/typography.md)
    let (size, line_height) = rich_line_size(line.kind, bricks.text_code(i), 0);
    let frame = f64::from(bricks.width[i]);

    if line.kind == LINE_DIVIDER {
        return Some((0.0, -FRAME_TITLE_GAP - RULE_WIDTH, frame, RULE_WIDTH));
    }

    if line.text.is_empty() {
        return None;
    }

    let characters = untoned(&line.text).chars().count() + bullet_characters(line.kind);
    let width = (characters as f64 * size * CHARACTER_WIDTH).min(frame);

    Some((0.0, -FRAME_TITLE_GAP - line_height, width, line_height))
}

// The characters a bullet's "• " adds before its text, or a checkbox's square
fn bullet_characters(kind: u8) -> usize {
    match kind {
        LINE_BULLET => 2,
        LINE_TODO | LINE_DONE => 3,
        _ => 0,
    }
}

/// rich_bars
///
/// Args:    bricks: with a rich free text at i (docs/specs/rich-text.md)
/// Returns: the bars its lines are drawn as when too far to read, from its top-left corner in
///          board units (dx, dy, width, height): each line's rows as high as its font size in the
///          middle of its line height (a title's one size up, so thicker), as wide as its
///          characters roughly are (the markers not counted) and no wider than the room, aligned as
///          the brick (a title centred); a divider a bar RULE_WIDTH thick across the room; the
///          lines centred on the box as a whole, an empty line a gap
pub(crate) fn rich_bars(bricks: &Bricks, i: usize) -> Vec<(f64, f64, f64, f64)> {
    let lines = parse_lines(bricks.text.get(i).map_or("", String::as_str));
    let (width, height) = (f64::from(bricks.width[i]), f64::from(bricks.height[i]));
    let padding = FREE_TEXT_PADDING;
    let room = (width - 2.0 * padding).max(0.0);
    let align = bricks.align.get(i).copied().unwrap_or(0);
    let mut placed = Vec::new();
    let mut top = 0.0;

    for line in &lines {
        let (size, line_height) =
            rich_line_size(line.kind, bricks.text_code(i), bricks.line_height[i]);

        if line.kind == LINE_DIVIDER {
            placed.push((
                padding,
                top + (line_height - RULE_WIDTH) / 2.0,
                room,
                RULE_WIDTH,
            ));
            top += line_height;
            continue;
        }

        let characters = untoned(&line.text).chars().count() + bullet_characters(line.kind);
        let wide = characters as f64 * size * CHARACTER_WIDTH;
        let rows = if room > 0.0 {
            (wide / room).ceil().max(1.0)
        } else {
            1.0
        };

        if !line.text.is_empty() {
            let bar = wide.min(room);
            let dx = match if line.kind == LINE_TITLE { 0 } else { align } {
                ALIGN_LEFT => padding,
                ALIGN_RIGHT => width - padding - bar,
                _ => (width - bar) / 2.0,
            };
            placed.push((
                dx,
                top + (line_height - size) / 2.0,
                bar,
                (rows - 1.0) * line_height + size,
            ));
        }

        top += rows * line_height;
    }

    // The lines centred on the box, those past its bottom left out
    let shift = (height - top) / 2.0;

    placed
        .into_iter()
        .map(|(dx, dy, bar_width, bar_height)| (dx, dy + shift, bar_width, bar_height))
        .filter(|&(_, dy, _, bar_height)| dy >= 0.0 && dy + bar_height <= height + 0.001)
        .collect()
}

// An icon's share of its colour, over white: the square it is painted as
pub(crate) const ICON_TINT: f64 = 0.3;

// The light grey a logo or a cloud icon in Ink is painted as: its own colours, unknown here
pub(crate) const OWN_COLOURED_ICON: u32 = 0xe2_e4_e8;

// The prefixes of the icons drawn in their own colours in Ink (the front's icon-set.ts)
const OWN_COLOURED_PREFIXES: [&str; 5] = ["logo-", "aws-", "azure-", "gcp-", "k8s-"];

// Whether an icon's name is a logo's or a cloud icon's, drawn in its own colours in Ink
pub(crate) fn is_own_coloured_icon(name: &str) -> bool {
    OWN_COLOURED_PREFIXES
        .iter()
        .any(|prefix| name.starts_with(prefix))
}

// A highlighter's share of its colour, over white: the tint it paints
pub(crate) const HIGHLIGHTER_TINT: f64 = 0.35;

// A stroke's line, in tile pixels (place: its box and angle): each segment between two points stamped every
// half pixel with a square as wide as the line (a pixel at least), in its colour or, for a
// highlighter, a tint of it
fn paint_stroke(
    pixels: &mut Option<TilePixels>,
    place: (f64, f64, f64, f64, f64),
    bytes: &[u8],
    ink: Fill,
) {
    let (x, y, width, height, angle) = place;
    let tile = TILE_PX as f64;
    let (points, line) = stroke_points(bytes);
    let half = (line / UNITS_PER_PX).max(1.0) / 2.0;
    let (left, top, right, bottom) = turned_box(x, y, width, height, angle);

    // A stroke wholly off the tile paints nothing, and allocates no pixel
    if right + half < 0.0 || bottom + half < 0.0 || left - half > tile || top - half > tile {
        return;
    }

    let ink = if bytes.get(2) == Some(&STROKE_HIGHLIGHTER) {
        Fill {
            color: tint(ink.color, HIGHLIGHTER_TINT),
            ..ink
        }
    } else {
        ink
    };
    // A point in its box, turned about the box's centre (clockwise on the screen)
    let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
    let (center_x, center_y) = (x + width / 2.0, y + height / 2.0);
    let at = |point: &(f64, f64)| {
        let (dx, dy) = ((point.0 - 0.5) * width, (point.1 - 0.5) * height);
        (
            center_x + dx * cos - dy * sin,
            center_y + dx * sin + dy * cos,
        )
    };
    let mut previous = points.first().map(at);

    for point in &points {
        let (to_x, to_y) = at(point);
        let (from_x, from_y) = previous.unwrap_or((to_x, to_y));
        let steps = ((to_x - from_x).hypot(to_y - from_y) * 2.0).ceil().max(1.0);

        for step in 0..=steps as usize {
            let share = step as f64 / steps;
            let (cx, cy) = (
                from_x + (to_x - from_x) * share,
                from_y + (to_y - from_y) * share,
            );
            paint_shape(
                pixels,
                (cx - half, cy - half, half * 2.0, half * 2.0),
                ink,
                SHAPE_STROKE,
                None,
            );
        }

        previous = Some((to_x, to_y));
    }
}

// A colour mixed with white, `share` of it kept
pub(crate) fn tint(color: u32, share: f64) -> u32 {
    let channel = |shift: u32| {
        let value = f64::from((color >> shift) & 0xff);
        (js_round(255.0 - (255.0 - value) * share) as u32) << shift
    };

    channel(16) | channel(8) | channel(0)
}

// A shape's fill as a tile paints it: its colour (0xRRGGBB), its opacity, 1 for an opaque one
// (docs/specs/shape-settings.md), and the clips it is seen through, in the tile's pixels (clips.rs)
#[derive(Clone, Copy)]
pub(crate) struct Fill<'a> {
    pub(crate) color: u32,
    pub(crate) opacity: f64,
    pub(crate) clips: &'a [ClipBox],
}

impl<'a> Fill<'a> {
    pub(crate) fn opaque(color: u32) -> Self {
        Self {
            color,
            opacity: 1.0,
            clips: &[],
        }
    }

    // The same, seen through these clips alone
    fn within(self, clips: &'a [ClipBox]) -> Self {
        Self { clips, ..self }
    }
}

// A pixel painted with a fill: set when it is opaque, else blended over what the pixel holds (the
// "over" of two colours not premultiplied), so what lies under a see-through fill shows
pub(crate) fn put_pixel(pixel: &mut [u8], fill: Fill) {
    let rgba = [
        (fill.color >> 16) as u8,
        (fill.color >> 8) as u8,
        fill.color as u8,
        255,
    ];

    if fill.opacity >= 1.0 {
        pixel.copy_from_slice(&rgba);
        return;
    }

    if fill.opacity <= 0.0 {
        return;
    }

    let under = f64::from(pixel[3]) / 255.0;
    let alpha = fill.opacity + under * (1.0 - fill.opacity);

    for c in 0..3 {
        pixel[c] = js_round(
            (f64::from(rgba[c]) * fill.opacity
                + f64::from(pixel[c]) * under * (1.0 - fill.opacity))
                / alpha,
        ) as u8;
    }

    pixel[3] = js_round(alpha * 255.0) as u8;
}

// Whether a pixel's centre, in tile pixels, lies in a rectangle's outline given in board units
// from the tile's origin; every pixel does for a brick with none
fn in_outline(drawn: Option<&Body>, x: f64, y: f64) -> bool {
    drawn.is_none_or(|shape| shape.distance(x * UNITS_PER_PX, y * UNITS_PER_PX) <= 0.0)
}

// What was painted apart laid over a tile at an opacity
fn lay(pixels: &mut Option<TilePixels>, over: Option<TilePixels>, opacity: f64) {
    let Some(over) = over else {
        return;
    };
    let pixels = pixels.get_or_insert_with(|| vec![0; TILE_PX * TILE_PX * CHANNELS]);

    for (pixel, top) in pixels
        .as_chunks_mut::<CHANNELS>()
        .0
        .iter_mut()
        .zip(over.as_chunks::<CHANNELS>().0)
        .filter(|(_, top)| top[3] != 0)
    {
        let color = (u32::from(top[0]) << 16) | (u32::from(top[1]) << 8) | u32::from(top[2]);
        put_pixel(
            pixel,
            Fill {
                opacity,
                ..Fill::opaque(color)
            },
        );
    }
}

// One shape's pixels, in tile pixels (place: x, y, width, height), with the fill given: the whole
// pixels between its rounded edges, one at least; for an ellipse or a diamond, those whose centre
// lies in the shape inscribed in these edges; for a rectangle with an outline (drawn, in board
// units from the tile's origin), those whose centre lies in it, when it spans two pixels at least
fn paint_shape(
    pixels: &mut Option<TilePixels>,
    place: (f64, f64, f64, f64),
    fill: Fill,
    shape: u8,
    drawn: Option<&Body>,
) {
    let tile = TILE_PX as f64;
    let (x, y, width, height) = place;
    let left = js_round(x);
    let top = js_round(y);
    let right = js_round(x + width).max(left + 1.0);
    let bottom = js_round(y + height).max(top + 1.0);
    let x0 = left.max(0.0);
    let y0 = top.max(0.0);
    let x1 = right.min(tile);
    let y1 = bottom.min(tile);

    if x0 >= x1 || y0 >= y1 {
        return;
    }

    let pixels = pixels.get_or_insert_with(|| vec![0; TILE_PX * TILE_PX * CHANNELS]);
    // A brick of a pixel or so keeps its pixel, whatever its outline
    let drawn = drawn.filter(|_| right - left >= 2.0 && bottom - top >= 2.0);
    let ellipse = shape == SHAPE_ELLIPSE;
    let diamond = shape == SHAPE_DIAMOND;
    // The shape's centre and half axes, in pixels; its centre pixel is always inside
    let (center_x, center_y) = ((left + right) / 2.0, (top + bottom) / 2.0);
    let (half_x, half_y) = ((right - left) / 2.0, (bottom - top) / 2.0);

    for row in y0 as usize..y1 as usize {
        for column in x0 as usize..x1 as usize {
            if ellipse || diamond {
                let dx = (column as f64 + 0.5 - center_x) / half_x;
                let dy = (row as f64 + 0.5 - center_y) / half_y;
                let outside = if diamond {
                    dx.abs() + dy.abs() > 1.0
                } else {
                    dx * dx + dy * dy > 1.0
                };

                if outside {
                    continue;
                }
            }

            let (px, py) = (column as f64 + 0.5, row as f64 + 0.5);

            if !in_outline(drawn, px, py) || !shown(fill.clips, px, py) {
                continue;
            }

            let at = (row * TILE_PX + column) * CHANNELS;
            put_pixel(&mut pixels[at..at + CHANNELS], fill);
        }
    }
}

// One turned shape's pixels, in tile pixels (place: x, y, width, height of the shape unturned, and
// its angle in turns), in the colour given: those of the box holding it turned whose centre,
// turned back about the shape's centre, lies inside the rectangle, the ellipse or the diamond its
// edges make (docs/specs/rotation.md), or a rectangle's outline (drawn, in board units from the
// tile's origin)
fn paint_turned(
    pixels: &mut Option<TilePixels>,
    place: (f64, f64, f64, f64, f64),
    fill: Fill,
    shape: u8,
    drawn: Option<&Body>,
) {
    let tile = TILE_PX as f64;
    let (x, y, width, height, angle) = place;
    let (left, top, right, bottom) = turned_box(x, y, width, height, angle);
    let x0 = js_round(left).max(0.0);
    let y0 = js_round(top).max(0.0);
    let x1 = js_round(right).min(tile);
    let y1 = js_round(bottom).min(tile);

    if x0 >= x1 || y0 >= y1 {
        return;
    }

    let ellipse = shape == SHAPE_ELLIPSE;
    let diamond = shape == SHAPE_DIAMOND;
    let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
    let (center_x, center_y) = (x + width / 2.0, y + height / 2.0);
    // Half a pixel at least, so a thin shape still paints its line
    let (half_x, half_y) = ((width / 2.0).max(0.5), (height / 2.0).max(0.5));

    for row in y0 as usize..y1 as usize {
        for column in x0 as usize..x1 as usize {
            let (px, py) = (column as f64 + 0.5 - center_x, row as f64 + 0.5 - center_y);
            // The pixel's centre in the shape's own frame: turned back by its angle
            let (ux, uy) = (px * cos + py * sin, py * cos - px * sin);
            let dx = ux / half_x;
            let dy = uy / half_y;
            let outside = if diamond {
                dx.abs() + dy.abs() > 1.0
            } else if ellipse {
                dx * dx + dy * dy > 1.0
            } else {
                dx.abs() > 1.0 || dy.abs() > 1.0 || !in_outline(drawn, center_x + ux, center_y + uy)
            };

            if outside || !shown(fill.clips, column as f64 + 0.5, row as f64 + 0.5) {
                continue;
            }

            let pixels = pixels.get_or_insert_with(|| vec![0; TILE_PX * TILE_PX * CHANNELS]);
            let at = (row * TILE_PX + column) * CHANNELS;
            put_pixel(&mut pixels[at..at + CHANNELS], fill);
        }
    }
}

/// reduce_tiles
///
/// Args:    children: the four tiles of the level below (top-left, top-right, bottom-left,
///          bottom-right), None when empty
/// Returns: their parent, each pixel the mean of the four it covers (the colour weighted by the
/// opacity), or None when all are empty
pub fn reduce_tiles(children: [Option<&TilePixels>; 4]) -> Option<TilePixels> {
    if children.iter().all(Option::is_none) {
        return None;
    }

    let mut parent = vec![0u8; TILE_PX * TILE_PX * CHANNELS];
    let half = TILE_PX / 2;

    for (quarter, child) in children.iter().enumerate() {
        let Some(child) = child else {
            continue;
        };
        let offset_x = (quarter % 2) * half;
        let offset_y = (quarter / 2) * half;

        for row in 0..half {
            for column in 0..half {
                reduce_pixel(
                    child,
                    column * 2,
                    row * 2,
                    &mut parent,
                    offset_x + column,
                    offset_y + row,
                );
            }
        }
    }

    Some(parent)
}

// One parent pixel from the 2 × 2 child pixels whose top-left one is (x, y)
fn reduce_pixel(
    child: &[u8],
    x: usize,
    y: usize,
    parent: &mut [u8],
    parent_x: usize,
    parent_y: usize,
) {
    let top_left = (y * TILE_PX + x) * CHANNELS;
    let bottom_left = top_left + TILE_PX * CHANNELS;
    let a = [
        f64::from(child[top_left + 3]),
        f64::from(child[top_left + CHANNELS + 3]),
        f64::from(child[bottom_left + 3]),
        f64::from(child[bottom_left + CHANNELS + 3]),
    ];
    let alpha = a[0] + a[1] + a[2] + a[3];

    if alpha == 0.0 {
        return;
    }

    let target = (parent_y * TILE_PX + parent_x) * CHANNELS;

    for c in 0..3 {
        let sum = f64::from(child[top_left + c]) * a[0]
            + f64::from(child[top_left + CHANNELS + c]) * a[1]
            + f64::from(child[bottom_left + c]) * a[2]
            + f64::from(child[bottom_left + CHANNELS + c]) * a[3];
        parent[target + c] = js_round(sum / alpha) as u8;
    }

    parent[target + 3] = js_round(alpha / 4.0) as u8;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paints_a_clipped_brick_within_its_clips_alone() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            width: 800.0,
            height: 400.0,
            fill: 1,
            ..Brick::default()
        });
        let clip = ClipBox {
            left: 200.0,
            top: 0.0,
            right: 400.0,
            bottom: 400.0,
            corners: [80.0; 4],
            opacity: 1.0,
        };
        let tile = paint_tile(&bricks, &[&[clip]], &Paints::default(), 0.0, 0.0).unwrap();
        // Every pixel is 8 units wide
        let opaque = |x: usize, y: usize| tile[(y * TILE_PX + x) * CHANNELS + 3] == 255;

        assert!(!opaque(24, 25) && opaque(25, 25) && opaque(49, 25) && !opaque(50, 25));
        // Its corner is the clip's, rounded by 10 pixels
        assert!(!opaque(25, 0) && opaque(37, 0) && opaque(28, 3) && !opaque(26, 1));
    }
    use applied_contracts::brick::Brick;

    #[test]
    fn paints_a_logo_in_ink_grey_and_in_a_colour_as_any_icon() {
        let icon = |text: &str, color: u8| {
            let mut bricks = Bricks::default();
            bricks.push(&Brick {
                x: 0.0,
                y: 0.0,
                width: 80.0,
                height: 80.0,
                shape: SHAPE_ICON,
                color,
                text: text.to_owned(),
                ..Brick::default()
            });
            let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
            [tile[0], tile[1], tile[2]]
        };
        let grey = OWN_COLOURED_ICON.to_be_bytes();
        assert_eq!(icon("logo-postgresql", 0), [grey[1], grey[2], grey[3]]);
        assert_eq!(icon("aws-lambda", 0), [grey[1], grey[2], grey[3]]);
        assert_ne!(icon("database", 0), [grey[1], grey[2], grey[3]]);
        assert_eq!(icon("logo-postgresql", 3), icon("database", 3));
    }

    #[test]
    fn paints_a_brick_and_reduces_it() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 80.0,
            height: 40.0,
            fill: 2,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        assert_eq!(&tile[0..4], &[0xdc, 0xe8, 0xff, 255]);
        assert_eq!(tile[(4 * TILE_PX + 9) * 4 + 3], 255);
        assert_eq!(tile[(5 * TILE_PX + 10) * 4 + 3], 0);
        assert!(paint_tile(&bricks, &[], &Paints::default(), 4096.0, 0.0).is_none());
        let parent = reduce_tiles([Some(&tile), None, None, None]).unwrap();
        assert_eq!(&parent[0..4], &[0xdc, 0xe8, 0xff, 255]);
        assert!(reduce_tiles([None, None, None, None]).is_none());
    }

    #[test]
    fn paints_a_parallelogram_to_its_outline_and_a_fill_seen_through() {
        use applied_contracts::look::{CORNERS_SQUARE, Look, pack_look};

        // 20 × 10 pixels leaning right by 30 % of its height: 3 pixels
        let slanted = pack_look(Look {
            corners: CORNERS_SQUARE,
            slant: 2,
            points: 0,
            opacity: 0,
        });
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 160.0,
            height: 80.0,
            fill: 2,
            look: slanted,
            ..Brick::default()
        });
        let alpha =
            |tile: &TilePixels, column: usize, row: usize| tile[(row * TILE_PX + column) * 4 + 3];
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        // Beside the slant, at the top left and the bottom right: bare; the middle painted
        assert_eq!(alpha(&tile, 0, 0), 0);
        assert_eq!(alpha(&tile, 19, 9), 0);
        assert_eq!(alpha(&tile, 10, 5), 255);
        assert_eq!(alpha(&tile, 19, 0), 255);
        // Turned a whole turn but a step, its outline still cut
        bricks.angle[0] = 1;
        let turned = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        assert_eq!(alpha(&turned, 0, 0), 0);
        assert_eq!(alpha(&turned, 10, 5), 255);

        // A blue ellipse at 50 % over a white rectangle: half of each, opaque; alone, half seen
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 160.0,
            height: 160.0,
            fill: 0,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 160.0,
            height: 160.0,
            fill: 2,
            shape: SHAPE_ELLIPSE,
            look: pack_look(Look {
                corners: 0,
                slant: 0,
                points: 0,
                opacity: 2,
            }),
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        let at = (10 * TILE_PX + 10) * 4;
        assert_eq!(&tile[at..at + 4], &[0xee, 0xf4, 0xff, 255]);
        bricks.x[0] = 4000.0;
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        assert_eq!(&tile[at..at + 4], &[0xdc, 0xe8, 0xff, 128]);
    }

    #[test]
    fn paints_the_fills_average_at_the_objects_opacity_and_a_faded_stroke_once() {
        // Two of the board's own colours, red and blue
        let paints = Paints::new(&[(20, 0xff_00_00_ff), (21, 0x00_00_ff_ff)]);
        let painted = |style: &str, change: fn(&mut Brick)| {
            let mut brick = Brick {
                width: 1024.0,
                height: 1024.0,
                style_more: style.to_owned(),
                ..Brick::default()
            };
            change(&mut brick);
            let mut bricks = Bricks::default();
            bricks.push(&brick);
            let tile = paint_tile(&bricks, &[], &paints, 0.0, 0.0).unwrap();
            move |column: usize, row: usize| {
                let at = (row * TILE_PX + column) * CHANNELS;
                [tile[at], tile[at + 1], tile[at + 2], tile[at + 3]]
            }
        };

        let gradient = painted("fills:l,90,0,20,100,100,21,100 opacity:50", |_| ());
        assert_eq!(gradient(60, 60), [0x80, 0, 0x80, 128]);
        // Its top left corner alone, rounded by half its side, is cut
        let cut = painted("corners:512,0,0,0", |_| ());
        assert!(cut(2, 2)[3] == 0 && cut(125, 2)[3] == 255 && cut(2, 125)[3] == 255);

        let stroke = painted("opacity:50", |brick| {
            brick.shape = SHAPE_STROKE;
            // A corner to the other, then the two others: it crosses itself in its middle
            brick.points = [(0, 0), (255, 255), (255, 0), (0, 255)].iter().fold(
                vec![1, 2, 0, 0],
                |mut bytes, &(x, y)| {
                    bytes.extend([x, x, y, y, 255]);
                    bytes
                },
            );
        });
        assert_eq!(stroke(64, 64)[3], 128);
    }

    #[test]
    fn paints_a_box_filled_with_a_picture_in_its_average_inside_its_outline() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 1024.0,
            height: 1024.0,
            fill: 2,
            shape: SHAPE_ELLIPSE,
            image: "ab".repeat(32),
            image_average: 0x12_34_56,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        let side = (1024.0 / UNITS_PER_PX) as usize;
        let pixel = |column: usize, row: usize| {
            let at = (row * TILE_PX + column) * CHANNELS;
            [tile[at], tile[at + 1], tile[at + 2], tile[at + 3]]
        };
        assert_eq!(pixel(side / 2, side / 2), [0x12, 0x34, 0x56, 255]);
        // The corner of its box, out of the ellipse
        assert_eq!(pixel(0, 0)[3], 0);
    }

    #[test]
    fn paints_a_turned_brick_turned_about_its_centre() {
        // A square of 20 pixels a side, centred on pixel (60, 60), turned an eighth of a turn
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 400.0,
            y: 400.0,
            width: 160.0,
            height: 160.0,
            fill: 2,
            angle: 8_192,
            ..Brick::default()
        });
        let alpha =
            |tile: &TilePixels, column: usize, row: usize| tile[(row * TILE_PX + column) * 4 + 3];
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        // Its corners now point along the axes, 14 pixels from the centre
        assert_eq!(alpha(&tile, 73, 60), 255);
        assert_eq!(alpha(&tile, 60, 47), 255);
        // The square's corner unturned is left bare
        assert_eq!(alpha(&tile, 69, 51), 0);
        // Not turned, the same square paints that corner and not past its side
        bricks.angle[0] = 0;
        let square = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        assert_eq!(alpha(&square, 69, 51), 255);
        assert_eq!(alpha(&square, 73, 60), 0);
    }

    #[test]
    fn paints_an_ellipse_without_its_corners() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 160.0,
            height: 80.0,
            fill: 2,
            shape: SHAPE_ELLIPSE,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        // 20 × 10 pixels: the corner is empty, the centre and the middle of each side painted
        assert_eq!(tile[3], 0);
        assert_eq!(tile[(5 * TILE_PX + 10) * 4 + 3], 255);
        assert_eq!(tile[(5 * TILE_PX) * 4 + 3], 255);
        assert_eq!(tile[10 * 4 + 3], 255);
    }

    #[test]
    fn paints_a_diamond_without_its_corners_or_the_middle_of_its_quarters() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            width: 160.0,
            height: 80.0,
            fill: 2,
            shape: SHAPE_DIAMOND,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        // 20 × 10 pixels: the centre painted, the corner empty, and the point a quarter in from
        // the top-left corner too (inside an ellipse, outside the diamond)
        assert_eq!(tile[(5 * TILE_PX + 10) * 4 + 3], 255);
        assert_eq!(tile[3], 0);
        assert_eq!(tile[(TILE_PX + 3) * 4 + 3], 0);
    }

    #[test]
    fn paints_a_frame_in_its_rank_with_its_title_above() {
        let mut bricks = Bricks::default();
        // A box under the frame, then, after the frame, one over it
        bricks.push(&Brick {
            x: 320.0,
            y: 160.0,
            width: 80.0,
            height: 80.0,
            fill: 2,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: 0.0,
            y: 80.0,
            width: 800.0,
            height: 400.0,
            fill: 3,
            shape: SHAPE_FRAME,
            text: "Services".into(),
            text_size: 3,
            ..Brick::default()
        });
        bricks.push(&Brick {
            x: 80.0,
            y: 160.0,
            width: 80.0,
            height: 80.0,
            fill: 2,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        // The box over it (10..20 × 20..30 pixels) in Blue, the frame around it, and over the other
        // box, in Green
        assert_eq!(&tile[(25 * TILE_PX + 45) * 4..][..3], &[0xdd, 0xf3, 0xe4]);
        assert_eq!(&tile[(25 * TILE_PX + 15) * 4..][..3], &[0xdc, 0xe8, 0xff]);
        assert_eq!(&tile[(40 * TILE_PX + 50) * 4..][..3], &[0xdd, 0xf3, 0xe4]);
        // The title's bar above it, in Grey: 34 units high, 6 above the frame
        assert_eq!(&tile[(6 * TILE_PX + 2) * 4..][..3], &[0xec, 0xee, 0xf1]);
        assert_eq!(tile[(6 * TILE_PX + 90) * 4 + 3], 0);
    }

    #[test]
    fn paints_a_stroke_along_its_points_in_its_colour() {
        let mut bricks = Bricks::default();
        // A diagonal from the box's top-left corner to its bottom-right, in Red, Thick
        bricks.push(&Brick {
            width: 160.0,
            height: 160.0,
            color: 6,
            shape: SHAPE_STROKE,
            points: vec![1, 2, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255],
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).unwrap();
        // 20 × 20 pixels: the diagonal painted, the corner across it left empty
        assert_eq!(
            &tile[(10 * TILE_PX + 10) * 4..][..4],
            &[0xe0, 0x31, 0x31, 255]
        );
        assert_eq!(tile[(19 * TILE_PX) * 4 + 3], 0);
        assert!(paint_tile(&bricks, &[], &Paints::default(), 4096.0, 0.0).is_none());
    }

    #[test]
    fn paints_a_rich_free_text_as_its_lines_bars() {
        use applied_contracts::brick::Brick;

        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            width: 1200.0,
            height: 400.0,
            shape: SHAPE_TEXT,
            text_size: 6,
            align: ALIGN_LEFT,
            text: "# Plan\n---\n- ship".into(),
            rich: 1,
            ..Brick::default()
        });
        let bars = rich_bars(&bricks, 0);
        assert_eq!(bars.len(), 3, "{bars:?}");
        // The title centred and thicker than the bullet's bar, at the left; the divider thin
        // and across the room
        let (title, rule, bullet) = (bars[0], bars[1], bars[2]);
        assert!((title.0 + title.2 / 2.0 - 600.0).abs() < 0.001);
        assert!(title.3 > bullet.3);
        assert_eq!(bullet.0, FREE_TEXT_PADDING);
        assert_eq!(
            (rule.2, rule.3),
            (1200.0 - 2.0 * FREE_TEXT_PADDING, RULE_WIDTH)
        );
        // The lines centred on the box, one after the other
        assert!(title.1 < rule.1 && rule.1 < bullet.1);

        // The bars painted, not the whole box: a pixel between two lines' bars is left empty
        let tile = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).expect("painted");
        let gap = ((rule.1 + RULE_WIDTH + bullet.1) / 2.0 / UNITS_PER_PX) as usize;
        assert_eq!(tile[(gap * TILE_PX + 25) * CHANNELS + 3], 0);
        bricks.rich[0] = 0;
        let plain = paint_tile(&bricks, &[], &Paints::default(), 0.0, 0.0).expect("painted");
        assert_ne!(plain[(gap * TILE_PX + 25) * CHANNELS + 3], 0);
    }
}
