// A formula calculated (docs/specs/formulas.md, items 6 to 17): the operations with their units, the
// functions, the comparisons within a billionth, the ranges, and the errors in words. Every part
// calculated spends a step of a budget, so that no formula runs for long.
//
// Lists and functions (docs/specs/plots-and-algebra.md, items 2 to 5 and 16): an operation on a list goes
// item by item, each item calculated by the same rules as a number alone; a summary takes every value of
// its lists; a function is called with its own letters, never the page's lines of those names.

use std::sync::Arc;

use crate::fault::{Fault, MAX_STEPS};
use crate::parse::{Cmp, Const, Formula, Func, Node, Op, Range, Ref};
use crate::plot::{self, Axis, Mark, Marked, Plot, Samples};
use crate::unit::{Dims, Held, MAX_HALVES, PLAIN, Unit, natural};
use crate::value::{
    Function, List, MAX_LIST, MAX_WHOLE, Over, Quantity, Test, Value, equal, figures, snapped,
};

/// What isprime costs, in steps.
const PRIME_STEPS: u64 = 64;
/// The most times a function is derived: each one doubles what it costs.
const MAX_ORDER: u8 = 4;
/// The steps a plot may spend, apart from its formula's: it calculates its functions thousands of times, each a
/// few steps, and quickly. One in so many counts as its formula's.
const PLOT_STEPS: u64 = 400_000;
const PLOT_SHARE: u64 = 8;
/// The range of a plot that says none.
const PLOT_RANGE: (f64, f64) = (-10.0, 10.0);
/// How deep functions may call functions that call functions.
const MAX_DEPTH: usize = 64;

/// Lines
///
/// Usage:  what a formula reads: `value` a line's by its id, or why there is none; `unit` the one it is
///         shown in, when it was typed or chosen, which a number alone beside it takes.
pub struct Lines<'a> {
    pub value: &'a dyn Fn(i64) -> Result<Value, Fault>,
    pub unit: &'a dyn Fn(i64) -> Option<Held>,
    /// What a plot keeps of the view it had.
    pub view: plot::Kept,
}

/// evaluate
///
/// Args:    formula: settled, its lines by their ids; lines: what it reads; loose: whether it is calculated
///          without units; steps: the steps it may spend, less those it spent when it returns
/// Returns: its value
pub fn evaluate(
    formula: &Formula,
    lines: &Lines<'_>,
    loose: bool,
    steps: &mut u64,
) -> Result<Value, Fault> {
    let mut run = Run {
        lines,
        loose,
        steps,
        letters: Vec::new(),
        depth: 0,
    };

    match &formula.over {
        None => run.node(&formula.root),
        Some(range) => run.over(&formula.root, range),
    }
}

struct Run<'a, 'f> {
    lines: &'a Lines<'a>,
    /// Whether every value is a number of the SI's, its unit let go.
    loose: bool,
    steps: &'a mut u64,
    /// The letters around the part calculated, a range's or a function's, with their values.
    letters: Vec<(&'f str, Value)>,
    /// How many functions are being called, one in another.
    depth: usize,
}

fn test(holds: bool) -> Value {
    Value::Test(Test { holds, over: None })
}

fn number(quantity: Quantity) -> Result<Value, Fault> {
    finite(quantity).map(Value::Number)
}

fn finite(quantity: Quantity) -> Result<Quantity, Fault> {
    if quantity.value.is_nan() {
        Err(Fault::Refused("This has no result".to_owned()))
    } else if quantity.value.is_infinite() {
        Err(Fault::TooLarge)
    } else {
        Ok(quantity)
    }
}

fn refused<T>(why: &str) -> Result<T, Fault> {
    Err(Fault::Refused(why.to_owned()))
}

// A value that is not one number, said in words
fn not_a_number(value: &Value) -> Fault {
    Fault::Refused(
        match value {
            Value::Test(_) => "True or false is not a number: a test cannot be calculated with",
            Value::List(_) => {
                "A list is not one number: take one of its values, as L[1], or a summary, as mean(L)"
            }
            Value::Function(_) => "A function is not a number: call it, as f(2)",
            Value::Plot(_) => "A plot is not a number",
            Value::Number(_) => "",
        }
        .to_owned(),
    )
}

fn as_number(value: Value) -> Result<Quantity, Fault> {
    match value {
        Value::Number(quantity) => Ok(quantity),
        other => Err(not_a_number(&other)),
    }
}

fn as_test(value: Value) -> Result<bool, Fault> {
    match value {
        Value::Test(test) => Ok(test.holds),
        Value::Number(_) => refused("A number is not true or false: compare it, with < or ="),
        Value::List(_) => refused("A list is not true or false: take one of its values, as L[1]"),
        Value::Function(_) => refused("A function is not true or false: call it, as f(2)"),
        Value::Plot(_) => refused("A plot is not true or false"),
    }
}

// The line a part reads alone, to name it in an error
fn line_of(node: &Node) -> Option<i64> {
    match node {
        Node::Ref(Ref::Id(id)) => Some(*id),
        _ => None,
    }
}

// A unit that is a difference: 5 K apart, never 5 °C
fn apart(quantity: Quantity) -> Quantity {
    Quantity {
        hint: quantity.hint.filter(|hint| !hint.has_offset()),
        ..quantity
    }
}

// The exponents of a product (sign 1) or a quotient (sign -1)
fn dims_of(left: &Dims, right: &Dims, sign: i32) -> Result<Dims, Fault> {
    let mut dims = PLAIN;

    for (at, own) in dims.iter_mut().enumerate() {
        let sum = i32::from(left[at]) + sign * i32::from(right[at]);

        if sum.abs() > MAX_HALVES {
            return Err(Fault::TooLarge);
        }

        *own = i8::try_from(sum).map_err(|_| Fault::TooLarge)?;
    }

    Ok(dims)
}

// Whether a number alone takes the unit of what it meets, or has none to lose
fn bare(quantity: &Quantity) -> bool {
    quantity.is_bare()
}

// A result worked out of a quantity whose unit could be followed, or not
fn worth(value: f64, followed: bool) -> Quantity {
    if followed {
        Quantity::plain(value)
    } else {
        Quantity::loose(value)
    }
}

/// Made
///
/// Usage:  a list being made one value at a time: numbers in one unit, or tests.
struct Made {
    values: Vec<f64>,
    first: Option<Value>,
}

impl Made {
    fn new(capacity: usize) -> Made {
        Made {
            values: Vec::with_capacity(capacity.min(MAX_LIST)),
            first: None,
        }
    }

    fn push(&mut self, value: Value) -> Result<(), Fault> {
        if self.values.len() >= MAX_LIST {
            return refused("A list has 100 000 values at most");
        }

        match (&self.first, &value) {
            (_, Value::List(_) | Value::Function(_) | Value::Plot(_)) => {
                return refused("A list holds numbers or tests, not lists nor functions");
            }
            (None, _) => self.first = Some(value.clone()),
            (Some(Value::Number(first)), Value::Number(own)) => {
                if first.dims != own.dims && !first.loose && !own.loose {
                    return Err(Fault::Units {
                        left: first.unit_words(),
                        right: own.unit_words(),
                        verb: "put in one list",
                    });
                }
            }
            (Some(Value::Test(_)), Value::Test(_)) => {}
            _ => return refused("A list holds numbers or tests, not both"),
        }

        self.values.push(match value {
            Value::Number(quantity) => quantity.value,
            Value::Test(test) => f64::from(u8::from(test.holds)),
            _ => 0.0,
        });
        Ok(())
    }

