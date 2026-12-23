// From a formula to the exact maths and back (docs/specs/plots-and-algebra.md, items 26 to 32). A formula's tree is
// read as an exact expression, its lines by their values, but those with a unit, which stay by their names; the answer
// is written as a formula again, so that it is set as one, read by another line, and drawn by a plot.

use std::collections::HashMap;
use std::sync::Arc;

use num_rational::BigRational;
use num_traits::{Signed, ToPrimitive, Zero};

use crate::complex::Complex;
use crate::exact::calculus::{derive, integrate, total};
use crate::exact::complex::{self as imaginary, C, has_i, is_i};
use crate::exact::limit::{At, Goes, Side, limit, series};
use crate::exact::poly::{
    apart, coefficients, factor, from_coefficients, sides, simplify, tidy, together,
};
use crate::exact::solve::{Between, Solved, between, solve, system, turn};
use crate::exact::tree::{
    Ex, F, Halt, Rat, add, brought, div, exp, expand, fun, int, letter, ln, mul, neg, number, pow,
    rat, sqrt, sub, within,
};
use crate::fault::Fault;
use crate::lex::Cmp;
use crate::parse::{Const, Formula, Func, Node, Op, Ref, Spelling};
use crate::unit::PLAIN;
use crate::value::{Function, Known, MAX_WHOLE, Quantity, Value, figures};

/// The steps an algebra function may spend: about a tenth of a second.
const FUEL: u64 = 1_500_000;
/// Those a plain formula may, to be known exactly too.
const PLAIN_FUEL: u64 = 20_000;
/// The longest exact value shown beside its number.
const SHORT: usize = 22;

/// What the lines a formula reads are worth.
pub type Reads = HashMap<i64, Value>;

/// Answer
///
/// Usage:  what an algebra function gives when it is no number: `decimal` when a decimal was typed, its numbers then
///         written so; `rising` for a series, written from its smallest power.
#[derive(Debug, Clone, PartialEq)]
pub struct Answer {
    pub is: Is,
    pub decimal: bool,
    pub rising: bool,
}

/// The kinds of answers.
#[derive(Debug, Clone, PartialEq)]
pub enum Is {
    /// An expression, and the letter it is of first.
    One(Ex, Option<Ex>),
    /// The values of a letter; none when there is no solution. `calculated` when they were found by numbers.
    Solutions {
        letter: Ex,
        values: Vec<Ex>,
        calculated: bool,
    },
    /// The values of several letters at once, a row each time.
    /// `real` when only the real ones were looked for.
    Systems {
        letters: Vec<Ex>,
        rows: Vec<Vec<Ex>>,
        real: bool,
    },
    /// Where an inequality holds.
    Between { letter: Ex, all: Vec<Between> },
    /// Any value of it does.
    Always(Ex),
    /// Without end, above zero or below.
    Far(bool),
}

/// What the solutions of an equation say, when they are read as a list and one is complex.
pub(crate) const TAKE_ONE: &str = "Some of its solutions are complex: take one of them, as S[1]";
const NO_ORDER: &str = "Complex numbers have no order: < and > take real ones";
const PARTS: &str = "solve takes no abs, re, im, conj or arg of its letter when it may be complex";
const NOT_KNOWN: &str = "This has no value known to the algebra for complex numbers";

fn refused<T>(why: impl Into<String>) -> Result<T, Fault> {
    Err(Fault::Refused(why.into()))
}

fn gives_up(halt: Halt) -> Fault {
    match halt {
        Halt::TooLong => Fault::Refused("Too long to calculate exactly".to_owned()),
        Halt::Undefined => Fault::DividesByZero,
    }
}

// Reading a formula: what its lines are worth, its letters that stand for something, and whether a decimal was met
struct Reading<'a> {
    reads: &'a Reads,
    letters: Vec<(String, Ex)>,
    decimal: bool,
    deep: u32,
    /// Whether a part of a complex number with a letter in it was taken, that letter being held to be real.
    parted: bool,
}

/// The number typed, as the fraction its figures say: 0.1 is 1/10.
fn as_typed(value: f64) -> Option<Rat> {
    if value.fract() == 0.0 && value.abs() < MAX_WHOLE {
        return Some(rat(value as i64, 1));
    }

    let text = format!("{value:e}");
    let (figures, power) = text.split_once('e')?;
    let power: i32 = power.parse().ok()?;
    let (whole, after) = figures.split_once('.').unwrap_or((figures, ""));
    let digits: i64 = format!("{whole}{after}").parse().ok()?;
    let power = power - i32::try_from(after.len()).ok()?;
    (power.abs() < 400).then(|| rat(digits, 1) * rat(10, 1).pow(power))
}

