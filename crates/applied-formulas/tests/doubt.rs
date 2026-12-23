// A value found the other way round, and the lines read with their tolerances (docs/specs/formulas.md,
// items 35 to 37): the figures calculated apart, what is certain, the case that fails, and that "True"
// is never said of a test a case breaks.

mod common;

use std::collections::HashMap;
use std::time::Instant;

use applied_formulas::{Doubt, Line, Quantity, Search, Value, Verdict, doubt, find, nearest_part};
use common::Book;

const PAGE: &str = "Page";

fn near(found: f64, wanted: f64) {
    assert!(
        (found - wanted).abs() <= wanted.abs().max(1e-12) * 1e-6,
        "{found} is not {wanted}"
    );
}

#[test]
fn finds_the_capacitor_of_a_gain_and_the_part_sold() {
    let mut book = Book::new();
    book.value(PAGE, "R", "10", "kΩ");
    book.value(PAGE, "f", "1", "kHz");
    let c = book.value(PAGE, "C", "10", "nF");
    let gain = book.formula(PAGE, "gain", "1 / sqrt(1 + (2 * pi * f * R * C)^2)");
    book.run();
    let found = find(
        &book.sheet,
        &Search {
            line: gain,
            goal: Quantity::plain(0.7),
            by: c,
            from: 1e-12,
            to: 1e-3,
        },
    )
    .expect("found");
    assert_eq!(found.len(), 1);
    near(
        found[0],
        (1.0_f64 / 0.49 - 1.0).sqrt() / (2.0 * std::f64::consts::PI * 1e7),
    );
    let part = nearest_part(&Quantity {
        value: found[0],
        ..Quantity::read("10", "nF").expect("read")
    })
    .expect("a part");
    assert_eq!(part.shown(None).text(), "15 nF");
    assert_eq!(
        nearest_part(&Quantity::read("500", "Ω").expect("read"))
            .map(|part| part.shown(None).text())
            .as_deref(),
        Some("510 Ω")
    );
    assert!(nearest_part(&Quantity::plain(3.0)).is_none());
    // The sheet is as it was
    assert_eq!(
        book.sheet
            .shown(c)
            .and_then(Result::ok)
            .map(|shown| shown.text()),
        Some("10 nF".to_owned())
    );
}

#[test]
fn finds_every_value_and_no_jump() {
    let mut book = Book::new();
    let x = book.value(PAGE, "x", "1", "");
    let square = book.formula(PAGE, "square", "x^2 - 4");
    let inverse = book.formula(PAGE, "inverse", "1 / x");
    let whole = book.formula(PAGE, "whole", "ceil(x / 3)");
    book.run();
    let ask = |line: i64, goal: f64, from: f64, to: f64| {
        find(
            &book.sheet,
            &Search {
                line,
                goal: Quantity::plain(goal),
                by: x,
                from,
                to,
            },
        )
    };
    let both = ask(square, 0.0, -10.0, 10.0).expect("found");
    assert_eq!(both.len(), 2, "{both:?}");
    near(both[0], -2.0);
    near(both[1], 2.0);
    // 1 / x goes from one side of 0 to the other without being 0 anywhere
    assert!(ask(inverse, 0.0, -10.0, 10.0).expect("read").is_empty());
    assert!(ask(square, -5.0, -10.0, 10.0).expect("read").is_empty());
    // A rounded result holds over a run: its first value
    let runs = ask(whole, 2.0, 0.0, 30.0).expect("found");
    assert_eq!(runs.len(), 1);
    assert!((runs[0] - 3.0).abs() < 1e-5, "{}", runs[0]);
    assert!(ask(square, 1.0, 5.0, 5.0).is_err());
}

#[test]
fn says_the_range_of_a_number() {
    let mut book = Book::new();
    book.value(PAGE, "U", "10", "V");
    let r = book.value(PAGE, "R", "500", "Ω");
    let heat = book.formula(PAGE, "heat", "U^2 / R");
    let alone = book.formula(PAGE, "alone", "U * 2");
    book.run();
    let far = HashMap::from([(r, 25.0)]);
    let Some(Doubt::Range { least, most }) = doubt(&book.sheet, heat, &far) else {
        panic!("a range");
    };
    near(least, 100.0 / 525.0);
    near(most, 100.0 / 475.0);
    assert_eq!(doubt(&book.sheet, alone, &far), None);
}

fn verdict(book: &Book, line: i64, far: &HashMap<i64, f64>) -> (Verdict, Vec<(i64, f64)>) {
    match doubt(&book.sheet, line, far) {
        Some(Doubt::Test { verdict, case }) => (verdict, case),
        other => panic!("{other:?}"),
    }
}

