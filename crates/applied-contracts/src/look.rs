// A brick's look (docs/specs/shape-settings.md), as packages/contracts/src/board.look.ts defines it:
// a rectangle's corners, slant and points, and the fill's opacity of the shapes that have a fill. A
// pill, a parallelogram, a hexagon, a dot and a see-through circle come out of the bricks that exist.
// The look is a small number on the brick (0 for today's look); its outline is a pure function of
// the brick's box and that number, written once in each language so the page that draws, hits and
// reaches a shape and the server that paints its pictures (raster.rs, thumbs.rs) agree. This file is
// a step-by-step port of the TypeScript: the same constants and the same order of operations, in
// f64, so the shared fixtures (packages/contracts/fixtures/looks.json) hold both to the same numbers.
//
// The outline is a convex polygon of 4 vertices (a rectangle, slanted or not) or 6 (with points),
// its corners rounded: the shape is every point within the corner radius of the polygon shrunk by
// that radius. Being centrally symmetric, the polygon can always be shrunk by up to its inradius, to
// which the radius is held.
//
// Free values (docs/specs/free-values.md), as board.look.ts packs them: a look whose bit 31 is set
// holds its values themselves: the corners' radius (bits 0–6: 0 to 63 units, 64 a pill), the slant
// (bits 7–13: −40 to 40 % of the height, plus 40), the points (bits 14–19: 0 to 50 %) and the
// fill's transparency (bits 20–26: 0 to 100 %). A look of 9 bits or less is read as before.

use crate::brick::{SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_NOTE, SHAPE_RECTANGLE};

/// The look of every brick before shape settings: default corners, no slant, no points, opaque.
pub const NO_LOOK: u32 = 0;

/// The corners of a rectangle: as today (8 units), square, large (16), a pill (half its height).
pub const CORNERS_DEFAULT: u16 = 0;
pub const CORNERS_SQUARE: u16 = 1;
pub const CORNERS_LARGE: u16 = 2;
pub const CORNERS_PILL: u16 = 3;

/// The corner radius of each corners setting but the pill's, in board units.
pub const CORNER_RADII: [f64; 3] = [8.0, 0.0, 16.0];

/// The slants by index, as a share of the height: the top edge slides right by that much and the
/// bottom edge left (left and right for a negative slant), the brick's box kept.
pub const SLANTS: [f64; 5] = [0.0, 0.15, 0.3, -0.15, -0.3];

/// The points by index, as a share of the height: how deep the left and right ends point.
pub const POINTS: [f64; 4] = [0.0, 0.15, 0.25, 0.5];

/// The fill's opacities by index; the border and the text stay opaque.
pub const OPACITIES: [f64; 4] = [1.0, 0.75, 0.5, 0.25];

/// The least side of a rectangle or an ellipse (docs/specs/shape-settings.md, item 5).
pub const MIN_SHAPE_SIDE: f64 = 8.0;

/// Look
///
/// Usage:  a look's fields, each an index: corners (CORNERS_*), slant (into SLANTS), points (into
/// POINTS) and opacity (into OPACITIES).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Look {
    pub corners: u16,
    pub slant: u16,
    pub points: u16,
    pub opacity: u16,
}

/// The look of every brick before: all four settings at 0.
pub const DEFAULT_LOOK: Look = Look {
    corners: 0,
    slant: 0,
    points: 0,
    opacity: 0,
};

const CORNERS_BITS: u16 = 3;
const SLANT_SHIFT: u16 = 2;
const SLANT_BITS: u16 = 7;
const POINTS_SHIFT: u16 = 5;
const POINTS_BITS: u16 = 3;
const OPACITY_SHIFT: u16 = 7;
const OPACITY_BITS: u16 = 3;

/// The largest packed look of indexes: 9 bits.
pub const MAX_LOOK: u32 = (1 << 9) - 1;

/// The bit marking a look of free values, and the ranges of its values.
pub const FREE_LOOK: u32 = 1 << 31;
pub const MAX_RADIUS: u32 = 63;
pub const PILL_RADIUS: u32 = 64;
pub const MAX_SLANT: i32 = 40;
pub const MAX_POINTS: u32 = 50;

/// A rectangle's figures (docs/specs/more-shapes.md), in a free look's bits 27–30: none (its
/// outline of corners, slant and points), then each figure built so far, 1 to MAX_FIGURE.
pub const FIGURE_SHIFT: u32 = 27;
pub const FIGURE_NONE: u32 = 0;
pub const FIGURE_TRIANGLE: u32 = 1;
pub const FIGURE_STAR: u32 = 2;
pub const FIGURE_CROSS: u32 = 3;
pub const FIGURE_ARROW: u32 = 4;
pub const FIGURE_CALLOUT: u32 = 5;
pub const FIGURE_DOCUMENT: u32 = 6;
pub const FIGURE_CYLINDER: u32 = 7;
pub const FIGURE_CLOUD: u32 = 8;
pub const MAX_FIGURE: u32 = FIGURE_CLOUD;

/// figure_rounds
///
/// Args:    figure: a figure, FIGURE_NONE for none
/// Returns: whether the corners' radius rounds it: not a document, a cylinder or a cloud
/// Purpose: the outline's and the agents' reading, as board.look.ts's figureRounds
pub fn figure_rounds(figure: u32) -> bool {
    figure < FIGURE_DOCUMENT
}

// The figures drawn by one polygon each, as board.look.ts samples them
const WAVE_DEPTH: f64 = 0.08;
const WAVE_STEPS: u32 = 24;
const CAP_STEPS: u32 = 16;
const CLOUD_BUMPS: f64 = 8.0;
const CLOUD_STEPS: u32 = 48;
const CLOUD_VALLEY: f64 = 0.82;

