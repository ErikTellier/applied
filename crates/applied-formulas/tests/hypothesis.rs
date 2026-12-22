// The tests of hypotheses from the formula typed (docs/specs/plots-and-algebra.md, item 20): their sentence, their
// p-value read as a number, their units and their refusals. The numbers are checked in src/hypothesis.rs, against
// references of three kinds:
// - fetched: the two chi-squared examples of SciPy's page on scipy.stats.chisquare, and nothing else;
// - calculated for these tests, by a Python script apart from the engine, with 50 digits: every other reference;
// - known: the few figures R is known to print for Student's sleep data and Mendel's peas. They were written from memory,
//   R was not run and no page was fetched for them: they only agree with the calculated ones, which are what is asserted.

mod common;

use applied_formulas::Value;
use common::Book;

const LINES: &[(&str, &str)] = &[
    ("Before", "[12.1, 11.8, 12.6, 13.0, 12.2] s"),
    ("After", "[14100, 13800, 14600, 15000, 14400, 14200] ms"),
    ("Load", "[100, 200, 300, 400] N"),
    ("Peas", "[315, 108, 101, 32]"),
    ("T", "ttest(Before, After)"),
    ("Fit", "linfit([1, 2, 3], [2, 4, 7])"),
];

fn run(formula: &str) -> (Book, i64) {
    let mut book = Book::new();

    for (name, text) in LINES {
        book.formula("Page", name, text);
    }

    let id = book.formula("Page", "P", formula);
    book.run();
    (book, id)
}

fn shown(formula: &str) -> String {
    let (book, id) = run(formula);
    book.shown(id)
}

fn worth(formula: &str) -> f64 {
    let (book, id) = run(formula);
    match book.sheet.outcome(id) {
        Some(Ok(Value::Number(own))) => own.value,
        other => panic!("{formula}: {other:?}"),
    }
}

#[test]
fn a_test_answers_in_a_sentence() {
    for (formula, said) in [
        // In two units of time: seconds beside milliseconds
        (
            "ttest(Before, After)",
            "The means differ (p < 0.001), t = -7.451",
        ),
        (
            "ttest(Before, 12 s)",
            "No difference shown (p = 0.179), t = 1.628",
        ),
        (
            "ttest(Before, 12)",
            "No difference shown (p = 0.179), t = 1.628",
        ),
        (
            "ttest(Before, 11 s)",
            "The mean differs from 11 s (p = 0.003), t = 6.417",
        ),
        (
            "ztest(Before, 12 s, 500 ms)",
            "No difference shown (p = 0.128), z = 1.521",
        ),
        (
            "ztest(Before, 12 s, 0.5)",
            "No difference shown (p = 0.128), z = 1.521",
        ),
        (
            "ztest([20 °C, 21 °C], 18 °C, 1 °C)",
            "The mean differs from 18 °C (p < 0.001), z = 3.536",
        ),
        (
            "chi2test(Peas, [9, 3, 3, 1] / 16 * sum(Peas))",
            "No difference shown (p = 0.925), χ² = 0.47",
        ),
        (
            "chi2test([10, 20, 30], [20, 20, 20])",
            "The counts differ from those expected (p = 0.007), χ² = 10",
        ),
    ] {
        assert_eq!(shown(formula), said, "{formula}");
    }
}

#[test]
fn it_is_its_p_value_where_a_number_is_read() {
    let close = |a: f64, b: f64| assert!((a - b).abs() <= 1e-9 * b.abs(), "{a} is not {b}");
    // The reference of src/hypothesis.rs, to a billionth of itself
    close(worth("pvalue(T)"), 0.000_063_599_525_468_185_05);
    close(worth("1 * T"), worth("pvalue(T)"));
    close(worth("ttest(Before, After) + 0"), worth("pvalue(T)"));
    close(worth("statistic(T)"), -7.451_261_702_690_295);
    close(
        worth("statistic(ttest(Before, 12 s))"),
        1.628_304_684_875_957_4,
    );
    assert_eq!(shown("T < 0.05"), "True");
    assert_eq!(shown("if(T < 0.05, 1, 2)"), "1");
    assert_eq!(shown("[T, 1][2]"), "1");
}

#[test]
fn what_cannot_be_tested_says_why() {
    for (formula, why) in [
        ("ttest([1] s, Before)", "2 values or more"),
        ("ttest([3], 2)", "2 values or more"),
        ("ttest(3, 2)", "takes a list first"),
        ("ttest([2, 2, 2], [3, 3])", "all the same"),
        ("ttest([2, 2, 2], 3)", "all the same"),
        ("ttest(Before, Load)", "s and N cannot be compared"),
        ("ttest(Before, 12 N)", "s and N cannot be compared"),
        ("ttest(Before)", "ttest takes 2 values"),
        ("ztest(Before, 12 s, 0 s)", "over 0"),
        ("ztest(Before, 12 s, 1 N)", "cannot be compared"),
        ("ztest([1, 2], 1, 500 ms)", "cannot be compared"),
        ("ztest(Before, After, 1 s)", "the mean it may have"),
        (
            "chi2test([10, 20], [10, 10, 10])",
            "2 values and the other 3",
        ),
        ("chi2test([10, 20], [30, 0])", "over 0"),
        ("chi2test([10, 20], [26, 4])", "5 or more expected"),
        (
            "chi2test([10, 20], [10, 10])",
            "add up to 30 and those expected to 20",
        ),
        ("chi2test([0.4, 0.6], [0.5, 0.5])", "whole numbers"),
        ("chi2test(Load, Load)", "no unit"),
        ("pvalue(Fit)", "read of a test"),
        ("statistic(3)", "read of a test"),
        ("r2(T)", "R2 is a fit's"),
    ] {
        let said = shown(formula);
        assert!(said.contains(why), "{formula}: {said}");
    }
}
