// Equations (docs/specs/plots-and-algebra.md, item 30): of one letter, by factors, by the formulas of the first
// degrees, by the letter's sine, power or logarithm taken for a letter of its own; several at once; inequalities, by
// the signs between the places where both sides meet. Each solution is put back in what was asked before it is given.

use num_traits::{Signed, Zero};

use super::poly::{Fraction, coefficients, factors, roots, simplify, solve_lines, tidy, together};
use super::tree::{
    Ex, F, add, attempt, burn, div, exp, expand, frac, fun, halted, int, ln, mul, neg, number, pow,
    rat, sqrt, square, sub,
};

// How many letters are taken for a part of the equation, one in another
const DEEP: u32 = 5;

/// Solved
///
/// Usage:  what an equation of one letter gives.
#[derive(Debug, Clone, PartialEq)]
pub enum Solved {
    /// Each value; those that have `turn()` in them hold for each whole number of it.
    Values(Vec<Ex>),
    /// Any number does.
    All,
    /// None found exactly: these were calculated.
    Near(Vec<f64>),
}

/// The letter that stands for any whole number in a solution, k.
pub fn turn() -> Ex {
    Ex::Letter("k".into())
}

/// solve
///
/// Args:    one: an expression that is to be zero; x: its letter
/// Returns: the values of x; None when none was found, exactly or not
pub fn solve(one: &Ex, x: &Ex) -> Option<Solved> {
    let whole = simplify(one);

    if whole.is_zero() {
        return Some(Solved::All);
    }

    let found = attempt(|| zeros(one, x, DEEP));

    if let Some(found) = found {
        let mut kept: Vec<Ex> = Vec::new();
        let mut untried = false;

        for value in found {
            let value = simplify(&value);
            // A number as a sum, not a product of one
            let value = if value.constant().is_some() {
                expand(&value)
            } else {
                value
            };

            match holds(one, x, &value) {
                Some(true) if !kept.contains(&value) => kept.push(value),
                None => untried = true,
                _ => {}
            }
        }

        // One that could not be tried is no proof that there is none
        if kept.is_empty() && untried {
            return None;
        }

        let mut kept = one_turn(kept);
        let order = |one: &Ex| one.put(&turn(), &int(0)).constant();
        kept.sort_by(|a, b| match (order(a), order(b)) {
            (Some(a), Some(b)) => a.total_cmp(&b),
            _ => std::cmp::Ordering::Equal,
        });
        return Some(Solved::Values(kept));
    }

    near(one, x).map(Solved::Near)
}

// Turns that follow each other at one distance, made one: π/4 + 2kπ, 3π/4 + 2kπ… are π/4 + kπ/2
fn one_turn(all: Vec<Ex>) -> Vec<Ex> {
    let k = turn();
    let split = |one: &Ex| {
        let of = coefficients(one, &k).filter(|of| of.len() == 2)?;
        let (step, start) = (div(of[1].clone(), Ex::Pi), div(of[0].clone(), Ex::Pi));
        Some((step.num()?.clone(), start.num()?.clone()))
    };
    let Some(parts) = all.iter().map(split).collect::<Option<Vec<_>>>() else {
        return all;
    };
    let Some((step, _)) = parts.first().cloned() else {
        return all;
    };

    if parts.len() < 2 || parts.iter().any(|(own, _)| *own != step) {
        return all;
    }

    let mut starts: Vec<_> = parts
        .iter()
        .map(|(_, start)| start - (start / &step).floor() * &step)
        .collect();
    starts.sort();
    let gap = &step / rat(starts.len() as i64, 1);

    if starts.windows(2).any(|two| &two[1] - &two[0] != gap) {
        return all;
    }

    vec![expand(&mul(vec![
        Ex::Pi,
        add(vec![Ex::Num(starts[0].clone()), mul(vec![Ex::Num(gap), k])]),
    ]))]
}

