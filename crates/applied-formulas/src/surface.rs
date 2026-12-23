// A formula's surface (docs/specs/plots-and-algebra.md, items 8 and 15c): a function of two letters sampled over a
// grid, its heights and which way the surface faces there, and the places where it stops or breaks, found between
// the grid's nodes so that a hole or a pole is left empty and never bridged. Its places are shares of the box it
// is drawn in, so that whoever draws it needs nothing of its units; one of the page's own mesh is made of them.

use std::sync::Arc;

use crate::parse::Node;
use crate::plot::{Axis, View};

/// The most characters a block keeps of its surfaces, all together: a node of heights takes two of them, a height and
/// where it faces; one placed by two letters four, its three places and where it faces. A block's text holds 5 000.
const MOST_SIGNS: usize = 4_550;
/// The fewest nodes a side has, however many cuts its surface asks for.
const FEWEST: usize = 13;
/// How far past the box a place is still told, in boxes: a surface that leaves the box is cut at its side.
pub const PAST: f64 = 1.0;
/// Two heights this far apart, as a share of the box, may be a break: looked at more closely.
const BREAK: f64 = 0.02;
/// How many times a part between two nodes is halved to find where the surface stops or breaks.
const HALVINGS: usize = 26;
/// How far beside a node its slope is taken, as a share of the grid's side.
const BESIDE: f64 = 1e-5;
/// The most surfaces drawn at once: each has a colour of the palette, and shares the characters of the block.
pub const MOST_PARTS: usize = 4;

/// A place in the box, as shares of its sides from its lowest corner.
pub type Spot = [f64; 3];

/// How a surface is given.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Form {
    /// z = f(x, y): its nodes are evenly placed over the floor, and only their heights are its own.
    Heights,
    /// Placed by two letters, (x(u, v), y(u, v), z(u, v)).
    Placed,
}

/// Place
///
/// Usage:  a node of a surface: where it is in the box, and which way the surface faces there, of length one, in the
///         box as it is drawn.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Place {
    pub spot: Spot,
    pub faces: [f64; 3],
}

/// Cut
///
/// Usage:  where a surface stops or breaks between two nodes beside each other: which two (`edge`, those along the
///         first letter, row by row, then those along the second), how far from the first one as a share of the
///         way, and the surface's end on each side, None where there is none.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cut {
    pub edge: usize,
    pub at: f64,
    pub ends: [Option<Spot>; 2],
}

/// Part
///
/// Usage:  one surface: its nodes, row by row, the first letter going along a row, None where it has no value; its
///         cuts, by their edges' order; the lines drawn on it, for each letter where the first one is and how far
///         apart they are, as shares of the grid; and for each letter whether its two sides meet, as a ring's do.
#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub form: Form,
    pub side: usize,
    pub nodes: Vec<Option<Place>>,
    pub cuts: Vec<Cut>,
    pub net: [(f64, f64); 2],
    pub joined: [bool; 2],
}

/// Surfaces
///
/// Usage:  a `plot3d` calculated: its three axes in the units they are written in, what they are named, the range of
///         x and y and that of z in the SI's units, whether one step is as long on each axis, how it was turned,
///         and each surface with what it was written as.
#[derive(Debug, Clone, PartialEq)]
pub struct Surfaces {
    pub axes: [Axis; 3],
    pub letters: [String; 3],
    pub view: View,
    pub height: (f64, f64),
    pub equal: bool,
    pub turn: Option<(f64, f64)>,
    pub parts: Arc<[Part]>,
    pub sources: Arc<[Node]>,
}

/// Room
///
/// Usage:  the box the surfaces are drawn in, in the SI's units, and how long its sides are drawn.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Room {
    pub ends: [(f64, f64); 3],
    pub sides: [f64; 3],
}

