// What a plot draws of lists (docs/specs/plots-and-algebra.md, items 8 and 17): points, lines, bars, the bins of a
// histogram, the boxes of a box plot, the slices of a pie, and the curves fitted to a cloud. Only numbers here: eval.rs
// reads the lists and their units, and the page draws the shapes.

use std::fmt::Write as _;

use crate::parse::Node;
use crate::plot::{Stretch, thinned, within};

/// How a piece's numbers are drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// Lines from a point to the next.
    Line,
    /// The same, thin and pale: what fills a region.
    Hatch,
    /// A dot at each point.
    Dots,
    /// Boxes, each two points: its bottom-left corner and its top-right one.
    Boxes,
    /// Slices of a pie, each a point: where it starts and how much it takes, as shares of a turn.
    Slices,
}

/// The name of a piece, or of a place along an axis.
#[derive(Debug, Clone, PartialEq)]
pub enum Name {
    /// The formula or the line it was given as.
    Source(Node),
    Words(String),
}

/// Piece
///
/// Usage:  a part of a plot made of data: how it is drawn, its colour in the plots' palette, its points (in the data's
///         numbers, then as shares of the view once placed by `placed`), and its name.
#[derive(Debug, Clone, PartialEq)]
pub struct Piece {
    pub kind: Kind,
    pub color: u8,
    pub stretches: Vec<Stretch>,
    pub name: Option<Name>,
}

/// The colour of what is no data's own: a median, a whisker.
pub const INK: u8 = 15;
/// The slices a pie has at most: the smallest ones past them are put together.
pub const MOST_SLICES: usize = 8;
/// The least values a histogram and a box plot are drawn of.
pub const LEAST_VALUES: usize = 5;
/// The most bins a histogram is asked.
pub const MOST_BINS: usize = 500;
/// The most bars, and the most boxes of a box plot.
pub const MOST_BARS: usize = 200;
pub const MOST_BOXES: usize = 40;

// Dots nearer than this, as shares of the view, are one
const CELLS: f64 = 1_024.0;
const COARSEST: f64 = 1_000.0;
// Half the width of a bar and of a box, one unit being from a bar to the next
const HALF_BAR: f64 = 0.36;
const HALF_BOX: f64 = 0.28;
const HALF_CAP: f64 = 0.12;

impl Piece {
    /// A piece in the first colour, without a name.
    pub fn new(kind: Kind, stretches: Vec<Stretch>) -> Self {
        Self {
            kind,
            color: 0,
            stretches,
            name: None,
        }
    }

    /// placed
    ///
    /// Args:    x, y: the view's ends, in the data's numbers
    /// Returns: the piece as the view shows it, its points shares of the view: its lines cut at the edges, its dots
    ///          out of the view left out, its boxes cut; its lines smoothed and its nearest dots made one until
    ///          `most` points are left, about
    pub fn placed(&self, x: (f64, f64), y: (f64, f64), most: usize) -> Piece {
        let mut coarse = 1.0;

        loop {
            let piece = self.seen(x, y, coarse);
            let points: usize = piece.stretches.iter().map(Vec::len).sum();

            if points <= most
                || coarse >= COARSEST
                || matches!(self.kind, Kind::Boxes | Kind::Slices | Kind::Hatch)
            {
                return piece;
            }

            coarse *= 1.5;
        }
    }

    // Its part in the view, what is nearer than `coarse` times what is told apart being one
    fn seen(&self, x: (f64, f64), y: (f64, f64), coarse: f64) -> Piece {
        let cells = CELLS / coarse;
        let share = |&(px, py): &(f64, f64)| ((px - x.0) / (x.1 - x.0), (py - y.0) / (y.1 - y.0));
        let stretches: Vec<Stretch> = match self.kind {
            Kind::Slices => self.stretches.clone(),
            Kind::Line | Kind::Hatch => self
                .stretches
                .iter()
                .flat_map(|line| across(&line.iter().map(share).collect::<Vec<_>>()))
                .map(|line| thinned(&line, coarse / 3_000.0))
                .collect(),
            Kind::Dots => {
                let mut seen = std::collections::HashSet::new();
                let shown =
                    |at: &(f64, f64)| (0.0..=1.0).contains(&at.0) && (0.0..=1.0).contains(&at.1);
                self.stretches
                    .iter()
                    .map(|dots| {
                        dots.iter()
                            .map(share)
                            .filter(shown)
                            .filter(|at| {
                                seen.insert(((at.0 * cells) as u32, (at.1 * cells) as u32))
                            })
                            .collect()
                    })
                    .collect()
            }
            Kind::Boxes => self
                .stretches
                .iter()
                .map(|boxes| {
                    boxes
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .flat_map(|pair| {
                            let (a, b) = (share(&pair[0]), share(&pair[1]));
                            let seen = a.0 < 1.0 && b.0 > 0.0 && a.1 <= 1.0 && b.1 >= 0.0;
                            let cut = |at: (f64, f64)| (at.0.clamp(0.0, 1.0), at.1.clamp(0.0, 1.0));
                            seen.then(|| [cut(a), cut(b)]).into_iter().flatten()
                        })
                        .collect()
                })
                .collect(),
        };

        Piece {
            stretches,
            ..self.clone()
        }
    }