impl Reading<'_> {
    fn number(&mut self, quantity: &Quantity, id: i64) -> Result<Ex, Fault> {
        if quantity.dims != PLAIN {
            return Ok(Ex::Line(id));
        }

        if let Some(Known::Exactly(ex, _)) = &quantity.known {
            return Ok((**ex).clone());
        }

        self.decimal |= quantity.value.fract() != 0.0;
        as_typed(quantity.value).map(Ex::Num).ok_or(Fault::TooLarge)
    }

    fn read(&mut self, node: &Node) -> Result<Ex, Fault> {
        match node {
            Node::Number {
                value,
                unit,
                percent,
            } => {
                if let Some(unit) = unit {
                    // Degrees are a share of a half turn
                    if is_degree(unit.factor, &unit.dims) {
                        let degrees = as_typed(*value).ok_or(Fault::TooLarge)?;
                        return Ok(mul(vec![Ex::Num(degrees / rat(180, 1)), Ex::Pi]));
                    }

                    return refused(
                        "Algebra takes numbers without a unit: keep one that has a unit on a line, by its name",
                    );
                }

                let own = as_typed(*value).ok_or(Fault::TooLarge)?;
                self.decimal |= !own.is_integer();
                Ok(Ex::Num(if *percent { own / rat(100, 1) } else { own }))
            }
            Node::Ref(Ref::Local(name)) => Ok(self
                .letters
                .iter()
                .rev()
                .find(|(own, _)| own == name)
                .map_or_else(|| letter(name), |(_, value)| value.clone())),
            Node::Ref(Ref::Id(id)) => match self.reads.get(id) {
                Some(Value::Number(quantity)) => self.number(quantity, *id),
                Some(Value::Complex(own)) => self.complex(own),
                Some(Value::Exact(answer)) => match &answer.is {
                    Is::One(ex, _) => {
                        self.decimal |= answer.decimal;
                        Ok(brought(ex))
                    }
                    Is::Solutions { values, .. } if values.len() == 1 => Ok(brought(&values[0])),
                    _ => refused("It has several values: algebra takes one at a time"),
                },
                // A function read by its name is its formula: derive(f), solve(f = 0)
                Some(Value::Function(function)) if function.letters.len() == 1 => {
                    let own = letter(&function.letters[0]);
                    self.called(function, vec![own])
                }
                Some(Value::Function(_)) => {
                    refused("It has several letters: write them, as f(x; y)")
                }
                Some(Value::List(_)) => refused("Algebra takes one value at a time, not a list"),
                _ => refused("Algebra takes numbers, letters and functions"),
            },
            Node::Ref(Ref::Const(Const::Pi)) => Ok(Ex::Pi),
            Node::Ref(Ref::Const(Const::E)) => Ok(Ex::E),
            Node::Ref(Ref::Const(Const::I)) => Ok(crate::exact::tree::imaginary()),
            Node::Ref(Ref::Const(Const::Infinity)) => {
                refused("∞ is only a range's end, or where a limit goes")
            }
            Node::Ref(Ref::Const(Const::G)) => {
                refused("g is the gravity here: take another letter")
            }
            Node::Ref(Ref::Name(parts)) => Ok(letter(&parts.join("."))),
            Node::Ref(Ref::Group(_)) => refused("Algebra takes one value at a time, not a list"),
            Node::Neg(inner) => Ok(neg(self.read(inner)?)),
            Node::Binary(op, a, b) => {
                let (a, b) = (self.read(a)?, self.read(b)?);
                Ok(match op {
                    Op::Add => add(vec![a, b]),
                    Op::Sub => sub(a, b),
                    Op::Mul => mul(vec![a, b]),
                    Op::Div => div(a, b),
                    Op::Pow => pow(a, b),
                    _ => return refused("Only solve takes an equation"),
                })
            }
            Node::Call(func, args) => self.call(*func, args),
            Node::Sum { body, range } => {
                let k = letter(&range.name);
                self.letters.push((range.name.clone(), k.clone()));
                let body = self.read(body);
                self.letters.pop();
                let (body, from) = (body?, self.read(&range.from)?);
                let to = match &range.to {
                    Node::Ref(Ref::Const(Const::Infinity)) => None,
                    to => Some(self.read(to)?),
                };

                // The closed forms are those of real numbers: term by term
                if has_i(&body) {
                    return match (from.whole(), to.as_ref().and_then(Ex::whole)) {
                        (Some(from), Some(to)) if to - from < 1_000 => {
                            Ok(add((from..=to).map(|at| body.put(&k, &int(at))).collect()))
                        }
                        _ => refused("No closed form found for this sum"),
                    };
                }

                total(&body, &k, &from, to.as_ref())
                    .ok_or_else(|| Fault::Refused("No closed form found for this sum".to_owned()))
            }
            Node::Apply(callee, args) => {
                let given = args
                    .iter()
                    .map(|arg| self.read(arg))
                    .collect::<Result<_, _>>()?;

                match &**callee {
                    Node::Lambda { letters, body } => self.with(letters, given, body),
                    Node::Prime(inner, times) => {
                        let Node::Ref(Ref::Id(id)) = &**inner else {
                            return refused("Only a function has a derivative");
                        };
                        self.primed(*id, *times, given)
                    }
                    Node::Ref(Ref::Id(id)) => match self.reads.get(id) {
                        Some(Value::Function(function)) => self.called(function, given),
                        Some(Value::Exact(answer)) => match (&answer.is, given.as_slice()) {
                            (Is::One(ex, Some(own)), [value]) => {
                                if has_i(value) && !is_entire(ex) {
                                    return refused("This function takes a real number");
                                }

                                Ok(brought(ex).put(own, value))
                            }
                            _ => refused("This is not a function of one letter"),
                        },
                        _ => refused("This is not a function"),
                    },
                    // vec(q), a sign that is only written
                    Node::Ref(Ref::Name(name)) => {
                        refused(format!("{} is not a function", name.join(".")))
                    }
                    Node::Ref(Ref::Local(name)) => refused(format!("{name} is not a function")),
                    _ => refused("This is not a function"),
                }
            }
            Node::Prime(inner, times) => match &**inner {
                Node::Ref(Ref::Id(id)) => {
                    let own = match self.reads.get(id) {
                        Some(Value::Function(function)) if function.letters.len() == 1 => {
                            letter(&function.letters[0])
                        }
                        _ => {
                            return refused(
                                "Only a function of one letter is derived by a prime: f'",
                            );
                        }
                    };
                    self.primed(*id, *times, vec![own])
                }
                _ => refused("Only a function has a derivative"),
            },
            Node::Lambda { body, .. } => self.read(body),
            Node::Not(_) => refused("Only solve takes an equation"),
            // One of the solutions of an equation, S[1]
            Node::Index(base, at) if self.solution(base, at).is_some() => {
                self.solution(base, at).ok_or(Fault::TooLong)
            }
            Node::List { .. } | Node::Build { .. } | Node::Span { .. } | Node::Index(..) => {
                refused("Algebra takes one value at a time, not a list")
            }
        }
    }

    // A complex number of a line: exactly, or by the figures it was calculated to
    fn complex(&mut self, own: &Complex) -> Result<Ex, Fault> {
        if let Some(known) = &own.known {
            return Ok(brought(known));
        }

        self.decimal = true;
        let part = |value: f64| as_typed(value).map(Ex::Num).ok_or(Fault::TooLarge);
        Ok(add(vec![
            part(own.value.0)?,
            mul(vec![part(own.value.1)?, crate::exact::tree::imaginary()]),
        ]))
    }

    // A solution of a line's equation by its place, counted from 1, or from the end below 0
    fn solution(&mut self, base: &Node, at: &Node) -> Option<Ex> {
        let Node::Ref(Ref::Id(id)) = base else {
            return None;
        };
        let Some(Value::Exact(answer)) = self.reads.get(id) else {
            return None;
        };
        let Is::Solutions { values, .. } = &answer.is else {
            return None;
        };
        let at = match at {
            Node::Number {
                value, unit: None, ..
            } => *value as i64,
            Node::Neg(inner) => match &**inner {
                Node::Number {
                    value, unit: None, ..
                } => -(*value as i64),
                _ => return None,
            },
            _ => return None,
        };
        let at = if at > 0 {
            at - 1
        } else {
            values.len() as i64 + at
        };
        let value = values.get(usize::try_from(at).ok()?)?;
        self.decimal |= answer.decimal;
        Some(brought(value))
    }

    // A function of the parts of a complex number, its letters being real
    fn part(&mut self, func: Func, of: &Ex) -> Result<Ex, Fault> {
        self.parted |= of.letters().iter().any(|one| matches!(one, Ex::Letter(_)));
        let Some((a, b)) = imaginary::parts(of) else {
            return refused(format!(
                "{} takes a number whose real part is known: is each of its letters real?",
                func.name()
            ));
        };
        Ok(match func {
            Func::Re => a,
            Func::Im => b,
            Func::Conj => imaginary::joined(a, neg(b)),
            Func::Abs => imaginary::size(&a, &b),
            _ => match imaginary::angle(&a, &b) {
                Some(angle) => angle,
                None => return refused("arg takes a number other than 0, without a letter"),
            },
        })
    }

    fn primed(&mut self, id: i64, times: u8, given: Vec<Ex>) -> Result<Ex, Fault> {
        let Some(Value::Function(function)) = self.reads.get(&id) else {
            return refused("Only a function has a derivative");
        };
        let mut function = function.clone();
        function.order = function.order.saturating_add(times);
        self.called(&function, given)
    }

    // A function's formula, its letters given a value each, and derived as many times as it is
    fn called(&mut self, function: &Function, given: Vec<Ex>) -> Result<Ex, Fault> {
        if given.len() != function.letters.len() {
            return refused("A function takes as many values as it has letters");
        }

        let mut inner = Reading {
            reads: &function.reads.iter().cloned().collect(),
            letters: Vec::new(),
            decimal: self.decimal,
            deep: self.deep + 1,
            parted: false,
        };

        if inner.deep > 16 {
            return Err(Fault::TooLong);
        }

        // Its own letters under names nobody has, not to meet those of what is given
        let own: Vec<Ex> = (0..given.len())
            .map(|at| letter(&format!("\u{5}{}{at}", self.deep)))
            .collect();
        inner.letters = function
            .letters
            .iter()
            .cloned()
            .zip(own.iter().cloned())
            .collect();
        // What a letter that is real allows, √x² as |x|, does not hold once it is complex
        let complex = given.iter().any(has_i);

        if complex && function.order > 0 {
            return refused("A derivative is taken at a real number");
        }

        if complex {
            inner.letters = function.letters.iter().cloned().zip(given).collect();
            let made = inner.read(&function.body)?;
            self.decimal = inner.decimal;
            self.parted |= inner.parted;
            return Ok(made);
        }

        let mut made = inner.read(&function.body)?;
        self.decimal = inner.decimal;
        self.parted |= inner.parted;

        for _ in 0..function.order {
            made = simplify(&derive(&made, &own[0]));
        }

        let made = own
            .iter()
            .zip(&given)
            .fold(made, |made, (own, value)| made.put(own, value));

        // The same for a real letter that turns out to be under a root, below zero
        if has_i(&made) && function.order == 0 {
            inner.letters = function.letters.iter().cloned().zip(given).collect();
            return inner.read(&function.body);
        }

        Ok(made)
    }

    fn with(&mut self, letters: &[String], given: Vec<Ex>, body: &Node) -> Result<Ex, Fault> {
        let before = self.letters.len();
        self.letters.extend(letters.iter().cloned().zip(given));
        let made = self.read(body);
        self.letters.truncate(before);
        made
    }

    fn call(&mut self, func: Func, args: &[Node]) -> Result<Ex, Fault> {
        if func.is_algebra() {
            return match self.algebra(func, args)?.is {
                Is::One(ex, _) => Ok(ex),
                Is::Solutions { values, .. } if values.len() == 1 => Ok(values[0].clone()),
                Is::Far(_) => refused("It goes to ∞: nothing is calculated with it"),
                _ => refused("It has several values: algebra takes one at a time"),
            };
        }

        let [of] = args else {
            return refused(format!("{} is not known to the algebra", func.name()));
        };
        let of = self.read(of)?;
        Ok(match func {
            Func::Re | Func::Im | Func::Conj | Func::Arg => return self.part(func, &of),
            Func::Abs if has_i(&of) => return self.part(func, &of),
            Func::Sqrt => sqrt(of),
            Func::Abs => fun(F::Abs, of),
            Func::Sin => fun(F::Sin, of),
            Func::Cos => fun(F::Cos, of),
            Func::Tan => fun(F::Tan, of),
            Func::Asin => fun(F::Asin, of),
            Func::Acos => fun(F::Acos, of),
            Func::Atan => fun(F::Atan, of),
            Func::Ln => ln(of),
            Func::Log => div(ln(of), ln(int(10))),
            Func::Exp => exp(of),
            Func::Sum => of,
            Func::Fact => match of.whole() {
                Some(n @ 0..=170) => (2..=n).fold(int(1), |made, k| mul(vec![made, int(k)])),
                _ => return refused("n! is known to the algebra for whole numbers up to 170"),
            },
            _ => return refused(format!("{} is not known to the algebra", func.name())),
        })
    }

    // The letter an algebra function is about: the one written, or the only one there is
    fn about(&self, func: Func, said: Option<&Node>, one: &Ex) -> Result<Ex, Fault> {
        match said {
            Some(Node::Ref(Ref::Local(name))) => return Ok(letter(name)),
            Some(Node::Ref(Ref::Name(parts))) => return Ok(letter(&parts.join("."))),
            Some(Node::Binary(Op::Cmp(Cmp::Eq), own, _)) => {
                return self.about(func, Some(own), one);
            }
            Some(Node::Lambda { letters, .. }) if letters.len() == 1 => {
                return Ok(letter(&letters[0]));
            }
            Some(Node::Ref(Ref::Id(_)) | Node::Number { .. }) | None => {}
            Some(_) => {
                return refused(format!(
                    "{} takes a letter after its formula: {}",
                    func.name(),
                    sample(func)
                ));
            }
        }

        let all: Vec<Ex> = one
            .letters()
            .into_iter()
            .filter(|one| matches!(one, Ex::Letter(_)))
            .collect();

        match all.as_slice() {
            [own] => Ok(own.clone()),
            all => ["x", "t", "θ", "y", "z"]
                .iter()
                .map(|name| letter(name))
                .find(|own| all.contains(own))
                .map_or_else(
                    || refused(format!("Say which letter it is about: {}", sample(func))),
                    Ok,
                ),
        }
    }

    // What is held of the letters, "x > 0", taken from the values given
    fn algebra(&mut self, func: Func, args: &[Node]) -> Result<Answer, Fault> {
        let args: Vec<&Node> = args.iter().filter(|arg| held(arg).is_none()).collect();
        let Some(first) = args.first() else {
            return refused(format!("{} takes a formula: {}", func.name(), sample(func)));
        };

        if matches!(func, Func::Solve | Func::Nsolve) {
            return self.solved(func, first, args.get(1).copied());
        }

        let one = self.read(first)?;

        if has_i(&one) && matches!(func, Func::Limit | Func::Series) {
            return refused(format!("{} takes a formula of real numbers", func.name()));
        }

        let mut about = None;
        let made = match func {
            Func::Simplify => simplify(&one),
            Func::Expand => expand(&one),
            Func::Factor => {
                factor(&one).ok_or_else(|| Fault::Refused("No factor found".to_owned()))?
            }
            Func::Together => together(&one)
                .ok_or_else(|| Fault::Refused("No common fraction found".to_owned()))?,
            Func::Numerator | Func::Denominator => {
                let whole = together(&one).unwrap_or(one);
                let (above, below) = sides(&whole);
                if func == Func::Numerator {
                    above
                } else {
                    below
                }
            }
            Func::Apart | Func::Collect => {
                let x = self.about(func, args.get(1).copied(), &one)?;
                let made = if func == Func::Apart {
                    apart(&one, &x).ok_or_else(|| {
                        Fault::Refused("This is no fraction of polynomials".to_owned())
                    })?
                } else {
                    let of = coefficients(&one, &x).ok_or_else(|| {
                        Fault::Refused("Only a polynomial is collected".to_owned())
                    })?;
                    let of: Vec<Ex> = of
                        .iter()
                        .map(|one| factor(one).unwrap_or_else(|| one.clone()))
                        .collect();
                    from_coefficients(&of, &x)
                };
                about = Some(x);
                made
            }
            Func::Substitute => {
                let mut made = one;
                let mut given = Vec::new();

                for arg in &args[1..] {
                    let Node::Binary(Op::Cmp(Cmp::Eq), own, value) = arg else {
                        return refused(format!(
                            "Write what takes the letter's place: {}",
                            sample(func)
                        ));
                    };
                    let own = self.about(func, Some(own), &made)?;
                    let value = self.read(value)?;
                    made = made.put(&own, &value);
                    given.push((own, value));
                }

                // Read again with the values in place of the letters, which were held to be real until then
                if has_i(&made) {
                    let before = self.letters.len();
                    self.letters
                        .extend(given.iter().filter_map(|(own, value)| match own {
                            Ex::Letter(name) => Some((name.to_string(), value.clone())),
                            _ => None,
                        }));
                    let again = self.read(first);
                    self.letters.truncate(before);
                    made = again?;
                }

                simplify(&made)
            }
            Func::Derive => {
                let x = self.about(func, args.get(1).copied(), &one)?;
                let times = match args.get(2) {
                    None => 1,
                    Some(times) => self
                        .read(times)?
                        .whole()
                        .filter(|n| (1..=20).contains(n))
                        .ok_or_else(|| {
                            Fault::Refused("A formula is derived 1 to 20 times".to_owned())
                        })?,
                };
                let made = (0..times).fold(one, |made, _| simplify(&derive(&made, &x)));
                about = Some(x);
                made
            }
            Func::Integrate => {
                let x = self.about(func, args.get(1).copied(), &one)?;

                if let Some(Node::Binary(_, _, range)) = args.get(1)
                    && let Node::Span { from, to, .. } = &**range
                {
                    if has_i(&one) {
                        return refused("An integral between two ends takes real numbers");
                    }

                    return self.area(&one, &x, from, to);
                }

                let made = integrate(&one, &x);

                // ln|x| is of a real x alone, and an integral of complex numbers has no bounds here
                if has_i(&one) && made.as_ref().is_none_or(sizes_i) {
                    return refused("No closed form found among the complex numbers");
                }

                let made = made.ok_or_else(|| {
                    Fault::Refused(
                        "No closed form found. With bounds, its value is calculated: x = 0..1"
                            .to_owned(),
                    )
                })?;

                about = Some(x);
                made
            }
            Func::Limit => {
                let x = self.about(func, args.get(1).copied(), &one)?;
                let Some(Node::Lambda { body, .. }) = args.get(1) else {
                    return refused(format!("Say where it goes: {}", sample(func)));
                };
                let at = match self.end(body)? {
                    Ok(place) => At::Place(place),
                    Err(above) => At::Far(above),
                };
                let side = match args.get(2) {
                    None => Side::Both,
                    Some(Node::Ref(Ref::Local(word))) if word == "above" => Side::Above,
                    Some(Node::Ref(Ref::Local(word))) if word == "below" => Side::Below,
                    Some(_) => return refused("The side a limit comes from is above or below"),
                };
                return match limit(&one, &x, &at, side) {
                    Some(Goes::To(value)) => Ok(self.one(value, None)),
                    Some(Goes::Far(above)) => Ok(Answer {
                        is: Is::Far(above),
                        decimal: self.decimal,
                        rising: false,
                    }),
                    Some(Goes::Apart(a, b)) => {
                        let told = |one: &Goes| match one {
                            Goes::To(value) => {
                                let line = |id| format!("{{{id}}}");
                                pretty(
                                    &text_of(value, self.decimal, false, &line, WRITTEN)
                                        .unwrap_or_else(|| near_text(value)),
                                )
                            }
                            Goes::Far(true) => "∞".to_owned(),
                            Goes::Far(false) => "-∞".to_owned(),
                            Goes::Apart(..) => "?".to_owned(),
                        };
                        refused(format!(
                            "No limit: {} from below, {} from above",
                            told(&a),
                            told(&b)
                        ))
                    }
                    None => refused("No limit found"),
                };
            }
            Func::Series => {
                let x = self.about(func, args.get(1).copied(), &one)?;
                let at = match args.get(1) {
                    Some(Node::Binary(_, _, at)) => self.read(at)?,
                    _ => int(0),
                };
                let below = match args.get(2) {
                    None => 6,
                    Some(count) => self
                        .read(count)?
                        .whole()
                        .and_then(|n| u32::try_from(n).ok())
                        .filter(|n| (1..=16).contains(n))
                        .ok_or_else(|| {
                            Fault::Refused("A series stops before a power from 1 to 16".to_owned())
                        })?,
                };
                let made = series(&one, &x, &at, below)
                    .ok_or_else(|| Fault::Refused("It has no series there".to_owned()))?;
                let mut made = self.one(made, Some(x));
                made.rising = true;
                return Ok(made);
            }
            _ => return refused(format!("{} is not known to the algebra", func.name())),
        };
        let own = about.or_else(|| self.about(func, None, &made).ok());
        Ok(self.one(made, own))
    }

    fn one(&self, ex: Ex, about: Option<Ex>) -> Answer {
        let about = about.filter(|own| ex.has(own));
        Answer {
            is: Is::One(ex, about),
            decimal: self.decimal,
            rising: false,
        }
    }

    // A place, or without end: Err(true) above zero
    fn end(&mut self, node: &Node) -> Result<Result<Ex, bool>, Fault> {
        match node {
            Node::Ref(Ref::Const(Const::Infinity)) => Ok(Err(true)),
            Node::Neg(inner) if matches!(&**inner, Node::Ref(Ref::Const(Const::Infinity))) => {
                Ok(Err(false))
            }
            node => self.read(node).map(Ok),
        }
    }

    // An integral between two ends, tried against its value calculated by numbers
    fn area(&mut self, one: &Ex, x: &Ex, from: &Node, to: &Node) -> Result<Answer, Fault> {
        let ends = [self.end(from)?, self.end(to)?];
        let place = |end: &Result<Ex, bool>| match end {
            Ok(place) => place.constant(),
            Err(above) => Some(if *above {
                f64::INFINITY
            } else {
                f64::NEG_INFINITY
            }),
        };
        let lone = one.letters().iter().all(|letter| letter == x);
        let near = match (place(&ends[0]), place(&ends[1])) {
            (Some(a), Some(b)) if lone => Some(calculated(&|at| one.value(&|_| at), a, b)?),
            _ => None,
        };

        let exact = integrate(one, x).and_then(|made| {
            let at = |end: &Result<Ex, bool>, side: Side| {
                let direct = match end {
                    Ok(place) => crate::exact::tree::attempt(|| Some(made.put(x, place)))
                        .filter(|value| !lone || value.constant().is_some_and(f64::is_finite)),
                    Err(_) => None,
                };
                let limit_at = || {
                    let at = match end {
                        Ok(place) => At::Place(place.clone()),
                        Err(above) => At::Far(*above),
                    };
                    match limit(&made, x, &at, side)? {
                        Goes::To(value) => Some(value),
                        _ => None,
                    }
                };
                direct.or_else(limit_at)
            };
            Some(simplify(&sub(
                at(&ends[1], Side::Below)?,
                at(&ends[0], Side::Above)?,
            )))
        });

        match (exact, near) {
            (Some(exact), None) => Ok(self.one(exact, None)),
            // A primitive that jumps on the way gives another number: the one calculated is right
            (Some(exact), Some(near))
                if exact
                    .constant()
                    .is_some_and(|own| (own - near).abs() < 1e-6 * (1.0 + near.abs())) =>
            {
                Ok(self.one(exact, None))
            }
            (_, Some(near)) => Ok(Answer {
                is: Is::Solutions {
                    letter: x.clone(),
                    values: vec![Ex::Num(
                        BigRational::from_float(near).ok_or(Fault::TooLarge)?,
                    )],
                    calculated: true,
                },
                decimal: true,
                rising: false,
            }),
            (None, None) => refused("No closed form found"),
        }
    }

    fn solved(&mut self, func: Func, first: &Node, second: Option<&Node>) -> Result<Answer, Fault> {
        let answer = |is: Is, decimal: bool| {
            Ok(Answer {
                is,
                decimal,
                rising: false,
            })
        };

        if let Node::List { items, .. } = first {
            let all: Vec<Ex> = items
                .iter()
                .map(|one| self.side(one).map(|(one, _)| one))
                .collect::<Result<_, _>>()?;
            let letters: Vec<Ex> = match second {
                Some(Node::List { items, .. }) => items
                    .iter()
                    .map(|one| self.about(func, Some(one), &int(0)))
                    .collect::<Result<_, _>>()?,
                _ => {
                    let mut found: Vec<Ex> = all
                        .iter()
                        .flat_map(Ex::letters)
                        .filter(|one| matches!(one, Ex::Letter(_)))
                        .collect();
                    found.sort();
                    found.dedup();
                    found
                }
            };

            if letters.is_empty() {
                return refused(format!("Say which letters it is about: {}", sample(func)));
            }

            let flat = all.iter().all(|one| is_flat(one, &letters));
            let complex = all.iter().any(has_i);

            if self.parted {
                return refused(PARTS);
            }

            if complex && !flat {
                return refused(
                    "Several equations that have i are solved when they are of the first degree",
                );
            }

            let found = system(&all, &letters);
            let found = if complex {
                found.filter(|rows| !rows.is_empty()).and_then(|rows| {
                    rows.iter()
                        .map(|row| imaginary::row_settled(&all, &letters, row))
                        .collect()
                })
            } else {
                found
            };

            return match found {
                Some(rows) => answer(
                    Is::Systems {
                        // Equations of the first degree have no solution, complex or not, when they have no real one
                        real: !flat,
                        letters,
                        rows,
                    },
                    self.decimal,
                ),
                None => refused("No solution found exactly"),
            };
        }

        let (one, cmp) = self.side(first)?;
        let x = self.about(func, second, &one)?;

        if self.parted {
            return refused(PARTS);
        }

        if cmp != Cmp::Eq {
            if cmp == Cmp::Ne {
                return refused("solve takes =, <, ≤, > or ≥");
            }

            if has_i(&one) {
                return refused(NO_ORDER);
            }

            let (above, touch) = (
                matches!(cmp, Cmp::Gt | Cmp::Ge),
                matches!(cmp, Cmp::Le | Cmp::Ge),
            );
            return match between(&one, &x, above, touch) {
                Some(all) => answer(Is::Between { letter: x, all }, self.decimal),
                None => refused("No solution found exactly"),
            };
        }

        // Real solutions are told alone, as they always were; the complex ones when there is none, or when the equation
        // has i itself. Of i taken for a letter, they could not be told apart
        let found = if has_i(&one) { None } else { solve(&one, &x) };
        let none = match &found {
            None => true,
            Some(Solved::Values(values)) => values.is_empty(),
            _ => false,
        };

        if none
            && x != letter("i")
            && self.is_the_same(first, &one, &x)
            && let Some(found) = crate::exact::tree::attempt(|| imaginary::solutions(&one, &x))
                .filter(|own| !own.values.is_empty())
        {
            return answer(
                Is::Solutions {
                    letter: x,
                    values: found.values,
                    calculated: found.calculated,
                },
                self.decimal || found.calculated || func == Func::Nsolve,
            );
        }

        match found {
            Some(Solved::Values(values)) => {
                let decimal = self.decimal || func == Func::Nsolve;
                answer(
                    Is::Solutions {
                        letter: x,
                        values,
                        calculated: false,
                    },
                    decimal,
                )
            }
            Some(Solved::All) => answer(Is::Always(x), false),
            Some(Solved::Near(found)) => {
                let values = found
                    .into_iter()
                    .filter_map(BigRational::from_float)
                    .map(Ex::Num)
                    .collect();
                answer(
                    Is::Solutions {
                        letter: x,
                        values,
                        calculated: true,
                    },
                    true,
                )
            }
            None => refused("No solution found"),
        }
    }

    // Whether what an equation was made for a real letter is it for a complex one too, |x|² being x² for a real x alone
    fn is_the_same(&mut self, first: &Node, one: &Ex, x: &Ex) -> bool {
        let Ex::Letter(name) = x else {
            // A line asked for by its name: its equation is read by its number
            return is_entire(one);
        };
        let (u, v) = (letter("\u{4}re"), letter("\u{4}im"));
        let whole = imaginary::joined(u.clone(), v.clone());
        let (parted, decimal) = (self.parted, self.decimal);
        self.letters.push((name.to_string(), whole.clone()));
        let again = self.side(first);
        self.letters.pop();
        (self.parted, self.decimal) = (parted, decimal);
        let Ok((again, _)) = again else {
            return false;
        };
        let made = one.put(x, &whole);
        let letters: Vec<Ex> = made.letters().into_iter().chain(again.letters()).collect();
        // Places on each side of both axes
        [(0.7, 1.3), (-1.1, 0.6), (-0.4, -1.7), (1.9, -0.8)]
            .iter()
            .all(|place| {
                let at = |own: &Ex| {
                    if *own == u {
                        place.0
                    } else if *own == v {
                        place.1
                    } else {
                        let nth = letters.iter().position(|one| one == own).unwrap_or(0);
                        (nth as f64 * 0.7 + 0.9) * place.0
                    }
                };
                let (a, b) = (imaginary::worth(&made, &at), imaginary::worth(&again, &at));
                a.is_finite() && b.is_finite() && a.is_near(b)
            })
    }

    // An equation as what is to be zero; a formula alone is one
    fn side(&mut self, node: &Node) -> Result<(Ex, Cmp), Fault> {
        match node {
            Node::Binary(Op::Cmp(cmp), a, b) => Ok((sub(self.read(a)?, self.read(b)?), *cmp)),
            node => Ok((self.read(node)?, Cmp::Eq)),
        }
    }
}