impl Room {
    /// new
    ///
    /// Args:    ends: the box's, along x, y and z; equal: whether one step is as long on each axis
    /// Returns: it, its height half its width unless one step is as long on each
    pub fn new(ends: [(f64, f64); 3], equal: bool) -> Room {
        let long = |(low, high): (f64, f64)| high - low;
        let wide = long(ends[0]).max(long(ends[1]));
        Room {
            ends,
            sides: if equal {
                ends.map(|end| long(end) / wide)
            } else {
                [1.0, 1.0, 0.5]
            },
        }
    }

    fn share(&self, axis: usize, value: f64) -> f64 {
        let (low, high) = self.ends[axis];
        ((value - low) / (high - low)).clamp(-PAST, 1.0 + PAST)
    }

    /// Whether a place, in the SI's units, is in the box or beside it by a share of its sides.
    fn holds(&self, spot: Spot, beside: f64) -> bool {
        (0..3).all(|axis| {
            let (low, high) = self.ends[axis];
            let room = (high - low) * beside;
            (low - room..=high + room).contains(&spot[axis])
        })
    }
}

fn signs_a_node(forms: &[Form]) -> usize {
    forms
        .iter()
        .map(|form| match form {
            Form::Heights => 2,
            Form::Placed => 4,
        })
        .sum()
}

/// side_of
///
/// Args:    forms: those of the surfaces drawn together; spare: the characters their cuts take
/// Returns: how many nodes a side of each has, an odd number so that one stands in the middle
pub fn side_of(forms: &[Form], spare: usize) -> usize {
    let each = signs_a_node(forms).max(1);
    let side = (MOST_SIGNS.saturating_sub(spare) / each).isqrt();
    side.saturating_sub(usize::from(side.is_multiple_of(2)))
}

/// coarser
///
/// Args:    forms: those of the surfaces drawn; taken: the characters their cuts take; side: their nodes a side
/// Returns: the side to sample them again with when they do not fit in a block's text, 0 when none would do; None
///          when they fit
pub fn coarser(forms: &[Form], taken: usize, side: usize) -> Option<usize> {
    if signs_a_node(forms) * side * side + taken <= MOST_SIGNS {
        return None;
    }

    let next = side_of(forms, taken).min(side - 2);
    Some(if next < FEWEST { 0 } else { next })
}

/// The characters a surface's cuts take: which one, how far, and its ends.
pub fn signs_of(form: Form, cuts: &[Cut]) -> usize {
    let each = match form {
        Form::Heights => 1,
        Form::Placed => 3,
    };
    cuts.len() * (2 + 2 * each)
}

/// spread
///
/// Args:    values: those met, in any order
/// Returns: what holds them all, or most of them when a pole sends a few far away; None when there is none
pub fn spread(mut values: Vec<f64>) -> Option<(f64, f64)> {
    values.sort_by(f64::total_cmp);
    let (mut least, mut most) = (*values.first()?, *values.last()?);
    let part = |share: f64| values[((values.len() - 1) as f64 * share).round() as usize];
    let (low, high) = (part(0.05), part(0.95));

    if high > low && most - least > 8.0 * (high - low) {
        let room = (high - low) / 2.0;
        least = least.max(low - room);
        most = most.min(high + room);
    }

    Some((least, most))
}

/// step_near
///
/// Args:    least: more than zero
/// Returns: the first number at or above it that is counted by: 1, 2 or 5, times a power of ten
pub fn step_near(least: f64) -> f64 {
    let power = 10.0_f64.powf(least.log10().floor());
    [1.0, 2.0, 5.0, 10.0]
        .map(|times| times * power)
        .into_iter()
        .find(|step| *step >= least * (1.0 - 1e-9))
        .unwrap_or(10.0 * power)
}

/// rounded
///
/// Args:    ends: a range; step: what its axis is counted by
/// Returns: the range from one number of the axis to another; one with no length has a step on each side
pub fn rounded((low, high): (f64, f64), step: f64) -> (f64, f64) {
    let near = 1e-3;
    let from = (low / step + near).floor() * step;
    let to = (high / step - near).ceil() * step;

    if to - from > step * 0.5 {
        (from, to)
    } else {
        (from - step, from + step)
    }
}

