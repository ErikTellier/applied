// An exact expression (docs/specs/plots-and-algebra.md, "Algebra"): rationals of big integers, roots kept as roots,
// letters, and what is made of them, put in one order as it is built, so that two equal sums are one tree. What is
// built is always simplified by the rules that never lengthen it: 2x + x is 3x, sqrt(8) is 2 sqrt(2), sin(pi/6) is 1/2.
//
// Every calculation has a budget (`within`): past it, or on a value that does not exist, the whole of it is given up,
// never a part of it kept.

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::sync::Arc;

use num_bigint::BigInt;
use num_integer::Integer;
use num_rational::BigRational;
use num_traits::{One, Signed, ToPrimitive, Zero};

use super::complex::{has_i, worth};

pub type Rat = BigRational;

/// A function the algebra knows. An exponential is a power of e.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum F {
    Sin,
    Cos,
    Tan,
    Asin,
    Acos,
    Atan,
    Ln,
    Abs,
}

/// Ex
///
/// Usage:  an exact expression, built by `add`, `mul`, `pow` and `fun` alone, which keep it simplified and in order.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Ex {
    Num(Rat),
    Pi,
    E,
    /// A line of the project kept by its name, as one that has a unit.
    Line(i64),
    Letter(Arc<str>),
    Fun(F, Arc<Ex>),
    Pow(Arc<Ex>, Arc<Ex>),
    Mul(Arc<[Ex]>),
    Add(Arc<[Ex]>),
}

/// Why a calculation was given up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Halt {
    /// Its budget is spent, or its numbers grew too large.
    TooLong,
    /// It divides by zero, or takes the logarithm of zero.
    Undefined,
}

// The stack a calculation runs on, half of which it may fill
const STACK: usize = 32 << 20;
// What a small one may fill of the stack it is called on
const ROOM_HERE: usize = 256 << 10;
// The largest number of bits of an exact number
const MOST_BITS: u64 = 4_096;
// The largest whole number looked at for its factors, by trying the primes up to its root
const MOST_TRIED: u64 = 2_000;

thread_local! {
    static ROOM: Cell<usize> = const { Cell::new(ROOM_HERE) };
    static FLOOR: Cell<usize> = const { Cell::new(0) };
    static FUEL: Cell<u64> = const { Cell::new(0) };
    static UNDER_WAY: Cell<bool> = const { Cell::new(false) };
    static HALT: Cell<Option<Halt>> = const { Cell::new(None) };
    static POSITIVE: RefCell<Vec<Ex>> = const { RefCell::new(Vec::new()) };
    // Whether i was met: what only holds of real numbers is looked at then, and costs nothing until
    static MET: Cell<bool> = const { Cell::new(false) };
}

/// within
///
/// Args:    fuel: the steps it may spend; positive: what is held to be more than zero; work: a calculation
/// Returns: what it gives, or why it was given up; `fuel` is less what was spent
/// Purpose: the builders of a tree answer no error, which would be asked for at each sign: the first is kept here
///          It runs on a stack of its own, as a tree is gone through by calls in calls: how deep they go is held too
pub fn within<T: Send>(
    fuel: &mut u64,
    positive: &[Ex],
    work: impl FnOnce() -> T + Send,
) -> Result<T, Halt> {
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .name("exact".to_owned())
            .stack_size(STACK)
            .spawn_scoped(scope, || alone(STACK / 2, fuel, positive, work))
            .map_err(|_| Halt::TooLong)?
            .join()
            .unwrap_or(Err(Halt::TooLong))
    })
}

/// The same where it is called, for a small one: a stack of its own costs more than it.
pub fn here<T>(fuel: &mut u64, work: impl FnOnce() -> T) -> Result<T, Halt> {
    alone(ROOM_HERE, fuel, &[], work)
}

/// Whether a calculation is under way.
pub fn busy() -> bool {
    UNDER_WAY.get()
}

// Where the stack is, about
fn place() -> usize {
    let here = 0_u8;
    std::ptr::from_ref(&here).addr()
}

// What the thread held before a calculation: given back when it ends, whatever the way out, so that nothing of one is
// left to the next, nor taken from the one it is called in
struct Before {
    room: usize,
    floor: usize,
    fuel: u64,
    under_way: bool,
    halt: Option<Halt>,
    positive: Vec<Ex>,
    met: bool,
}

impl Before {
    fn begin(room: usize, fuel: u64, positive: &[Ex]) -> Self {
        Self {
            room: ROOM.replace(room),
            floor: FLOOR.replace(place()),
            fuel: FUEL.replace(fuel),
            under_way: UNDER_WAY.replace(true),
            halt: HALT.replace(None),
            positive: POSITIVE.replace(positive.to_vec()),
            met: MET.replace(false),
        }
    }
}

impl Drop for Before {
    fn drop(&mut self) {
        ROOM.set(self.room);
        FLOOR.set(self.floor);
        FUEL.set(self.fuel);
        UNDER_WAY.set(self.under_way);
        HALT.set(self.halt);
        POSITIVE.set(std::mem::take(&mut self.positive));
        MET.set(self.met);
    }
}

fn alone<T>(
    room: usize,
    fuel: &mut u64,
    positive: &[Ex],
    work: impl FnOnce() -> T,
) -> Result<T, Halt> {
    let _before = Before::begin(room, *fuel, positive);
    let made = work();
    *fuel = FUEL.get();
    match HALT.get() {
        Some(halt) => Err(halt),
        None => Ok(made),
    }
}

/// Whether what is being calculated is given up: a loop ends on it.
pub fn halted() -> bool {
    HALT.get().is_some()
}

