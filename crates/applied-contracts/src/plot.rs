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

/// PlotShown
///
/// Usage:  a plot to draw: each axis's ends and title, its unit in it ("" for none); its curves, each its
///         stretches of points, as shares of the view from its bottom-left corner; their names, "" for one said by
///         an axis; and the places marked, each its values and its curve.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlotShown {
    pub x: (f64, f64),
    pub y: (f64, f64),
    pub x_title: String,
    pub y_title: String,
    pub curves: Vec<Vec<Vec<(f64, f64)>>>,
    pub names: Vec<String>,
    pub marks: Vec<(f64, f64, Option<usize>)>,
}

const NUMBER: u32 = 0xE100;
const NUMBERS: u32 = 4096;
const CURVE: char = '\u{E030}';
const LIFT: char = '\u{E031}';
const UNIT: char = '\u{E032}';
const NAME: char = '\u{E033}';
const MARK: char = '\u{E034}';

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

    for (nth, curve) in plot.curves.iter().enumerate() {
        out.push(CURVE);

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
    let curves = parts
        .map(|curve| {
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
    }
}
