// The algebra as a person types it (docs/specs/plots-and-algebra.md, items 26 to 33): what each formula says, read
// from its text to the words of its answer, through the form it is stored in.

use applied_formulas::algebra::{exact_text, pretty};
use applied_formulas::{
    Entry, Fault, Known, Line, Names, Outcome, Place, Quantity, Sheet, Value, bind_typed,
};

/// What a line says: exact and decimal, or its answer, or why it has none.
fn said(outcome: &Outcome) -> String {
    match outcome {
        Err(fault) => format!("! {}", fault.plain()),
        Ok(value) => {
            let shown = value.shown(None).text();
            match value {
                Value::Number(Quantity {
                    known: Some(Known::Exactly(exact, _)),
                    ..
                }) => {
                    let exact = pretty(&exact_text(exact));
                    if exact == shown {
                        shown
                    } else {
                        format!("{exact} ≈ {shown}")
                    }
                }
                Value::Number(Quantity {
                    known: Some(Known::Calculated),
                    ..
                }) => format!("≈ {shown}"),
                _ => shown,
            }
        }
    }
}

/// The lines of a page, each `name = formula` typed, and what the last one says.
fn page(lines: &[&str]) -> String {
    let place = Place {
        page: "P".to_owned(),
        section: None,
    };
    let entries: Vec<Entry> = lines
        .iter()
        .enumerate()
        .map(|(at, line)| Entry {
            id: at as i64 + 1,
            name: line
                .split_once(" := ")
                .map_or("last", |(name, _)| name)
                .to_owned(),
            page: "P".to_owned(),
            section: None,
        })
        .collect();
    let mut functions = std::collections::HashSet::new();
    let mut names = Names::new(entries.clone());
    let mut sheet = Sheet::new();

    for (at, line) in lines.iter().enumerate() {
        let id = at as i64 + 1;
        let text = line.split_once(" := ").map_or(*line, |(_, text)| text);
        let formula = match bind_typed(text, &names, &place, true) {
            Ok(formula) => formula,
            Err(fault) => return format!("! {}", fault.plain()),
        };
        // Stored, then read back, as the server does; written again, it is the same
        let stored = formula.stored();
        let made = Line::formula(id, &stored);
        if let applied_formulas::Given::Formula(back) = &made.given {
            assert_eq!(back.stored(), stored, "{text}");
        }
        if formula.is_function() {
            functions.insert(id);
            names = Names::new(entries.clone()).with_functions(functions.clone());
        }
        sheet.set(made);
    }

    sheet.calculate();
    said(
        sheet
            .outcome(lines.len() as i64)
            .unwrap_or(&Err(Fault::Empty)),
    )
}

fn all(cases: &[(&str, &str)]) {
    let wrong: Vec<String> = cases
        .iter()
        .filter_map(|(text, wanted)| {
            let lines: Vec<&str> = text.split(" | ").collect();
            let got = page(&lines);
            (got != *wanted).then(|| format!("{text}\n    says   {got}\n    wanted {wanted}"))
        })
        .collect();
    assert!(wrong.is_empty(), "\n{}", wrong.join("\n"));
}

#[test]
fn numbers_are_exact_until_a_decimal_is_typed() {
    all(&[
        ("1/3 + 1/6", "0.5"),
        ("1/3", "1/3 ≈ 0.3333"),
        ("sqrt(8)", "2√2 ≈ 2.828"),
        ("sqrt(2) sqrt(3)", "√6 ≈ 2.449"),
        ("sin(60°)", "√3/2 ≈ 0.866"),
        ("(1 + sqrt(5))/2", "(1 + √5)/2 ≈ 1.618"),
        ("2 pi", "2π ≈ 6.283"),
        ("0.1 + 1/3", "0.4333"),
        ("a := 1/3 | a * 3", "1"),
        ("a := 1/3 | a + 1/3", "2/3 ≈ 0.6667"),
        ("a := 0.7 | a / 3", "0.2333"),
        ("5 V / 3", "1.667 V"),
    ]);
}

