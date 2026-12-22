// Derivatives, integrals and sums of exact expressions (docs/specs/plots-and-algebra.md, item 29).
// Derivation is by rules, and always answers. An integral is looked for in turn as a sum, a known one, a fraction cut
// in simple ones, a change of letter, and by parts; whatever way found it, it is derived back and tried against what
// was asked, and refused when it is not that.

use num_traits::Signed;

use super::poly::{
    coefficients, from_coefficients, simple_parts, simplify, solve_lines, tidy, together,
};
use super::tree::{
    Ex, F, add, attempt, burn, differ, div, exp, expand, frac, fun, halted, int, ln, mul, neg, pow,
    rat, sqrt, square, sub,
};

// How deep an integral looks for another in it
const DEEP: u32 = 6;

/// derive
///
/// Args:    one: an expression; x: a letter
/// Returns: its derivative
pub fn derive(one: &Ex, x: &Ex) -> Ex {
    burn(1);

    if one == x {
        return int(1);
    }

    if halted() || !one.has(x) {
        return int(0);
    }

    match one {
        Ex::Add(terms) => add(terms.iter().map(|term| derive(term, x)).collect()),
        Ex::Mul(parts) => add((0..parts.len())
            .filter(|at| parts[*at].has(x))
            .map(|at| {
                let mut made = parts.to_vec();
                made[at] = derive(&parts[at], x);
                mul(made)
            })
            .collect()),
        Ex::Pow(base, power) => {
            let (base, power) = (&**base, &**power);

            if !power.has(x) {
                let less = sub(power.clone(), int(1));
                return mul(vec![
                    power.clone(),
                    pow(base.clone(), less),
                    derive(base, x),
                ]);
            }

            let rate = add(vec![
                mul(vec![derive(power, x), ln(base.clone())]),
                mul(vec![
                    power.clone(),
                    derive(base, x),
                    pow(base.clone(), int(-1)),
                ]),
            ]);
            mul(vec![one.clone(), rate])
        }
        Ex::Fun(f, of) => {
            let inner = derive(of, x);
            let of = (**of).clone();
            let own = match f {
                F::Sin => fun(F::Cos, of),
                F::Cos => neg(fun(F::Sin, of)),
                F::Tan => pow(fun(F::Cos, of), int(-2)),
                F::Asin => pow(sub(int(1), square(&of)), frac(-1, 2)),
                F::Acos => neg(pow(sub(int(1), square(&of)), frac(-1, 2))),
                F::Atan => pow(add(vec![int(1), square(&of)]), int(-1)),
                F::Ln => pow(of, int(-1)),
                F::Abs => div(of.clone(), fun(F::Abs, of)),
            };
            mul(vec![own, inner])
        }
        _ => int(0),
    }
}

/// integrate
///
/// Args:    one: an expression; x: a letter
/// Returns: an expression whose derivative it is; None when none was found
pub fn integrate(one: &Ex, x: &Ex) -> Option<Ex> {
    let found = attempt(|| search(one, x, DEEP))?;
    let made = simplify(&found);
    // A number added is no part of it
    let made = add(made
        .terms()
        .iter()
        .filter(|term| term.has(x))
        .cloned()
        .collect());
    [made, found]
        .into_iter()
        .find(|made| !differ(&derive(made, x), one))
}

fn search(one: &Ex, x: &Ex, deep: u32) -> Option<Ex> {
    burn(4);

    if deep == 0 || halted() {
        return None;
    }

    if !one.has(x) {
        return Some(mul(vec![one.clone(), x.clone()]));
    }

    // What has no x comes out
    let (out, own): (Vec<Ex>, Vec<Ex>) =
        one.factors().iter().cloned().partition(|part| !part.has(x));

    if !out.is_empty() {
        return Some(mul(vec![mul(out), search(&mul(own), x, deep)?]));
    }

    if let Some(found) = known(one, x) {
        return Some(found);
    }

    if let Ex::Add(terms) = one {
        let each = attempt(|| {
            terms
                .iter()
                .map(|term| search(term, x, deep))
                .collect::<Option<Vec<_>>>()
                .map(add)
        });

        if each.is_some() {
            return each;
        }
    }

    let ways: [&dyn Fn() -> Option<Ex>; 9] = [
        &|| beside_root(one, x),
        &|| fraction(one, x),
        &|| waves(one, x, deep),
        &|| guessed(one, x),
        &|| by_letter(one, x, deep),
        &|| {
            let open = expand(one);
            (open != *one && matches!(open, Ex::Add(_))).then(|| search(&open, x, deep - 1))?
        },
        &|| by_parts(one, x, deep),
        &|| half_tangent(one, x, deep),
        &|| {
            let other = simplify(one);
            (other != *one).then(|| search(&other, x, deep - 1))?
        },
    ];
    ways.iter().find_map(attempt)
}