/// attempt
///
/// Args:    work: a way that may not lead anywhere
/// Returns: what it gives, or None when it divides by zero: another way is then tried
pub fn attempt<T>(work: impl FnOnce() -> Option<T>) -> Option<T> {
    if halted() {
        return None;
    }

    let made = work();

    if HALT.get() == Some(Halt::Undefined) {
        HALT.set(None);
        return None;
    }

    made.filter(|_| !halted())
}

/// Whether a calculation has met i, or the root of a number below zero.
pub fn met() -> bool {
    MET.get()
}

/// i, the square root of -1 (complex.rs).
pub fn imaginary() -> Ex {
    MET.set(true);
    Ex::Pow(int(-1).into(), frac(1, 2).into())
}

/// An expression that comes from another calculation, told when it has i.
pub fn brought(one: &Ex) -> Ex {
    if has_i(one) {
        MET.set(true);
    }

    one.clone()
}

fn halt(why: Halt) {
    if HALT.get().is_none() {
        HALT.set(Some(why));
    }
}

/// Spends steps. Out of a calculation there is none to spend, and nobody to hear that they are: what a builder answers
/// once given up, 0 or 1, would be taken for the result.
pub fn burn(steps: usize) {
    debug_assert!(busy(), "an expression built out of a calculation");

    if !busy() {
        return;
    }

    let left = FUEL.get().saturating_sub(steps as u64);
    FUEL.set(left);

    if left == 0 || FLOOR.get().abs_diff(place()) > ROOM.get() {
        halt(Halt::TooLong);
    }
}

pub fn rat(n: i64, d: i64) -> Rat {
    Rat::new(n.into(), d.into())
}

pub fn int(n: i64) -> Ex {
    Ex::Num(Rat::from_integer(n.into()))
}

pub fn frac(n: i64, d: i64) -> Ex {
    Ex::Num(rat(n, d))
}

pub fn letter(name: &str) -> Ex {
    Ex::Letter(name.into())
}

impl Ex {
    pub fn num(&self) -> Option<&Rat> {
        match self {
            Ex::Num(value) => Some(value),
            _ => None,
        }
    }

    pub fn whole(&self) -> Option<i64> {
        self.num().filter(|r| r.is_integer())?.to_integer().to_i64()
    }

    pub fn is_zero(&self) -> bool {
        self.num().is_some_and(Zero::is_zero)
    }

    pub fn is_one(&self) -> bool {
        self.num().is_some_and(One::is_one)
    }

    /// Its terms, itself when it is no sum.
    pub fn terms(&self) -> &[Ex] {
        match self {
            Ex::Add(terms) => terms,
            one => std::slice::from_ref(one),
        }
    }

    /// Its factors, itself when it is no product.
    pub fn factors(&self) -> &[Ex] {
        match self {
            Ex::Mul(factors) => factors,
            one => std::slice::from_ref(one),
        }
    }

    /// Its base and its exponent.
    pub fn power(&self) -> (Ex, Ex) {
        match self {
            Ex::Pow(base, power) => ((**base).clone(), (**power).clone()),
            one => (one.clone(), int(1)),
        }
    }

    /// Its number and the rest of its product.
    pub fn split(&self) -> (Rat, Ex) {
        match self {
            Ex::Num(value) => (value.clone(), int(1)),
            Ex::Mul(factors) => match &factors[0] {
                Ex::Num(value) => (value.clone(), rest_of(&factors[1..])),
                _ => (Rat::one(), self.clone()),
            },
            one => (Rat::one(), one.clone()),
        }
    }

    /// Whether a part of it is another.
    pub fn has(&self, part: &Ex) -> bool {
        self == part
            || match self {
                Ex::Fun(_, inner) => inner.has(part),
                Ex::Pow(base, power) => base.has(part) || power.has(part),
                Ex::Mul(parts) | Ex::Add(parts) => parts.iter().any(|one| one.has(part)),
                _ => false,
            }
    }

    /// How long it is to read: what simplifying makes less of.
    pub fn size(&self) -> usize {
        match self {
            Ex::Num(value) => {
                let digits = |n: &BigInt| (n.bits() as usize).div_ceil(10).max(1);
                let below = if value.is_integer() {
                    0
                } else {
                    1 + digits(value.denom())
                };
                digits(value.numer()) + below + usize::from(value.is_negative())
            }
            Ex::Pi | Ex::E | Ex::Line(_) | Ex::Letter(_) => 1,
            Ex::Fun(_, inner) => 2 + inner.size(),
            Ex::Pow(base, power) => match power.num() {
                Some(power) if *power == rat(1, 2) => 2 + base.size(),
                Some(power) if *power == rat(-1, 1) => 2 + base.size(),
                _ => 1 + base.size() + power.size(),
            },
            Ex::Mul(parts) => parts
                .iter()
                .map(|one| one.size() + usize::from(matches!(one, Ex::Add(_))))
                .sum::<usize>(),
            Ex::Add(parts) => parts.iter().map(Ex::size).sum::<usize>() + parts.len() - 1,
        }
    }

    /// Each letter and line it holds, once.
    pub fn letters(&self) -> Vec<Ex> {
        let mut found = Vec::new();
        self.each(&mut |one| {
            if matches!(one, Ex::Letter(_) | Ex::Line(_)) && !found.contains(one) {
                found.push(one.clone());
            }
        });
        found
    }

    /// Visits each part of it, itself first.
    pub fn each(&self, visit: &mut dyn FnMut(&Ex)) {
        visit(self);
        match self {
            Ex::Fun(_, inner) => inner.each(visit),
            Ex::Pow(base, power) => {
                base.each(visit);
                power.each(visit);
            }
            Ex::Mul(parts) | Ex::Add(parts) => parts.iter().for_each(|one| one.each(visit)),
            _ => {}
        }
    }