// Whether a value makes it zero, tried with numbers; None when none could be tried
fn holds(one: &Ex, x: &Ex, value: &Ex) -> Option<bool> {
    let others = value.letters();
    let mut met = false;

    // More are tried with several letters, of every sign: b² - 4 a c is under a root, which few of them suit
    let tries = if others.len() > 1 { 16 } else { 4 };

    for turn_of in [0.0, 1.0, -2.0] {
        for nth_try in 0..tries {
            let at = |letter: &Ex| {
                if *letter == turn() {
                    turn_of
                } else {
                    let nth = others.iter().position(|own| own == letter).unwrap_or(3);
                    let size = (0.83 + f64::from(nth_try) * 0.57 + nth as f64 * 1.613) % 3.7 + 0.11;
                    if nth_try >> (nth % 4) & 1 == 1 {
                        -size
                    } else {
                        size
                    }
                }
            };
            let place = value.value(&at);

            if !place.is_finite() {
                continue;
            }

            let found =
                |place: f64| one.value(&|letter| if letter == x { place } else { at(letter) });
            let own = found(place);

            if own.is_finite() {
                // How far it is from zero, beside how fast it goes there
                let step = 1e-6 * (1.0 + place.abs());
                let slope = [found(place + step), found(place - step)]
                    .iter()
                    .filter(|near| near.is_finite())
                    .map(|near| (near - own).abs())
                    .fold(0.0, f64::max);
                if own.abs() > 1e-7 + slope {
                    return Some(false);
                }
                met = true;
            } else if others.iter().all(|letter| *letter == turn()) {
                return Some(false);
            }
        }
    }

    met.then_some(true)
}

// The values that make an expression zero; none of them is checked yet
fn zeros(one: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    burn(8);

    if deep == 0 || halted() {
        return None;
    }

    if !one.has(x) {
        return Some(Vec::new());
    }

    // A product is zero when one of its parts is
    if one.factors().len() > 1 {
        let mut made = Vec::new();

        for part in one.factors().iter().filter(|part| part.has(x)) {
            let (base, power) = part.power();

            if power.constant().is_some_and(|value| value < 0.0) || !base.has(x) {
                continue;
            }

            made.extend(zeros(&base, x, deep)?);
        }

        return Some(made);
    }

    if let Ex::Pow(base, power) = one {
        return if power.has(x) || power.is_negative() {
            Some(Vec::new())
        } else {
            zeros(base, x, deep)
        };
    }

    if one == x {
        return Some(vec![int(0)]);
    }

    let ways: [&dyn Fn() -> Option<Vec<Ex>>; 7] = [
        &|| polynomial(one, x),
        &|| circles(one, x, deep),
        &|| by_part(one, x, deep),
        &|| two_powers(one, x, deep),
        &|| logarithms(one, x, deep),
        &|| root_alone(one, x, deep),
        &|| {
            let other = simplify(one);
            (other != *one).then(|| zeros(&other, x, deep - 1))?
        },
    ];
    ways.iter().find_map(attempt)
}

fn polynomial(one: &Ex, x: &Ex) -> Option<Vec<Ex>> {
    let made = Fraction::of(one, Some(x))?;

    if made.parts.iter().any(|part| part != x && part.has(x)) || !made.parts.contains(x) {
        return None;
    }

    let mut found = Vec::new();

    for (part, _) in factors(&made.above).1 {
        let of = coefficients(&made.write(&part), x)?;
        found.extend(of_degree(&of)?);
    }

    Some(found)
}

