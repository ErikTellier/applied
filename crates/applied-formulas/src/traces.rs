// The curves of a plot that are no function of x (docs/specs/plots-and-algebra.md, item 8): a path followed by a
// letter, (x(t), y(t)) or polar, the points where an equation holds, and the region where an inequality does. Only
// numbers here, in the data's own: eval.rs reads the formulas and their units, charts.rs cuts to the view.

use std::collections::HashMap;

use crate::plot::{Stretch, View};

/// The places a path is first calculated at, evenly along its letter.
pub const PATH_PLACES: usize = 768;
/// How many times a part of a path is halved where it bends or ends.
const HALVINGS: u8 = 9;
/// How far a path may be from its line's middle, and what is no line but a jump, as shares of the view.
const BEND: f64 = 1.0 / 3_000.0;
const JUMP: f64 = 0.02;
/// The points halving may add to one path.
const MOST_ADDED: usize = 12_000;

/// The squares an equation is looked for in, a side; each one it goes through is cut again in FINER a side.
const SQUARES: usize = 80;
const FINER: usize = 4;
/// Past so many squares gone through, each is cut in two only: the curve is all over the view.
const MANY: usize = 1_200;
/// The squares a side when only the room an equation takes is asked.
const ROUGH: usize = 64;

/// The dashes of a border that is no part of its region, as shares of the view.
const DASH: f64 = 0.022;
const DASH_GAP: f64 = 0.014;
/// The places looked at along a line of a region's hatching.
const HATCH_PLACES: usize = 140;

/// A place in the plane, in the data's numbers.
pub type Spot = (f64, f64);
/// A path's first places: its letter, and where it is there, None where it is nowhere.
pub type Steps = Vec<(f64, Option<Spot>)>;

// The view as a unit square, so that what is near or straight is what the eye sees so
fn share(view: &View, (x, y): Spot) -> Spot {
    (
        (x - view.x.0) / (view.x.1 - view.x.0),
        (y - view.y.0) / (view.y.1 - view.y.0),
    )
}

fn between(a: Spot, b: Spot, part: f64) -> Spot {
    (a.0 + (b.0 - a.0) * part, a.1 + (b.1 - a.1) * part)
}

/// path
///
/// Args:    first: its first places; view: what is shown; at: where it is for a value of its letter
/// Returns: its lines, each place with its letter's value: more places where it bends, cut where it jumps
pub fn path(
    first: &Steps,
    view: &View,
    at: &mut dyn FnMut(f64) -> Option<Spot>,
) -> Vec<Vec<(f64, Spot)>> {
    let mut walk = Walk {
        view,
        at,
        lines: Vec::new(),
        line: Vec::new(),
        added: 0,
    };

    if let Some(&(t, Some(spot))) = first.first() {
        walk.line.push((t, spot));
    }

    for pair in first.windows(2) {
        walk.part(pair[0], pair[1], HALVINGS);
    }

    walk.lift();
    walk.lines
}

struct Walk<'a> {
    view: &'a View,
    at: &'a mut dyn FnMut(f64) -> Option<Spot>,
    lines: Vec<Vec<(f64, Spot)>>,
    line: Vec<(f64, Spot)>,
    added: usize,
}