// Whether an expression of a real letter holds for a complex one too: powers, exponentials, sines
fn is_entire(one: &Ex) -> bool {
    let mut holds = true;
    one.each(&mut |part| {
        holds &= match part {
            Ex::Fun(f, _) => matches!(f, F::Sin | F::Cos | F::Tan),
            Ex::Pow(base, power) => power.whole().is_some() || base.letters().is_empty(),
            _ => true,
        }
    });
    holds
}

// Whether a size is taken of what has i
fn sizes_i(one: &Ex) -> bool {
    let mut found = false;
    one.each(&mut |part| found |= matches!(part, Ex::Fun(F::Abs, of) if has_i(of)));
    found
}

// Whether an equation is of the first degree in all its letters
fn is_flat(one: &Ex, letters: &[Ex]) -> bool {
    letters.iter().all(|x| {
        coefficients(one, x).is_some_and(|of| {
            of.len() <= 2
                && of
                    .get(1)
                    .is_none_or(|own| letters.iter().all(|other| !own.has(other)))
        })
    })
}

// An answer with each of its complex numbers written a + b i
fn told(answer: Answer) -> Result<Answer, Fault> {
    let Is::One(ex, about) = &answer.is else {
        return Ok(answer);
    };

    if !has_i(ex) {
        return Ok(answer);
    }

    let made = imaginary::settled(ex).ok_or_else(|| Fault::Refused(NOT_KNOWN.to_owned()))?;

    if has_i(&made) && made.letters().contains(&letter("i")) {
        return refused("i is a letter here, and the square root of -1 too: take another letter");
    }

    let about = about.clone().filter(|own| made.has(own));
    Ok(Answer {
        is: Is::One(made, about),
        ..answer
    })
}

