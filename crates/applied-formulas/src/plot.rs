// A formula's curve (docs/specs/plots-and-algebra.md, items 8 to 11): a function sampled over a range, more
// points where it bends, its line cut where it breaks (a pole, a gap, a step), then only the points its shape
// needs. Its places are shares of the view, from its bottom-left corner, so that whoever draws it needs
// nothing of its units; what is above or under the view is cut off here.

use std::sync::Arc;

use crate::charts::{Name, Piece};
use crate::parse::Node;

/// The points taken at first, evenly: enough that a wave's every turn is met.
const FIRST: usize = 512;
/// How many times a part between two points is halved, where the curve bends or breaks.
const HALVINGS: u8 = 10;
/// How far from its line's middle a curve may be, as a share of the view, before it is halved.
const BEND: f64 = 1.0 / 2_000.0;
/// Two values this far apart, as a share of the view, on a part halved to its end, are no line: a break.
const BREAK: f64 = 0.02;
/// How far from a curve its line may be once its needless points are gone, as a share of the view.
const NEAR: f64 = 1.0 / 3_000.0;
/// The most points a plot keeps, all its curves together.
pub(crate) const MOST_POINTS: usize = 2_000;
/// The room over and under the curves, as a share of their height.
const ROOM: f64 = 0.08;

/// Axis
///
/// Usage:  one side of a plot's view: its two ends in the unit it is written in, and that unit, "" for none.
#[derive(Debug, Clone, PartialEq)]
pub struct Axis {
    pub from: f64,
    pub to: f64,
    pub unit: String,
}

/// A line drawn without a break: its points, as shares of the view from its bottom-left corner.
pub type Stretch = Vec<(f64, f64)>;

/// Plot
///
/// Usage:  a plot calculated: its two axes, each curve's stretches, what it was written as, one a curve, the letter
///         of its range, and the places marked on it.
#[derive(Debug, Clone, PartialEq)]
pub struct Plot {
    pub x: Axis,
    pub y: Axis,
    /// The range and the height shown, in the SI's units.
    pub view: View,
    pub curves: Arc<[Vec<Stretch>]>,
    pub sources: Arc<[Node]>,
    pub letter: String,
    pub marks: Arc<[Mark]>,
    /// What is drawn of lists, after the curves, its points as shares of the view (charts.rs).
    pub pieces: Arc<[Piece]>,
    /// The places named along x, in its axis's numbers: they take the place of its numbers.
    pub labels: Arc<[(f64, Name)]>,
    /// What x and y are, when a list says it.
    pub titles: (Option<Name>, Option<Name>),
    /// The part of the view its shapes ask for, left, right, bottom and top as shares of it, when one step across is to
    /// be as long as one up: whoever draws it shows this part and what the block's own shape adds around.
    pub focus: Option<[f64; 4]>,
}

/// View
///
/// Usage:  what a plot shows: the ends of its range and those of its height, in the SI's units.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct View {
    pub x: (f64, f64),
    pub y: (f64, f64),
}

/// The least a view's side may be beside its distance from zero: numbers have no more digits than that to tell two
/// places apart.
const LEAST_SIDE: f64 = 1e-9;

impl View {
    /// A view whose sides can be drawn, None for one turned round, endless or too narrow.
    pub fn new([left, right, bottom, top]: [f64; 4]) -> Option<Self> {
        let drawn = |low: f64, high: f64| {
            (high - low).is_finite() && high - low > low.abs().max(high.abs()) * LEAST_SIDE
        };
        (drawn(left, right) && drawn(bottom, top)).then_some(Self {
            x: (left, right),
            y: (bottom, top),
        })
    }

    /// Its ends: left, right, bottom, top.
    pub fn ends(&self) -> [f64; 4] {
        [self.x.0, self.x.1, self.y.0, self.y.1]
    }
}

/// Sight
///
/// Usage:  how a plot was left: the view it was moved to, None for its formula's own range, and how far a surface was
///         turned round and tilted, in radians, None for as it is drawn at first.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Sight {
    pub view: Option<View>,
    pub turn: Option<(f64, f64)>,
}