#[test]
fn settles_a_test_in_every_case() {
    let mut book = Book::new();
    let u = book.value(PAGE, "U", "10", "V");
    let r = book.value(PAGE, "R", "500", "Ω");
    book.formula(PAGE, "heat", "U^2 / R");
    let cool = book.formula(PAGE, "cool", "heat < 250 mW");
    let tight = book.formula(PAGE, "tight", "heat < 205 mW");
    let same = book.formula(PAGE, "same", "R - R = 0 Ω");
    let edge = book.formula(PAGE, "edge", "R <= 525 Ω");
    let past = book.formula(PAGE, "past", "R < 525 Ω");
    book.run();
    let far = HashMap::from([(r, 25.0), (u, 0.1)]);
    assert_eq!(verdict(&book, cool, &far).0, Verdict::Holds);
    let (found, case) = verdict(&book, tight, &far);
    assert_eq!(found, Verdict::Fails);
    // The case that fails is said: the least resistance
    assert!(case.contains(&(r, 475.0)), "{case:?}");
    // Read twice, the same value: the spans forget it, and it is never said false
    assert_ne!(verdict(&book, same, &far).0, Verdict::Fails);
    // The very end of the tolerance counts
    assert_eq!(verdict(&book, edge, &far).0, Verdict::Holds);
    assert_eq!(verdict(&book, past, &far).0, Verdict::Fails);
}

#[test]
fn never_says_true_of_a_test_that_breaks() {
    // x (1 - x) is under 1/4 but at one half, between the extremes
    let mut book = Book::new();
    let x = book.value(PAGE, "x", "0.4", "");
    let tests = [
        ("a", "x * (1 - x) < 0.2499"),
        ("b", "x * (1 - x) < 0.2501"),
        ("c", "sin(x * 8) < 0.9999"),
        ("d", "if(x > 0.41, 1, 2) = 2"),
        ("h", "floor(x * 10) <= 7"),
        ("j", "1 / (x - 0.55) < 10"),
        ("l", "isprime(n + 1) or n * x >= 0, n = 0..20"),
        ("m", "sum(x^k, k = 1..8) < 3"),
        ("o", "abs(x - 0.4) < 0.31 and not (x < 0.05)"),
    ];
    let ids: Vec<i64> = tests
        .iter()
        .map(|(name, text)| book.formula(PAGE, name, text))
        .collect();
    book.run();
    let far = HashMap::from([(x, 0.3)]);

    for (id, (_, text)) in ids.iter().zip(tests) {
        let said = verdict(&book, *id, &far).0;
        let mut sheet = book.sheet.behind(*id);
        let breaks = (0..=20_000).any(|step| {
            let value = 0.1 + 0.6 * f64::from(step) / 20_000.0;
            sheet.set(Line::value(x, Quantity::plain(value)));
            sheet.calculate();
            !matches!(sheet.outcome(*id), Some(Ok(Value::Test(test))) if test.holds)
        });

        assert!(
            !(breaks && said == Verdict::Holds),
            "{text}: said true, and it breaks"
        );
        assert!(
            breaks || said != Verdict::Fails,
            "{text}: said false, and it holds"
        );
    }

    // What is plain to settle is settled
    for at in [1, 4, 8] {
        assert_eq!(
            verdict(&book, ids[at], &far).0,
            Verdict::Holds,
            "{}",
            tests[at].1
        );
    }
}

#[test]
fn keeps_to_its_budget_with_many_values() {
    let mut book = Book::new();
    let ids: Vec<i64> = (0..40)
        .map(|k| book.value(PAGE, &format!("v{k}"), "1", ""))
        .collect();
    let names: Vec<String> = (0..40).map(|k| format!("v{k}")).collect();
    let total = book.formula(PAGE, "total", &names.join(" - "));
    let sure = book.formula(PAGE, "sure", "total < -33.9");
    let reached = book.formula(PAGE, "reached", "total < -34.1");
    book.run();
    let far: HashMap<i64, f64> = ids.iter().map(|id| (*id, 0.1)).collect();
    let Some(Doubt::Range { least, most }) = doubt(&book.sheet, total, &far) else {
        panic!("a range");
    };
    near(least, -42.0);
    near(most, -34.0);
    assert_eq!(verdict(&book, sure, &far).0, Verdict::Holds);
    assert_eq!(verdict(&book, reached, &far).0, Verdict::Fails);
}

#[test]
fn a_line_no_tolerance_reaches_is_told_without_being_calculated() {
    let mut book = Book::new();
    let length = book.value(PAGE, "Length", "2", "m");
    book.value(PAGE, "Other", "3", "m");
    let reads = book.formula(PAGE, "Double", "Length * 2");
    let heavy = book.formula(PAGE, "Heavy", "sum(sin(k) * Other, k = 1..90000)");
    book.run();
    let tolerances = HashMap::from([(length, 0.1)]);
    assert!(doubt(&book.sheet, reads, &tolerances).is_some());

    // Asked at each write of every line: it took as long as calculating the line, 150 ms for the example's plots
    let start = Instant::now();
    assert!(doubt(&book.sheet, heavy, &tolerances).is_none());
    let without = start.elapsed();
    let start = Instant::now();
    book.sheet.behind(heavy);
    let calculated = start.elapsed();
    assert!(
        without * 5 < calculated,
        "{without:?} for a line no tolerance reaches, {calculated:?} to calculate it"
    );
}
