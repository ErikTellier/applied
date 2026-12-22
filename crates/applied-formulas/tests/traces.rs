// The plots of what is no function of x, from the formula typed (docs/specs/plots-and-algebra.md, items 8, 9 and 12):
// paths, polar curves, equations and regions, with their room, their marks and their refusals. traces.rs has the tests
// of the numbers alone.

mod common;

use applied_formulas::charts::Kind;
use applied_formulas::plot::Plot;
use applied_formulas::{Formula, Value};
use common::Book;

fn outcome(formula: &str) -> Result<Value, String> {
    let mut book = Book::new();
    book.formula("Page", "One", "3");
    let id = book.formula("Page", "P", formula);
    book.run();
    match book.sheet.outcome(id) {
        Some(Ok(value)) => Ok(value.clone()),
        _ => Err(book.shown(id)),
    }
}

fn plot(formula: &str) -> Plot {
    match outcome(formula) {
        Ok(Value::Plot(plot)) => *plot,
        other => panic!("{formula}: {other:?}"),
    }
}

// A piece's points in the axes' numbers
fn places(plot: &Plot, piece: usize) -> Vec<(f64, f64)> {
    plot.pieces[piece]
        .stretches
        .iter()
        .flatten()
        .map(|(x, y)| {
            (
                plot.x.from + x * (plot.x.to - plot.x.from),
                plot.y.from + y * (plot.y.to - plot.y.from),
            )
        })
        .collect()
}

fn on(plot: &Plot, holds: impl Fn(f64, f64) -> f64, near: f64) {
    let places = places(plot, 0);
    assert!(places.len() > 20, "{} places", places.len());

    for (x, y) in places {
        assert!(holds(x, y).abs() < near, "{x} {y}: {}", holds(x, y));
    }
}

fn marks(formula: &str) -> Vec<(f64, f64)> {
    let mut marks: Vec<(f64, f64)> = plot(formula)
        .marks
        .iter()
        .map(|mark| (mark.x, mark.y))
        .collect();
    marks.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    marks
}

fn close(found: &[(f64, f64)], wanted: &[(f64, f64)]) {
    assert_eq!(found.len(), wanted.len(), "{found:?}");

    for (a, b) in found.iter().zip(wanted) {
        assert!(
            (a.0 - b.0).abs() < 1e-7 && (a.1 - b.1).abs() < 1e-7,
            "{found:?}"
        );
    }
}

#[test]
fn a_circle_is_the_same_said_three_ways() {
    for formula in [
        "plot((2 * cos(t), 2 * sin(t)))",
        "polar(2)",
        "plot(polar(2))",
        "plot(x^2 + y^2 = 4)",
        "plot((2 * cos(t), 2 * sin(t)), t = 0..2 * pi)",
        "polar(2, θ = 0..2 * pi)",
    ] {
        let made = plot(formula);
        on(&made, |x, y| x.hypot(y) - 2.0, 2e-3);
        // Round: one step across as long as one up, whatever the part asked for
        let focus = made.focus.expect("a circle is round");
        let (wide, tall) = (made.x.to - made.x.from, made.y.to - made.y.from);
        assert!((wide - tall).abs() < 1e-9, "{formula}");
        let across = (focus[1] - focus[0]) * wide;
        assert!((4.2..5.6).contains(&across), "{formula}: {across}");
    }
}

#[test]
fn an_equation_finds_its_own_room() {
    on(
        &plot("plot(x^2 + y^2 = 2500)"),
        |x, y| x.hypot(y) - 50.0,
        0.05,
    );
    on(
        &plot("plot(x^2 + y^2 = 0.0025)"),
        |x, y| x.hypot(y) - 0.05,
        5e-5,
    );
    // With units, a range says them
    let made = plot("plot(x^2 + y^2 = 4 m^2, x = -3 m..3 m)");
    assert_eq!((made.x.unit.as_str(), made.y.unit.as_str()), ("m", "m"));
    on(&made, |x, y| x.hypot(y) - 2.0, 2e-3);
    // Both ranges said: they are what is shown
    let made = plot("plot(x^2 + y^2 = 4, x = 0..3, y = -1..5)");
    assert_eq!(made.focus, None);
    assert_eq!(
        (made.x.from, made.x.to, made.y.from, made.y.to),
        (0.0, 3.0, -1.0, 5.0)
    );
    // Other letters
    on(
        &plot("plot(u^2 + v^2 = 1, u = -2..2, v = -2..2)"),
        |x, y| x.hypot(y) - 1.0,
        2e-3,
    );
}