impl Sight {
    /// new
    ///
    /// Args:    ends: a view's four, then, for a surface turned, its turn and its tilt, the four then being None when only
    ///          the turn was changed
    /// Returns: it; None for one that cannot be drawn
    pub fn new(ends: &[Option<f64>]) -> Option<Self> {
        let (four, turn) = match ends {
            [_, _, _, _] => (ends, None),
            [four @ .., Some(turn), Some(tilt)] if four.len() == 4 => {
                let tilts = (0.0..=std::f64::consts::FRAC_PI_2 + 1e-9).contains(tilt);

                if !turn.is_finite() || !tilts {
                    return None;
                }

                (four, Some((*turn, *tilt)))
            }
            _ => return None,
        };
        let view = match four {
            [None, None, None, None] if turn.is_some() => None,
            [Some(left), Some(right), Some(bottom), Some(top)] => {
                Some(View::new([*left, *right, *bottom, *top])?)
            }
            _ => return None,
        };
        Some(Self { view, turn })
    }

    /// What `new` takes: four ends, or six numbers.
    pub fn ends(&self) -> Vec<Option<f64>> {
        let mut ends = self
            .view
            .map_or_else(|| vec![None; 4], |view| view.ends().map(Some).to_vec());

        if let Some((turn, tilt)) = self.turn {
            ends.extend([Some(turn), Some(tilt)]);
        }

        ends
    }
}

/// Kept
///
/// Usage:  what a plot keeps of a view whatever its curves ask for: its range, its height, each or neither; for a surface
///         the ranges of the floor, how it was turned, and the height it is held at while a value it reads is dragged.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Kept {
    pub x: Option<(f64, f64)>,
    pub y: Option<(f64, f64)>,
    pub turn: Option<(f64, f64)>,
    pub tall: Option<(f64, f64)>,
}

/// Mark
///
/// Usage:  a place marked on a plot (item 12): the values it stands at, in its axes' units, and the curve it is
///         on, from 0, None where two curves meet.
#[derive(Debug, Clone, PartialEq)]
pub struct Mark {
    pub x: f64,
    pub y: f64,
    pub curve: Option<usize>,
    /// What x and y are exactly, √2, when the algebra knows it and their figures do not say it.
    pub exact: [Option<String>; 2],
}

/// What a plot is asked to mark: plot(f, g, roots, extrema, intersections).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Marked {
    Roots,
    Extrema,
    Intersections,
}

impl Marked {
    /// The marks a word of a plot asks for, None for another word.
    pub fn named(word: &str) -> Option<Self> {
        Some(match word {
            "roots" => Self::Roots,
            "extrema" => Self::Extrema,
            "intersections" => Self::Intersections,
            _ => return None,
        })
    }
}

/// A curve's points taken evenly: where, and its value there, None where it has none.
pub type Samples = Vec<(f64, Option<f64>)>;

/// The places a curve is first calculated at, from one end of the range to the other.
pub fn first_places(from: f64, to: f64) -> impl Iterator<Item = f64> {
    (0..=FIRST).map(move |at| from + (to - from) * at as f64 / FIRST as f64)
}

/// height
///
/// Args:    curves: each one's first samples
/// Returns: the view's bottom and top: what holds every value and some room, or most of them when a pole
///          sends a few far away; None when there is no value at all
pub fn height(curves: &[Samples]) -> Option<(f64, f64)> {
    let mut values: Vec<f64> = curves
        .iter()
        .flatten()
        .filter_map(|(_, value)| *value)
        .collect();
    values.sort_by(f64::total_cmp);
    let (mut least, mut most) = (*values.first()?, *values.last()?);
    let part = |share: f64| values[((values.len() - 1) as f64 * share).round() as usize];
    let (low, high) = (part(0.05), part(0.95));

    // A pole: nineteen values in twenty are seen, and as much again around them
    if high > low && most - least > 8.0 * (high - low) {
        let room = (high - low) / 2.0;
        least = least.max(low - room);
        most = most.min(high + room);
    }

    // A level line stands in the middle
    let room = if most - least > 1e-12 * most.abs().max(least.abs()) {
        (most - least) * ROOM
    } else {
        most.abs().max(1.0) / 2.0
    };

    Some((least - room, most + room))
}

