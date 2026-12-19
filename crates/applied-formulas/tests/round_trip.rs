// A thousand formulas made at random, written and read again the same (docs/specs/formulas.md, Tests):
// the writer puts no more brackets than needed, and never one too few.

use applied_formulas::Formula;
use applied_formulas::parse::{Cmp, Func, Node, Op, Range, Ref};
use applied_formulas::unit::Held;
use applied_formulas::{Entry, Names, Place, bind, bind_typed};

// A small generator of its own, so that a failure is played again the same
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % sides as u64) as usize
    }
}

fn unit(text: &str) -> Held {
    match Formula::read(&format!("1 {text}")).map(|formula| formula.root) {
        Ok(Node::Number {
            unit: Some(unit), ..
        }) => unit,
        other => panic!("{text} should be a unit, not {other:?}"),
    }
}

fn node(dice: &mut Dice, depth: usize, units: &[Held]) -> Node {
    const VALUES: [f64; 7] = [0.5, 2.0, 3.0, 10.0, 1e-7, 1.5e20, 42.125];
    const NAMES: [&[&str]; 6] = [
        &["x"],
        &["Cable machines"],
        &["Arm", "L"],
        &["gap-small"],
        &["Cables 2"],
        &["k"],
    ];

    if depth == 0 || dice.roll(4) == 0 {
        return match dice.roll(3) {
            0 => Node::Number {
                value: VALUES[dice.roll(VALUES.len())],
                unit: (dice.roll(2) == 0).then(|| units[dice.roll(units.len())].clone()),
                percent: false,
            },
            1 => Node::Number {
                value: VALUES[dice.roll(VALUES.len())],
                unit: None,
                percent: dice.roll(4) == 0,
            },
            _ => Node::Ref(Ref::Name(
                NAMES[dice.roll(NAMES.len())]
                    .iter()
                    .map(|part| (*part).to_owned())
                    .collect(),
            )),
        };
    }

    let inner = |dice: &mut Dice| Box::new(node(dice, depth - 1, units));

    match dice.roll(8) {
        0 => Node::Neg(inner(dice)),
        1 => Node::Not(inner(dice)),
        2..=4 => {
            const OPS: [Op; 13] = [
                Op::Add,
                Op::Sub,
                Op::Mul,
                Op::Div,
                Op::Pow,
                Op::And,
                Op::Or,
                Op::Cmp(Cmp::Lt),
                Op::Cmp(Cmp::Le),
                Op::Cmp(Cmp::Gt),
                Op::Cmp(Cmp::Ge),
                Op::Cmp(Cmp::Eq),
                Op::Cmp(Cmp::Ne),
            ];
            let op = OPS[dice.roll(OPS.len())];
            Node::Binary(op, inner(dice), inner(dice))
        }
        5 => {
            const FUNCS: [(Func, usize); 10] = [
                (Func::Sqrt, 1),
                (Func::Max, 3),
                (Func::If, 3),
                (Func::Mod, 2),
                (Func::IsPrime, 1),
                (Func::Fact, 1),
                (Func::Sum, 2),
                (Func::Average, 1),
                (Func::IfError, 2),
                (Func::Round, 2),
            ];
            let (func, count) = FUNCS[dice.roll(FUNCS.len())];
            Node::Call(func, (0..count).map(|_| *inner(dice)).collect())
        }
        6 => Node::Sum {
            body: inner(dice),
            range: Box::new(Range {
                name: "k".to_owned(),
                from: *inner(dice),
                to: *inner(dice),
            }),
        },
        _ => *inner(dice),
    }
}

// The lines the random formulas read
fn known() -> (Names, Place) {
    let names = [
        ("x", "Here"),
        ("Cable machines", "Here"),
        ("L", "Arm"),
        ("gap-small", "Here"),
        ("Cables 2", "Here"),
        ("k", "Here"),
        ("n", "Here"),
    ];
    let entries = names
        .iter()
        .zip(1..)
        .map(|((name, page), id)| Entry {
            id,
            name: (*name).to_owned(),
            page: (*page).to_owned(),
            section: None,
        })
        .collect();
    let here = Place {
        page: "Here".to_owned(),
        section: None,
    };

    (Names::new(entries), here)
}

#[test]
fn a_thousand_formulas_read_back_the_same() {
    let units: Vec<Held> = [
        "mm",
        "kN per m",
        "m per s²",
        "µF",
        "°C",
        "per min",
        "kg·m²",
        "Ω",
    ]
    .iter()
    .map(|text| unit(text))
    .collect();
    let mut dice = Dice(0x9e37_79b9_7f4a_7c15);
    let (names, here) = known();
    let mut written = 0;

    while written < 1_000 {
        let over = (dice.roll(5) == 0).then(|| {
            Box::new(Range {
                name: "n".to_owned(),
                from: node(&mut dice, 1, &units),
                to: node(&mut dice, 1, &units),
            })
        });
        let formula = Formula {
            root: node(&mut dice, 4, &units),
            over,
            breaks: Vec::new(),
        }
        .scoped();
        let text = formula.stored();

        // A formula past the limit is refused by its length, not misread
        if text.chars().count() > 1_000 {
            continue;
        }

        let read = Formula::read(&text)
            .unwrap_or_else(|fault| panic!("{text} could not be read again: {}", fault.plain()));
        assert_eq!(read, formula, "{text} was read again differently");
        assert_eq!(read.stored(), text);

        // Opened by a person and closed again, it has not changed (typed.rs)
        let strict = bind(&text, &names, &here).expect(&text);
        let typed = bind_typed(&text, &names, &here, true)
            .unwrap_or_else(|fault| panic!("{text} cannot be typed: {}", fault.plain()));
        assert_eq!(typed.stored(), strict.stored(), "{text} is typed otherwise");
        written += 1;
    }
}

#[test]
fn ids_and_units_are_written_back() {
    for text in [
        "{12} * 3",
        "{1} + {2} * {3}",
        "-{4}^2",
        "(-{4})^2",
        "3 kN per m * {7}",
        "(3 mm)^2",
        "sum(2 * k - 1, k = 1..{9}) = {9}^2, n = 1..{8}",
        "not ({1} < 2 or {2} > 3) and {3} != 4",
        "'gap-small' + Cables 2 + Arm.L",
        "5 % * 1e-7 + 1.5e20",
        "if({1} >= 2, max(1, 2, 3), {3} / ({4} / {5}))",
    ] {
        let formula = Formula::read(text).expect("a formula");
        assert_eq!(formula.stored(), text);
    }

    // What a person types is written back the way the formula stores it
    let typed = Formula::read("= 2×x²+√(y) − 3 ÷ z").expect("a formula");
    assert_eq!(typed.stored(), "2 * x^2 + sqrt(y) - 3 / z");
    let unit_read = Formula::read("1 kN/m").expect("a formula");
    assert_eq!(unit_read.stored(), "1 kN / m");
}
