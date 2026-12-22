// Complex numbers (docs/specs/plots-and-algebra.md, item 33). In an expression i is the square root of -1, a power as
// any other, so that i² is -1 by the rules of powers alone. Here are what says whether an expression has it, its real
// and imaginary parts, the solutions of a polynomial that has no real one, and the same maths by numbers, against
// which what is found exactly is checked. The letters stand for real numbers, as everywhere in the algebra.

use super::poly::{Fraction, coefficients, factors, simplify, tidy};
use super::tree::{
    Ex, F, add, at_least_zero, attempt, burn, div, exp, expand, frac, fun, halted, imaginary, int,
    ln, met, mul, neg, pow, sqrt, square, sub,
};

/// C
///
/// Usage:  a complex number: its real part, then its imaginary one. NaN where a calculation has no result.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct C(pub f64, pub f64);

impl C {
    const NONE: C = C(f64::NAN, f64::NAN);

    pub fn plus(self, other: C) -> C {
        C(self.0 + other.0, self.1 + other.1)
    }

    pub fn minus(self, other: C) -> C {
        C(self.0 - other.0, self.1 - other.1)
    }

    pub fn by(self, other: C) -> C {
        // A real one has no other part: 0 times what is infinite is no number
        if self.1 == 0.0 {
            return C(self.0 * other.0, self.0 * other.1);
        }

        if other.1 == 0.0 {
            return C(self.0 * other.0, self.1 * other.0);
        }

        C(
            self.0 * other.0 - self.1 * other.1,
            self.0 * other.1 + self.1 * other.0,
        )
    }

    /// Divided by another, scaled first so that no square is too large.
    pub fn over(self, other: C) -> C {
        let size = other.0.abs().max(other.1.abs());

        if size == 0.0 {
            return C::NONE;
        }

        let (c, d) = (other.0 / size, other.1 / size);
        let long = (c * c + d * d) * size;
        let made = self.by(C(c, -d));
        C(made.0 / long, made.1 / long)
    }

    pub fn size(self) -> f64 {
        self.0.hypot(self.1)
    }

    /// Its angle, from -π to π, π for a number below zero.
    pub fn angle(self) -> f64 {
        // -0.0 is on the same side as 0: the angle of -4 is π
        (self.1 + 0.0).atan2(self.0)
    }

    pub fn exp(self) -> C {
        let long = self.0.exp();
        C(
            long * self.1.cos(),
            if self.1 == 0.0 {
                0.0
            } else {
                long * self.1.sin()
            },
        )
    }

    pub fn ln(self) -> C {
        if self.size() == 0.0 {
            return C::NONE;
        }

        C(self.size().ln(), self.angle())
    }

    pub fn sqrt(self) -> C {
        if self.1 == 0.0 {
            return if self.0 < 0.0 {
                C(0.0, (-self.0).sqrt())
            } else {
                C(self.0.sqrt(), 0.0)
            };
        }

        // The larger part first: the other by a product, without a difference of two near numbers
        let long = ((self.size() + self.0.abs()) / 2.0).sqrt();
        let short = self.1.abs() / (2.0 * long);
        let (re, im) = if self.0 >= 0.0 {
            (long, short)
        } else {
            (short, long)
        };
        C(re, im.copysign(self.1))
    }

    pub fn pow(self, power: C) -> C {
        if power == C(0.0, 0.0) {
            return C(1.0, 0.0);
        }

        if self.size() == 0.0 {
            return if power.0 > 0.0 { C(0.0, 0.0) } else { C::NONE };
        }

        if power.1 == 0.0 {
            if self.1 == 0.0 && (self.0 > 0.0 || power.0.fract() == 0.0) {
                return C(self.0.powf(power.0), 0.0);
            }

            if power.0 == 0.5 {
                return self.sqrt();
            }

            if power.0.fract() == 0.0 && power.0.abs() <= 1_024.0 {
                let (mut left, mut own, mut made) = (power.0.abs() as u32, self, C(1.0, 0.0));

                while left > 0 {
                    if left % 2 == 1 {
                        made = made.by(own);
                    }

                    own = own.by(own);
                    left /= 2;
                }

                // Past the largest number, its length and its angle still say it is too large
                if made.is_finite() {
                    return if power.0 < 0.0 {
                        C(1.0, 0.0).over(made)
                    } else {
                        made
                    };
                }
            }
        }

        self.ln().by(power).exp()
    }

