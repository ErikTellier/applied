// Property tests of the formulas (docs/specs/faster-safer-development.md, item 7): a formula is kept
// as the text the engine writes, so a fault in the writer or the reader changes a value stored in
// somebody's project without a sign. Formulas made of random arithmetic, with brackets where a
// person might put them, are read, written and read again: the written text is a fixed point and
// the value shown is the value of the text first typed. And what is real stays so: beside i and the complex numbers
// (docs/specs/plots-and-algebra.md, item 33), a formula of real numbers has the value real arithmetic gives it.

mod common;

use applied_formulas::{Formula, Value};
use common::{Book, calc};
use proptest::prelude::*;

// An expression as typed: numbers, the operations, functions and brackets put anywhere
fn expression() -> impl Strategy<Value = String> {
    let leaf = prop_oneof![
        (0u32..1000).prop_map(|n| n.to_string()),
        (0u32..1000, 1u32..100).prop_map(|(a, b)| format!("{a}.{b}")),
        Just("π".to_owned()),
    ];

    leaf.prop_recursive(4, 24, 3, |inner| {
        prop_oneof![
            // Each side bracketed or not, so a bracket the writer must keep is often there to lose
            (
                inner.clone(),
                "[-+*/^]",
                inner.clone(),
                any::<bool>(),
                any::<bool>()
            )
                .prop_map(|(a, op, b, left, right)| {
                    let a = if left { format!("({a})") } else { a };
                    let b = if right { format!("({b})") } else { b };
                    format!("{a} {op} {b}")
                },),
            inner.clone().prop_map(|a| format!("({a})")),
            inner.clone().prop_map(|a| format!("-{a}")),
            inner.clone().prop_map(|a| format!("sqrt({a})")),
            (inner.clone(), inner.clone(), inner.clone())
                .prop_map(|(a, b, c)| format!("max({a}, {b}, {c})")),
            (inner.clone(), inner.clone()).prop_map(|(a, b)| format!("{a} < {b}")),
            (inner.clone(), inner).prop_map(|(a, b)| format!("round({a}, 2) * {b}")),
        ]
    })
}

// An expression of numbers and its value by real arithmetic alone; NaN once a part of it has none
fn real() -> impl Strategy<Value = (String, f64)> {
    let leaf = prop_oneof![
        (0u32..100).prop_map(|n| (n.to_string(), f64::from(n))),
        (0u32..100, 1u32..10).prop_map(|(a, b)| {
            let text = format!("{a}.{b}");
            let value = text.parse().unwrap_or(f64::NAN);
            (text, value)
        }),
        Just(("pi".to_owned(), std::f64::consts::PI)),
    ];

    leaf.prop_recursive(4, 24, 2, |inner| {
        prop_oneof![
            (inner.clone(), "[-+*/]", inner.clone()).prop_map(|((a, x), op, (b, y))| {
                let value = match op.as_str() {
                    "+" => x + y,
                    "-" => x - y,
                    "*" => x * y,
                    _ if y == 0.0 => f64::NAN,
                    _ => x / y,
                };
                let value = if value.is_finite() { value } else { f64::NAN };
                (format!("({a}) {op} ({b})"), value)
            }),
            (inner.clone(), 0usize..4).prop_map(|((a, x), at)| {
                let (typed, power) = [("2", 2.0), ("3", 3.0), ("0.5", 0.5), ("1.5", 1.5)][at];
                let value = x.powf(power);
                let value = if value.is_finite() { value } else { f64::NAN };
                (format!("({a})^{typed}"), value)
            }),
            inner.clone().prop_map(|(a, x)| (format!("-({a})"), -x)),
            (inner, 0usize..7).prop_map(|((a, x), at)| {
                let (name, value) = [
                    ("sqrt", x.sqrt()),
                    ("ln", if x > 0.0 { x.ln() } else { f64::NAN }),
                    ("abs", x.abs()),
                    ("exp", x.exp()),
                    ("sin", x.sin()),
                    ("cos", x.cos()),
                    ("atan", x.atan()),
                ][at];
                // Past the largest number the engine says so, whatever is made of it after
                let value = if value.is_finite() { value } else { f64::NAN };
                (format!("{name}({a})"), value)
            }),
        ]
    })
}

// What a formula is worth, alone on its page or beside a line named i
fn worth(text: &str, beside: bool) -> Option<Value> {
    let mut book = Book::new();

    if beside {
        book.value("P", "i", "7", "");
    }

    let id = book.formula("P", "last", text);
    book.run();
    book.sheet.outcome(id)?.clone().ok()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(300))]

    // The text kept for a formula reads back as the same formula, and gives the same value
    #[test]
    fn a_formula_written_then_read_gives_the_same_value(text in expression()) {
        // What the engine refuses is no concern here: only what it reads must keep its meaning
        let Ok(formula) = Formula::read(&text) else {
            return Ok(());
        };
        let kept = formula.stored();
        let again = Formula::read(&kept).expect("what the engine wrote reads again");

        prop_assert_eq!(again.stored(), kept.clone());
        prop_assert_eq!(&again, &formula);
        prop_assert_eq!(calc(&kept), calc(&text), "{} was kept as {}", text, kept);
    }

    // A formula without i has its real value when it has one, and never less than a real number
    #[test]
    fn a_formula_of_real_numbers_stays_real((text, value) in real()) {
        let found = worth(&text, false);
        prop_assert_eq!(&found, &worth(&text, true), "{}, beside a line named i", text);

        // Past these, what is left of a difference of two near numbers may be of either sign
        if !value.is_finite() || value.abs() > 1e100 {
            return Ok(());
        }

        match found {
            Some(Value::Number(own)) => prop_assert!(
                (own.value - value).abs() <= 1e-6 * (1.0 + value.abs()),
                "{} is {} and not {}", text, own.value, value
            ),
            other => prop_assert!(false, "{} is {} and not {:?}", text, value, other),
        }
    }
}
