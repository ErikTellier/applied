// A test calculated over every case at once (docs/specs/formulas.md, item 37): each value is a span,
// from its least to its most, and each operation gives a span that holds every result it may have. It
// may be too wide, never too narrow, so a test it finds true is true in every case. Where it cannot
// say, the cases are cut in two and looked at again, until they settle or the budget is spent.

use std::collections::HashMap;

use crate::doubt::Axis;
use crate::eval::is_prime;
use crate::parse::{Cmp, Const, Formula, Func, Node, Op, Ref};
use crate::sheet::{Given, Sheet};
use crate::unit::{Dims, MAX_HALVES, PLAIN};
use crate::value::{EQUAL, MAX_WHOLE, Quantity, snapped};

/// The steps one test may spend.
const STEPS: u64 = 400_000;
/// What every operation widens a span by, for the rounding of the functions.
const WIDER: f64 = 1e-14;
/// The smallest part a tolerance is cut in, of its whole.
const FINEST: f64 = 1e-6;

/// A number somewhere between two ends.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Span {
    least: f64,
    most: f64,
    dims: Dims,
    /// Whether it is a plain number with no unit shown, the only one rounded here.
    bare: bool,
}

/// A test over every case at once.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tri {
    True,
    False,
    Either,
}

#[derive(Debug, Clone, Copy)]
enum Wide {
    Number(Span),
    Test(Tri),
}

/// The spans cannot say: never an error told, only a doubt left.
struct Lost;

impl Span {
    fn of(value: f64, dims: Dims, bare: bool) -> Span {
        Span {
            least: value,
            most: value,
            dims,
            bare,
        }
    }

    // The two ends of what was calculated, a hair wider than rounding may have moved them
    fn around(values: &[f64], dims: Dims, bare: bool) -> Result<Span, Lost> {
        if values.iter().any(|value| !value.is_finite()) {
            return Err(Lost);
        }

        let least = values.iter().copied().fold(f64::INFINITY, f64::min);
        let most = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);

        Ok(Span {
            least: least - least.abs() * WIDER,
            most: most + most.abs() * WIDER,
            dims,
            bare,
        })
    }

    fn holds(&self, value: f64) -> bool {
        self.least <= value && value <= self.most
    }

    fn add(&self, other: &Span) -> Result<Span, Lost> {
        if self.dims != other.dims {
            return Err(Lost);
        }

        // Two ends that cancel out leave the rounding of what they were, not of what is left
        let slack = [self.least, self.most, other.least, other.most]
            .into_iter()
            .map(f64::abs)
            .fold(0.0, f64::max)
            * WIDER;

        Span::around(
            &[
                self.least + other.least - slack,
                self.most + other.most + slack,
            ],
            self.dims,
            self.bare && other.bare,
        )
    }

    fn negated(&self) -> Span {
        Span {
            least: -self.most,
            most: -self.least,
            ..*self
        }
    }
}

impl Tri {
    fn not(self) -> Tri {
        match self {
            Tri::True => Tri::False,
            Tri::False => Tri::True,
            Tri::Either => Tri::Either,
        }
    }

    fn settled(yes: bool, no: bool) -> Tri {
        if yes {
            Tri::True
        } else if no {
            Tri::False
        } else {
            Tri::Either
        }
    }
}

/// certain
///
/// Args:    sheet: what the test depends on, calculated; line: a test; axes: the values known within a
///          tolerance
/// Returns: whether it holds in every case, for certain; false is only "could not be settled"
pub(crate) fn certain(sheet: &Sheet, line: i64, axes: &[Axis]) -> bool {
    let mut steps = STEPS;
    let mut parts: Vec<Vec<(f64, f64)>> = vec![vec![(-1.0, 1.0); axes.len()]];

    while let Some(part) = parts.pop() {
        let mut run = Intervals {
            sheet,
            given: spans(axes, &part),
            known: HashMap::new(),
            letters: Vec::new(),
            steps: &mut steps,
        };

        match run.line(line) {
            Ok(Wide::Test(Tri::True)) => continue,
            Ok(Wide::Test(Tri::Either)) | Err(Lost) if steps > 0 => {}
            _ => return false,
        }

        // Cut across its longest side
        let Some(longest) = (0..part.len())
            .max_by(|a, b| (part[*a].1 - part[*a].0).total_cmp(&(part[*b].1 - part[*b].0)))
        else {
            return false;
        };
        let (least, most) = part[longest];

        if most - least < FINEST {
            return false;
        }

        let middle = least + (most - least) / 2.0;

        for half in [(middle, most), (least, middle)] {
            let mut part = part.clone();
            part[longest] = half;
            parts.push(part);
        }
    }

    true
}

