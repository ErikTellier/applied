// Expressions as polynomials of what they are made of, letters, sines, roots (docs/specs/plots-and-algebra.md, item
// 28): their common divisors, their factors, one fraction of a sum, and that fraction cut in simple ones.
// A factor is always found by dividing: whatever way proposed it, it is kept only when nothing is left.

use std::collections::BTreeMap;

use num_bigint::BigInt;
use num_integer::Integer;
use num_rational::BigRational;
use num_traits::{One, Signed, ToPrimitive, Zero};

use super::tree::{
    Ex, F, Rat, add, attempt, burn, differ, div, expand, fun, halted, int, mul, number, pow, rat,
    sub,
};

/// Poly
///
/// Usage:  a polynomial of several generators: each term's powers, and its number. No term is zero.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Poly(pub BTreeMap<Vec<u32>, Rat>);

impl Poly {
    pub fn zero() -> Poly {
        Poly(BTreeMap::new())
    }

    pub fn number(value: Rat, width: usize) -> Poly {
        let mut own = Poly::zero();
        own.put(vec![0; width], value);
        own
    }

    fn put(&mut self, powers: Vec<u32>, value: Rat) {
        let kept = self.0.entry(powers).or_insert_with(Rat::zero);
        *kept += value;

        if kept.is_zero() {
            self.0.retain(|_, value| !value.is_zero());
        }
    }

    pub fn is_zero(&self) -> bool {
        self.0.is_empty()
    }

    /// Its number, when it has no generator.
    pub fn plain(&self) -> Option<Rat> {
        match self.0.len() {
            0 => Some(Rat::zero()),
            1 => {
                let (powers, value) = self.0.first_key_value()?;
                powers.iter().all(|p| *p == 0).then(|| value.clone())
            }
            _ => None,
        }
    }

    pub fn plus(&self, other: &Poly, times: &Rat) -> Poly {
        burn(other.0.len());
        let mut made = self.clone();

        for (powers, value) in &other.0 {
            *made.0.entry(powers.clone()).or_insert_with(Rat::zero) += value * times;
        }

        made.0.retain(|_, value| !value.is_zero());
        made
    }

    pub fn by(&self, other: &Poly) -> Poly {
        burn(self.0.len() * other.0.len());
        let mut made = BTreeMap::new();

        if halted() {
            return Poly::zero();
        }

        for (a, x) in &self.0 {
            for (b, y) in &other.0 {
                let powers: Vec<u32> = a.iter().zip(b).map(|(a, b)| a + b).collect();
                *made.entry(powers).or_insert_with(Rat::zero) += x * y;
            }
        }

        made.retain(|_, value: &mut Rat| !value.is_zero());
        Poly(made)
    }

    fn scaled(&self, by: &Rat) -> Poly {
        Poly(
            self.0
                .iter()
                .map(|(powers, value)| (powers.clone(), value * by))
                .collect(),
        )
    }

    pub fn degree(&self, of: usize) -> u32 {
        self.0.keys().map(|powers| powers[of]).max().unwrap_or(0)
    }

    /// Itself divided by another, when nothing is left.
    pub fn over(&self, other: &Poly) -> Option<Poly> {
        let (lead, below) = other.0.last_key_value()?;
        let mut left = self.clone();
        let mut made = Poly::zero();

        while let Some((powers, value)) = left.0.last_key_value() {
            burn(1);

            if halted() {
                return None;
            }

            let powers: Option<Vec<u32>> = powers
                .iter()
                .zip(lead)
                .map(|(a, b)| a.checked_sub(*b))
                .collect();
            let (powers, value) = (powers?, value / below);
            let one = Poly(BTreeMap::from([(powers.clone(), value.clone())]));
            left = left.plus(&other.by(&one), &-Rat::one());
            made.put(powers, value);
        }

        Some(made)
    }

    // The largest number and the largest term that divide each of its terms: what is left is of whole numbers
    fn content(&self) -> (Rat, Vec<u32>) {
        let mut above = BigInt::zero();
        let mut below = BigInt::one();
        let mut common: Option<Vec<u32>> = None;

        for (powers, value) in &self.0 {
            above = above.gcd(value.numer());
            below = below.lcm(value.denom());
            common = Some(match common {
                None => powers.clone(),
                Some(common) => common.iter().zip(powers).map(|(a, b)| *a.min(b)).collect(),
            });
        }

        let sign = self.0.values().next_back().is_some_and(Signed::is_negative);
        let content = Rat::new(
            if above.is_zero() {
                BigInt::one()
            } else {
                above
            },
            below,
        );
        (
            if sign { -content } else { content },
            common.unwrap_or_default(),
        )
    }

    fn primitive(&self) -> Poly {
        let (content, _) = self.content();
        self.scaled(&content.recip())
    }