fn is_degree(factor: f64, dims: &crate::unit::Dims) -> bool {
    *dims == PLAIN && (factor - std::f64::consts::PI / 180.0).abs() < 1e-15
}

// "x > 0", what is held of a letter
fn held(node: &Node) -> Option<(&Node, bool)> {
    match node {
        Node::Binary(Op::Cmp(Cmp::Gt), a, b) if is_nought(b) => Some((a, true)),
        Node::Binary(Op::Cmp(Cmp::Lt), a, b) if is_nought(a) => Some((b, true)),
        _ => None,
    }
}

fn is_nought(node: &Node) -> bool {
    matches!(node, Node::Number { value, .. } if *value == 0.0)
}

/// How each function is written, for what is missing to be said.
fn sample(func: Func) -> &'static str {
    match func {
        Func::Derive => "derive(x^2; x)",
        Func::Integrate => "integrate(x^2; x)",
        Func::Limit => "limit(sin(x)/x; x -> 0)",
        Func::Series => "series(cos(x); x; 6)",
        Func::Solve | Func::Nsolve => "solve(x^2 = 2; x)",
        Func::Substitute => "substitute(x^2; x = 3)",
        Func::Collect => "collect(a x + b x; x)",
        Func::Apart => "apart(1/(x^2 - 1); x)",
        _ => "simplify((x^2 - 1)/(x - 1))",
    }
}