    /// The ends of its points across and up, None for a piece without any, or a pie.
    pub fn ends(&self) -> Option<((f64, f64), (f64, f64))> {
        if self.kind == Kind::Slices {
            return None;
        }

        let mut points = self.stretches.iter().flatten();
        let first = points.next()?;
        Some(
            points.fold(((first.0, first.0), (first.1, first.1)), |(x, y), at| {
                (
                    (x.0.min(at.0), x.1.max(at.0)),
                    (y.0.min(at.1), y.1.max(at.1)),
                )
            }),
        )
    }
}

/// across
///
/// Args:    line: its points, as shares of the view
/// Returns: its parts in the view, cut at its four edges: up and down, then the same turned a quarter
pub fn across(line: &[(f64, f64)]) -> Vec<Stretch> {
    let turned = |line: &[(f64, f64)]| line.iter().map(|(x, y)| (*y, *x)).collect::<Vec<_>>();
    within(line)
        .iter()
        .flat_map(|part| within(&turned(part)))
        .map(|part| turned(&part))
        .collect()
}

/// room
///
/// Args:    ends: the least and the largest value; before, after: the room left on each side, as shares of the whole
/// Returns: the ends of an axis that shows them; around a value alone, as much as it is from zero
pub fn room((least, most): (f64, f64), before: f64, after: f64) -> (f64, f64) {
    let wide = most - least;

    if wide > 1e-12 * most.abs().max(least.abs()) {
        let whole = wide / (1.0 - before - after);
        (least - whole * before, most + whole * after)
    } else {
        let half = if most == 0.0 { 1.0 } else { most.abs() / 2.0 };
        (least - half, most + half)
    }
}

/// bars
///
/// Args:    values: one a bar, the first at 1
/// Returns: a box from zero to each
pub fn bars(values: &[f64]) -> Piece {
    let boxes = values
        .iter()
        .enumerate()
        .flat_map(|(nth, value)| {
            let at = nth as f64 + 1.0;
            [
                (at - HALF_BAR, value.min(0.0)),
                (at + HALF_BAR, value.max(0.0)),
            ]
        })
        .collect();
    Piece::new(Kind::Boxes, vec![boxes])
}

/// histogram
///
/// Args:    values: in the unit they are shown in; bins: how many are asked, None to choose
/// Returns: a box a bin, as tall as the values it holds: each from its left end to before its right one, the last with
///          both. Chosen, they start and end on round numbers, about as many as Sturges' rule says
pub fn histogram(values: &[f64], bins: Option<usize>) -> Piece {
    let least = values.iter().copied().fold(f64::INFINITY, f64::min);
    let most = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let wide = most - least;
    let (start, step, count) = if wide <= 1e-12 * most.abs().max(least.abs()) {
        (least - 0.5, 1.0, 1)
    } else if let Some(bins) = bins {
        (least, wide / bins as f64, bins)
    } else {
        let step = round_step(wide / ((values.len() as f64).log2().ceil() + 1.0));
        let start = (least / step + 1e-9).floor() * step;
        let count = ((most - start) / step - 1e-9).ceil().max(1.0);
        (start, step, count as usize)
    };
    let mut counts = vec![0_u32; count];

    for value in values {
        let nth = ((value - start) / step + 1e-9).max(0.0) as usize;
        counts[nth.min(count - 1)] += 1;
    }

    let boxes = counts
        .iter()
        .enumerate()
        .flat_map(|(nth, held)| {
            let left = start + nth as f64 * step;
            [(left, 0.0), (left + step, f64::from(*held))]
        })
        .collect();
    Piece::new(Kind::Boxes, vec![boxes])
}