// a and b of an angle a x + b
fn line(of: &Ex, x: &Ex) -> Option<(Ex, Ex)> {
    let parts = coefficients(of, x)?;
    (parts.len() == 2).then(|| (parts[1].clone(), parts[0].clone()))
}

// A single function or power of a x + b
fn known(one: &Ex, x: &Ex) -> Option<Ex> {
    if one == x {
        return Some(mul(vec![frac(1, 2), square(x)]));
    }

    match one {
        Ex::Fun(f, of) => {
            let (a, _) = line(of, x)?;
            let u = (**of).clone();
            let beside = |sign: i64| sqrt(add(vec![int(1), mul(vec![int(sign), square(&u)])]));
            let own = match f {
                F::Sin => neg(fun(F::Cos, u)),
                F::Cos => fun(F::Sin, u),
                F::Tan => neg(ln(fun(F::Abs, fun(F::Cos, u)))),
                F::Ln => sub(mul(vec![u.clone(), ln(u.clone())]), u),
                F::Asin => add(vec![mul(vec![u.clone(), one.clone()]), beside(-1)]),
                F::Acos => sub(mul(vec![u.clone(), one.clone()]), beside(-1)),
                F::Atan => sub(
                    mul(vec![u.clone(), one.clone()]),
                    mul(vec![frac(1, 2), ln(add(vec![int(1), square(&u)]))]),
                ),
                F::Abs => mul(vec![frac(1, 2), u, one.clone()]),
            };
            Some(div(own, a))
        }
        Ex::Pow(base, power) if !base.has(x) => {
            let (a, _) = line(power, x)?;
            Some(div(one.clone(), mul(vec![a, ln((**base).clone())])))
        }
        Ex::Pow(base, power) if !power.has(x) => {
            if let Some((a, _)) = line(base, x) {
                let own = if power.whole() == Some(-1) {
                    ln(fun(F::Abs, (**base).clone()))
                } else {
                    let more = add(vec![(**power).clone(), int(1)]);
                    div(pow((**base).clone(), more.clone()), more)
                };
                return Some(div(own, a));
            }

            // 1 / cos² and 1 / sin²
            if power.whole() == Some(-2)
                && let Ex::Fun(f @ (F::Sin | F::Cos), of) = &**base
                && let Some((a, _)) = line(of, x)
            {
                let tan = fun(F::Tan, (**of).clone());
                let own = if *f == F::Cos {
                    tan
                } else {
                    neg(pow(tan, int(-1)))
                };
                return Some(div(own, a));
            }

            root_of_square(base, power, x)
        }
        _ => None,
    }
}

// The root of a x² + b x + c, or one over it
fn root_of_square(base: &Ex, power: &Ex, x: &Ex) -> Option<Ex> {
    let half = *power.num()? == rat(1, 2);

    if !half && *power.num()? != rat(-1, 2) {
        return None;
    }

    let parts = coefficients(base, x).filter(|parts| parts.len() == 3)?;
    let [c, b, a] = [&parts[0], &parts[1], &parts[2]];
    let sign = a.constant()?.signum();
    // a (x + m)² + left
    let m = div(b.clone(), mul(vec![int(2), a.clone()]));
    let left = simplify(&sub(c.clone(), mul(vec![a.clone(), square(&m)])));
    let u = add(vec![x.clone(), m]);
    let root = sqrt(base.clone());
    let side = sqrt(mul(vec![int(sign as i64), a.clone()]));
    let one_over = if sign < 0.0 {
        div(
            fun(
                F::Asin,
                mul(vec![
                    side.clone(),
                    u.clone(),
                    pow(left.clone(), frac(-1, 2)),
                ]),
            ),
            side,
        )
    } else {
        let inside = add(vec![mul(vec![side.clone(), u.clone()]), root.clone()]);
        div(ln(fun(F::Abs, inside)), side)
    };

    Some(if half {
        mul(vec![
            frac(1, 2),
            add(vec![mul(vec![u, root]), mul(vec![left, one_over])]),
        ])
    } else {
        one_over
    })
}