    // Its coefficients as a polynomial of one generator, each of the others, from the constant one
    fn along(&self, of: usize) -> Vec<Poly> {
        let mut made = vec![Poly::zero(); self.degree(of) as usize + 1];

        for (powers, value) in &self.0 {
            let mut rest = powers.clone();
            let at = std::mem::take(&mut rest[of]) as usize;
            made[at].0.insert(rest, value.clone());
        }

        made
    }

    fn of_along(parts: &[Poly], of: usize) -> Poly {
        let mut made = Poly::zero();

        for (at, part) in parts.iter().enumerate() {
            for (powers, value) in &part.0 {
                let mut powers = powers.clone();
                powers[of] = at as u32;
                made.0.insert(powers, value.clone());
            }
        }

        made
    }

    fn width(&self) -> usize {
        self.0.keys().next().map_or(0, Vec::len)
    }
}

/// gcd
///
/// Args:    a, b: polynomials of the same generators
/// Returns: their largest common divisor, of whole numbers, its first term above zero
pub fn gcd(a: &Poly, b: &Poly) -> Poly {
    burn(1);

    if a.is_zero() {
        return b.primitive();
    }

    if b.is_zero() || a == b {
        return a.primitive();
    }

    let width = a.width();
    let one = || Poly::number(Rat::one(), width);

    if halted() || a.plain().is_some() || b.plain().is_some() {
        return one();
    }

    let Some(of) = (0..width).find(|of| a.degree(*of) > 0 || b.degree(*of) > 0) else {
        return one();
    };

    // The common divisor of the coefficients, then that of what is left, by the remainders
    let shared = |parts: &[Poly]| {
        parts
            .iter()
            .filter(|one| !one.is_zero())
            .fold(Poly::zero(), |made, one| gcd(&made, one))
    };
    let split = |one: &Poly| {
        let content = shared(&one.along(of));
        let rest = one.over(&content).unwrap_or_else(|| one.clone());
        (content, rest.primitive())
    };
    let (content_a, mut first) = split(a);
    let (content_b, mut second) = split(b);
    let content = gcd(&content_a, &content_b);

    if first.degree(of) < second.degree(of) {
        std::mem::swap(&mut first, &mut second);
    }

    while !second.is_zero() && second.degree(of) > 0 {
        let rest = remainder(&first, &second, of);

        if halted() {
            return one();
        }

        first = second;
        second = if rest.is_zero() { rest } else { split(&rest).1 };
    }

    if second.is_zero() {
        first.by(&content).primitive()
    } else {
        content.primitive()
    }
}

// What is left of a division, the first multiplied by what makes it go
fn remainder(a: &Poly, b: &Poly, of: usize) -> Poly {
    let divisor = b.along(of);
    let lead = &divisor[divisor.len() - 1];
    let mut left = a.along(of);

    while left.len() >= divisor.len() && !halted() {
        let top = left.pop().unwrap_or_else(Poly::zero);

        if !top.is_zero() {
            let from = left.len() + 1 - divisor.len();

            for part in &mut left {
                *part = part.by(lead);
            }

            for (at, part) in divisor[..divisor.len() - 1].iter().enumerate() {
                left[from + at] = left[from + at].plus(&part.by(&top), &-Rat::one());
            }
        }

        while left.last().is_some_and(Poly::is_zero) {
            left.pop();
        }
    }

    Poly::of_along(&left, of)
}

/// Fraction
///
/// Usage:  an expression as a polynomial over another, of `parts`: letters, or whatever is no sum nor product.
#[derive(Debug, Clone)]
pub struct Fraction {
    pub above: Poly,
    pub below: Poly,
    pub parts: Vec<Ex>,
}

// What an expression is a polynomial of, each with the largest number its powers are divided by: √x is x^(1/2)
fn parts_of(one: &Ex, found: &mut Vec<(Ex, BigInt)>) {
    match one {
        Ex::Num(_) => {}
        Ex::Add(all) | Ex::Mul(all) => all.iter().for_each(|one| parts_of(one, found)),
        Ex::Pow(base, power) => {
            let (count, rest) = power.split();

            if rest.is_one() && count.is_integer() {
                parts_of(base, found);
            } else {
                let base = if rest.is_one() {
                    (**base).clone()
                } else {
                    Ex::Pow(base.clone(), rest.into())
                };
                put(found, base, count.denom().clone());
            }
        }
        _ => put(found, one.clone(), BigInt::one()),
    }
}

fn put(found: &mut Vec<(Ex, BigInt)>, base: Ex, below: BigInt) {
    match found.iter_mut().find(|(own, _)| *own == base) {
        Some((_, own)) => *own = own.lcm(&below),
        None => found.push((base, below)),
    }
}