/// figure_text_shares
///
/// Args:    figure: a figure, FIGURE_NONE for none
/// Returns: the shares of its box's width and height its text lies in (docs/specs/more-shapes.md)
/// Purpose: a box an agent fits to its text, as board.look.ts's figureTextBox gives them to the page
pub fn figure_text_shares(figure: u32) -> (f64, f64) {
    match figure {
        FIGURE_TRIANGLE => (0.5, 0.5),
        FIGURE_STAR => {
            // From the line of its upper valleys down to its lower one, as wide as its side ones
            let turn = std::f64::consts::PI / 10.0;
            (
                star_valley() * turn.cos() / star_half_width(),
                (star_valley() + turn.sin()) / (1.0 + star_below()),
            )
        }
        FIGURE_CROSS => (1.0, 1.0 / 3.0),
        FIGURE_ARROW => (1.0 - arrow_head(1.0, 1.0), 0.5),
        FIGURE_CALLOUT => (1.0, 0.8),
        FIGURE_DOCUMENT => (1.0, 1.0 - 2.0 * WAVE_DEPTH),
        FIGURE_CYLINDER => (1.0, 1.0 - 3.0 * cylinder_cap(1.0, 1.0)),
        FIGURE_CLOUD => {
            let share = CLOUD_VALLEY / std::f64::consts::SQRT_2;
            (share, share)
        }
        _ => (1.0, 1.0),
    }
}

/// cylinder_cap
///
/// Args:    width, height: a cylinder's box
/// Returns: its ends' half height: a sixth of its height, a quarter of its width at most
pub fn cylinder_cap(width: f64, height: f64) -> f64 {
    (height / 6.0).min(width / 4.0)
}

// How far an arrow's head reaches into its box
fn arrow_head(width: f64, height: f64) -> f64 {
    (0.45 * width).min(0.6 * height)
}

// A figure's polygon fitted to a box, clockwise on the screen, as board.look.ts's shapePoints
fn shape_points(figure: u32, look_box: LookBox) -> Vec<LookPoint> {
    let LookBox {
        x,
        y,
        width: w,
        height: h,
    } = look_box;
    let point = |px: f64, py: f64| LookPoint { x: px, y: py };
    let pi = std::f64::consts::PI;

    match figure {
        FIGURE_ARROW => {
            let base = x + w - arrow_head(w, h);
            vec![
                point(x, y + h / 4.0),
                point(base, y + h / 4.0),
                point(base, y),
                point(x + w, y + h / 2.0),
                point(base, y + h),
                point(base, y + 3.0 * h / 4.0),
                point(x, y + 3.0 * h / 4.0),
            ]
        }
        FIGURE_CALLOUT => {
            let bottom = y + 0.8 * h;
            vec![
                point(x, y),
                point(x + w, y),
                point(x + w, bottom),
                point(x + 0.4 * w, bottom),
                point(x + 0.15 * w, y + h),
                point(x + 0.2 * w, bottom),
                point(x, bottom),
            ]
        }
        FIGURE_DOCUMENT => {
            let mut points = vec![point(x, y), point(x + w, y)];
            points.extend((0..=WAVE_STEPS).map(|i| {
                let u = 1.0 - f64::from(i) / f64::from(WAVE_STEPS);
                let v = 1.0 - WAVE_DEPTH + WAVE_DEPTH * (2.0 * pi * u).sin();
                point(x + u * w, y + v * h)
            }));
            points
        }
        FIGURE_CYLINDER => {
            let cap = cylinder_cap(w, h);
            let end = |centre_y: f64, from: f64| -> Vec<LookPoint> {
                (0..=CAP_STEPS)
                    .map(|i| {
                        let angle = from + pi * f64::from(i) / f64::from(CAP_STEPS);
                        point(
                            x + w / 2.0 + (w / 2.0) * angle.cos(),
                            centre_y + cap * angle.sin(),
                        )
                    })
                    .collect()
            };
            let mut points = end(y + cap, pi);
            points.extend(end(y + h - cap, 0.0));
            points
        }
        _ => (0..CLOUD_STEPS)
            .map(|i| {
                let turn = 2.0 * pi * f64::from(i) / f64::from(CLOUD_STEPS);
                let angle = turn - pi / 2.0;
                let reach =
                    CLOUD_VALLEY + (1.0 - CLOUD_VALLEY) * ((CLOUD_BUMPS / 2.0) * turn).cos().abs();
                point(
                    x + w / 2.0 + (w / 2.0) * reach * angle.cos(),
                    y + h / 2.0 + (h / 2.0) * reach * angle.sin(),
                )
            })
            .collect(),
    }
}

// A cross (docs/specs/more-shapes.md), as board.look.ts draws it: its twelve vertices clockwise
// on the screen from its top arm's left, each arm a third of the box across, moved in by `inset`
fn cross_points(look_box: LookBox, inset: f64) -> Vec<LookPoint> {
    let LookBox {
        x,
        y,
        width: w,
        height: h,
    } = look_box;
    let (left, a, b, right) = (
        x + inset,
        x + w / 3.0 + inset,
        x + 2.0 * w / 3.0 - inset,
        x + w - inset,
    );
    let (top, c, d, bottom) = (
        y + inset,
        y + h / 3.0 + inset,
        y + 2.0 * h / 3.0 - inset,
        y + h - inset,
    );

    [
        (a, top),
        (b, top),
        (b, c),
        (right, c),
        (right, d),
        (b, d),
        (b, bottom),
        (a, bottom),
        (a, d),
        (left, d),
        (left, c),
        (a, c),
    ]
    .iter()
    .map(|&(x, y)| LookPoint { x, y })
    .collect()
}

// A five-point star (docs/specs/more-shapes.md), as board.look.ts draws it: its valleys' share of
// its points' reach, its box's half width and its reach below the centre, shares of that reach
fn star_valley() -> f64 {
    (3.0 - 5.0_f64.sqrt()) / 2.0
}

fn star_half_width() -> f64 {
    (std::f64::consts::PI / 10.0).cos()
}

fn star_below() -> f64 {
    (3.0 * std::f64::consts::PI / 10.0).sin()
}

// A star fitted to a box: its ten vertices clockwise on the screen from its top point
fn star_points(look_box: LookBox) -> Vec<LookPoint> {
    let pi = std::f64::consts::PI;
    let (valley, half, below) = (star_valley(), star_half_width(), star_below());

    (0..10)
        .map(|i| {
            let angle = -pi / 2.0 + f64::from(i) * pi / 5.0;
            let reach = if i % 2 == 0 { 1.0 } else { valley };
            let u = angle.cos() * reach;
            let v = angle.sin() * reach;

            LookPoint {
                x: look_box.x + (u + half) / (2.0 * half) * look_box.width,
                y: look_box.y + (v + 1.0) / (1.0 + below) * look_box.height,
            }
        })
        .collect()
}