// P(x) √(a x² + b x + c), or P over it: Q(x) times the root, and a number of what one over the root gives
fn beside_root(one: &Ex, x: &Ex) -> Option<Ex> {
    let at = one.factors().iter().position(|part| {
        matches!(part, Ex::Pow(_, power) if power.num().is_some_and(|p| *p == rat(1, 2) || *p == rat(-1, 2)))
    })?;
    let Ex::Pow(inside, power) = &one.factors()[at] else {
        return None;
    };
    let r = coefficients(inside, x).filter(|parts| parts.len() == 3)?;
    let mut rest = one.factors().to_vec();
    rest.remove(at);

    if power.num().is_some_and(Signed::is_positive) {
        rest.push((**inside).clone());
    }

    // P = Q' R + Q R' / 2 + last
    let of = coefficients(&mul(rest), x)?;
    let count = of.len().max(2) - 1;
    let rows = (0..=count)
        .map(|k| {
            let mut row: Vec<Ex> = (0..count)
                .map(|n| {
                    let own = |j: usize| {
                        let part = r.get(j).cloned().unwrap_or_else(|| int(0));
                        // n x^(n - 1) R, and x^n R' / 2
                        mul(vec![frac((2 * n + j) as i64, 2), part])
                    };
                    (k + 1).checked_sub(n).map_or_else(|| int(0), own)
                })
                .collect();
            row.push(int(i64::from(k == 0)));
            row.push(of.get(k).cloned().unwrap_or_else(|| int(0)));
            row
        })
        .collect();
    let values: Vec<Ex> = solve_lines(rows, count + 1)?
        .into_iter()
        .collect::<Option<_>>()?;
    let over = root_of_square(inside, &frac(-1, 2), x)?;
    Some(add(vec![
        mul(vec![
            from_coefficients(&values[..count], x),
            sqrt((**inside).clone()),
        ]),
        mul(vec![values[count].clone(), over]),
    ]))
}

// A fraction of the sine and the cosine of one angle, by the tangent of half of it
fn half_tangent(one: &Ex, x: &Ex, deep: u32) -> Option<Ex> {
    let mut angle = None;
    one.each(&mut |part| {
        if let Ex::Fun(F::Sin | F::Cos, of) = part {
            angle = Some((**of).clone());
        }
    });
    let angle = angle?;
    let (a, _) = line(&angle, x)?;
    let t = Ex::Letter(format!("\u{1}t{deep}").into());
    let over = pow(add(vec![int(1), square(&t)]), int(-1));
    let made = mul(vec![
        one.put(
            &fun(F::Sin, angle.clone()),
            &mul(vec![int(2), t.clone(), over.clone()]),
        )
        .put(
            &fun(F::Cos, angle.clone()),
            &mul(vec![sub(int(1), square(&t)), over.clone()]),
        ),
        int(2),
        over,
        pow(a, int(-1)),
    ]);

    if made.has(x) {
        return None;
    }

    let found = search(&together(&made)?, &t, deep - 1)?;
    Some(found.put(&t, &fun(F::Tan, mul(vec![frac(1, 2), angle]))))
}

// A fraction of polynomials of x
fn fraction(one: &Ex, x: &Ex) -> Option<Ex> {
    let parts = simple_parts(one, x)?;
    let whole = parts.len() == 1 && parts[0].1.is_one();
    let mut made = Vec::new();

    for (above, below, times) in parts {
        if below.is_one() {
            if whole && above == *one {
                return None;
            }

            let of = coefficients(&above, x)?;
            made.extend(of.iter().enumerate().map(|(at, one)| {
                mul(vec![
                    one.clone(),
                    frac(1, at as i64 + 1),
                    pow(x.clone(), int(at as i64 + 1)),
                ])
            }));
            continue;
        }

        let of = coefficients(&below, x)?;
        let times_less = int(1 - i64::from(times));

        if of.len() == 2 {
            made.push(if times == 1 {
                mul(vec![
                    above,
                    ln(fun(F::Abs, below)),
                    pow(of[1].clone(), int(-1)),
                ])
            } else {
                div(
                    mul(vec![above, pow(below, times_less.clone())]),
                    mul(vec![of[1].clone(), times_less]),
                )
            });
            continue;
        }

        if of.len() == 3 {
            made.push(over_square(&above, &below, &of, times, x)?);
            continue;
        }

        // x⁴ - 3 and the like, by the square of x
        made.push(over_double(&above, &below, &of, times, x)?);
    }

    Some(add(made))
}

