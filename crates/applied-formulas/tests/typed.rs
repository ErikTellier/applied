// What a person types (docs/specs/formulas-for-people.md, items 18 to 25): each row is a formula as typed
// and how it is written back, which says how it was read. And what the strict reader took is read the same.

use std::collections::HashSet;

use applied_formulas::lex::piece;
use applied_formulas::parse::{Node, Ref};
use applied_formulas::{
    Entry, Formula, Group, Names, Place, Sheet, Spelling, Titled, bind_typed, typed,
};

fn names() -> Names {
    let line = |id: i64, name: &str, page: &str, section: Option<&str>| Entry {
        id,
        name: name.to_owned(),
        page: page.to_owned(),
        section: section.map(str::to_owned),
    };

    Names::new(vec![
        line(1, "Cable machines", "Here", None),
        line(2, "Cable", "Here", None),
        line(3, "n", "Here", None),
        line(4, "A", "Here", None),
        line(5, "R_h", "Here", None),
        line(6, "S", "Here", None),
        line(7, "V", "Here", None),
        line(8, "Width", "Here", None),
        line(9, "L", "Arm", Some("Tube")),
        line(10, "Count", "Here", None),
        line(11, "b", "Arm", None),
        line(12, "Copper plates", "Arm", None),
        line(13, "R", "Two", None),
        line(14, "r", "Two", None),
        line(15, "I", "Here", None),
        line(16, "Block 1", "Here", None),
    ])
    .with(
        vec![
            Titled {
                group: Group { frame: true, id: 7 },
                title: "Fixed costs".to_owned(),
                page: "Here".to_owned(),
            },
            Titled {
                group: Group {
                    frame: false,
                    id: 8,
                },
                title: "Tube".to_owned(),
                page: "Arm".to_owned(),
            },
        ],
        HashSet::from([16]),
    )
}

fn here() -> Place {
    Place {
        page: "Here".to_owned(),
        section: None,
    }
}

// A typed formula as it is written back, or why it cannot be read
fn back(text: &str) -> String {
    let names = names();

    match bind_typed(text, &names, &here(), false) {
        Ok(formula) => applied_formulas::show(&formula, &names, &here()),
        Err(fault) => format!("! {}", fault.plain()),
    }
}

// What a typed formula of numbers alone is worth, as it is shown
fn worth(text: &str) -> String {
    let names = Names::new(Vec::new());
    let formula = bind_typed(text, &names, &here(), true)
        .and_then(Formula::settle)
        .unwrap_or_else(|fault| panic!("{text}: {}", fault.plain()));
    let mut sheet = Sheet::new();
    sheet.set(applied_formulas::Line {
        id: 1,
        given: applied_formulas::Given::Formula(formula),
        chosen: None,
        loose: false,
    });
    sheet.calculate();

    match sheet.outcome(1) {
        Some(Ok(value)) => value.shown(None).text(),
        Some(Err(fault)) => format!("! {}", fault.plain()),
        None => "nothing".to_owned(),
    }
}

#[test]
fn numbers_take_a_comma_a_point_and_spaces() {
    for (typed, read) in [
        ("2*3,5", "2 * 3.5"),
        ("2,5 * 4", "2.5 * 4"),
        ("0,125", "0.125"),
        ("1,200", "1200"),
        ("1,200,000.5", "1200000.5"),
        ("1 000 * 2", "1000 * 2"),
        ("25 000 000", "25000000"),
        ("1\u{202f}000,5", "1000.5"),
        ("2,5e3", "2500"),
        ("max(1,2)", "max(1, 2)"),
        ("max(1;2)", "max(1, 2)"),
        ("max(1 000; 2.5)", "max(1000, 2.5)"),
        ("max(1,200)", "max(1, 200)"),
        ("(1,5 + 2) * 2", "(1.5 + 2) * 2"),
    ] {
        assert_eq!(back(typed), read, "{typed}");
    }

    // Figures not grouped by three stay a slip
    for typed in ["10 00", "1 0000", "5 3"] {
        assert!(back(typed).starts_with('!'), "{typed}: {}", back(typed));
    }
}