/// lines_of
///
/// Args:    ends: a letter's range; turns: whether it counts no unit, and so may be an angle; most: the parts wanted
/// Returns: where the first line across it is and how far apart they are, as shares of the range: a part of π
///          when the range is one, else what an axis is counted by
pub fn lines_of((from, to): (f64, f64), turns: bool, most: f64) -> (f64, f64) {
    use std::f64::consts::PI;
    let wide = to - from;
    let twelfths = |value: f64| {
        let parts = value / PI * 12.0;
        (parts - parts.round()).abs() < 1e-6
    };
    let step = if turns && twelfths(from) && twelfths(to) {
        [12.0, 6.0, 4.0, 3.0, 2.0, 1.0]
            .into_iter()
            .map(|parts| PI / parts)
            .find(|step| wide / step <= most + 1e-6)
            .unwrap_or_else(|| PI * step_near(wide / PI / most))
    } else {
        step_near(wide / most)
    };
    let first = (from / step - 1e-9).ceil() * step;
    ((first - from) / wide, step / wide)
}

// Where a node stands between the ends of a letter's range
fn along((from, to): (f64, f64), at: usize, side: usize) -> f64 {
    from + (to - from) * at as f64 / (side - 1) as f64
}

/// A function of two letters, None where it has no value; its answer is in the SI's units.
pub type Height<'a> = dyn FnMut(f64, f64) -> Option<f64> + 'a;
/// The place two letters give, in the SI's units, None where they give none.
pub type Placing<'a> = dyn FnMut(f64, f64) -> Option<Spot> + 'a;

/// grid
///
/// Args:    ends: the two letters' ranges; side: its nodes a side; at: what stands at a place
/// Returns: what stands at each node, row by row
pub fn grid<T>(ends: [(f64, f64); 2], side: usize, at: &mut dyn FnMut(f64, f64) -> T) -> Vec<T> {
    let mut nodes = Vec::with_capacity(side * side);

    for row in 0..side {
        let v = along(ends[1], row, side);

        for column in 0..side {
            nodes.push(at(along(ends[0], column, side), v));
        }
    }

    nodes
}

/// heights
///
/// Args:    values: a function's at each node of the grid; room: the box; value: the function
/// Returns: its surface, the lines on it left to its axes' numbers
pub fn heights(values: &[Option<f64>], side: usize, room: &Room, value: &mut Height<'_>) -> Part {
    let ends = [room.ends[0], room.ends[1]];
    let (low, high) = room.ends[2];
    let tall = high - low;
    let step = ends.map(|(from, to)| (to - from) * BESIDE);
    let mut nodes = Vec::with_capacity(values.len());

    for (nth, z) in values.iter().enumerate() {
        let Some(z) = *z else {
            nodes.push(None);
            continue;
        };
        let shares = [nth % side, nth / side].map(|at| at as f64 / (side - 1) as f64);
        let x = along(ends[0], nth % side, side);
        let y = along(ends[1], nth / side, side);
        // How much it rises along each side of the box, both drawn at their length
        let rise =
            [(step[0], 0.0), (0.0, step[1])].map(|(dx, dy)| {
                let after = value(x + dx, y + dy).map(|next| (next - z) / tall / BESIDE);
                let before = value(x - dx, y - dy).map(|last| (z - last) / tall / BESIDE);
                match (before, after) {
                    // A break right beside the node: the side that goes on smoothly tells
                    (Some(a), Some(b)) if (a - b).abs() * BESIDE > BREAK / 2.0 => {
                        if a.abs() < b.abs() { a } else { b }
                    }
                    (Some(a), Some(b)) => f64::midpoint(a, b),
                    (one, other) => one.or(other).unwrap_or(0.0),
                }
            });
        let faces = [
            -rise[0] * room.sides[2] / room.sides[0],
            -rise[1] * room.sides[2] / room.sides[1],
            1.0,
        ];
        nodes.push(Some(Place {
            spot: [shares[0], shares[1], room.share(2, z)],
            faces: unit(faces).unwrap_or([0.0, 0.0, 1.0]),
        }));
    }

    let mut at = |u: f64, v: f64| value(u, v).map(|z| [u, v, z]);
    let known: Vec<Option<Spot>> = values.iter().map(|z| z.map(|z| [0.0, 0.0, z])).collect();
    let cuts = cuts(&known, side, ends, room, 2..3, &mut at);
    Part {
        form: Form::Heights,
        side,
        nodes,
        cuts,
        net: [(0.0, 0.0); 2],
        joined: [false; 2],
    }
}

