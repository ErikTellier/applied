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
                    let exact = pretty(&exact_text(exact).expect("short enough to write"));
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
                Value::Complex(own) => match own
                    .known
                    .as_ref()
                    .map(|one| pretty(&exact_text(one).expect("short enough to write")))
                {
                    Some(exact) if exact != shown => format!("{exact} ≈ {shown}"),
                    _ => shown,
                },
                _ => shown,
            }
        }
    }
}

/// The lines of a page, each `name = formula` typed, and what the last one says.
fn page(lines: &[&str]) -> String {
    said(&outcome(lines))
}

/// The same, and what the last one is worth.
fn outcome(lines: &[&str]) -> Outcome {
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
        let formula = bind_typed(text, &names, &place, true)?;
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
    sheet
        .outcome(lines.len() as i64)
        .cloned()
        .unwrap_or(Err(Fault::Empty))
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
        ("solve(x^2 + 1 = 0; x)", "x = -i or x = i"),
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
fn a_sign_only_written_is_named_when_it_is_solved() {
    assert_eq!(
        page(&["solve(vec(q) = -K grad(h))"]),
        "! vec is not a function"
    );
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

#[test]
fn complex_numbers_are_exact() {
    all(&[
        ("i^2", "-1"),
        ("sqrt(-1)", "i"),
        ("sqrt(-4)", "2i"),
        ("sqrt(-8)", "2i·√2 ≈ 2.828i"),
        ("sqrt(-2.5)", "1.581i"),
        ("(-8)^(1/3)", "1 + i·√3 ≈ 1 + 1.732i"),
        ("(1 + i)^2", "2i"),
        ("1/(1 + i)", "1/2 - i/2 ≈ 0.5 - 0.5i"),
        ("0.5 + 2i", "0.5 + 2i"),
        ("(1 + 2i)/(3 - 4i)", "-(1/5) + 2i/5 ≈ -0.2 + 0.4i"),
        ("1/i", "-i"),
        ("sqrt(i)", "√2/2 + i·√2/2 ≈ 0.7071 + 0.7071i"),
        ("sqrt(3 + 4i)", "2 + i"),
        ("sqrt(-3 + 4i)", "1 + 2i"),
        ("e^(i pi)", "-1"),
        ("e^(i pi) + 1 = 0", "True"),
        ("exp(i pi/3)", "1/2 + i·√3/2 ≈ 0.5 + 0.866i"),
        ("ln(-1)", "i·π ≈ 3.142i"),
        ("i^i", "e^-(π/2) ≈ 0.2079"),
        ("sin(i)", "i·(e - e^-1)/2 ≈ 1.175i"),
        ("sum(i^k; k = 0..2)", "i"),
        ("sum(k i; k = 1..3)", "6i"),
        ("z := 1 + i | -z", "-1 - i"),
        ("z := sqrt(-8) | z^2", "-8"),
        ("f := x -> x^2 + 1 | f(i)", "0"),
        ("simplify((1 + i)^2)", "2i"),
        ("expand((x + i)^2)", "x² + 2i·x - 1"),
        ("substitute(sqrt(x^2); x = i)", "i"),
        ("derive(e^(i x); x)", "i·e^(i·x)"),
    ]);
}

#[test]
fn a_complex_number_has_its_parts() {
    all(&[
        ("abs(3 + 4i)", "5"),
        ("|1 + i|", "√2 ≈ 1.414"),
        ("module(3 + 4i)", "5"),
        ("arg(i)", "π/2 ≈ 1.571"),
        ("arg(-1)", "π ≈ 3.142"),
        ("arg(1 + i)", "π/4 ≈ 0.7854"),
        ("arg(-1 - sqrt(3) i)", "-(2π/3) ≈ -2.094"),
        ("conj(2 + 3i)", "2 - 3i"),
        ("re(2 + 3i)", "2"),
        ("im(2 + 3i)", "3"),
        ("im(3)", "0"),
        // A product of conjugates is the square of the size
        ("z := 3 + 4i | z conj(z) = abs(z)^2", "True"),
        ("z := 1/3 - 2i/7 | z conj(z) = abs(z)^2", "True"),
        ("z := 2 - 5i | re(z) + i im(z) = z", "True"),
        (
            "z := -2 - 5i | abs(abs(z) e^(i arg(z)) - z) < 10^-7",
            "True",
        ),
        ("simplify(abs(x + i))", "√(x² + 1)"),
        // A line of that name is multiplied, as before there were these functions
        ("Re := 3 | Re(2 + 1)", "9"),
        ("module := 3 | module(2 + 1)", "9"),
        ("re := x -> 2x | re(4)", "8"),
    ]);
}

#[test]
fn equations_have_complex_solutions() {
    all(&[
        ("solve(x^2 = -1; x)", "x = -i or x = i"),
        (
            "solve(x^2 + x + 1 = 0; x)",
            "x = -(1/2) - i·√3/2 or x = -(1/2) + i·√3/2",
        ),
        ("solve(x^2 = 2i; x)", "x = -1 - i or x = 1 + i"),
        ("solve((x - i)(x - 2) = 0; x)", "x = 2 or x = i"),
        ("solve(x^2 + a^2 = 0; x)", "x = -i·abs(a) or x = i·abs(a)"),
        (
            "solve([x + i y = 1; x - y = 0]; [x; y])",
            "x = 1/2 - i/2 and y = 1/2 - i/2",
        ),
        ("S := solve(x^2 = -9; x) | S[1] S[2]", "9"),
        // A real solution is told alone, as before there were complex numbers
        ("solve(x^3 = 8; x)", "x = 2"),
        ("solve((x^2 + 1)(x - 1) = 0; x)", "x = 1"),
        // No polynomial: only the real ones were looked for
        ("solve(e^x = -1; x)", "No real solution"),
        // |x|² is x² for a real x alone
        ("solve(abs(x)^2 = -1; x)", "No real solution"),
        ("solve([x + y = 0; x y = 1]; [x; y])", "No real solution"),
        ("solve([x + y = 1; x + y = 2]; [x; y])", "No solution"),
    ]);

    // Each solution put back in its equation, and as many as its degree
    for (one, count) in [
        ("x^2 + 1", 2),
        ("x^2 + x + 1", 2),
        ("3 x^2 - 2 x + 5", 2),
        ("x^2 + 0.1 x + 1", 2),
        ("x^4 + 4", 4),
        ("x^4 + 1", 4),
        ("x^6 + 1", 6),
        ("x^4 + x^2 + 1", 4),
        ("x^4 + x + 1", 4),
        ("x^6 + x^2 + 1", 6),
        ("x^2 - i", 2),
        ("x^3 - i", 3),
        ("x^5 - i", 5),
        ("x^2 - (1 + i) x + i", 2),
        ("i x^3 + 2 x - 1", 3),
    ] {
        let solved = format!("S := solve({one} = 0; x)");

        for nth in 1..=count {
            let (put, back) = (format!("r := S[{nth}]"), one.replace('x', "r"));
            let back = format!("abs({back}) < 10^-7");
            assert_eq!(page(&[&solved, &put, &back]), "True", "{one}, {nth}");
        }

        assert!(
            page(&[&solved, &format!("S[{}]", count + 1)]).contains("there is no value"),
            "{one}"
        );
    }
}

#[test]
fn a_line_or_a_letter_named_i_is_no_imaginary_unit() {
    all(&[
        ("i := 3 | 2i", "6"),
        ("i := 3 | i^2", "9"),
        ("i := 3 | simplify(i^2)", "9"),
        ("i := 3 | sqrt(-1)", "i"),
        ("sum(i; i = 1..3)", "6"),
        ("sum(i^2; i = 1..4)", "30"),
        ("[i^2; i = 1..3]", "[1, 4, 9]"),
        ("f := i -> i^2 | f(3)", "9"),
        ("solve(i^2 = 4; i)", "i = -2 or i = 2"),
        ("solve(i^2 = 4)", "i = -2 or i = 2"),
        ("solve(i^2 = -1)", "No real solution"),
        ("derive(i^2; i)", "2i"),
    ]);
}

#[test]
fn what_takes_a_real_number_says_so() {
    let real = "! This takes a real number, and this one is complex: take its re, im or abs";
    let ordered = "! Complex numbers have no order: compare their abs";
    let listed = "! A list holds real numbers, and one of these is complex";
    let unit = "! A complex number has no unit here: divide by the unit first, or name a line i";
    all(&[
        ("i < 2", ordered),
        ("2i > 1", ordered),
        ("median([1; i; 2])", listed),
        ("median(1; i)", real),
        ("max(1; i)", real),
        ("[1; 2] * i", listed),
        ("1..i", real),
        ("(2 + 3i)!", real),
        (
            "round(1.5 + i)",
            "! round takes a real number, and this one is complex",
        ),
        ("R := 5 Ω | R + 2i", unit),
        ("R := 5 Ω | R i", unit),
        ("sqrt(-4 V^2)", "! A negative number has no square root"),
        ("asin(2)", "! asin takes a number from -1 to 1"),
        ("i/0", "! Divides by 0"),
        ("(1 + 2i)^1000", "! Too large to calculate"),
        ("arg(0)", "! 0 has no angle: arg takes another number"),
        (
            "solve(x^2 < i; x)",
            "! Complex numbers have no order: < and > take real ones",
        ),
        (
            "solve(conj(x) = i; x)",
            "! solve takes no abs, re, im, conj or arg of its letter when it may be complex",
        ),
        (
            "S := solve(x^2 = -9; x) | S",
            "! Some of its solutions are complex: take one of them, as S[1]",
        ),
        (
            "D := derive(abs(x); x) | D(i)",
            "! This function was worked out for a real number, and this one is complex",
        ),
        // What stood in for a root with no value still does
        ("iferror(sqrt(-1); 0)", "0"),
        ("iferror(abs(sqrt(-1)); 7)", "7"),
        ("z := sqrt(-4) | iferror(z; 0)", "0"),
    ]);
}

#[test]
fn a_plot_leaves_a_gap_where_it_is_not_real() {
    // Where each stretch starts and ends, as shares of the width
    let ends = |text: &str| -> Vec<(f64, f64)> {
        let Ok(Value::Plot(plot)) = outcome(&[text]) else {
            panic!("{text}: {}", page(&[text]));
        };
        plot.curves
            .iter()
            .flatten()
            .map(|part| (part[0].0, part[part.len() - 1].0))
            .collect()
    };
    let near = |found: Vec<(f64, f64)>, wanted: &[(f64, f64)]| {
        assert_eq!(found.len(), wanted.len(), "{found:?}");
        for (own, want) in found.iter().zip(wanted) {
            assert!(
                (own.0 - want.0).abs() < 0.02 && (own.1 - want.1).abs() < 0.02,
                "{own:?} for {want:?}"
            );
        }
    };
    near(ends("plot(sqrt(x); x = -4..4)"), &[(0.5, 1.0)]);
    near(
        ends("plot(sqrt(x^2 - 1); x = -3..3)"),
        &[(0.0, 1.0 / 3.0), (2.0 / 3.0, 1.0)],
    );
    // √x √x is x where √x is real, and nothing elsewhere
    near(ends("plot(sqrt(x) sqrt(x); x = -4..4)"), &[(0.5, 1.0)]);
    near(ends("plot(abs(x + i); x = -4..4)"), &[(0.0, 1.0)]);
}

#[test]
fn a_number_written_with_i_is_no_error() {
    all(&[
        ("z := 3 - 4i | iferror(z; 0)", "3 - 4i"),
        ("z := i | w := z + 1 | iferror(w; 0)", "1 + i"),
        ("f := x -> x + i | z := f(2) | iferror(z; 0)", "2 + i"),
        ("z := 3 - 4i | iferror(z / 0; 7)", "7"),
        // A root that had no value still has none there, from one line to the next
        ("iferror(sqrt(-1); 0)", "0"),
        ("z := sqrt(-4) | iferror(z; 0)", "0"),
        ("z := 2 + sqrt(-4) | w := 2z | iferror(w; 0)", "0"),
        ("map([-4; 4]; x -> iferror(sqrt(x); 0))", "[0, 2]"),
    ]);
}

#[test]
fn lists_meet_complex_numbers() {
    let listed = "! A list holds real numbers, and one of these is complex";
    let pairs =
        "! Pairs are not one number: draw them with points, or read them with map(Z, (x, y) -> …)";
    all(&[
        ("map([-4; 4]; x -> sqrt(x))", listed),
        ("f := x -> sqrt(x) | map([-4; 4]; f)", listed),
        ("map([1; 2]; x -> x i)", listed),
        ("map([-4; 4]; x -> sqrt(x)^2)", "[-4, 4]"),
        ("map([-4; 4]; x -> abs(sqrt(x)))", "[2, 2]"),
        ("z := 2 + i | map([1; 2]; x -> abs(z)^2 x)", "[5, 10]"),
        ("map(zip([1; 2]; [3; 4]); (x; y) -> x + y i)", listed),
        ("map(zip([1; 2]; [3; 4]); (x; y) -> im(x + y i))", "[3, 4]"),
        ("filter([-4; 4]; x -> sqrt(x) = 2i)", "[-4]"),
        ("filter([-4; 4]; x -> im(sqrt(x)) = 0)", "[4]"),
        (
            "filter([-4; 4]; x -> sqrt(x) > 1)",
            "! Complex numbers have no order: compare their abs",
        ),
        ("zip([1; i]; [1; 2])", listed),
        ("zip([1; 2]; i)", "! zip takes two lists: zip(xs, ys)"),
        ("sort([2; i; 1])", listed),
        ("sort(i)", "! sort takes a list: sort(Times)"),
        ("unique([i; i])", listed),
        ("cumsum([1; i])", listed),
        ("diff([1; i])", listed),
        ("i zip([1; 2]; [3; 4])", pairs),
    ]);
}

#[test]
fn a_letter_i_goes_through_the_list_functions() {
    all(&[
        ("map([1; 2; 3]; i -> i^2)", "[1, 4, 9]"),
        ("filter([1; -2; 3]; i -> i > 0)", "[1, 3]"),
        ("map(zip([1; 2]; [3; 4]); (i; j) -> i j)", "[3, 8]"),
        ("sort([3 - i; i = 1..3])", "[0, 1, 2]"),
        ("map(sort([3 - i; i = 1..3]); i -> 2i)", "[0, 2, 4]"),
        ("i := 2 | sort([i; 1])", "[1, 2]"),
        ("i := 2 | map([1; 2]; x -> x i)", "[2, 4]"),
        // diff derives by i, a letter as any other, unless it is a line's list
        ("diff(i^2)", "2i"),
        ("i := [1; 4; 9] | diff(i)", "[3, 5]"),
        ("sort := 3 | i sort", "3i"),
        (
            "z := zip([1; 2; 3]; [i^2; i = 1..3]) | plot(points(z))",
            "Plot",
        ),
    ]);
}

#[test]
fn tests_of_hypotheses_meet_complex_numbers() {
    let real = "! This takes a real number, and this one is complex: take its re, im or abs";
    let listed = "! A list holds real numbers, and one of these is complex";
    let read = "! This is read of a test of hypotheses: pvalue(ttest(a, b)), or of its line's name";
    all(&[
        ("ttest([1; 2; i]; 2)", listed),
        ("ttest([1; 2; 3]; i)", real),
        ("ztest([1; 2; 3]; 2; i)", real),
        ("chi2test([10; i]; [10; 12])", listed),
        ("chi2test([10; 12]; i)", real),
        ("pvalue(i)", read),
        ("z := 1 + i | statistic(z)", read),
        // Read by another line, a test is its p-value, a real number
        (
            "T := ttest([1; 2; 3; 4]; [6; 7; 8; 10]) | im(T + i) = 1",
            "True",
        ),
        (
            "T := ttest([1; 2; 3; 4]; [6; 7; 8; 10]) | re(T + i) = pvalue(T)",
            "True",
        ),
        (
            "T := ttest([1; 2; 3; 4]; [6; 7; 8; 10]) | T < i",
            "! Complex numbers have no order: compare their abs",
        ),
    ]);
}