#[test]
fn a_product_needs_no_sign() {
    for (typed, read) in [
        ("2pi", "2 * pi"),
        ("2(3+4)", "2 * (3 + 4)"),
        ("(n+A)(n-A)", "(n + A) * (n - A)"),
        ("3 x", "3 * x"),
        ("3x^2", "3 * x^2"),
        ("A R_h", "A * R_h"),
        (
            "1/n A R_h^(2/3) S^(1/2)",
            "1 / n * A * R_h^(2 / 3) * S^(1 / 2)",
        ),
        ("V^2/2g", "V^2 / (2 * g)"),
        ("V²/2g", "V^2 / (2 * g)"),
        ("2 g x", "2 * g * x"),
        ("1/2 A V²", "1 / 2 * A * V^2"),
        ("-2pi", "-(2 * pi)"),
        ("x sqrt(4)", "x * sqrt(4)"),
        ("2 A n", "2 * A * n"),
        ("rho g h", "rho * g * h"),
        ("k(n+1)", "k * (n + 1)"),
        ("sum(2k - 1; k = 1..n)", "sum(2 * k - 1, k = 1..n)"),
        ("2√4", "2 * sqrt(4)"),
        ("a A", "a * A"),
    ] {
        assert_eq!(back(typed), read, "{typed}");
    }
}

#[test]
fn a_word_that_is_a_name_stays_one() {
    for (typed, read) in [
        ("Cable machines * 2", "Cable machines * 2"),
        ("Cable machines n", "Cable machines * n"),
        ("2 Cable machines", "2 * Cable machines"),
        ("Cable n", "Cable * n"),
        // Nobody has made it: one new name, as before
        ("Press plates * 2", "Press plates * 2"),
        ("Machines 2", "Machines 2"),
        ("Arm.L n", "L * n"),
        ("n Arm.L", "n * L"),
        ("copper Plates", "Copper plates"),
        ("width * 2", "Width * 2"),
        ("Count (2 + 3)", "Count * (2 + 3)"),
        // A letter of another page is not the one typed here
        ("B * 2", "B * 2"),
        ("E * 2", "E * 2"),
        // Their units, when they have one and nothing multiplies it
        ("10 A + 5 A", "10 A + 5 A"),
        ("250 g", "250 g"),
        ("10 m / 2 s", "10 m / 2 s"),
    ] {
        assert_eq!(back(typed), read, "{typed}");
    }

    assert_eq!(back("Widht(2)"), "! Widht is not a function");
    assert_eq!(back("3 kgg"), "3 * kgg");
}

#[test]
fn the_functions_of_excel_are_read() {
    for (typed, read) in [
        ("SUM(1;2;3)", "sum(1, 2, 3)"),
        ("=SOMME(1;2)", "sum(1, 2)"),
        ("SI(1 < 2; 3; 4)", "if(1 < 2, 3, 4)"),
        ("IF(1<2,3,4)", "if(1 < 2, 3, 4)"),
        ("Moyenne(1;2)", "average(1, 2)"),
        ("MÉDIANE(1;2)", "median(1, 2)"),
        ("RACINE(16)", "sqrt(16)"),
        ("ARRONDI(2.345;2)", "round(2.345, 2)"),
        ("ARRONDI.SUP(2.1)", "ceil(2.1)"),
        ("ENT(2.9)", "floor(2.9)"),
        ("NB(1;2)", "count(1, 2)"),
        ("ET(1<2; 2<3)", "1 < 2 and 2 < 3"),
        ("OR(1<2, 2<3)", "1 < 2 or 2 < 3"),
        ("NON(1<2)", "not 1 < 2"),
        ("1 < 2 AND 2 < 3", "1 < 2 and 2 < 3"),
        ("SIERREUR(1/0; 5)", "iferror(1 / 0, 5)"),
        ("PUISSANCE(2; 3)", "2^3"),
        ("PI() * 2", "pi * 2"),
        ("5!", "5!"),
        ("(n+1)!", "(n + 1)!"),
        ("|-3|", "abs(-3)"),
        ("|n - |A|| + 1", "abs(n - abs(A)) + 1"),
        ("round(3.7", "round(3.7)"),
        ("2 * (3 + 4", "2 * (3 + 4)"),
    ] {
        assert_eq!(back(typed), read, "{typed}");
    }

    // Inside a function a comma separates: one value too many is said
    assert_eq!(back("ARRONDI(2,345;2)"), "! ARRONDI takes 1 or 2 values");
}