// The value of an integral, by numbers. It is cut where the function grows without end: 1/x from -1 to 1 has no value,
// though what is under it on the left seems to make up for the right
fn calculated(of: &dyn Fn(f64) -> f64, from: f64, to: f64) -> Result<f64, Fault> {
    const PLACES: i32 = 2_000;
    let endless = || refused("This integral has no value: it grows without end there");

    if from == to {
        return Ok(0.0);
    }

    if from > to {
        return calculated(of, to, from).map(|value| -value);
    }

    let place = |k: i32| {
        // Uneven, not to fall on whole numbers, where many functions have no value
        let t = (f64::from(k) + 0.437) / f64::from(PLACES);
        match (from.is_finite(), to.is_finite()) {
            (true, true) => from + (to - from) * t,
            (true, false) => from + t / (1.0 - t),
            (false, true) => to - (1.0 - t) / t,
            _ => (2.0 * t - 1.0) / (1.0 - (2.0 * t - 1.0).powi(2)),
        }
    };
    let tall = |x: f64| {
        let value = of(x).abs();
        if value.is_nan() { f64::INFINITY } else { value }
    };
    let shown: Vec<(f64, f64)> = (0..PLACES).map(|k| (place(k), of(place(k)))).collect();

    if shown
        .windows(2)
        .any(|two| two.iter().all(|(_, value)| value.is_nan()))
    {
        return refused("This integral has no real value: the function has none on a part of it");
    }

    // How fast it grows on the way to a place, as 1/x is 1: from 1 on, what is under it has no end
    let speed = |at: f64, side: f64| {
        let step = at.abs().max(1.0).min(to - from) * side;
        let ratio = of(at + step * 1e-7).abs() / of(at + step * 1e-4).abs();
        if ratio.is_finite() {
            ratio.log10() / 3.0
        } else {
            0.0
        }
    };
    let mut cuts = vec![from];

    for three in shown.windows(3) {
        if tall(three[1].0) < tall(three[0].0).max(tall(three[2].0)) {
            continue;
        }

        let (mut low, mut high) = (three[0].0, three[2].0);

        for _ in 0..100 {
            let (a, b) = (low + (high - low) / 3.0, high - (high - low) / 3.0);

            if tall(a) < tall(b) {
                low = a;
            } else {
                high = b;
            }
        }

        let at = f64::midpoint(low, high);
        let speeds = [speed(at, -1.0), speed(at, 1.0)];

        if speeds.iter().any(|own| *own > 0.98) {
            return endless();
        }

        if speeds.iter().any(|own| *own > 0.1) {
            cuts.push(at);
        }
    }

    if (from.is_finite() && speed(from, 1.0) > 0.98) || (to.is_finite() && speed(to, -1.0) > 0.98) {
        return endless();
    }

    cuts.push(to);
    let mut total = 0.0;

    for two in cuts.windows(2) {
        match settled(of, two[0], two[1]) {
            Some(value) => total += value,
            None => return endless(),
        }
    }

    Ok(total)
}

// The same where it does not grow without end but at its ends, by the points of Tanh-Sinh, which go near both without
// reaching them; None when it does not settle
fn settled(of: &dyn Fn(f64) -> f64, from: f64, to: f64) -> Option<f64> {
    // Without end: x = t / (1 - t²), or from one end alone
    let place = |t: f64| -> (f64, f64) {
        match (from.is_finite(), to.is_finite()) {
            (true, true) => (
                f64::midpoint(from, to) + (to - from) / 2.0 * t,
                (to - from) / 2.0,
            ),
            (true, false) => (from + (1.0 + t) / (1.0 - t), 2.0 / (1.0 - t).powi(2)),
            (false, true) => (to - (1.0 - t) / (1.0 + t), 2.0 / (1.0 + t).powi(2)),
            _ => (t / (1.0 - t * t), (1.0 + t * t) / (1.0 - t * t).powi(2)),
        }
    };
    let whole = |step: f64| -> f64 {
        let most = (3.4 / step) as i32;
        (-most..=most)
            .map(|k| {
                let u = f64::from(k) * step;
                let inner = std::f64::consts::FRAC_PI_2 * u.sinh();
                let (x, slope) = place(inner.tanh());
                let weight = std::f64::consts::FRAC_PI_2 * u.cosh() / inner.cosh().powi(2);
                let own = of(x);
                // 0/0 at one point, as sin(x)/x at 0, is what it is worth just beside
                let own = if own.is_nan() {
                    let beside = 1e-9 * x.abs().max(1.0);
                    of(if x + beside < to {
                        x + beside
                    } else {
                        x - beside
                    })
                } else {
                    own
                };
                let value = own * slope * weight * step;
                if value.is_finite() { value } else { 0.0 }
            })
            .sum()
    };
    let (mut before, mut last) = (whole(1.0 / 32.0), whole(1.0 / 64.0));

    for step in [128.0, 256.0, 512.0] {
        if (last - before).abs() < 1e-9 * (1.0 + last.abs()) {
            return Some(last);
        }

        (before, last) = (last, whole(1.0 / step));
    }

    ((last - before).abs() < 1e-6 * (1.0 + last.abs())).then_some(last)
}

/// answered
///
/// Args:    func, args: an algebra function called; reads: what its lines are worth; letters: those that have a value
///          around it; steps: the budget of the line, less what it spends
/// Returns: a number known exactly, or an answer
pub fn answered(
    func: Func,
    args: &[Node],
    reads: &Reads,
    letters: Vec<(String, Ex)>,
    steps: &mut u64,
) -> Result<Value, Fault> {
    let positive: Vec<Ex> = args
        .iter()
        .filter_map(held)
        .filter_map(|(node, _)| match node {
            Node::Ref(Ref::Local(name)) => Some(letter(name)),
            Node::Ref(Ref::Name(parts)) => Some(letter(&parts.join("."))),
            _ => None,
        })
        // A line kept by its name is what it is worth now
        .chain(reads.iter().filter_map(|(id, value)| match value {
            Value::Number(own) if own.dims != PLAIN && own.value > 0.0 => Some(Ex::Line(*id)),
            _ => None,
        }))
        .collect();
    let mut fuel = FUEL.min(*steps * 4);
    let given = fuel;
    let made = within(&mut fuel, &positive, || {
        let mut reading = Reading {
            reads,
            letters,
            decimal: false,
            deep: 0,
            parted: false,
        };
        reading.algebra(func, args).and_then(told)
    });
    *steps = steps.saturating_sub((given - fuel) / 4);
    let answer = made.map_err(gives_up)??;

    // What has no letter is a number
    match &answer.is {
        Is::One(ex, _) if has_i(ex) && ex.letters().is_empty() => {
            number_of(ex, !answer.decimal).ok_or_else(|| Fault::Refused(NOT_KNOWN.to_owned()))
        }
        Is::One(ex, _) if ex.letters().is_empty() => match ex.constant() {
            Some(value) => Ok(Value::Number(Quantity {
                known: (!answer.decimal).then(|| Known::Exactly(ex.clone().into(), true)),
                ..Quantity::plain(value)
            })),
            None => refused("No real value"),
        },
        Is::Solutions {
            values,
            calculated: true,
            ..
        } if func == Func::Integrate => Ok(Value::Number(Quantity {
            known: Some(Known::Calculated),
            ..Quantity::plain(values[0].constant().unwrap_or(0.0))
        })),
        _ => Ok(Value::Exact(Box::new(answer))),
    }
}

// An exact number as a value, real or not; `known` whether it is said to be exact
fn number_of(one: &Ex, known: bool) -> Option<Value> {
    let value = imaginary::known(one)?;
    Some(if value.1 == 0.0 {
        Value::Number(Quantity {
            known: known.then(|| Known::Exactly(one.clone().into(), true)),
            ..Quantity::plain(value.0)
        })
    } else {
        Value::Complex(Box::new(Complex {
            value,
            known: known.then(|| one.clone().into()),
            meant: false,
        }))
    })
}

/// each_solution
///
/// Args:    answer: the solutions of an equation, or of several
/// Returns: each as a number, what it is exactly being left out
pub(crate) fn each_solution(answer: &Answer) -> Result<Vec<Value>, Fault> {
    let values = match &answer.is {
        Is::Solutions { values, .. } => values,
        Is::Systems { rows, .. } if rows.len() == 1 => &rows[0],
        _ => return refused(TAKE_ONE),
    };
    values
        .iter()
        .map(|one| {
            number_of(one, false).ok_or_else(|| {
                Fault::Refused("Its solutions have letters: they are no numbers".to_owned())
            })
        })
        .collect()
}