/// curve
///
/// Args:    first: its first samples; view: the bottom and the top; most: the points it may have; value: the function
/// Returns: its stretches within the view
pub fn curve(
    first: &Samples,
    (bottom, top): (f64, f64),
    most: usize,
    value: &mut dyn FnMut(f64) -> Option<f64>,
) -> Vec<Stretch> {
    let (Some(&(from, _)), Some(&(to, _))) = (first.first(), first.last()) else {
        return Vec::new();
    };
    let across = |x: f64| (x - from) / (to - from);
    let up = |y: f64| (y - bottom) / (top - bottom);
    let mut finder = Finder {
        value: &mut |share| value(from + (to - from) * share).map(up),
        lines: Vec::new(),
        line: Vec::new(),
        points: 0,
    };
    let mut last: Option<Point> = None;

    for &(x, y) in first {
        let next = (across(x), y.map(up));

        if let Some(last) = last {
            finder.part(last, next, HALVINGS);
        }

        last = Some(next);
    }

    finder.lift();
    let mut near = NEAR;

    loop {
        let lines: Vec<Stretch> = finder
            .lines
            .iter()
            .flat_map(|line| within(line))
            .map(|line| thinned(&line, near))
            .collect();

        let points: usize = lines.iter().map(Vec::len).sum();

        if points <= most {
            return lines;
        }

        // A wave too tight to be seen: a point in so many, a band of ink all the same
        if near > 0.1 {
            let each = points.div_ceil(most - 2 * lines.len().min(most / 4)) + 1;
            return lines
                .into_iter()
                .take(most / 4)
                .map(|line| {
                    let end = line.last().copied();
                    line.into_iter().step_by(each).chain(end).collect()
                })
                .collect();
        }

        near *= 2.0;
    }
}

/// The most marks of one kind on a curve: more would hide it.
const MOST_MARKS: usize = 100;

/// roots
///
/// Args:    first: a curve's first samples; value: its function; tall: the view's height
/// Returns: where it is zero: where it changes sign without a break, and where it only touches zero
pub fn roots(first: &Samples, value: &mut dyn FnMut(f64) -> Option<f64>, tall: f64) -> Vec<f64> {
    let mut found = Vec::new();

    for (at, &(x, y)) in first.iter().enumerate() {
        let before = at.checked_sub(1).and_then(|at| first[at].1);

        // Zero all along is no root
        if y == Some(0.0) {
            let after = first.get(at + 1).and_then(|next| next.1);

            if before != Some(0.0) && after != Some(0.0) {
                found.push(x);
            }

            continue;
        }

        let (Some(low), Some(high)) = (before, y) else {
            continue;
        };

        if low * high < 0.0
            && let Some(root) = crossing((first[at - 1].0, low), x, value)
        {
            found.push(root);
        }
    }

    // A curve that only touches zero turns there
    for (x, y) in extrema(first, value, tall) {
        if y.abs() < tall * 1e-9 && y != 0.0 {
            found.push(x);
        }
    }

    found.sort_by(f64::total_cmp);
    found.dedup_by(|a, b| (*a - *b).abs() < width_of(first) * 1e-9);
    found.truncate(MOST_MARKS);
    found
}

/// extrema
///
/// Args:    first: a curve's first samples; value: its function; tall: the view's height
/// Returns: where it turns, and its value there: its highest and lowest places, not its ends nor its breaks
pub fn extrema(
    first: &Samples,
    value: &mut dyn FnMut(f64) -> Option<f64>,
    tall: f64,
) -> Vec<(f64, f64)> {
    let mut found = Vec::new();
    let near = width_of(first) * 1e-7;

    for at in 1..first.len().saturating_sub(1) {
        let (Some(before), Some(here), Some(after)) =
            (first[at - 1].1, first[at].1, first[at + 1].1)
        else {
            continue;
        };
        // Two samples as high as each other around the top: the first of them is taken
        let beyond = first.get(at + 2).and_then(|next| next.1);
        let turns = |up: f64| {
            let (rise, fall) = (up * (here - before), up * (here - after));
            rise > 0.0
                && (fall > 0.0 || fall == 0.0 && beyond.is_some_and(|y| up * (here - y) > 0.0))
                && rise.max(fall) > tall * 1e-9
        };
        let up = if turns(1.0) {
            1.0
        } else if turns(-1.0) {
            -1.0
        } else {
            continue;
        };
        let to = if here == after {
            first.get(at + 2).map_or(first[at + 1].0, |next| next.0)
        } else {
            first[at + 1].0
        };

        let Some((x, y)) = turn(first[at - 1].0, to, up, value) else {
            continue;
        };

        // A break or a pole: its values are far from it on one side
        let whole = [x - near, x + near]
            .iter()
            .all(|&x| value(x).is_some_and(|beside| (beside - y).abs() < tall * 1e-3));

        if whole {
            // A sample may stand on it exactly
            let exact = up * (here - y) >= -tall * 1e-12;
            found.push(if exact { (first[at].0, here) } else { (x, y) });
        }

        if found.len() >= MOST_MARKS {
            break;
        }
    }

    found
}