// The roots of a polynomial that is no product, those that are numbers
fn of_degree(of: &[Ex]) -> Option<Vec<Ex>> {
    let lead = of.last()?;

    match of.len() {
        1 => Some(Vec::new()),
        2 => Some(vec![simplify(&neg(div(of[0].clone(), lead.clone())))]),
        3 => {
            let (c, b, a) = (&of[0], &of[1], &of[2]);
            let inside = simplify(&expand(&sub(
                square(b),
                mul(vec![int(4), a.clone(), c.clone()]),
            )));

            if inside.constant().is_some_and(|value| value < 0.0) {
                return Some(Vec::new());
            }

            let root = sqrt(inside);
            let each = |sign: i64| {
                expand(&div(
                    add(vec![neg(b.clone()), mul(vec![int(sign), root.clone()])]),
                    mul(vec![int(2), a.clone()]),
                ))
            };
            Some(vec![each(-1), each(1)])
        }
        // Only of powers of the square, or of the cube: that one first
        _ if of
            .iter()
            .enumerate()
            .all(|(at, one)| at % 2 == 0 || one.is_zero()) =>
        {
            let half: Vec<Ex> = of.iter().step_by(2).cloned().collect();
            let mut found = Vec::new();

            for square in of_degree(&half)? {
                if square.constant().is_some_and(|value| value < 0.0) {
                    continue;
                }

                let root = sqrt(square);
                found.extend([neg(root.clone()), root]);
            }

            Some(found)
        }
        _ if of.len() > 4
            && of
                .iter()
                .enumerate()
                .all(|(at, one)| at % 3 == 0 || one.is_zero()) =>
        {
            let third: Vec<Ex> = of.iter().step_by(3).cloned().collect();
            Some(of_degree(&third)?.into_iter().map(cube_root).collect())
        }
        4 => cube(of),
        _ => None,
    }
}

fn cube_root(one: Ex) -> Ex {
    if one.constant().is_some_and(|value| value < 0.0) {
        neg(pow(neg(one), frac(1, 3)))
    } else {
        pow(one, frac(1, 3))
    }
}

// a x³ + b x² + c x + d, by Cardan's formula, or by an angle when it has three roots
fn cube(of: &[Ex]) -> Option<Vec<Ex>> {
    let a = &of[3];
    let [d, c, b] = [0, 1, 2].map(|at| div(of[at].clone(), a.clone()));
    let shift = mul(vec![frac(-1, 3), b.clone()]);
    // t³ + p t + q
    let p = expand(&sub(c.clone(), mul(vec![frac(1, 3), square(&b)])));
    let q = expand(&add(vec![
        mul(vec![frac(2, 27), pow(b.clone(), int(3))]),
        mul(vec![frac(-1, 3), b, c]),
        d,
    ]));
    let inside = expand(&add(vec![
        mul(vec![frac(1, 4), square(&q)]),
        mul(vec![frac(1, 27), pow(p.clone(), int(3))]),
    ]));
    let half = mul(vec![frac(-1, 2), q.clone()]);

    if p.is_zero() {
        return Some(vec![add(vec![cube_root(neg(q)), shift])]);
    }

    if inside.constant()? >= 0.0 {
        let root = sqrt(inside);
        let (first, second) = (add(vec![half.clone(), root.clone()]), sub(half, root));
        return Some(vec![add(vec![cube_root(first), cube_root(second), shift])]);
    }

    let long = sqrt(mul(vec![frac(-1, 3), p.clone()]));
    let turn = mul(vec![
        div(mul(vec![int(3), q]), mul(vec![int(2), p])),
        pow(long.clone(), int(-1)),
    ]);
    let angle = fun(F::Acos, turn);
    Some(
        (0..3)
            .map(|k| {
                let own = add(vec![
                    mul(vec![frac(1, 3), angle.clone()]),
                    mul(vec![frac(-2 * k, 3), Ex::Pi]),
                ]);
                add(vec![
                    mul(vec![int(2), long.clone(), fun(F::Cos, own)]),
                    shift.clone(),
                ])
            })
            .collect(),
    )
}