// The values known within a tolerance, over one part of their cases
fn spans(axes: &[Axis], part: &[(f64, f64)]) -> HashMap<i64, Span> {
    axes.iter()
        .zip(part)
        .map(|(axis, (least, most))| {
            let end = |side: f64| axis.quantity.value + axis.far * side;
            let (a, b) = (end(*least), end(*most));
            (
                axis.id,
                Span {
                    least: a - a.abs() * WIDER,
                    most: b + b.abs() * WIDER,
                    dims: axis.quantity.dims,
                    bare: axis.quantity.hint.is_none(),
                },
            )
        })
        .collect()
}

struct Intervals<'a> {
    sheet: &'a Sheet,
    given: HashMap<i64, Span>,
    known: HashMap<i64, Wide>,
    letters: Vec<(&'a str, f64)>,
    steps: &'a mut u64,
}

impl<'a> Intervals<'a> {
    fn line(&mut self, id: i64) -> Result<Wide, Lost> {
        if let Some(span) = self.given.get(&id) {
            return Ok(Wide::Number(*span));
        }

        if let Some(known) = self.known.get(&id) {
            return Ok(*known);
        }

        let sheet = self.sheet;
        let line = sheet.line(id).ok_or(Lost)?;

        // Calculated without units: the spans follow them
        if line.loose {
            return Err(Lost);
        }

        let found = match &line.given {
            Given::Value(quantity) => Wide::Number(Span::of(
                quantity.value,
                quantity.dims,
                quantity.hint.is_none(),
            )),
            Given::Fault(_) | Given::List(_) => return Err(Lost),
            Given::Formula(formula) => {
                // The letters around are those of the formula that reads this line, not its own
                let letters = std::mem::take(&mut self.letters);
                let found = self.formula(formula);
                self.letters = letters;

                match (found?, &line.chosen) {
                    // A number alone took the unit chosen
                    (Wide::Number(span), Some(chosen)) if span.dims != chosen.dims => {
                        return Err(Lost);
                    }
                    (found, _) => found,
                }
            }
        };
        self.known.insert(id, found);
        Ok(found)
    }

    fn formula(&mut self, formula: &'a Formula) -> Result<Wide, Lost> {
        let Some(range) = &formula.over else {
            return self.node(&formula.root);
        };
        let (from, to) = (self.whole(&range.from)?, self.whole(&range.to)?);
        let mut all = Tri::True;

        for k in from..=to {
            self.letters.push((&range.name, k as f64));
            let found = self.test(&formula.root);
            self.letters.pop();

            match found? {
                Tri::True => {}
                Tri::False => return Ok(Wide::Test(Tri::False)),
                Tri::Either => all = Tri::Either,
            }
        }

        Ok(Wide::Test(all))
    }

    // The end of a range, when it is the same whole number in every case
    fn whole(&mut self, node: &'a Node) -> Result<i64, Lost> {
        let span = self.number(node)?;
        let (least, most) = (snapped(span.least), snapped(span.most));

        if least == most && least.fract() == 0.0 && least.abs() <= MAX_WHOLE {
            Ok(least as i64)
        } else {
            Err(Lost)
        }
    }

    fn number(&mut self, node: &'a Node) -> Result<Span, Lost> {
        match self.node(node)? {
            Wide::Number(span) => Ok(span),
            Wide::Test(_) => Err(Lost),
        }
    }

    fn test(&mut self, node: &'a Node) -> Result<Tri, Lost> {
        match self.node(node)? {
            Wide::Test(test) => Ok(test),
            Wide::Number(_) => Err(Lost),
        }
    }