    /// Itself, each of its parts changed by `with`, built again.
    pub fn map(&self, with: &mut dyn FnMut(&Ex) -> Ex) -> Ex {
        burn(1);
        match self {
            Ex::Fun(f, inner) => fun(*f, with(inner)),
            Ex::Pow(base, power) => pow(with(base), with(power)),
            Ex::Mul(parts) => mul(parts.iter().map(with).collect()),
            Ex::Add(parts) => add(parts.iter().map(with).collect()),
            one => one.clone(),
        }
    }

    /// Itself, a part of it changed for another wherever it is.
    pub fn put(&self, part: &Ex, by: &Ex) -> Ex {
        if self == part {
            by.clone()
        } else if self.has(part) {
            self.map(&mut |one| one.put(part, by))
        } else {
            self.clone()
        }
    }

    /// value
    ///
    /// Args:    at: what each letter and line is worth
    /// Returns: its value as a number, NaN where it has none
    pub fn value(&self, at: &dyn Fn(&Ex) -> f64) -> f64 {
        match self {
            Ex::Num(value) => number(value),
            Ex::Pi => std::f64::consts::PI,
            Ex::E => std::f64::consts::E,
            Ex::Line(_) | Ex::Letter(_) => at(self),
            Ex::Fun(f, inner) => {
                let inner = inner.value(at);
                match f {
                    F::Sin => inner.sin(),
                    F::Cos => inner.cos(),
                    F::Tan => inner.tan(),
                    F::Asin => inner.asin(),
                    F::Acos => inner.acos(),
                    F::Atan => inner.atan(),
                    F::Ln => inner.ln(),
                    F::Abs => inner.abs(),
                }
            }
            Ex::Pow(base, power) => {
                let base = base.value(at);
                match power.num() {
                    Some(half) if *half == rat(1, 2) => base.sqrt(),
                    _ => base.powf(power.value(at)),
                }
            }
            Ex::Mul(parts) => parts.iter().map(|one| one.value(at)).product(),
            Ex::Add(parts) => parts.iter().map(|one| one.value(at)).sum(),
        }
    }

    /// Its value when it has no letter.
    pub fn constant(&self) -> Option<f64> {
        if self.letters().is_empty() {
            Some(self.value(&|_| f64::NAN)).filter(|value| !value.is_nan())
        } else {
            None
        }
    }

    /// Whether it is less than zero, as far as it is known.
    pub fn is_negative(&self) -> bool {
        self.constant().is_some_and(|value| value < -1e-12) || positive(&neg(self.clone()))
    }
}

/// An exact number as the nearest one.
pub fn number(value: &Rat) -> f64 {
    value.to_f64().unwrap_or(f64::NAN)
}

fn rest_of(factors: &[Ex]) -> Ex {
    match factors {
        [one] => one.clone(),
        many => Ex::Mul(many.into()),
    }
}

pub fn neg(one: Ex) -> Ex {
    mul(vec![int(-1), one])
}

pub fn sub(a: Ex, b: Ex) -> Ex {
    add(vec![a, neg(b)])
}

pub fn div(a: Ex, b: Ex) -> Ex {
    mul(vec![a, pow(b, int(-1))])
}

pub fn sqrt(one: Ex) -> Ex {
    pow(one, frac(1, 2))
}

pub fn square(one: &Ex) -> Ex {
    pow(one.clone(), int(2))
}

pub fn exp(one: Ex) -> Ex {
    pow(Ex::E, one)
}

pub fn ln(one: Ex) -> Ex {
    fun(F::Ln, one)
}

/// positive
///
/// Args:    one: an expression
/// Returns: whether it is surely more than zero
pub fn positive(one: &Ex) -> bool {
    if met() && has_i(one) {
        return false;
    }

    match one {
        Ex::Num(value) => value.is_positive(),
        Ex::Pi | Ex::E => true,
        Ex::Letter(_) | Ex::Line(_) => POSITIVE.with_borrow(|held| held.contains(one)),
        Ex::Pow(base, _) if positive(base) => true,
        Ex::Mul(parts) if parts.iter().all(positive) => true,
        Ex::Add(parts) if parts.iter().all(at_least_zero) && parts.iter().any(positive) => true,
        _ => one.constant().is_some_and(|value| value > 1e-9),
    }
}

/// Whether it is surely zero or more.
pub fn at_least_zero(one: &Ex) -> bool {
    if met() && has_i(one) {
        return false;
    }

    match one {
        Ex::Num(value) => !value.is_negative(),
        Ex::Fun(F::Abs, _) => true,
        Ex::Pow(_, power) if power.whole().is_some_and(|n| n % 2 == 0) => true,
        // An even root has a value of its own only so
        Ex::Pow(_, power) if power.num().is_some_and(|p| p.denom().is_even()) => true,
        Ex::Mul(parts) | Ex::Add(parts) if parts.iter().all(at_least_zero) => true,
        _ => positive(one),
    }
}