#[test]
fn what_they_are_worth() {
    for (typed, shown) in [
        ("sum(1;2;3)", "6"),
        ("average(1;2;6)", "3"),
        ("average(1 m; 3 m)", "2 m"),
        ("median(5;1;3)", "3"),
        ("median(1;2;3;10)", "2.5"),
        ("count(4;5;6)", "3"),
        ("product(2 m; 3 m)", "6 m²"),
        ("sign(-4)", "-1"),
        ("sign(0)", "0"),
        ("iferror(1/0; 5)", "5"),
        ("iferror(4; 5)", "4"),
        ("5!", "120"),
        ("0!", "1"),
        ("round(2.345; 2)", "2.35"),
        ("round(1234; -2)", "1200"),
        ("floor(2.99; 1)", "2.9"),
        ("ceil(2.01; 1)", "2.1"),
        ("2*3,5", "7"),
        ("2(3+4)", "14"),
        ("2pi", "6.283"),
        ("1 000 * 2", "2000"),
        ("|-3|", "3"),
        ("sum(2k - 1; k = 1..5)", "25"),
        ("(-1)!", "! n! takes a whole number from 0 to 170"),
        ("171!", "! n! takes a whole number from 0 to 170"),
    ] {
        assert_eq!(worth(typed), shown, "{typed}");
    }
}

#[test]
fn units_are_typed_as_they_are_written() {
    for (typed, read) in [
        ("3 m/s", "3 m per s"),
        ("3 m/s^2 * 2", "3 m per s² * 2"),
        ("180 /min", "180 per min"),
        ("180/min", "180 per min"),
        ("12 kN/m + 1", "12 kN per m + 1"),
        ("3 m / s", "3 m / s"),
        ("1/m", "1 / m"),
        // n is a name here, and A one that a number is multiplied by
        ("12 /n", "12 / n"),
        ("3 m/n", "3 m / n"),
        ("180 per min", "180 per min"),
    ] {
        assert_eq!(back(typed), read, "{typed}");
    }
}

// Decided on 2026-12-23: 100 V was volts and [100; 200] V five thousand when a line was named V
#[test]
fn a_list_takes_the_unit_a_number_would() {
    for (after, list) in [
        // V, A and S are lines of the page
        ("V", "[100, 200] V"),
        ("A", "[100, 200] A"),
        // A letter multiplied, as in "2 A R"
        ("A n", "[100, 200] * A * n"),
        ("V + 1", "[100, 200] V + 1"),
        ("Width", "[100, 200] * Width"),
        ("n", "[100, 200] * n"),
        ("* V", "[100, 200] * V"),
    ] {
        assert_eq!(back(&format!("[100; 200] {after}")), list, "{after}");
        // The rule is one: the same after a number
        assert_eq!(
            back(&format!("100 {after}")),
            list.replace("[100, 200]", "100"),
            "{after}"
        );
    }

    // Values that have their unit take no other: as 100 m V, a product
    assert_eq!(back("[1 m; 2 m] V"), "[1 m, 2 m] * V");
    // A letter of its own is never a unit
    assert_eq!(back("s -> [1; 2] s"), "s -> [1, 2] * s");
}