    fn node(&mut self, node: &'a Node) -> Result<Wide, Lost> {
        if *self.steps == 0 {
            return Err(Lost);
        }

        *self.steps -= 1;

        match node {
            Node::Number {
                value,
                unit,
                percent,
            } => {
                let value = if *percent { value / 100.0 } else { *value };
                let quantity = match unit {
                    Some(unit) => Quantity::of(value, unit),
                    None => Quantity::plain(value),
                };
                Ok(Wide::Number(Span::of(
                    quantity.value,
                    quantity.dims,
                    unit.is_none(),
                )))
            }
            Node::Ref(reference) => self.reference(reference),
            Node::Neg(inner) => Ok(Wide::Number(self.number(inner)?.negated())),
            Node::Not(inner) => Ok(Wide::Test(self.test(inner)?.not())),
            Node::Binary(op, left, right) => self.binary(*op, left, right),
            Node::Call(func, args) => self.call(*func, args),
            Node::Sum { body, range } => {
                let (from, to) = (self.whole(&range.from)?, self.whole(&range.to)?);
                let mut total: Option<Span> = None;

                for k in from..=to {
                    self.letters.push((&range.name, k as f64));
                    let span = self.number(body);
                    self.letters.pop();
                    let span = span?;
                    total = Some(match total {
                        None => span,
                        Some(total) => total.add(&span)?,
                    });
                }

                Ok(Wide::Number(total.unwrap_or(Span::of(0.0, PLAIN, true))))
            }
            // Lists and functions are left to the cases
            Node::List { .. }
            | Node::Build { .. }
            | Node::Span { .. }
            | Node::Index(..)
            | Node::Lambda { .. }
            | Node::Apply(..)
            | Node::Prime(..) => Err(Lost),
        }
    }

    fn reference(&mut self, reference: &Ref) -> Result<Wide, Lost> {
        match reference {
            Ref::Id(id) => self.line(*id),
            Ref::Local(name) => self
                .letters
                .iter()
                .rev()
                .find(|(letter, _)| letter == name)
                .map(|(_, value)| Wide::Number(Span::of(*value, PLAIN, true)))
                .ok_or(Lost),
            Ref::Const(constant) => Ok(Wide::Number(match constant {
                Const::Pi => Span::of(std::f64::consts::PI, PLAIN, true),
                Const::E => Span::of(std::f64::consts::E, PLAIN, true),
                Const::G => Span::of(9.806_65, [2, 0, -4, 0, 0, 0, 0, 0, 0, 0], false),
                Const::Infinity | Const::I => return Err(Lost),
            })),
            Ref::Name(_) | Ref::Group(_) => Err(Lost),
        }
    }

    fn binary(&mut self, op: Op, left: &'a Node, right: &'a Node) -> Result<Wide, Lost> {
        match op {
            Op::And | Op::Or => {
                // One side settles it: the other is not looked at, as in the calculation
                let settles = if op == Op::And { Tri::False } else { Tri::True };
                let a = self.test(left)?;

                if a == settles {
                    return Ok(Wide::Test(settles));
                }

                let b = self.test(right)?;
                Ok(Wide::Test(if b == settles {
                    settles
                } else if a == Tri::Either || b == Tri::Either {
                    Tri::Either
                } else {
                    settles.not()
                }))
            }
            Op::Cmp(cmp) => self.compared(cmp, left, right),
            Op::Add => {
                let (a, b) = (self.number(left)?, self.number(right)?);
                a.add(&b).map(Wide::Number)
            }
            Op::Sub => {
                let (a, b) = (self.number(left)?, self.number(right)?);
                a.add(&b.negated()).map(Wide::Number)
            }
            Op::Mul | Op::Div => {
                let (a, b) = (self.number(left)?, self.number(right)?);

                if op == Op::Div && b.holds(0.0) {
                    return Err(Lost);
                }

                let each = |x: f64, y: f64| if op == Op::Mul { x * y } else { x / y };
                Span::around(
                    &[
                        each(a.least, b.least),
                        each(a.least, b.most),
                        each(a.most, b.least),
                        each(a.most, b.most),
                    ],
                    dims_of(&a.dims, &b.dims, if op == Op::Mul { 1 } else { -1 })?,
                    a.bare && b.bare,
                )
                .map(Wide::Number)
            }
            Op::Pow => {
                let (base, exponent) = (self.number(left)?, self.number(right)?);
                power(&base, &exponent).map(Wide::Number)
            }
        }
    }