    pub fn sin(self) -> C {
        C(self.0.sin() * self.1.cosh(), self.0.cos() * self.1.sinh())
    }

    pub fn cos(self) -> C {
        C(
            self.0.cos() * self.1.cosh(),
            -(self.0.sin() * self.1.sinh()),
        )
    }

    pub fn tan(self) -> C {
        self.sin().over(self.cos())
    }

    pub fn is_finite(self) -> bool {
        self.0.is_finite() && self.1.is_finite()
    }

    /// Itself, a part of no size beside the other being what was left of a calculation: e^(iπ) is -1.
    pub fn neat(self) -> C {
        let least = 4e-15 * self.size();
        let own = |part: f64| if part.abs() <= least { 0.0 } else { part };
        C(own(self.0), own(self.1))
    }

    /// Whether it is another, as close as two calculations of one number are.
    pub fn is_near(self, other: C) -> bool {
        self.minus(other).size() <= 1e-9 * (1.0 + self.size().max(other.size()))
    }
}

/// Whether a part of an expression is i, or another root of -1.
pub fn has_i(one: &Ex) -> bool {
    match one {
        Ex::Fun(_, inner) => has_i(inner),
        Ex::Pow(base, power) => {
            base.num().is_some_and(num_traits::Signed::is_negative)
                && power.num().is_some_and(|p| !p.is_integer())
                || has_i(base)
                || has_i(power)
        }
        Ex::Mul(parts) | Ex::Add(parts) => parts.iter().any(has_i),
        _ => false,
    }
}

/// Whether it is i alone.
pub fn is_i(one: &Ex) -> bool {
    matches!(one, Ex::Pow(base, power) if base.whole() == Some(-1) && **power == frac(1, 2))
}

/// worth
///
/// Args:    one: an expression; at: what each letter and line is worth
/// Returns: its value by numbers, NaN where it has none
pub fn worth(one: &Ex, at: &dyn Fn(&Ex) -> f64) -> C {
    match one {
        Ex::Num(_) | Ex::Pi | Ex::E | Ex::Line(_) | Ex::Letter(_) => C(one.value(at), 0.0),
        Ex::Add(parts) => parts
            .iter()
            .fold(C(0.0, 0.0), |made, one| made.plus(worth(one, at))),
        Ex::Mul(parts) => parts
            .iter()
            .fold(C(1.0, 0.0), |made, one| made.by(worth(one, at))),
        Ex::Pow(base, power) => worth(base, at).pow(worth(power, at)),
        Ex::Fun(f, of) => {
            let of = worth(of, at);
            let real = |value: f64| {
                if of.1 == 0.0 { C(value, 0.0) } else { C::NONE }
            };
            match f {
                F::Sin => of.sin(),
                F::Cos => of.cos(),
                F::Tan => of.tan(),
                F::Ln => of.ln(),
                F::Abs => C(of.size(), 0.0),
                F::Asin => real(of.0.asin()),
                F::Acos => real(of.0.acos()),
                F::Atan => real(of.0.atan()),
            }
        }
    }
}

/// The value of an expression without a letter.
pub fn known(one: &Ex) -> Option<C> {
    one.letters()
        .is_empty()
        .then(|| worth(one, &|_| f64::NAN).neat())
        .filter(|value| value.is_finite())
}

// A real number written as short as it was found: multiplied out rather than a product of sums
fn neat(one: &Ex) -> Ex {
    let short = simplify(one);
    let open = expand(&short);
    let made = if open.size() <= short.size() + 2 {
        open
    } else {
        short
    };
    if is_nought(&made) { int(0) } else { made }
}

