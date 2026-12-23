// The lines together (docs/specs/formulas.md, items 1 to 5 and 39 to 42): names read by their place,
// formulas kept by ids, the order of the calculation, loops, faults waited for and lines deleted.

mod common;

use applied_formulas::{Line, Quantity, Sheet};
use common::Book;

#[test]
fn a_formula_reads_its_lines_by_name_and_is_stored_by_ids() {
    let mut book = Book::new();
    let circuits = book.value("Factory", "Circuits", "180", "/min");
    let cables = book.formula("Factory", "Cables", "Circuits * 3");
    book.run();

    assert_eq!(book.shown(cables), "540 /min");
    assert_eq!(book.stored, vec![(cables, format!("{{{circuits}}} * 3"))]);
    assert_eq!(book.show(cables), "Circuits * 3");
}

#[test]
fn names_may_have_spaces_and_signs_between_quotes() {
    let mut book = Book::new();
    book.value("Factory", "Cable machines", "3", "");
    book.value("Factory", "Cables 2", "4", "");
    book.value("Design", "gap-small", "8", "px");
    let machines = book.formula("Factory", "Twice", "Cable machines * 2 + Cables 2");
    let gap = book.formula("Design", "Gap", "'gap-small' * 2");
    book.run();

    assert_eq!(book.shown(machines), "10");
    assert_eq!(book.shown(gap), "16 px");
    assert_eq!(book.show(machines), "Cable machines * 2 + Cables 2");
    assert_eq!(book.show(gap), "'gap-small' * 2");
}

#[test]
fn a_name_is_read_by_its_place_and_the_nearest_wins() {
    let mut book = Book::new();
    book.value("Arm", "L", "220", "mm");
    book.value("Frame", "L", "500", "mm");
    book.value_in("Drone", "Tube", "L", "1");
    book.value_in("Drone", "Load", "L", "2");
    let own = book.formula("Frame", "Own", "L");
    let other = book.formula("Frame", "Other", "Arm.L");
    let section = book.formula_in("Drone", "Tube", "Near", "L");
    let named = book.formula("Drone", "Named", "Load.L");
    let both = book.formula("Frame", "Both", "Drone.Tube.L");
    let unclear = book.formula("Elsewhere", "Unclear", "L");
    book.run();

    assert_eq!(book.shown(own), "500 mm");
    assert_eq!(book.shown(other), "220 mm");
    assert_eq!(book.shown(section), "1");
    assert_eq!(book.shown(named), "2");
    assert_eq!(book.shown(both), "1");
    assert_eq!(
        book.shown(unclear),
        "Several lines are named L: write Arm.L or Frame.L or Tube.L or Load.L"
    );
    assert_eq!(book.show(other), "Arm.L");
    assert_eq!(book.show(both), "Tube.L");
}

#[test]
fn a_line_of_the_page_wins_over_a_constant() {
    let mut book = Book::new();
    book.value("Planet", "g", "3.71", "m/s^2");
    let mars = book.formula("Planet", "Weight", "2 kg * g");
    let earth = book.formula("Earth", "Weight", "2 kg * g");
    book.run();

    assert_eq!(book.shown(mars), "7.42 N");
    assert_eq!(book.shown(earth), "19.61 N");
}

#[test]
fn renaming_breaks_nothing() {
    let mut book = Book::new();
    let circuits = book.value("Factory", "Circuits", "180", "/min");
    let cables = book.formula("Factory", "Cables", "Circuits * 3");
    book.run();
    book.rename(circuits, "Boards");

    assert_eq!(book.show(cables), "Boards * 3");
    assert_eq!(book.shown(cables), "540 /min");
}

#[test]
fn a_name_mistyped_is_told_with_the_one_it_looks_like() {
    let mut book = Book::new();
    book.value("Factory", "Cables", "540", "");
    let typo = book.formula("Factory", "Copper", "Cable / 2");
    let unknown = book.formula("Factory", "Iron", "Steel / 2");
    book.run();

    assert_eq!(book.shown(typo), "Cable is not a name here. Cables?");
    assert_eq!(book.shown(unknown), "Steel is not a name here");
}

