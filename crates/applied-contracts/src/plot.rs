// A plot as a rich text's line holds it (docs/specs/plots-and-algebra.md, "Sending"): its axes and its curves'
// points, in characters of Unicode's private use, two a point, so that a plot goes wherever its block's text goes: the
// chunks, the changes, a copy, an undo. packages/contracts/src/board.plot.ts reads it alike; the shared
// fixture (fixtures/plots.json) holds both sides to the same places.
//
// A number from 0 to 4 095 is one character (set_formula.rs has the same ones). The text starts with the two ends of
// x and those of y, the bits of each in six characters; then x's unit, a sign, y's unit; then the curves,
// each after a sign, its stretches parted by another, a point being its share of the view across and up, then its
// name after a sign; then the marks, each after a sign: its x and its y as the axes' ends are, and its curve
// counted from one, 0 for where two curves meet; then, when one of them is known so, its x and its y as they are
// exactly, √2, parted by the names' sign.
//
// A plot whose step across is as long as one up has, after its titles, a sign and the part of it asked for: its left,
// right, bottom and top, as shares of the whole. It is drawn larger than that, for its block's shape to be filled.
//
// A curve that is not a line in its own colour starts with a sign, how it is drawn (Shape) and its colour in the
// plots' palette: dots are points; boxes are pairs of points, their bottom-left corner then their top-right one; a
// slice is one point, where it starts and how much it takes, as shares of a turn. After the titles, each place named
// along x: a sign, its x as an axis's end is, and its name.

/// PlotShown
///
/// Usage:  a plot to draw: each axis's ends and title, its unit in it ("" for none); its curves, each its
///         stretches of points, as shares of the view from its bottom-left corner; their names, "" for one said by
///         an axis; the places marked, each its values and its curve; how each curve is drawn and its colour, a line
///         in its own where left out; and the places named along x.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlotShown {
    pub x: (f64, f64),
    pub y: (f64, f64),
    pub x_title: String,
    pub y_title: String,
    pub curves: Vec<Vec<Vec<(f64, f64)>>>,
    pub names: Vec<String>,
    pub marks: Vec<(f64, f64, Option<usize>, [String; 2])>,
    pub shapes: Vec<(Shape, u8)>,
    pub labels: Vec<(f64, String)>,
    /// The part asked for, left, right, bottom and top as shares of the whole, when a step across is as long as one up:
    /// what is shown is it and what its block's shape adds around (`shown_in`).
    pub focus: Option<[f64; 4]>,
}

/// How a curve's points are drawn.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Shape {
    #[default]
    Line,
    Dots,
    Boxes,
    Slices,
    Hatch,
}

const NUMBER: u32 = 0xE100;
const NUMBERS: u32 = 4096;
const CURVE: char = '\u{E030}';
const LIFT: char = '\u{E031}';
pub(crate) const UNIT: char = '\u{E032}';
pub(crate) const NAME: char = '\u{E033}';
const MARK: char = '\u{E034}';
const SHAPE: char = '\u{E035}';
const LABEL: char = '\u{E036}';
const FOCUS: char = '\u{E037}';

pub(crate) fn number(value: u32) -> char {
    char::from_u32(NUMBER + value.min(NUMBERS - 1)).unwrap_or('\u{E100}')
}

// A number whole: its bits, twelve a character
pub(crate) fn whole(value: f64) -> impl Iterator<Item = char> {
    let bits = value.to_bits();
    (0..6).map(move |at| number((bits >> (12 * at)) as u32 & (NUMBERS - 1)))
}

// As many numbers whole as asked for, taken from the characters given
pub(crate) fn ends_of<const N: usize>(from: &mut std::str::Chars<'_>) -> Option<[f64; N]> {
    let mut ends = [0.0; N];

    for end in &mut ends {
        let mut bits = 0_u64;

        for at in 0..6 {
            let digit = u32::from(from.next()?).checked_sub(NUMBER)?;

            if digit >= NUMBERS {
                return None;
            }

            bits |= u64::from(digit) << (12 * at);
        }

        *end = f64::from_bits(bits);
    }

    Some(ends)
}

// Words of a person's, without what would be read as a sign or a line's end
pub(crate) fn words(text: &str) -> impl Iterator<Item = char> + '_ {
    text.chars().filter(|one| {
        !one.is_control() && !('\u{E000}'..='\u{F8FF}').contains(one) && *one < '\u{F0000}'
    })
}

