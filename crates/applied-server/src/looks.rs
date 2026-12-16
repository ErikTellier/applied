// What a brick's look says past its columns, as the server paints it (docs/specs/inspector-looks.md,
// step 1): its outline with its corners one by one or flipped, the sides its border is drawn on, its
// fills one over another and its whole opacity. The thumbnails (thumbs.rs) paint them all; the
// preview's tiles (raster.rs) take the fills' average, since a brick there is a few pixels. A
// picture among the fills is its average colour in both, as a picture is everywhere in them.
//
// A brick without any pays for one test of an empty text.

use applied_contracts::brick::{Bricks, Paints, SHAPE_FRAME, SHAPE_NOTE, SHAPE_RECTANGLE};
use applied_contracts::corners::{Corners, corners_distance, corners_in, is_plain_box};
use applied_contracts::look::{
    LookBox, LookPoint, Outline, drawn_look, opacity_of, outline, outline_distance,
};
use applied_contracts::style_more::{
    ALL_SIDES, FLIP_ACROSS, FLIP_DOWN, FillKind, GradientStop, StyleMore, parse_style,
};

use crate::raster::is_pictured;

// The radius of a rectangle whose look sets none, in board units, as the board draws it
const PLAIN_RADIUS: f64 = 8.0;

// The points across and down that a fill's average is taken over
const AVERAGE_POINTS: usize = 16;

/// style_of
///
/// Args:    bricks: bricks, i: one of them
/// Returns: what its look says past its columns, nothing for most
pub fn style_of(bricks: &Bricks, i: usize) -> StyleMore {
    match bricks.style_more.get(i) {
        Some(text) if !text.is_empty() => parse_style(text),
        _ => StyleMore::default(),
    }
}

/// opacity_in
///
/// Args:    style: a brick's text (style_more.rs)
/// Returns: the opacity of the whole object, 0 to 1
pub fn opacity_in(style: &str) -> f64 {
    if style.is_empty() {
        return 1.0;
    }

    share(parse_style(style).opacity.unwrap_or(100))
}

fn share(percent: i32) -> f64 {
    f64::from(percent) / 100.0
}

// A box's outline: its look's, or its corners one by one
enum Shape {
    Outline(Outline),
    Corners(LookBox, Corners),
}

/// Body
///
/// Usage:  a rectangle's or a frame's outline as it is drawn, from Body::of; distance() at each
///         pixel.
pub struct Body {
    shape: Shape,
    // Where its mirrored points come from: the middle doubled, along each axis it is flipped
    across: Option<f64>,
    down: Option<f64>,
}

impl Body {
    /// of
    ///
    /// Args:    shape, look: a brick's; style: its look past its columns; place: its box
    /// Returns: its outline, None for a brick drawn without one: its box, an ellipse, a diamond
    pub fn of(shape: u8, look: u32, style: &StyleMore, place: LookBox) -> Option<Self> {
        if let Some(corners) = style.corners.filter(|_| is_plain_box(shape, look)) {
            let radii = corners_in(place.width, place.height, corners.map(f64::from));

            return Some(Self {
                shape: Shape::Corners(place, radii),
                across: None,
                down: None,
            });
        }

        let flip = style.flip.unwrap_or(0);

        drawn_look(shape, look).map(|look| Self {
            shape: Shape::Outline(outline(place, look)),
            across: (flip & FLIP_ACROSS != 0).then_some(2.0 * place.x + place.width),
            down: (flip & FLIP_DOWN != 0).then_some(2.0 * place.y + place.height),
        })
    }

    /// distance
    ///
    /// Args:    x, y: a point, in the units of its box
    /// Returns: the signed distance from it to the outline, negative inside
    pub fn distance(&self, x: f64, y: f64) -> f64 {
        let x = self.across.map_or(x, |double| double - x);
        let y = self.down.map_or(y, |double| double - y);

        match &self.shape {
            Shape::Outline(shape) => outline_distance(shape, LookPoint { x, y }),
            Shape::Corners(place, corners) => corners_distance(
                [
                    x - place.x,
                    y - place.y,
                    place.x + place.width - x,
                    place.y + place.height - y,
                ],
                *corners,
            ),
        }
    }
}

/// Sides
///
/// Usage:  the sides a border is drawn on, when some are off: Sides::of, then draws() at each pixel
///         of the border.
pub struct Sides {
    on: u8,
    corners: Corners,
}

