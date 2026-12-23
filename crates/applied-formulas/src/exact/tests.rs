// The exact maths against known answers: each integral is derived back, each family has its table, and a thousand
// expressions made at random are worth the same once simplified (docs/specs/plots-and-algebra.md, "Tests").

use num_traits::Signed;

use super::{calculus::*, limit::*, poly::*, solve::*, tree::*};

// What a calculation is held to. Its steps, never its time: they are the same on any computer, however busy, and grow
// with its work. Measured in all: 24,105 at most for a solution, 122,217 for an integral (1/cos(x)), 34 ms then
const GIVEN: u64 = 3_000_000;
const MOST_STEPS: u64 = 40_000;
const MOST_INTEGRAL: u64 = 160_000;
// 612,137 for the integrals together
const MOST_TOGETHER: u64 = 750_000;

pub fn read(text: &str) -> Ex {
    let c: Vec<char> = text.chars().filter(|c| !c.is_whitespace()).collect();
    let mut at = 0;
    let e = sum(&c, &mut at);
    assert_eq!(at, c.len(), "{text}");
    e
}
fn sum(c: &[char], at: &mut usize) -> Ex {
    let mut t = vec![product(c, at)];
    while *at < c.len() && "+-".contains(c[*at]) {
        let m = c[*at] == '-';
        *at += 1;
        let p = product(c, at);
        t.push(if m { neg(p) } else { p });
    }
    add(t)
}
fn product(c: &[char], at: &mut usize) -> Ex {
    let mut e = unary(c, at);
    while *at < c.len() && "*/".contains(c[*at]) {
        let d = c[*at] == '/';
        *at += 1;
        let p = unary(c, at);
        e = if d { div(e, p) } else { mul(vec![e, p]) };
    }
    e
}
fn unary(c: &[char], at: &mut usize) -> Ex {
    if *at < c.len() && c[*at] == '-' {
        *at += 1;
        return neg(unary(c, at));
    }
    let b = atom(c, at);
    if *at < c.len() && c[*at] == '^' {
        *at += 1;
        let p = unary(c, at);
        return pow(b, p);
    }
    b
}
fn atom(c: &[char], at: &mut usize) -> Ex {
    if c[*at] == '(' {
        *at += 1;
        let e = sum(c, at);
        assert_eq!(c[*at], ')');
        *at += 1;
        return e;
    }
    let from = *at;
    while *at < c.len() && c[*at].is_alphanumeric() {
        *at += 1;
    }
    let w: String = c[from..*at].iter().collect();
    if let Ok(n) = w.parse::<i64>() {
        return int(n);
    }
    if *at < c.len() && c[*at] == '(' {
        let a = atom(c, at);
        return match w.as_str() {
            "sin" => fun(F::Sin, a),
            "cos" => fun(F::Cos, a),
            "tan" => fun(F::Tan, a),
            "asin" => fun(F::Asin, a),
            "acos" => fun(F::Acos, a),
            "atan" => fun(F::Atan, a),
            "ln" => ln(a),
            "abs" => fun(F::Abs, a),
            "sqrt" => sqrt(a),
            "exp" => exp(a),
            _ => panic!("{w}"),
        };
    }
    match w.as_str() {
        "pi" => Ex::Pi,
        "e" => Ex::E,
        _ => letter(&w),
    }
}
pub fn show(e: &Ex) -> String {
    let wrap = |e: &Ex| {
        if matches!(e, Ex::Add(_) | Ex::Mul(_) | Ex::Pow(..))
            || e.num().is_some_and(|n| !n.is_integer() || n.is_negative())
        {
            format!("({})", show(e))
        } else {
            show(e)
        }
    };
    match e {
        Ex::Num(n) => n.to_string(),
        Ex::Pi => "pi".into(),
        Ex::E => "e".into(),
        Ex::Line(n) => format!("L{n}"),
        Ex::Letter(l) => l.to_string(),
        Ex::Fun(f, x) => format!("{}({})", format!("{f:?}").to_lowercase(), show(x)),
        Ex::Pow(b, p) if p.num().is_some_and(|p| *p == rat(1, 2)) => format!("sqrt({})", show(b)),
        Ex::Pow(b, p) => format!("{}^{}", wrap(b), wrap(p)),
        Ex::Mul(p) => p
            .iter()
            .map(|x| {
                if matches!(x, Ex::Add(_)) {
                    wrap(x)
                } else {
                    show(x)
                }
            })
            .collect::<Vec<_>>()
            .join("*"),
        Ex::Add(p) => p.iter().map(show).collect::<Vec<_>>().join(" + "),
    }
}
pub fn run<T: Send>(work: impl FnOnce() -> T + Send) -> T {
    counted(work).0
}
// What a calculation gives, and the steps it spent
fn counted<T: Send>(work: impl FnOnce() -> T + Send) -> (T, u64) {
    let mut fuel = GIVEN;
    let got = within(&mut fuel, &[], work).expect("given up");
    (got, GIVEN - fuel)
}
fn x() -> Ex {
    letter("x")
}
fn each(
    name: &str,
    all: &[(&str, &str)],
    f: impl Fn(&Ex) -> String + std::panic::RefUnwindSafe + Sync,
) {
    let mut bad = 0;
    for (a, b) in all {
        let (got, steps) =
            std::panic::catch_unwind(|| counted(|| f(&read(a)))).unwrap_or(("PANIC".into(), 0));
        if got != *b || steps > MOST_STEPS {
            bad += 1;
            println!("{name} {a}\n   got  {got}\n   want {b}  {steps} steps");
        }
    }
    assert_eq!(bad, 0);
}
#[test]
fn built() {
    each(
        "built",
        &[
            ("1/3+1/6", "1/2"),
            ("sqrt(8)", "2*sqrt(2)"),
            ("sin(pi/4)", "1/2*sqrt(2)"),
            ("2*x+x", "3*x"),
            ("sqrt(x^2)", "abs(x)"),
            ("1/sqrt(2)", "1/2*sqrt(2)"),
            ("(1+sqrt(2))^-1", "-1 + sqrt(2)"),
            ("e^(2*ln(x))", "x^2"),
            ("tan(pi/3)", "sqrt(3)"),
            ("cos(5*pi/6)", "-1/2*sqrt(3)"),
            ("ln(e^3)", "3"),
            ("ln(8)", "3*ln(2)"),
            ("sqrt(3+2*sqrt(2))", "1 + sqrt(2)"),
            ("sin(x+pi)", "-1*sin(x)"),
            ("asin(1/2)", "1/6*pi"),
            ("atan(1)", "1/4*pi"),
            ("8^(2/3)", "4"),
            ("x^2*x^-2", "1"),
        ],
        show,
    );
}
#[test]
fn algebra() {
    each(
        "simplify",
        &[
            ("(x^2-1)/(x-1)", "1 + x"),
            ("sin(x)^2+cos(x)^2", "1"),
            ("(x+1)^2-x^2-2*x", "1"),
            ("1/x+1/x", "2*x^(-1)"),
            ("ln(2)+ln(3)-ln(6)", "0"),
            ("x/(x^2+x)", "(1 + x)^(-1)"),
            ("2*sin(x)*cos(x)", "sin(2*x)"),
            ("(a^2-b^2)/(a-b)", "a + b"),
            ("sqrt(2)*sqrt(3)-sqrt(6)", "0"),
        ],
        |e| show(&simplify(e)),
    );
    each(
        "factor",
        &[
            ("x^3-8", "(-2 + x)*(4 + x^2 + 2*x)"),
            ("x^2-5*x+6", "(-3 + x)*(-2 + x)"),
            ("x^4-1", "(-1 + x)*(1 + x)*(1 + x^2)"),
            ("x^2-y^2", "(x + y)*(x + -1*y)"),
            ("2*x^2+4*x+2", "2*(1 + x)^2"),
            ("x^2+1", "1 + x^2"),
            ("6*x^2+x-2", "(-1 + 2*x)*(2 + 3*x)"),
            ("x^3*y-x*y^3", "x*y*(x + y)*(x + -1*y)"),
            ("x^4+4", "(2 + x^2 + -2*x)*(2 + x^2 + 2*x)"),
        ],
        |e| show(&factor(e).unwrap()),
    );
    each(
        "apart",
        &[
            ("1/(x^2-1)", "-1/2*(1 + x)^(-1) + 1/2*(-1 + x)^(-1)"),
            ("x^2/(x+1)", "-1 + x + (1 + x)^(-1)"),
        ],
        |e| show(&apart(e, &x()).unwrap()),
    );
    each("expand", &[("(x+1)^3", "1 + x^3 + 3*x + 3*x^2")], |e| {
        show(&expand(e))
    });
}
#[test]
fn integrals() {
    let list = [
        "x^2",
        "x*e^x",
        "1/(1+x^2)",
        "1/x",
        "ln(x)",
        "x^2*sin(x)",
        "e^x*cos(x)",
        "sin(x)^2",
        "sin(x)^3*cos(x)^2",
        "x*e^(x^2)",
        "1/(x^2-1)",
        "1/(x^3+1)",
        "x^3/(x^2+1)",
        "sqrt(1-x^2)",
        "1/sqrt(4-x^2)",
        "sqrt(x^2+1)",
        "1/sqrt(x^2+1)",
        "tan(x)",
        "tan(x)^2",
        "ln(x)^2",
        "x*ln(x)",
        "ln(x)/x",
        "1/(x*ln(x))",
        "atan(x)",
        "x*atan(x)",
        "asin(x)",
        "e^(2*x)/(1+e^x)",
        "1/(1+e^x)",
        "cos(x)/(1+sin(x)^2)",
        "x*sqrt(1+x)",
        "1/(x^4+1)",
        "1/(x^4-1)",
        "1/(1+x^2)^2",
        "2^x",
        "e^(-x)*x^3",
        "(2*x+3)/(x^2+3*x+5)",
        "x/sqrt(1+x^2)",
        "sin(ln(x))/x",
        "1/(x^2+x+1)",
        "x^2*e^(3*x)",
        "sin(3*x)*cos(2*x)",
        "1/cos(x)^2",
        "sqrt(x)",
        "1/sqrt(x)",
        "e^(sqrt(x))/sqrt(x)",
        "(x+1)^10",
        "1/(x^2-2)",
        "x*sin(x^2)",
        "sin(x)/cos(x)^2",
        "1/(1+sqrt(x))",
        "a*x^2+b",
        "e^(a*x)",
        "sin(x)*e^(cos(x))",
        "x*cos(x)^2",
        "1/sin(x)",
        "1/cos(x)",
        "sqrt(4-x^2)",
        "x^2*sqrt(1-x^2)",
        "x^3/sqrt(x^2+1)",
        "1/(2+cos(x))",
        "1/(x^2*(x+1))",
    ];
    let mut bad = 0;
    let mut spent = 0;
    for one in list {
        let (got, steps) =
            std::panic::catch_unwind(|| counted(|| integrate(&read(one), &x()).map(|e| show(&e))))
                .unwrap_or((Some("PANIC".into()), 0));
        if got.is_none() || got == Some("PANIC".into()) || steps > MOST_INTEGRAL {
            bad += 1;
        }
        spent += steps;
        println!("∫ {one} = {} {steps} steps", got.unwrap_or("NONE".into()));
    }
    assert_eq!(bad, 0);
    // All of them together: each a little slower is a slowdown too
    assert!(spent <= MOST_TOGETHER, "{spent} steps");
}
#[test]
fn limits() {
    let go = |e: &Ex, at: At, side| match limit(e, &x(), &at, side) {
        Some(Goes::To(v)) => show(&v),
        Some(Goes::Far(true)) => "+oo".into(),
        Some(Goes::Far(false)) => "-oo".into(),
        Some(Goes::Apart(..)) => "apart".into(),
        None => "none".to_string(),
    };
    each(
        "lim 0",
        &[
            ("sin(x)/x", "1"),
            ("(1-cos(x))/x^2", "1/2"),
            ("(e^x-1)/x", "1"),
            ("1/x^2", "+oo"),
            ("1/x", "apart"),
            ("x*ln(abs(x))", "0"),
            ("(tan(x)-sin(x))/x^3", "1/2"),
            ("x*sin(1/x)", "0"),
            ("abs(x)/x", "apart"),
            ("(sqrt(1+x)-1)/x", "1/2"),
            ("sin(1/x)", "none"),
            ("e^(-1/x^2)/x^5", "0"),
            ("atan(1/x)", "apart"),
            ("ln(1+x)/x", "1"),
            ("sqrt(x)", "0"),
            ("(1+x)^(1/x)", "e"),
        ],
        |e| go(e, At::Place(int(0)), Side::Both),
    );
    each(
        "lim 0+",
        &[
            ("x^x", "1"),
            ("1/x", "+oo"),
            ("ln(x)", "-oo"),
            ("x*ln(x)", "0"),
            ("e^(-1/x)", "0"),
        ],
        |e| go(e, At::Place(int(0)), Side::Above),
    );
    each(
        "lim oo",
        &[
            ("(1+1/x)^x", "e"),
            ("x^10/e^x", "0"),
            ("ln(x)/x", "0"),
            ("(3*x^2+1)/(2*x^2-x)", "3/2"),
            ("sin(x)/x", "0"),
            ("sqrt(x^2+x)-x", "1/2"),
            ("e^x/x^5", "+oo"),
            ("atan(x)", "1/2*pi"),
            ("x-ln(x)", "+oo"),
            ("2^x/3^x", "0"),
            ("(2^x+3^x)/3^x", "1"),
            ("(1+a/x)^x", "e^a"),
            ("x+sin(x)", "+oo"),
            ("ln(x)^5/x", "0"),
            ("e^(-x)*sin(x)", "0"),
            ("x^(1/x)", "1"),
        ],
        |e| go(e, At::Far(true), Side::Both),
    );
    each(
        "lim 1",
        &[
            ("(x^2-1)/(x-1)", "2"),
            ("ln(x)/(x-1)", "1"),
            ("(x^3-1)/(x^2-1)", "3/2"),
        ],
        |e| go(e, At::Place(int(1)), Side::Both),
    );
    each(
        "series",
        &[
            ("cos(x)", "1 + -1/2*x^2 + 1/24*x^4"),
            ("e^x", "1 + x + 1/120*x^5 + 1/24*x^4 + 1/6*x^3 + 1/2*x^2"),
            ("1/(1-x)", "1 + x + x^2 + x^3 + x^4 + x^5"),
            ("tan(x)", "x + 2/15*x^5 + 1/3*x^3"),
            ("ln(1+x)", "x + -1/2*x^2 + -1/4*x^4 + 1/5*x^5 + 1/3*x^3"),
            ("atan(x)", "x + -1/3*x^3 + 1/5*x^5"),
            ("asin(x)", "x + 3/40*x^5 + 1/6*x^3"),
        ],
        |e| show(&series(e, &x(), &int(0), 6).unwrap()),
    );
}
#[test]
fn sums() {
    let k = letter("k");
    let go = |e: &Ex, to: Option<Ex>| {
        total(e, &letter("k"), &int(1), to.as_ref()).map_or("none".into(), |e| show(&simplify(&e)))
    };
    let _ = k;
    each(
        "Σ oo",
        &[
            ("1/k^2", "1/6*pi^2"),
            ("(1/2)^k", "1"),
            ("k*(1/2)^k", "2"),
            ("1/(k*(k+1))", "1"),
            ("(-1)^k/k", "-1*ln(2)"),
            ("k", "none"),
            ("1/k", "none"),
        ],
        |e| go(e, None),
    );
    each(
        "Σ n",
        &[
            ("k", "1/2*n*(1 + n)"),
            ("k^2", "1/6*n*(1 + n)*(1 + 2*n)"),
            ("1/(k*(k+1))", "n*(1 + n)^(-1)"),
        ],
        |e| factor(&read(&go(e, Some(letter("n"))))).map_or("none".into(), |e| show(&e)),
    );
}
#[test]
fn equations() {
    let go = |e: &Ex| match solve(e, &x()) {
        Some(Solved::Values(v)) => v.iter().map(show).collect::<Vec<_>>().join("; "),
        Some(Solved::All) => "all".into(),
        Some(Solved::Near(v)) => format!(
            "~{}",
            v.iter()
                .map(|v| format!("{v:.4}"))
                .collect::<Vec<_>>()
                .join("; ")
        ),
        None => "none".to_string(),
    };
    each(
        "solve",
        &[
            ("x^2-2", "-1*sqrt(2); sqrt(2)"),
            ("x^2+x-3", "-1/2 + -1/2*sqrt(13); -1/2 + 1/2*sqrt(13)"),
            ("x^2+1", ""),
            ("x^3-6*x^2+11*x-6", "1; 2; 3"),
            ("sin(x)-1/2", "1/6*pi + 2*pi*k; 5/6*pi + 2*pi*k"),
            ("e^x-5", "ln(5)"),
            ("ln(x)-2", "e^2"),
            ("a*x+b", "-1*b*a^(-1)"),
            ("x^4-5*x^2+4", "-2; -1; 1; 2"),
            ("sqrt(x+3)-x+3", "6"),
            ("abs(x-1)-2", "-1; 3"),
            ("2^x-8", "3"),
            ("e^(2*x)-3*e^x+2", "0; ln(2)"),
            ("sin(x)-cos(x)", "1/4*pi + pi*k"),
            ("2*cos(x)^2-1", "1/4*pi + 1/2*pi*k"),
            ("x^5-x-1", "~1.1673"),
            ("cos(x)-x", "~0.7391"),
            ("x^3-2", "2^(1/3)"),
            ("ln(x)+ln(x-1)-ln(6)", "3"),
            ("1/x-2", "1/2"),
            ("2^x-3^(x-1)", "-1*ln(3)*ln(2/3)^(-1)"),
            ("sin(2*x)-sin(x)", "-1/3*pi + 2*pi*k; pi*k; 1/3*pi + 2*pi*k"),
            ("x^3-3*x+1", "2*cos(10/9*pi); 2*cos(4/9*pi); 2*cos(2/9*pi)"),
            ("(x-1)/(x-1)", ""),
        ],
        go,
    );
}
#[test]
fn systems() {
    let s = |a: &[&str], l: &[&str]| {
        run(|| {
            system(
                &a.iter().map(|a| read(a)).collect::<Vec<_>>(),
                &l.iter().map(|l| letter(l)).collect::<Vec<_>>(),
            )
        })
        .map_or("none".into(), |v| {
            v.iter()
                .map(|v| v.iter().map(show).collect::<Vec<_>>().join(", "))
                .collect::<Vec<_>>()
                .join("; ")
        })
    };
    assert_eq!(s(&["x+y-3", "x-y-1"], &["x", "y"]), "2, 1");
    assert_eq!(s(&["x^2+y^2-25", "x-y-1"], &["x", "y"]), "-3, -4; 4, 3");
    assert_eq!(s(&["x+y-3", "x+y-4"], &["x", "y"]), "");
    assert_eq!(
        s(&["a*x+b*y-1", "x-y"], &["x", "y"]),
        "(a + b)^(-1), (a + b)^(-1)"
    );
    let b = |a: &str, above, touch| {
        format!(
            "{:?}",
            run(|| between(&read(a), &x(), above, touch))
                .unwrap()
                .iter()
                .map(|b| (
                    b.from.as_ref().map(|(e, i)| (show(e), *i)),
                    b.to.as_ref().map(|(e, i)| (show(e), *i))
                ))
                .collect::<Vec<_>>()
        )
    };
    println!("{}", b("x^2-4", false, false));
    println!("{}", b("x^2-4", true, true));
    println!("{}", b("1/x-1", true, false));
    println!("{}", b("(x-1)^2", false, true));
    println!("{}", b("(x-1)^2", true, false));
    println!("{}", b("sqrt(x)-2", false, true));
}