    fn compared(&mut self, cmp: Cmp, left: &'a Node, right: &'a Node) -> Result<Wide, Lost> {
        match (self.node(left)?, self.node(right)?) {
            (Wide::Number(a), Wide::Number(b)) if a.dims == b.dims => {
                Ok(Wide::Test(compare(cmp, &a, &b)))
            }
            (Wide::Test(a), Wide::Test(b)) => {
                let same = if a == Tri::Either || b == Tri::Either {
                    Tri::Either
                } else {
                    Tri::settled(a == b, a != b)
                };
                match cmp {
                    Cmp::Eq => Ok(Wide::Test(same)),
                    Cmp::Ne => Ok(Wide::Test(same.not())),
                    _ => Err(Lost),
                }
            }
            _ => Err(Lost),
        }
    }

    fn call(&mut self, func: Func, args: &'a [Node]) -> Result<Wide, Lost> {
        match func {
            Func::If => {
                return match self.test(&args[0])? {
                    Tri::True => self.node(&args[1]),
                    Tri::False => self.node(&args[2]),
                    Tri::Either => either(self.node(&args[1])?, self.node(&args[2])?),
                };
            }
            Func::Min | Func::Max => {
                let pick = if func == Func::Min {
                    f64::min
                } else {
                    f64::max
                };
                let mut best = self.number(&args[0])?;

                for arg in &args[1..] {
                    let other = self.number(arg)?;

                    if other.dims != best.dims {
                        return Err(Lost);
                    }

                    best = Span {
                        least: pick(best.least, other.least),
                        most: pick(best.most, other.most),
                        dims: best.dims,
                        bare: best.bare && other.bare,
                    };
                }

                return Ok(Wide::Number(best));
            }
            Func::Mod => {
                let (a, b) = (self.number(&args[0])?, self.number(&args[1])?);
                return modulo(&a, &b).map(Wide::Number);
            }
            Func::IsPrime => {
                let span = self.number(&args[0])?;
                let (least, most) = (snapped(span.least), snapped(span.most));
                let fits = span.dims == PLAIN
                    && least == most
                    && least.fract() == 0.0
                    && (0.0..=MAX_WHOLE).contains(&least);

                if !fits {
                    return Err(Lost);
                }

                let prime = is_prime(least as u64);
                return Ok(Wide::Test(Tri::settled(prime, !prime)));
            }
            Func::Count => {
                // A list counts its values: what is not one number is left to the cases
                for arg in args {
                    self.number(arg)?;
                }

                return Ok(Wide::Number(Span::of(args.len() as f64, PLAIN, true)));
            }
            Func::Sum | Func::Average => {
                let mut total = self.number(&args[0])?;

                for arg in &args[1..] {
                    total = total.add(&self.number(arg)?)?;
                }

                let by = if func == Func::Sum {
                    1.0
                } else {
                    args.len() as f64
                };
                return Span::around(&[total.least / by, total.most / by], total.dims, total.bare)
                    .map(Wide::Number);
            }
            // Whether the value kept is the one given or the other depends on the case; and the middle of a
            // list, a product, a sign or figures kept are found by trying the ends
            Func::IfError
            | Func::Median
            | Func::Product
            | Func::Sign
            | Func::Fact
            | Func::Mode
            | Func::Spread
            | Func::Var
            | Func::Stdev
            | Func::Pvar
            | Func::Pstdev
            | Func::Quantile
            | Func::Iqr
            | Func::WeightedMean
            | Func::Values
            | Func::Plot
            | Func::Plot3d
            | Func::Triple
            | Func::Pair
            | Func::Polar
            | Func::Points
            | Func::Joined
            | Func::Scatter
            | Func::Bars
            | Func::Histogram
            | Func::Boxplot
            | Func::Pie
            | Func::LinFit
            | Func::PolyFit
            | Func::ExpFit
            | Func::LogFit
            | Func::PowerFit
            | Func::R2
            | Func::Corr
            | Func::Cov
            | Func::Spearman
            | Func::Normal
            | Func::Binomial
            | Func::Poisson
            | Func::Uniform
            | Func::Exponential
            | Func::Student
            | Func::ChiSquared
            | Func::Pdf
            | Func::Cdf
            | Func::Inverse
            | Func::Sample
            | Func::TTest
            | Func::ZTest
            | Func::Chi2Test
            | Func::PValue
            | Func::Statistic
            | Func::Sort
            | Func::Reverse
            | Func::Unique
            | Func::Filter
            | Func::Map
            | Func::CumSum
            | Func::Diff
            | Func::Zip => {
                return Err(Lost);
            }
            Func::Round | Func::Floor | Func::Ceil if args.len() > 1 => return Err(Lost),
            _ => {}
        }

        let span = self.number(&args[0])?;
        one_to_one(func, &span).map(Wide::Number)
    }
}