impl Walk<'_> {
    fn lift(&mut self) {
        let line = std::mem::take(&mut self.line);

        if line.len() > 1 {
            self.lines.push(line);
        }
    }

    // From a place, drawn already when it is somewhere, to the next one
    fn part(&mut self, from: (f64, Option<Spot>), to: (f64, Option<Spot>), left: u8) {
        let (a, b) = match (from.1, to.1) {
            (None, None) => return,
            (Some(a), Some(b)) => (Some(share(self.view, a)), Some(share(self.view, b))),
            (a, b) => (
                a.map(|a| share(self.view, a)),
                b.map(|b| share(self.view, b)),
            ),
        };

        if left == 0 || self.added >= MOST_ADDED {
            let near = matches!((a, b), (Some(a), Some(b)) if (a.0 - b.0).hypot(a.1 - b.1) < JUMP);

            if !near {
                self.lift();
            }

            if let Some(spot) = to.1 {
                self.line.push((to.0, spot));
            }

            return;
        }

        let middle = f64::midpoint(from.0, to.0);
        let spot = (self.at)(middle);

        if let (Some(a), Some(b), Some(m)) = (a, b, spot.map(|spot| share(self.view, spot))) {
            // Past one same side of the view, its shape is not seen
            let past = |one: fn(Spot) -> f64| {
                [a, b, m].iter().all(|&at| one(at) < -0.1)
                    || [a, b, m].iter().all(|&at| one(at) > 1.1)
            };
            let (dx, dy) = (b.0 - a.0, b.1 - a.1);
            let long = dx.hypot(dy);
            let off = if long > 0.0 {
                // From the line, and from its ends when it goes back on itself
                let along = (((m.0 - a.0) * dx + (m.1 - a.1) * dy) / (long * long)).clamp(0.0, 1.0);
                (m.0 - a.0 - dx * along).hypot(m.1 - a.1 - dy * along)
            } else {
                (m.0 - a.0).hypot(m.1 - a.1)
            };

            if off < BEND && long < 0.1 || past(|at| at.0) || past(|at| at.1) {
                self.line.push((to.0, to.1.unwrap_or_default()));
                return;
            }
        }

        self.added += 1;
        self.part(from, (middle, spot), left - 1);
        self.part((middle, spot), to, left - 1);
    }
}

/// Seen
///
/// Usage:  where an equation holds on a view cut in squares: the ends of what was found, and the sides it goes past.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Seen {
    pub x: (f64, f64),
    pub y: (f64, f64),
    /// Whether it reaches the view's left, right, bottom and top.
    pub past: [bool; 4],
}

impl Seen {
    /// Both together.
    pub fn with(self, other: Seen) -> Seen {
        let wide = |a: (f64, f64), b: (f64, f64)| (a.0.min(b.0), a.1.max(b.1));
        Seen {
            x: wide(self.x, other.x),
            y: wide(self.y, other.y),
            past: std::array::from_fn(|side| self.past[side] || other.past[side]),
        }
    }
}

/// found
///
/// Args:    view: where it is looked for; value: under zero on one side of what is looked for, over it on the other
/// Returns: the room it takes there, None when it is nowhere in it
pub fn found(view: &View, value: &mut dyn FnMut(Spot) -> Option<f64>) -> Option<Seen> {
    let grid = Grid::new(view, ROUGH, value);
    let mut ends: Option<[usize; 4]> = None;

    for (i, j) in grid.crossed() {
        let [left, right, bottom, top] = ends.unwrap_or([i, i, j, j]);
        ends = Some([left.min(i), right.max(i), bottom.min(j), top.max(j)]);
    }

    let [left, right, bottom, top] = ends?;
    let place = |i: usize, (from, to): (f64, f64)| from + (to - from) * i as f64 / ROUGH as f64;
    Some(Seen {
        x: (place(left, view.x), place(right + 1, view.x)),
        y: (place(bottom, view.y), place(top + 1, view.y)),
        past: [left == 0, right + 1 == ROUGH, bottom == 0, top + 1 == ROUGH],
    })
}

// A value at each corner of the view's squares
struct Grid {
    side: usize,
    values: Vec<Option<f64>>,
}

impl Grid {
    fn new(view: &View, side: usize, value: &mut dyn FnMut(Spot) -> Option<f64>) -> Self {
        let mut values = Vec::with_capacity((side + 1) * (side + 1));

        for j in 0..=side {
            for i in 0..=side {
                values.push(value(corner(view, side, i, j)).map(unzeroed));
            }
        }

        Self { side, values }
    }

    fn at(&self, i: usize, j: usize) -> Option<f64> {
        self.values[j * (self.side + 1) + i]
    }