#[test]
fn units_that_do_not_match_never_give_a_number() {
    let mut book = Book::new();
    book.value("LED", "Vs", "12", "V");
    book.value("LED", "Vf", "2.1", "V");
    book.value("LED", "If", "20", "mA");
    let wrong = book.formula("LED", "R", "Vs - Vf / If");
    let right = book.formula("LED", "R2", "(Vs - Vf) / If");
    book.run();

    assert_eq!(book.shown(wrong), "V and Ω cannot be subtracted");
    assert_eq!(book.shown(right), "495 Ω");
}

#[test]
fn a_unit_chosen_shows_the_result_in_it() {
    let mut book = Book::new();
    let fc = book.formula("Filter", "fc", "1 / (2 * pi * 10 kΩ * 10 nF)");
    let wrong = book.formula("Filter", "fc2", "1 / (2 * pi * 10 kΩ * 10 nF)");
    book.choose(fc, "Hz");
    book.choose(wrong, "V");
    book.run();

    assert_eq!(book.shown(fc), "1592 Hz");
    assert_eq!(
        book.shown(wrong),
        "The result is in Hz: it cannot be shown in V"
    );
}

#[test]
fn a_number_alone_takes_the_unit_chosen_or_shown() {
    let mut book = Book::new();
    book.value("Box", "Width", "2000", "mm");
    let width = book.formula("Box", "Twice", "Width * 2");
    let small = book.formula("Box", "Small", "Width < 2500");
    let more = book.formula("Box", "More", "Twice + 10");
    let plain = book.formula("Box", "Load", "3 * 4");
    let manning = book.formula("Box", "Q", "(8 m)^(2/3)");
    let after = book.formula("Box", "After", "Q + 1");
    book.choose(width, "cm");
    book.choose(plain, "kg");
    book.choose(manning, "m³/s");
    book.run();

    // 2500 mm, as Width is typed in them; 10 cm, as Twice is shown in them
    assert_eq!(book.shown(small), "True");
    assert_eq!(book.shown(more), "4100 mm");
    assert_eq!(book.shown(plain), "12 kg");
    assert_eq!(book.shown(manning), "4 m³/s");
    assert_eq!(book.shown(after), "5 m³/s");
}

#[test]
fn a_loop_is_named_on_each_of_its_lines() {
    let mut book = Book::new();
    let a = book.formula("Page", "A", "B + 1");
    let b = book.formula("Page", "B", "A + 1");
    let c = book.formula("Page", "C", "A * 2");
    let me = book.formula("Page", "Me", "Me + 1");
    book.run();

    assert_eq!(book.shown(a), "Loop: A, B, A");
    assert_eq!(book.shown(b), "Loop: B, A, B");
    assert_eq!(book.shown(c), "Waits for A");
    assert_eq!(book.shown(me), "Loop: Me, Me");
}

#[test]
fn what_reads_a_fault_waits_for_the_first_one() {
    let mut book = Book::new();
    let x = book.formula("Page", "X", "1 / 0");
    let y = book.formula("Page", "Y", "X + 1");
    let z = book.formula("Page", "Z", "Y + 1");
    book.run();

    assert_eq!(book.shown(x), "Divides by 0");
    assert_eq!(book.shown(y), "Waits for X");
    assert_eq!(book.shown(z), "Waits for X");
}

#[test]
fn a_line_deleted_is_said_and_its_undo_gives_it_back() {
    let mut book = Book::new();
    let cables = book.value("Factory", "Cables", "540", "");
    let copper = book.formula("Factory", "Copper", "Cables / 2");
    let iron = book.formula("Factory", "Iron", "Copper + 1");
    book.run();
    let line = book.line(cables);

    book.sheet.remove(cables);
    book.sheet.calculate();
    assert_eq!(book.shown(copper), "Cables was deleted");
    assert_eq!(book.shown(iron), "Waits for Copper");

    book.sheet.set(line);
    book.sheet.calculate();
    assert_eq!(book.shown(copper), "270");
    assert_eq!(book.shown(iron), "271");
}