impl Fraction {
    /// of
    ///
    /// Args:    one: an expression; first: what its polynomials are ordered by first, a letter
    /// Returns: it as one fraction, what is common to both sides taken off
    pub fn of(one: &Ex, first: Option<&Ex>) -> Option<Fraction> {
        let mut found = Vec::new();
        parts_of(one, &mut found);
        found.sort_by_key(|(part, _)| (Some(part) != first, part.clone()));

        if found.len() > 12 {
            return None;
        }

        let (above, below) = read(one, &found)?;
        let parts = found
            .into_iter()
            .map(|(part, below)| pow(part, Ex::Num(BigRational::new(BigInt::one(), below))))
            .collect();
        Some(
            Fraction {
                above,
                below,
                parts,
            }
            .reduced(),
        )
    }

    fn reduced(self) -> Fraction {
        let common = gcd(&self.above, &self.below);
        let (above, below) = match (self.above.over(&common), self.below.over(&common)) {
            (Some(above), Some(below)) => (above, below),
            _ => (self.above, self.below),
        };
        let (count, _) = below.content();
        Fraction {
            above: above.scaled(&count.recip()),
            below: below.scaled(&count.recip()),
            parts: self.parts,
        }
    }

    pub fn write(&self, one: &Poly) -> Ex {
        add(one
            .0
            .iter()
            .map(|(powers, value)| {
                let mut factors = vec![Ex::Num(value.clone())];
                factors.extend(
                    powers
                        .iter()
                        .zip(&self.parts)
                        .filter(|(power, _)| **power > 0)
                        .map(|(power, part)| pow(part.clone(), int(i64::from(*power)))),
                );
                mul(factors)
            })
            .collect())
    }

    /// It as an expression, both sides multiplied out.
    pub fn ex(&self) -> Ex {
        div(self.write(&self.above), self.write(&self.below))
    }
}

fn read(one: &Ex, parts: &[(Ex, BigInt)]) -> Option<(Poly, Poly)> {
    let width = parts.len();
    let whole = |value: &Rat| {
        (
            Poly::number(Rat::from_integer(value.numer().clone()), width),
            Poly::number(Rat::from_integer(value.denom().clone()), width),
        )
    };

    if halted() {
        return None;
    }

    let part = |base: &Ex, power: &Rat| {
        let at = parts.iter().position(|(own, _)| own == base)?;
        let power = (power * Rat::from_integer(parts[at].1.clone()))
            .to_integer()
            .to_i64()?;
        let mut powers = vec![0; width];
        powers[at] = u32::try_from(power.unsigned_abs())
            .ok()
            .filter(|p| *p <= 200)?;
        let (own, unit) = (
            Poly(BTreeMap::from([(powers, Rat::one())])),
            Poly::number(Rat::one(), width),
        );
        Some(if power < 0 { (unit, own) } else { (own, unit) })
    };

    match one {
        Ex::Num(value) => Some(whole(value)),
        Ex::Add(all) => {
            let mut made = whole(&Rat::zero());

            for one in all.iter() {
                let (above, below) = read(one, parts)?;

                if below == made.1 {
                    made.0 = made.0.plus(&above, &Rat::one());
                    continue;
                }

                let common = gcd(&made.1, &below);
                let (mine, other) = (made.1.over(&common)?, below.over(&common)?);
                made = (
                    made.0.by(&other).plus(&above.by(&mine), &Rat::one()),
                    made.1.by(&other),
                );
            }

            Some(made)
        }
        Ex::Mul(all) => {
            let mut made = whole(&Rat::one());

            for one in all.iter() {
                let (above, below) = read(one, parts)?;
                made = (made.0.by(&above), made.1.by(&below));
            }

            Some(made)
        }
        Ex::Pow(base, power) => {
            let (count, rest) = power.split();

            if !rest.is_one() {
                return part(&Ex::Pow(base.clone(), rest.into()), &count);
            }

            if !count.is_integer() {
                return part(base, &count);
            }

            let times = count.to_integer().to_i64().filter(|n| n.abs() <= 200)?;
            let (above, below) = read(base, parts)?;
            let raise = |one: &Poly| {
                let mut made = Poly::number(Rat::one(), width);

                for _ in 0..times.abs() {
                    made = made.by(one);
                }

                made
            };
            let (above, below) = (raise(&above), raise(&below));
            Some(if times < 0 {
                (below, above)
            } else {
                (above, below)
            })
        }
        _ => part(one, &Rat::one()),
    }
}

/// together
///
/// Args:    one: a sum of fractions
/// Returns: one fraction, what is common taken off, both sides multiplied out
pub fn together(one: &Ex) -> Option<Ex> {
    let made = Fraction::of(one, None)?.ex();
    // A root squared below is a number: what it was hiding is looked at again
    let again = expand_sides(&made);
    (!halted()).then_some(again)
}

fn expand_sides(one: &Ex) -> Ex {
    let (above, below) = sides(one);
    div(expand(&above), expand(&below))
}