#[test]
fn expressions_are_rewritten() {
    all(&[
        ("simplify((x^2 - 1)/(x - 1))", "x + 1"),
        ("expand((x + 1)^3)", "x³ + 3x² + 3x + 1"),
        ("factor(x^2 - 5x + 6)", "(x - 3)(x - 2)"),
        ("factor(12)", "12"),
        ("apart(1/(x^2 - 1); x)", "1/(2(x - 1)) - 1/(2(x + 1))"),
        ("together(1/x + 1/y)", "(x + y)/(x·y)"),
        ("numerator((x + 1)/(x - 1))", "x + 1"),
        ("denominator((x + 1)/(x - 1))", "x - 1"),
        ("collect(a x + b x + 2; x)", "x·(a + b) + 2"),
        ("substitute(x^2 + y; x = 3)", "y + 9"),
        ("simplify(sqrt(x^2))", "abs(x)"),
        ("simplify(sqrt(x^2); x > 0)", "x"),
        ("simplify(sin(x)^2 + cos(x)^2)", "1"),
        ("simplify(0.5 x + 0.25 x)", "0.75x"),
    ]);
}

#[test]
fn calculus_is_done() {
    all(&[
        ("derive(x^2 sin(x); x)", "x·(x·cos(x) + 2sin(x))"),
        ("derive(x^5; x; 2)", "20x³"),
        ("d/dx (x^3)", "3x²"),
        ("derive(a x^2; x)", "2a·x"),
        ("f := x -> x^3 + 1 | derive(f)", "3x²"),
        ("f := x -> x^3 | derive(f(x); x)", "3x²"),
        ("integrate(x e^x; x)", "e^x·(x - 1)"),
        ("integrate(x^2; x = 0..1)", "1/3 ≈ 0.3333"),
        ("int(x^2; x = 0..1)", "1/3 ≈ 0.3333"),
        ("int(2.7)", "2"),
        ("int_0^1 x^2 dx", "1/3 ≈ 0.3333"),
        ("∫ 2 x dx", "x²"),
        ("integrate(1/(1 + x^2); x = 0..∞)", "π/2 ≈ 1.571"),
        ("integrate(exp(-x^2); x = 0..1)", "≈ 0.7468"),
        (
            "integrate(1/x; x = 0..1)",
            "! This integral has no value: it grows without end there",
        ),
        ("limit(sin(x)/x; x -> 0)", "1"),
        ("limit(1/x; x -> 0+)", "∞"),
        ("limit(1/x; x -> 0-)", "-∞"),
        (
            "limit(1/x; x -> 0)",
            "! No limit: -∞ from below, ∞ from above",
        ),
        ("limit((1 + 1/n)^n; n -> infinity)", "e ≈ 2.718"),
        ("lim_(x -> 0) (1 - cos(x))/x^2", "1/2 ≈ 0.5"),
        ("series(cos(x); x; 6)", "1 - x²/2 + x⁴/24"),
        ("sum(1/k^2; k = 1..∞)", "π²/6 ≈ 1.645"),
        ("sum_(k = 1)^(10) k^2", "385"),
        ("sum(1/2^k; k = 0..infinity)", "2"),
    ]);
}