// Sines and cosines together: one is written by the other, or both by their tangent
fn circles(one: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    let mut angles: Vec<Ex> = Vec::new();
    let (mut sine, mut cosine, mut tangent) = (false, false, false);
    one.each(&mut |part| {
        if let Ex::Fun(f @ (F::Sin | F::Cos | F::Tan), of) = part
            && of.has(x)
        {
            if !angles.contains(of) {
                angles.push((**of).clone());
            }

            match f {
                F::Sin => sine = true,
                F::Cos => cosine = true,
                _ => tangent = true,
            }
        }
    });

    // sin(2x) by x, the smaller of the two
    if let [a, b] = angles.as_slice() {
        let (small, large) = if div(a.clone(), b.clone()).whole() == Some(2) {
            (b, a)
        } else if div(b.clone(), a.clone()).whole() == Some(2) {
            (a, b)
        } else {
            return None;
        };
        let (s, c) = (fun(F::Sin, small.clone()), fun(F::Cos, small.clone()));
        let sine_of = mul(vec![int(2), s.clone(), c.clone()]);
        let made = one.put(&fun(F::Sin, large.clone()), &sine_of).put(
            &fun(F::Cos, large.clone()),
            &if sine {
                sub(int(1), mul(vec![int(2), square(&s)]))
            } else {
                sub(mul(vec![int(2), square(&c)]), int(1))
            },
        );
        return zeros(&super::poly::factor(&made)?, x, deep - 1);
    }

    let [angle] = angles.as_slice() else {
        return None;
    };
    let (s, c) = (fun(F::Sin, angle.clone()), fun(F::Cos, angle.clone()));

    if tangent && (sine || cosine) {
        let over = div(s.clone(), c.clone());
        let made = together(&one.put(&fun(F::Tan, angle.clone()), &over))?;
        return zeros(
            &super::poly::factor(&super::poly::sides(&made).0)?,
            x,
            deep - 1,
        );
    }

    if !(sine && cosine) {
        return None;
    }

    // A product of the two is zero with one of them
    if let Some(cut) = super::poly::factor(one).filter(|cut| cut.factors().len() > 1 && cut != one)
    {
        return zeros(&cut, x, deep - 1);
    }

    // a sin + b cos = 0
    let (u, v) = (Ex::Letter("\u{4}s".into()), Ex::Letter("\u{4}c".into()));
    let open = expand(&one.put(&s, &u).put(&c, &v));

    if open.has(x) {
        return None;
    }

    let of_u = coefficients(&open, &u)?;

    if let [rest, a] = of_u.as_slice()
        && !a.has(&v)
        && let [last, b] = coefficients(rest, &v)?.as_slice()
    {
        if last.is_zero() {
            let ratio = neg(div(b.clone(), a.clone()));
            return zeros(&sub(fun(F::Tan, angle.clone()), ratio), x, deep - 1);
        }

        // r sin(angle + turn), r the root of a² + b²
        let r = sqrt(add(vec![square(a), square(b)]));
        let turned = fun(F::Atan, div(b.clone(), a.clone()));
        let sign = if a.is_negative() { -1 } else { 1 };
        let wave = mul(vec![
            int(sign),
            r,
            fun(F::Sin, add(vec![angle.clone(), turned])),
        ]);
        return zeros(&add(vec![wave, last.clone()]), x, deep - 1);
    }

    for (own, other, letter, kept) in [(&u, &v, &s, &c), (&v, &u, &c, &s)] {
        // Only even powers of one of them: by the other's square
        let of = coefficients(&open, own)?;

        if of
            .iter()
            .enumerate()
            .all(|(at, one)| at % 2 == 0 || one.is_zero())
        {
            let squared = sub(int(1), square(other));
            let made = add(of
                .iter()
                .step_by(2)
                .enumerate()
                .map(|(at, one)| mul(vec![one.clone(), pow(squared.clone(), int(at as i64))]))
                .collect());
            let _ = letter;
            return zeros(&expand(&made).put(other, kept), x, deep - 1);
        }
    }

    None
}