impl Sides {
    /// of
    ///
    /// Args:    shape, look: a brick's; style: its look past its columns; width, height: its box's
    /// Returns: its border's sides, None when they are all drawn
    pub fn of(shape: u8, look: u32, style: &StyleMore, width: f64, height: f64) -> Option<Self> {
        let on = style
            .sides
            .filter(|&on| on != ALL_SIDES && is_plain_box(shape, look))?;
        let radius = || {
            let place = LookBox {
                x: 0.0,
                y: 0.0,
                width,
                height,
            };
            drawn_look(shape, look).map_or(
                if shape == SHAPE_RECTANGLE {
                    PLAIN_RADIUS
                } else {
                    0.0
                }
                .min(width.min(height) / 2.0),
                |look| outline(place, look).radius,
            )
        };
        let corners = style
            .corners
            .map_or_else(|| [radius(); 4], |corners| corners.map(f64::from));

        Some(Self {
            on,
            corners: corners_in(width, height, corners),
        })
    }

    /// draws
    ///
    /// Args:    sides: how far a point lies in from the box's top, right, bottom and left; line: the
    ///          border's width; edge: whether the point lies in the border of the whole outline
    /// Returns: whether the border is drawn there: along a side that is on, and around a corner
    ///          whose two sides are
    pub fn draws(&self, sides: [f64; 4], line: f64, edge: bool) -> bool {
        let is_on = |side: usize| self.on & (1 << (side % 4)) != 0;
        let mut around = None;

        // The top left corner joins the left side, the one before it, and the top one; and so on
        for (i, &radius) in self.corners.iter().enumerate() {
            if sides[i] < radius && sides[(i + 3) % 4] < radius {
                around = Some(around.unwrap_or(false) || (edge && is_on(i) && is_on(i + 3)));
            }
        }

        around.unwrap_or_else(|| (0..4).any(|side| is_on(side) && sides[side] < line))
    }
}

// A colour premultiplied by its opacity, its channels from 0 to 255
type Seen = [f64; 4];

// A stop: its place, from 0 to 1, and its colour
type Stop = (f64, Seen);

enum Layer {
    Flat(Seen),
    // Its way, a unit vector
    Linear((f64, f64), Vec<Stop>),
    Radial(Vec<Stop>),
}

/// Fills
///
/// Usage:  a box's fills, its columns' under its list's: Fills::of, then at() a point of it or
///         average().
pub struct Fills {
    layers: Vec<Layer>,
    flip: (f64, f64),
}

fn seen(rgba: u32, opacity: f64) -> Seen {
    let alpha = f64::from(rgba & 0xff) / 255.0 * opacity;
    let channel = |shift: u32| f64::from((rgba >> shift) & 0xff) * alpha;

    [channel(24), channel(16), channel(8), alpha]
}

fn over(top: Seen, under: Seen) -> Seen {
    std::array::from_fn(|c| top[c] + under[c] * (1.0 - top[3]))
}

// The colour at a share of a gradient's way: mixed premultiplied, as the board's shader does
fn along(stops: &[Stop], share: f64) -> Seen {
    let after = stops
        .iter()
        .position(|&(place, _)| place >= share)
        .unwrap_or(stops.len() - 1);
    let (from, to) = (stops[after.saturating_sub(1)], stops[after]);
    let way = ((share - from.0) / (to.0 - from.0).max(1e-5)).clamp(0.0, 1.0);

    std::array::from_fn(|c| from.1[c] + (to.1[c] - from.1[c]) * way)
}

impl Fills {
    /// of
    ///
    /// Args:    bricks: bricks, i: a box of them; style: its look past its columns; paints: the
    ///          board's colours
    /// Returns: its fills, None when its list is empty: its columns say it all
    pub fn of(bricks: &Bricks, i: usize, style: &StyleMore, paints: &Paints) -> Option<Self> {
        if style.fills.is_empty() {
            return None;
        }

        let opacity = opacity_of(bricks.look.get(i).copied().unwrap_or(0));
        let average = (bricks.image_average.get(i).copied().unwrap_or(0xff_ffff) << 8) | 0xff;
        let pictured = is_pictured(bricks, i);
        let listed = style
            .fills
            .iter()
            .any(|fill| matches!(fill.kind, FillKind::Picture { .. }));
        let stops = |stops: &[GradientStop]| -> Vec<Stop> {
            stops
                .iter()
                .map(|stop| {
                    (
                        share(stop.place),
                        seen(paints.fill(stop.color), share(stop.opacity)),
                    )
                })
                .collect()
        };
        let mut layers = vec![Layer::Flat(seen(paints.fill(bricks.fill[i]), opacity))];

        // The picture, under the list unless it is in it
        if pictured && !listed {
            layers.push(Layer::Flat(seen(average, opacity)));
        }

        for fill in style.fills.iter().filter(|fill| !fill.hidden) {
            layers.push(match &fill.kind {
                FillKind::Colour { color, opacity } => {
                    Layer::Flat(seen(paints.fill(*color), share(*opacity)))
                }
                FillKind::Linear { angle, stops: held } => {
                    let turn = f64::from(*angle).to_radians();
                    Layer::Linear((turn.sin(), -turn.cos()), stops(held))
                }
                FillKind::Radial { stops: held } => Layer::Radial(stops(held)),
                FillKind::Picture { opacity } if pictured => {
                    Layer::Flat(seen(average, share(*opacity)))
                }
                FillKind::Picture { .. } => continue,
            });
        }

        // A note and a frame are not flipped
        let flip = match bricks.shape[i] {
            SHAPE_NOTE | SHAPE_FRAME => 0,
            _ => style.flip.unwrap_or(0),
        };
        let side = |bit: u8| if flip & bit != 0 { -1.0 } else { 1.0 };

        Some(Self {
            layers,
            flip: (side(FLIP_ACROSS), side(FLIP_DOWN)),
        })
    }

