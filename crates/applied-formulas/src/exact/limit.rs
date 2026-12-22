// Limits and series (docs/specs/plots-and-algebra.md, item 29). Near a place, an expression is written as a sum of
// powers of how far it is, t, above zero: t⁻¹ - 1/2 + t/12…, the logarithm of t kept as a letter of its own. The first
// power says where it goes. An exponential that goes faster than any power is taken for a letter too, and a part that
// only turns between two bounds is less than what it is multiplied by.

use num_traits::{One, Signed, Zero};

use super::poly::{simplify, tidy, together};
use super::tree::{
    Ex, F, Rat, add, at_least_zero, attempt, burn, div, exp, expand, fun, halted, int, ln, mul,
    neg, pow, rat, sub,
};

/// Where an expression goes.
#[derive(Debug, Clone, PartialEq)]
pub enum Goes {
    To(Ex),
    /// Without end, above zero or below.
    Far(bool),
    /// Another way on each side: from below, then from above.
    Apart(Box<Goes>, Box<Goes>),
}

/// The side a place is come to from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Both,
    Below,
    Above,
}

/// Where a limit is looked for.
#[derive(Debug, Clone, PartialEq)]
pub enum At {
    Place(Ex),
    /// Without end, above zero or below.
    Far(bool),
}

fn near() -> Ex {
    Ex::Letter("\u{2}t".into())
}

// The logarithm of how far it is, which goes below without end
fn deep() -> Ex {
    Ex::Letter("\u{2}l".into())
}

/// limit
///
/// Args:    one: an expression; x: its letter; at: where it goes; side: from where
/// Returns: where the expression goes; None when it was not found
pub fn limit(one: &Ex, x: &Ex, at: &At, side: Side) -> Option<Goes> {
    if !one.has(x) {
        return Some(Goes::To(one.clone()));
    }

    let t = near();
    let from = |place: Ex| super::tree::with_positive(&t, || goes(&one.put(x, &place), &t, 6));

    match at {
        At::Far(above) => from(mul(vec![
            int(if *above { 1 } else { -1 }),
            pow(t.clone(), int(-1)),
        ])),
        At::Place(place) => {
            let below = || from(sub(place.clone(), t.clone()));
            let above = || from(add(vec![place.clone(), t.clone()]));
            match side {
                Side::Below => below(),
                Side::Above => above(),
                Side::Both => {
                    let (below, above) = (below(), above());
                    match (below, above) {
                        (Some(a), Some(b)) if same(&a, &b) => Some(a),
                        (Some(a), Some(b)) => Some(Goes::Apart(a.into(), b.into())),
                        // Not defined on one side, as √x at 0: the other says it
                        (Some(a), None) if !lives(one, x, place, 1.0) => Some(a),
                        (None, Some(b)) if !lives(one, x, place, -1.0) => Some(b),
                        _ => None,
                    }
                }
            }
        }
    }
}

fn lives(one: &Ex, x: &Ex, place: &Ex, way: f64) -> bool {
    let Some(place) = place.constant() else {
        return true;
    };
    [1e-3, 1e-5].iter().any(|far| {
        one.value(&|letter| if letter == x { place + way * far } else { 0.7 })
            .is_finite()
    })
}

fn same(a: &Goes, b: &Goes) -> bool {
    match (a, b) {
        (Goes::To(a), Goes::To(b)) => a == b || tidy(&sub(a.clone(), b.clone())).is_zero(),
        (a, b) => a == b,
    }
}

fn goes(one: &Ex, t: &Ex, tries: u32) -> Option<Goes> {
    burn(4);

    if halted() || tries == 0 {
        return None;
    }

    if !one.has(t) {
        return Some(Goes::To(simplify(one)));
    }

    let whole = attempt(|| first_of(one, t));

    if whole.is_some() {
        return whole;
    }

    let one = &super::poly::merged(&expand(one)).unwrap_or_else(|| one.clone());
    attempt(|| fastest(one, t, tries)).or_else(|| attempt(|| held(one, t, tries)))
}