/// placed
///
/// Args:    ends: its two letters' ranges; spots: the places at each node of the grid; room: the box; net: the lines
///          on it; place: the function
/// Returns: its surface, facing up where most of it may, outwards else
pub fn placed(
    ends: [(f64, f64); 2],
    spots: &[Option<Spot>],
    side: usize,
    room: &Room,
    net: [(f64, f64); 2],
    place: &mut Placing<'_>,
) -> Part {
    let long = room.ends.map(|(low, high)| high - low);
    // As it is drawn: each side of the box at its length
    let drawn = |spot: Spot| [0, 1, 2].map(|axis| spot[axis] / long[axis] * room.sides[axis]);
    let step = ends.map(|(from, to)| (to - from) * BESIDE);
    let mut nodes: Vec<Option<Place>> = Vec::with_capacity(spots.len());

    for (nth, spot) in spots.iter().enumerate() {
        let Some(spot) = *spot else {
            nodes.push(None);
            continue;
        };
        let u = along(ends[0], nth % side, side);
        let v = along(ends[1], nth / side, side);
        let mut faces = None;

        // At a pole, as a sphere's, one letter moves nothing: the face is taken a little inside
        for (u, v) in [(u, v), inside((u, v), ends)] {
            let mut way = |du: f64, dv: f64| -> Option<[f64; 3]> {
                let here = drawn(place(u, v)?);
                let after = place(u + du, v + dv).map(drawn);
                let before = place(u - du, v - dv).map(drawn);
                Some(match (before, after) {
                    (Some(a), Some(b)) => less(b, a),
                    (Some(a), None) => less(here, a),
                    (None, Some(b)) => less(b, here),
                    (None, None) => [0.0; 3],
                })
            };
            let (Some(a), Some(b)) = (way(step[0], 0.0), way(0.0, step[1])) else {
                continue;
            };
            let across = cross(a, b);

            // One of the two ways is nothing beside the other
            if dot(across, across).sqrt() > 1e-12 && far(a).min(far(b)) > 1e-4 * far(a).max(far(b))
            {
                faces = unit(across);
                break;
            }
        }

        nodes.push(Some(Place {
            spot: [0, 1, 2].map(|axis| room.share(axis, spot[axis])),
            faces: faces.unwrap_or([0.0, 0.0, 1.0]),
        }));
    }

    turned_out(&mut nodes);
    let cuts = cuts(spots, side, ends, room, 0..3, place);
    let near = |a: Option<Spot>, b: Option<Spot>| match (a, b) {
        (Some(a), Some(b)) => far(less(drawn(a), drawn(b))) < 1e-6,
        (None, None) => true,
        _ => false,
    };
    // A side meets the one across, or is a single place
    let last = side - 1;
    let across = |at: usize| (spots[at * side], spots[at * side + last]);
    let up = |at: usize| (spots[at], spots[last * side + at]);
    let meets = |of: &dyn Fn(usize) -> (Option<Spot>, Option<Spot>)| {
        let ends: Vec<_> = (0..side).map(of).collect();
        ends.iter().all(|(a, b)| near(*a, *b))
            || (ends.iter().all(|(a, _)| near(*a, ends[0].0))
                && ends.iter().all(|(_, b)| near(*b, ends[0].1)))
    };
    let joined = [meets(&across), meets(&up)];

    Part {
        form: Form::Placed,
        side,
        nodes,
        cuts,
        net,
        joined,
    }
}