// One, two or five of a power of ten, the first that is not under a number
fn round_step(least: f64) -> f64 {
    let power = 10_f64.powf(least.log10().floor());
    [1.0, 2.0, 5.0, 10.0]
        .into_iter()
        .map(|times| times * power)
        .find(|step| *step >= least * (1.0 - 1e-9))
        .unwrap_or(10.0 * power)
}

/// boxes
///
/// Args:    lists: each sorted; quantile: the value under which a share of a sorted list is
/// Returns: for each, the first at 1: the box of its middle half, its median, its whiskers to the last values within
///          one and a half times that half, as Tukey drew them, and a dot for each value past them
pub fn boxes(lists: &[Vec<f64>], quantile: &dyn Fn(&[f64], f64) -> f64) -> Vec<Piece> {
    let mut middle = Vec::new();
    let mut lines = Vec::new();
    let mut medians = Vec::new();
    let mut out = Vec::new();

    for (nth, sorted) in lists.iter().enumerate() {
        let at = nth as f64 + 1.0;
        let (low, high) = (quantile(sorted, 0.25), quantile(sorted, 0.75));
        let reach = 1.5 * (high - low);
        let inside = |value: &&f64| (low - reach..=high + reach).contains(*value);
        let least = sorted.iter().find(inside).copied().unwrap_or(low).min(low);
        let most = sorted
            .iter()
            .rev()
            .find(inside)
            .copied()
            .unwrap_or(high)
            .max(high);
        let half = quantile(sorted, 0.5);
        middle.extend([(at - HALF_BOX, low), (at + HALF_BOX, high)]);
        medians.push(vec![(at - HALF_BOX, half), (at + HALF_BOX, half)]);

        for (from, to) in [(low, least), (high, most)] {
            lines.push(vec![(at, from), (at, to)]);
            lines.push(vec![(at - HALF_CAP, to), (at + HALF_CAP, to)]);
        }

        out.extend(
            sorted
                .iter()
                .filter(|value| !inside(value))
                .map(|value| (at, *value)),
        );
    }

    let ink = |piece: Piece| Piece {
        color: INK,
        ..piece
    };
    let mut pieces = vec![
        ink(Piece::new(Kind::Line, lines)),
        Piece::new(Kind::Boxes, vec![middle]),
        ink(Piece::new(Kind::Line, medians)),
    ];

    if !out.is_empty() {
        pieces.push(Piece::new(Kind::Dots, vec![out]));
    }

    pieces
}

/// pie
///
/// Args:    values: none under zero, their sum over it; names: one a value
/// Returns: a slice a value, clockwise from the top; past MOST_SLICES, the smallest are one, "4 others"
pub fn pie(values: &[f64], names: Vec<Name>) -> Vec<Piece> {
    let total: f64 = values.iter().sum();
    let mut parts: Vec<(f64, Name)> = values.iter().copied().zip(names).collect();

    if parts.len() > MOST_SLICES {
        let mut order: Vec<usize> = (0..parts.len()).collect();
        order.sort_by(|a, b| parts[*b].0.total_cmp(&parts[*a].0));
        let small: std::collections::HashSet<usize> =
            order.split_off(MOST_SLICES - 1).into_iter().collect();
        let others = small.iter().map(|at| parts[*at].0).sum();
        let mut at = 0;
        parts.retain(|_| {
            at += 1;
            !small.contains(&(at - 1))
        });
        parts.push((others, Name::Words(format!("{} others", small.len()))));
    }

    let mut start = 0.0;
    parts
        .into_iter()
        .enumerate()
        .map(|(nth, (value, name))| {
            let share = value / total;
            let slice = (start, share);
            start += share;
            Piece {
                color: nth as u8,
                name: Some(name),
                ..Piece::new(Kind::Slices, vec![vec![slice]])
            }
        })
        .collect()
}

/// The curves fitted to a cloud (item 17).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fitted {
    /// A polynomial of a degree, a line being of 1.
    Poly(usize),
    /// a e^(b x)
    Exp,
    /// a + b ln(x)
    Log,
    /// a x^b
    Power,
}

/// The highest degree fitted: past it a polynomial follows the noise.
pub const MOST_DEGREE: usize = 6;