#[test]
fn y_equals_a_function_is_its_curve() {
    let made = plot("plot(y = x^2, x = 0..5)");
    assert_eq!((made.curves.len(), made.pieces.len()), (1, 0));
    assert!(made.y.to > 25.0 && made.focus.is_none());
    assert_eq!(plot("plot(x^2, x = 0..5, y = 0..10)").y.to, 10.0);
}

#[test]
fn a_region_is_hatched_and_a_strict_border_is_dashed() {
    let open = plot("plot(y < x^2)");
    let closed = plot("plot(y <= x^2)");
    let kinds = |plot: &Plot| {
        plot.pieces
            .iter()
            .map(|piece| piece.kind)
            .collect::<Vec<_>>()
    };
    assert_eq!(kinds(&open), [Kind::Line, Kind::Hatch]);
    assert!(open.pieces[0].stretches.len() > 10 * closed.pieces[0].stretches.len());

    for (x, y) in places(&open, 1) {
        assert!(y <= x * x + 0.05, "{x} {y}");
    }

    // A half disc: its border is the half circle and its foot, and nothing past them
    let half = plot("plot(x^2 + y^2 <= 4 and y >= 0)");

    for (x, y) in places(&half, 0).into_iter().chain(places(&half, 1)) {
        assert!(x.hypot(y) < 2.02 && y > -0.02, "{x} {y}");
    }

    assert!(half.x.to < 6.0);
}

#[test]
fn marks_are_found_on_every_kind() {
    let half = 2.0_f64.sqrt();
    close(
        &marks("plot(x^2 + y^2 = 4, roots)"),
        &[(-2.0, 0.0), (2.0, 0.0)],
    );
    close(
        &marks("plot(polar(2), extrema)"),
        &[(0.0, -2.0), (0.0, 2.0)],
    );
    let crossing = [(-half, -half), (half, half)];
    close(&marks("plot(x, x^2 + y^2 = 4, intersections)"), &crossing);
    close(&marks("plot(x, polar(2), intersections)"), &crossing);
    close(
        &marks("plot(x - y = 0, x^2 + y^2 = 4, intersections)"),
        &crossing,
    );
    close(
        &marks("plot(x - y = 0, polar(2), intersections)"),
        &crossing,
    );
    close(
        &marks("plot((t, t), polar(2), intersections, t = -3..3)"),
        &crossing,
    );
}

#[test]
fn it_is_written_as_it_was_typed() {
    for text in [
        "plot((cos(t), sin(t)))",
        "plot((t^2, t), t = -1..1)",
        "plot(x, (cos(t), sin(t)), t = 0..3, x = 0..2)",
        "plot(x^2 + y^2 = 4)",
        "plot(x = 3)",
        "plot(y < x^2, x = 0..5, y = 0..9)",
        "plot(y = x^2, x = 0..5)",
        "plot(u^2 + v^2 = 1, u = -2..2, v = -2..2)",
        "polar(1 + cos(θ))",
        "polar(t, t = 0..9)",
        "plot(polar(2), x, x = -3..3)",
    ] {
        let read = Formula::read(text).unwrap_or_else(|fault| panic!("{text}: {fault:?}"));
        let again = Formula::read(&read.stored()).unwrap();
        assert_eq!(read, again, "{text} as {}", read.stored());
    }
}

#[test]
fn it_says_why_it_draws_nothing() {
    let why = |formula: &str| outcome(formula).unwrap_err();
    assert!(why("plot(x^2 + y^2 = -1)").contains("No point was found"));
    assert!(why("plot((1, 2, 3))").contains("two functions"));
    assert!(why("plot(x^2 + y^2 = 4 s, x = -3 m..3 m)").contains("cannot be compared"));
    assert!(why("plot(x^2 + y^2 = 4, y = 0..3)").contains("range of x first"));
    assert!(why("plot(sin(9 * x) < cos(9 * y))").contains("shorter ranges"));
    assert!(why("polar(2, θ = 0 m..3 m)").contains("angle"));
}

#[test]
fn whatever_is_drawn_fits_in_a_block() {
    for formula in [
        "plot(sin(3 * x) = cos(3 * y))",
        "plot(sin(5 * x) < cos(5 * y), x = -2..2, y = -2..2)",
        "polar(θ, θ = 0..300)",
        "plot(sin(x * y) > 0, polar(sin(7 * θ)), tan(x) = y)",
    ] {
        let start = std::time::Instant::now();
        let made = plot(formula);
        let points: usize = made
            .pieces
            .iter()
            .flat_map(|piece| &piece.stretches)
            .map(|line| 2 * line.len() + 1)
            .sum();
        println!("{formula}: {points} signs, {:?}", start.elapsed());
        assert!(points < 4_700, "{formula}: {points}");
    }
}