#[test]
fn every_unit_of_a_number_is_one_after_a_list() {
    for unit in [
        "m/s", "km/h", "/min", "m/s^2", "kg/m³", "°C", "°", "%", "mm", "kN·m", "Ω", "per s",
    ] {
        let number = back(&format!("2 {unit}"));
        let list = back(&format!("[1; 2] {unit}"));
        assert!(!number.starts_with('!'), "2 {unit}: {number}");
        assert_eq!(list, number.replacen('2', "[1, 2]", 1), "{unit}");
        // Written back, it is read again the same
        assert_eq!(back(&list), list, "{unit}");
        let kept = bind_typed(&list, &names(), &here(), false).map(|read| read.stored());
        let kept = kept.expect("read");
        assert_eq!(Formula::read(&kept).map(|read| read.stored()), Ok(kept));
    }

    assert_eq!(worth("[1; 2] m/s * 3 s"), "[3, 6] m");
    assert_eq!(
        worth("[36; 72] km/h + 0 m/s"),
        worth("[36 km/h; 72 km/h] + 0 m/s")
    );
    assert_eq!(worth("[10; 20] % * 50"), "[5, 10]");
    assert_eq!(worth("[10; 20] %"), worth("[10 %; 20 %]"));
    assert_eq!(worth("[20; 25] °C"), worth("[20 °C; 25 °C]"));
    assert_eq!(
        back("[1; 2] N foo"),
        back("2 N foo").replacen("2 N", "[1, 2] N", 1)
    );
}

// 9.81 m/s^2 was 9.81 times the mass drawn along the axis m, over a letter s
#[test]
fn a_unit_over_another_stays_one_beside_a_letter_drawn() {
    for (text, read) in [
        (
            "plot3d(9.81 m/s^2 * m * h; m = 0 kg..2 kg; h = 0 m..3 m)",
            "plot3d(9.81 m per s² * m * h, m = 0 kg..2 kg, h = 0 m..3 m)",
        ),
        (
            "plot(0.5 kg * (3 m/s)^2 * m; m = 0..2)",
            "plot(0.5 kg * (3 m per s)^2 * m, m = 0..2)",
        ),
        (
            "plot3d(3 m per s * m; m = 0..2; y = 0..1)",
            "plot3d(3 m per s * m, m = 0..2, y = 0..1)",
        ),
        // Alone the letter wins, as one of the page multiplied does; so does one right after its number
        ("plot(5 m; m = 0..2)", "plot(5 * m, m = 0..2)"),
        ("plot(5m/s; m = 0..2)", "plot(5 * m / s, m = 0..2)"),
        // Over a letter drawn too, or a line of the page, it is a division
        (
            "plot3d(3 m/s; m = 0..2; s = 1..2)",
            "plot3d(3 * m / s, m = 0..2, s = 1..2)",
        ),
        ("plot(3 m/A; m = 0..2)", "plot(3 * m / A, m = 0..2)"),
        // The algebra calculates with letters, not units
        ("derive(5 m/s; m)", "derive(5 * m / s, m)"),
        ("plot(3 m^2; m = 0..2)", "plot(3 * m^2, m = 0..2)"),
        ("plot(3 m^-2; m = 1..2)", "plot(3 * m^-2, m = 1..2)"),
    ] {
        assert_eq!(back(text), read, "{text}");
        assert_eq!(back(read), read, "{read}");
        let kept = bind_typed(text, &names(), &here(), false).map(|read| read.stored());
        let kept = kept.expect("read");
        assert_eq!(Formula::read(&kept).map(|read| read.stored()), Ok(kept));
    }
}

#[test]
fn a_piece_stands_for_its_line() {
    let twelve = piece(16, "12");
    let stored = |text: &str| {
        bind_typed(text, &names(), &here(), true)
            .unwrap_or_else(|fault| panic!("{}", fault.plain()))
            .stored()
    };

    assert_eq!(stored(&format!("{twelve} * 3")), "{16} * 3");
    assert_eq!(stored(&format!("2{twelve}{twelve}")), "2 * {16} * {16}");
    assert_eq!(stored(&format!("max({twelve};A)")), "max({16}, {4})");
    assert_eq!(stored(&piece(4_000_000_001, "Width")), "{4000000001}");
    // Cut in two by what edits it, it is an error and never another line
    assert!(bind_typed(&twelve[..9], &names(), &here(), true).is_err());
    // Nobody named it so: not proposed for a slip
    assert_eq!(
        bind_typed("Block 2", &names(), &here(), true)
            .expect_err("none")
            .near(),
        None
    );
}