/// add
///
/// Args:    terms
/// Returns: their sum, like terms put together
pub fn add(terms: Vec<Ex>) -> Ex {
    burn(terms.len() + 1);

    if halted() {
        return int(0);
    }

    let mut like: BTreeMap<Ex, Rat> = BTreeMap::new();
    let mut stack: Vec<Ex> = terms;

    while let Some(term) = stack.pop() {
        match &term {
            Ex::Add(own) => stack.extend(own.iter().cloned()),
            _ => {
                let (count, rest) = term.split();

                // -(b + c), whose terms may meet others
                if let Ex::Add(own) = &rest {
                    stack.extend(
                        own.iter()
                            .map(|one| mul(vec![Ex::Num(count.clone()), one.clone()])),
                    );
                } else {
                    *like.entry(rest).or_insert_with(Rat::zero) += count;
                }
            }
        }
    }

    let mut made: Vec<Ex> = like
        .into_iter()
        .filter(|(_, count)| !count.is_zero())
        .map(|(rest, count)| times(count, rest))
        .collect();

    match made.len() {
        0 => int(0),
        1 => made.remove(0),
        _ => {
            made.sort_unstable();
            Ex::Add(made.into())
        }
    }
}

// A number and what it multiplies, which is no number and starts by none
fn times(count: Rat, rest: Ex) -> Ex {
    if rest.is_one() {
        return Ex::Num(count);
    }

    if count.is_one() {
        return rest;
    }

    let mut factors = vec![Ex::Num(count)];
    factors.extend(rest.factors().iter().cloned());
    Ex::Mul(factors.into())
}

/// mul
///
/// Args:    factors
/// Returns: their product, the powers of one base put together
pub fn mul(factors: Vec<Ex>) -> Ex {
    burn(factors.len() + 1);

    if halted() {
        return int(1);
    }

    let mut count = Rat::one();
    let mut powers: BTreeMap<Ex, Vec<Ex>> = BTreeMap::new();
    let mut stack = factors;

    while let Some(factor) = stack.pop() {
        match factor {
            Ex::Num(value) => count *= value,
            Ex::Mul(own) => stack.extend(own.iter().cloned()),
            other => {
                let (base, power) = other.power();
                powers.entry(base).or_default().push(power);
            }
        }
    }

    if count.is_zero() {
        return int(0);
    }

    let mut made = Vec::with_capacity(powers.len());
    let mut again = false;

    for (base, mut own) in powers {
        if own.len() == 1 {
            let power = own.remove(0);
            made.push(if power.is_one() {
                base
            } else {
                Ex::Pow(base.into(), power.into())
            });
            continue;
        }

        let raised = pow(base.clone(), add(own));
        again |= matches!(raised, Ex::Num(_) | Ex::Mul(_)) || raised.power().0 != base;
        made.push(raised);
    }

    if again {
        made.push(Ex::Num(count));
        return mul(made);
    }

    too_large(&count);
    made.sort_unstable();
    times(
        count,
        if made.is_empty() {
            int(1)
        } else {
            rest_of(&made)
        },
    )
}

fn too_large(value: &Rat) {
    if value.numer().bits() + value.denom().bits() > MOST_BITS {
        halt(Halt::TooLong);
    }
}

/// The primes of a whole number, each with its power; what is left of a large one is kept as one.
pub fn primes(of: &BigInt) -> Vec<(BigInt, u32)> {
    let mut left = of.abs();
    let mut found = Vec::new();
    let mut by = 2_u64;

    while by <= MOST_TRIED && BigInt::from(by) * by <= left {
        let mut times = 0;

        while (&left % by).is_zero() {
            left /= by;
            times += 1;
        }

        if times > 0 {
            found.push((BigInt::from(by), times));
        }

        by += if by == 2 { 1 } else { 2 };
    }

    if !left.is_one() && !left.is_zero() {
        let root = left.sqrt();

        if &root * &root == left {
            found.push((root, 2));
        } else {
            found.push((left, 1));
        }
    }

    found
}

// A number to a power that is a fraction: what comes out of the root, and the roots left of primes
fn root(base: &Rat, power: &Rat) -> Ex {
    let mut factors = Vec::new();

    if base.is_negative() {
        // No real number: a root of -1, whose power is between 0 and 1
        MET.set(true);
        let turns = power - (power / rat(2, 1)).floor() * rat(2, 1);
        let kept = if turns > Rat::one() {
            factors.push(int(-1));
            turns - Rat::one()
        } else {
            turns
        };
        factors.push(match kept {
            kept if kept.is_zero() => int(1),
            kept if kept.is_one() => int(-1),
            kept => Ex::Pow(int(-1).into(), Ex::Num(kept).into()),
        });
    }

    for (part, sign) in [(base.numer(), 1_i64), (base.denom(), -1)] {
        if part.bits() > 200 {
            halt(Halt::TooLong);
        }

        for (prime, times) in primes(part) {
            let whole = power * rat(sign * i64::from(times), 1);
            let out = whole.floor();
            let left = &whole - &out;

            if out.to_integer().abs() > BigInt::from(MOST_BITS) {
                halt(Halt::TooLong);
                return int(1);
            }

            let prime = Rat::from_integer(prime);
            factors.push(Ex::Num(prime.pow(out.to_integer().to_i32().unwrap_or(0))));

            if !left.is_zero() {
                factors.push(Ex::Pow(Ex::Num(prime).into(), Ex::Num(left).into()));
            }
        }
    }

    mul(factors)
}

// The largest number that divides each term of a sum, with the sign of its first term
fn content(terms: &[Ex]) -> Rat {
    let mut above = BigInt::zero();
    let mut below = BigInt::one();

    for term in terms {
        let (count, _) = term.split();
        above = above.gcd(count.numer());
        below = below.lcm(count.denom());
    }

    Rat::new(above, below)
}

