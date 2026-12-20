// A formula calculated (docs/specs/formulas.md, items 6 to 17): the operations with their units, the
// functions, the comparisons within a billionth, the ranges, and the errors in words. Every part
// calculated spends a step of a budget, so that no formula runs for long.

use crate::fault::{Fault, MAX_STEPS};
use crate::parse::{Cmp, Const, Formula, Func, Node, Op, Range, Ref};
use crate::unit::{Dims, Held, MAX_HALVES, PLAIN, Unit, natural};
use crate::value::{MAX_WHOLE, Over, Quantity, Test, Value, equal, figures, snapped};

/// What isprime costs, in steps.
const PRIME_STEPS: u64 = 64;

/// Lines
///
/// Usage:  what a formula reads: `value` a line's by its id, or why there is none; `unit` the one it is
///         shown in, when it was typed or chosen, which a number alone beside it takes.
pub struct Lines<'a> {
    pub value: &'a dyn Fn(i64) -> Result<Value, Fault>,
    pub unit: &'a dyn Fn(i64) -> Option<Held>,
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
    /// The ranges' letters around the part calculated, with their values.
    letters: Vec<(&'f str, f64)>,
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
                let mut quantity = self.number(inner)?;
                quantity.value = -quantity.value;

                // Minus 20 °C is no temperature: it is a difference, in kelvins
                if quantity.hint.as_ref().is_some_and(|hint| hint.has_offset()) {
                    quantity.hint = None;
                }

                Ok(Value::Number(quantity))
            }
            Node::Not(inner) => Ok(test(!self.test(inner)?)),
            Node::Binary(op, left, right) => self.binary(*op, left, right),
            Node::Call(func, args) => self.call(*func, args),
            Node::Sum { body, range } => self.sum(body, range),
        }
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
        mut values: Vec<(Quantity, &'f Node)>,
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
        a: (Quantity, &'f Node),
        b: (Quantity, &'f Node),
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
        match self.node(node)? {
            Value::Number(quantity) => Ok(quantity),
            Value::Test(_) => Err(Fault::Refused(
                "True or false is not a number: a test cannot be calculated with".to_owned(),
            )),
        }
    }

    fn test(&mut self, node: &'f Node) -> Result<bool, Fault> {
        match self.node(node)? {
            Value::Test(test) => Ok(test.holds),
            Value::Number(_) => Err(Fault::Refused(
                "A number is not true or false: compare it, with < or =".to_owned(),
            )),
        }
    }

    fn reference(&mut self, reference: &Ref) -> Result<Value, Fault> {
        match reference {
            Ref::Id(id) => Ok(match (self.lines.value)(*id)? {
                Value::Number(quantity) => Value::Number(self.let_go(quantity)),
                test => test,
            }),
            Ref::Group(_) => Err(Fault::Refused(
                "Several values at once go in a function, as sum( or max(".to_owned(),
            )),
            Ref::Local(name) => self
                .letters
                .iter()
                .rev()
                .find(|(letter, _)| letter == name)
                .map(|(_, value)| Value::Number(Quantity::plain(*value)))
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
        match op {
            Op::And => Ok(test(self.test(left)? && self.test(right)?)),
            Op::Or => Ok(test(self.test(left)? || self.test(right)?)),
            Op::Cmp(cmp) => self.compare(cmp, left, right),
            Op::Add | Op::Sub => {
                let (a, b) = (self.number(left)?, self.number(right)?);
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
            Op::Mul | Op::Div => {
                let (a, b) = (self.number(left)?, self.number(right)?);
                times(a, b, op).map(Value::Number)
            }
            Op::Pow => self.power(left, right),
        }
    }

    fn compare(&mut self, cmp: Cmp, left: &'f Node, right: &'f Node) -> Result<Value, Fault> {
        match (self.node(left)?, self.node(right)?) {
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
            _ => Err(Fault::Refused(
                "A test and a number cannot be compared".to_owned(),
            )),
        }
    }

    fn power(&mut self, left: &'f Node, right: &'f Node) -> Result<Value, Fault> {
        let (base, exponent) = (self.number(left)?, self.number(right)?);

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

    fn call(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        match func {
            Func::If => {
                return if self.test(&args[0])? {
                    self.node(&args[1])
                } else {
                    self.node(&args[2])
                };
            }
            Func::IsPrime => {
                self.step(PRIME_STEPS)?;
                let value = snapped(self.number(&args[0])?.value);

                if value.fract() != 0.0 || !(0.0..=MAX_WHOLE).contains(&value) {
                    return Err(Fault::Refused(
                        "isprime takes a whole number from 0 to 2^53".to_owned(),
                    ));
                }

                return Ok(test(is_prime(value as u64)));
            }
            Func::Min | Func::Max => {
                let mut values = self.values(args, "compared", false)?.into_iter();
                let Some(mut best) = values.next() else {
                    return Err(Fault::Refused("There is nothing to calculate".to_owned()));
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
                let (a, b) = (self.number(&args[0])?, self.number(&args[1])?);
                let (a, b) = self.pair(
                    (a, &args[0]),
                    (b, &args[1]),
                    "divided one by the other",
                    false,
                )?;

                if b.value == 0.0 {
                    return Err(Fault::DividesByZero);
                }

                return number(Quantity {
                    value: a.value - b.value * snapped(a.value / b.value).floor(),
                    ..a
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
            Func::Sum | Func::Average | Func::Median | Func::Count | Func::Product => {
                return self.list(func, args);
            }
            _ => {}
        }

        let quantity = self.number(&args[0])?;
        let x = quantity.value;
        // sin(5 m): the number is taken, and no unit is left to follow
        let followed = quantity.is_plain() && !quantity.loose;
        let refuse = |why: &str| Err(Fault::Refused(why.to_owned()));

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
                // round(2.345, 2): as many figures kept after the point, or before it when below 0
                let digits = match args.get(1) {
                    Some(digits) => snapped(self.number(digits)?.value),
                    None => 0.0,
                };

                if digits.fract() != 0.0 || digits.abs() > 15.0 {
                    return refuse("The figures kept are a whole number from -15 to 15");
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
                    return refuse("n! takes a whole number from 0 to 170");
                }

                number(worth(
                    (2..=n as u32).map(f64::from).product::<f64>(),
                    followed,
                ))
            }
            Func::Sqrt => {
                if x < 0.0 {
                    return refuse("A negative number has no square root");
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

    // The values of a function, in one unit
    fn values(
        &mut self,
        args: &'f [Node],
        verb: &'static str,
        apart: bool,
    ) -> Result<Vec<Quantity>, Fault> {
        let mut values = Vec::with_capacity(args.len());

        for arg in args {
            values.push((self.number(arg)?, arg));
        }

        self.together(values, verb, apart)
    }

    // The functions of a list of values
    fn list(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        match func {
            Func::Count => {
                for arg in args {
                    self.number(arg)?;
                }

                number(Quantity::plain(args.len() as f64))
            }
            Func::Product => {
                let mut product = Quantity::plain(1.0);

                for arg in args {
                    product = times(product, self.number(arg)?, Op::Mul)?;
                }

                number(product)
            }
            _ => {
                let all = self.values(args, "added", func == Func::Sum)?;
                // In the unit of the first that says one
                let Some(leads) = all
                    .iter()
                    .find(|one| one.hint.is_some())
                    .or_else(|| all.iter().find(|one| !one.is_plain()))
                    .or(all.first())
                    .cloned()
                else {
                    return Err(Fault::Refused("There is nothing to calculate".to_owned()));
                };

                let value = if func == Func::Median {
                    let mut sorted: Vec<f64> = all.iter().map(|one| one.value).collect();
                    sorted.sort_by(f64::total_cmp);
                    let middle = sorted.len() / 2;

                    if sorted.len().is_multiple_of(2) {
                        f64::midpoint(sorted[middle - 1], sorted[middle])
                    } else {
                        sorted[middle]
                    }
                } else {
                    let total: f64 = all.iter().map(|one| one.value).sum();
                    if func == Func::Sum {
                        total
                    } else {
                        total / all.len() as f64
                    }
                };

                number(Quantity { value, ..leads })
            }
        }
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
            self.letters.push((&range.name, k as f64));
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
            self.letters.push((&range.name, k as f64));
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
                Value::Number(_) => {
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