/// sides
///
/// Args:    one: a product
/// Returns: what is over its line, and what is under it
pub fn sides(one: &Ex) -> (Ex, Ex) {
    let mut above = Vec::new();
    let mut below = Vec::new();

    for factor in one.factors() {
        match factor {
            Ex::Num(value) => {
                above.push(Ex::Num(Rat::from_integer(value.numer().clone())));
                below.push(Ex::Num(Rat::from_integer(value.denom().clone())));
            }
            Ex::Pow(base, power) if power.split().0.is_negative() && **base != Ex::E => {
                below.push(pow((**base).clone(), mul(vec![int(-1), (**power).clone()])));
            }
            _ => above.push(factor.clone()),
        }
    }

    (mul(above), mul(below))
}

/// factor
///
/// Args:    one: an expression
/// Returns: it as a product, over the numbers without a root
pub fn factor(one: &Ex) -> Option<Ex> {
    let made = Fraction::of(one, None)?;
    let below = factors(&made.below);
    let mut all = Vec::new();

    for (list, sign) in [(factors(&made.above), 1), (below, -1)] {
        all.push(pow(Ex::Num(list.0), int(sign)));

        for (part, times) in list.1 {
            all.push(pow(made.write(&part), int(sign * i64::from(times))));
        }
    }

    (!halted()).then(|| mul(all))
}

/// factors
///
/// Args:    one: a polynomial
/// Returns: its number, and each factor with how many times it is there
pub fn factors(one: &Poly) -> (Rat, Vec<(Poly, u32)>) {
    if let Some(plain) = one.plain() {
        return (plain, Vec::new());
    }

    let width = one.width();
    let (content, common) = one.content();
    let mut found: Vec<(Poly, u32)> = Vec::new();
    let mut keep = |part: Poly, times: u32| match found.iter_mut().find(|(own, _)| *own == part) {
        Some((_, own)) => *own += times,
        None => found.push((part, times)),
    };
    let mut rest = one.scaled(&content.recip());

    for (of, power) in common.iter().enumerate().filter(|(_, power)| **power > 0) {
        let mut powers = vec![0; width];
        powers[of] = 1;
        let part = Poly(BTreeMap::from([(powers, Rat::one())]));

        for _ in 0..*power {
            rest = rest.over(&part).unwrap_or(rest);
        }

        keep(part, *power);
    }

    let mut stack = vec![rest];

    while let Some(one) = stack.pop() {
        if one.plain().is_some() {
            continue;
        }

        match halved(&one) {
            Some((a, b)) if !halted() => stack.extend([a, b]),
            _ => keep(one, 1),
        }
    }

    found.sort_by_key(|(part, _)| {
        (
            part.0.keys().map(|powers| powers.iter().sum::<u32>()).max(),
            part.0.len(),
        )
    });
    (content, found)
}

// Two parts of a polynomial, when it has two
fn halved(one: &Poly) -> Option<(Poly, Poly)> {
    let width = one.width();
    let used: Vec<usize> = (0..width).filter(|of| one.degree(*of) > 0).collect();
    let cut = |part: Poly| {
        let part = part.primitive();
        let rest = one.over(&part)?;
        (part.plain().is_none() && rest.plain().is_none()).then(|| (part, rest.primitive()))
    };

    // A factor there twice is one of what it has in common with its slope
    for of in &used {
        let slope = slope(one, *of);
        let common = gcd(one, &slope);

        if common.plain().is_none()
            && let Some(found) = cut(common)
        {
            return Some(found);
        }
    }

    // Several letters are made one, each a power of it so large that none meets another
    let mut step = 1_usize;
    let mut steps = Vec::new();

    for of in &used {
        steps.push((*of, step, one.degree(*of) as usize + 1));
        step *= one.degree(*of) as usize + 1;

        if step > 60 {
            return None;
        }
    }

    let mut single = vec![Rat::zero(); step];

    for (powers, value) in &one.0 {
        let at: usize = steps
            .iter()
            .map(|(of, step, _)| powers[*of] as usize * step)
            .sum();
        single[at] += value;
    }

    let back = |part: &[Rat]| {
        let mut made = Poly::zero();

        for (at, value) in part
            .iter()
            .enumerate()
            .filter(|(_, value)| !value.is_zero())
        {
            let mut powers = vec![0; width];

            for (of, step, room) in &steps {
                powers[*of] = (at / step % room) as u32;
            }

            made.0.insert(powers, value.clone());
        }

        made
    };

    while single.last().is_some_and(Zero::is_zero) {
        single.pop();
    }

    parts_of_one(&single, &mut |part| cut(back(part)))
}

fn slope(one: &Poly, of: usize) -> Poly {
    let mut made = Poly::zero();

    for (powers, value) in one.0.iter().filter(|(powers, _)| powers[of] > 0) {
        let mut powers = powers.clone();
        powers[of] -= 1;
        let value = value * rat(i64::from(powers[of]) + 1, 1);
        made.0.insert(powers, value);
    }

    made
}