    // The squares whose corners are not all on one side
    fn crossed(&self) -> Vec<(usize, usize)> {
        let mut squares = Vec::new();

        for j in 0..self.side {
            for i in 0..self.side {
                let corners = [(i, j), (i + 1, j), (i, j + 1), (i + 1, j + 1)];
                let signs = corners.map(|(i, j)| self.at(i, j).map(|value| value > 0.0));

                if signs.contains(&Some(true)) && signs.contains(&Some(false)) {
                    squares.push((i, j));
                }
            }
        }

        squares
    }
}

// A corner right on the curve is said to be over it: each square then has two sides crossed, or none
fn unzeroed(value: f64) -> f64 {
    if value == 0.0 {
        f64::MIN_POSITIVE
    } else {
        value
    }
}

fn corner(view: &View, side: usize, i: usize, j: usize) -> Spot {
    let place = |i: usize, (from, to): (f64, f64)| from + (to - from) * i as f64 / side as f64;
    (place(i, view.x), place(j, view.y))
}

// A side of a small square: its first corner, and whether it goes up
type Side = (usize, usize, bool);

/// contour
///
/// Args:    view: what is shown; value: zero where the curve is, of another sign on each side of it
/// Returns: the curve's lines; a place where the value jumps over zero without being near it is no part of it
pub fn contour(view: &View, value: &mut dyn FnMut(Spot) -> Option<f64>) -> Vec<Stretch> {
    let rough = Grid::new(view, SQUARES, value);
    let squares = rough.crossed();
    let finer = if squares.len() > MANY { 2 } else { FINER };
    let side = SQUARES * finer;
    let mut corners: HashMap<(usize, usize), Option<f64>> = HashMap::new();
    let mut crossings: HashMap<Side, Option<Spot>> = HashMap::new();
    let mut joined: Vec<(Side, Side)> = Vec::new();

    for (square_i, square_j) in squares {
        for cell in 0..finer * finer {
            let (i, j) = (
                square_i * finer + cell % finer,
                square_j * finer + cell / finer,
            );
            let mut at = |i: usize, j: usize| {
                *corners.entry((i, j)).or_insert_with(|| {
                    if i.is_multiple_of(finer) && j.is_multiple_of(finer) {
                        rough.at(i / finer, j / finer)
                    } else {
                        value(corner(view, side, i, j)).map(unzeroed)
                    }
                })
            };
            let (Some(a), Some(b), Some(c), Some(d)) =
                (at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1))
            else {
                continue;
            };
            // Its four sides, one after the other around it
            let sides = [
                ((i, j, false), (i, j), a, (i + 1, j), b),
                ((i + 1, j, true), (i + 1, j), b, (i + 1, j + 1), c),
                ((i, j + 1, false), (i, j + 1), d, (i + 1, j + 1), c),
                ((i, j, true), (i, j), a, (i, j + 1), d),
            ];
            let mut crossed: Vec<Side> = Vec::with_capacity(4);

            for (key, from, low, to, high) in sides {
                if (low > 0.0) == (high > 0.0) {
                    continue;
                }

                crossed.push(key);
                crossings.entry(key).or_insert_with(|| {
                    crossing(
                        (corner(view, side, from.0, from.1), low),
                        (corner(view, side, to.0, to.1), high),
                        value,
                    )
                });
            }

            match crossed.as_slice() {
                [one, other] => joined.push((*one, *other)),
                // Two lines go through: the middle's side says which corners hold together
                [bottom, right, top, left] => {
                    let place = corner(view, side * 2, i * 2 + 1, j * 2 + 1);
                    let middle = value(place).unwrap_or(0.0);

                    if (middle > 0.0) == (a > 0.0) {
                        joined.push((*bottom, *right));
                        joined.push((*top, *left));
                    } else {
                        joined.push((*bottom, *left));
                        joined.push((*top, *right));
                    }
                }
                _ => {}
            }
        }
    }

    joined.retain(|(one, other)| {
        crossings.get(one).is_some_and(Option::is_some)
            && crossings.get(other).is_some_and(Option::is_some)
    });
    chained(&joined)
        .into_iter()
        .map(|line| {
            line.iter()
                .filter_map(|side| crossings.get(side).copied().flatten())
                .collect()
        })
        .collect()
}