// Where the first power of its series goes
fn first_of(one: &Ex, t: &Ex) -> Option<Goes> {
    for count in [3, 8, 14] {
        let made = attempt(|| series_of(one, t, count))?;
        let first = made.terms.iter().find(|(_, value)| !tidy(value).is_zero());

        if let Some((power, value)) = first {
            if power.is_positive() {
                return Some(Goes::To(int(0)));
            }

            // The logarithm it has goes below without end
            let value = tidy(value);
            let of = super::poly::coefficients(&value, &deep())?;
            let turns = of.len() - 1;

            if power.is_zero() && turns == 0 {
                return Some(Goes::To(simplify(&value)));
            }

            let sign = sign_of(&of[turns])?;
            return Some(Goes::Far(sign == (turns % 2 == 0)));
        }

        if made.whole {
            return Some(Goes::To(int(0)));
        }
    }

    None
}

fn sign_of(one: &Ex) -> Option<bool> {
    match one.constant() {
        Some(value) if value.abs() > 1e-12 => Some(value > 0.0),
        Some(_) => None,
        None if super::tree::positive(one) => Some(true),
        None if one.is_negative() => Some(false),
        None => None,
    }
}

/// Series
///
/// Usage:  terms of growing powers of t, the first ones; `whole` when there is none after; `end` the first power that
///         is not known.
#[derive(Debug, Clone)]
pub struct Series {
    pub terms: Vec<(Rat, Ex)>,
    pub whole: bool,
    pub end: Rat,
}

impl Series {
    fn of(value: Ex) -> Series {
        Series {
            terms: vec![(Rat::zero(), value)],
            whole: true,
            end: Rat::zero(),
        }
        .tidied()
    }

    fn tidied(mut self) -> Series {
        self.terms.sort_by(|a, b| a.0.cmp(&b.0));
        let mut made: Vec<(Rat, Ex)> = Vec::new();

        for (power, value) in self.terms {
            match made.last_mut() {
                Some((own, kept)) if *own == power => *kept = add(vec![kept.clone(), value]),
                _ => made.push((power, value)),
            }
        }

        let (whole, end) = (self.whole, &self.end);
        made.retain_mut(|(power, value)| {
            *value = expand(value);
            !value.is_zero() && (whole || *power < *end)
        });
        self.terms = made;
        self
    }

    fn lowest(&self) -> Rat {
        self.terms.first().map_or_else(
            || {
                if self.whole {
                    Rat::zero()
                } else {
                    self.end.clone()
                }
            },
            |(power, _)| power.clone(),
        )
    }

    fn plus(self, other: Series) -> Series {
        let end = match (self.whole, other.whole) {
            (true, _) => other.end,
            (_, true) => self.end,
            _ => self.end.min(other.end),
        };
        Series {
            whole: self.whole && other.whole,
            terms: self.terms.into_iter().chain(other.terms).collect(),
            end,
        }
        .tidied()
    }

    fn by(&self, other: &Series) -> Series {
        burn(self.terms.len() * other.terms.len());
        let ends = [
            (!self.whole).then(|| &self.end + other.lowest()),
            (!other.whole).then(|| &other.end + self.lowest()),
        ];
        let end = ends.into_iter().flatten().min();
        let mut terms = Vec::new();

        for (a, x) in &self.terms {
            for (b, y) in &other.terms {
                let power = a + b;

                if end.as_ref().is_none_or(|end| power < *end) {
                    terms.push((power, mul(vec![x.clone(), y.clone()])));
                }
            }
        }

        Series {
            terms,
            whole: end.is_none(),
            end: end.unwrap_or_else(Rat::zero),
        }
        .tidied()
    }

    fn scaled(&self, by: &Ex, power: &Rat) -> Series {
        Series {
            terms: self
                .terms
                .iter()
                .map(|(own, value)| (own + power, mul(vec![value.clone(), by.clone()])))
                .collect(),
            whole: self.whole,
            end: &self.end + power,
        }
        .tidied()
    }

    // It known less far, for the work to be short
    fn cut(mut self, count: usize) -> Series {
        if self.terms.len() > count {
            self.end = self.terms[count].0.clone();
            self.whole = false;
            self.terms.truncate(count);
        }

        self
    }
}