// (p x + q) / (a x² + b x + c)^times
fn over_square(above: &Ex, below: &Ex, of: &[Ex], times: u32, x: &Ex) -> Option<Ex> {
    let [c, b, a] = [&of[0], &of[1], &of[2]];
    let over = coefficients(above, x)?;
    let p = over.get(1).cloned().unwrap_or_else(|| int(0));
    let q = over[0].clone();
    // p/2a of the slope of what is below, and what is left
    let share = div(p.clone(), mul(vec![int(2), a.clone()]));
    let left = tidy(&sub(q, mul(vec![share.clone(), b.clone()])));
    let first = if times == 1 {
        let inside =
            if discriminant(a, b, c).constant().is_some_and(|d| d < 0.0) && !a.is_negative() {
                below.clone()
            } else {
                fun(F::Abs, below.clone())
            };
        mul(vec![share, ln(inside)])
    } else {
        let less = int(1 - i64::from(times));
        div(mul(vec![share, pow(below.clone(), less.clone())]), less)
    };

    if left.is_zero() {
        return Some(first);
    }

    Some(add(vec![
        first,
        mul(vec![left, one_over_square(below, [a, b, c], times, x)?]),
    ]))
}

fn discriminant(a: &Ex, b: &Ex, c: &Ex) -> Ex {
    tidy(&sub(square(b), mul(vec![int(4), a.clone(), c.clone()])))
}

fn one_over_square(below: &Ex, [a, b, c]: [&Ex; 3], times: u32, x: &Ex) -> Option<Ex> {
    // 4ac - b²
    let gap = neg_tidy(&discriminant(a, b, c));
    let slope = add(vec![mul(vec![int(2), a.clone(), x.clone()]), b.clone()]);

    if times > 1 {
        let n = i64::from(times - 1);
        let first = div(
            slope,
            mul(vec![int(n), gap.clone(), pow(below.clone(), int(n))]),
        );
        let rest = one_over_square(below, [a, b, c], times - 1, x)?;
        return Some(add(vec![
            first,
            mul(vec![
                int(2 * (2 * n - 1)),
                a.clone(),
                rest,
                pow(int(n), int(-1)),
                pow(gap, int(-1)),
            ]),
        ]));
    }

    let above_zero = match gap.constant() {
        Some(value) => value > 0.0,
        // Of letters: held above zero only when each is
        None => super::tree::positive(&gap) || super::tree::at_least_zero(&gap),
    };

    if above_zero {
        let root = sqrt(gap);
        return Some(mul(vec![
            int(2),
            pow(root.clone(), int(-1)),
            fun(F::Atan, simplify(&div(slope, root))),
        ]));
    }

    let wide = neg_tidy(&gap);

    if !wide.constant().is_some_and(|value| value > 0.0) && !super::tree::at_least_zero(&wide) {
        return None;
    }

    let root = sqrt(wide);
    let inside = div(
        sub(slope.clone(), root.clone()),
        add(vec![slope, root.clone()]),
    );
    Some(div(ln(fun(F::Abs, inside)), root))
}

fn neg_tidy(one: &Ex) -> Ex {
    tidy(&neg(one.clone()))
}

