// The list functions, from the formula typed (docs/specs/plots-and-algebra.md, item 18): what each gives, the units it
// keeps, what it refuses, and the names of a page that win over them.

mod common;

use applied_formulas::{Names, Place, Value, bind_typed, show};
use common::{Book, calc};

const LISTS: &[(&str, &str)] = &[
    ("Times", "[12.1, 11.8, 12.6, 13.0, 12.2] s"),
    ("Load", "[100, 200, 300, 400] N"),
    ("Stretch", "[2.1, 3.9, 6.1, 7.9] mm"),
    ("One", "3"),
    ("Short", "t -> t < 12.15 s"),
    ("Work", "(f, d) -> f * d"),
];

fn book(formula: &str) -> (Book, i64) {
    let mut book = Book::new();

    for (name, text) in LISTS {
        book.formula("Page", name, text);
    }

    let id = book.formula("Page", "P", formula);
    book.run();
    (book, id)
}

fn shown(formula: &str) -> String {
    let (book, id) = book(formula);
    book.shown(id)
}

// A formula typed on a page that has these lines, and how it is written back
fn typed(text: &str, lines: &[(&str, &str)]) -> Result<(String, String), String> {
    let mut book = Book::new();
    let mut functions = std::collections::HashSet::new();

    for (name, formula) in lines {
        let id = book.formula("Page", name, formula);
        if formula.contains("->") {
            functions.insert(id);
        }
    }

    let names: Names = book.names().with_functions(functions);
    let here = Place {
        page: "Page".to_owned(),
        section: None,
    };
    let formula =
        bind_typed(text, &names, &here, true).map_err(|fault| fault.words(&|_| String::new()))?;
    let written = show(&formula, &names, &here);
    let mut sheet_book = book;
    let id = sheet_book.formula("Page", "Answer", "0");
    sheet_book.run();
    sheet_book
        .sheet
        .set(applied_formulas::Line::formula(id, &formula.stored()));
    sheet_book.sheet.calculate();
    Ok((written, sheet_book.shown(id)))
}

#[test]
fn a_list_is_ordered_and_chosen_from_in_its_unit() {
    for (formula, said) in [
        ("sort([3, 1, 2])", "[1, 2, 3]"),
        ("sort(Times)[1]", "11.8 s"),
        ("sort(Times)[-1]", "13 s"),
        ("reverse(sort([3, 1, 2]))", "[3, 2, 1]"),
        ("reverse([1 m, 2 m])", "[2, 1] m"),
        ("unique([3, 1, 3, 2, 1])", "[3, 1, 2]"),
        ("unique([1 m, 100 cm, 2 m])", "[1, 2] m"),
        ("filter(Times, t -> t < 12.15 s)", "[12.1, 11.8] s"),
        ("filter(Times, Short)", "[12.1, 11.8] s"),
        ("filter(Stretch, Load > 250 N)", "[6.1, 7.9] mm"),
        ("count(filter(Times, t -> t > 1 min))", "0"),
        ("map([1, 2, 3], x -> x^2)", "[1, 4, 9]"),
        ("map(Load, f -> f * 2 m)", "[200, 400, 600, 800] J"),
        ("map([1, 2, 3], x -> x > 1)", "[false, true, true]"),
        ("cumsum([1, 2, 3, 4])", "[1, 3, 6, 10]"),
        ("cumsum(Load)[-1]", "1000 N"),
        ("diff([1, 3, 6, 10])", "[2, 3, 4]"),
        ("diff(Load)", "[100, 100, 100] N"),
        ("diff([20 °C, 25 °C])", "[5] K"),
        ("mean(diff(Times))", "0.025 s"),
        ("sort([])", "[]"),
        ("sum(cumsum(diff(sort([4, 1, 2]))))", "4"),
    ] {
        assert_eq!(shown(formula), said, "{formula}");
    }
}

#[test]
fn zip_gives_pairs_that_points_takes() {
    assert_eq!(shown("zip([1, 2], [3, 4])"), "[(1, 3), (2, 4)]");
    assert_eq!(
        shown("zip(Load[1..2], Stretch[1..2])"),
        "[(100 N, 2.1 mm), (200 N, 3.9 mm)]"
    );
    assert_eq!(
        shown("zip([1..9], [1..9])"),
        "[(1, 1), (2, 2), (3, 3), … 9 pairs]"
    );
    assert_eq!(shown("count(zip(Load, Stretch))"), "4");
    assert_eq!(shown("map(zip([1, 2], [3, 4]), (x, y) -> x * y)"), "[3, 8]");
    assert_eq!(shown("map(zip(Load, Stretch), Work)[1]"), "210 mJ");
    assert_eq!(
        shown("sort(zip([3, 1, 2], [30, 10, 20]))"),
        "[(1, 10), (2, 20), (3, 30)]"
    );
    assert_eq!(
        shown("filter(zip([3, 1, 2], [30, 10, 20]), (x, y) -> x + y > 20)"),
        "[(3, 30), (2, 20)]"
    );

    let plot = |formula: &str| {
        let (book, id) = book(formula);
        match book.sheet.outcome(id) {
            Some(Ok(Value::Plot(plot))) => (**plot).clone(),
            other => panic!("{formula}: {other:?}"),
        }
    };
    for name in ["points", "line"] {
        let own = plot(&format!("{name}(zip(Load, Stretch))"));
        assert_eq!(own, plot(&format!("{name}(Load, Stretch)")), "{name}");
    }

    // By the name of their line too
    let mut book = Book::new();
    book.formula("Page", "Z", "zip([1, 2, 3], [4, 5, 6])");
    let id = book.formula("Page", "P", "points(Z)");
    book.run();
    let Some(Ok(Value::Plot(own))) = book.sheet.outcome(id) else {
        panic!("{}", book.shown(id));
    };
    assert_eq!(own.pieces[0].stretches[0].len(), 3);
}