/// exactly
///
/// Args:    formula: one that gave a number without a unit; value: that number; reads: what its lines are worth
/// Returns: the number it is exactly, when no decimal was typed and it is not already what its figures say
/// Purpose: 1/3 + 1/6 is 1/2, sqrt(8) is 2√2 (item 26). Told quickly for most formulas, which are not of this kind
pub fn exactly(
    formula: &Formula,
    value: f64,
    reads: &dyn Fn(i64) -> Option<Value>,
) -> Option<Known> {
    // The formula first: writing the number costs more, and most lines hold a decimal
    if value.fract() == 0.0 || !may_be_exact(&formula.root) || figures(value).parse() == Ok(value) {
        return None;
    }

    let mut held = Reads::new();

    for id in formula.reads() {
        let own = reads(id)?;

        // A decimal makes the result one
        let plain = matches!(&own, Value::Number(own) if own.dims == PLAIN
            && (own.value.fract() == 0.0 || matches!(own.known, Some(Known::Exactly(..)))))
            || matches!(&own, Value::Complex(own) if own.known.is_some());

        if !plain {
            return None;
        }

        held.insert(id, own);
    }

    let mut fuel = PLAIN_FUEL;
    let made = crate::exact::tree::here(&mut fuel, || {
        let mut reading = Reading {
            reads: &held,
            letters: Vec::new(),
            decimal: false,
            deep: 0,
            parted: false,
        };
        let made = tidy(&imaginary::settled(&reading.read(&formula.root).ok()?)?);
        (!reading.decimal).then_some(made)
    })
    .ok()
    .flatten()?;
    let near = made.constant()?;
    ((near - value).abs() <= 1e-9 * (1.0 + value.abs()) && made.size() <= SHORT)
        .then(|| Known::Exactly(made.into(), false))
}

/// exactly_complex
///
/// Args:    as for `exactly`, of a formula that gave a complex number
/// Returns: the number it is exactly, a + b i; None when a decimal was typed, or when it is too long to be read
pub fn exactly_complex(
    formula: &Formula,
    value: C,
    reads: &dyn Fn(i64) -> Option<Value>,
) -> Option<Arc<Ex>> {
    let held: Reads = formula
        .reads()
        .into_iter()
        .map(|id| Some((id, reads(id)?)))
        .collect::<Option<_>>()?;
    let mut fuel = PLAIN_FUEL * 5;
    let made = within(&mut fuel, &[], || {
        let mut reading = Reading {
            reads: &held,
            letters: Vec::new(),
            decimal: false,
            deep: 0,
            parted: false,
        };
        let made = imaginary::settled(&reading.read(&formula.root).ok()?)?;
        (!reading.decimal && made.letters().is_empty()).then_some(made)
    })
    .ok()
    .flatten()?;
    (made.size() <= SHORT * 2 && imaginary::known(&made)?.is_near(value)).then(|| made.into())
}

fn may_be_exact(node: &Node) -> bool {
    match node {
        Node::Number {
            value,
            unit,
            percent,
        } => {
            !percent
                && value.fract() == 0.0
                && unit
                    .as_ref()
                    .is_none_or(|unit| is_degree(unit.factor, &unit.dims))
        }
        Node::Ref(Ref::Id(_) | Ref::Const(Const::Pi | Const::E | Const::I)) => true,
        Node::Neg(inner) => may_be_exact(inner),
        Node::Binary(Op::Add | Op::Sub | Op::Mul | Op::Div | Op::Pow, a, b) => {
            may_be_exact(a) && may_be_exact(b)
        }
        Node::Call(
            Func::Sqrt
            | Func::Abs
            | Func::Sin
            | Func::Cos
            | Func::Tan
            | Func::Asin
            | Func::Acos
            | Func::Atan
            | Func::Ln
            | Func::Exp
            | Func::Arg
            | Func::Re
            | Func::Im
            | Func::Conj
            | Func::Fact,
            args,
        ) => args.iter().all(may_be_exact),
        _ => false,
    }
}

/// An endless sum, or one up to a letter: its closed form.
pub fn endless_sum(node: &Node, reads: &Reads, letters: Vec<(String, Ex)>) -> Result<Value, Fault> {
    let mut fuel = FUEL;
    let made = within(&mut fuel, &[], || {
        let mut reading = Reading {
            reads,
            letters,
            decimal: false,
            deep: 0,
            parted: false,
        };
        let made = reading.read(node)?;
        Ok((made, reading.decimal))
    });
    let (made, decimal) = made.map_err(gives_up)??;
    let value = made
        .constant()
        .ok_or_else(|| Fault::Refused("No closed form found for this sum".to_owned()))?;
    Ok(Value::Number(Quantity {
        known: (!decimal).then(|| Known::Exactly(made.into(), true)),
        ..Quantity::plain(value)
    }))
}

/// exact_marks
///
/// Args:    functions: a plot's, of one letter; marks: the places found on them by numbers
/// Purpose: a root at 1.414 is told as √2, when the algebra finds that it is there
pub fn exact_marks(functions: &[Function], marks: &mut [crate::plot::Mark]) {
    let told = |value: f64| value.fract() == 0.0 || figures(value).parse() == Ok(value);

    if marks.iter().all(|mark| told(mark.x) && told(mark.y)) {
        return;
    }

    let mut fuel = FUEL / 4;
    let places: &[(f64, f64)] = &marks
        .iter()
        .map(|mark| (mark.x, mark.y))
        .collect::<Vec<_>>();
    let found = within(&mut fuel, &[], || {
        let x = letter("x");
        let reads = Reads::new();
        // Those that only have numbers and letters
        let all: Vec<Ex> = functions
            .iter()
            .filter_map(|function| {
                let mut reading = Reading {
                    reads: &reads,
                    letters: Vec::new(),
                    decimal: false,
                    deep: 0,
                    parted: false,
                };
                let made = reading.called(function, vec![x.clone()]).ok()?;
                (!reading.decimal && made.letters().iter().all(|own| *own == x)).then_some(made)
            })
            .collect();
        let mut exact: Vec<[Option<Ex>; 2]> = vec![[None, None]; places.len()];

        for (at, one) in all.iter().enumerate() {
            let met = all[at + 1..]
                .iter()
                .map(|other| sub(one.clone(), other.clone()));

            for zero in [one.clone(), derive(one, &x)].into_iter().chain(met) {
                let Some(Solved::Values(values)) = solve(&zero, &x) else {
                    continue;
                };

                for value in values {
                    let Some(near) = value.constant() else {
                        continue;
                    };
                    let height = simplify(&one.put(&x, &value));
                    let Some(tall) = height.constant() else {
                        continue;
                    };

                    for (own, (left, up)) in exact.iter_mut().zip(places) {
                        let close = |a: f64, b: f64| (a - b).abs() < 1e-6 * (1.0 + a.abs());

                        if own[0].is_none() && close(near, *left) && close(tall, *up) {
                            *own = [Some(value.clone()), Some(height.clone())];
                        }
                    }
                }
            }
        }

        exact
    });

    // Given up, they keep their figures
    for (mark, exact) in marks.iter_mut().zip(found.unwrap_or_default()) {
        for ((words, value), near) in mark.exact.iter_mut().zip(exact).zip([mark.x, mark.y]) {
            *words = value
                .filter(|value| value.size() <= SHORT && !told(value.constant().unwrap_or(near)))
                .and_then(|value| exact_text(&value))
                .map(|text| pretty(&text));
        }
    }
}

/// A number a letter around an algebra function has.
pub fn given(value: &Value) -> Option<Ex> {
    match value {
        Value::Number(own) if own.dims == PLAIN => as_typed(own.value).map(Ex::Num),
        Value::Complex(own) => {
            let (a, b) = (as_typed(own.value.0)?, as_typed(own.value.1)?);
            let mut fuel = PLAIN_FUEL;
            crate::exact::tree::here(&mut fuel, || imaginary::joined(Ex::Num(a), Ex::Num(b))).ok()
        }
        _ => None,
    }
}

/// as_read
///
/// Args:    answer: a line's; reads: what is asked of the lines it holds by their names
/// Returns: it as another formula reads it: a function of its letters, or the numbers it found
pub fn as_read(
    answer: &Answer,
    reads: &dyn Fn(i64) -> Result<Value, Fault>,
) -> Result<Value, Fault> {
    let numbers = |values: &[Ex]| -> Result<Value, Fault> {
        if values.iter().any(has_i) {
            return match each_solution(answer)?.as_slice() {
                [one] => Ok(one.clone()),
                _ => refused(TAKE_ONE),
            };
        }

        let made: Option<Vec<f64>> = values.iter().map(Ex::constant).collect();

        match made.as_deref() {
            Some([]) => refused("It has no solution"),
            Some([one]) => Ok(Value::Number(Quantity {
                known: (!answer.decimal).then(|| Known::Exactly(values[0].clone().into(), false)),
                ..Quantity::plain(*one)
            })),
            Some(all) => Ok(Value::List(crate::value::List::plain(all.to_vec()))),
            None => refused("Its solutions have letters: they are no numbers"),
        }
    };

    match &answer.is {
        Is::One(ex, about) => {
            let mut letters: Vec<String> = Vec::new();
            let mut lines = Vec::new();

            for own in about.iter().cloned().chain(ex.letters()) {
                match own {
                    Ex::Letter(name) if !letters.iter().any(|own| **own == *name) => {
                        letters.push(name.to_string())
                    }
                    Ex::Line(id) if !lines.iter().any(|(own, _)| *own == id) => {
                        lines.push((id, reads(id)?))
                    }
                    _ => {}
                }
            }

            Ok(Value::Function(Function {
                letters: letters.into(),
                body: Arc::new(
                    node_of(
                        ex,
                        Look {
                            decimal: false,
                            rising: false,
                            rounded: false,
                        },
                        WRITTEN,
                    )
                    .map_err(gives_up)?,
                ),
                reads: lines.into(),
                order: 0,
                real: !is_entire(ex),
            }))
        }
        Is::Solutions { values, .. } => numbers(values),
        Is::Systems { rows, .. } if rows.len() == 1 => numbers(&rows[0]),
        Is::Systems { .. } => {
            refused("It has several solutions: solve one letter at a time to read them")
        }
        Is::Between { .. } => refused("A range of values is not one number"),
        Is::Always(_) => refused("Every value is a solution"),
        Is::Far(_) => refused("∞ is not a number"),
    }
}

