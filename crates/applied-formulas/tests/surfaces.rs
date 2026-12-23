// The surfaces of plot3d, from the formula typed (docs/specs/plots-and-algebra.md, items 8, 11, 15c, 40 and 41), held
// to what is known of them apart from the engine: heights and slopes worked out by hand, a torus's own equation, the
// places where a function stops or breaks, the units of each axis and the refusals in words.

use std::f64::consts::PI;

use applied_formulas::plot::{Sight, View};
use applied_formulas::surface::{Form, Part, Surfaces};
use applied_formulas::{Entry, Formula, Line, Names, Place, Sheet, Value, bind_typed};

// A page's lines, then the formula of a block, as a person types them
fn outcome(lines: &[(&str, &str)], formula: &str, sight: Option<Sight>) -> Result<Value, String> {
    let here = Place {
        page: "Page".into(),
        section: None,
    };
    let entries = lines.iter().zip(1..).map(|((name, _), id)| Entry {
        id,
        name: (*name).to_owned(),
        page: "Page".into(),
        section: None,
    });
    let names = Names::new(entries.collect());
    let mut sheet = Sheet::new();
    let id = lines.len() as i64 + 1;

    for (text, own) in lines
        .iter()
        .map(|(_, text)| *text)
        .chain([formula])
        .zip(1..)
    {
        let line = match bind_typed(text, &names, &here, true) {
            Ok(formula) => Line::formula(own, &formula.stored()),
            Err(fault) => return Err(fault.words(&|_| String::new())),
        };
        sheet.set(line);
    }

    sheet.set_view(id, sight);
    sheet.calculate();

    match sheet.outcome(id) {
        Some(Ok(value)) => Ok(value.clone()),
        Some(Err(fault)) => Err(fault.words(&|_| String::new())),
        None => Err("nothing".into()),
    }
}

fn drawn(formula: &str) -> Surfaces {
    seen(formula, None)
}

fn seen(formula: &str, sight: Option<Sight>) -> Surfaces {
    match outcome(&[], formula, sight) {
        Ok(Value::Surfaces(surfaces)) => *surfaces,
        other => panic!("{formula}: {other:?}"),
    }
}

fn refused(formula: &str) -> String {
    match outcome(&[], formula, None) {
        Err(why) => why,
        Ok(value) => panic!("{formula}: {value:?}"),
    }
}

// Each node with a value: its place in the axes' numbers, and which way it faces
fn places(all: &Surfaces, part: usize) -> Vec<([f64; 3], [f64; 3])> {
    all.parts[part]
        .nodes
        .iter()
        .flatten()
        .map(|node| {
            let at = [0, 1, 2].map(|axis| {
                let own = &all.axes[axis];
                own.from + node.spot[axis] * (own.to - own.from)
            });
            (at, node.faces)
        })
        .collect()
}

fn near(a: [f64; 3], b: [f64; 3], by: f64) -> bool {
    a.iter().zip(b).all(|(a, b)| (a - b).abs() < by)
}

fn one(way: [f64; 3]) -> [f64; 3] {
    let long = way.iter().map(|side| side * side).sum::<f64>().sqrt();
    way.map(|side| side / long)
}

fn ends(all: &Surfaces) -> [(f64, f64); 3] {
    [0, 1, 2].map(|axis| (all.axes[axis].from, all.axes[axis].to))
}

#[test]
fn a_wave_has_its_heights_and_its_slopes() {
    let all = drawn("plot3d(sin(x) cos(y), x = -pi..pi, y = -pi..pi)");
    assert_eq!(ends(&all), [(-PI, PI), (-PI, PI), (-1.0, 1.0)]);
    assert_eq!(all.letters, ["x", "y", "z"]);
    let part = &all.parts[0];
    assert_eq!((part.form, part.cuts.len()), (Form::Heights, 0));
    assert_eq!(part.nodes.len(), part.side * part.side);

    for ([x, y, z], faces) in places(&all, 0) {
        assert!((z - x.sin() * y.cos()).abs() < 1e-12);
        // Drawn in a box of 2 by 2 by 1: a step of x is 1/π long, one of z a half
        let way = one([
            -x.cos() * y.cos() * PI / 2.0,
            x.sin() * y.sin() * PI / 2.0,
            1.0,
        ]);
        assert!(near(faces, way, 1e-4), "{x} {y}: {faces:?} {way:?}");
    }
}