// One part of it taken for a letter: 2 u² - u - 1 of the sine
fn by_part(one: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    let made = Fraction::of(one, None)?;
    let own: Vec<&Ex> = made.parts.iter().filter(|part| part.has(x)).collect();
    let [part] = own.as_slice() else { return None };

    if *part == x {
        return None;
    }

    let u = Ex::Letter(format!("\u{4}u{deep}").into());
    let above = made.write(&made.above);
    let put = above.put(part, &u);
    // Powers of the part are powers of the letter
    let put = if put.has(x) {
        powers_of(&above, part, &u)
    } else {
        put
    };

    if put.has(x) {
        return None;
    }

    let mut found = Vec::new();

    for value in zeros(&put, &u, deep - 1)? {
        found.extend(reached(part, &simplify(&value), x, deep - 1)?);
    }

    Some(found)
}

fn powers_of(one: &Ex, part: &Ex, by: &Ex) -> Ex {
    let (base, unit) = part.power();
    let (own, power) = one.power();

    if own == base {
        let times = tidy(&div(power, unit));

        if times.num().is_some_and(|times| times.is_integer()) {
            return pow(by.clone(), times);
        }
    }

    one.map(&mut |inner| powers_of(inner, part, by))
}

// The x for which a part is worth a value
fn reached(part: &Ex, value: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    let known = value.constant();
    let inner = |of: &Ex, to: Ex| zeros(&expand(&sub(of.clone(), to)), x, deep);

    match part {
        Ex::Pow(base, power) if !base.has(x) => {
            if known.is_some_and(|value| value <= 0.0) {
                return Some(Vec::new());
            }

            let to = div(ln(value.clone()), ln((**base).clone()));
            inner(power, to)
        }
        Ex::Pow(base, power) if !power.has(x) => {
            // An even root is never below zero, and an even power has two sides
            let p = power.num()?;

            if p.is_integer() {
                if (p.to_integer() % 2_i64).is_zero() {
                    if known.is_some_and(|value| value < 0.0) {
                        return Some(Vec::new());
                    }

                    let root = pow(value.clone(), pow((**power).clone(), int(-1)));
                    let mut made = inner(base, root.clone())?;
                    made.extend(inner(base, neg(root))?);
                    return Some(made);
                }

                let turned = pow((**power).clone(), int(-1));
                let below = known.is_some_and(|value| value < 0.0);
                let root = if below {
                    neg(pow(neg(value.clone()), turned))
                } else {
                    pow(value.clone(), turned)
                };
                return inner(base, root);
            }

            if known.is_some_and(|value| value < 0.0) {
                return Some(Vec::new());
            }

            inner(base, pow(value.clone(), pow((**power).clone(), int(-1))))
        }
        Ex::Fun(f, of) => {
            let within = || !known.is_some_and(|value| value.abs() > 1.0 + 1e-12);
            let round = |of_turn: i64| mul(vec![int(of_turn), Ex::Pi, turn()]);

            match f {
                F::Ln => inner(of, exp(value.clone())),
                F::Abs => {
                    if known.is_some_and(|value| value < 0.0) {
                        return Some(Vec::new());
                    }

                    let mut made = inner(of, value.clone())?;
                    made.extend(inner(of, neg(value.clone()))?);
                    Some(made)
                }
                F::Asin => inner(of, fun(F::Sin, value.clone())),
                F::Acos => inner(of, fun(F::Cos, value.clone())),
                F::Atan => inner(of, fun(F::Tan, value.clone())),
                F::Tan => inner(of, add(vec![fun(F::Atan, value.clone()), round(1)])),
                F::Sin | F::Cos if !within() => Some(Vec::new()),
                F::Sin => {
                    if value.is_zero() {
                        return inner(of, round(1));
                    }

                    let angle = fun(F::Asin, value.clone());
                    let mut made = inner(of, add(vec![angle.clone(), round(2)]))?;

                    if !(value.is_one() || neg(value.clone()).is_one()) {
                        made.extend(inner(of, add(vec![Ex::Pi, neg(angle), round(2)]))?);
                    }

                    Some(made)
                }
                F::Cos => {
                    if value.is_zero() {
                        return inner(of, add(vec![mul(vec![frac(1, 2), Ex::Pi]), round(1)]));
                    }

                    let angle = fun(F::Acos, value.clone());
                    let mut made = inner(of, add(vec![angle.clone(), round(2)]))?;

                    if !(value.is_one() || neg(value.clone()).is_one()) {
                        made.extend(inner(of, add(vec![neg(angle), round(2)]))?);
                    }

                    Some(made)
                }
            }
        }
        _ => None,
    }
}