#[test]
fn equations_are_solved() {
    all(&[
        ("solve(x^2 = 2; x)", "x = -√2 or x = √2"),
        (
            "solve(x^2 + x - 3 = 0)",
            "x = (-1 - √13)/2 or x = (-1 + √13)/2",
        ),
        ("solve(x^2 + 1 = 0; x)", "No real solution"),
        ("solve(a x = b; x)", "x = b/a"),
        ("solve([x + y = 3; x - y = 1]; [x; y])", "x = 2 and y = 1"),
        ("solve(x^2 < 4; x)", "-2 < x < 2"),
        ("solve(x^2 >= 4; x)", "x ≤ -2 or x ≥ 2"),
        ("solve(cos(x) = x; x)", "x ≈ 0.7391"),
        ("solve(x = x; x)", "Every x is a solution"),
        ("solve(0.5 x = 1.2; x)", "x = 2.4"),
        ("f := x -> x^2 - 9 | solve(f(x) = 0; x)", "x = -3 or x = 3"),
        ("solve(a x^2 = b)", "x = -(√(a·b)/a) or x = √(a·b)/a"),
        (
            "solve(a x^2 + b x + c = 0; x)",
            "x = (-b - √(b² - 4a·c))/(2a) or x = (√(b² - 4a·c) - b)/(2a)",
        ),
        (
            "solve(a u = b)",
            "! Say which letter it is about: solve(x^2 = 2; x)",
        ),
    ]);
}

#[test]
fn other_formulas_read_the_answers() {
    all(&[
        ("D := derive(x^3; x) | D(2)", "12"),
        ("D := derive(x^3; x) | derive(D)", "6x"),
        ("S := solve(x^2 = 9; x) | S[2]", "3"),
        ("S := solve(2x = 9; x) | S + 1", "5.5"),
        ("I := integrate(x^2; x = 0..1) | I * 3", "1"),
        ("U := 12 V | R := 4 Ω | simplify(U^2 R / R)", "{1}²"),
        (
            "derive(x^2; x) + 1",
            "! A function is not a number: call it, as f(2)",
        ),
        ("sin(derive(x; x))", "0.8415"),
    ]);
}

#[test]
fn what_is_not_done_is_said() {
    all(&[
        (
            "derive(5 V x; x)",
            "! Algebra takes numbers without a unit: keep one that has a unit on a line, by its name",
        ),
        (
            "simplify([1; 2])",
            "! Algebra takes one value at a time, not a list",
        ),
        (
            "limit(x; 2)",
            "! Say where it goes: limit(sin(x)/x; x -> 0)",
        ),
        ("derive(x^2; x; 99)", "! A formula is derived 1 to 20 times"),
    ]);
}

#[test]
fn an_integral_that_has_no_value_is_refused() {
    let said = |text: &str| {
        let mut sheet = Sheet::new();
        sheet.set(Line::formula(1, text));
        sheet.calculate();
        match sheet.outcome(1) {
            Some(Ok(Value::Number(own))) => format!("{:.4}", own.value),
            Some(Err(fault)) => format!("{fault:?}"),
            other => panic!("{text}: {other:?}"),
        }
    };
    let endless = "This integral has no value: it grows without end there";

    for text in [
        "integrate(1/x, x = -1..1)",
        "integrate(1/(x - 1), x = 0..1)",
        "integrate(1/(x - 0.3)^2, x = 0..1)",
        "integrate(tan(x), x = 0..3)",
        "integrate(1/x, x = 1..infinity)",
    ] {
        assert!(said(text).contains(endless), "{text}: {}", said(text));
    }

    assert_eq!(said("integrate(1/sqrt(abs(x)), x = -1..1)"), "4.0000");
    assert_eq!(said("integrate(1/sqrt(x), x = 0..1)"), "2.0000");
    assert_eq!(said("integrate(ln(x), x = 0..1)"), "-1.0000");
    assert_eq!(said("integrate(sin(x)/x, x = -1..1)"), "1.8922");
    assert!(said("integrate(sqrt(x), x = -1..1)").contains("no real value"));
}

#[test]
fn a_power_of_too_many_terms_is_refused_at_once() {
    let start = std::time::Instant::now();
    let mut sheet = Sheet::new();
    sheet.set(Line::formula(1, "expand((a + b + c + d + f)^60)"));
    sheet.calculate();
    assert!(matches!(sheet.outcome(1), Some(Err(_))));
    assert!(start.elapsed().as_millis() < 2_000);
}