// Below, a x⁴ + b x² + c: cut in two of the second degree, by roots
fn over_double(above: &Ex, below: &Ex, of: &[Ex], times: u32, x: &Ex) -> Option<Ex> {
    if times != 1 || of.len() != 5 || !of[1].is_zero() || !of[3].is_zero() {
        return None;
    }

    let [c, b, a] = [0, 2, 4].map(|at| div(of[at].clone(), of[4].clone()));
    let _ = a;
    let wide = expand(&sub(square(&b), mul(vec![int(4), c.clone()])));
    let cuts = if wide.constant()? >= 0.0 {
        // (x² - r)(x² - s)
        let root = sqrt(wide);
        [1, -1].map(|sign| {
            let r = mul(vec![
                frac(1, 2),
                sub(mul(vec![int(sign), root.clone()]), b.clone()),
            ]);
            sub(square(x), expand(&r))
        })
    } else {
        // (x² + √c + x √(2√c - b)) and its other
        let root = sqrt(c);
        let middle = sqrt(expand(&sub(mul(vec![int(2), root.clone()]), b)));
        [1, -1].map(|sign| {
            add(vec![
                square(x),
                mul(vec![int(sign), middle.clone(), x.clone()]),
                root.clone(),
            ])
        })
    };
    // (p x + q) over each, found from its value: above = (p x + q) other + (r x + s) own
    let over = coefficients(above, x)?;
    let (first, second) = (coefficients(&cuts[0], x)?, coefficients(&cuts[1], x)?);
    let columns = [&second, &second, &first, &first];
    let rows = (0..4)
        .map(|at: usize| {
            let mut row: Vec<Ex> = columns
                .iter()
                .enumerate()
                .map(|(nth, one)| {
                    at.checked_sub(nth % 2)
                        .and_then(|at| one.get(at))
                        .cloned()
                        .unwrap_or_else(|| int(0))
                })
                .collect();
            row.push(over.get(at).cloned().unwrap_or_else(|| int(0)));
            row
        })
        .collect();
    let values: Vec<Ex> = solve_lines(rows, 4)?.into_iter().collect::<Option<_>>()?;
    let _ = below;
    let each = [(0, &cuts[0], &first), (2, &cuts[1], &second)].map(|(at, cut, own)| {
        let above = add(vec![
            values[at].clone(),
            mul(vec![values[at + 1].clone(), x.clone()]),
        ]);
        let mut own = own.clone();
        own.resize(3, int(0));
        over_square(&above, cut, &own, 1, x)
    });
    let [one, two] = each;
    Some(div(add(vec![one?, two?]), of[4].clone()))
}

// Products of sines and cosines, written as a sum of them: sin² is (1 - cos(2x)) / 2
fn waves(one: &Ex, x: &Ex, deep: u32) -> Option<Ex> {
    let mut met = 0;

    for factor in one.factors() {
        let (base, power) = factor.power();

        if let Ex::Fun(f @ (F::Sin | F::Cos | F::Tan), of) = &base {
            line(of, x)?;
            let times = power.whole()?;

            if *f == F::Tan && times > 1 && one.factors().len() == 1 {
                // tan² is the slope of tan, less one
                let less = pow(base.clone(), int(times - 2));
                let slope = derive(&base, x);
                let first = div(
                    pow(base.clone(), int(times - 1)),
                    mul(vec![int(times - 1), derive(of, x)]),
                );
                let _ = slope;
                return Some(sub(first, search(&less, x, deep - 1)?));
            }

            if *f == F::Tan || times < 0 {
                return None;
            }

            met += times;
        }
    }

    if !(2..=16).contains(&met) {
        return None;
    }

    search(&wave_sum(one)?, x, deep - 1)
}

/// The products of sines and cosines of a product, made a sum of single ones.
pub fn wave_sum(one: &Ex) -> Option<Ex> {
    let mut rest = Vec::new();
    // A sum of sines (true) and cosines of angles, each with its number
    let mut made: Vec<(Ex, bool, Ex)> = vec![(int(1), false, int(0))];

    for factor in one.factors() {
        let (base, power) = factor.power();
        match &base {
            Ex::Fun(f @ (F::Sin | F::Cos), of) if power.whole().is_some_and(|n| n > 0) => {
                for _ in 0..power.whole()? {
                    let mut next: Vec<(Ex, bool, Ex)> = Vec::new();

                    for (count, sine, angle) in &made {
                        burn(2);
                        let half = mul(vec![frac(1, 2), count.clone()]);
                        let (more, less) = (
                            add(vec![angle.clone(), (**of).clone()]),
                            sub(angle.clone(), (**of).clone()),
                        );
                        let mut keep = |count: Ex, sine: bool, angle: Ex| match next
                            .iter_mut()
                            .find(|(_, s, a)| *s == sine && *a == angle)
                        {
                            Some(own) => own.0 = add(vec![own.0.clone(), count]),
                            None => next.push((count, sine, angle)),
                        };
                        match (sine, *f == F::Sin) {
                            (false, false) => {
                                keep(half.clone(), false, more);
                                keep(half, false, less);
                            }
                            (true, false) => {
                                keep(half.clone(), true, more);
                                keep(half, true, less);
                            }
                            (false, true) => {
                                keep(half.clone(), true, more);
                                keep(neg(half), true, less);
                            }
                            (true, true) => {
                                keep(half.clone(), false, less);
                                keep(neg(half), false, more);
                            }
                        }
                    }

                    made = next;
                }
            }
            _ => rest.push(factor.clone()),
        }
    }

    let rest = mul(rest);
    Some(add(made
        .into_iter()
        .map(|(count, sine, angle)| {
            mul(vec![
                count,
                rest.clone(),
                fun(if sine { F::Sin } else { F::Cos }, angle),
            ])
        })
        .collect()))
}