// How an expression is written
struct Look {
    decimal: bool,
    rising: bool,
    rounded: bool,
}

fn plain_number(value: f64) -> Node {
    if value < 0.0 {
        return Node::Neg(Box::new(plain_number(-value)));
    }

    Node::Number {
        value,
        unit: None,
        percent: false,
    }
}

fn times(all: Vec<Node>) -> Node {
    all.into_iter()
        .reduce(|a, b| Node::Binary(Op::Mul, Box::new(a), Box::new(b)))
        .unwrap_or_else(|| plain_number(1.0))
}

// The power of the letters of a term, to put the largest first
fn degree(one: &Ex) -> f64 {
    one.factors()
        .iter()
        .map(|part| match part {
            Ex::Letter(_) | Ex::Line(_) => 1.0,
            Ex::Pow(base, power) if matches!(**base, Ex::Letter(_) | Ex::Line(_)) => {
                power.num().map_or(0.0, number)
            }
            Ex::Pow(base, power) if matches!(**base, Ex::Add(_)) => power.num().map_or(0.0, number),
            _ => 0.0,
        })
        .sum()
}

// The steps writing an expression may take
const WRITTEN: u64 = 4_000_000;

// An expression as a formula, or why it was given up. Its parts are multiplied and added on the way: that takes a
// budget, `most`, its own even inside a calculation, whose steps it does not spend
fn node_of(one: &Ex, look: Look, most: u64) -> Result<Node, Halt> {
    let mut fuel = most;
    crate::exact::tree::here(&mut fuel, || drawn(one, &look)).or_else(|_| {
        let mut fuel = most;
        within(&mut fuel, &[], || drawn(one, &look))
    })
}

fn drawn(one: &Ex, look: &Look) -> Node {
    if is_i(one) {
        return Node::Ref(Ref::Const(Const::I));
    }

    // Its real part first, then what it has of i
    if has_i(one)
        && matches!(one, Ex::Add(_))
        && one.letters().is_empty()
        && let Some((re, im)) = imaginary::written(one)
    {
        // A size said below zero by itself, cos(2), keeps its sign inside
        let turned = expand(&neg(im.clone()));
        let below =
            im.constant().is_some_and(|value| value < 0.0) && !turned.split().0.is_negative();
        let size = if below { turned } else { im };
        let of = mul(vec![size, crate::exact::tree::imaginary()]);
        let (op, re, of) = (
            if below { Op::Sub } else { Op::Add },
            drawn(&re, look),
            product(&of, look),
        );
        return Node::Binary(op, Box::new(re), Box::new(of));
    }

    if look.decimal
        && !matches!(one, Ex::Letter(_) | Ex::Line(_))
        && let Some(value) = one.constant()
    {
        return plain_number(if look.rounded {
            figures(value).parse().unwrap_or(value)
        } else {
            value
        });
    }

    match one {
        Ex::Num(value) => {
            let whole = |n: &num_bigint::BigInt| plain_number(n.abs().to_f64().unwrap_or(f64::MAX));
            let above = whole(value.numer());
            let made = if value.is_integer() {
                above
            } else {
                Node::Binary(Op::Div, Box::new(above), Box::new(whole(value.denom())))
            };
            if value.is_negative() {
                Node::Neg(Box::new(made))
            } else {
                made
            }
        }
        Ex::Pi => Node::Ref(Ref::Const(Const::Pi)),
        Ex::E => Node::Ref(Ref::Const(Const::E)),
        Ex::Line(id) => Node::Ref(Ref::Id(*id)),
        Ex::Letter(name) => Node::Ref(Ref::Local(name.to_string())),
        Ex::Fun(f, of) => {
            let func = match f {
                F::Sin => Func::Sin,
                F::Cos => Func::Cos,
                F::Tan => Func::Tan,
                F::Asin => Func::Asin,
                F::Acos => Func::Acos,
                F::Atan => Func::Atan,
                F::Ln => Func::Ln,
                F::Abs => Func::Abs,
            };
            Node::Call(func, vec![drawn(of, look)])
        }
        Ex::Pow(base, power) => {
            if power.num().is_some_and(|p| *p == rat(1, 2)) {
                return Node::Call(Func::Sqrt, vec![drawn(base, look)]);
            }

            if power.split().0.is_negative() && **base != Ex::E {
                return product(one, look);
            }

            Node::Binary(
                Op::Pow,
                Box::new(drawn(base, look)),
                Box::new(drawn(power, look)),
            )
        }
        Ex::Mul(_) => product(one, look),
        Ex::Add(terms) => {
            // (-1 + √13) / 2 rather than two halves
            if one.constant().is_some() && terms.iter().any(|term| !term.split().0.is_integer()) {
                let below = terms
                    .iter()
                    .fold(num_bigint::BigInt::from(1), |made, term| {
                        num_integer::Integer::lcm(&made, term.split().0.denom())
                    });
                let below = Ex::Num(Rat::from_integer(below));
                let above = add(terms
                    .iter()
                    .map(|term| mul(vec![below.clone(), term.clone()]))
                    .collect());
                return Node::Binary(
                    Op::Div,
                    Box::new(drawn(&above, look)),
                    Box::new(drawn(&below, look)),
                );
            }

            let mut all: Vec<&Ex> = terms.iter().collect();
            all.sort_by(|a, b| {
                let own = degree(b).total_cmp(&degree(a));
                if look.rising { own.reverse() } else { own }
            });

            // A sum starts by what is added, when it has one of the same kind
            if one.constant().is_some() || terms.len() == 2 && !look.rising {
                all.sort_by_key(|term| {
                    (
                        one.constant().is_some() && term.num().is_none(),
                        term.split().0.is_negative(),
                    )
                });

                if one.constant().is_none()
                    && degree(all[0]) < degree(all[1])
                    && !all[1].split().0.is_negative()
                {
                    all.swap(0, 1);
                }
            }

            let mut made: Option<Node> = None;

            for term in all {
                let below = term.split().0.is_negative();
                made = Some(match made {
                    None => drawn(term, look),
                    Some(before) if below => Node::Binary(
                        Op::Sub,
                        Box::new(before),
                        Box::new(drawn(&neg(term.clone()), look)),
                    ),
                    Some(before) => {
                        Node::Binary(Op::Add, Box::new(before), Box::new(drawn(term, look)))
                    }
                });
            }

            made.unwrap_or_else(|| plain_number(0.0))
        }
    }
}

fn product(one: &Ex, look: &Look) -> Node {
    let (count, _) = one.split();
    let (above, below) = sides(one);

    // (-b - √…)/(2a) rather than -((b + √…)/(2a))
    if count.is_negative()
        && !look.decimal
        && below != int(1)
        && let [Ex::Num(minus), Ex::Add(terms)] = above.factors()
        && *minus == rat(-1, 1)
    {
        let turned = add(terms.iter().map(|term| neg(term.clone())).collect());
        return Node::Binary(
            Op::Div,
            Box::new(drawn(&turned, look)),
            Box::new(drawn(&below, look)),
        );
    }

    let side = |one: &Ex| -> Vec<Node> {
        let mut fixed = Vec::new();
        let mut parts: Vec<(u8, Node)> = Vec::new();
        // √2 √3 is √6
        let mut roots: Vec<(Rat, Rat)> = Vec::new();

        for part in one.factors() {
            // i after the number and before the roots: "i√2", as √2i is read as the root of 2i
            if is_i(part) {
                parts.push((1, drawn(part, look)));
                continue;
            }

            if look.decimal && part.constant().is_some() {
                fixed.push(part.clone());
                continue;
            }

            let rank = match part {
                Ex::Num(value) => {
                    let value = value.abs();

                    if value != rat(1, 1) {
                        parts.push((0, drawn(&Ex::Num(value), look)));
                    }

                    continue;
                }
                Ex::Pow(base, power)
                    if let (Some(base), Some(power)) = (base.num(), power.num()) =>
                {
                    match roots.iter_mut().find(|(_, own)| own == power) {
                        Some((own, _)) => *own *= base,
                        None => roots.push((base.clone(), power.clone())),
                    }

                    continue;
                }
                Ex::Pi => 2,
                Ex::Letter(_) | Ex::Line(_) => 3,
                Ex::Pow(base, _) if matches!(**base, Ex::Letter(_) | Ex::Line(_)) => 3,
                Ex::Add(_) => 5,
                _ => 4,
            };
            parts.push((rank, drawn(part, look)));
        }

        for (base, power) in roots {
            let inner = plain_number(number(&base));
            parts.push((
                1,
                if power == rat(1, 2) {
                    Node::Call(Func::Sqrt, vec![inner])
                } else {
                    Node::Binary(
                        Op::Pow,
                        Box::new(inner),
                        Box::new(drawn(&Ex::Num(power), look)),
                    )
                },
            ));
        }

        if !fixed.is_empty() {
            let value = mul(fixed).constant().unwrap_or(1.0).abs();

            if value != 1.0 {
                let value = if look.rounded {
                    figures(value).parse().unwrap_or(value)
                } else {
                    value
                };
                parts.push((0, plain_number(value)));
            }
        }

        parts.sort_by_key(|(rank, _)| *rank);
        parts.into_iter().map(|(_, node)| node).collect()
    };
    let (above, below) = if look.decimal {
        // One number in front, and what has letters below
        let (fixed, other): (Vec<Ex>, Vec<Ex>) = one
            .factors()
            .iter()
            .cloned()
            .partition(|part| part.constant().is_some());
        let (top, under) = sides(&mul(other));
        (side(&mul(vec![mul(fixed), top])), side(&under))
    } else {
        (side(&above), side(&below))
    };
    let above = times(above);
    let above_has_i = one.factors().iter().any(is_i);
    // i (a + b)/2 rather than i ((a + b)/2)
    let above = match above {
        Node::Binary(Op::Mul, i, own) if above_has_i => match *own {
            Node::Binary(Op::Div, top, under) => {
                Node::Binary(Op::Div, Box::new(Node::Binary(Op::Mul, i, top)), under)
            }
            own => Node::Binary(Op::Mul, i, Box::new(own)),
        },
        above => above,
    };
    let made = if below.is_empty() {
        above
    } else {
        Node::Binary(Op::Div, Box::new(above), Box::new(times(below)))
    };

    if count.is_negative() && above_has_i {
        // -2i rather than -(2i)
        minus(made)
    } else if count.is_negative() && !count.is_zero() {
        Node::Neg(Box::new(made))
    } else {
        made
    }
}