// Whether it is zero, or a sum whose terms take each other off, which no rule here saw
fn is_nought(one: &Ex) -> bool {
    let Ex::Add(terms) = one else {
        return one.is_zero();
    };
    let sizes: Option<f64> = terms.iter().map(|term| term.constant().map(f64::abs)).sum();
    match (one.constant(), sizes) {
        (Some(value), Some(sizes)) => value.abs() <= 1e-14 * sizes,
        _ => false,
    }
}

// Whether it is below zero, above it or zero, when it is a number
fn sign(one: &Ex) -> Option<i64> {
    if is_nought(one) {
        return Some(0);
    }

    one.constant().map(|value| if value < 0.0 { -1 } else { 1 })
}

// Whether it has a real value whatever real numbers its letters are
fn is_real(one: &Ex) -> bool {
    if one.letters().is_empty() {
        return one.constant().is_some();
    }

    match one {
        Ex::Fun(f, of) => {
            is_real(of)
                && match f {
                    F::Asin | F::Acos => false,
                    F::Ln => super::tree::positive(of),
                    _ => true,
                }
        }
        Ex::Pow(base, power) => {
            is_real(base) && is_real(power) && (power.whole().is_some() || at_least_zero(base))
        }
        Ex::Mul(parts) | Ex::Add(parts) => parts.iter().all(is_real),
        _ => true,
    }
}

/// angle
///
/// Args:    a, b: the parts of a complex number, without a letter
/// Returns: its angle, from -π to π; None for zero, which has none
pub fn angle(a: &Ex, b: &Ex) -> Option<Ex> {
    let turn = |half: i64| mul(vec![frac(half, 2), Ex::Pi]);
    Some(match (sign(a)?, sign(b)?) {
        (0, 0) => return None,
        (1, 0) => int(0),
        (-1, 0) => Ex::Pi,
        (0, up) => turn(up),
        (across, up) => {
            let own = fun(F::Atan, simplify(&div(b.clone(), a.clone())));
            if across > 0 {
                own
            } else {
                add(vec![own, turn(2 * up)])
            }
        }
    })
}

/// The size of a complex number, by its parts.
pub fn size(a: &Ex, b: &Ex) -> Ex {
    if b.is_zero() {
        return fun(F::Abs, a.clone());
    }

    sqrt(simplify(&add(vec![square(a), square(b)])))
}

type Parts = (Ex, Ex);

fn product((a, b): &Parts, (c, d): &Parts) -> Parts {
    if b.is_zero() && d.is_zero() {
        return (mul(vec![a.clone(), c.clone()]), int(0));
    }

    let of = |x: &Ex, y: &Ex| mul(vec![x.clone(), y.clone()]);
    (
        tidy(&sub(of(a, c), of(b, d))),
        tidy(&add(vec![of(a, d), of(b, c)])),
    )
}

fn turned_over((a, b): &Parts) -> Option<Parts> {
    let below = tidy(&add(vec![square(a), square(b)]));

    if is_nought(&below) {
        return None;
    }

    Some((
        tidy(&div(a.clone(), below.clone())),
        tidy(&neg(div(b.clone(), below))),
    ))
}

// A length and an angle as two parts
fn polar(long: &Ex, angle: &Ex) -> Parts {
    let own = |f: F| mul(vec![long.clone(), fun(f, angle.clone())]);
    (own(F::Cos), own(F::Sin))
}