/// pow
///
/// Args:    base, power
/// Returns: one to the other
pub fn pow(base: Ex, power: Ex) -> Ex {
    burn(1);

    if halted() {
        return int(1);
    }

    if power.is_zero() {
        return int(1);
    }

    if power.is_one() || base.is_one() {
        return base;
    }

    if base.is_zero() {
        match power.constant() {
            Some(value) if value > 0.0 => return int(0),
            Some(_) => {
                halt(Halt::Undefined);
                return int(0);
            }
            None => return Ex::Pow(base.into(), power.into()),
        }
    }

    if met() && (has_i(&base) || has_i(&power)) {
        return raised(base, power);
    }

    // The root of a sum that is below zero is one of -1: √(1 - √2)
    if let Ex::Num(p) = &power
        && !p.is_integer()
        && !matches!(base, Ex::Num(_) | Ex::Letter(_) | Ex::Line(_))
        && base.constant().is_some_and(|value| value < -1e-12)
    {
        return mul(vec![pow(neg(base), power.clone()), pow(int(-1), power)]);
    }

    match (&base, &power) {
        (Ex::Num(b), Ex::Num(p)) if p.is_integer() => {
            let bits = b.numer().bits().max(b.denom().bits());
            return match p.to_integer().to_i32() {
                Some(n) if bits * u64::from(n.unsigned_abs()) <= MOST_BITS => Ex::Num(b.pow(n)),
                _ => {
                    halt(Halt::TooLong);
                    int(1)
                }
            };
        }
        (Ex::Num(b), Ex::Num(p)) => return root(b, p),
        (Ex::Pow(b, q), _) => {
            let whole = power.whole().is_some();

            if whole || positive(b) || q.num().is_some_and(|q| !q.is_integer()) {
                return pow((**b).clone(), mul(vec![(**q).clone(), power]));
            }

            // The square root of x² is |x|
            if let (Some(q), Ex::Num(p)) = (q.whole(), &power) {
                let both = rat(q, 1) * p;

                if q % 2 == 0 {
                    return pow(fun(F::Abs, (**b).clone()), Ex::Num(both));
                }

                // An even root is only taken of what is not below zero
                if p.denom().is_even() && q > 0 {
                    return pow((**b).clone(), Ex::Num(both));
                }
            }
        }
        (Ex::Mul(parts), _) if power.whole().is_some() => {
            return mul(parts
                .iter()
                .map(|one| pow(one.clone(), power.clone()))
                .collect());
        }
        (Ex::Mul(parts), _) => {
            let mut out = Vec::new();
            let mut kept = Vec::new();

            for part in parts.iter() {
                match part {
                    Ex::Num(value) if value.is_negative() => {
                        out.push(pow(Ex::Num(-value), power.clone()));
                        kept.push(int(-1));
                    }
                    _ if at_least_zero(part) => out.push(pow(part.clone(), power.clone())),
                    _ => kept.push(part.clone()),
                }
            }

            // Two parts below zero make one above: they come out only one by one
            if !out.is_empty() && !out.iter().all(Ex::is_one) {
                let kept = mul(kept);
                out.push(if kept.is_one() {
                    kept
                } else {
                    pow(kept, power)
                });
                return mul(out);
            }
        }
        (Ex::Fun(F::Abs, inner), _) if power.whole().is_some_and(|n| n % 2 == 0) => {
            return pow((**inner).clone(), power);
        }
        (Ex::Add(terms), Ex::Num(p)) => {
            let count = content(terms);

            if !count.is_one() && !p.is_integer() {
                let inner = add(terms
                    .iter()
                    .map(|one| mul(vec![Ex::Num(count.recip()), one.clone()]))
                    .collect());
                return mul(vec![pow(Ex::Num(count), power.clone()), pow(inner, power)]);
            }

            if *p == rat(1, 2)
                && let Some(root) = plain_root(terms)
            {
                return root;
            }

            if *p == -Rat::one()
                && let Some(turned) = turned_over(&base)
            {
                return turned;
            }
        }
        (Ex::E, _) => {
            // e to a logarithm
            let mut out = Vec::new();
            let mut kept = Vec::new();

            for term in power.terms() {
                let factors = term.factors();
                let at = factors
                    .iter()
                    .position(|one| matches!(one, Ex::Fun(F::Ln, _)));

                match at.map(|at| (at, &factors[at])) {
                    Some((at, Ex::Fun(_, inner))) => {
                        let mut rest = factors.to_vec();
                        rest.remove(at);
                        out.push(pow((**inner).clone(), mul(rest)));
                    }
                    _ => kept.push(term.clone()),
                }
            }

            if !out.is_empty() {
                out.push(exp(add(kept)));
                return mul(out);
            }
        }
        _ => {}
    }

    Ex::Pow(base.into(), power.into())
}

// A power where i is: only what holds of complex numbers too is done
fn raised(base: Ex, power: Ex) -> Ex {
    let whole = power.whole().is_some();

    match &base {
        // A root of -1 has its angle between 0 and π, so that a root of it is one of -1 too
        Ex::Pow(b, q) if whole || (b.whole() == Some(-1) && power.num().is_some()) => {
            pow((**b).clone(), mul(vec![(**q).clone(), power]))
        }
        Ex::Mul(parts) if whole => mul(parts
            .iter()
            .map(|one| pow(one.clone(), power.clone()))
            .collect()),
        _ => Ex::Pow(base.into(), power.into()),
    }
}