/// shape_of
///
/// Args:    shapes: a plot's; nth: a curve
/// Returns: how it is drawn, and its colour: a line in its own when nothing says it
pub fn shape_of(shapes: &[(Shape, u8)], nth: usize) -> (Shape, u8) {
    shapes.get(nth).copied().unwrap_or((Shape::Line, nth as u8))
}

/// write_plot
///
/// Args:    plot: one to draw
/// Returns: the characters that hold it
pub fn write_plot(plot: &PlotShown) -> String {
    let mut out = String::new();

    for end in [plot.x.0, plot.x.1, plot.y.0, plot.y.1] {
        out.extend(whole(end));
    }

    out.extend(words(&plot.x_title));
    out.push(UNIT);
    out.extend(words(&plot.y_title));
    let place =
        |share: f64| number((share.clamp(0.0, 1.0) * f64::from(NUMBERS - 1)).round() as u32);

    if let Some(focus) = plot.focus {
        out.push(FOCUS);
        out.extend(focus.map(place));
    }

    for (at, name) in &plot.labels {
        out.push(LABEL);
        out.extend(whole(*at));
        out.extend(words(name));
    }

    for (nth, curve) in plot.curves.iter().enumerate() {
        out.push(CURVE);
        let (shape, color) = shape_of(&plot.shapes, nth);

        if (shape, color) != (Shape::Line, nth as u8) {
            out.push(SHAPE);
            out.push(number(shape as u32));
            out.push(number(u32::from(color)));
        }

        for (at, stretch) in curve.iter().enumerate() {
            if at > 0 {
                out.push(LIFT);
            }

            out.extend(stretch.iter().flat_map(|(x, y)| [place(*x), place(*y)]));
        }

        if let Some(name) = plot.names.get(nth).filter(|name| !name.is_empty()) {
            out.push(NAME);
            out.extend(words(name));
        }
    }

    for (x, y, curve, exact) in &plot.marks {
        out.push(MARK);
        out.extend(whole(*x));
        out.extend(whole(*y));
        out.push(number(curve.map_or(0, |curve| curve as u32 + 1)));

        if exact.iter().any(|one| !one.is_empty()) {
            out.extend(words(&exact[0]));
            out.push(NAME);
            out.extend(words(&exact[1]));
        }
    }

    out
}

/// read_plot
///
/// Args:    text: what write_plot wrote
/// Returns: the plot, its names and its marks left out; None for one that cannot be read
/// Purpose: the thumbnails (applied-server's thumbs.rs), which draw its axes and its curves alone
pub fn read_plot(text: &str) -> Option<PlotShown> {
    let digit = |one: char| (one as u32).checked_sub(NUMBER).filter(|n| *n < NUMBERS);
    let drawn = text.split(MARK).next()?;
    let mut parts = drawn.split(CURVE);
    let first = parts.next()?;
    let ends: [f64; 4] = ends_of(&mut first.chars())?;
    let (x, y) = ((ends[0], ends[1]), (ends[2], ends[3]));

    if !((x.1 - x.0).is_finite() && x.1 > x.0 && (y.1 - y.0).is_finite() && y.1 > y.0) {
        return None;
    }

    let share = |value: u32| f64::from(value) / f64::from(NUMBERS - 1);
    let focus = first
        .split_once(FOCUS)
        .and_then(|(_, rest)| {
            let digits: Vec<u32> = rest.chars().take(4).map_while(digit).collect();
            digits.try_into().ok()
        })
        .map(|digits: [u32; 4]| digits.map(share));
    let mut shapes = Vec::new();
    let curves = parts
        .enumerate()
        .map(|(nth, curve)| {
            let mut own = curve.chars();
            let (shape, curve) = if own.next() == Some(SHAPE) {
                let shape = match own.next().and_then(digit) {
                    Some(1) => Shape::Dots,
                    Some(2) => Shape::Boxes,
                    Some(3) => Shape::Slices,
                    Some(4) => Shape::Hatch,
                    _ => Shape::Line,
                };
                let color = own.next().and_then(digit).unwrap_or(0);
                ((shape, color as u8), own.as_str())
            } else {
                ((Shape::Line, nth as u8), curve)
            };
            shapes.push(shape);
            curve
                .split(NAME)
                .next()
                .unwrap_or_default()
                .split(LIFT)
                .map(|stretch| {
                    let places: Vec<u32> = stretch.chars().filter_map(digit).collect();
                    places
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .map(|[x, y]| (share(*x), share(*y)))
                        .collect()
                })
                .collect()
        })
        .collect();

    Some(PlotShown {
        x,
        y,
        curves,
        shapes,
        focus,
        ..PlotShown::default()
    })
}

