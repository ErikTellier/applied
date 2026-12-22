// Lists and functions, rule by rule and refusal by refusal (docs/specs/plots-and-algebra.md, items 1 to 5
// and 16): how a list is written and made, item by item operations, places counted from 1, the
// summaries, and functions with their own letters, their units and their numeric derivatives.

mod common;

use applied_formulas::{Formula, Value};
use common::{Book, calc};

// A project of one line per formula, each reading those before it; what the last one shows
fn last(lines: &[(&str, &str)]) -> String {
    let mut book = Book::new();
    let mut id = 0;

    for (name, text) in lines {
        id = book.formula("Page", name, text);
    }

    book.run();
    book.shown(id)
}

#[test]
fn a_list_is_written_with_its_values_and_its_unit() {
    assert_eq!(calc("[1, 2, 3]"), "[1, 2, 3]");
    assert_eq!(calc("[1, 2, 3, 4]"), "[1, 2, 3, 4]");
    assert_eq!(
        calc("[12.1, 11.8, 12.6, 13.0, 12.2] s"),
        "[12.1, 11.8, 12.6, … 5 values] s"
    );
    assert_eq!(calc("[1 m, 50 cm]"), "[1, 0.5] m");
    assert_eq!(calc("[1 < 2, 2 < 1]"), "[true, false]");
    assert_eq!(calc("[]"), "[]");
}

#[test]
fn ranges_make_lists() {
    assert_eq!(calc("1..10"), "[1, 2, 3, … 10 values]");
    assert_eq!(calc("count(1..10)"), "10");
    assert_eq!(calc("sum(1..100)"), "5050");
    assert_eq!(calc("0..1 step 0.1"), "[0, 0.1, 0.2, … 11 values]");
    assert_eq!(calc("(0..1 step 0.1)[-1]"), "1");
    assert_eq!(calc("5..1"), "[5, 4, 3, … 5 values]");
    assert_eq!(calc("0 m..2 m step 50 cm"), "[0, 0.5, 1, … 5 values] m");
    assert_eq!(calc("count(0 mm..5 mm)"), "6");
    assert_eq!(calc("[k^2, k = 1..10]"), "[1, 4, 9, … 10 values]");
    assert_eq!(calc("sum([k^2, k = 1..10])"), "385");
    assert_eq!(calc("[t * 2 s, t = 0..2]"), "[0, 2, 4] s");
}

#[test]
fn operations_go_item_by_item() {
    assert_eq!(calc("[1, 2, 3] * 2"), "[2, 4, 6]");
    assert_eq!(calc("2 + [1, 2, 3]"), "[3, 4, 5]");
    assert_eq!(calc("[1, 2, 3] + [10, 20, 30]"), "[11, 22, 33]");
    assert_eq!(calc("[3, 4] m * [2, 3] m"), "[6, 12] m²");
    assert_eq!(calc("-[1, 2]"), "[-1, -2]");
    assert_eq!(calc("[1, 4, 9]^0.5"), "[1, 2, 3]");
    assert_eq!(calc("sqrt([4, 9] m^2)"), "[2, 3] m");
    assert_eq!(calc("sin([0, pi / 2])"), "[0, 1]");
    assert_eq!(calc("round([1.24, 2.56], 1)"), "[1.2, 2.6]");
    assert_eq!(calc("[1, 2, 3] > 1"), "[false, true, true]");
    assert_eq!(calc("not [1 < 2, 2 < 1]"), "[false, true]");
    assert_eq!(calc("mod([5, 7], 3)"), "[2, 1]");
    assert_eq!(calc("isprime(1..5)"), "[false, true, true, … 5 values]");
}

#[test]
fn two_lists_of_different_lengths_say_so() {
    assert_eq!(
        calc("[1, 2, 3] + [1, 2]"),
        "One list has 3 values and the other 2"
    );

    let mut book = Book::new();
    book.formula("Page", "Load", "[1, 2, 3] N");
    book.formula("Page", "Area", "[1, 2] m^2");
    let stress = book.formula("Page", "Stress", "Load / Area");
    book.run();
    assert_eq!(book.shown(stress), "Load has 3 values and Area 2");
}