// Where a value is zero between two places of opposite signs; None when it jumps over it, as at a pole
fn crossing(
    (mut a, mut low): (Spot, f64),
    (mut b, mut high): (Spot, f64),
    value: &mut dyn FnMut(Spot) -> Option<f64>,
) -> Option<Spot> {
    let far = low.abs().max(high.abs());
    let mut last = (a, low);

    for turn in 0..6 {
        // By the line through both, then by the middle, so that neither end stays far
        let part = if turn % 2 == 0 {
            (low / (low - high)).clamp(0.02, 0.98)
        } else {
            0.5
        };
        let place = between(a, b, part);
        let own = value(place)?;
        last = (place, own);

        if own.abs() <= far * 1e-6 {
            return Some(place);
        }

        if (own > 0.0) == (low > 0.0) {
            (a, low) = last;
        } else {
            (b, high) = last;
        }
    }

    let near = low.abs().min(high.abs()).min(last.1.abs());
    (near < far * 0.2).then(|| between(a, b, (low / (low - high)).clamp(0.0, 1.0)))
}

// Sides joined two by two, put one after the other: open lines from their ends first, then the loops
fn chained(joined: &[(Side, Side)]) -> Vec<Vec<Side>> {
    let mut around: HashMap<Side, Vec<usize>> = HashMap::new();

    for (at, (one, other)) in joined.iter().enumerate() {
        around.entry(*one).or_default().push(at);
        around.entry(*other).or_default().push(at);
    }

    let mut used = vec![false; joined.len()];
    let mut lines = Vec::new();
    let is_end = |side: &Side| around.get(side).is_none_or(|parts| parts.len() == 1);
    let ends = joined.iter().enumerate().flat_map(|(at, (one, other))| {
        let from_one = is_end(one).then_some((at, *one));
        from_one.or_else(|| is_end(other).then_some((at, *other)))
    });
    let any = joined.iter().enumerate().map(|(at, (one, _))| (at, *one));

    for (start, from) in ends.chain(any) {
        if used[start] {
            continue;
        }

        let mut line = vec![from];
        let mut next = Some(start);
        let mut here = from;

        while let Some(at) = next {
            used[at] = true;
            let (one, other) = joined[at];
            here = if one == here { other } else { one };
            line.push(here);
            next = around
                .get(&here)
                .and_then(|parts| parts.iter().copied().find(|part| !used[*part]));
        }

        lines.push(line);
    }

    lines
}

/// kept_where
///
/// Args:    lines; kept: whether a place is
/// Returns: the parts of the lines whose places are kept
pub fn kept_where(lines: Vec<Stretch>, kept: &mut dyn FnMut(Spot) -> bool) -> Vec<Stretch> {
    let mut out = Vec::new();

    for line in lines {
        let mut own = Stretch::new();

        for pair in line.windows(2) {
            if kept(between(pair[0], pair[1], 0.5)) {
                if own.is_empty() {
                    own.push(pair[0]);
                }

                own.push(pair[1]);
            } else if !own.is_empty() {
                out.push(std::mem::take(&mut own));
            }
        }

        if !own.is_empty() {
            out.push(own);
        }
    }

    out
}

/// dashed
///
/// Args:    lines; view: what is shown; most: how many dashes there may be, about: longer ones when it takes more
/// Returns: the lines in dashes, as a border that is no part of its region is drawn
pub fn dashed(lines: &[Stretch], view: &View, most: usize) -> Vec<Stretch> {
    let mut out = Vec::new();
    let whole: f64 = lines
        .iter()
        .flat_map(|line| line.windows(2))
        .map(|pair| {
            let (a, b) = (share(view, pair[0]), share(view, pair[1]));
            (a.0 - b.0).hypot(a.1 - b.1)
        })
        .sum();
    let times = (whole / (DASH + DASH_GAP) / most.max(1) as f64).max(1.0);
    let (long_dash, gap) = (DASH * times, DASH_GAP * times);

    for line in lines {
        let mut drawn = true;
        let mut left = long_dash;
        let mut dash: Stretch = line.first().copied().into_iter().collect();

        for pair in line.windows(2) {
            let (a, b) = (share(view, pair[0]), share(view, pair[1]));
            let long = (a.0 - b.0).hypot(a.1 - b.1);
            let mut done = 0.0;

            while long - done > left {
                done += left;
                let place = between(pair[0], pair[1], done / long);

                if drawn {
                    dash.push(place);
                    out.push(std::mem::take(&mut dash));
                } else {
                    dash.push(place);
                }

                drawn = !drawn;
                left = if drawn { long_dash } else { gap };
            }

            left -= long - done;

            if drawn {
                dash.push(pair[1]);
            }
        }

        if drawn && dash.len() > 1 {
            out.push(dash);
        }
    }

    out
}