#[test]
fn what_is_no_list_says_why() {
    for (formula, why) in [
        ("sort(3)", "sort takes a list"),
        ("sort(Short)", "sort takes a list"),
        ("filter(Times, 3)", "filter takes a test after its list"),
        ("filter(Times, t -> t)", "not true or false"),
        ("filter(Times, t -> t < 12)", ""),
        ("filter(Times, [1 < 2])", "Times has 5 values"),
        ("filter(Times, Work)", "one letter"),
        ("map(Short, Times)", "map takes a list"),
        ("map([1, 2], 3)", "map takes a function after its list"),
        ("map([1, 2], x -> [x, x])", "not lists"),
        ("cumsum([1 < 2])", "not a number"),
        ("diff([1])", "2 values or more"),
        ("zip(Load, Times)", "Load has 4 values and Times 5"),
        ("zip(Load, One)", "zip takes two lists"),
        ("unique(zip(Load, Load))", "not pairs"),
        ("mean(zip(Load, Load))", "Pairs are not one number"),
        ("[zip(Load, Load)]", "holds numbers or tests"),
        ("[zip([1], [k]), k = 1..2]", "not lists"),
        ("points(zip([], []))", "nothing to draw"),
        ("points(zip([1 < 2], [3]))", "not a number"),
    ] {
        let said = shown(formula);
        assert!(said.contains(why), "{formula}: {said}");
    }
    // A number alone takes the unit it is compared with, as anywhere
    assert_eq!(shown("filter(Times, t -> t < 12)"), "[11.8] s");
}

#[test]
fn they_are_written_as_they_were_typed() {
    for text in [
        "sort(Times)",
        "filter(Times, t -> t < 12 s)",
        "map(zip(Load, Stretch), (x, y) -> x * y)",
        "cumsum(diff(Load))",
    ] {
        assert_eq!(typed(text, LISTS).unwrap().0, text);
    }
    assert_eq!(typed("trier(Times)[1]", LISTS).unwrap().1, "11.8 s");
}

#[test]
fn a_line_of_that_name_wins() {
    for name in [
        "sort",
        "reverse",
        "unique",
        "filter",
        "map",
        "cumsum",
        "zip",
        "ttest",
        "statistic",
    ] {
        // A value is multiplied by the bracket after it, a function called
        let (written, worth) = typed(&format!("{name}(2 + 1)"), &[(name, "5")]).unwrap();
        assert_eq!(
            (written.as_str(), worth.as_str()),
            (format!("{name} * (2 + 1)").as_str(), "15")
        );
        assert_eq!(
            typed(&format!("{name}(3)"), &[(name, "x -> x^2")])
                .unwrap()
                .1,
            "9"
        );
        // And may still be made, as "map(x) = x^2"
        assert!(
            applied_formulas::Formula::head(&format!("{name}(x)")).is_some(),
            "{name}"
        );
    }

    assert_eq!(typed("diff (2 + 1)", &[("diff", "5")]).unwrap().1, "15");
    assert!(applied_formulas::Formula::head("diff(x)").is_some());
}

#[test]
fn diff_still_derives_what_is_no_list() {
    let lines = [("f", "x -> x^3"), ("Times", "[1, 3, 7]"), ("A", "4")];
    let own = |text: &str| typed(text, &lines).unwrap();
    assert_eq!(
        own("diff(x^2; x)"),
        ("derive(x^2, x)".to_owned(), "2x".to_owned())
    );
    assert_eq!(own("diff(x^2)").0, "derive(x^2)");
    assert_eq!(own("diff(f)"), ("derive(f)".to_owned(), own("derive(f)").1));
    assert_eq!(
        own("diff(Times)"),
        ("diff(Times)".to_owned(), "[2, 4]".to_owned())
    );
    assert_eq!(own("diff(2 * Times)").1, "[4, 8]");
    assert_eq!(own("diff([1, 5])").1, "[4]");
    assert_eq!(own("diff(sort(Times))").1, "[2, 4]");
    // A number does not change
    assert_eq!(own("diff(A)").1, own("derive(A)").1);
}

#[test]
fn a_hundred_thousand_values_are_ordered_in_one_line() {
    assert_eq!(calc("sort(100000..1)[1]"), "1");
    assert_eq!(calc("count(unique(mod(1..100000, 7)))"), "7");
    assert_eq!(calc("cumsum(1..100000)[-1]"), "5000050000");
}