    /// at
    ///
    /// Args:    x, y: a point from the box's middle, in its own frame; half_x, half_y: half its sides,
    ///          in the same units
    /// Returns: the colour there (0xRRGGBB) and its opacity, its fills one over another
    pub fn at(&self, x: f64, y: f64, half_x: f64, half_y: f64) -> (u32, f64) {
        colour_of(self.seen_at(x, y, half_x, half_y))
    }

    fn seen_at(&self, x: f64, y: f64, half_x: f64, half_y: f64) -> Seen {
        let (x, y) = (x * self.flip.0, y * self.flip.1);

        self.layers.iter().fold([0.0; 4], |under, layer| {
            let top = match layer {
                Layer::Flat(colour) => *colour,
                // As CSS lays it: its line long enough for its ends to lie at the box's corners
                Layer::Linear((way_x, way_y), stops) => {
                    let reach = way_x.abs() * half_x + way_y.abs() * half_y;
                    along(stops, (x * way_x + y * way_y) / (2.0 * reach) + 0.5)
                }
                Layer::Radial(stops) => along(stops, (x / half_x).hypot(y / half_y)),
            };

            over(top, under)
        })
    }

    /// average
    ///
    /// Args:    width, height: the box's
    /// Returns: the mean of its colours (0xRRGGBB) and of their opacities, what it is from afar
    pub fn average(&self, width: f64, height: f64) -> (u32, f64) {
        let place = |k: usize| (k as f64 + 0.5) / AVERAGE_POINTS as f64 - 0.5;
        let mut sum = [0.0; 4];

        for row in 0..AVERAGE_POINTS {
            for column in 0..AVERAGE_POINTS {
                let held = self.seen_at(
                    place(column) * width,
                    place(row) * height,
                    width / 2.0,
                    height / 2.0,
                );
                sum = std::array::from_fn(|c| sum[c] + held[c]);
            }
        }

        colour_of(sum.map(|total| total / (AVERAGE_POINTS * AVERAGE_POINTS) as f64))
    }
}