// Factors of a polynomial of one letter: roots put together until their product has whole numbers. `keep` divides
fn parts_of_one<T>(one: &[Rat], keep: &mut dyn FnMut(&[Rat]) -> Option<T>) -> Option<T> {
    let degree = one.len().checked_sub(1).filter(|d| (2..=40).contains(d))?;
    let lead = number(&one[degree]);
    let numbers: Vec<f64> = one.iter().map(number).collect();
    let roots = roots(&numbers)?;
    let most = degree / 2;
    let mut tried = 0_usize;

    for count in 1..=most {
        let mut chosen: Vec<usize> = (0..count).collect();

        loop {
            tried += 1;
            burn(count);

            if halted() || tried > 60_000 {
                return None;
            }

            // Its sum first: most choices are no whole number there already
            let sum: f64 = chosen.iter().map(|at| roots[*at].0).sum::<f64>() * lead;
            let turned: f64 = chosen.iter().map(|at| roots[*at].1).sum();

            if turned.abs() < 1e-6 && (sum - sum.round()).abs() < 1e-5 * (1.0 + sum.abs()) {
                let mut product = vec![(lead, 0.0)];

                for at in &chosen {
                    let (x, y) = roots[*at];
                    let mut next = vec![(0.0, 0.0); product.len() + 1];

                    for (k, (a, b)) in product.iter().enumerate() {
                        next[k + 1].0 += a;
                        next[k + 1].1 += b;
                        next[k].0 -= a * x - b * y;
                        next[k].1 -= a * y + b * x;
                    }

                    product = next;
                }

                let near = product.iter().all(|(a, b)| {
                    b.abs() < 1e-4 * (1.0 + a.abs())
                        && (a - a.round()).abs() < 1e-4 * (1.0 + a.abs())
                });

                if near {
                    let part: Option<Vec<Rat>> = product
                        .iter()
                        .map(|(a, _)| BigRational::from_float(a.round()))
                        .collect();

                    if let Some(found) = part.and_then(|part| keep(&part)) {
                        return Some(found);
                    }
                }
            }

            // The next choice
            let Some(at) = (0..count)
                .rev()
                .find(|at| chosen[*at] < degree - count + at)
            else {
                break;
            };
            chosen[at] += 1;

            for next in at + 1..count {
                chosen[next] = chosen[next - 1] + 1;
            }
        }
    }

    None
}

/// roots
///
/// Args:    of: a polynomial's numbers, from the constant one
/// Returns: its roots, each a number and what it is of i, all found together (Aberth's way)
pub fn roots(of: &[f64]) -> Option<Vec<(f64, f64)>> {
    let degree = of.len().checked_sub(1)?;
    let lead = of[degree];

    if degree == 0 || lead == 0.0 || of.iter().any(|one| !one.is_finite()) {
        return None;
    }

    let far = 1.0
        + of[..degree]
            .iter()
            .map(|one| (one / lead).abs())
            .fold(0.0, f64::max);
    let radius = far.min(
        2.0 * (1..=degree)
            .map(|k| (of[degree - k] / lead).abs().powf(1.0 / k as f64))
            .fold(0.0, f64::max),
    );
    let mut at: Vec<(f64, f64)> = (0..degree)
        .map(|k| {
            let angle = std::f64::consts::TAU * k as f64 / degree as f64 + 0.4;
            (
                radius.max(1e-6) * 0.6 * angle.cos(),
                radius.max(1e-6) * 0.6 * angle.sin(),
            )
        })
        .collect();
    let over = |(a, b): (f64, f64), (c, d): (f64, f64)| {
        let long = c * c + d * d;
        ((a * c + b * d) / long, (b * c - a * d) / long)
    };

    for _ in 0..400 {
        let mut moved = 0.0_f64;

        for k in 0..degree {
            burn(1);
            let (x, y) = at[k];
            let (mut value, mut slope) = ((0.0, 0.0), (0.0, 0.0));

            for one in of.iter().rev() {
                slope = (
                    slope.0 * x - slope.1 * y + value.0,
                    slope.0 * y + slope.1 * x + value.1,
                );
                value = (value.0 * x - value.1 * y + one, value.0 * y + value.1 * x);
            }

            if value == (0.0, 0.0) {
                continue;
            }

            let step = over(value, slope);
            let mut near = (0.0, 0.0);

            for (other, place) in at.iter().enumerate() {
                if other != k {
                    let one = over((1.0, 0.0), (x - place.0, y - place.1));
                    near = (near.0 + one.0, near.1 + one.1);
                }
            }

            let held = (
                1.0 - (step.0 * near.0 - step.1 * near.1),
                -(step.0 * near.1 + step.1 * near.0),
            );
            let step = over(step, held);

            if !(step.0.is_finite() && step.1.is_finite()) {
                at[k] = (x + 1e-3, y + 1e-3);
                moved = 1.0;
                continue;
            }

            at[k] = (x - step.0, y - step.1);
            moved = moved.max(step.0.hypot(step.1) / (1.0 + x.hypot(y)));
        }

        if moved < 1e-15 {
            break;
        }
    }

    at.iter()
        .all(|(x, y)| x.is_finite() && y.is_finite())
        .then_some(at)
}