#[test]
fn a_change_stops_where_a_result_comes_out_the_same() {
    let mut book = Book::new();
    let a = book.value("Page", "A", "2", "");
    let b = book.formula("Page", "B", "A > 1");
    let c = book.formula("Page", "C", "if(B, 10, 20)");
    let first = book.run();
    assert_eq!(first.len(), 3);

    book.sheet
        .set(Line::value(a, Quantity::read("3", "").expect("a number")));
    assert_eq!(book.sheet.calculate(), vec![a]);
    assert_eq!(book.shown(b), "True");
    assert_eq!(book.shown(c), "10");

    book.sheet
        .set(Line::value(a, Quantity::read("0,5", "").expect("a number")));
    assert_eq!(book.sheet.calculate(), vec![a, b, c]);
    assert_eq!(book.shown(c), "20");
}

#[test]
fn a_trial_changes_nothing() {
    let mut book = Book::new();
    let a = book.value("Page", "A", "2", "");
    let b = book.formula("Page", "B", "A * 10");
    book.run();

    let trial = book.sheet.trial(vec![Line::value(
        a,
        Quantity::read("5", "").expect("a number"),
    )]);
    assert_eq!(trial.len(), 2);
    assert_eq!(trial[1].0, b);
    assert_eq!(book.shown(b), "20");
}

#[test]
fn a_long_chain_is_calculated_in_order() {
    let mut book = Book::new();
    book.value("Page", "L0", "1", "");

    for at in 1..=20_000 {
        book.formula("Page", &format!("L{at}"), &format!("L{} + 1", at - 1));
    }

    book.run();
    assert_eq!(book.shown(20_001), "20001");
}

#[test]
fn a_field_takes_a_comma_or_a_point() {
    assert_eq!(Quantity::read("1,5", "kΩ").expect("a value").value, 1_500.0);
    assert_eq!(Quantity::read("2.5", "").expect("a value").value, 2.5);
    assert!(Quantity::read("two", "").is_err());
    assert_eq!(
        Quantity::read("1", "parsec").map_err(|fault| fault.plain()),
        Err("parsec is not a unit".to_owned())
    );
}

// A project read again after a write goes on from the one before: whatever was changed, added or deleted, every
// outcome is the one a sheet of its own would give
#[test]
fn a_sheet_goes_on_from_the_one_before() {
    let sheet = |lines: &[Line]| {
        let mut sheet = Sheet::new();
        lines.iter().cloned().for_each(|line| sheet.set(line));
        sheet
    };
    let base = vec![
        Line::formula(1, "2"),
        Line::formula(2, "{1} * 3"),
        Line::formula(3, "{2} + {4}"),
        Line::formula(4, "5"),
        Line::formula(5, "{6} + 1"),
        Line::formula(6, "{5} + 1"),
        Line::formula(7, "plot({1} * sin(x), x = 0..10)"),
    ];
    let mut before = sheet(&base);
    before.calculate();
    let with = |id: i64, stored: &str| {
        let mut lines = base.clone();
        lines.retain(|line| line.id != id);
        lines.push(Line::formula(id, stored));
        lines
    };
    let without = |id: i64| base.iter().filter(|line| line.id != id).cloned().collect();
    let after: Vec<Vec<Line>> = vec![
        base.clone(),
        with(1, "7"),
        with(4, "{1}"),
        with(6, "1"),
        with(8, "{3} * 2"),
        without(1),
        without(4),
        without(5),
    ];

    for lines in after {
        let mut alone = sheet(&lines);
        alone.calculate();
        let mut resumed = sheet(&lines);
        resumed.resume(&before);
        resumed.calculate();

        for line in &lines {
            assert_eq!(
                resumed.outcome(line.id),
                alone.outcome(line.id),
                "{}",
                line.id
            );
        }
    }

    // Nothing changed, nothing is calculated; a plot zoomed is, and alone
    let mut same = sheet(&base);
    same.resume(&before);
    assert!(same.calculate().is_empty());
    assert_eq!(same.calculated(), 0);
    let mut zoomed = sheet(&base);
    zoomed.set_view(
        7,
        applied_formulas::plot::Sight::new(&[Some(1.0), Some(2.0), Some(0.0), Some(1.0)]),
    );
    zoomed.resume(&before);
    assert_eq!(zoomed.calculate(), [7]);
    assert_eq!(zoomed.calculated(), 1);

    // What came out the same was calculated all the same: the count is of the work, not of what it changed
    let mut written = sheet(&with(1, "1 + 1"));
    written.resume(&before);
    assert_eq!(written.calculate(), [1]);
    assert_eq!(written.calculated(), 3);
}