fn colour_of(seen: Seen) -> (u32, f64) {
    let channel = |c: usize| (seen[c] / seen[3].max(1e-9)).round().min(255.0) as u32;

    (
        (channel(0) << 16) | (channel(1) << 8) | channel(2),
        seen[3].min(1.0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::Brick;

    // Two of the board's own colours: 20, red, and 21, blue
    fn paints() -> Paints {
        Paints::new(&[(20, 0xff_00_00_ff), (21, 0x00_00_ff_ff)])
    }

    fn fills(style: &str, change: impl FnOnce(&mut Brick)) -> Option<Fills> {
        let mut brick = Brick {
            width: 200.0,
            height: 100.0,
            style_more: style.to_owned(),
            ..Brick::default()
        };
        change(&mut brick);
        let mut bricks = Bricks::default();
        bricks.push(&brick);

        Fills::of(&bricks, 0, &style_of(&bricks, 0), &paints())
    }

    #[test]
    fn paints_a_gradient_along_its_angle_its_ends_at_the_boxs_corners() {
        let across = fills("fills:l,90,0,20,100,100,21,100", |_| ()).expect("fills");

        assert_eq!(across.at(-100.0, 30.0, 100.0, 50.0), (0xff_00_00, 1.0));
        assert_eq!(across.at(100.0, -30.0, 100.0, 50.0), (0x00_00_ff, 1.0));
        assert_eq!(across.at(0.0, 0.0, 100.0, 50.0), (0x80_00_80, 1.0));
        assert_eq!(across.average(200.0, 100.0), (0x80_00_80, 1.0));

        // Flipped, its ends change sides
        let flipped = fills("fills:l,90,0,20,100,100,21,100 flip:h", |_| ()).expect("fills");
        assert_eq!(flipped.at(-100.0, 0.0, 100.0, 50.0), (0x00_00_ff, 1.0));
    }

    #[test]
    fn paints_a_radial_gradient_from_the_middle_to_the_sides() {
        let round = fills("fills:r,0,20,100,100,21,100", |_| ()).expect("fills");

        assert_eq!(round.at(0.0, 0.0, 100.0, 50.0).0, 0xff_00_00);
        assert_eq!(round.at(100.0, 0.0, 100.0, 50.0).0, 0x00_00_ff);
        assert_eq!(round.at(0.0, 50.0, 100.0, 50.0).0, 0x00_00_ff);
    }

    #[test]
    fn lays_the_fills_one_over_another_the_hidden_ones_aside() {
        let half = fills("fills:c,20,50;-c,21,100", |brick| brick.fill = 21).expect("fills");
        assert_eq!(half.at(0.0, 0.0, 1.0, 1.0), (0x80_00_80, 1.0));

        // A picture is under the list, or where the list has it
        let image = |brick: &mut Brick| {
            brick.image = "ab".repeat(32);
            brick.image_average = 0x12_34_56;
        };
        let under = fills("fills:c,20,100", image).expect("fills");
        assert_eq!(under.at(0.0, 0.0, 1.0, 1.0), (0xff_00_00, 1.0));
        let among = fills("fills:c,20,100;p,100", image).expect("fills");
        assert_eq!(among.at(0.0, 0.0, 1.0, 1.0), (0x12_34_56, 1.0));

        assert!(fills("opacity:40", |_| ()).is_none());
    }

    #[test]
    fn draws_a_border_on_its_sides_and_at_the_corners_between_two_of_them() {
        let style = parse_style("corners:20,0,0,0 sides:tl");
        let sides = Sides::of(SHAPE_RECTANGLE, 0, &style, 200.0, 100.0).expect("sides");
        // From the top, the right, the bottom and the left
        assert!(sides.draws([1.0, 100.0, 99.0, 100.0], 2.0, true));
        assert!(!sides.draws([50.0, 1.0, 50.0, 199.0], 2.0, true));
        assert!(sides.draws([6.0, 194.0, 94.0, 6.0], 2.0, true));

        let bottom = parse_style("sides:b");
        let sides = Sides::of(SHAPE_FRAME, 0, &bottom, 200.0, 100.0).expect("sides");
        assert!(sides.draws([99.0, 200.0, 1.0, 0.0], 2.0, true));
        assert!(!sides.draws([1.0, 100.0, 99.0, 100.0], 2.0, true));
        // A rectangle's corner beside a side that is off carries no line
        let sides = Sides::of(SHAPE_RECTANGLE, 0, &bottom, 200.0, 100.0).expect("sides");
        assert!(!sides.draws([97.0, 197.0, 3.0, 3.0], 2.0, true));

        assert!(Sides::of(1, 0, &bottom, 200.0, 100.0).is_none());
    }

    #[test]
    fn outlines_a_box_by_its_own_corners_and_flips_a_figure() {
        let place = LookBox {
            x: 10.0,
            y: 10.0,
            width: 100.0,
            height: 100.0,
        };
        let top = parse_style("corners:30,30,0,0");
        let body = Body::of(SHAPE_RECTANGLE, 0, &top, place).expect("a body");
        assert!(body.distance(12.0, 12.0) > 0.0 && body.distance(12.0, 108.0) < 0.0);
        assert!(Body::of(SHAPE_RECTANGLE, 0, &StyleMore::default(), place).is_none());

        let leaned = applied_contracts::look::pack_look(applied_contracts::look::Look {
            corners: 0,
            slant: 2,
            points: 0,
            opacity: 0,
        });
        let plain = Body::of(SHAPE_RECTANGLE, leaned, &StyleMore::default(), place).expect("one");
        let flipped = Body::of(SHAPE_RECTANGLE, leaned, &parse_style("flip:h"), place);
        let flipped = flipped.expect("one");
        assert!(plain.distance(22.0, 30.0) > 0.0 && flipped.distance(22.0, 30.0) < 0.0);
        assert!((plain.distance(22.0, 30.0) - flipped.distance(98.0, 30.0)).abs() < 1e-9);
    }
}
