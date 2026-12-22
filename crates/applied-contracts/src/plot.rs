// A plot as a rich text's line holds it (docs/specs/plots-and-algebra.md, "Sending"): its axes and its curves'
// points, in characters of Unicode's private use, two a point, so that a plot goes wherever its block's text goes: the
// chunks, the changes, a copy, an undo. packages/contracts/src/board.plot.ts reads it alike; the shared
// fixture (fixtures/plots.json) holds both sides to the same places.
//
// A number from 0 to 4 095 is one character (set_formula.rs has the same ones). The text starts with the two ends of
// x and those of y, the bits of each in six characters; then x's unit, a sign, y's unit; then the curves,
// each after a sign, its stretches parted by another, a point being its share of the view across and up, then its
// name after a sign; then the marks, each after a sign: its x and its y as the axes' ends are, and its curve
// counted from one, 0 for where two curves meet.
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
    pub marks: Vec<(f64, f64, Option<usize>)>,
    pub shapes: Vec<(Shape, u8)>,
    pub labels: Vec<(f64, String)>,
}

/// How a curve's points are drawn.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Shape {
    #[default]
    Line,
    Dots,
    Boxes,
    Slices,
}

const NUMBER: u32 = 0xE100;
const NUMBERS: u32 = 4096;
const CURVE: char = '\u{E030}';
const LIFT: char = '\u{E031}';
const UNIT: char = '\u{E032}';
const NAME: char = '\u{E033}';
const MARK: char = '\u{E034}';
const SHAPE: char = '\u{E035}';
const LABEL: char = '\u{E036}';

fn number(value: u32) -> char {
    char::from_u32(NUMBER + value.min(NUMBERS - 1)).unwrap_or('\u{E100}')
}

// A number whole: its bits, twelve a character
fn whole(value: f64) -> impl Iterator<Item = char> {
    let bits = value.to_bits();
    (0..6).map(move |at| number((bits >> (12 * at)) as u32 & (NUMBERS - 1)))
}

// Words of a person's, without what would be read as a sign or a line's end
fn words(text: &str) -> impl Iterator<Item = char> + '_ {
    text.chars()
        .filter(|one| !one.is_control() && !('\u{E000}'..='\u{F8FF}').contains(one))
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

    for (at, name) in &plot.labels {
        out.push(LABEL);
        out.extend(whole(*at));
        out.extend(words(name));
    }

    let place =
        |share: f64| number((share.clamp(0.0, 1.0) * f64::from(NUMBERS - 1)).round() as u32);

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

    for (x, y, curve) in &plot.marks {
        out.push(MARK);
        out.extend(whole(*x));
        out.extend(whole(*y));
        out.push(number(curve.map_or(0, |curve| curve as u32 + 1)));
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
    let head: Vec<u32> = parts.next()?.chars().take(24).map_while(digit).collect();

    if head.len() < 24 {
        return None;
    }

    let ends: Vec<f64> = head
        .chunks(6)
        .map(|digits| {
            f64::from_bits(
                digits
                    .iter()
                    .rev()
                    .fold(0, |bits, digit| (bits << 12) | u64::from(*digit)),
            )
        })
        .collect();
    let (x, y) = ((ends[0], ends[1]), (ends[2], ends[3]));

    if !((x.1 - x.0).is_finite() && x.1 > x.0 && (y.1 - y.0).is_finite() && y.1 > y.0) {
        return None;
    }

    let share = |value: u32| f64::from(value) / f64::from(NUMBERS - 1);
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
        ..PlotShown::default()
    })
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
            marks: vec![(-10.0, 1.5, Some(1)), (10.0, -0.25, None)],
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
    }
}