// a^u = b^v, by the logarithms of both sides
fn two_powers(one: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    let [a, b] = one.terms() else { return None };
    let (a, b) = if a.split().0.is_negative() {
        (b.clone(), neg(a.clone()))
    } else {
        (a.clone(), neg(b.clone()))
    };
    let grows = |one: &Ex| {
        one.split().0.is_positive()
            && one.factors().iter().all(|part| {
                !part.has(x) || matches!(part, Ex::Pow(base, _) if super::tree::positive(base))
            })
    };

    if !grows(&a) || !grows(&b) {
        return None;
    }

    let log = |one: &Ex| add(one.factors().iter().map(|part| ln(part.clone())).collect());
    let made = expand(&sub(log(&a), log(&b)));
    (made != *one).then(|| zeros(&made, x, deep - 1))?
}

// Several logarithms, made one
fn logarithms(one: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    let mut inside = Vec::new();
    let mut rest = Vec::new();

    for term in one.terms() {
        match term.split() {
            (count, Ex::Fun(F::Ln, of)) if count.is_integer() && of.has(x) => {
                inside.push(pow((*of).clone(), Ex::Num(count)));
            }
            _ if term.has(x) => return None,
            _ => rest.push(term.clone()),
        }
    }

    if inside.len() < 2 {
        return None;
    }

    zeros(&sub(mul(inside), exp(neg(add(rest)))), x, deep - 1)
}

// A root alone on its side, both sides then squared
fn root_alone(one: &Ex, x: &Ex, deep: u32) -> Option<Vec<Ex>> {
    let mut found: Option<Ex> = None;
    one.each(&mut |part| {
        if let Ex::Pow(base, power) = part
            && base.has(x)
            && power.num().is_some_and(|p| *p == rat(1, 2))
            && found.as_ref().is_none_or(|own| part.size() > own.size())
        {
            found = Some(part.clone());
        }
    });
    let root = found?;
    let u = Ex::Letter(format!("\u{4}r{deep}").into());
    let of = coefficients(&expand(&one.put(&root, &u)), &u)?;
    let [rest, times] = of.as_slice() else {
        return None;
    };
    let (base, _) = root.power();
    let made = expand(&sub(mul(vec![square(times), base]), square(rest)));
    zeros(&made, x, deep - 1)
}

// The roots found with numbers, from -100 to 100, or all those of a polynomial
fn near(one: &Ex, x: &Ex) -> Option<Vec<f64>> {
    if one.letters().iter().any(|letter| letter != x) {
        return None;
    }

    let mut found: Vec<f64> = Vec::new();

    if let Some(made) =
        Fraction::of(one, Some(x)).filter(|made| made.parts.iter().all(|part| part == x))
    {
        let of: Vec<f64> = coefficients(&made.write(&made.above), x)?
            .iter()
            .map(|one| one.num().map(number))
            .collect::<Option<_>>()?;
        found.extend(
            roots(&of)?
                .into_iter()
                .filter(|(a, b)| b.abs() < 1e-7 * (1.0 + a.abs()))
                .map(|(a, _)| a),
        );
    } else {
        let value = |at: f64| one.value(&|_| at);
        let place = |k: i32| f64::from(k) * 0.05 + 0.0137;

        for k in -2_000..2_000 {
            burn(1);
            let (mut a, mut b) = (place(k), place(k + 1));
            let (mut low, high) = (value(a), value(b));

            if !(low.is_finite() && high.is_finite()) || low.signum() == high.signum() {
                continue;
            }

            for _ in 0..80 {
                let middle = f64::midpoint(a, b);
                let own = value(middle);

                if own.signum() == low.signum() {
                    (a, low) = (middle, own);
                } else {
                    b = middle;
                }
            }

            // A jump to the other side is no zero
            if value(a).abs() < 1e-6 * (1.0 + high.abs()) {
                found.push(f64::midpoint(a, b));
            }

            if found.len() >= 50 {
                break;
            }
        }
    }

    found.sort_by(f64::total_cmp);
    (!found.is_empty() && !halted()).then_some(found)
}

