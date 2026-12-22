// The rules of a formula, one by one (docs/specs/formulas.md, items 4 to 17): what is read, what it
// calculates and how its result is written.

mod common;

use common::calc;

#[test]
fn operations_follow_their_order() {
    assert_eq!(calc("2 + 3 * 4"), "14");
    assert_eq!(calc("(2 + 3) * 4"), "20");
    assert_eq!(calc("2^3^2"), "512");
    assert_eq!(calc("-2^2"), "-4");
    assert_eq!(calc("10 - 4 - 3"), "3");
    assert_eq!(calc("2^-1"), "0.5");
    assert_eq!(calc("= 7 / 2"), "3.5");
}

#[test]
fn the_signs_of_a_printed_formula_are_read() {
    assert_eq!(calc("6 × 7"), "42");
    assert_eq!(calc("84 ÷ 2"), "42");
    assert_eq!(calc("50 − 8"), "42");
    assert_eq!(calc("3²"), "9");
    assert_eq!(calc("√(16)"), "4");
    assert_eq!(calc("2 * π"), "6.283");
}

#[test]
fn a_percent_after_a_number_is_a_hundredth() {
    assert_eq!(calc("5 %"), "0.05");
    assert_eq!(calc("200 * 5 %"), "10");
}

#[test]
fn a_point_is_a_decimal_and_a_comma_separates() {
    assert_eq!(calc("max(1,5)"), "5");
    assert_eq!(calc("max(1.5, 1.25)"), "1.5");
}

#[test]
fn comparisons_are_tests_and_equal_within_a_billionth() {
    assert_eq!(calc("0.1 + 0.2 = 0.3"), "True");
    assert_eq!(calc("1 < 2 and 2 < 1"), "False");
    assert_eq!(calc("1 < 2 or 2 < 1"), "True");
    assert_eq!(calc("not 1 >= 2"), "True");
    assert_eq!(calc("3 != 3"), "False");
    assert_eq!(calc("3 <= 3 and 3 >= 3"), "True");
    assert_eq!(calc("1 = 1 + 1e-12"), "True");
    assert_eq!(calc("1 = 1 + 1e-6"), "False");
}

#[test]
fn the_functions() {
    assert_eq!(calc("sqrt(2)"), "1.414");
    assert_eq!(calc("abs(-3)"), "3");
    assert_eq!(calc("min(4, 2, 8)"), "2");
    assert_eq!(calc("max(4, 2, 8)"), "8");
    assert_eq!(calc("round(2.5)"), "3");
    assert_eq!(calc("floor(2.7)"), "2");
    assert_eq!(calc("ceil(2.1)"), "3");
    assert_eq!(calc("ceil(540 / 180)"), "3");
    assert_eq!(calc("mod(10, 3)"), "1");
    assert_eq!(calc("mod(-1, 3)"), "2");
    assert_eq!(calc("sin(pi / 2)"), "1");
    assert_eq!(calc("cos(0)"), "1");
    assert_eq!(calc("tan(pi / 4)"), "1");
    assert_eq!(calc("asin(1) * 2 = pi"), "True");
    assert_eq!(calc("acos(1)"), "0");
    assert_eq!(calc("atan(1) * 4 = pi"), "True");
    assert_eq!(calc("ln(e)"), "1");
    assert_eq!(calc("log(1000)"), "3");
    assert_eq!(calc("exp(0)"), "1");
    assert_eq!(calc("isprime(97)"), "True");
    assert_eq!(calc("isprime(91)"), "False");
    assert_eq!(calc("isprime(9007199254740881)"), "True");
}

#[test]
fn if_calculates_only_the_side_it_takes() {
    assert_eq!(calc("if(1 < 2, 10, 1 / 0)"), "10");
    assert_eq!(calc("if(1 > 2, 1 / 0, 20)"), "20");
}

#[test]
fn the_constants() {
    assert_eq!(calc("pi"), "3.142");
    assert_eq!(calc("e"), "2.718");
    assert_eq!(calc("g"), "9.807 m/s²");
}