    fn done(self) -> Value {
        Value::List(match self.first {
            Some(Value::Number(first)) => List {
                values: self.values.into(),
                dims: first.dims,
                hint: first.hint,
                loose: first.loose,
                tests: false,
            },
            Some(Value::Test(_)) => List {
                tests: true,
                ..List::plain(self.values)
            },
            _ => List::plain(self.values),
        })
    }
}

// A list of quantities in one unit, its unit that of the first that says one
fn list_of(all: &[Quantity]) -> List {
    let leads = all
        .iter()
        .find(|one| one.hint.is_some())
        .or_else(|| all.iter().find(|one| !one.is_plain()))
        .or(all.first());

    List {
        values: all.iter().map(|one| one.value).collect(),
        dims: leads.map_or(PLAIN, |leads| leads.dims),
        hint: leads.and_then(|leads| leads.hint.clone()),
        loose: all.iter().any(|one| one.loose),
        tests: false,
    }
}

// The value at a place of sorted values, between two when it falls between: Excel's QUANTILE.INC
fn quantile(sorted: &[f64], p: f64) -> f64 {
    let at = (sorted.len() - 1) as f64 * p;
    let below = at.floor() as usize;
    let above = (below + 1).min(sorted.len() - 1);
    sorted[below] + (sorted[above] - sorted[below]) * (at - below as f64)
}

impl<'f> Run<'_, 'f> {
    fn step(&mut self, cost: u64) -> Result<(), Fault> {
        if *self.steps < cost {
            *self.steps = 0;
            return Err(Fault::TooLong);
        }

        *self.steps -= cost;
        Ok(())
    }