/// figure_of
///
/// Args:    look: a packed look
/// Returns: its figure, FIGURE_NONE for a look of indexes or without one
/// Purpose: the outline's and the agents' reading of it, as board.look.ts's figureOf
pub fn figure_of(look: u32) -> u32 {
    if look & FREE_LOOK == 0 {
        FIGURE_NONE
    } else {
        (look >> FIGURE_SHIFT) & 15
    }
}

/// FreeLook
///
/// Usage:  a free look's values in whole numbers: the radius in units (PILL_RADIUS for a pill),
/// the slant and the points in percents of the height, the fill's opacity in percents; its figure
/// (docs/specs/more-shapes.md), FIGURE_NONE for none, whose slant and points are unused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FreeLook {
    pub radius: u32,
    pub slant: i32,
    pub points: u32,
    pub opacity: u32,
    pub figure: u32,
}

/// LookValues
///
/// Usage:  a look's values as the outline uses them: the radius in units (None for a pill), the
/// slant and the points as shares of the height, the fill's opacity from 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LookValues {
    pub radius: Option<f64>,
    pub slant: f64,
    pub points: f64,
    pub opacity: f64,
}

/// free_look_of
///
/// Args:    look: a packed look, of indexes or of free values
/// Returns: its values in whole numbers
/// Purpose: the agents show a look as numbers; look_values reads them
pub fn free_look_of(look: u32) -> FreeLook {
    if look & FREE_LOOK != 0 {
        return FreeLook {
            radius: look & 127,
            slant: ((look >> 7) & 127) as i32 - MAX_SLANT,
            points: (look >> 14) & 63,
            opacity: 100u32.saturating_sub((look >> 20) & 127),
            figure: figure_of(look),
        };
    }

    let Look {
        corners,
        slant,
        points,
        opacity,
    } = unpack_look(look as u16);
    let percent = |table: &[f64], index: u16, none: f64| -> f64 {
        (table.get(usize::from(index)).copied().unwrap_or(none) * 100.0).round()
    };

    FreeLook {
        radius: if corners == CORNERS_PILL {
            PILL_RADIUS
        } else {
            CORNER_RADII
                .get(usize::from(corners))
                .copied()
                .unwrap_or(8.0) as u32
        },
        slant: percent(&SLANTS, slant, 0.0) as i32,
        points: percent(&POINTS, points, 0.0) as u32,
        opacity: percent(&OPACITIES, opacity, 1.0) as u32,
        figure: FIGURE_NONE,
    }
}

/// pack_free_look
///
/// Args:    look: its values, each held to its range
/// Returns: the look packed: of indexes when every value is one of the presets (0 for today's
///          look), as board.look.ts packs it; else a free look
/// Purpose: the agents' and the tests' looks by their numbers
pub fn pack_free_look(look: FreeLook) -> u32 {
    let radius = look.radius.min(PILL_RADIUS);
    let slant = look.slant.clamp(-MAX_SLANT, MAX_SLANT);
    let points = look.points.min(MAX_POINTS);
    let opacity = look.opacity.min(100);
    let figure = look.figure.min(MAX_FIGURE);

    let percent = |share: f64| (share * 100.0).round() as i64;
    let corners = if radius == PILL_RADIUS {
        Some(usize::from(CORNERS_PILL))
    } else {
        CORNER_RADII.iter().position(|&r| r as u32 == radius)
    };
    let slant_at = SLANTS.iter().position(|&s| percent(s) == i64::from(slant));
    let points_at = POINTS.iter().position(|&p| percent(p) == i64::from(points));
    let opacity_at = OPACITIES
        .iter()
        .position(|&o| percent(o) == i64::from(opacity));

    if let (FIGURE_NONE, Some(corners), Some(slant), Some(points), Some(opacity)) =
        (figure, corners, slant_at, points_at, opacity_at)
    {
        return pack_look(Look {
            corners: corners as u16,
            slant: slant as u16,
            points: points as u16,
            opacity: opacity as u16,
        });
    }

    FREE_LOOK
        | radius
        | (((slant + MAX_SLANT) as u32) << 7)
        | (points << 14)
        | ((100 - opacity) << 20)
        | (figure << FIGURE_SHIFT)
}

/// look_values
///
/// Args:    look: a packed look, of indexes or of free values
/// Returns: its values, as the outline and the opacity use them
/// Purpose: one reading of both forms for the outline and the pictures
pub fn look_values(look: u32) -> LookValues {
    let free = free_look_of(look);

    LookValues {
        radius: (free.radius != PILL_RADIUS).then_some(f64::from(free.radius)),
        slant: f64::from(free.slant) / 100.0,
        points: f64::from(free.points) / 100.0,
        opacity: f64::from(free.opacity) / 100.0,
    }
}

/// pack_look
///
/// Args:    look: its fields, each in its range
/// Returns: the look packed: corners at bits 0–1, slant at 2–4, points at 5–6, opacity at 7–8
/// Purpose: the gallery and the tests write a look by its fields
pub const fn pack_look(look: Look) -> u32 {
    (look.corners
        | (look.slant << SLANT_SHIFT)
        | (look.points << POINTS_SHIFT)
        | (look.opacity << OPACITY_SHIFT)) as u32
}

/// unpack_look
///
/// Args:    value: a packed look, as is_look accepts it
/// Returns: its fields
/// Purpose: the checks and the outline read a look's fields
pub const fn unpack_look(value: u16) -> Look {
    Look {
        corners: value & CORNERS_BITS,
        slant: (value >> SLANT_SHIFT) & SLANT_BITS,
        points: (value >> POINTS_SHIFT) & POINTS_BITS,
        opacity: (value >> OPACITY_SHIFT) & OPACITY_BITS,
    }
}

/// is_look
///
/// Args:    value: a whole number
/// Returns: whether it is a packed look: from 0 to MAX_LOOK, its slant one of SLANTS; or a free
///          look whose values are in their ranges and whose figure is one built
/// Purpose: the changes' check of the field and the chunk's of a baked brick
pub fn is_look(value: i64) -> bool {
    if (0..=i64::from(MAX_LOOK)).contains(&value) {
        return usize::from(unpack_look(value as u16).slant) < SLANTS.len();
    }

    if !(i64::from(FREE_LOOK)..=i64::from(u32::MAX)).contains(&value)
        || figure_of(value as u32) > MAX_FIGURE
    {
        return false;
    }

    let look = value as u32;
    let free = free_look_of(look);

    free.radius <= PILL_RADIUS
        && free.slant.abs() <= MAX_SLANT
        && free.points <= MAX_POINTS
        && (look >> 20) & 127 <= 100
}