#[test]
fn a_list_has_one_unit() {
    assert_eq!(calc("[1 m, 2 s]"), "m and s cannot be put in one list");
    assert_eq!(calc("[1 m, 2]"), "[1, 2] m");
    assert_eq!(
        calc("[1 m, 2] s"),
        "s after a list is the unit of its numbers alone"
    );
    assert_eq!(
        calc("[1, 1 < 2]"),
        "A list holds numbers or tests, not both"
    );
    // A list in a list is spread in it: a list is one column
    assert_eq!(calc("[[1, 2], 3]"), "[1, 2, 3]");
    assert_eq!(calc("[[1, 2] m, 3 s]"), "m and s cannot be put in one list");
    assert_eq!(
        calc("[x -> x, 3]"),
        "A list holds numbers or tests, not functions"
    );
    assert_eq!(calc("[1, 2] m + 1 s"), "m and s cannot be added");
    assert_eq!(calc("1..2 s"), "[1, 2] s");
    assert_eq!(calc("1 m..2 s"), "m and s cannot be put in one range");
}

#[test]
fn places_count_from_one() {
    assert_eq!(calc("[10, 20, 30][1]"), "10");
    assert_eq!(calc("[10, 20, 30][-1]"), "30");
    assert_eq!(calc("[10, 20, 30, 40][2..3]"), "[20, 30]");
    assert_eq!(calc("[10, 20, 30][[3, 1]]"), "[30, 10]");
    assert_eq!(
        calc("[10, 20, 30][0]"),
        "Values are counted from 1: the first is L[1], the last L[-1]"
    );
    assert_eq!(
        calc("[10, 20, 30][4]"),
        "The list has 3 values: there is no value 4"
    );
    assert_eq!(
        calc("[10, 20, 30][-4]"),
        "The list has 3 values: there is no value -4"
    );
    assert_eq!(
        calc("[10, 20][1.5]"),
        "A value's place is a whole number: L[1] is the first"
    );
    assert_eq!(
        calc("3[1]"),
        "Only a list has values to take by their place: L[1]"
    );
    assert_eq!(calc("[10, 20][1"), "A square bracket is never closed");
}

#[test]
fn a_list_is_not_one_number() {
    assert_eq!(
        calc("if([1 < 2], 1, 2)"),
        "A list is not true or false: take one of its values, as L[1]"
    );
    // Tests go item by item too
    assert_eq!(calc("[1, 2] = [1, 3] and 1 < 2"), "[true, false]");
    assert_eq!(calc("0..1 step 0"), "A range's step is not 0");
    assert_eq!(
        calc("0..10 step -1"),
        "The step goes away from the range's end"
    );
    assert_eq!(calc("count(1..100000)"), "100000");
    assert_eq!(calc("1..100001"), "A list has 100 000 values at most");
}

#[test]
fn the_summaries() {
    let times = "[12.1 s, 11.8 s, 12.6 s, 13.0 s, 12.2 s]";
    assert_eq!(calc(&format!("mean({times})")), "12.34 s");
    assert_eq!(calc(&format!("average({times})")), "12.34 s");
    assert_eq!(calc(&format!("median({times})")), "12.2 s");
    assert_eq!(calc(&format!("stdev({times})")), "0.4669 s");
    assert_eq!(calc(&format!("pstdev({times})")), "0.4176 s");
    assert_eq!(calc(&format!("var({times})")), "0.218 s²");
    assert_eq!(calc(&format!("min({times})")), "11.8 s");
    assert_eq!(calc(&format!("max({times})")), "13 s");
    assert_eq!(calc(&format!("range({times})")), "1.2 s");
    assert_eq!(calc(&format!("count({times})")), "5");
    assert_eq!(calc(&format!("sum({times})")), "61.7 s");
    assert_eq!(calc("quantile([1, 2, 3, 4, 5], 0.25)"), "2");
    assert_eq!(calc("quantile([1, 2, 3, 4], 50 %)"), "2.5");
    assert_eq!(calc("iqr([1, 2, 3, 4, 5])"), "2");
    assert_eq!(calc("mode([1, 2, 2, 3, 3, 3])"), "3");
    assert_eq!(calc("weighted mean([1, 2, 3], [3, 1, 0])"), "1.25");
    assert_eq!(calc("product([2, 3] m)"), "6 m²");
    assert_eq!(calc("mean([1, 2], 3)"), "2");
    assert_eq!(calc("var(1..5)"), "2.5");
    assert_eq!(calc("pvar(1..5)"), "2");
    // A difference of temperatures is in kelvins
    assert_eq!(calc("range([20 °C, 25 °C])"), "5 K");
}