#[test]
fn a_section_or_a_frame_stands_for_its_values() {
    let bound =
        |text: &str| bind_typed(text, &names(), &here(), true).map_err(|fault| fault.plain());
    let formula = bound("sum(fixed costs) + max(Arm.Tube; 2)").expect("read");
    assert_eq!(formula.stored(), "sum({f7}) + max({s8}, 2)");
    assert_eq!(
        Formula::read(&formula.stored()).expect("stored").stored(),
        formula.stored()
    );
    assert_eq!(
        formula
            .expand(&|group| if group.frame {
                vec![Node::Ref(Ref::Id(4)), Node::Ref(Ref::Id(5))]
            } else {
                vec![]
            })
            .stored(),
        "sum({4}, {5}) + max(2)"
    );
    assert_eq!(
        bound("sum(Tube)")
            .expect("read")
            .expand(&|_| Vec::new())
            .stored(),
        "-0"
    );
}

#[test]
fn a_formula_is_shown_as_it_is_typed() {
    let names = names();
    let formula = bind_typed("MAX(A;2,5;3)*12 kN/m", &names, &here(), true).expect("read");
    let shown = formula.written(&Spelling {
        line: &|id| names.spell(id, &here()).unwrap_or_default(),
        group: &|group| names.spell_group(group, &here()).unwrap_or_default(),
        typed: true,
    });
    assert_eq!(shown, "max(A; 2; 5; 3) * 12 kN/m");
}

#[test]
fn surprises_are_said() {
    let said =
        |text: &str| typed::surprise(&bind_typed(text, &names(), &here(), false).expect("read"));

    assert_eq!(
        said("2 * sin(90)").as_deref(),
        Some("sin reads radians. For degrees: sin(90°)")
    );
    assert_eq!(
        said("100 + 10%").as_deref(),
        Some("10 % alone is 0.1. To add 10 %: * (1 + 10 %)")
    );

    for quiet in ["sin(90°)", "sin(1)", "sin(n)", "100 * 10%", "A + n"] {
        assert_eq!(said(quiet), None, "{quiet}");
    }
}

#[test]
fn a_formula_that_stops_too_soon_is_unfinished() {
    for (text, unfinished) in [
        ("2 *", true),
        ("max(1;", true),
        ("2 + (3 -", true),
        ("|n", true),
        ("'gap", true),
        ("2 * )", false),
        ("2 $ 3", false),
    ] {
        let fault = bind_typed(text, &names(), &here(), false).expect_err(text);
        assert_eq!(fault.unfinished(), unfinished, "{text}: {fault:?}");
    }
}

// What cannot be a value and its range is not read again at each level
#[test]
fn a_deep_formula_is_read_at_once() {
    for (open, close) in [
        ("sum(", "; 1..2; 3)"),
        ("sum(", "; k = 1..2)"),
        ("int(", "; x = 1..2)"),
        ("plot(", "; x = 1..2; y = 1..2)"),
        ("solve(", " = 2; x)"),
        ("[", "; k = 1..2]"),
        ("(", " -> 2)"),
        ("max(2; ", ")"),
        ("2 A f'(", ")"),
    ] {
        let text = format!("{}1{}", open.repeat(40), close.repeat(40));
        let start = std::time::Instant::now();
        let _ = bind_typed(&text, &names(), &here(), true);
        assert!(start.elapsed().as_secs() < 2, "{text}");
    }
}

#[test]
fn a_test_is_told_by_its_text() {
    for (text, test) in [
        ("pli < L/100", true),
        ("ET(a<1; b<2)", true),
        ("2 x", false),
        ("isprime(n), n = 0..40", true),
        ("2 *", false),
    ] {
        assert_eq!(typed::is_test(text), test, "{text}");
    }
}

#[test]
fn a_new_line_typed_stays_where_it_is() {
    let names = names();
    let written = |text: &str| {
        let formula = bind_typed(text, &names, &here(), false).expect("read");
        let again = applied_formulas::Formula::read(&formula.stored()).expect("stored");
        assert_eq!(again.breaks, formula.breaks, "{text}");
        formula.write(&|id| names.spell(id, &here()).unwrap_or_default())
    };
    assert_eq!(written("(1 + 2)\n+ 3"), "1 + 2\n+ 3");
    assert_eq!(
        written("max(1;2) +\n 2x² \n- 4"),
        "max(1, 2)\n+ 2 * x^2\n- 4"
    );
    assert_eq!(written("\n1 + 2\n"), "1 + 2");
}