// The shapes whose fill may be seen through
const FILLED: [u8; 5] = [
    SHAPE_RECTANGLE,
    SHAPE_ELLIPSE,
    SHAPE_DIAMOND,
    SHAPE_NOTE,
    SHAPE_FRAME,
];

/// look_rule
///
/// Args:    shape: a brick's shape; look: its packed look, as is_look accepts it
/// Returns: why the shape cannot have that look, or None when it can: corners, slant and points
///          only on a rectangle, corners alone on a frame (frame_radius); an opacity only on a
///          rectangle, an ellipse, a diamond, a note or a frame
/// Purpose: the brick's rule (change.rs) and the chunk's check, with the TypeScript's messages
pub fn look_rule(shape: u8, look: u32) -> Option<&'static str> {
    if shape == SHAPE_FRAME {
        let free = free_look_of(look);
        return (free.slant != 0 || free.points != 0 || free.figure != FIGURE_NONE)
            .then_some("a frame has corners, but no slant nor points");
    }

    if has_outline(look) && shape != SHAPE_RECTANGLE {
        return Some("only a rectangle has corners, a slant or points");
    }

    if opacity_of(look) != 1.0 && !FILLED.contains(&shape) {
        return Some("this shape has no fill opacity");
    }

    None
}

/// min_side_of
///
/// Args:    shape: a brick's shape
/// Returns: its least side: MIN_SHAPE_SIDE for a rectangle or an ellipse, None for the others,
///          which keep the brick's (MIN_BRICK_SIDE, or none for a free text, a stroke or an icon)
/// Purpose: the brick's rule lets a rectangle or an ellipse be a dot
pub fn min_side_of(shape: u8) -> Option<f64> {
    if shape == SHAPE_RECTANGLE || shape == SHAPE_ELLIPSE {
        Some(MIN_SHAPE_SIDE)
    } else {
        None
    }
}

/// has_outline
///
/// Args:    look: a packed look
/// Returns: whether a rectangle with it is drawn other than today: its corners, slant or points set,
///          or a figure
/// Purpose: the pictures keep today's path for a rectangle without one
pub fn has_outline(look: u32) -> bool {
    if look & FREE_LOOK == 0 {
        return look & ((1 << OPACITY_SHIFT) - 1) != 0;
    }

    let free = free_look_of(look);
    free.radius != 8 || free.slant != 0 || free.points != 0 || free.figure != FIGURE_NONE
}

/// frame_radius
///
/// Args:    radius: a frame's look's radius, or the one its corners are drawn with
/// Returns: the other one: 0 and 8 exchanged, the rest as they are
/// Purpose: a look without corners means 8 units, a rectangle's, but a frame without any is square
///          (docs/specs/mcp-visual-settings.md), as board.look.ts's frameRadius
pub fn frame_radius(radius: u32) -> u32 {
    match radius {
        8 => 0,
        0 => 8,
        other => other,
    }
}

/// drawn_look
///
/// Args:    shape: a brick's; look: its packed look
/// Returns: the look outline() and anchor_on() draw it by, or None when it is drawn as a brick
///          without one: a rectangle's is its own, a frame's has the radius its corners are drawn
///          with
/// Purpose: the pictures and the arrows' ends read it, as board.look.ts's drawnLook
pub fn drawn_look(shape: u8, look: u32) -> Option<u32> {
    if !has_outline(look) {
        return None;
    }

    match shape {
        SHAPE_RECTANGLE => Some(look),
        SHAPE_FRAME => {
            let free = free_look_of(look);
            Some(pack_free_look(FreeLook {
                radius: frame_radius(free.radius),
                ..free
            }))
        }
        _ => None,
    }
}

/// opacity_of
///
/// Args:    look: a packed look
/// Returns: the fill's opacity, from 0 to 1
/// Purpose: the pictures blend a fill at it
pub fn opacity_of(look: u32) -> f64 {
    if look & FREE_LOOK == 0 {
        return OPACITIES
            .get(((look >> OPACITY_SHIFT) & u32::from(OPACITY_BITS)) as usize)
            .copied()
            .unwrap_or(1.0);
    }

    look_values(look).opacity
}

/// LookPoint
///
/// Usage:  a point, in board units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LookPoint {
    pub x: f64,
    pub y: f64,
}

/// LookBox
///
/// Usage:  a brick's box, in board units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LookBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Outline
///
/// Usage:  a rectangle's outline: its polygon's vertices clockwise on the screen (y down) from the
/// top left (a triangle's from its apex), 3, 4 or 6, and the corner radius; the shape is every point within `radius` of `inner`,
/// the polygon shrunk by `radius` (as many vertices, some of them equal when an edge vanishes).
#[derive(Clone, Debug, PartialEq)]
pub struct Outline {
    pub points: Vec<LookPoint>,
    pub inner: Vec<LookPoint>,
    pub radius: f64,
}