#[test]
fn a_sum_over_a_range() {
    assert_eq!(calc("sum(2*k - 1, k = 1..10)"), "100");
    assert_eq!(calc("sum(k, k = 1..100)"), "5050");
    assert_eq!(calc("sum(k, k = 5..4)"), "0");
    assert_eq!(calc("sum(sum(j, j = 1..k), k = 1..3)"), "10");
}

#[test]
fn a_test_over_a_range_says_what_was_tested() {
    assert_eq!(calc("isprime(n^2 + n + 41), n = 0..39"), "True, 40 of 40");
    assert_eq!(
        calc("isprime(n^2 + n + 41), n = 0..50"),
        "False from n = 40"
    );
    assert_eq!(
        calc("sum(2*k - 1, k = 1..n) = n^2, n = 1..50"),
        "True, 50 of 50"
    );
    assert_eq!(
        calc("n * 2, n = 1..3"),
        "Only a test is checked over a range"
    );
}

#[test]
fn units_are_carried_and_prefixed() {
    assert_eq!(calc("10 kΩ * 10 nF"), "100 µs");
    assert_eq!(calc("12 V / 2 mA"), "6 kΩ");
    assert_eq!(calc("3 kN per m * 2 m"), "6 kN");
    assert_eq!(calc("9.8 m per s^2 * 2 kg"), "19.6 N");
    assert_eq!(calc("1 / (2 * pi * 10 kΩ * 10 nF)"), "1.592 kHz");
    assert_eq!(calc("180 per min * 3"), "540 per min".replace("per ", "/"));
    assert_eq!(calc("2 mm * 3 mm"), "6 mm²");
    assert_eq!(calc("(10 mm)^4"), "10000 mm⁴");
    assert_eq!(calc("sqrt(16 m^2)"), "4 m");
    assert_eq!(calc("1.5 h + 30 min"), "2 h");
    assert_eq!(calc("1 inch = 25.4 mm"), "True");
    assert_eq!(calc("1 L = 1000 cm^3"), "True");
    assert_eq!(calc("5 € * 3"), "15 €");
    assert_eq!(calc("4 px * 2"), "8 px");
    assert_eq!(calc("100 V / 50 m"), "2 V/m");
    assert_eq!(calc("200 mW < 250 mW"), "True");
    assert_eq!(calc("10 uF"), "10 µF");
    assert_eq!(calc("10 ohm"), "10 Ω");
}

#[test]
fn a_unit_after_a_number_never_needs_a_star() {
    assert_eq!(calc("250 mW"), "250 mW");
    assert_eq!(calc("0.25 W * 1"), "0.25 W");
    assert_eq!(calc("0.25 W * 1 V / 1 V"), "250 mW");
}

#[test]
fn degrees_are_angles_and_celsius_is_calculated_in_kelvins() {
    assert_eq!(calc("sin(30 °)"), "0.5");
    assert_eq!(calc("90 °"), "90 °");
    assert_eq!(calc("20 °C"), "20 °C");
    assert_eq!(calc("20 °C = 293.15 K"), "True");
    assert_eq!(calc("212 °F = 100 °C"), "True");
}

#[test]
fn a_number_alone_takes_the_unit_it_meets() {
    for (formula, shown) in [
        ("10 + 5 kg", "15 kg"),
        ("5 kg - 1", "4 kg"),
        ("20 °C + 5", "25 °C"),
        ("250 mm < 300", "True"),
        ("300 = 300 mm", "True"),
        ("max(250 mm, 300)", "300 mm"),
        ("sum(1, 2 kg, 3)", "6 kg"),
        ("average(1, 3 kg)", "2 kg"),
        ("median(1, 2, 9 kg)", "2 kg"),
        ("mod(7 m, 2)", "1 m"),
        ("sum(k * 1 kg, k = 1..3) + 4", "10 kg"),
        // Two units given stay two units
        ("5 kg + 2 + 3 m", "kg and m cannot be added"),
    ] {
        assert_eq!(calc(formula), shown, "{formula}");
    }
}