fn width_of(first: &Samples) -> f64 {
    match (first.first(), first.last()) {
        (Some((from, _)), Some((to, _))) => to - from,
        _ => 0.0,
    }
}

// Where a value goes through zero between two places of opposite signs, None when it jumps over it
fn crossing(
    (mut a, mut low): (f64, f64),
    mut b: f64,
    value: &mut dyn FnMut(f64) -> Option<f64>,
) -> Option<f64> {
    let mut high = value(b)?;
    let far = low.abs().max(high.abs());

    for _ in 0..60 {
        let middle = f64::midpoint(a, b);

        if middle <= a || middle >= b {
            break;
        }

        let y = value(middle)?;

        if y == 0.0 {
            return Some(middle);
        }

        if (y < 0.0) == (low < 0.0) {
            (a, low) = (middle, y);
        } else {
            (b, high) = (middle, y);
        }
    }

    // On both sides of a root the values are nothing beside what they were; at a break one of them is not
    (low.abs().max(high.abs()) < far * 1e-3).then(|| if low.abs() < high.abs() { a } else { b })
}

// The highest place between two, or the lowest when `up` is -1 (the golden section's search)
fn turn(
    mut a: f64,
    mut b: f64,
    up: f64,
    value: &mut dyn FnMut(f64) -> Option<f64>,
) -> Option<(f64, f64)> {
    let share = (5.0_f64.sqrt() - 1.0) / 2.0;
    let (mut c, mut d) = (b - (b - a) * share, a + (b - a) * share);
    let (mut at_c, mut at_d) = (up * value(c)?, up * value(d)?);

    for _ in 0..40 {
        if at_c > at_d {
            (b, d, at_d) = (d, c, at_c);
            c = b - (b - a) * share;
            at_c = up * value(c)?;
        } else {
            (a, c, at_c) = (c, d, at_d);
            d = a + (b - a) * share;
            at_d = up * value(d)?;
        }
    }

    let x = f64::midpoint(a, b);
    Some((x, value(x)?))
}

// A place and its value, both shares of the view
type Point = (f64, Option<f64>);

struct Finder<'a> {
    value: &'a mut dyn FnMut(f64) -> Option<f64>,
    lines: Vec<Stretch>,
    line: Stretch,
    // The points halving has added, held so that a curve that never settles ends
    points: usize,
}

impl Finder<'_> {
    // The pen lifted: the line drawn so far is one stretch
    fn lift(&mut self) {
        let line = std::mem::take(&mut self.line);

        if line.len() > 1 {
            self.lines.push(line);
        }
    }

    // The curve from a point to the next, halved while it bends or breaks between them
    fn part(&mut self, a: Point, b: Point, left: u8) {
        let more = left > 0 && self.points < 20 * MOST_POINTS;

        match (a.1, b.1) {
            (None, None) => {}
            (Some(low), Some(high)) => {
                // Both over the view, or both under: nothing of it is seen
                let unseen = (low > 1.5 && high > 1.5) || (low < -0.5 && high < -0.5);

                if more && !unseen {
                    let middle = self.at(a, b);
                    let bent = middle
                        .1
                        .is_none_or(|y| (y - f64::midpoint(low, high)).abs() > BEND);

                    if bent {
                        self.part(a, middle, left - 1);
                        self.part(middle, b, left - 1);
                        return;
                    }
                } else if !unseen && (high - low).abs() > BREAK {
                    self.push((a.0, low));
                    self.lift();
                    self.push((b.0, high));
                    return;
                }

                self.push((a.0, low));
                self.push((b.0, high));
            }
            // It starts or ends between the two: the nearer to there, the better
            _ if more => {
                let middle = self.at(a, b);
                self.part(a, middle, left - 1);
                self.part(middle, b, left - 1);
            }
            (Some(low), None) => {
                self.push((a.0, low));
                self.lift();
            }
            (None, Some(high)) => {
                self.lift();
                self.push((b.0, high));
            }
        }
    }

    fn at(&mut self, a: Point, b: Point) -> Point {
        self.points += 1;
        let x = f64::midpoint(a.0, b.0);
        (x, (self.value)(x))
    }

    fn push(&mut self, point: (f64, f64)) {
        if self.line.last() != Some(&point) {
            self.line.push(point);
        }
    }
}