/// system
///
/// Args:    all: expressions that are all to be zero; letters: their letters
/// Returns: each solution, a value for each letter; None when none was found
pub fn system(all: &[Ex], letters: &[Ex]) -> Option<Vec<Vec<Ex>>> {
    if let Some(found) = attempt(|| lines(all, letters)) {
        return Some(found);
    }

    let made = step(all, letters, 6)?;
    Some(
        made.into_iter()
            .map(|one| one.iter().map(simplify).collect::<Vec<_>>())
            .filter(|values: &Vec<Ex>| {
                all.iter().all(|one| {
                    let put = letters
                        .iter()
                        .zip(values)
                        .fold(one.clone(), |made, (letter, value)| made.put(letter, value));
                    match put.constant() {
                        Some(value) => value.abs() < 1e-7,
                        None => simplify(&put).is_zero(),
                    }
                })
            })
            .collect(),
    )
}

// All of the first degree
fn lines(all: &[Ex], letters: &[Ex]) -> Option<Vec<Vec<Ex>>> {
    let mut rows = Vec::new();

    for one in all {
        let mut rest = expand(one);
        let mut row = Vec::new();

        for letter in letters {
            let of = coefficients(&rest, letter).filter(|of| of.len() <= 2)?;
            let own = of.get(1).cloned().unwrap_or_else(|| int(0));

            if letters.iter().any(|letter| own.has(letter)) {
                return None;
            }

            row.push(own);
            rest = of[0].clone();
        }

        row.push(neg(rest));
        rows.push(row);
    }

    match solve_lines(rows, letters.len()) {
        None => (!halted()).then(Vec::new),
        Some(values) => {
            let values: Vec<Ex> = values
                .into_iter()
                .map(|one| one.map(|one| simplify(&one)))
                .collect::<Option<_>>()?;
            Some(vec![values])
        }
    }
}

// One letter from one of them, put in the others
fn step(all: &[Ex], letters: &[Ex], deep: u32) -> Option<Vec<Vec<Ex>>> {
    burn(8);

    if letters.is_empty() {
        return all
            .iter()
            .all(|one| simplify(one).is_zero())
            .then(|| vec![Vec::new()])
            .or(Some(Vec::new()));
    }

    if deep == 0 || all.is_empty() {
        return None;
    }

    // The simplest first: a letter of the first degree
    let mut ways: Vec<(usize, usize, usize)> = Vec::new();

    for (at, one) in all.iter().enumerate() {
        for (nth, letter) in letters.iter().enumerate() {
            if let Some(of) = coefficients(one, letter).filter(|of| of.len() > 1) {
                let plain = usize::from(of[of.len() - 1].constant().is_none());
                ways.push((of.len() * 2 + plain, at, nth));
            }
        }
    }

    ways.sort_unstable();

    for (_, at, nth) in ways {
        let found = attempt(|| {
            let mut made = Vec::new();

            for value in zeros(&all[at], &letters[nth], DEEP)? {
                let value = simplify(&value);
                let others: Vec<Ex> = letters
                    .iter()
                    .enumerate()
                    .filter(|(own, _)| *own != nth)
                    .map(|(_, one)| one.clone())
                    .collect();
                let rest: Vec<Ex> = all
                    .iter()
                    .enumerate()
                    .filter(|(own, _)| *own != at)
                    .map(|(_, one)| expand(&one.put(&letters[nth], &value)))
                    .collect();

                for mut values in step(&rest, &others, deep - 1)? {
                    let own = others
                        .iter()
                        .zip(&values)
                        .fold(value.clone(), |made, (letter, value)| {
                            made.put(letter, value)
                        });
                    values.insert(nth, own);
                    made.push(values);
                }
            }

            Some(made)
        });

        if found.is_some() {
            return found;
        }
    }

    None
}