// Either side of an "if" that goes one way or the other
fn either(a: Wide, b: Wide) -> Result<Wide, Lost> {
    match (a, b) {
        (Wide::Number(a), Wide::Number(b)) if a.dims == b.dims => Ok(Wide::Number(Span {
            least: a.least.min(b.least),
            most: a.most.max(b.most),
            dims: a.dims,
            bare: a.bare && b.bare,
        })),
        (Wide::Test(a), Wide::Test(b)) => Ok(Wide::Test(if a == b { a } else { Tri::Either })),
        _ => Err(Lost),
    }
}

// What is left of a division, when the quotient is the same in every case: it jumps otherwise
fn modulo(a: &Span, b: &Span) -> Result<Span, Lost> {
    if a.dims != b.dims || b.least != b.most || b.least == 0.0 {
        return Err(Lost);
    }

    let quotient = |x: f64| snapped(x / b.least).floor();

    if quotient(a.least) != quotient(a.most) {
        return Err(Lost);
    }

    let left = |x: f64| x - b.least * quotient(x);
    Span::around(&[left(a.least), left(a.most)], a.dims, a.bare)
}

fn power(base: &Span, exponent: &Span) -> Result<Span, Lost> {
    if exponent.dims != PLAIN {
        return Err(Lost);
    }

    if exponent.least != exponent.most {
        // x^y of positive numbers goes one way along each side: its ends are at the corners
        if base.least <= 0.0 || base.dims != PLAIN {
            return Err(Lost);
        }

        return Span::around(
            &[
                base.least.powf(exponent.least),
                base.least.powf(exponent.most),
                base.most.powf(exponent.least),
                base.most.powf(exponent.most),
            ],
            PLAIN,
            base.bare,
        );
    }

    let by = exponent.least;

    if (by.fract() != 0.0 && base.least < 0.0) || (by <= 0.0 && base.holds(0.0)) {
        return Err(Lost);
    }

    let mut ends = vec![base.least.powf(by), base.most.powf(by)];

    // Where it turns
    if base.holds(0.0) {
        ends.push(0.0);
    }

    if base.dims == PLAIN {
        return Span::around(&ends, PLAIN, base.bare);
    }

    let halves = by * 2.0;

    if (halves - halves.round()).abs() > 1e-9 || halves.abs() > f64::from(MAX_HALVES) {
        return Err(Lost);
    }

    let mut dims = PLAIN;

    for (own, base) in dims.iter_mut().zip(base.dims) {
        let quarters = i32::from(base) * halves.round() as i32;

        if quarters % 2 != 0 {
            return Err(Lost);
        }

        *own = i8::try_from(quarters / 2).map_err(|_| Lost)?;
    }

    Span::around(&ends, dims, false)
}