    fn node(&mut self, node: &'f Node) -> Result<Value, Fault> {
        self.step(1)?;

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
                Ok(Value::Number(self.let_go(quantity)))
            }
            Node::Ref(reference) => self.reference(reference),
            Node::Neg(inner) => {
                let value = self.node(inner)?;
                self.each(value, &mut |_, value| {
                    let mut quantity = as_number(value)?;
                    quantity.value = -quantity.value;

                    // Minus 20 °C is no temperature: it is a difference, in kelvins
                    if quantity.hint.as_ref().is_some_and(|hint| hint.has_offset()) {
                        quantity.hint = None;
                    }

                    Ok(Value::Number(quantity))
                })
            }
            Node::Not(inner) => {
                let value = self.node(inner)?;
                self.each(value, &mut |_, value| Ok(test(!as_test(value)?)))
            }
            Node::Binary(op, left, right) => self.binary(*op, left, right),
            Node::Call(func, args) => self.call(*func, args),
            Node::Sum { body, range } => self.sum(body, range),
            Node::List { items, unit } => self.list(items, unit.as_ref()),
            Node::Build { body, name, over } => self.build(body, name, over),
            Node::Span { from, to, step } => self.span(from, to, step.as_deref()),
            Node::Index(base, index) => self.index(base, index),
            Node::Lambda { letters, body } => self.lambda(letters, body),
            Node::Apply(callee, args) => self.apply(callee, args),
            Node::Prime(inner, primes) => match self.node(inner)? {
                Value::Function(mut function) => {
                    function.order = function.order.saturating_add(*primes);

                    if function.order > MAX_ORDER {
                        return refused("A function is derived 4 times at most: f''''");
                    }

                    if function.letters.len() != 1 {
                        return refused("Only a function of one letter is derived by a prime: f'");
                    }

                    Ok(Value::Function(function))
                }
                _ => refused("Only a function has a derivative: write f(x) = … first, then f'"),
            },
        }
    }

    // A value calculated item by item when it is a list, as it is when it is one value
    fn each(
        &mut self,
        value: Value,
        one: &mut dyn FnMut(&mut Self, Value) -> Result<Value, Fault>,
    ) -> Result<Value, Fault> {
        let Value::List(list) = value else {
            return one(self, value);
        };
        let mut made = Made::new(list.len());

        for at in 0..list.len() {
            self.step(1)?;
            let item = one(self, list.item(at))?;
            made.push(item)?;
        }

        Ok(made.done())
    }

    // Two values calculated item by item when one is a list; two lists must have as many values
    fn each_two(
        &mut self,
        (a, left): (Value, &Node),
        (b, right): (Value, &Node),
        one: &mut dyn FnMut(&mut Self, Value, Value) -> Result<Value, Fault>,
    ) -> Result<Value, Fault> {
        let count = match (&a, &b) {
            (Value::List(a), Value::List(b)) if a.len() != b.len() => {
                return Err(Fault::Lengths {
                    left: (line_of(left), a.len()),
                    right: (line_of(right), b.len()),
                });
            }
            (Value::List(list), _) | (_, Value::List(list)) => list.len(),
            _ => return one(self, a, b),
        };
        let item = |value: &Value, at: usize| match value {
            Value::List(list) => list.item(at),
            value => value.clone(),
        };
        let mut made = Made::new(count);

        for at in 0..count {
            self.step(1)?;
            let value = one(self, item(&a, at), item(&b, at))?;
            made.push(value)?;
        }

        Ok(made.done())
    }

    // A quantity without its unit, in a formula calculated so
    fn let_go(&self, quantity: Quantity) -> Quantity {
        if self.loose && !quantity.is_bare() {
            Quantity::loose(quantity.value)
        } else {
            quantity
        }
    }

    // The unit a number alone takes from what it meets: the one that is shown in, never the prefix its
    // value would be best read with, which changes as the value does
    fn unit_beside(&self, node: &Node, quantity: &Quantity) -> Held {
        let chosen = match node {
            Node::Ref(Ref::Id(id)) => {
                (self.lines.unit)(*id).filter(|unit| unit.dims == quantity.dims)
            }
            _ => None,
        };

        chosen
            .or_else(|| quantity.hint.clone())
            .unwrap_or_else(|| natural(&quantity.dims, 1.0).into())
    }

    // together
    //
    // Args:    values: each with the part it comes from; verb: what is done to them; apart: whether a
    //          difference is meant, so that 5 beside 20 °C is five degrees more
    // Returns: them in one unit: a number alone takes that of the others, and all let theirs go when one
    //          could not be followed; an error only for two units that were both given
    fn together(
        &self,
        mut values: Vec<(Quantity, &Node)>,
        verb: &'static str,
        apart: bool,
    ) -> Result<Vec<Quantity>, Fault> {
        if values.iter().any(|(value, _)| value.loose) {
            return Ok(values
                .into_iter()
                .map(|(value, _)| Quantity::loose(value.value))
                .collect());
        }

        let leads = values
            .iter()
            .find(|(value, _)| !value.is_plain())
            .map(|(value, node)| self.unit_beside(node, value));

        if let Some(unit) = leads {
            for (value, _) in &mut values {
                if bare(value) && !value.is_nothing() {
                    let mut taken = Quantity::of(value.value, &unit);

                    if apart {
                        taken.value = value.value * unit.factor;
                    }

                    *value = taken;
                }
            }
        }

        let mut first: Option<&Quantity> = None;

        for (value, _) in &values {
            match first {
                Some(first) => same_unit(first, value, verb)?,
                None if !value.is_nothing() => first = Some(value),
                None => {}
            }
        }

        Ok(values.into_iter().map(|(value, _)| value).collect())
    }

    // Two values in one unit
    fn pair(
        &self,
        a: (Quantity, &Node),
        b: (Quantity, &Node),
        verb: &'static str,
        apart: bool,
    ) -> Result<(Quantity, Quantity), Fault> {
        // What nearly every formula does costs no list
        if a.0.dims == b.0.dims && a.0.loose == b.0.loose {
            return Ok((a.0, b.0));
        }

        let mut both = self.together(vec![a, b], verb, apart)?.into_iter();

        match (both.next(), both.next()) {
            (Some(a), Some(b)) => Ok((a, b)),
            _ => Err(Fault::Refused("There is nothing to calculate".to_owned())),
        }
    }

    fn number(&mut self, node: &'f Node) -> Result<Quantity, Fault> {
        as_number(self.node(node)?)
    }

    fn test(&mut self, node: &'f Node) -> Result<bool, Fault> {
        as_test(self.node(node)?)
    }

    fn reference(&mut self, reference: &Ref) -> Result<Value, Fault> {
        match reference {
            Ref::Id(id) => Ok(match (self.lines.value)(*id)? {
                Value::Number(quantity) => Value::Number(self.let_go(quantity)),
                Value::List(list) if self.loose && !list.tests && list.dims != PLAIN => {
                    Value::List(List {
                        dims: PLAIN,
                        hint: None,
                        loose: true,
                        ..list
                    })
                }
                value => value,
            }),
            Ref::Group(_) => Err(Fault::Refused(
                "Several values at once go in a function, as sum( or max(".to_owned(),
            )),
            Ref::Local(name) => self
                .letters
                .iter()
                .rev()
                .find(|(letter, _)| letter == name)
                .map(|(_, value)| value.clone())
                .ok_or_else(|| Fault::NotAName {
                    name: name.clone(),
                    near: None,
                }),
            Ref::Const(Const::Pi) => Ok(Value::Number(Quantity::plain(std::f64::consts::PI))),
            Ref::Const(Const::E) => Ok(Value::Number(Quantity::plain(std::f64::consts::E))),
            Ref::Const(Const::G) => Ok(Value::Number(self.let_go(Quantity {
                value: 9.806_65,
                dims: [2, 0, -4, 0, 0, 0, 0, 0, 0, 0],
                hint: None,
                loose: false,
            }))),
            Ref::Name(parts) => Err(Fault::NotAName {
                name: parts.join("."),
                near: None,
            }),
        }
    }

    fn binary(&mut self, op: Op, left: &'f Node, right: &'f Node) -> Result<Value, Fault> {
        let a = self.node(left)?;

        // "x > 0 and 1/x < 2": what is already settled leaves the other side alone
        if let Value::Test(Test { holds, .. }) = a
            && ((op == Op::And && !holds) || (op == Op::Or && holds))
        {
            return Ok(test(holds));
        }

        let b = self.node(right)?;

        if !matches!(a, Value::List(_)) && !matches!(b, Value::List(_)) {
            return self.scalar(op, a, b, left, right);
        }

        self.each_two((a, left), (b, right), &mut |run, a, b| {
            run.scalar(op, a, b, left, right)
        })
    }

    // An operation on two values that are not lists
    fn scalar(
        &mut self,
        op: Op,
        a: Value,
        b: Value,
        left: &Node,
        right: &Node,
    ) -> Result<Value, Fault> {
        match op {
            Op::And => Ok(test(as_test(a)? && as_test(b)?)),
            Op::Or => Ok(test(as_test(a)? || as_test(b)?)),
            Op::Cmp(cmp) => self.compare(cmp, a, b, left, right),
            Op::Add | Op::Sub => {
                let (a, b) = (as_number(a)?, as_number(b)?);
                let verb = if op == Op::Add { "added" } else { "subtracted" };

                // Nothing added to 5 V is 5 V
                if b.is_nothing() {
                    return number(a);
                }

                if a.is_nothing() {
                    return number(Quantity {
                        value: if op == Op::Add { b.value } else { -b.value },
                        ..b
                    });
                }

                let (a, b) = self.pair((a, left), (b, right), verb, true)?;
                let value = if op == Op::Add {
                    a.value + b.value
                } else {
                    a.value - b.value
                };

                number(Quantity {
                    value,
                    hint: a.hint.or(b.hint),
                    ..b
                })
            }
            Op::Mul | Op::Div => times(as_number(a)?, as_number(b)?, op).map(Value::Number),
            Op::Pow => power(as_number(a)?, as_number(b)?),
        }
    }

    fn compare(
        &mut self,
        cmp: Cmp,
        a: Value,
        b: Value,
        left: &Node,
        right: &Node,
    ) -> Result<Value, Fault> {
        match (a, b) {
            (Value::Number(a), Value::Number(b)) => {
                let (a, b) = self.pair((a, left), (b, right), "compared", false)?;
                let same = equal(&a, &b);

                Ok(test(match cmp {
                    Cmp::Lt => a.value < b.value && !same,
                    Cmp::Le => a.value < b.value || same,
                    Cmp::Gt => a.value > b.value && !same,
                    Cmp::Ge => a.value > b.value || same,
                    Cmp::Eq => same,
                    Cmp::Ne => !same,
                }))
            }
            (Value::Test(a), Value::Test(b)) if matches!(cmp, Cmp::Eq | Cmp::Ne) => {
                Ok(test((a.holds == b.holds) == (cmp == Cmp::Eq)))
            }
            (Value::Test(_), Value::Test(_)) => Err(Fault::Refused(
                "Two tests are equal or not, never larger".to_owned(),
            )),
            (Value::Test(_), Value::Number(_)) | (Value::Number(_), Value::Test(_)) => Err(
                Fault::Refused("A test and a number cannot be compared".to_owned()),
            ),
            (other @ (Value::List(_) | Value::Function(_) | Value::Plot(_)), _)
            | (_, other @ (Value::List(_) | Value::Function(_) | Value::Plot(_))) => {
                Err(not_a_number(&other))
            }
        }
    }

    fn call(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        match func {
            Func::Plot => return self.plot(args),
            Func::If => {
                return if self.test(&args[0])? {
                    self.node(&args[1])
                } else {
                    self.node(&args[2])
                };
            }
            Func::IsPrime => {
                let value = self.node(&args[0])?;
                return self.each(value, &mut |run, value| {
                    run.step(PRIME_STEPS)?;
                    let value = snapped(as_number(value)?.value);

                    if value.fract() != 0.0 || !(0.0..=MAX_WHOLE).contains(&value) {
                        return refused("isprime takes a whole number from 0 to 2^53");
                    }

                    Ok(test(is_prime(value as u64)))
                });
            }
            Func::Min | Func::Max => {
                let gathered = self.gather(args)?;
                let mut values = self.together(gathered, "compared", false)?.into_iter();
                let Some(mut best) = values.next() else {
                    return refused("There is nothing to calculate");
                };

                for other in values {
                    if (func == Func::Min && other.value < best.value)
                        || (func == Func::Max && other.value > best.value)
                    {
                        best = Quantity {
                            hint: best.hint.clone().or(other.hint),
                            ..other
                        };
                    }
                }

                return Ok(Value::Number(best));
            }
            Func::Mod => {
                let (a, b) = (self.node(&args[0])?, self.node(&args[1])?);
                let (left, right) = (&args[0], &args[1]);
                return self.each_two((a, left), (b, right), &mut |run, a, b| {
                    let (a, b) = run.pair(
                        (as_number(a)?, left),
                        (as_number(b)?, right),
                        "divided one by the other",
                        false,
                    )?;

                    if b.value == 0.0 {
                        return Err(Fault::DividesByZero);
                    }

                    number(Quantity {
                        value: a.value - b.value * snapped(a.value / b.value).floor(),
                        ..a
                    })
                });
            }
            Func::IfError => {
                return match self.node(&args[0]) {
                    // What never ends is not put right by another value
                    Err(fault) if !matches!(fault, Fault::TooLong | Fault::Loop(_)) => {
                        self.node(&args[1])
                    }
                    value => value,
                };
            }
            Func::Sum
            | Func::Average
            | Func::Median
            | Func::Count
            | Func::Product
            | Func::Mode
            | Func::Spread
            | Func::Var
            | Func::Stdev
            | Func::Pvar
            | Func::Pstdev
            | Func::Iqr
            | Func::Values => {
                return self.summary(func, args);
            }
            Func::Quantile => return self.quantile(&args[0], &args[1]),
            Func::WeightedMean => return self.weighted(&args[0], &args[1]),
            _ => {}
        }

        let value = self.node(&args[0])?;
        // round(2.345, 2): as many figures kept after the point, or before it when below 0
        let digits = match args.get(1) {
            Some(digits) => snapped(self.number(digits)?.value),
            None => 0.0,
        };

        self.each(value, &mut |_, value| one(func, as_number(value)?, digits))
    }

    // The values of a summary's lists and numbers, each with the part it comes from
    fn gather(&mut self, args: &'f [Node]) -> Result<Vec<(Quantity, &'f Node)>, Fault> {
        let mut values = Vec::with_capacity(args.len());

        for arg in args {
            match self.node(arg)? {
                Value::List(list) if list.tests => {
                    return Err(not_a_number(&Value::Test(Test {
                        holds: true,
                        over: None,
                    })));
                }
                Value::List(list) => {
                    self.step(list.len() as u64)?;
                    values.extend(list.values.iter().map(|value| (list.quantity(*value), arg)));
                }
                value => values.push((as_number(value)?, arg)),
            }
        }

        Ok(values)
    }

    // The summaries of a list of values (item 16), each in the unit of the first that says one
    fn summary(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        if func == Func::Count {
            let mut count = 0;

            for arg in args {
                count += match self.node(arg)? {
                    Value::List(list) => list.len(),
                    Value::Function(_) | Value::Plot(_) => {
                        return refused("A function has no values to count");
                    }
                    _ => 1,
                };
            }

            return number(Quantity::plain(count as f64));
        }

        let gathered = self.gather(args)?;

        if func == Func::Product {
            let mut product = Quantity::plain(1.0);

            for (value, _) in gathered {
                product = times(product, value, Op::Mul)?;
            }

            return number(product);
        }

        let verb = if func == Func::Values {
            "put in one list"
        } else {
            "added"
        };
        let all = self.together(gathered, verb, func == Func::Sum)?;

        if func == Func::Values {
            return Ok(Value::List(list_of(&all)));
        }

        // In the unit of the first that says one
        let Some(leads) = all
            .iter()
            .find(|one| one.hint.is_some())
            .or_else(|| all.iter().find(|one| !one.is_plain()))
            .or(all.first())
            .cloned()
        else {
            return refused("There is nothing to calculate");
        };
        let count = all.len();
        let sorted = || {
            let mut sorted: Vec<f64> = all.iter().map(|one| one.value).collect();
            sorted.sort_by(f64::total_cmp);
            sorted
        };
        let mean = all.iter().map(|one| one.value).sum::<f64>() / count as f64;
        let squares = || {
            all.iter()
                .map(|one| (one.value - mean).powi(2))
                .sum::<f64>()
        };
        let needs_two = |name: &str| {
            Err(Fault::Refused(format!(
                "{name} needs 2 values or more: one value has no spread"
            )))
        };

        let value = match func {
            Func::Median => {
                let sorted = sorted();
                let middle = count / 2;

                if count.is_multiple_of(2) {
                    f64::midpoint(sorted[middle - 1], sorted[middle])
                } else {
                    sorted[middle]
                }
            }
            Func::Sum => all.iter().map(|one| one.value).sum(),
            Func::Average => mean,
            Func::Mode => {
                let sorted = sorted();
                let (mut best, mut most, mut run) = (sorted[0], 1, 1);

                for at in 1..count {
                    let at_value = |value: f64| Quantity {
                        value,
                        ..leads.clone()
                    };

                    run = if equal(&at_value(sorted[at]), &at_value(sorted[at - 1])) {
                        run + 1
                    } else {
                        1
                    };

                    if run > most {
                        (best, most) = (sorted[at], run);
                    }
                }

                if most == 1 && count > 1 {
                    return refused("Each value is there once: there is no mode");
                }

                best
            }
            Func::Spread | Func::Iqr => {
                let sorted = sorted();
                let value = if func == Func::Spread {
                    sorted[count - 1] - sorted[0]
                } else {
                    quantile(&sorted, 0.75) - quantile(&sorted, 0.25)
                };

                return number(Quantity {
                    value,
                    ..apart(leads)
                });
            }
            Func::Var | Func::Pvar | Func::Stdev | Func::Pstdev => {
                let sample = matches!(func, Func::Var | Func::Stdev);

                if sample && count < 2 {
                    return needs_two(func.name());
                }

                let var = squares() / if sample { count - 1 } else { count } as f64;
                let unit = apart(leads);

                return if matches!(func, Func::Stdev | Func::Pstdev) {
                    number(Quantity {
                        value: var.sqrt(),
                        ..unit
                    })
                } else {
                    let squared = times(unit.clone(), unit, Op::Mul)?;
                    number(Quantity {
                        value: var,
                        ..squared
                    })
                };
            }
            _ => mean,
        };

        number(Quantity { value, ..leads })
    }

    // quantile(list, p): the value below which p of the values are
    fn quantile(&mut self, list: &'f Node, p: &'f Node) -> Result<Value, Fault> {
        let gathered = self.gather(std::slice::from_ref(list))?;
        let all = self.together(gathered, "added", false)?;
        let p = self.number(p)?;

        if !p.is_plain() || !(0.0..=1.0).contains(&p.value) {
            return refused("quantile takes a share from 0 to 1, as 0.25 or 25 %");
        }

        let Some(leads) = all.first().cloned() else {
            return refused("There is nothing to calculate");
        };
        let mut sorted: Vec<f64> = all.iter().map(|one| one.value).collect();
        sorted.sort_by(f64::total_cmp);

        number(Quantity {
            value: quantile(&sorted, p.value),
            ..list_of(&all).quantity(0.0)
        })
        .map(|value| match value {
            Value::Number(quantity) if quantity.hint.is_none() => Value::Number(Quantity {
                hint: leads.hint,
                ..quantity
            }),
            value => value,
        })
    }

    // weighted mean(values, weights)
    fn weighted(&mut self, values: &'f Node, weights: &'f Node) -> Result<Value, Fault> {
        let gathered = self.gather(std::slice::from_ref(values))?;
        let all = self.together(gathered, "added", false)?;
        let gathered = self.gather(std::slice::from_ref(weights))?;
        let by = self.together(gathered, "added", false)?;

        if all.len() != by.len() {
            return Err(Fault::Lengths {
                left: (line_of(values), all.len()),
                right: (line_of(weights), by.len()),
            });
        }

        let total: f64 = by.iter().map(|one| one.value).sum();

        if total == 0.0 {
            return Err(Fault::DividesByZero);
        }

        let Some(leads) = all.first().cloned() else {
            return refused("There is nothing to calculate");
        };
        let sum: f64 = all.iter().zip(&by).map(|(x, w)| x.value * w.value).sum();

        number(Quantity {
            value: sum / total,
            ..list_of(&all).quantity(0.0)
        })
        .map(|value| match value {
            Value::Number(quantity) if quantity.hint.is_none() => Value::Number(Quantity {
                hint: leads.hint,
                ..quantity
            }),
            value => value,
        })
    }

    // A range's two ends, whole numbers, and how many steps it has
    fn bounds(&mut self, range: &'f Range) -> Result<(i64, i64, i64), Fault> {
        let mut end = |node: &'f Node| -> Result<i64, Fault> {
            let value = snapped(self.number(node)?.value);
            let whole = value.fract() == 0.0 && value.abs() <= MAX_WHOLE;

            if !whole {
                return Err(Fault::Refused(
                    "A range goes from a whole number to a whole number".to_owned(),
                ));
            }

            Ok(value as i64)
        };
        let from = end(&range.from)?;
        let to = end(&range.to)?;
        let steps = (to - from + 1).max(0);

        if steps > MAX_STEPS {
            return Err(Fault::Refused(
                "A range has 100 000 steps at most".to_owned(),
            ));
        }

        Ok((from, to, steps))
    }

    fn sum(&mut self, body: &'f Node, range: &'f Range) -> Result<Value, Fault> {
        let (from, to, _) = self.bounds(range)?;
        let mut total: Option<Quantity> = None;

        for k in from..=to {
            self.letters
                .push((&range.name, Value::Number(Quantity::plain(k as f64))));
            let value = self.number(body);
            self.letters.pop();
            let value = value?;

            total = Some(match total {
                None => value,
                Some(total) => {
                    let (total, value) = self.pair((total, body), (value, body), "added", true)?;
                    finite(Quantity {
                        value: total.value + value.value,
                        ..total
                    })?
                }
            });
        }

        Ok(Value::Number(total.unwrap_or_else(|| Quantity::plain(0.0))))
    }

    fn over(&mut self, root: &'f Node, range: &'f Range) -> Result<Value, Fault> {
        let (from, to, cases) = self.bounds(range)?;
        let mut fails = None;
        let mut failed = Vec::new();

        // Every case is checked, not only up to the first that fails: the grid marks each false one
        for k in from..=to {
            self.letters
                .push((&range.name, Value::Number(Quantity::plain(k as f64))));
            let value = self.node(root);
            self.letters.pop();

            match value? {
                Value::Test(test) if test.holds => {}
                Value::Test(_) => {
                    fails.get_or_insert(k);

                    if failed.len() < crate::value::MAX_FAILED {
                        failed.push(k);
                    }
                }
                _ => {
                    return Err(Fault::Refused(
                        "Only a test is checked over a range".to_owned(),
                    ));
                }
            }
        }

        Ok(Value::Test(Test {
            holds: fails.is_none(),
            over: Some(Over {
                name: range.name.clone(),
                cases,
                fails,
                from,
                failed,
            }),
        }))
    }

    // [a, b, c] and its unit: numbers in one unit, or tests
    fn list(&mut self, items: &'f [Node], unit: Option<&Held>) -> Result<Value, Fault> {
        let mut numbers = Vec::with_capacity(items.len());
        let mut tests = Vec::new();

        for item in items {
            match self.node(item)? {
                Value::Number(quantity) => {
                    let quantity = match unit {
                        Some(unit) if quantity.is_bare() => {
                            self.let_go(Quantity::of(quantity.value, unit))
                        }
                        Some(unit) => {
                            return Err(Fault::Refused(format!(
                                "{} after a list is the unit of its numbers alone",
                                unit.text()
                            )));
                        }
                        None => quantity,
                    };
                    numbers.push((quantity, item));
                }
                Value::Test(test) => tests.push(test),
                // [values(Line A), 12 s]: a list in a list is spread in it, a list being one column
                // (docs/specs/plots-and-algebra.md, item 23)
                Value::List(inner) => {
                    if let Some(unit) = unit {
                        return Err(Fault::Refused(format!(
                            "{} after a list is the unit of its numbers alone",
                            unit.text()
                        )));
                    }

                    for at in 0..inner.len() {
                        match inner.item(at) {
                            Value::Number(quantity) => numbers.push((quantity, item)),
                            Value::Test(test) => tests.push(test),
                            _ => {}
                        }
                    }
                }
                _ => return refused("A list holds numbers or tests, not functions"),
            }
        }

        if !tests.is_empty() && !numbers.is_empty() {
            return refused("A list holds numbers or tests, not both");
        }

        if !tests.is_empty() {
            let mut made = Made::new(tests.len());

            for one in tests {
                made.push(Value::Test(one))?;
            }

            return Ok(made.done());
        }

        let all = self.together(numbers, "put in one list", false)?;
        Ok(Value::List(list_of(&all)))
    }

    // [k^2, k = 1..10]: a formula calculated for each value of a letter
    fn build(&mut self, body: &'f Node, name: &'f str, over: &'f Node) -> Result<Value, Fault> {
        let list = match self.node(over)? {
            Value::List(list) => list,
            Value::Number(quantity) => list_of(&[quantity]),
            _ => return refused("A list is made over a range or a list: [k^2, k = 1..10]"),
        };
        let mut made = Made::new(list.len());

        for at in 0..list.len() {
            self.step(1)?;
            self.letters.push((name, list.item(at)));
            let value = self.node(body);
            self.letters.pop();
            made.push(value?)?;
        }

        Ok(made.done())
    }

    // 1..10, 0..1 step 0.1, 0 m..2 m step 50 cm
    fn span(
        &mut self,
        from_node: &'f Node,
        to_node: &'f Node,
        step_node: Option<&'f Node>,
    ) -> Result<Value, Fault> {
        let (from, to) = (self.number(from_node)?, self.number(to_node)?);
        let (from, to) = self.pair((from, from_node), (to, to_node), "put in one range", false)?;
        let step = match step_node {
            Some(node) => {
                let step = self.number(node)?;
                self.pair(
                    (from.clone(), from_node),
                    (step, node),
                    "put in one range",
                    true,
                )?
                .1
                .value
            }
            // One of the unit the range is written in: 0 mm..5 mm goes by millimetres
            None => {
                let one = if from.is_plain() {
                    1.0
                } else {
                    self.unit_beside(from_node, &from).factor
                };

                if to.value < from.value { -one } else { one }
            }
        };

        if step == 0.0 {
            return refused("A range's step is not 0");
        }

        let length = (to.value - from.value) / step;

        if length < -1e-9 {
            return refused("The step goes away from the range's end");
        }

        let count = (length + 1e-9 * length.abs().max(1.0)).floor() + 1.0;

        if count > MAX_LIST as f64 {
            return refused("A list has 100 000 values at most");
        }

        let count = count as usize;
        self.step(count as u64)?;
        let unit = Quantity {
            hint: from.hint.clone().or(to.hint.clone()),
            ..from.clone()
        };
        let values: Vec<f64> = (0..count)
            .map(|at| {
                let value = from.value + step * at as f64;
                // The last one is the end typed, not a hair away from it
                if at + 1 == count && (value - to.value).abs() <= 1e-9 * step.abs() {
                    to.value
                } else {
                    value
                }
            })
            .collect();

        Ok(Value::List(List {
            values: values.into(),
            dims: unit.dims,
            hint: unit.hint,
            loose: unit.loose,
            tests: false,
        }))
    }

    // Times[1], Times[-1], Times[2..4]: counted from 1, from the end below 0
    fn index(&mut self, base: &'f Node, at: &'f Node) -> Result<Value, Fault> {
        let Value::List(list) = self.node(base)? else {
            return refused("Only a list has values to take by their place: L[1]");
        };
        let count = list.len();
        let place = |value: Value| -> Result<usize, Fault> {
            let quantity = as_number(value)?;
            let whole = snapped(quantity.value);

            if !quantity.is_plain() || whole.fract() != 0.0 {
                return refused("A value's place is a whole number: L[1] is the first");
            }

            if whole == 0.0 {
                return refused("Values are counted from 1: the first is L[1], the last L[-1]");
            }

            let found = if whole > 0.0 {
                whole as usize - 1
            } else {
                count.wrapping_sub(whole.abs() as usize)
            };

            if whole.abs() > count as f64 || found >= count {
                return Err(Fault::Refused(format!(
                    "The list has {count} value{}: there is no value {}",
                    if count == 1 { "" } else { "s" },
                    figures(whole)
                )));
            }

            Ok(found)
        };

        match self.node(at)? {
            Value::List(places) => {
                let mut made = Made::new(places.len());

                for one in 0..places.len() {
                    self.step(1)?;
                    made.push(list.item(place(places.item(one))?))?;
                }

                Ok(made.done())
            }
            value => Ok(list.item(place(value)?)),
        }
    }

    // x -> x^2: a function, with the values of the lines its formula reads
    fn lambda(&mut self, letters: &'f [String], body: &'f Node) -> Result<Value, Fault> {
        let mut reads = Vec::new();

        for id in Formula::from(body.clone()).reads() {
            reads.push((id, (self.lines.value)(id)?));
        }

        Ok(Value::Function(Function {
            letters: letters.to_vec().into(),
            body: Arc::new(body.clone()),
            reads: reads.into(),
            order: 0,
        }))
    }

    // f(2), f(Times), f'(3)
    fn apply(&mut self, callee: &'f Node, args: &'f [Node]) -> Result<Value, Fault> {
        let Value::Function(function) = self.node(callee)? else {
            return refused("This is not a function: to multiply, write * (…)");
        };

        if args.len() != function.letters.len() {
            let count = function.letters.len();
            return Err(Fault::Refused(format!(
                "This function takes {count} value{}",
                if count == 1 { "" } else { "s" }
            )));
        }

        let mut values = Vec::with_capacity(args.len());

        for arg in args {
            values.push(self.node(arg)?);
        }

        let count = values.iter().find_map(|value| match value {
            Value::List(list) => Some(list.len()),
            _ => None,
        });
        let Some(count) = count else {
            return self.called(&function, values);
        };

        // Item by item, each list of the same length
        for (value, arg) in values.iter().zip(args) {
            if let Value::List(list) = value
                && list.len() != count
            {
                return Err(Fault::Lengths {
                    left: (None, count),
                    right: (line_of(arg), list.len()),
                });
            }
        }

        let mut made = Made::new(count);

        for at in 0..count {
            self.step(1)?;
            let items = values
                .iter()
                .map(|value| match value {
                    Value::List(list) => list.item(at),
                    value => value.clone(),
                })
                .collect();
            made.push(self.called(&function, items)?)?;
        }

        Ok(made.done())
    }

    // plot(sin(x), x = 0..6), with the steps of its own
    fn plot(&mut self, args: &'f [Node]) -> Result<Value, Fault> {
        let mut steps = PLOT_STEPS;
        let made = Run {
            lines: self.lines,
            loose: self.loose,
            steps: &mut steps,
            letters: self.letters.clone(),
            depth: self.depth,
        }
        .plotted(args);
        self.step((PLOT_STEPS - steps) / PLOT_SHARE)?;
        made
    }

    // Each function sampled over the range (plot.rs)
    fn plotted(&mut self, args: &'f [Node]) -> Result<Value, Fault> {
        let (curves, range) = match args {
            [curves @ .., Node::Span { from, to, .. }] => (curves, Some((&**from, &**to))),
            curves => (curves, None),
        };
        let (from, to) = match range {
            Some((from, to)) => {
                let ends = (self.number(from)?, self.number(to)?);
                self.pair((ends.0, from), (ends.1, to), "put in one range", false)?
            }
            None => (Quantity::plain(PLOT_RANGE.0), Quantity::plain(PLOT_RANGE.1)),
        };

        if from.value >= to.value {
            return refused("A plot's range goes from the smaller to the larger: x = 0..10");
        }

        // The range it was zoomed or panned to
        let own = (from.value, to.value);
        let moved = self.lines.view.x;
        let (from, to) = match moved {
            Some((left, right)) => (
                Quantity {
                    value: left,
                    ..from
                },
                Quantity { value: right, ..to },
            ),
            None => (from, to),
        };

        let mut functions = Vec::with_capacity(curves.len());
        let mut sources = Vec::with_capacity(curves.len());
        let mut marked = Vec::new();

        for curve in curves {
            if let Node::Ref(Ref::Local(word)) = curve
                && let Some(kind) = Marked::named(word)
            {
                marked.push(kind);
                continue;
            }

            sources.push(curve.clone());
            functions.push(match self.node(curve)? {
                Value::Function(function) if function.letters.len() == 1 => {
                    self.named(function, &from)
                }
                _ => return refused("A plot draws a function of one letter: plot(sin(x))"),
            });
        }

        if functions.is_empty() {
            return refused("A plot draws a function of one letter: plot(sin(x))");
        }

        if marked.contains(&Marked::Intersections) && functions.len() < 2 {
            return refused("Intersections are between two curves: plot(f, g, intersections)");
        }

        // The first values, which say the unit and the height of the view
        let mut unit: Option<Quantity> = None;
        let mut firsts: Vec<Samples> = Vec::with_capacity(functions.len());

        for function in &functions {
            let mut why = None;
            let mut samples = Samples::new();

            for x in plot::first_places(from.value, to.value) {
                let y = match self.sampled(function, &from, x) {
                    Ok(y) => {
                        let first = unit.get_or_insert_with(|| y.clone());
                        same_unit(first, &y, "drawn together")?;
                        Some(y.value)
                    }
                    Err(Fault::TooLong) => return Err(Fault::TooLong),
                    Err(fault) => {
                        why.get_or_insert(fault);
                        None
                    }
                };
                samples.push((x, y));
            }

            // Nowhere a value: why, as its formula alone would say it. Panned away from its curve, it is only empty
            if let Some(why) = why
                && moved.is_none()
                && samples.iter().all(|(_, y)| y.is_none())
            {
                return Err(why);
            }

            firsts.push(samples);
        }

        let Some(view) = self
            .lines
            .view
            .y
            .filter(|_| moved.is_some() || unit.is_some())
            .or_else(|| plot::height(&firsts))
        else {
            return refused("There is nothing to draw");
        };

        // Nothing of the curves in the view: their unit is that of the range they were written for
        if unit.is_none() {
            'found: for function in &functions {
                for x in plot::first_places(own.0, own.1) {
                    if let Ok(y) = self.sampled(function, &from, x) {
                        unit = Some(y);
                        break 'found;
                    }
                }
            }
        }

        let drawn: Vec<_> = functions
            .iter()
            .zip(&firsts)
            .map(|(function, first)| {
                plot::curve(first, view, &mut |x| {
                    self.sampled(function, &from, x).ok().map(|y| y.value)
                })
            })
            .collect();
        let marks = self.marks(&marked, &functions, &firsts, &from, view)?;
        let axis = |like: &Quantity, (from, to): (f64, f64)| {
            let widest = Quantity {
                value: from.abs().max(to.abs()),
                ..like.clone()
            };

            match widest.unit() {
                Some(unit) => Axis {
                    from: (from - unit.offset) / unit.factor,
                    to: (to - unit.offset) / unit.factor,
                    unit: unit.text(),
                },
                None => Axis {
                    from,
                    to,
                    unit: String::new(),
                },
            }
        };

        let letter = functions
            .iter()
            .zip(&sources)
            .find_map(|(_, source)| match source {
                Node::Lambda { letters, .. } => letters.first().cloned(),
                _ => None,
            })
            .unwrap_or_else(|| functions[0].letters[0].clone());
        let x = axis(&from, (from.value, to.value));
        let y = axis(&unit.unwrap_or_else(|| Quantity::plain(0.0)), view);
        // The marks in the axes' units
        let turned = |value: f64, axis: &Axis, (low, high): (f64, f64)| {
            axis.from + (value - low) / (high - low) * (axis.to - axis.from)
        };
        let marks: Vec<Mark> = marks
            .into_iter()
            .map(|mark| Mark {
                x: turned(mark.x, &x, (from.value, to.value)),
                y: turned(mark.y, &y, view),
                ..mark
            })
            .collect();

        Ok(Value::Plot(Plot {
            x,
            y,
            view: plot::View {
                x: (from.value, to.value),
                y: view,
            },
            curves: drawn.into(),
            sources: sources.into(),
            letter,
            marks: marks.into(),
        }))
    }

    // The places a plot is asked to mark, those in its view
    fn marks(
        &mut self,
        marked: &[Marked],
        functions: &[Function],
        firsts: &[Samples],
        from: &Quantity,
        (bottom, top): (f64, f64),
    ) -> Result<Vec<Mark>, Fault> {
        let mut marks: Vec<Mark> = Vec::new();
        let tall = top - bottom;

        for (at, (function, first)) in functions.iter().zip(firsts).enumerate() {
            let mut value = |x: f64| self.sampled(function, from, x).ok().map(|y| y.value);
            let mut add = |x: f64, y: f64| {
                marks.push(Mark {
                    x,
                    y,
                    curve: Some(at),
                });
            };

            if marked.contains(&Marked::Roots) {
                for x in plot::roots(first, &mut value, tall) {
                    add(x, 0.0);
                }
            }

            if marked.contains(&Marked::Extrema) {
                for (x, y) in plot::extrema(first, &mut value, tall) {
                    add(x, y);
                }
            }
        }

        if marked.contains(&Marked::Intersections) {
            for (at, (one, first)) in functions.iter().zip(firsts).enumerate() {
                for (other, second) in functions.iter().zip(firsts).skip(at + 1) {
                    let apart: Samples = first
                        .iter()
                        .zip(second)
                        .map(|(a, b)| (a.0, a.1.zip(b.1).map(|(a, b)| a - b)))
                        .collect();
                    let mut value = |x: f64| {
                        let a = self.sampled(one, from, x).ok()?;
                        let b = self.sampled(other, from, x).ok()?;
                        Some(a.value - b.value)
                    };

                    for x in plot::roots(&apart, &mut value, tall) {
                        let y = self.sampled(one, from, x)?.value;
                        marks.push(Mark { x, y, curve: None });
                    }
                }
            }
        }

        // The steps spent, some may have been left out
        self.step(1)?;
        marks.retain(|mark| (bottom..=top).contains(&mark.y));
        Ok(marks)
    }

    // The function a plot draws: plot(f, x = 0..5) names it, its letter unread
    fn named(&mut self, function: Function, at: &Quantity) -> Function {
        match self.called(&function, vec![Value::Number(at.clone())]) {
            Ok(Value::Function(named)) if named.letters.len() == 1 => named,
            _ => function,
        }
    }

    // A function's value at a place of a plot's range
    fn sampled(&mut self, function: &Function, like: &Quantity, x: f64) -> Result<Quantity, Fault> {
        self.step(1)?;
        let x = Quantity {
            value: x,
            ..like.clone()
        };
        finite(as_number(self.called(function, vec![Value::Number(x)])?)?)
    }

    // A function calculated at its letters' values, or its derivative there
    fn called(&mut self, function: &Function, values: Vec<Value>) -> Result<Value, Fault> {
        if self.depth >= MAX_DEPTH {
            return Err(Fault::TooLong);
        }

        if function.order > 0 {
            let x = match values.into_iter().next() {
                Some(value) => as_number(value)?,
                None => return refused("A derivative is taken at a value: f'(2)"),
            };
            return self.derived(function, x, function.order).map(Value::Number);
        }

        let reads = Arc::clone(&function.reads);
        let read = move |id: i64| -> Result<Value, Fault> {
            reads
                .iter()
                .find(|(own, _)| *own == id)
                .map(|(_, value)| value.clone())
                .ok_or(Fault::Waits(id))
        };
        let lines = Lines {
            value: &read,
            unit: &|_| None,
            view: plot::Kept::default(),
        };
        let mut run = Run {
            lines: &lines,
            loose: self.loose,
            steps: &mut *self.steps,
            letters: function
                .letters
                .iter()
                .map(String::as_str)
                .zip(values)
                .collect(),
            depth: self.depth + 1,
        };

        run.node(&function.body)
    }

    // A function derived `order` times at x, by central differences: numbers until the exact maths
    fn derived(&mut self, function: &Function, x: Quantity, order: u8) -> Result<Quantity, Fault> {
        if order == 0 {
            let plain = Function {
                order: 0,
                ..function.clone()
            };
            return as_number(self.called(&plain, vec![Value::Number(x)])?);
        }

        let size = x.value.abs();
        let scale = if x.is_plain() {
            size.max(1.0)
        } else if size > 0.0 {
            size
        } else {
            1.0
        };
        let h = scale * if order == 1 { 6e-6 } else { 1e-4 };
        let up = self.derived(
            function,
            Quantity {
                value: x.value + h,
                ..x.clone()
            },
            order - 1,
        )?;
        let down = self.derived(
            function,
            Quantity {
                value: x.value - h,
                ..x.clone()
            },
            order - 1,
        )?;
        same_unit(&up, &down, "subtracted")?;
        let rise = apart(Quantity {
            value: up.value - down.value,
            loose: up.loose || down.loose,
            ..up
        });
        let run = apart(Quantity {
            value: 2.0 * h,
            ..x
        });

        times(rise, run, Op::Div)
    }
}