#[test]
fn the_summaries_refuse_what_they_cannot() {
    assert_eq!(
        calc("stdev([1])"),
        "stdev needs 2 values or more: one value has no spread"
    );
    assert_eq!(
        calc("mode([1, 2, 3])"),
        "Each value is there once: there is no mode"
    );
    assert_eq!(
        calc("quantile([1, 2], 2)"),
        "quantile takes a share from 0 to 1, as 0.25 or 25 %"
    );
    assert_eq!(
        calc("weighted mean([1, 2], [1])"),
        "One list has 2 values and the other 1"
    );
    assert_eq!(calc("weighted mean([1, 2], [0, 0])"), "Divides by 0");
    assert_eq!(calc("mean([])"), "There is nothing to calculate");
    assert_eq!(calc("mean([1 m, 2 m], 3 s)"), "m and s cannot be added");
    assert_eq!(
        calc("mean([1 < 2])"),
        "True or false is not a number: a test cannot be calculated with"
    );
    assert_eq!(calc("sum(k, 1..3)"), "Write a range as n = 1..N");
}

#[test]
fn values_makes_one_list() {
    assert_eq!(calc("values(1, 2, 3)"), "[1, 2, 3]");
    assert_eq!(calc("values(1 m, [2, 3] m)"), "[1, 2, 3] m");
}

#[test]
fn a_function_has_its_own_letters() {
    assert_eq!(last(&[("f", "x -> x^2"), ("y", "f(3)")]), "9");
    assert_eq!(
        last(&[("f", "x -> x^2"), ("y", "f([1, 2, 3])")]),
        "[1, 4, 9]"
    );
    assert_eq!(last(&[("f", "(x, y) -> x * y"), ("z", "f(2, 3)")]), "6");
    assert_eq!(
        last(&[("f", "(x, y) -> x + y"), ("z", "f([1, 2], [10, 20])")]),
        "[11, 22]"
    );
    assert_eq!(last(&[("f", "x -> x^2")]), "Function of x");
    assert_eq!(last(&[("f", "(a, b) -> a + b")]), "Function of a, b");

    // x in f is f's own: a line named x on the page is not read
    let mut book = Book::new();
    let x = book.formula("Page", "x", "100");
    let f = book.formula("Page", "f", "x -> x + 1");
    let y = book.formula("Page", "y", "f(2)");
    book.run();
    assert_eq!(book.shown(y), "3");
    let formula = Formula::read(&book.stored.iter().find(|(id, _)| *id == f).unwrap().1).unwrap();
    assert!(!formula.reads().contains(&x));
}

#[test]
fn a_function_reads_the_page_and_follows_it() {
    let mut book = Book::new();
    book.formula("Page", "k", "3");
    book.formula("Page", "f", "x -> k * x");
    let y = book.formula("Page", "y", "f(2)");
    book.run();
    assert_eq!(book.shown(y), "6");
}

#[test]
fn a_function_remembers_its_units() {
    let drag = [
        ("rho", "1.2 kg per m^3"),
        ("Cd", "0.3"),
        ("A", "2 m^2"),
        ("F", "v -> 0.5 * rho * Cd * A * v^2"),
    ];
    let mut lines = drag.to_vec();
    lines.push(("Force", "F(30 m per s)"));
    assert_eq!(last(&lines), "324 N");

    let mut lines = drag.to_vec();
    lines.push(("Force", "F(30)"));
    assert_eq!(last(&lines), "324 kg/m");
}