// The functions of one number
fn one_to_one(func: Func, span: &Span) -> Result<Span, Lost> {
    let (least, most) = (span.least, span.most);

    match func {
        Func::Abs => {
            return Ok(Span {
                least: if span.holds(0.0) {
                    0.0
                } else {
                    least.abs().min(most.abs())
                },
                most: least.abs().max(most.abs()),
                ..*span
            });
        }
        Func::Sqrt => {
            if least < 0.0 || span.dims.iter().any(|half| half % 2 != 0) {
                return Err(Lost);
            }

            return Span::around(
                &[least.sqrt(), most.sqrt()],
                span.dims.map(|half| half / 2),
                span.bare,
            );
        }
        _ => {}
    }

    // The rest takes plain numbers; a rounding is made in the unit shown, so of bare ones alone
    if span.dims != PLAIN {
        return Err(Lost);
    }

    let ends = |each: fn(f64) -> f64| Span::around(&[each(least), each(most)], PLAIN, true);
    let rounded = |each: fn(f64) -> f64| {
        if !span.bare {
            return Err(Lost);
        }

        Ok(Span {
            least: each(snapped(least)),
            most: each(snapped(most)),
            dims: PLAIN,
            bare: true,
        })
    };

    match func {
        Func::Round => rounded(f64::round),
        Func::Floor => rounded(f64::floor),
        Func::Ceil => rounded(f64::ceil),
        Func::Sin => wave(least, most, f64::sin, 0.25),
        Func::Cos => wave(least, most, f64::cos, 0.0),
        Func::Tan => {
            let branch = |x: f64| (x / std::f64::consts::PI + 0.5).floor();

            if branch(least) != branch(most) || most - least >= std::f64::consts::PI {
                return Err(Lost);
            }

            ends(f64::tan)
        }
        Func::Asin | Func::Acos if least < -1.0 || most > 1.0 => Err(Lost),
        Func::Asin => ends(f64::asin),
        Func::Acos => ends(f64::acos),
        Func::Atan => ends(f64::atan),
        Func::Ln | Func::Log if least <= 0.0 => Err(Lost),
        Func::Ln => ends(f64::ln),
        Func::Log => ends(f64::log10),
        Func::Exp => ends(f64::exp),
        _ => Err(Lost),
    }
}

// sin or cos, whose tops are `shift` turns from 0 and its bottoms half a turn further
fn wave(least: f64, most: f64, each: fn(f64) -> f64, shift: f64) -> Result<Span, Lost> {
    let turns = |x: f64| x / std::f64::consts::TAU - shift;
    let passes =
        |place: f64| (turns(least) - place - 1e-12).ceil() <= (turns(most) - place + 1e-12).floor();
    let mut low = each(least).min(each(most));
    let mut high = each(least).max(each(most));

    if passes(0.0) {
        high = 1.0;
    }

    if passes(0.5) {
        low = -1.0;
    }

    // Near 0 a part of the value is no width at all
    Span::around(&[low - 1e-15, high + 1e-15], PLAIN, true)
}

fn dims_of(a: &Dims, b: &Dims, sign: i32) -> Result<Dims, Lost> {
    let mut dims = PLAIN;

    for (at, own) in dims.iter_mut().enumerate() {
        let sum = i32::from(a[at]) + sign * i32::from(b[at]);
        *own = i8::try_from(sum).map_err(|_| Lost)?;
    }

    Ok(dims)
}

// A comparison over every case. Two numbers within a billionth are equal (value.rs), so what is said
// certain stays half of that away from the edge: more than any rounding here
fn compare(cmp: Cmp, a: &Span, b: &Span) -> Tri {
    let floor = if a.dims == PLAIN { 1.0 } else { 0.0 };
    let size = [a.least, a.most, b.least, b.most]
        .into_iter()
        .map(f64::abs)
        .fold(floor, f64::max);
    let near = |x: f64, y: f64| EQUAL * x.abs().max(y.abs()).max(floor) / 2.0;
    let less = |x: &Span, y: &Span| y.least - x.most > 2.0 * EQUAL * size;
    let at_most = |x: &Span, y: &Span| x.most - y.least <= near(x.most, y.least);
    let same = || at_most(a, b) && at_most(b, a);
    let apart = || less(a, b) || less(b, a);

    match cmp {
        Cmp::Lt => Tri::settled(less(a, b), at_most(b, a)),
        Cmp::Le => Tri::settled(at_most(a, b), less(b, a)),
        Cmp::Gt => Tri::settled(less(b, a), at_most(a, b)),
        Cmp::Ge => Tri::settled(at_most(b, a), less(a, b)),
        Cmp::Eq => Tri::settled(same(), apart()),
        Cmp::Ne => Tri::settled(apart(), same()),
    }
}