/// outline
///
/// Args:    look_box: a rectangle's box; look: its packed look
/// Returns: its outline. The slant takes |slant| × height off the width and shears the rest, the
///          points are at most half the remaining width deep, the radius is held to the polygon's
///          inradius (a pill's is half its shorter side). A triangle (docs/specs/more-shapes.md)
///          is its apex at the top's middle and the bottom's two corners, its slant and points
///          unused.
/// Purpose: what the pictures test their pixels against, through look_distance
pub fn outline(look_box: LookBox, look: u32) -> Outline {
    let values = look_values(look);
    let LookBox {
        x,
        y,
        width: w,
        height: h,
    } = look_box;
    let figure = figure_of(look);

    // An arrow, a callout, a document, a cylinder, a cloud: the polygon of its box, its inside the
    // polygon of its box shrunk by the radius (none for the curved ones)
    if figure >= FIGURE_ARROW {
        let wanted = values.radius.unwrap_or(w.min(h) / 2.0);
        let most = if figure_rounds(figure) {
            w.min(h) / 6.0
        } else {
            0.0
        };
        let radius = wanted.min(most).max(0.0);
        let inner = shape_points(
            figure,
            LookBox {
                x: x + radius,
                y: y + radius,
                width: w - 2.0 * radius,
                height: h - 2.0 * radius,
            },
        );

        return Outline {
            points: shape_points(figure, look_box),
            inner,
            radius,
        };
    }

    // A cross: its outer corners rounded by the radius, held to a sixth of the shorter side
    if figure == FIGURE_CROSS {
        let wanted = values.radius.unwrap_or(w.min(h) / 2.0);
        let radius = wanted.min(w.min(h) / 6.0).max(0.0);

        return Outline {
            points: cross_points(look_box, 0.0),
            inner: cross_points(look_box, radius),
            radius,
        };
    }

    // A star: its points rounded by the radius, held to a quarter of the shorter side
    if figure == FIGURE_STAR {
        let wanted = values.radius.unwrap_or(w.min(h) / 2.0);
        let radius = wanted.min(w.min(h) / 4.0).max(0.0);
        let inner = star_points(LookBox {
            x: x + radius,
            y: y + radius,
            width: w - 2.0 * radius,
            height: h - 2.0 * radius,
        });

        return Outline {
            points: star_points(look_box),
            inner,
            radius,
        };
    }

    let share = if figure == FIGURE_NONE {
        values.slant
    } else {
        0.0
    };
    let lean = (share.abs() * h).min(w / 2.0);
    let wide = w - lean;
    let deep = if figure == FIGURE_NONE {
        (values.points * h).min(wide / 2.0)
    } else {
        0.0
    };
    // The polygon before the shear, in the brick's own units
    let local: Vec<(f64, f64)> = if figure == FIGURE_TRIANGLE {
        vec![(w / 2.0, 0.0), (w, h), (0.0, h)]
    } else if deep > 0.0 {
        vec![
            (deep, 0.0),
            (wide - deep, 0.0),
            (wide, h / 2.0),
            (wide - deep, h),
            (deep, h),
            (0.0, h / 2.0),
        ]
    } else {
        vec![(0.0, 0.0), (wide, 0.0), (wide, h), (0.0, h)]
    };
    // A positive slant moves the top right, a negative one the bottom
    let shear = |v: f64| -> f64 {
        if share > 0.0 {
            lean * (1.0 - v / h)
        } else if share < 0.0 {
            lean * (v / h)
        } else {
            0.0
        }
    };
    let vertices: Vec<LookPoint> = local
        .iter()
        .map(|&(u, v)| LookPoint {
            x: x + u + shear(v),
            y: y + v,
        })
        .collect();
    let centre = LookPoint {
        x: x + w / 2.0,
        y: y + h / 2.0,
    };
    let inradius = (0..vertices.len())
        .map(|i| distance_to_line(centre, vertices[i], vertices[(i + 1) % vertices.len()]))
        .fold(f64::INFINITY, f64::min);
    let wanted = values.radius.unwrap_or(wide.min(h) / 2.0);
    let radius = wanted.min(inradius).max(0.0);
    let inner = shrunk(&vertices, centre, radius);

    Outline {
        points: vertices,
        inner,
        radius,
    }
}

/// look_distance
///
/// Args:    look_box: a rectangle's box; look: its packed look; point: a point on the board
/// Returns: the signed distance from the point to the rectangle's outline: negative inside, in
///          board units
/// Purpose: the pictures' coverage of a pixel; a caller testing many pixels of one brick computes
///          the outline once and calls outline_distance
pub fn look_distance(look_box: LookBox, look: u32, point: LookPoint) -> f64 {
    outline_distance(&outline(look_box, look), point)
}

/// outline_distance
///
/// Args:    shape: a rectangle's outline, as outline gives it; point: a point on the board
/// Returns: the signed distance from the point to it: negative inside, in board units
/// Purpose: look_distance with the outline computed once, for a picture's pixels
pub fn outline_distance(shape: &Outline, point: LookPoint) -> f64 {
    polygon_distance(&shape.inner, point) - shape.radius
}

/// holds_look
///
/// Args:    look_box: a rectangle's box; look: its packed look; point: a point on the board
/// Returns: whether the point is on the rectangle's shape, its outline included
/// Purpose: the thumbnails' and the tests' hit of a point
pub fn holds_look(look_box: LookBox, look: u32, point: LookPoint) -> bool {
    look_distance(look_box, look, point) <= 0.0
}

// How many steps anchor_on walks before it bisects, and how many times it halves
const ANCHOR_STEPS: u32 = 64;
const ANCHOR_HALVINGS: u32 = 32;

/// anchor_on
///
/// Args:    look_box: a rectangle's box; look: its packed look; side: SIDE_N, SIDE_E, SIDE_S or
///          SIDE_W (0 to 3); at: where along the side, 0 to 1 (left to right, top to bottom)
/// Returns: the side's anchor moved onto the outline: the point where a line from the box's side,
///          going straight in, first meets the shape (a hexagon's left anchor at 0.5 is its
///          point); the line's nearest point to the shape when it misses it
/// Purpose: an arrow's end meets the outline, on the server as on the page
pub fn anchor_on(look_box: LookBox, look: u32, side: u8, at: f64) -> LookPoint {
    let LookBox {
        x,
        y,
        width: w,
        height: h,
    } = look_box;
    let start = match side {
        0 => LookPoint { x: x + w * at, y },
        1 => LookPoint {
            x: x + w,
            y: y + h * at,
        },
        2 => LookPoint {
            x: x + w * at,
            y: y + h,
        },
        _ => LookPoint { x, y: y + h * at },
    };
    let step: (f64, f64) = match side {
        0 => (0.0, 1.0),
        1 => (-1.0, 0.0),
        2 => (0.0, -1.0),
        _ => (1.0, 0.0),
    };
    let reach = if side == 0 || side == 2 { h } else { w };
    let shape = outline(look_box, look);
    let point_at = |t: f64| LookPoint {
        x: start.x + step.0 * t,
        y: start.y + step.1 * t,
    };
    let distance = |t: f64| polygon_distance(&shape.inner, point_at(t)) - shape.radius;

    if distance(0.0) <= 0.0 {
        return start;
    }

    let mut before = 0.0;
    let mut nearest = 0.0;
    let mut least = distance(0.0);

    for i in 1..=ANCHOR_STEPS {
        let t = (reach * f64::from(i)) / f64::from(ANCHOR_STEPS);
        let d = distance(t);

        if d <= 0.0 {
            // Between the last step outside and this one, halved down to the crossing
            let mut outside = before;
            let mut inside = t;

            for _ in 0..ANCHOR_HALVINGS {
                let middle = (outside + inside) / 2.0;

                if distance(middle) <= 0.0 {
                    inside = middle;
                } else {
                    outside = middle;
                }
            }

            return point_at(inside);
        }

        if d < least {
            least = d;
            nearest = t;
        }

        before = t;
    }

    point_at(nearest)
}