impl Fitted {
    /// The fit a word names, "poly(3)" with its degree; None for another word.
    pub fn named(word: &str) -> Option<Self> {
        Some(match word {
            "linear" => Self::Poly(1),
            "quadratic" => Self::Poly(2),
            "cubic" => Self::Poly(3),
            "exp" => Self::Exp,
            "log" => Self::Log,
            "power" => Self::Power,
            other => {
                let degree = other
                    .strip_prefix("poly(")?
                    .strip_suffix(')')?
                    .parse()
                    .ok()?;
                (1..=MOST_DEGREE)
                    .contains(&degree)
                    .then_some(Self::Poly(degree))?
            }
        })
    }
}

/// Fit
///
/// Usage:  a curve fitted: its coefficients, from the constant up for a polynomial, `a` then `b` for the others; and
///         R², the share of the spread of y that it follows.
#[derive(Debug, Clone, PartialEq)]
pub struct Fit {
    pub kind: Fitted,
    pub by: Vec<f64>,
    pub r2: f64,
}

impl Fit {
    /// of
    ///
    /// Args:    kind; xs, ys: the cloud, as many of each
    /// Returns: the curve of that kind nearest to it by least squares, an exp or a power on the logarithms, as a
    ///          spreadsheet does; or why there is none
    pub fn of(kind: Fitted, xs: &[f64], ys: &[f64]) -> Result<Fit, String> {
        let degree = match kind {
            Fitted::Poly(degree) => degree,
            _ => 1,
        };
        let mut places = xs.to_vec();
        places.sort_by(f64::total_cmp);
        places.dedup();

        if places.len() <= degree {
            return Err(match kind {
                Fitted::Poly(degree) if degree > 1 => format!(
                    "A fit of degree {degree} needs {} different x or more",
                    degree + 1
                ),
                _ => "A fit needs 2 different x or more".to_owned(),
            });
        }

        let logs = |values: &[f64], of: &str| {
            if values.iter().all(|value| *value > 0.0) {
                Ok(values.iter().map(|value| value.ln()).collect::<Vec<_>>())
            } else {
                Err(format!(
                    "This fit takes the logarithm of {of}: all must be over 0"
                ))
            }
        };
        let by = match kind {
            Fitted::Poly(degree) => least_squares(xs, ys, degree),
            Fitted::Log => least_squares(&logs(xs, "x")?, ys, 1),
            Fitted::Exp | Fitted::Power => {
                let across = if kind == Fitted::Exp {
                    xs.to_vec()
                } else {
                    logs(xs, "x")?
                };
                least_squares(&across, &logs(ys, "y")?, 1).map(|by| vec![by[0].exp(), by[1]])
            }
        }
        .filter(|by| by.iter().all(|one| one.is_finite()))
        .ok_or("These points cannot be fitted")?;
        let mut fit = Fit { kind, by, r2: 1.0 };
        let mean = ys.iter().sum::<f64>() / ys.len() as f64;
        let whole: f64 = ys.iter().map(|y| (y - mean).powi(2)).sum();
        let left: f64 = xs
            .iter()
            .zip(ys)
            .map(|(x, y)| (y - fit.at(*x)).powi(2))
            .sum();

        if whole > 0.0 {
            fit.r2 = 1.0 - left / whole;
        }

        Ok(fit)
    }

    /// Its value at a place.
    pub fn at(&self, x: f64) -> f64 {
        match self.kind {
            Fitted::Poly(_) => self.by.iter().rev().fold(0.0, |sum, by| sum * x + by),
            Fitted::Exp => self.by[0] * (self.by[1] * x).exp(),
            Fitted::Log => self.by[0] + self.by[1] * x.ln(),
            Fitted::Power => self.by[0] * x.powf(self.by[1]),
        }
    }

    /// Its points from one end to the other, to be drawn.
    pub fn line(&self, (from, to): (f64, f64)) -> Stretch {
        let count = if self.kind == Fitted::Poly(1) { 1 } else { 200 };
        (0..=count)
            .map(|nth| from + (to - from) * f64::from(nth) / f64::from(count))
            .map(|x| (x, self.at(x)))
            .filter(|(_, y)| y.is_finite())
            .collect()
    }