#[test]
fn a_function_is_called_as_it_should() {
    assert_eq!(
        last(&[("f", "x -> x^2"), ("y", "f(1, 2)")]),
        "This function takes 1 value"
    );
    assert_eq!(
        last(&[("f", "(x, y) -> x * y"), ("z", "f([1, 2], [1, 2, 3])")]),
        "One list has 2 values and the other 3"
    );
    assert_eq!(
        last(&[("f", "x -> x^2"), ("y", "f + 1")]),
        "A function is not a number: call it, as f(2)"
    );
    assert_eq!(
        last(&[("k", "3"), ("y", "k'(2)")]),
        "Only a function has a derivative: write f(x) = … first, then f'"
    );
    assert_eq!(
        last(&[("f", "(x, y) -> x * y"), ("y", "f'(2)")]),
        "Only a function of one letter is derived by a prime: f'"
    );
    assert_eq!(
        last(&[("f", "x -> x^2"), ("y", "f'''''(2)")]),
        "A function is derived 4 times at most: f''''"
    );
}

#[test]
fn derivatives_are_calculated() {
    assert_eq!(last(&[("f", "x -> x^3"), ("y", "f'(2)")]), "12");
    assert_eq!(last(&[("f", "x -> x^3"), ("y", "f''(2)")]), "12");
    assert_eq!(last(&[("f", "x -> sin(x)"), ("y", "f'(0)")]), "1");
    assert_eq!(
        last(&[("f", "x -> x^2"), ("y", "f'([1, 2, 3])")]),
        "[2, 4, 6]"
    );
    for (primes, words) in [
        ("f'", "Derivative of a function of x"),
        ("f''", "Second derivative of a function of x"),
        ("f'''", "Third derivative of a function of x"),
        ("f''''", "Derivative of order 4 of a function of x"),
    ] {
        assert_eq!(last(&[("f", "x -> x^2"), ("g", primes)]), words);
    }
    // The derivative of a distance over time is a speed
    assert_eq!(
        last(&[("d", "t -> 5 m per s^2 * t^2"), ("v", "d'(2 s)")]),
        "20 m/s"
    );
}

#[test]
fn lists_and_functions_write_back_as_they_read() {
    for text in [
        "[1, 2, 3]",
        "[1, 2] m",
        "[k^2, k = 1..10]",
        "0..1 step 0.1",
        "(1..10) * 2",
        "{3}[2..4]",
        "x -> x^2",
        "(x, y) -> x * y",
        "{4}(2)",
        "{4}''(2)",
        "values({s5})",
    ] {
        let formula = Formula::read(text).unwrap_or_else(|fault| panic!("{text}: {fault:?}"));
        assert_eq!(formula.stored(), text);
    }
}

#[test]
fn a_list_line_is_read_by_others() {
    let mut book = Book::new();
    let times = book.formula("Page", "Times", "[12.1, 11.8, 12.6, 13.0, 12.2] s");
    let mean = book.formula("Page", "Mean", "mean(Times)");
    let first = book.formula("Page", "First", "Times[1] * 2");
    book.run();
    assert_eq!(book.shown(mean), "12.34 s");
    assert_eq!(book.shown(first), "24.2 s");
    assert!(matches!(
        book.sheet.outcome(times),
        Some(Ok(Value::List(list))) if list.len() == 5
    ));
}

#[test]
fn a_head_f_of_x_names_a_function_but_a_sign_does_not() {
    assert_eq!(
        Formula::head("f(x)"),
        Some(("f".to_owned(), vec!["x".to_owned()]))
    );
    assert_eq!(
        Formula::head("Drag(v; rho)"),
        Some(("Drag".to_owned(), vec!["v".to_owned(), "rho".to_owned()]))
    );
    // An engine's function, a sign written, a bracket apart: none is a function's head
    assert_eq!(Formula::head("sqrt(x)"), None);
    assert_eq!(Formula::head("vec(q)"), None);
    assert_eq!(Formula::head("f (x)"), None);
    assert_eq!(Formula::head("f(2)"), None);
}