// The parts of a line between the view's bottom and top, each cut where it crosses them
pub(crate) fn within(line: &[(f64, f64)]) -> Vec<Stretch> {
    let mut parts = Vec::new();
    let mut part: Stretch = Vec::new();

    for pair in line.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let rise = b.1 - a.1;
        // The share of the way where the line comes in, and where it goes out
        let (mut enters, mut leaves) = (0.0_f64, 1.0_f64);

        if rise == 0.0 {
            if !(0.0..=1.0).contains(&a.1) {
                leaves = -1.0;
            }
        } else {
            let (low, high) = (-a.1 / rise, (1.0 - a.1) / rise);
            enters = enters.max(low.min(high));
            leaves = leaves.min(low.max(high));
        }

        if enters > leaves {
            continue;
        }

        let on = |share: f64| (a.0 + (b.0 - a.0) * share, a.1 + rise * share);

        if part.is_empty() || enters > 0.0 {
            if part.len() > 1 {
                parts.push(std::mem::take(&mut part));
            }

            part = vec![on(enters)];
        }

        part.push(on(leaves));

        if leaves < 1.0 {
            parts.push(std::mem::take(&mut part));
        }
    }

    if part.len() > 1 {
        parts.push(part);
    }

    parts
}

// A line without the points it does without: those left are within `near` of it (Douglas and Peucker's)
pub(crate) fn thinned(line: &[(f64, f64)], near: f64) -> Stretch {
    let mut kept = vec![false; line.len()];
    let mut parts = vec![(0, line.len() - 1)];
    kept[0] = true;
    kept[line.len() - 1] = true;

    while let Some((from, to)) = parts.pop() {
        let (a, b) = (line[from], line[to]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        // From the part itself, not the line it is on: a loop comes back to where it starts
        let length = (dx * dx + dy * dy).max(1e-24);
        let farthest = (from + 1..to)
            .map(|at| {
                let (x, y) = (line[at].0 - a.0, line[at].1 - a.1);
                let along = ((x * dx + y * dy) / length).clamp(0.0, 1.0);
                (at, (x - along * dx).hypot(y - along * dy))
            })
            .max_by(|one, other| one.1.total_cmp(&other.1));

        if let Some((at, far)) = farthest
            && far > near
        {
            kept[at] = true;
            parts.push((from, at));
            parts.push((at, to));
        }
    }

    line.iter()
        .zip(kept)
        .filter_map(|(point, kept)| kept.then_some(*point))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drawn(from: f64, to: f64, f: fn(f64) -> f64) -> (Vec<Stretch>, (f64, f64)) {
        let mut value = |x: f64| Some(f(x)).filter(|y| y.is_finite());
        let first: Samples = first_places(from, to).map(|x| (x, value(x))).collect();
        let view = height(std::slice::from_ref(&first)).unwrap();
        (curve(&first, view, MOST_POINTS, &mut value), view)
    }

    #[test]
    fn a_straight_line_is_its_two_ends() {
        let (lines, _) = drawn(-10.0, 10.0, |x| 2.0 * x + 1.0);
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].len(), 2);
    }

    #[test]
    fn a_wave_is_one_line_of_few_points_near_it() {
        let (lines, (bottom, top)) = drawn(-10.0, 10.0, f64::sin);
        assert_eq!(lines.len(), 1);
        assert!(lines[0].len() < 200, "{}", lines[0].len());

        for (x, y) in &lines[0] {
            let own = (x * 20.0 - 10.0).sin();
            assert!((bottom + y * (top - bottom) - own).abs() < 1e-6);
        }
    }

    #[test]
    fn a_pole_cuts_the_line_and_leaves_the_rest_readable() {
        let (lines, (bottom, top)) = drawn(-10.0, 10.0, |x| 1.0 / x);
        assert_eq!(lines.len(), 2);
        assert!(top < 5.0 && bottom > -5.0, "{bottom} {top}");
        // Each branch goes to the view's edge
        assert!((lines[0].last().unwrap().1).abs() < 1e-9);
        assert!((lines[1][0].1 - 1.0).abs() < 1e-9);
        assert_eq!(drawn(0.0, 10.0, f64::tan).0.len(), 4);
    }

    #[test]
    fn a_step_is_a_break_and_a_steep_root_is_not() {
        assert_eq!(drawn(0.0, 3.5, f64::floor).0.len(), 4);
        assert_eq!(drawn(-10.0, 10.0, f64::cbrt).0.len(), 1);
    }

    #[test]
    fn a_curve_starts_where_it_has_a_value() {
        let (lines, _) = drawn(-10.0, 10.0, f64::sqrt);
        assert_eq!(lines.len(), 1);
        assert!((lines[0][0].0 - 0.5).abs() < 1e-4);
    }

    #[test]
    fn a_level_line_stands_in_the_middle() {
        let (lines, _) = drawn(0.0, 1.0, |_| 3.0);
        assert!((lines[0][0].1 - 0.5).abs() < 1e-9);
        assert!(height(&[]).is_none());
    }

    fn first(from: f64, to: f64, f: fn(f64) -> f64) -> (Samples, impl FnMut(f64) -> Option<f64>) {
        let value = move |x: f64| Some(f(x)).filter(|y| y.is_finite());
        (
            first_places(from, to).map(|x| (x, value(x))).collect(),
            value,
        )
    }

    fn roots_of(from: f64, to: f64, f: fn(f64) -> f64) -> Vec<f64> {
        let (first, mut value) = first(from, to, f);
        roots(&first, &mut value, 1.0)
    }

    #[test]
    fn a_root_is_found_and_a_pole_is_none() {
        let two = roots_of(-3.0, 3.1, |x| x * x - 2.0);
        assert_eq!(two.len(), 2);
        assert!((two[1] - 2.0_f64.sqrt()).abs() < 1e-12);
        assert!(roots_of(-3.0, 3.1, |x| 1.0 / x).is_empty());
        assert!(roots_of(-3.0, 3.1, |x| x.floor() + 0.5).is_empty());
        assert!(roots_of(-3.0, 3.1, |_| 0.0).is_empty());
        // Only touched, on a sample and between two
        assert_eq!(roots_of(-1.0, 1.0, |x| x * x), [0.0]);
        assert_eq!(roots_of(-1.0, 1.0, |x| (x - 0.3).powi(2)).len(), 1);
    }

    #[test]
    fn a_turn_is_found_and_a_break_is_none() {
        let turns = |f| {
            let (first, mut value) = first(-3.0, 3.1, f);
            extrema(&first, &mut value, 2.0)
        };
        let wave = turns(f64::sin);
        assert_eq!(wave.len(), 2);
        assert!((wave[1].0 - std::f64::consts::FRAC_PI_2).abs() < 1e-6);
        assert!((wave[1].1 - 1.0).abs() < 1e-12);
        assert_eq!(turns(f64::abs).len(), 1);
        assert!(turns(|x| x - x.floor()).is_empty());
        assert!(turns(|x| 1.0 / (x * x)).is_empty());
        assert!(turns(|_| 1.0).is_empty());
        assert!(turns(|x| x).is_empty());
    }

    #[test]
    fn a_curve_that_never_settles_is_held() {
        let (lines, _) = drawn(-10.0, 10.0, |x| (400.0 * x * x).sin());
        assert!(lines.iter().map(Vec::len).sum::<usize>() <= MOST_POINTS);
    }
}