// A product or a quotient with its sign on what it starts with
fn minus(of: Node) -> Node {
    match of {
        Node::Binary(op @ (Op::Mul | Op::Div), a, b) => Node::Binary(op, Box::new(minus(*a)), b),
        of => Node::Neg(Box::new(of)),
    }
}

// An expression as it is typed, None when writing it takes more steps than `most`
fn text_of(
    one: &Ex,
    decimal: bool,
    rising: bool,
    line: &dyn Fn(i64) -> String,
    most: u64,
) -> Option<String> {
    let look = Look {
        decimal,
        rising,
        rounded: true,
    };
    node_of(one, look, most)
        .ok()
        .map(|node| spelled(node, line))
}

fn spelled(node: Node, line: &dyn Fn(i64) -> String) -> String {
    Formula::from(node).written(&Spelling {
        line,
        group: &crate::parse::Group::stored,
        typed: true,
    })
}

// What is said in the place of an expression too long to write: its decimal value, or that it is too long
fn near_text(one: &Ex) -> String {
    let rounded = |value: f64| plain_number(figures(value).parse().unwrap_or(value));
    let Some(C(re, im)) = imaginary::known(one) else {
        return "\"Too long to write\"".to_owned();
    };
    let node = if im == 0.0 {
        rounded(re)
    } else {
        Node::Binary(
            Op::Add,
            Box::new(rounded(re)),
            Box::new(Node::Binary(
                Op::Mul,
                Box::new(rounded(im)),
                Box::new(Node::Ref(Ref::Const(Const::I))),
            )),
        )
    };
    spelled(node, &|id| format!("{{{id}}}"))
}

/// exact_text
///
/// Args:    one: an exact number
/// Returns: it as it is typed, "2 * sqrt(2)"; None when it is too long to write, its decimal value being what is told
pub fn exact_text(one: &Ex) -> Option<String> {
    text_of(one, false, false, &|id| format!("{{{id}}}"), WRITTEN)
}

impl Answer {
    /// Whether it says what letters are worth, and not what an expression is.
    pub fn is_solution(&self) -> bool {
        !matches!(self.is, Is::One(..) | Is::Far(_))
    }

    /// Its letters, when it is an expression that has some: the one it is about first.
    pub fn letters(&self) -> Option<Vec<String>> {
        let Is::One(ex, about) = &self.is else {
            return None;
        };
        let mut found: Vec<String> = Vec::new();

        for own in about.iter().cloned().chain(ex.letters()) {
            if let Ex::Letter(name) = own
                && !found.iter().any(|own| **own == *name)
            {
                found.push(name.to_string());
            }
        }

        (!found.is_empty()).then_some(found)
    }

    /// typed
    ///
    /// Args:    line: how a line is written by its id
    /// Returns: it as a person would type it, to be set as a formula is: "x = 1 or x = 2"
    /// Purpose: what is too long to write is said by its decimal value, or in words: never by another number
    pub fn typed(&self, line: &dyn Fn(i64) -> String) -> String {
        self.typed_within(line, WRITTEN)
    }

    // As typed, each expression written in at most so many steps
    pub(crate) fn typed_within(&self, line: &dyn Fn(i64) -> String, most: u64) -> String {
        let told = |one: &Ex| match text_of(one, self.decimal, self.rising, line, most) {
            Some(text) => (text, true),
            None => (near_text(one), false),
        };
        let own = |one: &Ex| told(one).0;

        match &self.is {
            Is::One(ex, _) => own(ex),
            Is::Far(true) => "infinity".to_owned(),
            Is::Far(false) => "-infinity".to_owned(),
            Is::Always(letter) => format!("\"Every\" {} \"is a solution\"", own(letter)),
            Is::Solutions { values, .. } if values.is_empty() => "\"No real solution\"".to_owned(),
            Is::Solutions {
                letter,
                values,
                calculated,
            } => {
                let all: Vec<String> = values
                    .iter()
                    .map(|value| {
                        let (text, whole) = told(value);
                        let sign = if *calculated || !whole { "≈" } else { "=" };
                        format!("{} {sign} {text}", own(letter))
                    })
                    .collect();
                let turns = if values.iter().any(|value| value.has(&turn())) {
                    ", k \"whole\""
                } else {
                    ""
                };
                format!("{}{turns}", all.join(" or "))
            }
            Is::Systems {
                rows, real: true, ..
            } if rows.is_empty() => "\"No real solution\"".to_owned(),
            Is::Systems { rows, .. } if rows.is_empty() => "\"No solution\"".to_owned(),
            Is::Systems { letters, rows, .. } => {
                let all: Vec<String> = rows
                    .iter()
                    .map(|row| {
                        let each: Vec<String> = letters
                            .iter()
                            .zip(row)
                            .map(|(letter, value)| format!("{} = {}", own(letter), own(value)))
                            .collect();
                        each.join(" and ")
                    })
                    .collect();
                all.join(" or ")
            }
            Is::Between { all, .. } if all.is_empty() => "\"No real solution\"".to_owned(),
            Is::Between { letter, all } => {
                let name = own(letter);
                let each: Vec<String> = all
                    .iter()
                    .map(|stretch| {
                        let sign = |touch: bool| if touch { "<=" } else { "<" };
                        match (&stretch.from, &stretch.to) {
                            (None, None) => format!("\"Every\" {name} \"is a solution\""),
                            (Some((from, a)), Some((to, _))) if *a && from == to => {
                                format!("{name} = {}", own(from))
                            }
                            (Some((from, a)), Some((to, b))) => {
                                format!(
                                    "{} {} {name} {} {}",
                                    own(from),
                                    sign(*a),
                                    sign(*b),
                                    own(to)
                                )
                            }
                            (Some((from, a)), None) => {
                                format!("{name} {} {}", if *a { ">=" } else { ">" }, own(from))
                            }
                            (None, Some((to, b))) => format!("{name} {} {}", sign(*b), own(to)),
                        }
                    })
                    .collect();
                each.join(" or ")
            }
        }
    }
}

/// pretty
///
/// Args:    typed: a formula as it is typed
/// Returns: it as it is read on one line: "2 * sqrt(2)" as "2√2", "x^2" as "x²"
pub fn pretty(typed: &str) -> String {
    let mut text = typed
        .replace(" * ", "·")
        .replace(" / ", "/")
        .replace("<=", "≤")
        .replace(">=", "≥")
        .replace("infinity", "∞")
        .replace('"', "");

    // √(8) as √8, a number or a letter alone
    while let Some(at) = text.find("sqrt(") {
        let inside = &text[at + 5..];
        let end = inside.find(')').unwrap_or(inside.len());
        let alone = !inside[..end].is_empty() && inside[..end].chars().all(char::is_alphanumeric);
        text = if alone {
            format!(
                "{}√{}{}",
                &text[..at],
                &inside[..end],
                inside.get(end + 1..).unwrap_or("")
            )
        } else {
            format!("{}√({inside}", &text[..at])
        };
    }

    let letters: Vec<char> = text.chars().collect();
    let mut made = String::new();
    let mut at = 0;

    while at < letters.len() {
        let letter = letters[at];
        let word = |at: usize| letters.get(at).is_some_and(|c| c.is_alphabetic());

        if letter == '^' && letters.get(at + 1).is_some_and(char::is_ascii_digit) {
            at += 1;

            while let Some(digit) = letters.get(at).and_then(|c| c.to_digit(10)) {
                made.push(['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'][digit as usize]);
                at += 1;
            }

            continue;
        }

        if letter == 'p'
            && letters.get(at + 1) == Some(&'i')
            && !word(at + 2)
            && !(at > 0 && word(at - 1))
        {
            made.push('π');
            at += 2;
            continue;
        }

        // "3x", "2√2", as they are said
        let after = letters.get(at + 1);
        let close = letter == '·'
            && at > 0
            && ((letters[at - 1].is_ascii_digit()
                && after.is_some_and(|c| c.is_alphabetic() || matches!(c, '√' | '(')))
                || (letters[at - 1] == ')' && after == Some(&'(')));

        if !close {
            made.push(letter);
        }

        at += 1;
    }

    made
}