// A polynomial times e^(a x), sin(b x) or cos(b x): the answer has the same shape, its numbers are found
fn guessed(one: &Ex, x: &Ex) -> Option<Ex> {
    let mut power = int(0);
    let mut wave = None;
    let mut rest = Vec::new();

    for factor in one.factors() {
        match factor {
            Ex::Pow(base, own) if !base.has(x) => {
                line(own, x)?;
                power = add(vec![
                    power,
                    mul(vec![(**own).clone(), ln((**base).clone())]),
                ]);
            }
            Ex::Fun(F::Sin | F::Cos, of) if wave.is_none() => {
                line(of, x)?;
                wave = Some((**of).clone());
            }
            _ => rest.push(factor.clone()),
        }
    }

    if power.is_zero() && wave.is_none() {
        return None;
    }

    let of = coefficients(&mul(rest), x)?;
    let growth = exp(power.clone());
    let shapes = match &wave {
        Some(of) => vec![fun(F::Sin, of.clone()), fun(F::Cos, of.clone())],
        None => vec![int(1)],
    };
    let rate = derive(&power, x);
    let turn = wave.as_ref().map_or_else(|| int(0), |of| derive(of, x));
    let count = of.len();
    let unknowns = count * shapes.len();
    // The slope of x^n shape e^(a x), as numbers of each x^k and shape
    let mut rows = vec![vec![int(0); unknowns + 1]; unknowns];

    for (s, _) in shapes.iter().enumerate() {
        for n in 0..count {
            let column = s * count + n;
            let mut give = |shape: usize, k: usize, value: Ex| {
                let own = &mut rows[shape * count + k][column];
                *own = add(vec![own.clone(), value]);
            };
            give(s, n, rate.clone());

            if n > 0 {
                give(s, n - 1, int(n as i64));
            }

            if shapes.len() == 2 {
                // The slope of the sine is the cosine, that of the cosine less the sine
                give(
                    1 - s,
                    n,
                    if s == 0 {
                        turn.clone()
                    } else {
                        neg(turn.clone())
                    },
                );
            }
        }
    }

    let own = shapes
        .iter()
        .position(|shape| one.factors().contains(shape))
        .unwrap_or(0);

    for (n, value) in of.iter().enumerate() {
        rows[own * count + n][unknowns] = value.clone();
    }

    let values: Vec<Ex> = solve_lines(rows, unknowns)?
        .into_iter()
        .collect::<Option<_>>()?;
    Some(mul(vec![
        growth,
        add(shapes
            .iter()
            .enumerate()
            .map(|(s, shape)| {
                mul(vec![
                    shape.clone(),
                    from_coefficients(&values[s * count..(s + 1) * count], x),
                ])
            })
            .collect()),
    ]))
}

// A part of it taken for a letter, when nothing of x is left: x e^(x²) by x²
fn by_letter(one: &Ex, x: &Ex, deep: u32) -> Option<Ex> {
    let mut parts: Vec<Ex> = Vec::new();
    one.each(&mut |part| {
        if part != x && part != one && part.has(x) && !parts.contains(part) && parts.len() < 12 {
            parts.push(part.clone());
        }
    });
    // The largest first: what is inside it goes with it
    parts.sort_by_key(|part| std::cmp::Reverse(part.size()));
    let u = Ex::Letter(format!("\u{1}{deep}").into());

    parts.iter().find_map(|part| {
        attempt(|| {
            let slope = derive(part, x);
            let share = div(one.clone(), slope);
            let looked = |share: &Ex| {
                let made = put_powers(share, part, &u);
                (!made.has(x)).then_some(made)
            };
            let mut made = looked(&share);

            if made.is_none() {
                made = looked(&together(&share)?);
            }

            if made.is_none() {
                // x written by it, when it is a line or a root of one
                let back = turned(part, &u, x)?;
                let whole = put_powers(&share, part, &u).put(x, &back);
                made = Some(simplify(&whole)).filter(|made| !made.has(x));
            }

            let made = made?;

            // The same thing by another name leads nowhere
            if made.put(&u, x) == *one {
                return None;
            }

            let found = search(&made, &u, deep - 1)?;
            Some(found.put(&u, part))
        })
    })
}