#[test]
fn a_plane_faces_one_way_and_a_level_one_stands_in_the_middle() {
    let all = drawn("plot3d(x + 2y, x = 0..1, y = 0..1)");
    assert_eq!(ends(&all)[2], (0.0, 3.0));

    for ([x, y, z], faces) in places(&all, 0) {
        assert!((z - x - 2.0 * y).abs() < 1e-12);
        assert!(near(faces, one([-1.0 / 6.0, -1.0 / 3.0, 1.0]), 1e-6));
    }

    let level = drawn("plot3d(3)");
    assert!(places(&level, 0).iter().all(|(at, _)| at[2] == 3.0));
    let (low, high) = ends(&level)[2];
    assert!((f64::midpoint(low, high) - 3.0).abs() < 1.0 && low < 3.0 && high > 3.0);
}

#[test]
fn a_torus_is_on_its_own_equation_and_faces_out() {
    let all =
        drawn("plot3d(((2 + cos(v)) cos(u), (2 + cos(v)) sin(u), sin(v)), u = 0..2pi, v = 0..2pi)");
    assert!(all.equal);
    assert_eq!(ends(&all), [(-3.0, 3.0), (-3.0, 3.0), (-1.0, 1.0)]);
    let part = &all.parts[0];
    assert_eq!((part.form, part.joined), (Form::Placed, [true, true]));
    // Twelve parts around, six across
    assert!(near(
        [part.net[0].1, part.net[1].1, 0.0],
        [1.0 / 12.0, 1.0 / 6.0, 0.0],
        1e-12
    ));

    for ([x, y, z], faces) in places(&all, 0) {
        let far = x.hypot(y);
        assert!(((far - 2.0).powi(2) + z * z - 1.0).abs() < 1e-9);
        // From the circle in the middle of the tube
        let way = [x - 2.0 * x / far, y - 2.0 * y / far, z];
        assert!(near(faces, way, 1e-4), "{faces:?} {way:?}");
    }
}

#[test]
fn a_sphere_faces_out_even_at_its_poles() {
    let all = drawn("plot3d((sin(v) cos(u), sin(v) sin(u), cos(v)), u = 0..2pi, v = 0..pi)");
    assert_eq!(ends(&all), [(-1.0, 1.0); 3]);
    assert_eq!(all.parts[0].joined, [true, true]);

    for (at, faces) in places(&all, 0) {
        assert!(near(at, faces, 1e-2), "{at:?} {faces:?}");
    }
}

#[test]
fn a_tube_is_open_at_its_ends_and_a_sheet_faces_up() {
    let tube = drawn("plot3d((cos(u), sin(u), v), u = 0..2pi, v = 0..3)");
    assert_eq!(tube.parts[0].joined, [true, false]);
    assert!(
        places(&tube, 0)
            .iter()
            .all(|(at, faces)| near(*faces, [at[0], at[1], 0.0], 1e-4))
    );
    // Its letters the other way round, it still faces up
    let sheet = drawn("plot3d((v, u, u + v), u = 0..1, v = 0..1)");
    assert!(places(&sheet, 0).iter().all(|(_, faces)| faces[2] > 0.0));
}

// The places along the first letter where a surface is cut, in the axis's numbers
fn stops(all: &Surfaces, part: &Part) -> Vec<(f64, f64)> {
    let last = part.side - 1;
    let [(x0, x1), (y0, y1), _] = ends(all);
    part.cuts
        .iter()
        .filter(|cut| cut.edge < part.side * last)
        .map(|cut| {
            let (column, row) = (cut.edge % last, cut.edge / last);
            (
                x0 + (x1 - x0) * (column as f64 + cut.at) / last as f64,
                y0 + (y1 - y0) * row as f64 / last as f64,
            )
        })
        .collect()
}

#[test]
fn a_dome_stops_on_its_circle() {
    let all = drawn("plot3d(sqrt(4 - x^2 - y^2), x = -3..3, y = -3..3)");
    let part = &all.parts[0];
    assert!(part.nodes.iter().any(Option::is_none));
    let stops = stops(&all, part);
    assert!(stops.len() > 20);

    for (x, y) in stops {
        assert!((x.hypot(y) - 2.0).abs() < 1e-5, "{x} {y}");
    }

    for cut in &part.cuts {
        // One side alone, on the floor
        let end = cut.ends[0].or(cut.ends[1]).unwrap();
        assert!(cut.ends.contains(&None) && end[2].abs() < 1e-2);
    }
}