// A function of one number, as sin or round: `digits` the figures round keeps
fn one(func: Func, quantity: Quantity, digits: f64) -> Result<Value, Fault> {
    let x = quantity.value;
    // sin(5 m): the number is taken, and no unit is left to follow
    let followed = quantity.is_plain() && !quantity.loose;

    match func {
        Func::Abs => number(Quantity {
            value: x.abs(),
            ..quantity
        }),
        Func::Round | Func::Floor | Func::Ceil => {
            // Rounded in the unit it is shown in: round(2.4 mm) is 2 mm, not 0 m
            let unit = quantity.unit();
            let (factor, offset) = unit
                .as_ref()
                .map_or((1.0, 0.0), |unit: &Unit| (unit.factor, unit.offset));

            if digits.fract() != 0.0 || digits.abs() > 15.0 {
                return refused("The figures kept are a whole number from -15 to 15");
            }

            let scale = 10f64.powi(digits.abs() as i32);
            let scaled = |x: f64| if digits < 0.0 { x / scale } else { x * scale };
            let shown = snapped(scaled((x - offset) / factor));
            let rounded = match func {
                Func::Round => shown.round(),
                Func::Floor => shown.floor(),
                _ => shown.ceil(),
            };
            let rounded = if digits < 0.0 {
                rounded * scale
            } else {
                rounded / scale
            };

            number(Quantity {
                value: rounded * factor + offset,
                ..quantity
            })
        }
        Func::Sign => number(worth(
            if x == 0.0 { 0.0 } else { x.signum() },
            !quantity.loose,
        )),
        Func::Fact => {
            let n = snapped(x);

            // 171! is past the largest number
            if n.fract() != 0.0 || !(0.0..=170.0).contains(&n) {
                return refused("n! takes a whole number from 0 to 170");
            }

            number(worth(
                (2..=n as u32).map(f64::from).product::<f64>(),
                followed,
            ))
        }
        Func::Sqrt => {
            if x < 0.0 {
                return refused("A negative number has no square root");
            }

            if quantity.loose || quantity.dims.iter().any(|half| half % 2 != 0) {
                return number(Quantity::loose(x.sqrt()));
            }

            number(Quantity {
                value: x.sqrt(),
                dims: quantity.dims.map(|half| half / 2),
                hint: quantity
                    .hint
                    .as_ref()
                    .filter(|_| !quantity.is_plain())
                    .and_then(|hint| hint.power(1))
                    .map(Into::into),
                loose: false,
            })
        }
        _ => {
            let value = match func {
                Func::Sin => x.sin(),
                Func::Cos => x.cos(),
                Func::Tan => x.tan(),
                Func::Asin | Func::Acos if x.abs() > 1.0 + 1e-12 => {
                    return Err(Fault::Refused(format!(
                        "{} takes a number from -1 to 1",
                        func.name()
                    )));
                }
                Func::Asin => x.clamp(-1.0, 1.0).asin(),
                Func::Acos => x.clamp(-1.0, 1.0).acos(),
                Func::Atan => x.atan(),
                Func::Ln | Func::Log if x <= 0.0 => {
                    return Err(Fault::Refused(format!(
                        "{} takes a number above 0",
                        func.name()
                    )));
                }
                Func::Ln => x.ln(),
                Func::Log => x.log10(),
                _ => x.exp(),
            };

            number(worth(value, followed))
        }
    }
}