// A plot's axes, and how many stretches each of its curves has
fn plotted(lines: &[(&str, &str)]) -> (f64, f64, String, String, Vec<usize>) {
    let mut book = Book::new();
    let mut id = 0;

    for (name, text) in lines {
        id = book.formula("Page", name, text);
    }

    book.run();

    match book.sheet.outcome(id) {
        Some(Ok(Value::Plot(plot))) => (
            plot.x.from,
            plot.x.to,
            plot.x.unit.clone(),
            plot.y.unit.clone(),
            plot.curves.iter().map(Vec::len).collect(),
        ),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_plot_draws_a_formula_or_a_function() {
    let none = String::new;
    assert_eq!(
        plotted(&[("P", "plot(sin(x))")]),
        (-10.0, 10.0, none(), none(), vec![1])
    );
    assert_eq!(
        plotted(&[("P", "plot(sin(t), cos(t), t = 0..5)")]),
        (0.0, 5.0, none(), none(), vec![1, 1])
    );
    // A line named x is not read: the letter is the plot's own
    assert_eq!(
        plotted(&[("x", "3"), ("a", "2"), ("P", "plot(a / x)")]).4,
        [2]
    );
    let f = ("f", "x -> x^2");
    assert_eq!(plotted(&[f, ("P", "plot(f)")]).4, [1]);
    assert_eq!(plotted(&[f, ("P", "plot(f, f', x = 0..5)")]).4, [1, 1]);
    assert_eq!(plotted(&[f, ("P", "plot(f(x) + 1)")]).4, [1]);
}

#[test]
fn a_plot_knows_its_units() {
    let (from, to, x, y, _) = plotted(&[
        ("F", "t -> 3 m * t / (1 s)"),
        ("P", "plot(F, t = 0 s..40 s)"),
    ]);
    assert_eq!((from, to, x.as_str(), y.as_str()), (0.0, 40.0, "s", "m"));
}

#[test]
fn a_plot_marks_what_it_is_asked() {
    let marks = |text: &str| {
        let mut book = Book::new();
        let id = book.formula("Page", "P", text);
        book.run();

        match book.sheet.outcome(id) {
            Some(Ok(Value::Plot(plot))) => plot
                .marks
                .iter()
                .map(|mark| {
                    let near = |value: f64| (value * 1e4).round() / 1e4 + 0.0;
                    (near(mark.x), near(mark.y), mark.curve)
                })
                .collect::<Vec<_>>(),
            other => panic!("{other:?}"),
        }
    };
    assert_eq!(marks("plot(x^2 - 2, x = -3..3)"), []);
    assert_eq!(
        marks("plot(x^2 - 3, roots, extrema, x = -3..3)"),
        [
            (-1.7321, 0.0, Some(0)),
            (1.7321, 0.0, Some(0)),
            (0.0, -3.0, Some(0))
        ]
    );
    assert_eq!(
        marks("plot(x^2 - 2, 1 - x, intersections, x = -3..3)"),
        [(-2.3028, 3.3028, None), (1.3028, -0.3028, None)]
    );
    // In the axes' units
    assert_eq!(
        marks("plot(t - 5 min, roots, t = 0 min..20 min)"),
        [(5.0, 0.0, Some(0))]
    );
}

#[test]
fn a_plot_says_why_it_cannot() {
    for (text, why) in [
        ("plot(3)", "function of one letter"),
        ("plot(roots)", "function of one letter"),
        ("plot(sin(x), intersections)", "two curves"),
        ("plot(x, x = 5..1)", "smaller to the larger"),
        ("plot(sqrt(-1 - x^2))", ""),
        ("plot(x * 1 m, x * 1 s, x = 0..1)", ""),
        ("plot(sin(x)) + 1", "not a number"),
    ] {
        let said = calc(text);
        assert!(said.contains(why) && said != "Plot", "{text}: {said}");
    }
}

#[test]
fn a_plot_is_written_as_it_was_typed() {
    for text in [
        "plot(sin(x))",
        "plot(sin(t), cos(t), t = 0..5)",
        "plot(v -> v^2)",
        "plot(sin(x), roots, extrema)",
        "plot(x^2, x = -1..1)",
    ] {
        let formula = Formula::read(text).expect(text);
        let again = formula.written(&applied_formulas::Spelling {
            line: &|_| String::new(),
            group: &|_| String::new(),
            typed: false,
        });
        assert_eq!(Formula::read(&again).expect(&again), formula, "{again}");
        assert!(!text.contains("sin") || !again.contains("->"), "{again}");
    }
}