/// coefficients
///
/// Args:    one: an expression; x: a letter
/// Returns: its numbers as a polynomial of x, from the constant one, each without x; None when it is none
pub fn coefficients(one: &Ex, x: &Ex) -> Option<Vec<Ex>> {
    let mut made: Vec<Vec<Ex>> = Vec::new();

    for term in expand(one).terms() {
        let (mut power, mut rest) = (0_usize, Vec::new());

        for factor in term.factors() {
            let (base, own) = factor.power();

            if base == *x {
                power += usize::try_from(own.whole()?).ok().filter(|p| *p <= 200)?;
            } else if factor.has(x) {
                return None;
            } else {
                rest.push(factor.clone());
            }
        }

        if made.len() <= power {
            made.resize(power + 1, Vec::new());
        }

        made[power].push(mul(rest));
    }

    let mut made: Vec<Ex> = made.into_iter().map(add).collect();

    while made.len() > 1 && made.last().is_some_and(Ex::is_zero) {
        made.pop();
    }

    Some(made)
}

/// from_coefficients
///
/// Args:    of: from the constant one; x: a letter
/// Returns: the polynomial
pub fn from_coefficients(of: &[Ex], x: &Ex) -> Ex {
    add(of
        .iter()
        .enumerate()
        .map(|(at, one)| mul(vec![one.clone(), pow(x.clone(), int(at as i64))]))
        .collect())
}

/// solve_lines
///
/// Args:    rows: equations of the first degree, each its numbers, then what they add up to
/// Returns: the value of each unknown: the first of them all, when several do; None when there is none
pub fn solve_lines(mut rows: Vec<Vec<Ex>>, unknowns: usize) -> Option<Vec<Option<Ex>>> {
    let mut led = vec![None; unknowns];
    let mut next = 0;

    for of in 0..unknowns {
        // A number to divide by rather than a letter
        let Some(at) = (next..rows.len())
            .filter(|at| !rows[*at][of].is_zero())
            .min_by_key(|at| (rows[*at][of].constant().is_none(), rows[*at][of].size()))
        else {
            continue;
        };
        rows.swap(next, at);
        let lead = rows[next][of].clone();

        for one in &mut rows[next] {
            *one = tidy(&div(one.clone(), lead.clone()));
        }

        let row = rows[next].clone();

        for (at, own) in rows.iter_mut().enumerate() {
            if at != next && !own[of].is_zero() {
                let times = own[of].clone();

                for (one, by) in own.iter_mut().zip(&row) {
                    *one = tidy(&sub(one.clone(), mul(vec![times.clone(), by.clone()])));
                }
            }
        }

        if halted() {
            return None;
        }

        led[of] = Some(next);
        next += 1;
    }

    if rows[next..].iter().any(|row| !row[unknowns].is_zero()) {
        return None;
    }

    Some(
        led.into_iter()
            .map(|row| {
                let row = &rows[row?];
                // One that depends on another has no value of its own
                (row[..unknowns].iter().filter(|one| !one.is_zero()).count() == 1)
                    .then(|| row[unknowns].clone())
            })
            .collect(),
    )
}

/// The shortest of an expression multiplied out and of its one fraction, for the steps of a calculation.
pub fn tidy(one: &Ex) -> Ex {
    if matches!(one, Ex::Num(_) | Ex::Letter(_)) {
        return one.clone();
    }

    let open = expand(one);
    match together(one) {
        Some(made) if made.size() < open.size() => made,
        _ => open,
    }
}

/// apart
///
/// Args:    one: a fraction; x: its letter
/// Returns: it as a sum of a polynomial and of simple fractions
pub fn apart(one: &Ex, x: &Ex) -> Option<Ex> {
    Some(add(simple_parts(one, x)?
        .into_iter()
        .map(|(above, below, times)| div(above, pow(below, int(i64::from(times)))))
        .collect()))
}