fn raised(base: &Parts, power: &Parts) -> Option<Parts> {
    let (a, b) = base;
    let (c, d) = power;

    if d.is_zero()
        && let Some(times) = c.whole()
    {
        let (mut left, mut own, mut made) = (times.unsigned_abs(), base.clone(), (int(1), int(0)));

        while left > 0 && !halted() {
            if left % 2 == 1 {
                made = product(&made, &own);
            }

            left /= 2;

            if left > 0 {
                own = product(&own, &own);
            }
        }

        return if times < 0 {
            turned_over(&made)
        } else {
            Some(made)
        };
    }

    // The square root, by the parts themselves: √(3 + 4i) is 2 + i
    if d.is_zero()
        && !b.is_zero()
        && let Some(half) = c.num().filter(|c| *c.denom() == 2.into())
    {
        let long = size(a, b);
        let own = |sign: i64| {
            let inside = add(vec![long.clone(), mul(vec![int(sign), a.clone()])]);
            sqrt(simplify(&mul(vec![frac(1, 2), inside])))
        };
        let root = (own(1), mul(vec![int(sign(b)?), own(-1)]));
        let times = Ex::Num(half * super::tree::rat(2, 1));
        return raised(&root, &(times, int(0)));
    }

    // By its length and its angle, that of e being nought: e^(x + iy) is e^x (cos y + i sin y)
    let (log, angle) = if *a == Ex::E && b.is_zero() {
        (int(1), int(0))
    } else {
        (ln(size(a, b)), angle(a, b)?)
    };
    let of = |x: &Ex, y: &Ex| mul(vec![x.clone(), y.clone()]);
    let long = exp(expand(&sub(of(c, &log), of(d, &angle))));
    let turn = simplify(&add(vec![of(c, &angle), of(d, &log)]));
    Some(polar(&long, &turn))
}

/// parts
///
/// Args:    one: an expression
/// Returns: its real part and its imaginary one, its letters being real; None when they are not known
pub fn parts(one: &Ex) -> Option<(Ex, Ex)> {
    burn(4);

    if halted() {
        return None;
    }

    if !has_i(one) {
        return is_real(one).then(|| (one.clone(), int(0)));
    }

    match one {
        Ex::Add(terms) => {
            let each: Vec<Parts> = terms.iter().map(parts).collect::<Option<_>>()?;
            let (re, im) = each.into_iter().unzip();
            Some((tidy(&add(re)), tidy(&add(im))))
        }
        Ex::Mul(factors) => factors.iter().try_fold((int(1), int(0)), |made, one| {
            Some(product(&made, &parts(one)?))
        }),
        Ex::Pow(base, power) => match (base.whole(), power.num()) {
            (Some(-1), Some(_)) => {
                let turn = mul(vec![(**power).clone(), Ex::Pi]);
                Some(polar(&int(1), &turn))
            }
            _ => raised(&parts(base)?, &parts(power)?),
        },
        Ex::Fun(f, of) => {
            let own = parts(of)?;
            let (a, b) = &own;

            if b.is_zero() {
                let made = fun(*f, a.clone());
                // The logarithm of a number below zero, found to be one only now
                return if has_i(&made) {
                    parts(&made)
                } else {
                    is_real(&made).then(|| (made, int(0)))
                };
            }

            let half = |sign: i64| {
                mul(vec![
                    frac(1, 2),
                    add(vec![
                        exp(b.clone()),
                        mul(vec![int(sign), exp(neg(b.clone()))]),
                    ]),
                ])
            };
            let of = |f: F, by: Ex| mul(vec![fun(f, a.clone()), by]);
            let sine = || (of(F::Sin, half(1)), of(F::Cos, half(-1)));
            let cosine = || (of(F::Cos, half(1)), neg(of(F::Sin, half(-1))));
            match f {
                F::Sin => Some(sine()),
                F::Cos => Some(cosine()),
                F::Tan => Some(product(&sine(), &turned_over(&cosine())?)),
                F::Ln => Some((ln(size(a, b)), angle(a, b)?)),
                F::Abs => Some((size(a, b), int(0))),
                F::Asin | F::Acos | F::Atan => None,
            }
        }
        _ => None,
    }
}

/// Two real parts as one expression, a + b i.
pub fn joined(a: Ex, b: Ex) -> Ex {
    if b.is_zero() {
        return a;
    }

    add(vec![a, mul(vec![b, imaginary()])])
}