// A place a little inside its ranges
fn inside((u, v): (f64, f64), ends: [(f64, f64); 2]) -> (f64, f64) {
    let to = |at: f64, (from, to): (f64, f64)| at + (f64::midpoint(from, to) - at) * 2e-3;
    (to(u, ends[0]), to(v, ends[1]))
}

// The faces of a surface placed by two letters, all turned round when they look the wrong way: up when most of it may
// be seen from above, else away from its middle, as a tube's
fn turned_out(nodes: &mut [Option<Place>]) {
    let all: Vec<Place> = nodes.iter().flatten().copied().collect();

    if all.is_empty() {
        return;
    }

    let count = all.len() as f64;
    let middle = [0, 1, 2].map(|axis| all.iter().map(|one| one.spot[axis]).sum::<f64>() / count);
    let out: f64 = all
        .iter()
        .map(|one| dot(one.faces, less(one.spot, middle)))
        .sum();
    let up: f64 = all.iter().map(|one| one.faces[2]).sum();
    let wrong = if up.abs() > 0.1 * count {
        up < 0.0
    } else {
        out < 0.0
    };

    if wrong {
        for one in nodes.iter_mut().flatten() {
            one.faces = one.faces.map(|side| -side);
        }
    }
}

// Where the surface stops or breaks between two nodes beside each other. `axes` are those that tell a break
fn cuts(
    spots: &[Option<Spot>],
    side: usize,
    ends: [(f64, f64); 2],
    room: &Room,
    axes: std::ops::Range<usize>,
    place: &mut Placing<'_>,
) -> Vec<Cut> {
    let long = room.ends.map(|(low, high)| high - low);
    let apart = |a: Spot, b: Spot| {
        axes.clone()
            .map(|axis| ((a[axis] - b[axis]) / long[axis]).abs())
            .fold(0.0, f64::max)
    };
    // Whether both are past the same side of the box: nothing between them is seen
    let unseen = |a: Spot, b: Spot| {
        axes.clone().any(|axis| {
            let (low, high) = room.ends[axis];
            let past = [low - long[axis] * 0.5, high + long[axis] * 0.5];
            (a[axis] < past[0] && b[axis] < past[0]) || (a[axis] > past[1] && b[axis] > past[1])
        })
    };
    let told = |spot: Spot| [0, 1, 2].map(|axis| room.share(axis, spot[axis]));
    let mut cuts = Vec::new();
    let across = side * (side - 1);

    for edge in 0..2 * across {
        let (column, row, along_u) = if edge < across {
            (edge % (side - 1), edge / (side - 1), true)
        } else {
            ((edge - across) % side, (edge - across) / side, false)
        };
        let from = row * side + column;
        let to = from + if along_u { 1 } else { side };
        let (a, b) = (spots[from], spots[to]);
        let mut at = |share: f64| {
            let (u, v) = (along(ends[0], column, side), along(ends[1], row, side));
            if along_u {
                place(u + (along(ends[0], column + 1, side) - u) * share, v)
            } else {
                place(u, v + (along(ends[1], row + 1, side) - v) * share)
            }
        };
        let (mut low, mut high) = (0.0, 1.0);
        let (mut first, mut last) = match (a, b) {
            (None, None) => continue,
            (Some(one), Some(other)) => {
                let middle = at(0.5);
                let bends = middle.is_none_or(|middle| {
                    apart(middle, one).max(apart(middle, other)) > apart(one, other).max(BREAK)
                });

                if unseen(one, other) || !(bends || apart(one, other) > BREAK) {
                    continue;
                }

                // A pole, or a gap, between two nodes as high as each other: gone to
                if bends {
                    match middle {
                        Some(middle) if apart(middle, one) > apart(middle, other) => high = 0.5,
                        Some(_) => low = 0.5,
                        None => {
                            // The surface's end on each side of it
                            let left = end_near(one, (0.0, 0.5), &mut at);
                            let right = end_near(other, (1.0, 0.5), &mut at);
                            cuts.push(Cut {
                                edge,
                                at: f64::midpoint(left.0, right.0),
                                ends: [Some(told(left.1)), Some(told(right.1))],
                            });
                            continue;
                        }
                    }

                    if low > 0.0 { (middle, b) } else { (a, middle) }
                } else {
                    (a, b)
                }
            }
            (Some(one), None) => {
                let end = end_near(one, (0.0, 1.0), &mut at);
                cuts.push(Cut {
                    edge,
                    at: end.0,
                    ends: [Some(told(end.1)), None],
                });
                continue;
            }
            (None, Some(other)) => {
                let end = end_near(other, (1.0, 0.0), &mut at);
                cuts.push(Cut {
                    edge,
                    at: end.0,
                    ends: [None, Some(told(end.1))],
                });
                continue;
            }
        };

        // The half that jumps, until it is too short to be a slope
        for _ in 0..HALVINGS {
            let middle = f64::midpoint(low, high);
            let Some(spot) = at(middle) else {
                break;
            };
            let (Some(one), Some(other)) = (first, last) else {
                break;
            };

            if apart(one, spot) >= apart(spot, other) {
                (high, last) = (middle, Some(spot));
            } else {
                (low, first) = (middle, Some(spot));
            }

            if let (Some(one), Some(other)) = (first, last)
                && apart(one, other) < BREAK / 4.0
            {
                break;
            }
        }

        if let (Some(one), Some(other)) = (first, last)
            && apart(one, other) > BREAK
        {
            cuts.push(Cut {
                edge,
                at: f64::midpoint(low, high),
                ends: [Some(told(one)), Some(told(other))],
            });
        }
    }

    cuts
}