impl PlotShown {
    /// shown_in
    ///
    /// Args:    width, height: the sides of where it is drawn, in one unit
    /// Returns: it as it is seen there: itself, or, when a step across is as long as one up, the part it asks for and
    ///          what the place's shape adds around, its points shares of that, some of them past its sides
    ///          (plots.ts's shownIn does the same)
    pub fn shown_in(self, width: f64, height: f64) -> PlotShown {
        let Some([left, right, bottom, top]) = self.focus.filter(|_| width > 0.0 && height > 0.0)
        else {
            return self;
        };
        let (wide, tall) = (self.x.1 - self.x.0, self.y.1 - self.y.0);
        let across = ((right - left) * wide).max((top - bottom) * tall * width / height);
        let up = across * height / width;
        let x = self.x.0 + f64::midpoint(left, right) * wide - across / 2.0;
        let y = self.y.0 + f64::midpoint(bottom, top) * tall - up / 2.0;
        let seen = |&(a, b): &(f64, f64)| {
            (
                (self.x.0 + a * wide - x) / across,
                (self.y.0 + b * tall - y) / up,
            )
        };
        PlotShown {
            curves: self
                .curves
                .iter()
                .map(|curve| {
                    curve
                        .iter()
                        .map(|line| line.iter().map(seen).collect())
                        .collect()
                })
                .collect(),
            x: (x, x + across),
            y: (y, y + up),
            focus: None,
            ..self
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plot_is_written_as_the_page_reads_it() {
        let written = write_plot(&PlotShown {
            x: (-10.0, 10.0),
            y: (-0.25, 1.5),
            x_title: "s".into(),
            y_title: "m/s".into(),
            curves: vec![
                vec![vec![(0.0, 0.0), (1.0, 1.0)], vec![(0.5, 0.5), (0.75, 0.25)]],
                vec![vec![(0.0, 1.0), (1.0, 0.0)]],
            ],
            names: vec![String::new(), "f\n(t)".into()],
            marks: vec![
                (-10.0, 1.5, Some(1), ["-√100".into(), String::new()]),
                (10.0, -0.25, None, Default::default()),
            ],
            ..PlotShown::default()
        });
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../../packages/contracts/fixtures/plots.json"
        ))
        .unwrap();
        assert_eq!(fixture[0]["text"], written);

        let read = read_plot(&written).unwrap();
        assert_eq!((read.x, read.y), ((-10.0, 10.0), (-0.25, 1.5)));
        assert_eq!(read.curves[1], [[(0.0, 1.0), (1.0, 0.0)]]);
        assert_eq!(read.curves[0].len(), 2);
        assert!(read_plot("no plot").is_none());

        // What is drawn of lists: bars with their names, dots, then the line fitted to them
        let drawn = PlotShown {
            x: (0.0, 3.0),
            y: (-1.0, 9.0),
            curves: vec![
                vec![vec![(0.25, 0.0), (0.5, 1.0)]],
                vec![vec![(0.5, 0.5)]],
                vec![vec![(0.0, 0.0), (1.0, 1.0)]],
            ],
            names: vec![String::new(), String::new(), "y = 2x".into()],
            shapes: vec![(Shape::Boxes, 0), (Shape::Dots, 15), (Shape::Line, 2)],
            labels: vec![(1.0, "Red".into()), (2.0, "Green".into())],
            ..PlotShown::default()
        };
        let written = write_plot(&drawn);
        assert_eq!(fixture[1]["text"], written);
        assert_eq!(read_plot(&written).unwrap().shapes, drawn.shapes);

        // A region, round: twice as wide as what it asks for
        let round = PlotShown {
            x: (-4.0, 4.0),
            y: (-4.0, 4.0),
            curves: vec![
                vec![vec![(0.25, 0.5), (0.75, 0.5)]],
                vec![vec![(0.5, 0.25), (0.5, 0.75)]],
            ],
            names: vec!["x < 2".into()],
            shapes: vec![(Shape::Line, 0), (Shape::Hatch, 0)],
            focus: Some([0.0, 1.0, 0.0, 1.0]),
            ..PlotShown::default()
        };
        let written = write_plot(&round);
        assert_eq!(fixture[2]["text"], written);
        let read = read_plot(&written).unwrap();
        assert_eq!((read.focus, &read.shapes), (round.focus, &round.shapes));
        let seen = read.shown_in(200.0, 100.0);
        assert_eq!((seen.x, seen.y), ((-8.0, 8.0), (-4.0, 4.0)));
        assert!((seen.curves[0][0][0].0 - 0.375).abs() < 1e-3);
    }
}