/// Between
///
/// Usage:  a stretch of numbers, each end None when it has none, and whether it is of it.
#[derive(Debug, Clone, PartialEq)]
pub struct Between {
    pub from: Option<(Ex, bool)>,
    pub to: Option<(Ex, bool)>,
}

/// between
///
/// Args:    one: an expression of x; above: whether it is to be more than zero, or less; touch: or zero itself
/// Returns: where it is, in order; None when it was not found
pub fn between(one: &Ex, x: &Ex, above: bool, touch: bool) -> Option<Vec<Between>> {
    if one.letters().iter().any(|letter| letter != x) {
        return None;
    }

    let zero = match solve(one, x)? {
        Solved::Values(values) if values.iter().all(|value| value.constant().is_some()) => values,
        _ => return None,
    };
    // Where it has no value, or jumps
    let mut breaks = zero.clone();
    let mut inside = Vec::new();
    one.each(&mut |part| match part {
        Ex::Pow(base, power)
            if power
                .num()
                .is_some_and(|p| p.is_negative() || !p.is_integer()) =>
        {
            inside.push((**base).clone())
        }
        Ex::Fun(F::Ln, of) => inside.push((**of).clone()),
        Ex::Fun(F::Tan, _) => inside.push(int(0)),
        Ex::Fun(F::Asin | F::Acos, of) => inside.extend([
            sub((**of).clone(), int(1)),
            add(vec![(**of).clone(), int(1)]),
        ]),
        _ => {}
    });

    for part in inside.iter().filter(|part| part.has(x) || part.is_zero()) {
        match solve(part, x)? {
            Solved::Values(values) if values.iter().all(|value| value.constant().is_some()) => {
                breaks.extend(values)
            }
            _ => return None,
        }
    }

    breaks.sort_by(|a, b| {
        a.constant()
            .unwrap_or(0.0)
            .total_cmp(&b.constant().unwrap_or(0.0))
    });
    breaks.dedup();
    let places: Vec<f64> = breaks.iter().filter_map(Ex::constant).collect();
    let good = |at: f64| {
        let value = one.value(&|_| at);
        value.is_finite() && (value > 0.0) == above && value != 0.0
    };
    let counted = |at: usize| {
        touch && zero.contains(&breaks[at]) || {
            // A place that is no zero, but where it has the right sign
            !zero.contains(&breaks[at]) && good(places[at])
        }
    };
    let mut made: Vec<Between> = Vec::new();

    for at in 0..=places.len() {
        let middle = match (at.checked_sub(1).map(|at| places[at]), places.get(at)) {
            (Some(a), Some(b)) => f64::midpoint(a, *b),
            (Some(a), None) => a + 1.0,
            (None, Some(b)) => b - 1.0,
            (None, None) => 0.37,
        };
        let from = at.checked_sub(1);

        if good(middle) {
            let start = from.map(|own| (breaks[own].clone(), counted(own)));
            let end = (at < places.len()).then(|| (breaks[at].clone(), counted(at)));
            // It goes on from the one before when their place is of both
            match made.last_mut() {
                Some(last) if start.as_ref().is_some_and(|(_, own)| *own) && last.to == start => {
                    last.to = end
                }
                _ => made.push(Between {
                    from: start,
                    to: end,
                }),
            }
        } else if at < places.len() && counted(at) {
            let next = places
                .get(at + 1)
                .map_or(places[at] + 1.0, |next| f64::midpoint(places[at], *next));

            // A place alone
            if !good(next) {
                let own = Some((breaks[at].clone(), true));
                made.push(Between {
                    from: own.clone(),
                    to: own,
                });
            }
        }
    }

    Some(made)
}