/// settled
///
/// Args:    one: an expression
/// Returns: it with each number in it that has i as a + b i, a real one without i; None when a number of it has no
///          value, or none that is known here
pub fn settled(one: &Ex) -> Option<Ex> {
    if !met() || !has_i(one) {
        return Some(one.clone());
    }

    if one.letters().is_empty() {
        let (a, b) = parts(one)?;
        let made = joined(neat(&a), neat(&b));
        // Tried against the same by numbers: a rule that does not hold for complex numbers says nothing
        return known(&made)?.is_near(known(one)?).then_some(made);
    }

    // The numbers of a sum or of a product are one
    let grouped = |all: &[Ex], put: fn(Vec<Ex>) -> Ex| -> Option<Ex> {
        let (numbers, others): (Vec<Ex>, Vec<Ex>) = all
            .iter()
            .cloned()
            .partition(|one| one.letters().is_empty());
        let mut made: Vec<Ex> = others.iter().map(settled).collect::<Option<_>>()?;

        if !numbers.is_empty() {
            made.push(settled(&put(numbers))?);
        }

        Some(put(made))
    };
    match one {
        Ex::Add(all) => grouped(all, add),
        Ex::Mul(all) => grouped(all, mul),
        Ex::Pow(base, power) => Some(pow(settled(base)?, settled(power)?)),
        // Its size was taken as that of a real number
        Ex::Fun(F::Abs, of) => {
            let (a, b) = parts(of)?;
            Some(size(&a, &b))
        }
        Ex::Fun(F::Asin | F::Acos | F::Atan, _) => None,
        Ex::Fun(f, of) => Some(fun(*f, settled(of)?)),
        one => Some(one.clone()),
    }
}

/// written
///
/// Args:    one: a number, as `settled` gives it
/// Returns: its two parts as they are, to be written one after the other
pub fn written(one: &Ex) -> Option<(Ex, Ex)> {
    let (with, without): (Vec<Ex>, Vec<Ex>) = one
        .terms()
        .iter()
        .cloned()
        .partition(|term| term.factors().iter().any(is_i));
    let im = with
        .iter()
        .map(|term| {
            mul(term
                .factors()
                .iter()
                .filter(|part| !is_i(part))
                .cloned()
                .collect())
        })
        .collect();
    let (re, im) = (add(without), add(im));
    (!has_i(&re) && !has_i(&im)).then_some((re, im))
}

/// The most roots of a number asked at once: x^12 = -1.
const MOST_ROOTS: usize = 12;
/// The longest of them told exactly.
const LONG_ROOT: usize = 20;
/// The largest polynomial solved by numbers.
const MOST_DEGREE: usize = 60;

/// Found
///
/// Usage:  the solutions of an equation among the complex numbers, real ones first; `calculated` when by numbers.
pub struct Found {
    pub values: Vec<Ex>,
    pub calculated: bool,
}