// A quantity raised to a power, its unit in whole halves
fn power(base: Quantity, exponent: Quantity) -> Result<Value, Fault> {
    let power = exponent.value;

    if base.value == 0.0 && power < 0.0 {
        return Err(Fault::DividesByZero);
    }

    let value = base.value.powf(power);

    if value.is_nan() {
        return Err(Fault::Refused(format!(
            "A negative number has no power {}",
            figures(power)
        )));
    }

    // An exponent with a unit, or a unit let go before: nothing left to follow
    if base.loose || exponent.loose || !exponent.is_plain() {
        return number(Quantity::loose(value));
    }

    if base.is_plain() {
        return number(Quantity::plain(value));
    }

    // A unit is raised in whole halves: m^2, m^0.5. Past them, as the 2/3 of Manning's, it is let go
    let halves = power * 2.0;

    if (halves - halves.round()).abs() > 1e-9 || halves.abs() > f64::from(MAX_HALVES) {
        return number(Quantity::loose(value));
    }

    let halves = halves.round() as i32;
    let mut dims = PLAIN;

    for (own, base) in dims.iter_mut().zip(base.dims) {
        let quarters = i32::from(base) * halves;

        match i8::try_from(quarters / 2) {
            Ok(half) if quarters % 2 == 0 && i32::from(half).abs() <= MAX_HALVES => *own = half,
            _ => return number(Quantity::loose(value)),
        }
    }

    number(Quantity {
        value,
        dims,
        hint: base
            .hint
            .as_ref()
            .and_then(|hint| hint.power(halves))
            .map(Into::into),
        loose: false,
    })
}