// It with each power of a part changed for that of a letter: x⁴ by x² is u²
fn put_powers(one: &Ex, part: &Ex, by: &Ex) -> Ex {
    if one == part {
        return by.clone();
    }

    if let (base, power) = one.power()
        && let (own, unit) = part.power()
        && base == own
        && !unit.is_one()
    {
        let times = tidy(&div(power, unit));

        if times.num().is_some_and(|times| times.is_integer()) {
            return pow(by.clone(), times);
        }
    }

    one.map(&mut |inner| put_powers(inner, part, by))
}

// x from u = part, for a power of a line
fn turned(part: &Ex, u: &Ex, x: &Ex) -> Option<Ex> {
    let (base, power) = part.power();
    let (a, b) = line(&base, x)?;
    let inner = pow(u.clone(), pow(power, int(-1)));
    Some(div(sub(inner, b), a))
}

// ∫ u v' = u v - ∫ u' v, u a logarithm or an arc, whose slope is simpler
fn by_parts(one: &Ex, x: &Ex, deep: u32) -> Option<Ex> {
    let factors = one.factors();
    let at = factors.iter().position(|factor| {
        let (base, power) = factor.power();
        matches!(base, Ex::Fun(F::Ln | F::Asin | F::Acos | F::Atan, _))
            && power.whole().is_some_and(|n| n > 0)
    })?;
    let first = factors[at].clone();
    let mut rest = factors.to_vec();
    rest.remove(at);
    let second = search(&mul(rest), x, deep - 1)?;
    let slope = mul(vec![second.clone(), derive(&first, x)]);
    let slope = together(&slope)
        .filter(|made| made.size() < slope.size())
        .unwrap_or(slope);
    Some(sub(mul(vec![first, second]), search(&slope, x, deep - 1)?))
}

/// total
///
/// Args:    one: a term; k: its letter; from: where it starts; to: where it ends, None for never
/// Returns: the sum of them all, when it has a closed form
pub fn total(one: &Ex, k: &Ex, from: &Ex, to: Option<&Ex>) -> Option<Ex> {
    if !one.has(k) {
        let to = to?;
        return Some(mul(vec![
            one.clone(),
            add(vec![to.clone(), neg(from.clone()), int(1)]),
        ]));
    }

    let open = expand(one);

    if let Ex::Add(terms) = &open {
        let each = attempt(|| {
            terms
                .iter()
                .map(|term| total(term, k, from, to))
                .collect::<Option<Vec<_>>>()
                .map(add)
        });

        if each.is_some() {
            return each.map(|sum| simplify(&sum));
        }
    }

    attempt(|| growing(&open, k, from, to))
        .or_else(|| attempt(|| endless(&open, k, from, to)))
        .or_else(|| attempt(|| telescoped(one, k, from, to)))
        .map(|sum| simplify(&sum))
}

// A polynomial of k times r^k: what adds up to it has the same shape
fn growing(one: &Ex, k: &Ex, from: &Ex, to: Option<&Ex>) -> Option<Ex> {
    let mut rate = Vec::new();
    let mut rest = Vec::new();

    for factor in one.factors() {
        match factor {
            Ex::Pow(base, power) if !base.has(k) && power.has(k) => {
                let (a, b) = line(power, k)?;
                rate.push(pow((**base).clone(), a));
                rest.push(pow((**base).clone(), b));
            }
            _ => rest.push(factor.clone()),
        }
    }

    let r = mul(rate);
    let of = coefficients(&mul(rest), k)?;
    // S(k + 1) - S(k) = p(k) r^k, S = q(k) r^k: r q(k + 1) - q(k) = p(k)
    let plain = r.is_one();
    let count = of.len() + usize::from(plain);
    let next = add(vec![k.clone(), int(1)]);
    let columns: Vec<Vec<Ex>> = (usize::from(plain)..count)
        .map(|n| {
            let n = int(n as i64);
            let step = sub(
                mul(vec![r.clone(), pow(next.clone(), n.clone())]),
                pow(k.clone(), n),
            );
            coefficients(&step, k)
        })
        .collect::<Option<_>>()?;
    let rows = (0..of.len())
        .map(|at| {
            let part = |one: &[Ex]| one.get(at).cloned().unwrap_or_else(|| int(0));
            columns
                .iter()
                .map(|one| part(one))
                .chain([part(&of)])
                .collect()
        })
        .collect();
    let mut values: Vec<Ex> = solve_lines(rows, columns.len())?
        .into_iter()
        .collect::<Option<_>>()?;

    if plain {
        values.insert(0, int(0));
    }

    let sum = |at: &Ex| {
        mul(vec![
            from_coefficients(&values, k).put(k, at),
            pow(r.clone(), at.clone()),
        ])
    };

    match to {
        Some(to) => Some(sub(sum(&add(vec![to.clone(), int(1)])), sum(from))),
        // It goes to nothing only when each is less than the one before
        None => {
            let small = r.constant()?.abs() < 1.0;
            small.then(|| neg(sum(from)))
        }
    }
}