/// solutions
///
/// Args:    one: an expression that is to be zero; x: its letter
/// Returns: each complex value of x, when it is a polynomial of x or a fraction of two; None when none was found.
///          Each is put back in it by numbers first, and all are given or none
pub fn solutions(one: &Ex, x: &Ex) -> Option<Found> {
    let one = settled(one)?;
    let made = Fraction::of(&one, Some(x))?;

    if made.parts.iter().any(|part| part != x && part.has(x)) || !made.parts.contains(x) {
        return None;
    }

    let list = if has_i(&one) {
        vec![made.write(&made.above)]
    } else {
        factors(&made.above)
            .1
            .iter()
            .map(|(part, _)| made.write(part))
            .collect()
    };
    let below = made.write(&made.below);
    let mut found = Found {
        values: Vec::new(),
        calculated: false,
    };

    for part in list {
        let of: Vec<Ex> = coefficients(&part, x)?
            .iter()
            .map(settled)
            .collect::<Option<_>>()?;
        // Numbers that took each other off, for it to be of a lower degree
        let count = of.iter().rposition(|one| !one.is_zero())? + 1;
        let of = &of[..count];

        match attempt(|| exact_roots(of)) {
            Some(values) => found.values.extend(values),
            None => {
                found.values.extend(near_roots(of)?);
                found.calculated = true;
            }
        }
    }

    let mut kept: Vec<Ex> = Vec::new();

    for value in found.values {
        match is_zero_at(&one, &below, x, &value)? {
            true if !kept.contains(&value) => kept.push(value),
            _ => {}
        }
    }

    if halted() {
        return None;
    }

    // All in figures, when one is only calculated
    let place = |one: &Ex| known(one).unwrap_or(C(0.0, 0.0));
    kept.sort_by(|a, b| {
        let (a, b) = (place(a), place(b));
        let near = (a.0 - b.0).abs() <= 1e-12 * (1.0 + a.0.abs());
        (a.1 != 0.0)
            .cmp(&(b.1 != 0.0))
            .then(if near {
                std::cmp::Ordering::Equal
            } else {
                a.0.total_cmp(&b.0)
            })
            .then(a.1.total_cmp(&b.1))
    });
    Some(Found {
        values: kept,
        ..found
    })
}

// Whether a value makes it zero, and not what is under its line; None when it could not be tried
fn is_zero_at(one: &Ex, below: &Ex, x: &Ex, value: &Ex) -> Option<bool> {
    let letters = one.letters();
    let mut tried = false;

    for turn in 0..6_u32 {
        let at = |letter: &Ex| {
            let nth = letters.iter().position(|own| own == letter).unwrap_or(0) as f64;
            let size = (0.71 + f64::from(turn) * 0.83 + nth * 1.37) % 3.1 + 0.2;
            if (turn >> (nth as u32 % 3)) & 1 == 1 {
                -size
            } else {
                size
            }
        };
        let place = worth(value, &at);
        // The letter by its two parts, each a number of its own
        let (u, v) = (Ex::Letter("\u{4}re".into()), Ex::Letter("\u{4}im".into()));
        let put = |one: &Ex, place: C| {
            let by = add(vec![u.clone(), mul(vec![v.clone(), imaginary()])]);
            worth(&one.put(x, &by), &|letter| {
                if *letter == u {
                    place.0
                } else if *letter == v {
                    place.1
                } else {
                    at(letter)
                }
            })
        };
        let own = put(one, place);

        if !place.is_finite() {
            continue;
        }

        if !own.is_finite() || put(below, place).size() < 1e-9 {
            return Some(false);
        }

        let step = 1e-6 * (1.0 + place.size());
        let slope = put(one, C(place.0 + step, place.1)).minus(own).size();

        if own.size() > 1e-7 + slope {
            return Some(false);
        }

        tried = true;
    }

    tried.then_some(true)
}