/// series_of
///
/// Args:    one: an expression; t: how far from the place, above zero; count: how many terms at most
/// Returns: its first terms; None when it has none, as sin(1/t)
pub fn series_of(one: &Ex, t: &Ex, count: usize) -> Option<Series> {
    burn(4);

    if halted() {
        return None;
    }

    if !one.has(t) {
        return Some(Series::of(one.clone()));
    }

    if one == t {
        return Some(Series {
            terms: vec![(Rat::one(), int(1))],
            whole: true,
            end: Rat::zero(),
        });
    }

    // f(u0 + u), from the slopes of f at u0: `next` gives each from the one before
    let from = |inner: &Series, numbers: &dyn Fn(usize) -> Ex| -> Series {
        let mut made = Series::of(numbers(0));
        let mut power = Series::of(int(1));
        let room = if inner.lowest().is_zero() {
            Rat::one()
        } else {
            inner.lowest()
        };

        for n in 1..=count {
            power = power.by(inner).cut(count + 1);

            if power.terms.is_empty() && power.whole {
                return made;
            }

            made = made.plus(power.scaled(&numbers(n), &Rat::zero()));
        }

        let end = room * rat(count as i64 + 1, 1);
        made.end = if made.whole { end } else { made.end.min(end) };
        made.whole = false;
        made.tidied()
    };
    let factorial = |n: usize| int((1..=n as i64).product::<i64>().max(1));
    // What it is at the place, and the rest, which goes to zero
    let split = |inner: Series| -> Option<(Ex, Series)> {
        if inner.lowest().is_negative() {
            return None;
        }

        let (first, rest): (Vec<_>, Vec<_>) = inner
            .terms
            .into_iter()
            .partition(|(power, _)| power.is_zero());

        if !inner.whole && !inner.end.is_positive() {
            return None;
        }

        let first = add(first.into_iter().map(|(_, value)| value).collect());
        Some((
            first,
            Series {
                terms: rest,
                whole: inner.whole,
                end: inner.end,
            },
        ))
    };

    match one {
        Ex::Add(terms) => {
            let mut made = Series::of(int(0));

            for term in terms.iter() {
                made = made.plus(series_of(term, t, count)?);
            }

            Some(made)
        }
        Ex::Mul(parts) => {
            let mut made = Series::of(int(1));

            for part in parts.iter() {
                made = made.by(&series_of(part, t, count)?).cut(count + 6);
            }

            Some(made)
        }
        Ex::Pow(base, power) if !power.has(t) => {
            let inner = series_of(base, t, count)?;

            if let Some(times @ 1..=12) = power.whole() {
                return Some(
                    (1..times).fold(inner.clone(), |made, _| made.by(&inner).cut(count + 6)),
                );
            }

            // c t^k (1 + the rest)
            let (first, value) = inner.terms.first()?.clone();
            let times = power.num();

            if times.is_none() && !first.is_zero() {
                return None;
            }

            if value.has(&deep()) && power.whole().is_none() {
                return None;
            }

            // An even root of what is below zero is no number
            if power.num().is_some_and(|p| !p.is_integer())
                && sign_of(&value) != Some(true)
                && !at_least_zero(&value)
            {
                return None;
            }

            let rest = inner.scaled(&pow(value.clone(), int(-1)), &-first.clone());
            let (_, rest) = split(rest)?;
            let made = from(&rest, &|n| {
                // power (power - 1) … / n!
                let above = (0..n as i64).map(|k| sub((**power).clone(), int(k)));
                div(mul(above.collect()), factorial(n))
            });
            let raised = times.map_or_else(Rat::zero, |times| times * &first);
            Some(made.scaled(&pow(value, (**power).clone()), &raised))
        }
        Ex::Pow(base, power) => {
            let inside = mul(vec![(**power).clone(), ln((**base).clone())]);
            let (first, rest) = split(series_of(&inside, t, count)?)?;
            let made = from(&rest, &|n| pow(factorial(n), int(-1)));

            // e^(k ln t) is t^k
            let (mut out, mut kept) = (Rat::zero(), Vec::new());

            for term in first.terms() {
                match term.split() {
                    (times, own) if own == deep() => out += times,
                    _ if term.has(&deep()) => return None,
                    _ => kept.push(term.clone()),
                }
            }

            Some(made.scaled(&exp(add(kept)), &out))
        }
        Ex::Fun(f, of) => {
            let inner = series_of(of, t, count)?;

            if *f == F::Ln {
                let (first, value) = inner.terms.first()?.clone();

                if value.has(&deep()) || sign_of(&value) != Some(true) {
                    return None;
                }

                let (_, rest) = split(inner.scaled(&pow(value.clone(), int(-1)), &-first.clone()))?;
                let made = from(&rest, &|n| {
                    if n == 0 {
                        int(0)
                    } else {
                        Ex::Num(rat(if n % 2 == 0 { -1 } else { 1 }, n as i64))
                    }
                });
                let start = add(vec![ln(value), mul(vec![Ex::Num(first), deep()])]);
                return Some(made.plus(Series::of(start)));
            }

            if *f == F::Abs {
                let (_, value) = inner.terms.first()?;
                let sign = if sign_of(value)? != (value.has(&deep())) {
                    1
                } else {
                    -1
                };
                return Some(inner.scaled(&int(sign), &Rat::zero()));
            }

            if *f == F::Tan {
                let whole = div(fun(F::Sin, (**of).clone()), fun(F::Cos, (**of).clone()));
                return series_of(&whole, t, count);
            }

            // An arc tangent far away is a quarter turn less that of one over it
            if *f == F::Atan && inner.lowest().is_negative() {
                let above = sign_of(&inner.terms.first()?.1)?;
                let quarter = mul(vec![Ex::Num(rat(if above { 1 } else { -1 }, 2)), Ex::Pi]);
                let over = fun(F::Atan, pow((**of).clone(), int(-1)));
                return Some(Series::of(quarter).plus(series_of(&neg(over), t, count)?));
            }

            let (first, rest) = split(inner)?;

            if first.has(&deep()) {
                return None;
            }

            match f {
                F::Sin | F::Cos => {
                    let (s, c) = (fun(F::Sin, first.clone()), fun(F::Cos, first));
                    let turn = usize::from(*f == F::Cos);
                    Some(from(&rest, &|n| {
                        let own = match (n + turn) % 4 {
                            0 => s.clone(),
                            1 => c.clone(),
                            2 => neg(s.clone()),
                            _ => neg(c.clone()),
                        };
                        div(own, factorial(n))
                    }))
                }
                _ => {
                    // The slopes of an arc, one after the other
                    let u = Ex::Letter("\u{2}u".into());
                    let mut slopes = vec![fun(*f, u.clone())];

                    for _ in 0..count {
                        let next = super::calculus::derive(slopes.last()?, &u);
                        let short = together(&next).filter(|made| made.size() < next.size());
                        slopes.push(short.unwrap_or(next));
                    }

                    let values: Vec<Ex> = slopes
                        .iter()
                        .enumerate()
                        .map(|(n, slope)| div(slope.put(&u, &first), factorial(n)))
                        .collect();
                    if halted() {
                        None
                    } else {
                        Some(from(&rest, &|n| values[n].clone()))
                    }
                }
            }
        }
        _ => None,
    }
}

