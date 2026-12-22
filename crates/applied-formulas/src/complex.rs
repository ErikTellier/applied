// Complex numbers calculated as a formula goes (docs/specs/plots-and-algebra.md, item 33): what an operation or a
// function gives when one of its values is complex, or when it has no real result, as sqrt(-4). What they are exactly
// is found after, by the algebra (exact/complex.rs), and checked against these. A complex number has no unit.

use std::sync::Arc;

use crate::eval::not_a_number;
use crate::exact::complex::C;
use crate::exact::tree::Ex;
use crate::fault::Fault;
use crate::parse::{Cmp, Func, Op};
use crate::value::{EQUAL, Quantity, Value, figures};

/// Complex
///
/// Usage:  a number that is not real, and what it is exactly, set on a line's value alone, as a quantity's is. `meant`,
///         set there too, says that its line, or one it reads, has i written: it is no root without a real value, which
///         iferror takes for an error as it did before there were complex numbers.
#[derive(Debug, Clone, PartialEq)]
pub struct Complex {
    pub value: C,
    pub known: Option<Arc<Ex>>,
    pub meant: bool,
}

/// What is said where only a real number is taken: a list, a range, a unit, a rounding.
pub(crate) const REAL: &str =
    "This takes a real number, and this one is complex: take its re, im or abs";
const NO_UNIT: &str =
    "A complex number has no unit here: divide by the unit first, or name a line i";

/// Keeps
///
/// Usage:  where a formula must stay with real numbers. `Any` nowhere; `Roots` in a plot, which leaves a gap where a
///         root is of a number below zero; `Real` in iferror, whose other value takes the place of such a root, and not
///         of a number written with i.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Keeps {
    Any,
    Roots,
    Real,
}

impl Complex {
    /// It with four figures a part, "1.5 - 2i".
    pub fn text(&self) -> String {
        let C(re, im) = self.value;
        let size = figures(im.abs());
        let of = if size == "1" {
            "i".to_owned()
        } else {
            format!("{size}i")
        };

        match (re == 0.0, im < 0.0) {
            (true, false) => of,
            (true, true) => format!("-{of}"),
            (false, false) => format!("{} + {of}", figures(re)),
            (false, true) => format!("{} - {of}", figures(re)),
        }
    }
}

/// Whether i is written in what a value was calculated from: a complex number's line, or a function's formula.
pub(crate) fn is_meant(value: &Value) -> bool {
    match value {
        Value::Complex(own) => own.meant,
        Value::Function(own) => {
            own.body.writes_i() || own.reads.iter().any(|(_, value)| is_meant(value))
        }
        _ => false,
    }
}

/// A result as a value: a real one is a number.
pub(crate) fn value(of: C) -> Result<Value, Fault> {
    if of.0.is_nan() || of.1.is_nan() {
        return Err(Fault::Refused("This has no result".to_owned()));
    }

    if !of.is_finite() {
        return Err(Fault::TooLarge);
    }

    let of = of.neat();
    Ok(if of.1 == 0.0 {
        Value::Number(Quantity::plain(of.0))
    } else {
        Value::Complex(Box::new(Complex {
            value: of,
            known: None,
            meant: false,
        }))
    })
}

// A value as a complex number: None when it is no number, or has a unit
fn taken(value: &Value) -> Option<Result<C, Fault>> {
    match value {
        Value::Complex(own) => Some(Ok(own.value)),
        Value::Number(own) if own.is_plain() && !own.loose => Some(Ok(C(own.value, 0.0))),
        Value::Number(_) => Some(Err(Fault::Refused(NO_UNIT.to_owned()))),
        _ => None,
    }
}

