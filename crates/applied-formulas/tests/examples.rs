// The six examples of the design's artboards (docs/specs/formulas.md, Tests), written as a person would
// type them, with their results worked out apart: the LED and its filter, the drone's arm, the
// theorems, the design's sizes, and the circuits factory in the block (F2) and in its arrows (F3).

mod common;

use common::Book;

#[test]
fn electronics_the_led_and_its_filter() {
    let mut book = Book::new();
    book.value("Electronics", "Vs", "12", "V");
    book.value("Electronics", "Vf", "2.1", "V");
    book.value("Electronics", "If", "20", "mA");
    let r = book.formula("Electronics", "R", "(Vs - Vf) / If");
    let p = book.formula("Electronics", "P", "R × If²");
    let ok_p = book.formula("Electronics", "Check P", "P < 250 mW");
    book.value("Electronics", "Rf", "10", "kΩ");
    book.value("Electronics", "C", "10", "nF");
    book.value("Electronics", "f", "1000", "Hz");
    let fc = book.formula("Electronics", "fc", "1 / (2 × π × Rf × C)");
    let gain = book.formula("Electronics", "gain", "1 / √(1 + (f / fc)²)");
    let ok_gain = book.formula("Electronics", "Check gain", "gain > 0.7");
    book.run();

    assert_eq!(book.shown(r), "495 Ω");
    assert_eq!(book.shown(p), "198 mW");
    assert_eq!(book.shown(ok_p), "True");
    assert_eq!(book.shown(fc), "1.592 kHz");
    assert_eq!(book.shown(gain), "0.8467");
    assert_eq!(book.shown(ok_gain), "True");
}

#[test]
fn mechanics_the_arm() {
    let mut book = Book::new();
    book.value("Arm", "m", "1.8", "kg");
    book.value("Arm", "boost", "2.2", "");
    book.value("Arm", "arms", "4", "");
    let f = book.formula("Arm", "F", "m × g × boost / arms");
    book.value("Arm", "L", "220", "mm");
    book.value("Arm", "D", "10", "mm");
    book.value("Arm", "d", "8", "mm");
    book.value("Arm", "E", "70", "GPa");
    let i = book.formula("Arm", "I", "π × (D⁴ − d⁴) / 64");
    let stress = book.formula("Arm", "stress", "F × L × D / (2 × I)");
    let bend = book.formula("Arm", "bend", "F × L³ / (3 × E × I)");
    let ok = book.formula("Arm", "Stiff enough", "bend < L / 100");
    book.run();

    assert_eq!(book.shown(f), "9.709 N");
    assert_eq!(book.shown(i), "289.8 mm⁴");
    assert_eq!(book.shown(stress), "36.85 MPa");
    assert_eq!(book.shown(bend), "1.699 mm");
    assert_eq!(book.shown(ok), "True");
}

#[test]
fn maths_the_theorems() {
    let mut book = Book::new();
    book.value("Theorems", "a", "3", "");
    book.value("Theorems", "b", "4", "");
    book.value("Theorems", "angle", "90", "°");
    let c = book.formula("Theorems", "c", "√(a² + b² − 2 × a × b × cos(angle))");
    let pythagoras = book.formula("Theorems", "Pythagoras", "a² + b² = c²");
    book.value("Theorems", "N", "50", "");
    let odd = book.formula("Theorems", "odd", "sum(2*k − 1, k = 1..n) = n², n = 1..N");
    let euler = book.formula("Theorems", "euler", "isprime(n² + n + 41), n = 0..N");
    book.run();

    assert_eq!(book.shown(c), "5");
    assert_eq!(book.shown(pythagoras), "True");
    assert_eq!(book.shown(odd), "True, 50 of 50");
    assert_eq!(book.shown(euler), "False from n = 40");
}

#[test]
fn design_the_sizes() {
    let mut book = Book::new();
    book.value("Design", "unit", "4", "px");
    book.value("Design", "ratio", "1.25", "");
    let gap = book.formula("Design", "gap", "unit × 2");
    let corner = book.formula("Design", "corner", "unit × 3");
    let body = book.formula("Design", "body", "unit × 4");
    let title = book.formula("Design", "title", "body × ratio²");
    book.run();

    assert_eq!(book.shown(gap), "8 px");
    assert_eq!(book.shown(corner), "12 px");
    assert_eq!(book.shown(body), "16 px");
    assert_eq!(book.shown(title), "25 px");
}

#[test]
fn factory_in_the_block() {
    let mut book = Book::new();
    book.value("Factorio", "Circuits", "180", "/min");
    let cables = book.formula("Factorio", "Cables", "Circuits × 3");
    let copper = book.formula("Factorio", "Copper", "Cables / 2");
    let iron = book.formula("Factorio", "Iron", "Circuits × 1");
    let furnaces = book.formula(
        "Factorio",
        "Copper furnaces",
        "ceil(Copper / (18.75 per min))",
    );
    let cable_machines = book.formula("Factorio", "Cable machines", "ceil(Cables / (180 per min))");
    let circuit_machines = book.formula(
        "Factorio",
        "Circuit machines",
        "ceil(Circuits / (90 per min))",
    );
    let iron_furnaces = book.formula("Factorio", "Iron furnaces", "ceil(Iron / (18.75 per min))");
    let belt = book.formula("Factorio", "Fits one belt", "Copper + Iron < 900 per min");
    book.run();

    assert_eq!(book.shown(cables), "540 /min");
    assert_eq!(book.shown(copper), "270 /min");
    assert_eq!(book.shown(iron), "180 /min");
    assert_eq!(book.shown(furnaces), "15");
    assert_eq!(book.shown(cable_machines), "3");
    assert_eq!(book.shown(circuit_machines), "2");
    assert_eq!(book.shown(iron_furnaces), "10");
    assert_eq!(book.shown(belt), "True");
}

#[test]
fn factory_in_its_arrows_the_machine_calculation() {
    // "Machine" written once, calculated for each of its four copies: the units make the artboard's 60
    // needless, as a rate per minute times seconds is a plain number
    let machines = |out: &str, time: &str, makes: &str, speed: &str| {
        let mut book = Book::new();
        book.value("Machine", "out", out, "/min");
        book.value("Machine", "time", time, "s");
        book.value("Machine", "makes", makes, "");
        book.value("Machine", "speed", speed, "");
        let machines = book.formula("Machine", "machines", "ceil(out × time / (makes × speed))");
        book.run();
        book.shown(machines)
    };

    assert_eq!(machines("540", "0.5", "2", "0.75"), "3");
    assert_eq!(machines("270", "3.2", "1", "1"), "15");
    assert_eq!(machines("180", "3.2", "1", "1"), "10");
    assert_eq!(machines("180", "0.5", "1", "0.75"), "2");

    let mut book = Book::new();
    book.value("Machine", "out", "540", "/min");
    book.value("Machine", "takes", "1", "");
    book.value("Machine", "makes", "2", "");
    let input = book.formula("Machine", "in", "out × takes / makes");
    book.run();
    assert_eq!(book.shown(input), "270 /min");
}