// The exponential that goes the fastest taken for a letter, w, less than any power of t
fn fastest(one: &Ex, t: &Ex, tries: u32) -> Option<Goes> {
    let mut found: Vec<Ex> = Vec::new();
    one.each(&mut |part| {
        if let Ex::Pow(base, power) = part
            && power.has(t)
        {
            let own = mul(vec![(**power).clone(), ln((**base).clone())]);

            if !found.contains(&own) {
                found.push(own);
            }
        }
    });
    found.retain(|own| matches!(goes(own, t, tries - 1), Some(Goes::Far(_))));
    // The one no other is without end beside
    let lead = found.iter().find(|own| {
        found.iter().all(|other| {
            matches!(
                goes(&tidy(&div(other.clone(), (*own).clone())), t, tries - 1),
                Some(Goes::To(_))
            )
        })
    })?;
    let falls = goes(lead, t, tries - 1)? == Goes::Far(false);
    let lead = if falls {
        lead.clone()
    } else {
        neg(lead.clone())
    };
    let w = Ex::Letter(format!("\u{3}w{tries}").into());

    // Each power written by it: e^(c lead + rest) is w^c e^rest
    fn turn(one: &Ex, lead: &Ex, w: &Ex, t: &Ex, tries: u32) -> Ex {
        if let Ex::Pow(base, power) = one
            && power.has(t)
        {
            let own = mul(vec![(**power).clone(), ln((**base).clone())]);
            let share = goes(&tidy(&div(own.clone(), lead.clone())), t, tries - 1);

            if let Some(Goes::To(share)) = share
                && !share.is_zero()
            {
                let rest = expand(&sub(own, mul(vec![share.clone(), lead.clone()])));
                return mul(vec![pow(w.clone(), share), exp(rest)]);
            }
        }

        one.map(&mut |part| turn(part, lead, w, t, tries))
    }

    let made = turn(one, &lead, &w, t, tries);

    if !made.has(&w) || found.iter().any(|own| made.has(&exp(own.clone()))) {
        return None;
    }

    super::tree::with_positive(&w, || {
        for count in [2, 5] {
            let made = attempt(|| series_of(&made, &w, count))?;

            for (power, value) in &made.terms {
                // The logarithm of w is what it was taken for
                let value = tidy(&value.put(&deep(), &lead));

                if value.is_zero() {
                    continue;
                }

                if power.is_positive() {
                    return Some(Goes::To(int(0)));
                }

                let own = goes(&value, t, tries - 1)?;

                if power.is_zero() {
                    return Some(own);
                }

                return match own {
                    Goes::Far(above) => Some(Goes::Far(above)),
                    Goes::To(one) if !one.is_zero() => Some(Goes::Far(sign_of(&one)?)),
                    // Slower than w, whatever it is: its sign near the place says it
                    _ => {
                        let near = value.value(&|letter| if letter == t { 1e-4 } else { f64::NAN });
                        (near.abs() > 0.0).then_some(Goes::Far(near > 0.0))
                    }
                };
            }

            if made.whole {
                return Some(Goes::To(int(0)));
            }
        }

        None
    })
}