#[test]
fn a_pole_and_a_step_are_never_bridged() {
    let all = drawn("plot3d(1/x, x = -5..5, y = -5..5)");
    let part = &all.parts[0];
    // One stands on the pole itself: cut on both sides of it, all along
    assert_eq!(part.cuts.len(), 2 * part.side);
    assert!(stops(&all, part).iter().all(|(x, _)| x.abs() < 1e-5));
    let (low, high) = ends(&all)[2];
    assert!(low > -12.0 && high < 12.0, "{low} {high}");

    // Between two nodes: each side keeps its end
    let all = drawn("plot3d(1/(x - 0.1), x = -5..5, y = -5..5)");
    let part = &all.parts[0];
    assert_eq!(part.cuts.len(), part.side);
    assert!(
        stops(&all, part)
            .iter()
            .all(|(x, _)| (x - 0.1).abs() < 1e-5)
    );
    assert!(
        part.cuts
            .iter()
            .all(|cut| cut.ends[0].unwrap()[2] < 0.0 && cut.ends[1].unwrap()[2] > 1.0)
    );

    let all = drawn("plot3d(floor(x), x = -1.5..1.7, y = 0..1)");
    let part = &all.parts[0];
    assert_eq!(part.cuts.len(), 3 * part.side);
    assert!(
        stops(&all, part)
            .iter()
            .all(|(x, _)| (x - x.round()).abs() < 1e-5)
    );
    // A slope is no break, however steep
    assert!(
        drawn("plot3d(atan(40x), x = -5..5, y = -5..5)").parts[0]
            .cuts
            .is_empty()
    );
}

#[test]
fn each_axis_has_its_unit() {
    let all = drawn("plot3d(U^2/R, U = 0..12 V, R = 2..10 ohm)");
    assert_eq!(all.letters, ["U", "R", "z"]);
    let units: Vec<&str> = all.axes.iter().map(|axis| axis.unit.as_str()).collect();
    assert_eq!(units, ["V", "Ω", "W"]);
    assert_eq!(ends(&all), [(0.0, 12.0), (2.0, 10.0), (0.0, 80.0)]);
    let (at, _) = places(&all, 0)[0];
    assert!(near(at, [0.0, 2.0, 0.0], 1e-12));

    // A name alone, its letters its own
    let lines = [("f", "(U, R) -> U^2/R")];
    let Ok(Value::Surfaces(all)) = outcome(&lines, "plot3d(f, U = 0..12 V, R = 2..10 ohm)", None)
    else {
        panic!("a named function");
    };
    assert_eq!(all.axes[2].unit, "W");
}

// The energy of a mass m lifted by h: the m of 9.81 m/s^2 is the metre
#[test]
fn a_letter_named_like_a_unit_leaves_it_to_the_numbers() {
    let all = drawn("plot3d(9.81 m/s^2 * m * h; m = 0 kg..2 kg; h = 0 m..3 m)");
    assert_eq!(all.axes[2].unit, "J");
    let highest = places(&all, 0)
        .iter()
        .map(|(at, _)| at[2])
        .fold(0.0, f64::max);
    assert!((highest - 9.81 * 6.0).abs() < 1e-6, "{highest}");
}

#[test]
fn several_surfaces_share_the_box() {
    let all = drawn("plot3d(sin(x) cos(y), (x + y)/7, x = -pi..pi, y = -pi..pi)");
    assert_eq!((all.parts.len(), all.sources.len()), (2, 2));
    assert_eq!(all.parts[0].side, all.parts[1].side);
    assert_eq!(ends(&all)[2], (-1.0, 1.0));
    // One placed by two letters gives its scale to all: a plane through a ring
    let all =
        drawn("plot3d((cos(u), sin(u), v), x/2, u = 0..2pi, v = -1..1, x = -1..1, y = -1..1)");
    assert!(all.equal);
    assert!(
        places(&all, 1)
            .iter()
            .all(|([x, _, z], _)| (z - x / 2.0).abs() < 1e-9)
    );
}

#[test]
fn it_fits_in_the_text_of_a_block() {
    for formula in [
        "plot3d(sin(x) cos(y))",
        "plot3d(sqrt(4 - x^2 - y^2), sqrt(9 - x^2 - y^2), x, y)",
        "plot3d((cos(u), sin(u), v), (u, v, tan(u)))",
        "plot3d(floor(x) + floor(y), x = 0..9, y = 0..9)",
    ] {
        let all = drawn(formula);
        let signs: usize = all
            .parts
            .iter()
            .map(|part| match part.form {
                Form::Heights => 2 * part.nodes.len() + 4 * part.cuts.len(),
                Form::Placed => 4 * part.nodes.len() + 8 * part.cuts.len(),
            })
            .sum();
        assert!(signs <= 4_600, "{formula}: {signs}");
        assert!(all.parts[0].side >= 13);
    }

    assert!(refused("plot3d(sign(sin(40x) sin(40y)), x = 0..99, y = 0..99)").contains("breaks"));
}