fn exact_roots(of: &[Ex]) -> Option<Vec<Ex>> {
    let lead = of.last()?;
    let degree = of.len() - 1;
    let over = |one: &Ex| settled(&simplify(&div(one.clone(), lead.clone())));

    match degree {
        0 => Some(Vec::new()),
        1 => Some(vec![over(&neg(of[0].clone()))?]),
        2 => {
            let (c, b) = (&of[0], &of[1]);
            let inside = settled(&simplify(&expand(&sub(
                square(b),
                mul(vec![int(4), lead.clone(), c.clone()]),
            ))))?;
            let root = settled(&sqrt(inside))?;
            [-1, 1]
                .iter()
                .map(|sign| {
                    let above = add(vec![neg(b.clone()), mul(vec![int(*sign), root.clone()])]);
                    settled(&expand(&div(above, mul(vec![int(2), lead.clone()]))))
                })
                .collect()
        }
        // x^n is a number: as many roots, one turn shared between them
        _ if degree <= MOST_ROOTS && of[1..degree].iter().all(Ex::is_zero) => {
            let (a, b) = parts(&over(&neg(of[0].clone()))?)?;
            let long = pow(size(&a, &b), frac(1, degree as i64));
            let start = angle(&a, &b)?;
            let all: Vec<Ex> = (0..degree)
                .map(|k| {
                    let turn = add(vec![start.clone(), mul(vec![int(2 * k as i64), Ex::Pi])]);
                    let (a, b) = polar(&long, &expand(&mul(vec![frac(1, degree as i64), turn])));
                    settled(&joined(neat(&a), neat(&b)))
                })
                .collect::<Option<_>>()?;
            // Sines and roots in one another say less than figures, when there are figures
            let long = all.iter().any(|one| one.size() > LONG_ROOT);
            (!long || !of.iter().all(|one| one.letters().is_empty())).then_some(all)
        }
        _ if of.iter().skip(1).step_by(2).all(Ex::is_zero) => {
            let half: Vec<Ex> = of.iter().step_by(2).cloned().collect();
            let mut made = Vec::new();

            for square in exact_roots(&half)? {
                let root = settled(&sqrt(square))?;
                made.extend([settled(&expand(&neg(root.clone())))?, root]);
            }

            Some(made)
        }
        _ => None,
    }
}

// The roots of a polynomial of numbers, all found together (Durand and Kerner's way), as decimals
fn near_roots(of: &[Ex]) -> Option<Vec<Ex>> {
    let of: Vec<C> = of.iter().map(known).collect::<Option<_>>()?;
    let degree = of
        .len()
        .checked_sub(1)
        .filter(|n| (1..=MOST_DEGREE).contains(n))?;
    let of: Vec<C> = of.iter().map(|one| one.over(of[degree])).collect();
    let far = of[..degree]
        .iter()
        .enumerate()
        .map(|(at, one)| one.size().powf(1.0 / (degree - at) as f64))
        .fold(0.0, f64::max);
    let mut at: Vec<C> = (0..degree)
        .map(|k| {
            let turn = std::f64::consts::TAU * k as f64 / degree as f64 + 0.4;
            C(far * turn.cos(), far * turn.sin())
        })
        .collect();
    let value = |x: C| {
        of.iter()
            .rev()
            .fold(C(0.0, 0.0), |made, one| made.by(x).plus(*one))
    };

    for _ in 0..2_000 {
        let mut moved = 0.0_f64;

        for k in 0..degree {
            burn(degree);
            let own = at[k];
            let below = at
                .iter()
                .enumerate()
                .filter(|(other, _)| *other != k)
                .fold(C(1.0, 0.0), |made, (_, one)| made.by(own.minus(*one)));
            let step = value(own).over(below);

            if !step.is_finite() {
                return None;
            }

            at[k] = own.minus(step);
            moved = moved.max(step.size() / (1.0 + own.size()));
        }

        if moved < 1e-15 {
            break;
        }
    }

    at.into_iter()
        .map(|one| {
            let least = 1e-10 * (1.0 + one.size());
            let own = |part: f64| {
                let part = if part.abs() < least { 0.0 } else { part };
                num_rational::BigRational::from_float(part).map(Ex::Num)
            };
            Some(joined(own(one.0)?, own(one.1)?))
        })
        .collect()
}

/// row_settled
///
/// Args:    all: expressions that are all to be zero; letters, row: the values found for their letters
/// Returns: the values as they are written, each expression being zero with them
pub fn row_settled(all: &[Ex], letters: &[Ex], row: &[Ex]) -> Option<Vec<Ex>> {
    let row: Vec<Ex> = row.iter().map(settled).collect::<Option<_>>()?;
    all.iter()
        .all(|one| {
            let put = letters
                .iter()
                .zip(&row)
                .fold(one.clone(), |made, (letter, value)| made.put(letter, value));
            known(&expand(&put)).is_some_and(|value| value.size() < 1e-7)
        })
        .then_some(row)
}