// The square root of a + b√c, when it is a sum of two roots: √(3 + 2√2) is 1 + √2
fn plain_root(terms: &[Ex]) -> Option<Ex> {
    let [first, second] = terms else { return None };
    let (a, b) = match (first.num(), second.num()) {
        (Some(a), None) => (a.clone(), second),
        (None, Some(a)) => (a.clone(), first),
        _ => return None,
    };
    let squared = square(b).num()?.clone();
    let inside = &a * &a - squared;

    if a.is_negative() || inside.is_negative() {
        return None;
    }

    let apart = sqrt(Ex::Num(inside)).num()?.clone();
    let half = |value: Rat| sqrt(Ex::Num(value / rat(2, 1)));
    let sign = if b.constant()? < 0.0 { -1 } else { 1 };
    Some(add(vec![
        half(&a + &apart),
        mul(vec![int(sign), half(a - apart)]),
    ]))
}

// 1 / (a + b√p), without a root below: once a root at a time
fn turned_over(base: &Ex) -> Option<Ex> {
    if base.constant().is_none() || base.size() > 40 {
        return None;
    }

    let mut found = None;
    base.each(&mut |one| {
        if let Ex::Pow(inner, power) = one
            && inner.num().is_some_and(Signed::is_positive)
            && power.num().is_some_and(|p| *p == rat(1, 2))
        {
            found = Some(one.clone());
        }
    });
    let root = found?;
    let (with, without): (Vec<Ex>, Vec<Ex>) =
        base.terms().iter().cloned().partition(|one| one.has(&root));

    // The root is a factor of each of its terms, and nowhere else in it
    if with.iter().any(|one| !one.factors().contains(&root)) {
        return None;
    }

    let conjugate = add(vec![add(without), neg(add(with))]);
    let below = expand(&mul(vec![base.clone(), conjugate.clone()]));

    if below.is_zero() || below.has(&root) {
        return None;
    }

    Some(expand(&mul(vec![conjugate, pow(below, int(-1))])))
}

/// The most terms a power is expanded to.
const MOST_TERMS: f64 = 2_000.0;

/// expand
///
/// Args:    one
/// Returns: it, its products and its whole powers of sums multiplied out
pub fn expand(one: &Ex) -> Ex {
    if halted() {
        return one.clone();
    }

    let inner = one.map(&mut |part| expand(part));
    let factors: Vec<Vec<Ex>> = inner
        .factors()
        .iter()
        .map(|factor| match factor {
            Ex::Pow(base, power) if matches!(**base, Ex::Add(_)) => match power.whole() {
                Some(times @ 2..=64) => {
                    // As many terms as there are ways to share the power: past some, nobody reads them
                    let count = (1..base.terms().len())
                        .fold(1.0, |all, k| all * (times as f64 + k as f64) / k as f64);

                    if count > MOST_TERMS {
                        halt(Halt::TooLong);
                        return vec![factor.clone()];
                    }

                    let mut made = vec![int(1)];

                    for _ in 0..times {
                        made = distribute(&made, base.terms());
                    }

                    made
                }
                _ => vec![factor.clone()],
            },
            _ => factor.terms().to_vec(),
        })
        .collect();

    if factors.iter().all(|terms| terms.len() == 1) {
        return inner;
    }

    let mut made = vec![int(1)];

    for terms in &factors {
        made = distribute(&made, terms);
    }

    let sum = add(made);

    // What was multiplied may have a product of sums again, a root squared
    let again = sum.terms().iter().any(|term| {
        let sums = term
            .factors()
            .iter()
            .filter(|one| {
                matches!(one, Ex::Add(_))
                    || matches!(one, Ex::Pow(b, p) if matches!(**b, Ex::Add(_)) && p.whole().is_some_and(|n| n > 1))
            })
            .count();
        sums > 0 && term.factors().len() > 1
    });

    if again { expand(&sum) } else { sum }
}

fn distribute(left: &[Ex], right: &[Ex]) -> Vec<Ex> {
    burn(left.len() * right.len());

    if halted() {
        return vec![];
    }

    let made = left
        .iter()
        .flat_map(|a| right.iter().map(|b| mul(vec![a.clone(), b.clone()])))
        .collect();
    add(made).terms().to_vec()
}

// The sine of a share of a half turn, from 0 to 1/2 of it
fn sine_of(share: &Rat) -> Option<Ex> {
    let six_two = |sign: i64| {
        mul(vec![
            frac(1, 4),
            add(vec![sqrt(int(6)), mul(vec![int(sign), sqrt(int(2))])]),
        ])
    };
    let five = |sign: i64, inside: i64| {
        // √(10 ± 2√5) / 4
        let _ = inside;
        mul(vec![
            frac(1, 4),
            sqrt(add(vec![int(10), mul(vec![int(2 * sign), sqrt(int(5))])])),
        ])
    };
    let golden = |sign: i64| mul(vec![frac(1, 4), add(vec![sqrt(int(5)), int(sign)])]);
    let is = |n, d| *share == rat(n, d);

    Some(match () {
        () if share.is_zero() => int(0),
        () if is(1, 12) => expand(&six_two(-1)),
        () if is(1, 10) => expand(&golden(-1)),
        () if is(1, 8) => mul(vec![frac(1, 2), sqrt(add(vec![int(2), neg(sqrt(int(2)))]))]),
        () if is(1, 6) => frac(1, 2),
        () if is(1, 5) => five(-1, 0),
        () if is(1, 4) => mul(vec![frac(1, 2), sqrt(int(2))]),
        () if is(3, 10) => expand(&golden(1)),
        () if is(1, 3) => mul(vec![frac(1, 2), sqrt(int(3))]),
        () if is(3, 8) => mul(vec![frac(1, 2), sqrt(add(vec![int(2), sqrt(int(2))]))]),
        () if is(2, 5) => five(1, 0),
        () if is(5, 12) => expand(&six_two(1)),
        () if is(1, 2) => int(1),
        () => return None,
    })
}