/// two
///
/// Args:    op: an operation; a, b: its values, not lists; keeps: whether a root below zero stays refused
/// Returns: what it gives when one of them is complex, or the result is; None when it is one of real numbers
pub(crate) fn two(op: Op, a: &Value, b: &Value, keeps: Keeps) -> Option<Result<Value, Fault>> {
    match (a, b) {
        (Value::Complex(_), _) | (_, Value::Complex(_)) => {}
        // (-8)^(1/3), of numbers alone
        (Value::Number(base), Value::Number(power))
            if op == Op::Pow
                && keeps == Keeps::Any
                && base.value < 0.0
                && power.value.fract() != 0.0
                && [base, power].iter().all(|own| own.is_plain() && !own.loose) => {}
        _ => return None,
    }

    if matches!(op, Op::And | Op::Or) {
        return None;
    }

    // Pairs, a plot, a test: what is no number is told of them, and not of the complex one
    if let Some(other) = [a, b].into_iter().find(|own| taken(own).is_none()) {
        return Some(Err(not_a_number(other)));
    }

    let (a, b) = match (taken(a)?, taken(b)?) {
        (Ok(a), Ok(b)) => (a, b),
        (Err(fault), _) | (_, Err(fault)) => return Some(Err(fault)),
    };
    let zero = C(0.0, 0.0);
    Some(match op {
        Op::Add => value(a.plus(b)),
        Op::Sub => value(a.minus(b)),
        Op::Mul => value(a.by(b)),
        Op::Div if b == zero => Err(Fault::DividesByZero),
        Op::Div => value(a.over(b)),
        Op::Pow => value(a.pow(b)),
        Op::Cmp(cmp @ (Cmp::Eq | Cmp::Ne)) => {
            let same = a.minus(b).size() <= EQUAL * a.size().max(b.size()).max(1.0);
            Ok(Value::Test(crate::value::Test {
                holds: same == (cmp == Cmp::Eq),
                over: None,
            }))
        }
        Op::Cmp(_) => Err(Fault::Refused(
            "Complex numbers have no order: compare their abs".to_owned(),
        )),
        Op::And | Op::Or => return None,
    })
}

/// one
///
/// Args:    func: a function of one value; of: that value, no list; keeps: as for `two`
/// Returns: what it gives when it is about complex numbers; None when it is one of real numbers
pub(crate) fn one(func: Func, of: &Value, keeps: Keeps) -> Option<Result<Value, Fault>> {
    // The parts of a real number are known without any other, whatever its unit
    if let Value::Number(own) = of {
        let below = own.value < 0.0;
        let plain = own.is_plain() && !own.loose;

        match func {
            Func::Re | Func::Conj => return Some(Ok(of.clone())),
            Func::Im => {
                return Some(Ok(Value::Number(Quantity {
                    value: 0.0,
                    ..own.clone()
                })));
            }
            Func::Arg => {}
            Func::Sqrt | Func::Ln | Func::Log if below && plain && keeps == Keeps::Any => {}
            _ => return None,
        }
    }

    let own = match of {
        Value::Number(own) => C(own.value, 0.0),
        Value::Complex(own) => own.value,
        _ => return None,
    };
    let real = |value: f64| Ok(Value::Number(Quantity::plain(value)));
    Some(match func {
        Func::Re => real(own.0),
        Func::Im => real(own.1),
        Func::Abs => real(own.size()),
        Func::Arg if own.size() == 0.0 => Err(Fault::Refused(
            "0 has no angle: arg takes another number".to_owned(),
        )),
        Func::Arg => real(own.angle()),
        Func::Conj => value(C(own.0, -own.1)),
        Func::Sqrt => value(own.sqrt()),
        Func::Exp => value(own.exp()),
        Func::Ln => value(own.ln()),
        Func::Log => value(own.ln().over(C(std::f64::consts::LN_10, 0.0))),
        Func::Sin => value(own.sin()),
        Func::Cos => value(own.cos()),
        Func::Tan => value(own.tan()),
        Func::Fact => Err(Fault::Refused(REAL.to_owned())),
        _ => Err(Fault::Refused(format!(
            "{} takes a real number, and this one is complex",
            func.name()
        ))),
    })
}