    /// words
    ///
    /// Returns: its equation and its R², three figures each: "y = 2.1x + 3, R² = 0.98"
    pub fn words(&self) -> String {
        let (a, b) = (self.by[0], *self.by.last().unwrap_or(&0.0));
        let mut out = "y = ".to_owned();
        let _ = match self.kind {
            Fitted::Exp => write!(out, "{}·e^({}x)", figures(a), figures(b)),
            Fitted::Power => write!(out, "{}·x^{}", figures(a), figures(b)),
            Fitted::Log => write!(out, "{}·ln(x){}", figures(b), signed(a)),
            Fitted::Poly(_) => {
                for (power, by) in self.by.iter().enumerate().rev() {
                    let first = power + 1 == self.by.len();
                    let letter = match power {
                        0 => String::new(),
                        1 => "x".to_owned(),
                        power => format!("x{}", ['²', '³', '⁴', '⁵', '⁶'][power - 2]),
                    };
                    let _ = if first {
                        write!(out, "{}{letter}", figures(*by))
                    } else {
                        write!(out, "{}{letter}", signed(*by))
                    };
                }

                Ok(())
            }
        };
        let _ = write!(out, ", R² = {}", figures(self.r2));
        out
    }
}

// Three figures of a number, as an axis would write it
fn figures(value: f64) -> String {
    if value == 0.0 {
        return "0".to_owned();
    }

    let size = value.abs().log10().floor() as i32;

    if !(-4..6).contains(&size) {
        return format!("{value:.2e}").replace('-', "−");
    }

    let text = format!("{value:.*}", (2 - size).max(0) as usize);
    let text = if text.contains('.') {
        text.trim_end_matches('0').trim_end_matches('.')
    } else {
        &text
    };
    text.replace('-', "−")
}

fn signed(value: f64) -> String {
    let sign = if value < 0.0 { '−' } else { '+' };
    format!(" {sign} {}", figures(value.abs()))
}