// The last place that has a value, going from one that has to one that has none
fn end_near(
    known: Spot,
    (mut has, mut none): (f64, f64),
    at: &mut dyn FnMut(f64) -> Option<Spot>,
) -> (f64, Spot) {
    let mut last = known;

    for _ in 0..HALVINGS {
        let middle = f64::midpoint(has, none);

        match at(middle) {
            Some(spot) => (has, last) = (middle, spot),
            None => none = middle,
        }
    }

    (has, last)
}

/// seen_part
///
/// Args:    ends: two letters' ranges; spots: the places at each node of a grid; room: the box
/// Returns: the part of the ranges whose surface is in the box, when it is much less than the whole; None else
pub fn seen_part(
    ends: [(f64, f64); 2],
    spots: &[Option<Spot>],
    side: usize,
    room: &Room,
) -> Option<[(f64, f64); 2]> {
    let mut seen = [(usize::MAX, 0); 2];

    for (nth, spot) in spots.iter().enumerate() {
        if spot.is_some_and(|spot| room.holds(spot, 0.05)) {
            for (own, at) in seen.iter_mut().zip([nth % side, nth / side]) {
                *own = (own.0.min(at), own.1.max(at));
            }
        }
    }

    if seen[0].0 == usize::MAX {
        return None;
    }

    let part = [0, 1].map(|letter| {
        let (first, last) = seen[letter];
        (
            along(ends[letter], first.saturating_sub(1), side),
            along(ends[letter], (last + 1).min(side - 1), side),
        )
    });
    let share: f64 = (0..2)
        .map(|letter| (part[letter].1 - part[letter].0) / (ends[letter].1 - ends[letter].0))
        .product();
    (share < 0.6).then_some(part)
}

fn less(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn far(a: [f64; 3]) -> f64 {
    dot(a, a).sqrt()
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn unit(a: [f64; 3]) -> Option<[f64; 3]> {
    let long = far(a);
    (long.is_finite() && long > 0.0).then(|| a.map(|side| side / long))
}