#[test]
fn a_unit_that_cannot_be_followed_leaves_the_number_of_the_si() {
    for (formula, shown) in [
        ("(8 m)^(2/3)", "4"),
        ("(8000 mm)^(2/3)", "4"),
        ("1 / 0.015 * 12 m^2 * (1.5 m)^(2/3) * 0.001^(1/2)", "33.15"),
        ("(8 m)^(1/3) + 1 kg", "3"),
        ("sin(2 m)", "0.9093"),
        ("2^(1 m)", "2"),
        ("exp(0 kg)", "1"),
        ("(2 m)^0.3 > 1 s", "True"),
    ] {
        assert_eq!(calc(formula), shown, "{formula}");
    }
}

#[test]
fn a_number_without_a_unit_is_plain() {
    assert_eq!(calc("2 * 3"), "6");
    assert_eq!(calc("16275"), "16275");
}

#[test]
fn what_cannot_be_is_refused_in_words() {
    assert_eq!(calc("12 V - 3 Ω"), "V and Ω cannot be subtracted");
    assert_eq!(calc("1 m + 1 s"), "m and s cannot be added");
    assert_eq!(calc("1 m < 1 kg"), "m and kg cannot be compared");
    assert_eq!(calc("1 / 0"), "Divides by 0");
    assert_eq!(calc("mod(3, 0)"), "Divides by 0");
    // Without a unit it is i (tests/algebra.rs)
    assert_eq!(calc("sqrt(-1 m^2)"), "A negative number has no square root");
    assert_eq!(calc("ln(0)"), "ln takes a number above 0");
    assert_eq!(calc("asin(2)"), "asin takes a number from -1 to 1");
    assert_eq!(calc("(-8 m^2)^0.5"), "A negative number has no power 0.5");
    assert_eq!(
        calc("isprime(2.5)"),
        "isprime takes a whole number from 0 to 2^53"
    );
    assert_eq!(calc("10^400"), "Too large to calculate");
    assert_eq!(
        calc("1 + (1 < 2)"),
        "True or false is not a number: a test cannot be calculated with"
    );
    assert_eq!(
        calc("if(3, 1, 2)"),
        "A number is not true or false: compare it, with < or ="
    );
    assert_eq!(
        calc("1 < 2 < 3"),
        "Compare two values at a time, and join the tests with and"
    );
}

#[test]
fn what_cannot_be_read_says_why() {
    assert_eq!(
        calc("2 Cables"),
        "Cables is not a unit. To multiply, write 2 * Cables"
    );
    assert_eq!(calc("(1 + 2"), "A bracket is never closed");
    assert_eq!(calc("1 + 2)"), "A bracket is closed but was never opened");
    assert_eq!(calc("1 +"), "The formula ends too soon");
    assert_eq!(calc(""), "The formula is empty");
    assert_eq!(calc("1 # 2"), "# cannot be read in a formula");
    assert_eq!(
        calc("x (2)"),
        "x is not a function. To multiply, write x * (…)"
    );
    assert_eq!(calc("sqrt(1, 2)"), "sqrt takes 1 value");
    assert_eq!(calc("if(1 < 2, 3)"), "if takes 3 values");
    assert_eq!(calc("sum()"), "sum takes 1 value or more");
    assert_eq!(calc("sum(k, k 1..2)"), "Write a range as n = 1..N");
    assert_eq!(calc("3 per"), "A unit is unfinished");
}

#[test]
fn each_limit_is_said() {
    let long = format!("1{}", " + 1".repeat(250));
    assert_eq!(calc(&long), "A formula has 1 000 characters at most");

    let deep = format!("{}1{}", "(".repeat(65), ")".repeat(65));
    assert_eq!(calc(&deep), "A formula has 64 levels of brackets at most");
    let fine = format!("{}1{}", "(".repeat(64), ")".repeat(64));
    assert_eq!(calc(&fine), "1");

    assert_eq!(
        calc(&format!("{}1", "- ".repeat(300))),
        "The formula is nested too deeply"
    );

    assert_eq!(calc("sum(k, k = 1..100000)"), "5000050000");
    assert_eq!(
        calc("sum(k, k = 1..100001)"),
        "A range has 100 000 steps at most"
    );
    assert_eq!(
        calc("sum(sum(j, j = 1..100000), k = 1..100000)"),
        "Too long to calculate"
    );
}