/// simple_parts
///
/// Args:    one: a fraction; x: its letter
/// Returns: its polynomial over 1, then each simple fraction: above, below, and the power below is raised to
pub fn simple_parts(one: &Ex, x: &Ex) -> Option<Vec<(Ex, Ex, u32)>> {
    let made = Fraction::of(one, Some(x))?;

    // Each of its parts is x, or has none
    if made.parts.iter().any(|part| part != x && part.has(x)) {
        return None;
    }

    let above = coefficients(&made.write(&made.above), x)?;
    let (count, list) = factors(&made.below);
    let below: Vec<(Vec<Ex>, u32)> = list
        .iter()
        .map(|(part, times)| Some((coefficients(&made.write(part), x)?, *times)))
        .collect::<Option<_>>()?;
    // What has no x below is a number of it
    let (plain, below): (Vec<_>, Vec<_>) = below.into_iter().partition(|(part, _)| part.len() == 1);
    let scale = mul(plain
        .into_iter()
        .map(|(part, times)| pow(part[0].clone(), int(-i64::from(times))))
        .chain([pow(Ex::Num(count), int(-1))])
        .collect());
    let whole = below.iter().fold(vec![int(1)], |made, (part, times)| {
        (0..*times).fold(made, |made, _| product(&made, part))
    });
    let (quotient, rest) = divide(&above, &whole)?;
    let mut found = Vec::new();

    if quotient.iter().any(|one| !one.is_zero()) {
        let own = mul(vec![scale.clone(), from_coefficients(&quotient, x)]);
        found.push((expand(&own), int(1), 1));
    }

    let degree = whole.len() - 1;

    if degree == 0 || rest.iter().all(Ex::is_zero) {
        return Some(found);
    }

    // The unknown numbers above each simple fraction, found all together
    let mut columns: Vec<Vec<Ex>> = Vec::new();
    let mut shape = Vec::new();

    for (part, times) in &below {
        for power in 1..=*times {
            let mut left = divide(
                &whole,
                &(0..power).fold(vec![int(1)], |made, _| product(&made, part)),
            )?
            .0;
            shape.push((part.clone(), power, part.len() - 1));

            for _ in 0..part.len() - 1 {
                columns.push(left.clone());
                left.insert(0, int(0));
            }
        }
    }

    let rows = (0..degree)
        .map(|at| {
            let mut row: Vec<Ex> = columns
                .iter()
                .map(|one| one.get(at).cloned().unwrap_or_else(|| int(0)))
                .collect();
            row.push(rest.get(at).cloned().unwrap_or_else(|| int(0)));
            row
        })
        .collect();
    let mut values = solve_lines(rows, columns.len())?.into_iter();

    for (part, power, count) in shape {
        let own: Vec<Ex> = values.by_ref().take(count).collect::<Option<_>>()?;

        if own.iter().any(|one| !one.is_zero()) {
            let own = mul(vec![scale.clone(), from_coefficients(&own, x)]);
            found.push((expand(&own), from_coefficients(&part, x), power));
        }
    }

    (!halted()).then_some(found)
}

fn product(a: &[Ex], b: &[Ex]) -> Vec<Ex> {
    let mut made = vec![Vec::new(); a.len() + b.len() - 1];

    for (i, x) in a.iter().enumerate() {
        for (j, y) in b.iter().enumerate() {
            made[i + j].push(mul(vec![x.clone(), y.clone()]));
        }
    }

    made.into_iter().map(|one| expand(&add(one))).collect()
}

/// divide
///
/// Args:    a, b: polynomials of one letter, from the constant number
/// Returns: how many times the second goes in the first, and what is left
pub fn divide(a: &[Ex], b: &[Ex]) -> Option<(Vec<Ex>, Vec<Ex>)> {
    let lead = b.last().filter(|one| !one.is_zero())?;
    let mut left = a.to_vec();
    let mut made = vec![int(0); (a.len() + 1).saturating_sub(b.len()).max(1)];

    while left.len() >= b.len() {
        if halted() {
            return None;
        }

        let times = tidy(&div(left.pop()?, lead.clone()));
        let from = left.len() + 1 - b.len();

        for (at, one) in b[..b.len() - 1].iter().enumerate() {
            left[from + at] = tidy(&sub(
                left[from + at].clone(),
                mul(vec![times.clone(), one.clone()]),
            ));
        }

        made[from] = times;
    }

    Some((made, left))
}

/// simplify
///
/// Args:    one
/// Returns: the shortest way of writing it that was found: each one is checked to be worth the same
pub fn simplify(one: &Ex) -> Ex {
    burn(4);
    let mut best = one.clone();

    for _ in 0..3 {
        let before = best.clone();
        let inner = best.map(&mut |part| {
            if part.size() > 3 {
                simplify(part)
            } else {
                part.clone()
            }
        });
        let mut ways = vec![inner.clone()];
        let one_fraction = attempt(|| together(&inner));
        ways.extend(attempt(|| Some(expand(&inner))));

        if let Some(made) = &one_fraction {
            let (above, below) = sides(made);
            ways.extend(attempt(|| Some(div(above.clone(), factor(&below)?))));
            ways.extend(attempt(|| Some(div(factor(&above)?, below.clone()))));
        }

        ways.extend(one_fraction);
        ways.extend(attempt(|| factor(&inner)));
        let turned: Vec<Ex> = ways
            .iter()
            .chain([&inner])
            .flat_map(|way| {
                [
                    with_circles(way, F::Sin),
                    with_circles(way, F::Cos),
                    half_angles(way),
                    logs(way),
                    merged(way),
                ]
            })
            .flatten()
            .collect();

        for way in &turned {
            ways.extend(attempt(|| together(way)));
            ways.extend(attempt(|| factor(way)));
        }

        ways.extend(turned);

        for way in ways {
            if way.size() < best.size() && !differ(&way, one) {
                best = way;
            }
        }

        if halted() || best == before {
            break;
        }
    }

    best
}