// The polygon shrunk by `by`: each edge moved in by that much, the convex region they bound cut
// out of the polygon itself, one half-plane at a time. The vertex count is kept, as the page's
// shader needs it: the clipped polygon's distinct vertices, the last repeated when an edge
// vanished. A radius at the inradius (a pill's) leaves a region of no width, a segment whose
// points lie on the next lines to the last bit: a point within ON_LINE_SHARE of the polygon's
// extent of a line is kept as it is, and points that close to the one before are one, so rounding
// never drops or doubles an end.
fn shrunk(vertices: &[LookPoint], centre: LookPoint, by: f64) -> Vec<LookPoint> {
    if by <= 0.0 {
        return vertices.to_vec();
    }

    let near = ON_LINE_SHARE * extent(vertices);
    let mut region = vertices.to_vec();

    for i in 0..vertices.len() {
        let a = vertices[i];
        let b = vertices[(i + 1) % vertices.len()];

        // An edge of no length (a hexagon whose top is all point) bounds nothing
        if a.x == b.x && a.y == b.y {
            continue;
        }

        let normal = inward_normal(a, b, centre);
        let offset = normal.x * a.x + normal.y * a.y + by;
        region = clip(&region, normal, offset, near);
    }

    region = distinct(&region, near);

    // Held to a point at the centre when nothing is left
    if region.is_empty() {
        region = vec![centre];
    }

    while region.len() < vertices.len() {
        let last = region[region.len() - 1];
        region.push(last);
    }

    region.truncate(vertices.len());
    region
}

// How close to a line, as a share of the polygon's extent, a point is taken to be on it
const ON_LINE_SHARE: f64 = 1e-9;

// The part of a convex polygon where normal · p >= offset - near (Sutherland–Hodgman, one plane):
// a point that near the line is kept as it is rather than cut
fn clip(polygon: &[LookPoint], normal: LookPoint, offset: f64, near: f64) -> Vec<LookPoint> {
    let mut kept = Vec::with_capacity(polygon.len() + 1);
    let side = |p: LookPoint| normal.x * p.x + normal.y * p.y - offset;

    for i in 0..polygon.len() {
        let a = polygon[i];
        let b = polygon[(i + 1) % polygon.len()];
        let da = side(a);
        let db = side(b);

        if da >= -near {
            kept.push(a);
        }

        // Cut where the edge crosses the line itself, between a point kept and one left out
        if (da >= -near) != (db >= -near) {
            let t = (da / (da - db)).clamp(0.0, 1.0);
            kept.push(LookPoint {
                x: a.x + (b.x - a.x) * t,
                y: a.y + (b.y - a.y) * t,
            });
        }
    }

    kept
}

// The polygon without the points within `near` of the one before (the last against the first too)
fn distinct(polygon: &[LookPoint], near: f64) -> Vec<LookPoint> {
    let apart = |p: LookPoint, q: LookPoint| (p.x - q.x).abs().max((p.y - q.y).abs()) > near;
    let mut kept: Vec<LookPoint> = Vec::with_capacity(polygon.len());

    for &p in polygon {
        if kept.last().is_none_or(|&last| apart(p, last)) {
            kept.push(p);
        }
    }

    while kept.len() > 1 && !apart(kept[0], kept[kept.len() - 1]) {
        kept.pop();
    }

    kept
}

// The unit normal of the edge a → b pointing towards the centre
fn inward_normal(a: LookPoint, b: LookPoint, centre: LookPoint) -> LookPoint {
    let length = (b.x - a.x).hypot(b.y - a.y);

    if length == 0.0 {
        return LookPoint { x: 0.0, y: 0.0 };
    }

    let normal = LookPoint {
        x: -(b.y - a.y) / length,
        y: (b.x - a.x) / length,
    };
    let towards = normal.x * (centre.x - a.x) + normal.y * (centre.y - a.y);

    if towards >= 0.0 {
        normal
    } else {
        LookPoint {
            x: -normal.x,
            y: -normal.y,
        }
    }
}

// The distance from a point to the line through a and b (to a itself when they are one point)
fn distance_to_line(p: LookPoint, a: LookPoint, b: LookPoint) -> f64 {
    let length = (b.x - a.x).hypot(b.y - a.y);

    if length == 0.0 {
        return (p.x - a.x).hypot(p.y - a.y);
    }

    ((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)).abs() / length
}

// The signed distance from a point to a convex polygon (negative inside), its vertices in order;
// a polygon shrunk to a segment or a point gives the distance to it
fn polygon_distance(vertices: &[LookPoint], p: LookPoint) -> f64 {
    let mut nearest = f64::INFINITY;
    let mut inside = false;

    for i in 0..vertices.len() {
        let a = vertices[i];
        let b = vertices[(i + 1) % vertices.len()];
        let ex = b.x - a.x;
        let ey = b.y - a.y;
        let length2 = ex * ex + ey * ey;
        let t = if length2 == 0.0 {
            0.0
        } else {
            // As Math.min(1, Math.max(0, t)), NaN aside, which neither meets
            (((p.x - a.x) * ex + (p.y - a.y) * ey) / length2).clamp(0.0, 1.0)
        };
        let dx = p.x - (a.x + ex * t);
        let dy = p.y - (a.y + ey * t);
        nearest = nearest.min(dx.hypot(dy));

        // Inside when a ray to the right crosses the edges an odd number of times: a convex
        // outline's as a star's (docs/specs/more-shapes.md)
        if (a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y - a.y) * ex / ey {
            inside = !inside;
        }
    }

    // A polygon with no area (a segment or a point) has no inside: rounding may leave a segment's
    // ends a few bits apart, hence an area measured against the polygon's extent
    if inside && area(vertices) > FLAT_SHARE * extent(vertices).powi(2) {
        -nearest
    } else {
        nearest
    }
}