// The polynomial nearest to points, from its constant up. Found on x brought between -1 and 1, where the powers of
// large numbers do not drown the small ones, then written for x itself
fn least_squares(xs: &[f64], ys: &[f64], degree: usize) -> Option<Vec<f64>> {
    let least = xs.iter().copied().fold(f64::INFINITY, f64::min);
    let most = xs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let (middle, half) = (f64::midpoint(least, most), (most - least) / 2.0);
    let size = degree + 1;
    // The columns 1, x, x²… made square to one another one by one (Gram and Schmidt's, twice for the rounding)
    let mut columns: Vec<Vec<f64>> = Vec::with_capacity(size);
    let mut upper = vec![vec![0.0; size]; size];
    let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();

    for power in 0..size {
        let mut column: Vec<f64> = xs
            .iter()
            .map(|x| ((x - middle) / half).powi(power as i32))
            .collect();

        for _ in 0..2 {
            for (nth, before) in columns.iter().enumerate() {
                let share = dot(before, &column);
                upper[nth][power] += share;

                for (one, other) in column.iter_mut().zip(before) {
                    *one -= share * other;
                }
            }
        }

        let length = dot(&column, &column).sqrt();

        if length < 1e-10 {
            return None;
        }

        upper[power][power] = length;
        column.iter_mut().for_each(|one| *one /= length);
        columns.push(column);
    }

    let mut scaled = vec![0.0; size];

    for row in (0..size).rev() {
        let known: f64 = (row + 1..size).map(|at| upper[row][at] * scaled[at]).sum();
        scaled[row] = (dot(&columns[row], ys) - known) / upper[row][row];
    }

    // c((x - m) / h) written in x, by Horner's rule on polynomials
    let mut by = vec![0.0; size];

    for one in scaled.iter().rev() {
        let mut next = vec![0.0; size];

        for (power, held) in by.iter().enumerate() {
            next[power] -= held * middle / half;

            if power + 1 < size {
                next[power + 1] += held / half;
            }
        }

        next[0] += one;
        by = next;
    }

    Some(by)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: &[f64], b: &[f64]) {
        assert_eq!(a.len(), b.len());

        for (a, b) in a.iter().zip(b) {
            assert!((a - b).abs() < 1e-9 * b.abs().max(1.0), "{a} is not {b}");
        }
    }

    #[test]
    fn a_line_is_fitted_as_a_spreadsheet_does() {
        // Anscombe's first set, whose line and R² are known
        let xs = [10.0, 8.0, 13.0, 9.0, 11.0, 14.0, 6.0, 4.0, 12.0, 7.0, 5.0];
        let ys = [
            8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68,
        ];
        let fit = Fit::of(Fitted::Poly(1), &xs, &ys).unwrap();
        close(&fit.by, &[3.000_090_909_090_909, 0.500_090_909_090_909]);
        close(&[fit.r2], &[0.666_542_459_508_775]);
        assert_eq!(fit.words(), "y = 0.5x + 3, R² = 0.667");
    }

    #[test]
    fn each_kind_finds_the_curve_its_points_are_on() {
        let xs: Vec<f64> = (1..=12).map(f64::from).collect();
        let on = |f: &dyn Fn(f64) -> f64| xs.iter().map(|x| f(*x)).collect::<Vec<_>>();
        let cases: [(Fitted, Vec<f64>, Vec<f64>); 4] = [
            (
                Fitted::Poly(3),
                on(&|x| 2.0 - x + 0.5 * x * x * x),
                vec![2.0, -1.0, 0.0, 0.5],
            ),
            (Fitted::Exp, on(&|x| 3.0 * (0.4 * x).exp()), vec![3.0, 0.4]),
            (Fitted::Log, on(&|x| 1.0 - 2.0 * x.ln()), vec![1.0, -2.0]),
            (Fitted::Power, on(&|x| 5.0 * x.powf(1.5)), vec![5.0, 1.5]),
        ];

        for (kind, ys, by) in cases {
            let fit = Fit::of(kind, &xs, &ys).unwrap();
            close(&fit.by, &by);
            close(&[fit.r2], &[1.0]);
        }

        // Far from zero, where the powers of x drown one another
        let years: Vec<f64> = (2000..2020).map(f64::from).collect();
        let ys: Vec<f64> = years.iter().map(|x| (x - 2010.0).powi(2)).collect();
        assert!(Fit::of(Fitted::Poly(2), &years, &ys).unwrap().r2 > 0.999_999);
    }

    #[test]
    fn a_fit_says_why_it_cannot() {
        assert!(Fit::of(Fitted::Poly(1), &[1.0, 1.0], &[2.0, 3.0]).is_err());
        assert!(Fit::of(Fitted::Poly(3), &[1.0, 2.0, 3.0], &[2.0, 3.0, 4.0]).is_err());
        assert!(Fit::of(Fitted::Exp, &[1.0, 2.0], &[-2.0, 3.0]).is_err());
        assert_eq!(Fitted::named("poly(9)"), None);
        assert_eq!(Fitted::named("poly(2)"), Some(Fitted::Poly(2)));
    }

    #[test]
    fn every_value_is_in_one_bin() {
        let held = |piece: &Piece| -> f64 { piece.stretches[0].chunks(2).map(|b| b[1].1).sum() };
        let values = [12.1, 11.8, 12.6, 13.0, 12.2];
        let chosen = histogram(&values, None);
        assert_eq!(held(&chosen), 5.0);
        // On round numbers
        assert_eq!(chosen.stretches[0][0], (11.5, 0.0));
        let asked = histogram(&values, Some(3));
        assert_eq!((asked.stretches[0].len(), held(&asked)), (6, 5.0));
        assert_eq!(held(&histogram(&[2.0; 7], None)), 7.0);
    }

    #[test]
    fn a_pie_puts_its_smallest_slices_together() {
        let name = |nth: usize| Name::Words(nth.to_string());
        let values: Vec<f64> = (1..=12).map(f64::from).collect();
        let slices = pie(&values, (1..=12).map(name).collect());
        assert_eq!(slices.len(), MOST_SLICES);
        assert_eq!(slices[7].name, Some(Name::Words("5 others".to_owned())));
        let whole: f64 = slices.iter().map(|slice| slice.stretches[0][0].1).sum();
        close(&[whole], &[1.0]);
    }

    #[test]
    fn a_piece_is_cut_to_its_view() {
        let line = Piece::new(Kind::Line, vec![vec![(-1.0, -1.0), (2.0, 2.0)]]);
        assert_eq!(
            line.placed((0.0, 1.0), (0.0, 1.0), 100).stretches,
            [[(0.0, 0.0), (1.0, 1.0)]]
        );
        let dots = Piece::new(Kind::Dots, vec![vec![(0.5, 0.5), (0.5, 0.5), (3.0, 0.5)]]);
        assert_eq!(
            dots.placed((0.0, 1.0), (0.0, 1.0), 100).stretches,
            [[(0.5, 0.5)]]
        );
        // Too many of them: the nearest are one, over the whole of the cloud
        let many = (0..5_000).map(|at| {
            (
                f64::from(at) / 5_000.0,
                f64::from(at * 37 % 5_000) / 5_000.0,
            )
        });
        let cloud = Piece::new(Kind::Dots, vec![many.collect()]);
        let left = &cloud.placed((0.0, 1.0), (0.0, 1.0), 800).stretches[0];
        assert!((300..=800).contains(&left.len()), "{}", left.len());
        assert!(left.iter().any(|(x, _)| *x > 0.95));
    }
}