#[test]
fn a_thousand_made_at_random_are_worth_the_same_once_simplified() {
    // A small generator of its own, the same each time
    let mut seed = 7_u64;
    let mut next = move |most: u64| {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) % most
    };
    fn made(next: &mut dyn FnMut(u64) -> u64, deep: u32) -> Ex {
        if deep == 0 {
            return match next(4) {
                0 | 1 => letter("x"),
                2 => letter("y"),
                _ => int(next(9) as i64 - 4),
            };
        }

        let a = made(next, deep - 1);
        match next(8) {
            0 | 1 => add(vec![a, made(next, deep - 1)]),
            2 | 3 => mul(vec![a, made(next, deep - 1)]),
            4 => sub(a, made(next, deep - 1)),
            5 => pow(a, int(next(3) as i64 + 1)),
            6 => fun([F::Sin, F::Cos, F::Abs][next(3) as usize], a),
            _ => pow(add(vec![square(&a), int(1)]), int(-1)),
        }
    }

    for _ in 0..1_000 {
        let mut fuel = 400_000;
        let deep = next(3) as u32 + 1;
        // Given up is no wrong answer
        let Ok(one) = within(&mut fuel, &[], || made(&mut next, deep)) else {
            continue;
        };
        let Ok((simple, open)) = within(&mut fuel, &[], || (simplify(&one), expand(&one))) else {
            continue;
        };
        assert!(
            !differ(&one, &simple),
            "{} is not {}",
            show(&one),
            show(&simple)
        );
        assert!(
            !differ(&one, &open),
            "{} is not {}",
            show(&one),
            show(&open)
        );
    }
}