// Σ 1/k², Σ 1/k⁴…, and the logarithm of 2
fn endless(one: &Ex, k: &Ex, from: &Ex, to: Option<&Ex>) -> Option<Ex> {
    if to.is_some() {
        return None;
    }

    let start = from.whole().filter(|n| (1..=50).contains(n))?;
    let less = |all: Ex, one: &Ex| {
        add((1..start)
            .map(|n| neg(one.put(k, &int(n))))
            .chain([all])
            .collect())
    };
    let (count, own) = one.split();
    let count = Ex::Num(count);
    let mut turning = false;
    let mut power = None;

    for factor in own.factors() {
        match factor {
            Ex::Pow(base, times) if **base == *k => power = times.whole(),
            Ex::Pow(base, times)
                if base.whole() == Some(-1)
                    && line(times, k).is_some_and(|(a, b)| a.is_one() && b.is_zero()) =>
            {
                turning = true;
            }
            _ => return None,
        }
    }

    let power = -power?;
    let zeta = |n: i64| {
        Some(match n {
            2 => mul(vec![frac(1, 6), pow(Ex::Pi, int(2))]),
            4 => mul(vec![frac(1, 90), pow(Ex::Pi, int(4))]),
            6 => mul(vec![frac(1, 945), pow(Ex::Pi, int(6))]),
            8 => mul(vec![frac(1, 9450), pow(Ex::Pi, int(8))]),
            _ => return None,
        })
    };
    let all = match (turning, power) {
        (true, 1) => neg(ln(int(2))),
        // Σ (-1)^k / k^n is (2^(1-n) - 1) ζ(n)
        (true, n) => mul(vec![sub(pow(int(2), int(1 - n)), int(1)), zeta(n)?]),
        (false, n) => zeta(n)?,
    };
    Some(less(mul(vec![count, all]), one))
}

// 1/k - 1/(k + 1): what one takes the next gives
fn telescoped(one: &Ex, k: &Ex, from: &Ex, to: Option<&Ex>) -> Option<Ex> {
    let parts = simple_parts(one, k)?;
    // Each over (k + shift)^times, with its number
    let mut found: Vec<(Ex, i64, u32)> = Vec::new();

    for (above, below, times) in parts {
        let (a, b) = line(&below, k)?;
        let shift = div(b, a.clone()).whole()?;
        found.push((div(above, pow(a, int(i64::from(times)))), shift, times));
    }

    if found.iter().any(|(above, _, _)| above.has(k)) {
        return None;
    }

    let mut made = Vec::new();
    let mut powers: Vec<u32> = found.iter().map(|(_, _, times)| *times).collect();
    powers.sort_unstable();
    powers.dedup();

    for power in powers {
        let own: Vec<&(Ex, i64, u32)> = found
            .iter()
            .filter(|(_, _, times)| *times == power)
            .collect();

        // They leave nothing far away only when their numbers add up to zero
        if !expand(&add(own
            .iter()
            .map(|(above, _, _)| above.clone())
            .collect()))
        .is_zero()
        {
            return None;
        }

        let last = own.iter().map(|(_, shift, _)| *shift).max()?;
        let first = own.iter().map(|(_, shift, _)| *shift).min()?;

        if last - first > 60 || from.whole().is_some_and(|start| start + first <= 0) {
            return None;
        }

        for (above, shift, _) in own {
            let over = |at: &Ex, by: i64| {
                mul(vec![
                    above.clone(),
                    pow(add(vec![at.clone(), int(by)]), int(-i64::from(power))),
                ])
            };
            made.extend((*shift..last).map(|by| over(from, by)));

            if let Some(to) = to {
                made.extend((*shift..last).map(|by| neg(over(to, by + 1))));
            }
        }
    }

    Some(add(made))
}