/// hatched
///
/// Args:    view: what is shown; lines: how many cross it; rising: which way they lean; inside: whether a place is in
///          the region
/// Returns: the parts of the slanted lines that are in the region, each its two ends
pub fn hatched(
    view: &View,
    lines: usize,
    rising: bool,
    inside: &mut dyn FnMut(Spot) -> bool,
) -> Vec<Stretch> {
    let place = |across: f64, up: f64| {
        (
            view.x.0 + (view.x.1 - view.x.0) * if rising { across } else { 1.0 - across },
            view.y.0 + (view.y.1 - view.y.0) * up,
        )
    };
    let mut out = Vec::new();

    for line in 0..lines {
        // From the view's left side or its bottom, up to its top or its right side
        let slip = 2.0 * (line as f64 + 0.5) / lines as f64 - 1.0;
        let (from, to) = (slip.max(0.0), 1.0 + slip.min(0.0));
        let at = |across: f64| place(across, across - slip);
        let count = ((to - from) * HATCH_PLACES as f64).ceil().max(1.0) as usize;
        let mut before = (from, inside(at(from)));
        let mut start = before.1.then_some(from);

        for step in 1..=count {
            let across = from + (to - from) * step as f64 / count as f64;
            let now = inside(at(across));

            if now != before.1 {
                let (mut low, mut high) = (before.0, across);

                for _ in 0..10 {
                    let middle = f64::midpoint(low, high);

                    if inside(at(middle)) == now {
                        high = middle;
                    } else {
                        low = middle;
                    }
                }

                match start.take() {
                    Some(start) => out.push(vec![at(start), at(low)]),
                    None => start = Some(high),
                }
            }

            before = (across, now);
        }

        if let Some(start) = start {
            out.push(vec![at(start), at(to)]);
        }
    }

    out
}

/// met
///
/// Args:    ones, others: two curves' lines
/// Returns: about where they cross: for each, the lines' numbers and how far along each one's segment
pub fn met(ones: &[Stretch], others: &[Stretch]) -> Vec<[(usize, usize, f64); 2]> {
    let mut places = Vec::new();

    for (one, line) in ones.iter().enumerate() {
        for (at, a) in line.windows(2).enumerate() {
            let (low, high) = (
                (a[0].0.min(a[1].0), a[0].1.min(a[1].1)),
                (a[0].0.max(a[1].0), a[0].1.max(a[1].1)),
            );

            for (other, second) in others.iter().enumerate() {
                for (with, b) in second.windows(2).enumerate() {
                    if b[0].0.max(b[1].0) < low.0
                        || b[0].0.min(b[1].0) > high.0
                        || b[0].1.max(b[1].1) < low.1
                        || b[0].1.min(b[1].1) > high.1
                    {
                        continue;
                    }

                    let (r, s) = (
                        (a[1].0 - a[0].0, a[1].1 - a[0].1),
                        (b[1].0 - b[0].0, b[1].1 - b[0].1),
                    );
                    let gap = (b[0].0 - a[0].0, b[0].1 - a[0].1);
                    let cross = r.0 * s.1 - r.1 * s.0;

                    if cross == 0.0 {
                        continue;
                    }

                    let t = (gap.0 * s.1 - gap.1 * s.0) / cross;
                    let u = (gap.0 * r.1 - gap.1 * r.0) / cross;

                    if (0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u) {
                        places.push([(one, at, t), (other, with, u)]);
                    }
                }
            }
        }
    }

    places
}