#[test]
fn what_it_was_left_at_is_kept() {
    let view = View::new([-1.0, 1.0, 2.0, 4.0]).unwrap();
    let all = seen(
        "plot3d(x y, x = -5..5, y = -5..5)",
        Some(Sight {
            view: Some(view),
            turn: Some((1.0, 0.25)),
        }),
    );
    assert_eq!(ends(&all), [(-1.0, 1.0), (2.0, 4.0), (-4.0, 4.0)]);
    assert_eq!((all.view, all.turn), (view, Some((1.0, 0.25))));

    // Only turned, its range stays the formula's
    let all = seen(
        "plot3d(x y, x = -5..5, y = -5..5)",
        Some(Sight {
            view: None,
            turn: Some((1.0, 0.25)),
        }),
    );
    assert_eq!(ends(&all)[0], (-5.0, 5.0));

    // A part of a ball: its grid goes to that part
    let ball = "plot3d((sin(v) cos(u), sin(v) sin(u), cos(v)), u = 0..2pi, v = 0..pi)";
    let all = seen(
        ball,
        Some(Sight {
            view: View::new([0.5, 0.9, 0.1, 0.5]),
            turn: None,
        }),
    );
    assert_eq!(ends(&all)[0], (0.5, 0.9));
    let within = |all: &Surfaces| {
        places(all, 0)
            .iter()
            .filter(|(at, _)| (0.5..=0.9).contains(&at[0]) && (0.1..=0.5).contains(&at[1]))
            .count()
    };
    assert!(within(&all) > 60, "{}", within(&all));
    assert!(
        places(&all, 0)
            .iter()
            .filter(|(at, _)| (0.5..=0.9).contains(&at[0]) && (0.1..=0.5).contains(&at[1]))
            .all(|([x, y, z], _)| (x * x + y * y + z * z - 1.0).abs() < 1e-9)
    );
}

#[test]
fn a_sight_is_read_as_it_is_written() {
    let some = |ends: &[f64]| ends.iter().copied().map(Some).collect::<Vec<_>>();
    let flat = some(&[0.0, 1.0, 2.0, 3.0]);
    assert_eq!(Sight::new(&flat).unwrap().ends(), flat);
    let turned = [vec![None; 4], some(&[7.0, 0.5])].concat();
    assert_eq!(Sight::new(&turned).unwrap().ends(), turned);
    assert!(Sight::new(&some(&[0.0, 1.0, 2.0, 3.0, 1.0, 1.0])).is_some());
    assert!(Sight::new(&[None; 4]).is_none());
    // From below, or turned round
    assert!(Sight::new(&some(&[0.0, 1.0, 2.0, 3.0, 1.0, -0.5])).is_none());
    assert!(Sight::new(&some(&[1.0, 0.0, 2.0, 3.0])).is_none());
    assert!(Sight::new(&some(&[1.0, 2.0])).is_none());
}

fn says(formula: &str, words: &str) {
    let why = refused(formula);
    assert!(why.contains(words), "{formula}: {why}");
}

#[test]
fn what_cannot_be_drawn_is_said_in_words() {
    says(
        "plot3d(x * 1 m, y * 1 s, x = 0..1, y = 0..1)",
        "drawn together",
    );
    says(
        "plot3d((u * 1 m, v * 1 m, u * 1 s), u = 0..1, v = 0..1)",
        "drawn together",
    );
    says("plot3d(x + 1 m, x = 0..1 s, y = 0..1)", "cannot be added");
    says("plot3d(x, y, x + y, x - y, 2x)", "four surfaces");
    says("plot3d(x^2 + y^2 = 4)", "not an equation");
    says("plot3d(x y, x = 0..1)", "range for each");
    says("plot3d((u, v), u = 0..1, v = 0..1)", "three functions");
    says("plot3d(x y, x = 1..0, y = 0..1)", "smaller to the larger");
    says("plot3d(sin)", "sin");
    assert!(outcome(&[("f", "x -> x^2")], "plot3d(f)", None).is_err());
    assert!(!refused("plot3d(sqrt(-1 - x^2 - y^2))").is_empty());
    says("plot3d(x y) + 1", "plot is not a number");
}

#[test]
fn it_is_written_as_it_was_typed() {
    for formula in [
        "plot3d(sin(x) * cos(y), x = -π..π, y = -π..π)",
        "plot3d(x * y)",
        "plot3d((cos(u), sin(u), v), u = 0..2 * π, v = 0..3)",
        "plot3d(x * y, (u, v, u * v), x = 0..1, y = 0..2, u = 0..1, v = 0..2)",
    ] {
        let read = Formula::read(formula).unwrap();
        assert!(read.is_plot());
        let once = read.stored();
        assert_eq!(Formula::read(&once).unwrap().stored(), once, "{formula}");
    }

    assert!(Formula::may_plot("plot3d(x)"));
    // z = f(x, y) is its height
    let named = drawn("plot3d(z = x + y, x = 0..1, y = 0..1)");
    assert_eq!(ends(&named)[2], (0.0, 2.0));
}