// What is known exactly is written the same whatever was calculated before on the thread: 5π/6 was told as 1
#[test]
fn a_writing_says_the_same_after_any_other() {
    let made = |text: &'static str| within(&mut { GIVEN }, &[], move || read(text)).expect("made");
    let (one, before) = (made("5*pi/6"), made("(1+sqrt(5))/2"));
    let said = |one: &Ex| crate::algebra::exact_text(one).expect("short enough to write");

    // Two writings one after the other, then one after a calculation that ends with a few steps to spare, or none
    assert_eq!(said(&before), "(1 + sqrt(5)) / 2");
    assert_eq!(said(&one), "5 * pi / 6");

    for left in 1..80 {
        let _ = here(&mut { left }, || expand(&before));
        assert_eq!(said(&one), "5 * pi / 6", "{left}");
    }
}

// The same for a complex number a letter is worth, which was 0 on a thread that had calculated nothing yet
#[test]
fn a_complex_letter_is_worth_the_same_on_any_thread() {
    std::thread::spawn(|| {
        let value = super::complex::C(1.0, 2.0);
        let given =
            crate::algebra::given(&crate::Value::Complex(Box::new(crate::complex::Complex {
                value,
                known: None,
                meant: false,
            })))
            .expect("an expression");
        assert_eq!(super::complex::known(&given), Some(value));
    })
    .join()
    .expect("the letter's worth");
}