// The share of its extent squared under which a polygon's area is taken for none
const FLAT_SHARE: f64 = 1e-9;

// The polygon's extent: the larger side of the box around its vertices
fn extent(vertices: &[LookPoint]) -> f64 {
    let (mut left, mut right) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut top, mut bottom) = (f64::INFINITY, f64::NEG_INFINITY);

    for v in vertices {
        left = left.min(v.x);
        right = right.max(v.x);
        top = top.min(v.y);
        bottom = bottom.max(v.y);
    }

    (right - left).max(bottom - top)
}

// The polygon's area, its vertices in order
fn area(vertices: &[LookPoint]) -> f64 {
    let mut sum = 0.0;

    for i in 0..vertices.len() {
        let a = vertices[i];
        let b = vertices[(i + 1) % vertices.len()];
        sum += a.x * b.y - b.x * a.y;
    }

    sum.abs() / 2.0
}

#[cfg(test)]
mod tests {
    // The packing and checks of a look, and the outline of a rectangle with corners, a slant and
    // points: what it holds, and where an arrow's end meets it (as test/board.look.spec.ts).
    use super::*;

    #[test]
    fn rounds_a_frames_corners_square_unless_its_look_says_otherwise() {
        let frame = |radius: u32| {
            pack_free_look(FreeLook {
                radius: frame_radius(radius),
                ..free_look_of(NO_LOOK)
            })
        };
        // Today's frames, without a look, stay square
        assert_eq!(frame(0), NO_LOOK);
        assert_eq!(drawn_look(SHAPE_FRAME, NO_LOOK), None);

        for radius in [8, 12, 63, 64] {
            let look = frame(radius);
            assert!(is_look(i64::from(look)) && look_rule(SHAPE_FRAME, look).is_none());
            let drawn = drawn_look(SHAPE_FRAME, look).map(|look| free_look_of(look).radius);
            assert_eq!(drawn, Some(radius));
        }

        let slanted = pack_free_look(FreeLook {
            slant: 10,
            ..free_look_of(NO_LOOK)
        });
        assert!(look_rule(SHAPE_FRAME, slanted).is_some());
        assert_eq!(drawn_look(SHAPE_RECTANGLE, slanted), Some(slanted));
        assert_eq!(drawn_look(SHAPE_ELLIPSE, slanted), None);
    }

    #[test]
    fn packs_preset_values_as_before_and_any_other_in_32_bits() {
        let free = |radius, slant, points, opacity| {
            pack_free_look(FreeLook {
                radius,
                slant,
                points,
                opacity,
                figure: FIGURE_NONE,
            })
        };
        assert_eq!(free(8, 0, 0, 100), 0);
        assert_eq!(
            free(64, 15, 0, 50),
            pack_look(Look {
                corners: CORNERS_PILL,
                slant: 1,
                points: 0,
                opacity: 2,
            })
        );

        let look = free(12, -10, 20, 60);
        assert!(look >= FREE_LOOK && is_look(i64::from(look)));
        assert_eq!(
            free_look_of(look),
            FreeLook {
                radius: 12,
                slant: -10,
                points: 20,
                opacity: 60,
                figure: FIGURE_NONE,
            }
        );
        assert!(has_outline(look));
        assert!(look_rule(SHAPE_ELLIPSE, look).is_some());
        assert_eq!(opacity_of(free(8, 0, 0, 33)), 0.33);
        assert!(!is_look(i64::from(FREE_LOOK | 65)));
        assert!(!is_look(i64::from(
            FREE_LOOK | ((MAX_FIGURE + 1) << FIGURE_SHIFT)
        )));
        assert!(is_look(i64::from(
            FREE_LOOK | 8 | (FIGURE_TRIANGLE << FIGURE_SHIFT)
        )));
        assert!(!is_look(i64::from(FREE_LOOK | (101 << 20))));
    }
    use crate::brick::SHAPE_TEXT;

    fn look(corners: u16, slant: u16, points: u16, opacity: u16) -> u32 {
        pack_look(Look {
            corners,
            slant,
            points,
            opacity,
        })
    }

    const BOX: LookBox = LookBox {
        x: 100.0,
        y: 200.0,
        width: 200.0,
        height: 100.0,
    };

    fn at(x: f64, y: f64) -> LookPoint {
        LookPoint { x, y }
    }

    fn close(a: f64, b: f64, digits: i32) -> bool {
        (a - b).abs() < 10f64.powi(-digits) / 2.0
    }

    #[test]
    fn reads_back_what_it_packs_in_nine_bits() {
        for corners in 0..4 {
            for slant in 0..5 {
                for points in 0..4 {
                    for opacity in 0..4 {
                        let fields = Look {
                            corners,
                            slant,
                            points,
                            opacity,
                        };
                        let packed = pack_look(fields);
                        assert_eq!(unpack_look(packed as u16), fields);
                        assert!(is_look(i64::from(packed)));
                        assert!(packed <= MAX_LOOK);
                    }
                }
            }
        }
    }

    #[test]
    fn refuses_a_slant_out_of_range_and_a_value_past_nine_bits() {
        assert!(!is_look(5 << 2));
        assert!(!is_look(i64::from(MAX_LOOK) + 1));
        assert!(!is_look(-1));
    }

    #[test]
    fn keeps_corners_slant_and_points_to_rectangles_and_opacity_to_filled_shapes() {
        assert_eq!(
            look_rule(SHAPE_RECTANGLE, look(CORNERS_PILL, 1, 2, 0)),
            None
        );
        assert!(look_rule(SHAPE_ELLIPSE, look(CORNERS_PILL, 0, 0, 0)).is_some());
        assert_eq!(look_rule(SHAPE_ELLIPSE, look(0, 0, 0, 2)), None);
        assert_eq!(look_rule(SHAPE_DIAMOND, look(0, 0, 0, 3)), None);
        assert!(look_rule(SHAPE_TEXT, look(0, 0, 0, 1)).is_some());
        assert!(!has_outline(look(0, 0, 0, 2)));
        assert!(has_outline(look(0, 1, 0, 0)));
        assert_eq!(opacity_of(look(0, 0, 0, 2)), 0.5);
        assert_eq!(min_side_of(SHAPE_ELLIPSE), Some(MIN_SHAPE_SIDE));
        assert_eq!(min_side_of(SHAPE_DIAMOND), None);
    }