// The sine of any share of a half turn
fn sine(share: &Rat) -> Option<Ex> {
    let two = rat(2, 1);
    let turn = share - (share / &two).floor() * &two;
    let (turn, sign) = if turn >= Rat::one() {
        (turn - Rat::one(), -1)
    } else {
        (turn, 1)
    };
    let turn = if turn > rat(1, 2) {
        Rat::one() - turn
    } else {
        turn
    };
    sine_of(&turn).map(|value| mul(vec![int(sign), value]))
}

const SHARES: [(i64, i64); 13] = [
    (0, 1),
    (1, 12),
    (1, 10),
    (1, 8),
    (1, 6),
    (1, 5),
    (1, 4),
    (3, 10),
    (1, 3),
    (3, 8),
    (2, 5),
    (5, 12),
    (1, 2),
];

// The share of a half turn a term of an angle is: 3/4 for 3π/4
fn half_turns(term: &Ex) -> Option<Rat> {
    match term.split() {
        (count, Ex::Pi) => Some(count),
        (count, _) if count.is_zero() => Some(count),
        _ => None,
    }
}

// Whether an expression is written with a minus in front, for sin(-x) to be -sin(x)
pub fn leads_negative(one: &Ex) -> bool {
    match one {
        Ex::Add(terms) => {
            // By what each is of, for the same one to lead once its signs are turned
            let kept = terms
                .iter()
                .filter(|term| term.num().is_none())
                .map(Ex::split);
            let first = kept.min_by(|a, b| a.1.cmp(&b.1));
            first.is_some_and(|(count, _)| count.is_negative())
        }
        other => other.split().0.is_negative(),
    }
}

/// fun
///
/// Args:    f: a function; of: what it takes
/// Returns: its value, a known one written exactly
pub fn fun(f: F, of: Ex) -> Ex {
    burn(1);

    if halted() {
        return int(1);
    }

    let kept = |of: Ex| Ex::Fun(f, of.into());

    if met() && matches!(f, F::Ln | F::Abs) && has_i(&of) {
        return kept(of);
    }

    match f {
        F::Sin | F::Cos | F::Tan => {
            if let Some(share) = half_turns(&of) {
                let (up, across) = (sine(&share), sine(&(&share + rat(1, 2))));
                match (f, up, across) {
                    (F::Sin, Some(up), _) => return up,
                    (F::Cos, _, Some(across)) => return across,
                    (F::Tan, Some(up), Some(across)) => {
                        let made = div(up, across);
                        return if made.size() > 12 {
                            expand(&made)
                        } else {
                            made
                        };
                    }
                    _ => {}
                }
            }

            if leads_negative(&of) {
                let turned = fun(f, neg_sum(&of));
                return if f == F::Cos { turned } else { neg(turned) };
            }

            // Whole quarter turns come out: sin(x + π) is -sin(x)
            if let Some(share) = of.terms().iter().find_map(half_turns)
                && of.terms().len() > 1
                && (&share * rat(2, 1)).is_integer()
            {
                let rest = sub(of.clone(), mul(vec![Ex::Num(share.clone()), Ex::Pi]));
                let quarters = (&share * rat(2, 1)).to_integer().mod_floor(&4.into());
                let quarters = quarters.to_i64().unwrap_or(0);
                let (s, c) = (|| fun(F::Sin, rest.clone()), || fun(F::Cos, rest.clone()));
                return match (f, quarters) {
                    (F::Sin, 0) | (F::Cos, 3) => s(),
                    (F::Sin, 1) | (F::Cos, 0) => c(),
                    (F::Sin, 2) | (F::Cos, 1) => neg(s()),
                    (F::Sin, _) | (F::Cos, _) => neg(c()),
                    (_, 0 | 2) => fun(F::Tan, rest),
                    _ => neg(pow(fun(F::Tan, rest), int(-1))),
                };
            }

            let beside = |x: &Ex| sqrt(sub(int(1), square(x)));
            match (f, &of) {
                (F::Sin, Ex::Fun(F::Asin, x))
                | (F::Cos, Ex::Fun(F::Acos, x))
                | (F::Tan, Ex::Fun(F::Atan, x)) => (**x).clone(),
                (F::Sin, Ex::Fun(F::Acos, x)) | (F::Cos, Ex::Fun(F::Asin, x)) => beside(x),
                (F::Sin, Ex::Fun(F::Atan, x)) => mul(vec![
                    (**x).clone(),
                    pow(add(vec![int(1), square(x)]), frac(-1, 2)),
                ]),
                (F::Cos, Ex::Fun(F::Atan, x)) => pow(add(vec![int(1), square(x)]), frac(-1, 2)),
                _ => kept(of),
            }
        }
        F::Asin | F::Atan | F::Acos => {
            if of.constant().is_some() {
                for (n, d) in SHARES {
                    let Some(up) = sine_of(&rat(n, d)) else {
                        continue;
                    };
                    let known = match f {
                        F::Atan if (n, d) == (1, 2) => continue,
                        F::Atan => fun(F::Tan, mul(vec![frac(n, d), Ex::Pi])),
                        _ => up,
                    };
                    let angle = |share: Rat| mul(vec![Ex::Num(share), Ex::Pi]);

                    if known == of {
                        return angle(if f == F::Acos {
                            rat(1, 2) - rat(n, d)
                        } else {
                            rat(n, d)
                        });
                    }

                    if neg(known) == of {
                        return angle(if f == F::Acos {
                            rat(1, 2) + rat(n, d)
                        } else {
                            rat(-n, d)
                        });
                    }
                }
            }

            if f != F::Acos && leads_negative(&of) {
                return neg(fun(f, neg_sum(&of)));
            }

            kept(of)
        }
        // A number below zero is half a turn away: ln(-2) is ln(2) + iπ
        F::Ln if of.constant().is_some_and(|value| value < -1e-12) => {
            add(vec![ln(neg(of)), mul(vec![Ex::Pi, imaginary()])])
        }
        F::Ln => match &of {
            Ex::E => int(1),
            Ex::Num(value) if value.is_zero() => {
                halt(Halt::Undefined);
                int(0)
            }
            Ex::Num(value) if value.is_one() => int(0),
            Ex::Num(value) if value.is_positive() => {
                if value.numer().is_one() {
                    return neg(ln(Ex::Num(value.recip())));
                }

                if value.numer().bits() + value.denom().bits() > 200 {
                    return kept(of);
                }

                let all: Vec<(BigInt, u32)> = primes(value.numer())
                    .into_iter()
                    .chain(primes(value.denom()))
                    .collect();
                let times = all.iter().fold(0, |a, (_, n)| a.gcd(n));

                if times > 1 {
                    let root = |n: &BigInt| n.nth_root(times);
                    let inner = Rat::new(root(value.numer()), root(value.denom()));
                    return mul(vec![int(i64::from(times)), ln(Ex::Num(inner))]);
                }

                kept(of)
            }
            Ex::Pow(base, power) if positive(base) => {
                mul(vec![(**power).clone(), ln((**base).clone())])
            }
            Ex::Pow(base, power) if power.whole().is_some_and(|n| n % 2 == 0) => {
                mul(vec![(**power).clone(), ln(fun(F::Abs, (**base).clone()))])
            }
            Ex::Pow(base, power)
                if power
                    .num()
                    .is_some_and(|p| !p.is_integer() || at_least_zero(base)) =>
            {
                mul(vec![(**power).clone(), ln((**base).clone())])
            }
            Ex::Mul(parts) if parts.iter().any(|one| one.power().0 == Ex::E) => {
                let (out, left): (Vec<Ex>, Vec<Ex>) = parts
                    .iter()
                    .cloned()
                    .partition(|one| one.power().0 == Ex::E);
                add(vec![ln(mul(out)), ln(mul(left))])
            }
            _ => kept(of),
        },
        F::Abs => {
            if at_least_zero(&of) {
                return of;
            }

            if of.is_negative() {
                return neg(of);
            }

            match &of {
                Ex::Mul(parts) => {
                    let (out, left): (Vec<Ex>, Vec<Ex>) = parts
                        .iter()
                        .cloned()
                        .partition(|one| one.num().is_some() || at_least_zero(one));

                    if out.is_empty() {
                        return kept(of);
                    }

                    let out = out
                        .into_iter()
                        .map(|one| match one {
                            Ex::Num(value) => Ex::Num(value.abs()),
                            other => other,
                        })
                        .chain([fun(F::Abs, mul(left))])
                        .collect();
                    mul(out)
                }
                Ex::Pow(base, power) if power.whole().is_some() => {
                    pow(fun(F::Abs, (**base).clone()), (**power).clone())
                }
                Ex::Add(_) if leads_negative(&of) => kept(neg_sum(&of)),
                _ => kept(of),
            }
        }
    }
}