// Its budget spent at any step, a writing is given up whole, and what is told then is the decimal value or words
#[test]
fn a_writing_given_up_is_never_another_number() {
    use crate::algebra::{Answer, Is};

    let made = |text: &'static str| within(&mut { GIVEN }, &[], move || read(text)).expect("made");
    let line = |id: i64| format!("{{{id}}}");

    for (text, full) in [
        ("5*pi/6", "5 * pi / 6"),
        ("(1+sqrt(5))/2", "(1 + sqrt(5)) / 2"),
        ("-7/3", "-(7 / 3)"),
        ("2*pi/3+sqrt(3)/4", ""),
    ] {
        let value = made(text);
        let worth = value.constant().expect("a number");
        let answer = Answer {
            is: Is::Solutions {
                letter: letter("x"),
                values: vec![value],
                calculated: false,
            },
            decimal: false,
            rising: false,
        };
        let whole = answer.typed(&line);
        assert!(full.is_empty() || whole == format!("x = {full}"), "{whole}");
        let (mut given_up, mut written) = (0, 0);

        for most in 1..400 {
            let said = answer.typed_within(&line, most);

            if said == whole {
                written += 1;
                continue;
            }

            given_up += 1;
            let (_, near) = said.split_once(" ≈ ").expect("said to be near");
            let near: f64 = near.parse().expect("a decimal");
            assert!((near - worth).abs() < 1e-3, "{text} in {most}: {said}");
        }

        // A fraction is written without a step
        assert!(written > 0, "{text}");
        assert_eq!(given_up == 0, text == "-7/3", "{text}: {given_up}");
    }

    // One with a letter has no decimal value: it is said in words
    let long = Answer {
        is: Is::One(made("x^2+5*x/6"), None),
        decimal: false,
        rising: false,
    };
    assert_eq!(long.typed_within(&line, 2), "\"Too long to write\"");
}

