// Property tests of the formulas (docs/specs/faster-safer-development.md, item 7): a formula is kept
// as the text the engine writes, so a fault in the writer or the reader changes a value stored in
// somebody's project without a sign. Formulas made of random arithmetic, with brackets where a
// person might put them, are read, written and read again: the written text is a fixed point and
// the value shown is the value of the text first typed.

mod common;

use applied_formulas::Formula;
use common::calc;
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
}