/// A sum with each of its signs turned.
pub fn neg_sum(one: &Ex) -> Ex {
    add(one.terms().iter().cloned().map(neg).collect())
}

/// differ
///
/// Args:    a, b: two ways of writing one thing; both: whether what one has and not the other matters
/// Returns: whether they are surely not worth the same, tried at a few places
/// Purpose: an answer is never given that does not check back (acceptance criterion 4)
pub fn differ(a: &Ex, b: &Ex) -> bool {
    let mut letters = a.letters();

    for one in b.letters() {
        if !letters.contains(&one) {
            letters.push(one);
        }
    }

    let mut met_at = 0;
    let with_i = met() && (has_i(a) || has_i(b));

    for turn in 0..24_u32 {
        let at = |one: &Ex| {
            let nth = letters.iter().position(|letter| letter == one).unwrap_or(0);
            // Places of no rule, near and far, on both sides of zero but where a letter is held positive
            let seed = f64::from(turn * 7 + 3) * 0.618_033_988_7 + nth as f64 * 0.414_213_562;
            let place = (seed.fract() - 0.5) * [2.0, 7.0, 0.6, 19.0][turn as usize % 4];
            if positive(one) || turn % 3 == 0 {
                place.abs() + 0.05
            } else {
                place
            }
        };
        if with_i {
            let (own, other) = (worth(a, &at), worth(b, &at));

            if own.is_finite() && other.is_finite() && own.size() < 1e12 {
                met_at += 1;

                if own.minus(other).size() > 1e-6 * (1.0 + own.size().max(other.size())) {
                    return true;
                }
            }

            continue;
        }

        let (own, other) = (a.value(&at), b.value(&at));

        if own.is_finite() && other.is_finite() && own.abs() < 1e12 {
            met_at += 1;

            if (own - other).abs() > 1e-6 * (1.0 + own.abs().max(other.abs())) {
                return true;
            }
        }
    }

    met_at == 0 && !letters.is_empty() && a != b
}

/// with_positive
///
/// Args:    one: a letter; work: what is calculated while it is held to be more than zero
/// Returns: what it gives
pub fn with_positive<T>(one: &Ex, work: impl FnOnce() -> T) -> T {
    POSITIVE.with_borrow_mut(|held| held.push(one.clone()));
    let made = work();
    POSITIVE.with_borrow_mut(|held| {
        if let Some(at) = held.iter().rposition(|own| own == one) {
            held.remove(at);
        }
    });
    made
}