// One quantity by the other, or divided by it, with the unit that reads best
fn times(a: Quantity, b: Quantity, op: Op) -> Result<Quantity, Fault> {
    let sign = if op == Op::Mul { 1 } else { -1 };

    if op == Op::Div && b.value == 0.0 {
        return Err(Fault::DividesByZero);
    }

    // Nothing for half a second is nothing, not 0 s
    if a.is_nothing() || b.is_nothing() {
        return finite(Quantity::nothing());
    }

    let value = if op == Op::Mul {
        a.value * b.value
    } else {
        a.value / b.value
    };

    if a.loose || b.loose {
        return finite(Quantity::loose(value));
    }

    let hint = if bare(&b) {
        a.hint.clone()
    } else if bare(&a) && op == Op::Mul {
        b.hint.clone()
    } else {
        match (&a.hint, &b.hint) {
            (Some(left), Some(right)) => left.product(right, sign).map(Into::into),
            _ => None,
        }
    };

    finite(Quantity {
        value,
        dims: dims_of(&a.dims, &b.dims, sign)?,
        hint,
        loose: false,
    })
}

// The error when two quantities do not have the same unit
fn same_unit(a: &Quantity, b: &Quantity, verb: &'static str) -> Result<(), Fault> {
    if a.dims == b.dims || a.is_nothing() || b.is_nothing() {
        return Ok(());
    }

    Err(Fault::Units {
        left: a.unit_words(),
        right: b.unit_words(),
        verb,
    })
}

/// is_prime
///
/// Args:    n: a whole number
/// Returns: whether it is prime; Miller and Rabin's test with the bases that make it exact below 2^64
pub fn is_prime(n: u64) -> bool {
    const BASES: [u64; 12] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];

    if n < 2 {
        return false;
    }

    for base in BASES {
        if n.is_multiple_of(base) {
            return n == base;
        }
    }

    let times = |a: u64, b: u64| ((u128::from(a) * u128::from(b)) % u128::from(n)) as u64;
    let power = |mut base: u64, mut exponent: u64| {
        let mut result = 1;

        while exponent > 0 {
            if exponent & 1 == 1 {
                result = times(result, base);
            }

            base = times(base, base);
            exponent >>= 1;
        }

        result
    };
    let odd = (n - 1) >> (n - 1).trailing_zeros();
    let twos = (n - 1).trailing_zeros();

    BASES.iter().all(|&base| {
        let mut x = power(base, odd);

        if x == 1 || x == n - 1 {
            return true;
        }

        for _ in 1..twos {
            x = times(x, x);

            if x == n - 1 {
                return true;
            }
        }

        false
    })
}