/// settled
///
/// Args:    start: near where two values are both zero; sizes: how far a step may be in each letter; both: the values
/// Returns: where they are, by Newton's method; None when it does not settle, or goes away
pub fn settled(
    start: Spot,
    sizes: Spot,
    both: &mut dyn FnMut(Spot) -> Option<Spot>,
) -> Option<Spot> {
    let mut at = start;

    for _ in 0..30 {
        let own = both(at)?;
        let (hx, hy) = (sizes.0 * 1e-6, sizes.1 * 1e-6);
        let right = both((at.0 + hx, at.1))?;
        let left = both((at.0 - hx, at.1))?;
        let up = both((at.0, at.1 + hy))?;
        let down = both((at.0, at.1 - hy))?;
        let (a, b) = (
            (right.0 - left.0) / (2.0 * hx),
            (up.0 - down.0) / (2.0 * hy),
        );
        let (c, d) = (
            (right.1 - left.1) / (2.0 * hx),
            (up.1 - down.1) / (2.0 * hy),
        );
        let det = a * d - b * c;
        let step = ((own.0 * d - own.1 * b) / det, (own.1 * a - own.0 * c) / det);

        if !(step.0.is_finite() && step.1.is_finite()) {
            return None;
        }

        at = (at.0 - step.0, at.1 - step.1);

        if (at.0 - start.0).abs() > sizes.0 || (at.1 - start.1).abs() > sizes.1 {
            return None;
        }

        if step.0.abs() < sizes.0 * 1e-9 && step.1.abs() < sizes.1 * 1e-9 {
            return Some(at);
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIEW: View = View {
        x: (-3.0, 3.0),
        y: (-3.0, 3.0),
    };

    fn circle((x, y): Spot) -> f64 {
        x * x + y * y - 4.0
    }

    #[test]
    fn a_circle_is_one_loop_on_the_circle() {
        let lines = contour(&VIEW, &mut |at| Some(circle(at)));
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].first(), lines[0].last());
        assert!(
            lines[0]
                .iter()
                .all(|(x, y)| (x.hypot(*y) - 2.0).abs() < 1e-4)
        );
        let seen = found(&VIEW, &mut |at| Some(circle(at))).unwrap();
        assert_eq!(seen.past, [false; 4]);
        assert!(seen.x.0 > -2.2 && seen.x.1 < 2.2);
    }

    #[test]
    fn a_pole_is_no_part_of_a_curve() {
        // x y = 1 has two branches; 1/x = 0 has no point though its sign changes
        assert_eq!(contour(&VIEW, &mut |(x, y)| Some(x * y - 1.0)).len(), 2);
        assert!(contour(&VIEW, &mut |(x, _)| Some(1.0 / (x - 0.01))).is_empty());
    }

    #[test]
    fn a_path_is_cut_where_it_jumps() {
        let mut at = |t: f64| Some((t, if t < 0.5 { 0.0 } else { 2.0 }));
        let first: Steps = (0..=PATH_PLACES)
            .map(|i| i as f64 / PATH_PLACES as f64)
            .map(|t| (t, at(t)))
            .collect();
        assert_eq!(path(&first, &VIEW, &mut at).len(), 2);
    }

    #[test]
    fn a_region_is_hatched_up_to_its_border() {
        let lines = hatched(&VIEW, 40, true, &mut |at| circle(at) < 0.0);
        assert!(lines.len() > 10);

        for (x, y) in lines.iter().flatten() {
            assert!((x.hypot(*y) - 2.0).abs() < 1e-3, "{x} {y}");
        }
    }

    #[test]
    fn two_curves_meet_where_both_are_zero() {
        let at = settled((1.3, 1.5), (1.0, 1.0), &mut |(x, y)| {
            Some((circle((x, y)), x - y))
        })
        .unwrap();
        assert!((at.0 - 2.0_f64.sqrt()).abs() < 1e-9 && (at.0 - at.1).abs() < 1e-9);
    }
}
