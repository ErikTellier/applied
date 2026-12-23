// What is drawn of lists and the curves fitted to them, from the formula typed (docs/specs/plots-and-algebra.md, items
// 8, 9, 16 and 17): the pieces, the names, the units and the refusals. charts.rs has the tests of the numbers alone.

mod common;

use applied_formulas::Value;
use applied_formulas::charts::{Kind, Name};
use applied_formulas::plot::Plot;
use common::Book;

const LISTS: &[(&str, &str)] = &[
    ("Times", "[12.1, 11.8, 12.6, 13.0, 12.2] s"),
    ("Load", "[100, 200, 300, 400] N"),
    ("Stretch", "[2.1, 3.9, 6.1, 7.9] mm"),
    ("One", "3"),
];

// The outcome of a formula beside the lists, and its words when it is no plot
fn outcome(formula: &str) -> Result<Value, String> {
    let mut book = Book::new();

    for (name, text) in LISTS {
        book.formula("Page", name, text);
    }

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

fn kinds(plot: &Plot) -> Vec<(Kind, u8)> {
    plot.pieces
        .iter()
        .map(|piece| (piece.kind, piece.color))
        .collect()
}

fn words(name: &Name) -> String {
    match name {
        Name::Words(words) => words.clone(),
        Name::Source(_) => "a line".to_owned(),
    }
}

#[test]
fn points_and_lines_know_their_units() {
    let cloud = plot("points(Load, Stretch)");
    assert_eq!(kinds(&cloud), [(Kind::Dots, 0)]);
    assert_eq!((cloud.x.unit.as_str(), cloud.y.unit.as_str()), ("N", "mm"));
    assert!(cloud.x.from < 100.0 && cloud.x.to > 400.0);
    assert_eq!(cloud.pieces[0].stretches[0].len(), 4);
    assert!(cloud.titles.0.is_some() && cloud.titles.1.is_some());
    assert_eq!(kinds(&plot("line(Times)")), [(Kind::Line, 0)]);
}

#[test]
fn a_scatter_says_its_fit_in_the_units_of_its_axes() {
    let fitted = plot("scatter(Load, Stretch, fit = linear)");
    assert_eq!(kinds(&fitted), [(Kind::Dots, 0), (Kind::Line, 1)]);
    let name = fitted.pieces[1].name.as_ref().map(words);
    assert_eq!(name.as_deref(), Some("y = 0.0196x + 0.1, R² = 0.998"));
    assert_eq!(kinds(&plot("scatter(Load, Stretch)")), [(Kind::Dots, 0)]);
    plot("scatter(Load, Stretch, fit = poly(2))");
    plot("scatter(Load, Stretch, fit = exp)");
}

#[test]
fn pieces_add_up_on_the_same_axes() {
    let both = plot("plot(x^2, points([1, 2, 3], [1, 4, 9]), line([1, 3], [0, 9]))");
    assert_eq!(both.curves.len(), 1);
    assert_eq!(kinds(&both), [(Kind::Dots, 1), (Kind::Line, 2)]);
    let ranged = plot("plot(points([1, 2, 3], [1, 4, 9]), x = 0..2.5)");
    assert_eq!((ranged.x.from, ranged.x.to), (0.0, 2.5));
    assert_eq!(ranged.pieces[0].stretches[0].len(), 2);
}

#[test]
fn bars_and_slices_have_the_names_given() {
    let names = |plot: &Plot| {
        plot.labels
            .iter()
            .map(|(_, name)| words(name))
            .collect::<Vec<_>>()
    };
    let bars = plot("bars([Red, One, 2024], [3, -5, 2])");
    assert_eq!(names(&bars), ["Red", "One", "2024"]);
    assert!(bars.y.from < -5.0 && bars.y.to > 3.0);
    assert_eq!(names(&plot("bars([4, 5, 6])")), ["1", "2", "3"]);
    assert_eq!(names(&plot("bars(One, One)")), ["a line", "a line"]);
    assert_eq!(
        names(&plot("bars(Load, Stretch)")),
        ["100 N", "200 N", "300 N", "400 N"]
    );

    // The words of logic are words there, alone, first or last too
    let logic =
        plot("bars([Salt and pepper, not sold, Now or never, 'and', and], [1, 2, 3, 4, 5])");
    assert_eq!(
        names(&logic),
        ["Salt and pepper", "not sold", "Now or never", "and", "and"]
    );
    let shares = plot("pie([Bread and butter, One], [3, 1])");
    let share = shares.pieces[0].name.as_ref().map(words);
    assert!(
        share.is_some_and(|name| name.starts_with("Bread and butter")),
        "{shares:?}"
    );

    let pie = plot("pie([Rent, Food], [3, 1])");
    assert_eq!(kinds(&pie), [(Kind::Slices, 0), (Kind::Slices, 1)]);
    assert_eq!(pie.pieces[1].stretches, [[(0.75, 0.25)]]);
}

#[test]
fn a_histogram_and_a_box_plot_show_a_spread() {
    let bins = plot("histogram(Times)");
    assert_eq!((bins.x.unit.as_str(), bins.y.unit.as_str()), ("s", ""));
    assert_eq!(kinds(&bins), [(Kind::Boxes, 0)]);
    assert_eq!(plot("histogram(Times, 4)").pieces[0].stretches[0].len(), 8);
    let boxes = plot("boxplot(Times, [12, 12, 12, 13, 90] s)");
    // Its whiskers, its boxes, its medians, and the value far from the others
    let last = boxes.pieces.last().unwrap();
    assert_eq!(
        (boxes.pieces.len(), last.kind, last.stretches[0].len()),
        (4, Kind::Dots, 1)
    );
}

#[test]
fn a_fit_is_a_function_with_units() {
    let shown = |formula: &str| match outcome(formula) {
        Ok(value) => value.shown(None).text(),
        Err(why) => why,
    };
    // In the SI's units: 0.0196 mm a newton
    assert_eq!(shown("linfit(Load, Stretch)(500 N)"), "9.9 mm");
    assert_eq!(shown("polyfit([1, 2, 3], [1, 4, 9], 2)(4)"), "16");
    assert_eq!(shown("round(expfit([0, 1, 2], [1, 2, 4])(3), 9)"), "8");
    assert_eq!(shown("round(powerfit([1, 2, 4], [3, 12, 48])(3), 9)"), "27");
    assert_eq!(shown("round(logfit([1, 2, 4], [0, 1, 2])(8), 9)"), "3");
    assert_eq!(shown("r2(linfit([1, 2, 3], [2, 4, 6]))"), "1");
    assert_eq!(
        shown("round(corr([1, 2, 3, 4], [1, 3, 2, 5]), 6)"),
        "0.8315"
    );
    assert_eq!(shown("spearman([1, 2, 3, 4], [1, 10, 100, 1000])"), "1");
    assert_eq!(shown("cov([1, 2, 3], [2, 4, 6])"), "2");
    assert_eq!(
        shown("cov(Load, [1, 2, 3, 4] m)").split(' ').next(),
        Some("166.7")
    );
}

#[test]
fn what_cannot_be_drawn_says_why() {
    for (formula, why) in [
        ("histogram([1, 2, 3])", "5 values or more"),
        ("boxplot([1, 2, 3])", "5 values or more"),
        ("points(Load, Times)", "4"),
        ("pie([1, -1])", "no value under 0"),
        ("plot(sin(x), bars([1, 2]))", "drawn alone"),
        ("plot(points(Load, Stretch), points(Times, Times))", ""),
        ("scatter(Load, Stretch, fit = round)", "fit = linear"),
        ("scatter(Load, Stretch, linear)", "fit = linear"),
        ("scatter([1, 1], [2, 3], fit = linear)", "2 different x"),
        ("r2(x -> x^2)", "R2 is a fit's"),
        ("corr([1, 1, 1], [1, 2, 3])", "all the same"),
        ("histogram(Times, 0)", "1 to 500 bins"),
        ("bars([1..201])", "200 bars at most"),
        ("histogram(Times) + 1", "not a number"),
    ] {
        match outcome(formula) {
            Err(said) => assert!(said.contains(why), "{formula}: {said}"),
            Ok(value) => panic!("{formula}: {value:?}"),
        }
    }
}

#[test]
fn a_chart_is_written_as_it_was_typed() {
    for text in [
        "scatter(Load, Stretch, fit = linear)",
        "scatter(Load, Stretch, fit = poly(3))",
        "bars([Red, Green], [3, 5])",
        "bars(['Salt and pepper', Green], [3, 5])",
        "plot(x^2, points(Load, Stretch), x = 0..5)",
        "boxplot(Times, Load)",
        "linfit(Load, Stretch)(500 N)",
    ] {
        let mut book = Book::new();

        for (name, text) in LISTS {
            book.formula("Page", name, text);
        }

        let id = book.formula("Page", "P", text);
        book.run();
        assert_eq!(book.show(id), text);
    }
}

#[test]
fn laws_of_chance_are_values() {
    let shown = |formula: &str| match outcome(formula) {
        Ok(value) => value.shown(None).text(),
        Err(why) => why,
    };
    for (formula, said) in [
        ("cdf(normal(0, 1), 1.96)", "0.975"),
        ("inverse(normal(0, 1), 0.975)", "1.96"),
        ("cdf(normal(12 s, 0.5 s), 12 s)", "0.5"),
        ("inverse(normal(12 s, 500 ms), 0.5)", "12 s"),
        ("pdf(uniform(0 s, 4 s), 1 s) * 4 s", "1"),
        ("pdf(uniform(0 s, 4 s), 1 s)", "0.25 /s"),
        ("pdf(binomial(10, 0.5), 5)", "0.2461"),
        ("cdf(poisson(4), [2, 3])", "[0.2381, 0.4335]"),
        ("cdf(exponential(1 / (2 s)), 2 s)", "0.6321"),
        ("cdf(student(10), 0)", "0.5"),
        ("cdf(chi2(3), 7.815)", "0.95"),
        ("normal(12 s, 0.5 s)", "Normal law (12 s, 0.5 s)"),
        ("binomial(10, 0.5)", "Binomial law (10, 0.5)"),
        ("pdf(normal(0, 1))", "Function of x"),
        ("cdf(normal(0, 1))(0)", "0.5"),
        ("count(sample(normal(0, 1), 100))", "100"),
        ("min(sample(uniform(2 m, 3 m), 50)) > 2 m", "True"),
    ] {
        assert_eq!(shown(formula), said, "{formula}");
    }

    for (formula, why) in [
        ("normal(0, 0)", "over 0"),
        ("normal(0 s, 1)", ""),
        ("binomial(2.5, 0.5)", "whole number of tries"),
        ("cdf(normal(0 s, 1 s), 1 m)", ""),
        ("inverse(normal(0, 1), 1)", "between 0 and 1"),
        ("pdf(3, 1)", "takes a law of chance"),
        ("sample(normal(0, 1), 0)", "1 to 100 000"),
        ("normal(0, 1) + 1", "not a number"),
        ("mean(normal(0, 1))", "not a number"),
    ] {
        let said = outcome(formula).expect_err(formula);
        assert!(said.contains(why), "{formula}: {said}");
    }
}

#[test]
fn bars_of_a_law_are_named_beside_others() {
    let alone = plot("plot(pdf(poisson(6)))");
    assert!(alone.pieces[0].name.is_none() && alone.titles.1.is_some());

    for formula in [
        "plot(pdf(binomial(20, 0.3)), pdf(poisson(6)))",
        "plot(pdf(poisson(6)), pdf(poisson(6)))",
        "plot(pdf(poisson(6)), x -> x / 100)",
    ] {
        let several = plot(formula);
        assert!(
            several.pieces.iter().all(|piece| piece.name.is_some()),
            "{formula}"
        );
        assert!(several.titles.1.is_none(), "{formula}");
    }
}

#[test]
fn a_law_is_drawn_where_it_is_worth_seeing() {
    let bell = plot("plot(pdf(normal(12 s, 0.5 s)))");
    assert_eq!(
        (bell.x.from, bell.x.to, bell.x.unit.as_str()),
        (10.0, 14.0, "s")
    );
    assert_eq!(bell.curves.len(), 1);
    let bars = plot("plot(pdf(binomial(10, 0.5)))");
    assert_eq!(
        (bars.curves.len(), kinds(&bars)),
        (0, vec![(Kind::Boxes, 0)])
    );
    assert_eq!(bars.pieces[0].stretches[0].len(), 22);
    assert_eq!(plot("plot(cdf(normal(0, 1)), x = -2..2)").x.to, 2.0);
}

#[test]
fn a_sample_is_its_lines_own() {
    let mut book = Book::new();
    let ids = [
        book.formula("Page", "A", "sample(normal(0, 1), 5)"),
        book.formula("Page", "B", "sample(normal(0, 1), 5)"),
        book.formula(
            "Page",
            "C",
            "sample(normal(0, 1), 5) - sample(normal(0, 1), 5)",
        ),
        book.formula("Page", "D", "sample(normal(0, 1), 5, 2)"),
    ];
    book.run();
    let first: Vec<String> = ids.iter().map(|id| book.shown(*id)).collect();
    book.run();
    let again: Vec<String> = ids.iter().map(|id| book.shown(*id)).collect();
    assert_eq!(first, again);
    assert_ne!(first[0], first[1]);
    assert_ne!(first[2], "[0, 0, 0, … 5 values]");
    assert!(first[3].starts_with('['));
}

#[test]
fn whatever_is_drawn_fits_in_a_block() {
    let bell = "sample(normal(0, 1), 3000)";
    for formula in [
        format!("points({bell}, {bell})"),
        format!("line({bell}, {bell})"),
        format!("plot(sin(50 * x), cos(60 * x), sin(70 * x), points({bell}, {bell}))"),
        format!("histogram({bell}, 500)"),
        "bars([1..200])".to_owned(),
        format!("boxplot({})", vec![bell; 25].join(", ")),
        "plot(pdf(poisson(1000000)))".to_owned(),
    ] {
        let plot = plot(&formula);
        let curves: usize = plot.curves.iter().flatten().map(Vec::len).sum();
        let pieces = plot.pieces.iter().flat_map(|piece| &piece.stretches);
        let points = curves + pieces.map(Vec::len).sum::<usize>();
        // Two signs a point, one more a stretch, and about forty a name with its place
        let signs = 2 * points + 34 * plot.labels.len();
        assert!(signs < 4_600, "{formula}: {signs}");
    }
}