    #[test]
    fn keeps_both_ends_of_a_pills_segment_whatever_its_width_and_slant() {
        // The radius at the inradius shrinks the polygon to a segment, whose ends rounding once lost
        for width in 60..=400 {
            let pill_box = LookBox {
                x: -150.5,
                y: -60.0,
                width: f64::from(width),
                height: 56.0,
            };
            let ends: Vec<f64> = outline(pill_box, look(CORNERS_PILL, 0, 0, 0))
                .inner
                .iter()
                .map(|p| p.x)
                .collect();
            let left = ends.iter().copied().fold(f64::INFINITY, f64::min);
            let right = ends.iter().copied().fold(f64::NEG_INFINITY, f64::max);
            assert!((left - (-150.5 + 28.0)).abs() < 1e-9, "{width}: {left}");
            assert!((right - (-150.5 + f64::from(width) - 28.0)).abs() < 1e-9);

            // Slanted, its centre is still a radius deep inside it
            for slant in 1..=4 {
                let slanted = look(CORNERS_PILL, slant, 0, 0);
                let radius = outline(pill_box, slanted).radius;
                let centre = at(-150.5 + f64::from(width) / 2.0, -32.0);
                assert!((look_distance(pill_box, slanted, centre) + radius).abs() < 1e-6);
            }
        }
    }

    #[test]
    fn keeps_a_plain_rectangle_in_its_box_its_corners_at_8() {
        let shape = outline(BOX, 0);
        assert_eq!(
            shape.points,
            vec![
                at(100.0, 200.0),
                at(300.0, 200.0),
                at(300.0, 300.0),
                at(100.0, 300.0)
            ]
        );
        assert_eq!(shape.radius, 8.0);
        assert!(!holds_look(BOX, 0, at(101.0, 201.0)));
        assert!(holds_look(
            BOX,
            look(CORNERS_SQUARE, 0, 0, 0),
            at(101.0, 201.0)
        ));
    }

    #[test]
    fn rounds_a_pill_by_half_its_height() {
        let pill = look(CORNERS_PILL, 0, 0, 0);
        assert_eq!(outline(BOX, pill).radius, 50.0);
        assert!(!holds_look(BOX, pill, at(110.0, 210.0)));
        assert!(holds_look(BOX, pill, at(101.0, 250.0)));
        assert!(close(look_distance(BOX, pill, at(200.0, 250.0)), -50.0, 2));
    }

    #[test]
    fn slants_the_top_right_by_15_percent_and_the_bottom_left_both_ways() {
        let right = outline(BOX, look(CORNERS_SQUARE, 1, 0, 0)).points;
        assert_eq!(right[0], at(115.0, 200.0));
        assert_eq!(right[3], at(100.0, 300.0));
        assert_eq!(right[2], at(285.0, 300.0));
        let left = outline(BOX, look(CORNERS_SQUARE, 3, 0, 0)).points;
        assert_eq!(left[0], at(100.0, 200.0));
        assert_eq!(left[3], at(115.0, 300.0));
        // Beside the slant: out of a parallelogram leaning right, in one leaning left
        assert!(!holds_look(BOX, look(0, 1, 0, 0), at(104.0, 210.0)));
        assert!(holds_look(
            BOX,
            look(CORNERS_SQUARE, 3, 0, 0),
            at(104.0, 210.0)
        ));
    }

    #[test]
    fn points_a_hexagon_25_percent_deep_and_takes_a_slant_with_it() {
        let hexagon = outline(BOX, look(CORNERS_SQUARE, 0, 2, 0)).points;
        assert_eq!(hexagon.len(), 6);
        assert_eq!(hexagon[5], at(100.0, 250.0));
        assert_eq!(hexagon[0], at(125.0, 200.0));
        let both = outline(BOX, look(0, 2, 2, 0));
        assert_eq!(both.points.len(), 6);
        assert_eq!(both.inner.len(), 6);
    }

    #[test]
    fn holds_a_dot_of_8_units_round() {
        let dot = LookBox {
            x: 0.0,
            y: 0.0,
            width: 8.0,
            height: 8.0,
        };
        let pill = look(CORNERS_PILL, 0, 0, 0);
        assert_eq!(outline(dot, pill).radius, 4.0);
        assert!(holds_look(dot, pill, at(4.0, 4.0)));
        assert!(!holds_look(dot, pill, at(0.5, 0.5)));
    }

    #[test]
    fn keeps_a_hexagon_whose_top_is_all_point() {
        let narrow = LookBox {
            x: 0.0,
            y: 0.0,
            width: 60.0,
            height: 100.0,
        };
        let shape = outline(narrow, look(0, 0, 3, 0));
        assert_eq!(shape.inner.len(), 6);
        assert!(holds_look(narrow, look(0, 0, 3, 0), at(30.0, 50.0)));
    }

    #[test]
    fn leaves_a_plain_side_where_it_is() {
        assert_eq!(
            anchor_on(BOX, look(CORNERS_SQUARE, 0, 0, 0), 3, 0.5),
            at(100.0, 250.0)
        );
    }

    #[test]
    fn puts_a_hexagons_left_anchor_on_its_point_and_its_top_one_on_its_top() {
        let hexagon = look(CORNERS_SQUARE, 0, 2, 0);
        assert!(close(anchor_on(BOX, hexagon, 3, 0.5).x, 100.0, 3));
        assert!(close(anchor_on(BOX, hexagon, 3, 0.75).x, 112.5, 3));
        assert_eq!(anchor_on(BOX, hexagon, 0, 0.5), at(200.0, 200.0));
    }

    #[test]
    fn moves_a_sides_anchor_onto_a_slant_and_a_pills_curve() {
        let slanted = anchor_on(BOX, look(CORNERS_SQUARE, 2, 0, 0), 3, 0.5);
        assert!(close(slanted.x, 115.0, 3));
        assert_eq!(slanted.y, 250.0);
        let pill = anchor_on(BOX, look(CORNERS_PILL, 0, 0, 0), 3, 0.1);
        assert!(close(
            pill.x,
            150.0 - (50.0f64 * 50.0 - 40.0 * 40.0).sqrt(),
            3
        ));
    }
}