// Whether it stays between two numbers, however t goes
fn bounded(one: &Ex, t: &Ex, tries: u32) -> bool {
    match one {
        Ex::Fun(F::Sin | F::Cos | F::Atan | F::Asin | F::Acos, _) => true,
        Ex::Add(parts) | Ex::Mul(parts) => parts.iter().all(|part| bounded(part, t, tries)),
        Ex::Pow(base, power) if power.num().is_some_and(Signed::is_positive) => {
            bounded(base, t, tries)
        }
        Ex::Fun(F::Abs, of) => bounded(of, t, tries),
        _ if !one.has(t) => true,
        _ => matches!(goes(one, t, tries - 1), Some(Goes::To(_))),
    }
}

// What turns between two bounds, times what goes to zero; or beside what goes without end
fn held(one: &Ex, t: &Ex, tries: u32) -> Option<Goes> {
    let open = expand(one);

    if let Ex::Add(terms) = &open {
        let (kept, others): (Vec<Ex>, Vec<Ex>) = terms
            .iter()
            .cloned()
            .partition(|term| goes(term, t, tries - 1).is_none());

        if kept.is_empty() || others.is_empty() {
            return None;
        }

        let rest = goes(&add(others), t, tries - 1)?;

        if matches!(rest, Goes::Far(_)) && kept.iter().all(|term| bounded(term, t, tries)) {
            return Some(rest);
        }

        // Each of them goes to nothing
        for term in &kept {
            if held(term, t, tries - 1)? != Goes::To(int(0)) {
                return None;
            }
        }

        return Some(rest);
    }

    let (kept, others): (Vec<Ex>, Vec<Ex>) = open
        .factors()
        .iter()
        .cloned()
        .partition(|part| goes(part, t, tries - 1).is_none() && bounded(part, t, tries));

    if kept.is_empty() {
        return None;
    }

    match goes(&mul(others), t, tries - 1)? {
        Goes::To(rest) if rest.is_zero() => Some(Goes::To(int(0))),
        _ => None,
    }
}

/// series
///
/// Args:    one: an expression; x: its letter; at: around where; below: the power it stops before
/// Returns: its terms, those of the powers of x under it
pub fn series(one: &Ex, x: &Ex, at: &Ex, below: u32) -> Option<Ex> {
    let t = near();
    let put = one.put(x, &add(vec![at.clone(), t.clone()]));
    let end = rat(i64::from(below), 1);

    super::tree::with_positive(&t, || {
        for more in [2, 8] {
            let made = attempt(|| series_of(&put, &t, below as usize + more))?;

            if !made.whole && made.end < end {
                continue;
            }

            let far = sub(x.clone(), at.clone());
            let kept: Vec<Ex> = made
                .terms
                .iter()
                .filter(|(power, _)| *power < end)
                .map(|(power, value)| {
                    mul(vec![
                        simplify(value),
                        pow(far.clone(), Ex::Num(power.clone())),
                    ])
                })
                .collect();

            if kept.iter().any(|term| term.has(&deep())) {
                return None;
            }

            return Some(add(kept));
        }

        None
    })
}