// The same of a whole calculation: stopped anywhere, it is refused or says what it says with all its steps
#[test]
fn a_calculation_out_of_steps_is_refused_or_right() {
    use crate::eval::{Lines, evaluate};

    let lines = Lines {
        own: 1,
        value: &|_| Err(crate::Fault::TooLong),
        unit: &|_| None,
        view: crate::plot::Kept::default(),
    };

    for text in [
        "solve(x^2 = x + 1, x)",
        "solve(sin(x) = 1 / 2)",
        "integrate(x * sin(x), x)",
        "simplify((x^2 - 1) / (x - 1))",
        "limit(sin(x) / x, x -> 0)",
        "diff(x^3 * exp(x), x)",
        "solve(x^2 = -1, x)",
        "expand((x + 1)^6)",
    ] {
        let formula =
            crate::Formula::read(text).unwrap_or_else(|fault| panic!("{text}: {fault:?}"));
        let run = |mut steps: u64| evaluate(&formula, &lines, false, &mut steps);
        let whole = run(2_000_000);
        assert!(whole.is_ok(), "{text}: {whole:?}");
        let (mut steps, mut refused) = (0, 0);

        while steps < 6_000 {
            let made = run(steps);

            if made.is_err() {
                refused += 1;
            } else {
                assert_eq!(made, whole, "{text} in {steps}");
            }

            steps += 1 + steps / 40;
        }

        assert!(refused > 0, "{text}");
    }
}
