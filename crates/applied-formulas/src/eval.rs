// A formula calculated (docs/specs/formulas.md, items 6 to 17): the operations with their units, the
// functions, the comparisons within a billionth, the ranges, and the errors in words. Every part
// calculated spends a step of a budget, so that no formula runs for long.

use crate::fault::{Fault, MAX_STEPS};
use crate::parse::{Cmp, Const, Formula, Func, Node, Op, Range, Ref};
use crate::unit::{Dims, MAX_HALVES, PLAIN, Unit};
use crate::value::{MAX_WHOLE, Over, Quantity, Test, Value, equal, figures, snapped};

/// What isprime costs, in steps.
const PRIME_STEPS: u64 = 64;

/// evaluate
///
/// Args:    formula: settled, its lines by their ids; read: a line's value by its id, or why there is
///          none; steps: the steps it may spend, less those it spent when it returns
/// Returns: its value
pub fn evaluate(
    formula: &Formula,
    read: &dyn Fn(i64) -> Result<Value, Fault>,
    steps: &mut u64,
) -> Result<Value, Fault> {
    let mut run = Run {
        read,
        steps,
        letters: Vec::new(),
    };

    match &formula.over {
        None => run.node(&formula.root),
        Some(range) => run.over(&formula.root, range),
    }
}

struct Run<'a, 'f> {
    read: &'a dyn Fn(i64) -> Result<Value, Fault>,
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

// Whether a quantity has no unit, nor one shown: 3, not 90°
fn bare(quantity: &Quantity) -> bool {
    quantity.is_plain() && quantity.hint.is_none()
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

                Ok(Value::Number(match unit {
                    Some(unit) => Quantity::of(value, unit),
                    None => Quantity::plain(value),
                }))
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

    // A plain number, or the error that says what the function takes
    fn plain(&mut self, node: &'f Node, func: Func) -> Result<f64, Fault> {
        let quantity = self.number(node)?;
        self.plain_value(&quantity, func)
    }

    fn reference(&mut self, reference: &Ref) -> Result<Value, Fault> {
        match reference {
            Ref::Id(id) => (self.read)(*id),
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
            Ref::Const(Const::G) => Ok(Value::Number(Quantity {
                value: 9.806_65,
                dims: [2, 0, -4, 0, 0, 0, 0, 0, 0, 0],
                hint: None,
            })),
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

                same_unit(&a, &b, verb)?;
                let value = if op == Op::Add {
                    a.value + b.value
                } else {
                    a.value - b.value
                };

                number(Quantity {
                    value,
                    dims: a.dims,
                    hint: a.hint.or(b.hint),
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
                same_unit(&a, &b, "compared")?;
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

        if !exponent.is_plain() {
            return Err(Fault::Refused(format!(
                "An exponent is a plain number, not {}",
                exponent.unit_words()
            )));
        }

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

        if base.is_plain() {
            return number(Quantity::plain(value));
        }

        // A unit is raised in whole halves: m^2, m^0.5, never m^0.3
        let cannot = || {
            Fault::Refused(format!(
                "{} cannot be raised to {}",
                base.unit_words(),
                figures(power)
            ))
        };
        let halves = power * 2.0;

        if (halves - halves.round()).abs() > 1e-9 || halves.abs() > f64::from(MAX_HALVES) {
            return Err(cannot());
        }

        let halves = halves.round() as i32;
        let mut dims = PLAIN;

        for (own, base) in dims.iter_mut().zip(base.dims) {
            let quarters = i32::from(base) * halves;

            if quarters % 2 != 0 || (quarters / 2).abs() > MAX_HALVES {
                return Err(cannot());
            }

            *own = i8::try_from(quarters / 2).map_err(|_| cannot())?;
        }

        number(Quantity {
            value,
            dims,
            hint: base
                .hint
                .as_ref()
                .and_then(|hint| hint.power(halves))
                .map(Into::into),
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
                let value = snapped(self.plain(&args[0], func)?);

                if value.fract() != 0.0 || !(0.0..=MAX_WHOLE).contains(&value) {
                    return Err(Fault::Refused(
                        "isprime takes a whole number from 0 to 2^53".to_owned(),
                    ));
                }

                return Ok(test(is_prime(value as u64)));
            }
            Func::Min | Func::Max => {
                let mut best = self.number(&args[0])?;

                for arg in &args[1..] {
                    let other = self.number(arg)?;
                    same_unit(&best, &other, "compared")?;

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
                same_unit(&a, &b, "divided one by the other")?;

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
                    Some(digits) => snapped(self.plain(digits, func)?),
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
            Func::Sign => number(Quantity::plain(if x == 0.0 { 0.0 } else { x.signum() })),
            Func::Fact => {
                let n = snapped(self.plain_value(&quantity, func)?);

                // 171! is past the largest number
                if n.fract() != 0.0 || !(0.0..=170.0).contains(&n) {
                    return refuse("n! takes a whole number from 0 to 170");
                }

                number(Quantity::plain(
                    (2..=n as u32).map(f64::from).product::<f64>(),
                ))
            }
            Func::Sqrt => {
                if x < 0.0 {
                    return refuse("A negative number has no square root");
                }

                if quantity.dims.iter().any(|half| half % 2 != 0) {
                    return Err(Fault::Refused(format!(
                        "{} has no square root",
                        quantity.unit_words()
                    )));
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
                })
            }
            _ => {
                let x = self.plain_value(&quantity, func)?;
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

                number(Quantity::plain(value))
            }
        }
    }

    // The functions of a list of values
    fn list(&mut self, func: Func, args: &'f [Node]) -> Result<Value, Fault> {
        let mut values = Vec::with_capacity(args.len());

        for arg in args {
            values.push(self.number(arg)?);
        }

        let mut values = values.into_iter();
        let count = args.len() as f64;
        let Some(first) = values.next() else {
            return Err(Fault::Refused("There is nothing to calculate".to_owned()));
        };

        match func {
            Func::Count => number(Quantity::plain(count)),
            Func::Product => values
                .try_fold(first, |product, value| times(product, value, Op::Mul))
                .map(Value::Number),
            _ => {
                // In one unit, the first that says one
                let mut all = vec![first];

                for value in values {
                    same_unit(&all[0], &value, "added")?;

                    if all[0].is_nothing() || all[0].hint.is_none() {
                        all.insert(0, value);
                    } else {
                        all.push(value);
                    }
                }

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
                        total / count
                    }
                };

                number(Quantity {
                    value,
                    ..all.swap_remove(0)
                })
            }
        }
    }

    fn plain_value(&self, quantity: &Quantity, func: Func) -> Result<f64, Fault> {
        if quantity.is_plain() {
            return Ok(quantity.value);
        }

        let takes = match func {
            Func::Sin | Func::Cos | Func::Tan => "an angle or a plain number",
            _ => "a plain number",
        };
        Err(Fault::Refused(format!(
            "{} takes {takes}, not {}",
            func.name(),
            quantity.unit_words()
        )))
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
                    same_unit(&total, &value, "added")?;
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
        value: if op == Op::Mul {
            a.value * b.value
        } else {
            a.value / b.value
        },
        dims: dims_of(&a.dims, &b.dims, sign)?,
        hint,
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