#[test]
fn the_letters_nobody_made_are_told() {
    let names = names();
    let unknown = |text: &str| {
        applied_formulas::unknown(
            &bind_typed(text, &names, &here(), false).expect("read"),
            &names,
            &here(),
        )
    };
    // n, A, R_h and S are there; K has not been made, nor have the two others
    assert_eq!(
        unknown("1/n K R_h^(2/3) S^(1/2) + K T_0 + pi + Speed"),
        ["K", "T_0", "Speed"]
    );
    assert_eq!(unknown("sum(2k; k = 1..Z)"), ["Z"]);
    // A slip is not a new letter, nor is a name two lines have
    assert!(unknown("Cabel * K").is_empty());
    assert!(unknown("A + S").is_empty());
}

// The names of the lists and functions tests: f is a function, k a number
fn function_names() -> Names {
    let line = |id: i64, name: &str| Entry {
        id,
        name: name.to_owned(),
        page: "Here".to_owned(),
        section: None,
    };

    Names::new(vec![
        line(1, "f"),
        line(2, "k"),
        line(3, "x"),
        line(4, "Times"),
        line(5, "gap-f"),
        line(6, "A"),
    ])
    .with_functions(HashSet::from([1]))
}

fn typed_back(text: &str) -> String {
    let names = function_names();

    match bind_typed(text, &names, &here(), false) {
        Ok(formula) => applied_formulas::show(&formula, &names, &here()),
        Err(fault) => format!("! {}", fault.plain()),
    }
}

#[test]
fn lists_and_functions_are_typed() {
    for (typed, read) in [
        // A bracket right after a function calls it; after a number, it multiplies, as before
        ("f(2)", "f(2)"),
        ("k(2 + 1)", "k * (2 + 1)"),
        ("f'(2)", "f'(2)"),
        ("f''(k)", "f''(k)"),
        // The text between two primes is no quoted name, and a quoted name still is one beside them
        ("f'(x) + f'(x)", "f'(x) + f'(x)"),
        ("f'(k) f''(k) - 'Times'", "f'(k) * f''(k) - Times"),
        ("'gap-f'′(2) + f'(x)", "'gap-f'′(2) + f'(x)"),
        ("2 k'(x) + f'(x)", "2 * k'(x) + f'(x)"),
        ("2 A'(x)", "2 * A'(x)"),
        ("2 A'(x) + f'(x)", "2 * A'(x) + f'(x)"),
        ("1/f'(x) + k/f'(x)", "1 / f'(x) + k / f'(x)"),
        // A comma in a list separates, as in a function's brackets
        ("[1,5; 2]", "[1, 5, 2]"),
        ("[1.5; 2] m", "[1.5, 2] m"),
        ("[k^2; k = 1..10]", "[k^2, k = 1..10]"),
        ("0..1 step 0.1", "0..1 step 0.1"),
        ("Times[1]", "Times[1]"),
        ("Times[2..4]", "Times[2..4]"),
        ("2 Times", "2 * Times"),
        ("mean(Times)", "average(Times)"),
        ("weighted mean(Times; Times)", "weighted mean(Times, Times)"),
        ("x -> x^2 + k", "x -> x^2 + k"),
        ("(a; b) -> a b", "(a, b) -> a * b"),
        ("t → 2t", "t -> 2 * t"),
    ] {
        assert_eq!(typed_back(typed), read, "{typed}");
    }
}

#[test]
fn a_function_letter_is_its_own_and_never_a_line_to_make() {
    let names = function_names();
    let formula = bind_typed("x -> x * k + y", &names, &here(), false).expect("read");

    // x is the function's, k a line, y a letter nobody has made yet
    assert_eq!(formula.reads(), [2]);
    assert_eq!(applied_formulas::unknown(&formula, &names, &here()), ["y"]);
}