// sin² + cos² is 1: one of the two squared is written by the other, and tan by both
fn with_circles(one: &Ex, kept: F) -> Option<Ex> {
    let mut met = false;
    one.each(&mut |part| met |= matches!(part, Ex::Fun(F::Sin | F::Cos | F::Tan, _)));

    if !met {
        return None;
    }

    fn turn(one: &Ex, kept: F) -> Ex {
        match one {
            Ex::Fun(F::Tan, of) => div(fun(F::Sin, (**of).clone()), fun(F::Cos, (**of).clone())),
            Ex::Pow(base, power) => match (&**base, power.whole()) {
                (Ex::Fun(f @ (F::Sin | F::Cos), of), Some(n @ 2..=12)) if *f != kept => {
                    let of = turn(of, kept);
                    let squared = sub(int(1), pow(fun(kept, of.clone()), int(2)));
                    mul(vec![pow(squared, int(n / 2)), pow(fun(*f, of), int(n % 2))])
                }
                _ => one.map(&mut |part| turn(part, kept)),
            },
            _ => one.map(&mut |part| turn(part, kept)),
        }
    }

    Some(expand(&turn(one, kept)))
}

// 2 sin cos is the sine of the double: each product of a sine and a cosine of one angle
fn half_angles(one: &Ex) -> Option<Ex> {
    fn turn(one: &Ex, met: &mut bool) -> Ex {
        if let Ex::Mul(parts) = one {
            for part in parts.iter() {
                if let Ex::Fun(F::Sin, of) = part {
                    let other = fun(F::Cos, (**of).clone());

                    if parts.contains(&other) {
                        *met = true;
                        let mut rest: Vec<Ex> = parts
                            .iter()
                            .filter(|one| *one != part && **one != other)
                            .cloned()
                            .collect();
                        rest.push(frac_half());
                        rest.push(fun(F::Sin, mul(vec![int(2), (**of).clone()])));
                        return turn(&mul(rest), met);
                    }
                }
            }
        }

        one.map(&mut |part| turn(part, met))
    }

    let mut met = false;
    let made = turn(one, &mut met);
    met.then_some(made)
}

/// 2^x 3^(-x), made (2/3)^x.
pub fn merged(one: &Ex) -> Option<Ex> {
    fn turn(one: &Ex, met: &mut bool) -> Ex {
        let made = one.map(&mut |part| turn(part, met));
        let Ex::Mul(parts) = &made else { return made };
        let mut bases: Vec<(Ex, Rat)> = Vec::new();
        let mut rest = Vec::new();

        for part in parts.iter() {
            if let Ex::Pow(base, power) = part
                && let Some(base) = base.num().filter(|base| base.is_positive())
                && let (count, own) = power.split()
                && !own.is_one()
                && let Some(times) = count.to_integer().to_i32().filter(|_| count.is_integer())
                && times.abs() < 20
            {
                let raised = base.pow(times);

                match bases.iter_mut().find(|(kept, _)| *kept == own) {
                    Some((_, kept)) => {
                        *met = true;
                        *kept *= raised;
                    }
                    None => bases.push((own, raised)),
                }
            } else {
                rest.push(part.clone());
            }
        }

        if !*met {
            return made;
        }

        rest.extend(
            bases
                .into_iter()
                .map(|(power, base)| pow(Ex::Num(base), power)),
        );
        mul(rest)
    }

    let mut met = false;
    let made = turn(one, &mut met);
    met.then_some(made)
}

fn frac_half() -> Ex {
    Ex::Num(rat(1, 2))
}

// Logarithms of numbers added up: ln(2) + ln(3) is ln(6)
fn logs(one: &Ex) -> Option<Ex> {
    let Ex::Add(terms) = one else { return None };
    let mut inside = Vec::new();
    let mut rest = Vec::new();

    for term in terms.iter() {
        let (count, own) = term.split();
        match own {
            Ex::Fun(F::Ln, of) if of.num().is_some() && count.is_integer() => {
                inside.push(pow((*of).clone(), Ex::Num(count)));
            }
            _ => rest.push(term.clone()),
        }
    }

    (inside.len() > 1).then(|| {
        rest.push(super::tree::ln(mul(inside)));
        add(rest)
    })
}
