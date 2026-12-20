// What a line is worth, a quantity (a number with its unit) or a test, and how each is written
// (docs/specs/formulas.md, items 7, 10, 12 and 16). A number keeps four figures, and all those before its
// point: 1.592 kHz, but 16 275 stays 16 275.

use std::sync::Arc;

use crate::fault::Fault;
use crate::unit::{Dims, Held, PLAIN, Unit, natural};

/// How close two numbers are when they are equal: a billionth.
pub const EQUAL: f64 = 1e-9;
/// Whole numbers are exact up to 2^53.
pub const MAX_WHOLE: f64 = 9_007_199_254_740_992.0;

/// Quantity
///
/// Usage:  a number in the bases (metres, kilograms, seconds…), its exponents, and the unit it is best
///         written in when what was typed says one: three times 180 /min is 540 /min, not 9 Hz.
#[derive(Debug, Clone, PartialEq)]
pub struct Quantity {
    pub value: f64,
    pub dims: Dims,
    pub hint: Option<Held>,
    /// A number whose unit could not be followed, or that is calculated without any: worth what it is in
    /// the bases, the SI's, it goes with whatever it meets (formulas-for-people.md, item 28).
    pub loose: bool,
}

/// Over
///
/// Usage:  a test made over a range: its letter, how many cases it has, the first that fails, the
/// range's first value, and the cases that fail (MAX_FAILED at most, the first ones), for the grid
/// that shows them (docs/specs/variables-pages.md, item 9).
#[derive(Debug, Clone, PartialEq)]
pub struct Over {
    pub name: String,
    pub cases: i64,
    pub fails: Option<i64>,
    pub from: i64,
    pub failed: Vec<i64>,
}

/// The most failing cases a test over a range keeps.
pub const MAX_FAILED: usize = 1_000;

/// Test
///
/// Usage:  a formula that ends in true or false.
#[derive(Debug, Clone, PartialEq)]
pub struct Test {
    pub holds: bool,
    pub over: Option<Over>,
}

/// What a line is worth.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Number(Quantity),
    Test(Test),
}

/// Shown
///
/// Usage:  a value as it is written: its number (or a test's words) and its unit, "" for none.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shown {
    pub number: String,
    pub unit: String,
}

impl Shown {
    /// The two together: "1.592 kHz", "540 /min", "25".
    pub fn text(&self) -> String {
        if self.unit.is_empty() {
            self.number.clone()
        } else {
            format!("{} {}", self.number, self.unit)
        }
    }
}

impl Quantity {
    /// A number without a unit.
    pub fn plain(value: f64) -> Quantity {
        Quantity {
            value,
            dims: PLAIN,
            hint: None,
            loose: false,
        }
    }

    /// A number in the bases whose unit is let go.
    pub fn loose(value: f64) -> Quantity {
        Quantity {
            loose: true,
            ..Quantity::plain(value)
        }
    }

    /// nothing
    ///
    /// Returns: the total of what is not there (no arrow leaves a block): 0 whatever the unit, so that it goes
    ///          with any. It is the plain zero below zero, which no reader tells from 0
    pub fn nothing() -> Quantity {
        Quantity::plain(-0.0)
    }

    /// Whether it is the total of what is not there.
    pub fn is_nothing(&self) -> bool {
        self.value == 0.0 && self.value.is_sign_negative() && self.dims == PLAIN
    }

    /// A number in a unit.
    pub fn of(value: f64, unit: &Held) -> Quantity {
        Quantity {
            value: value * unit.factor + unit.offset,
            dims: unit.dims,
            hint: Some(unit.clone()),
            loose: false,
        }
    }

    /// read
    ///
    /// Args:    number: a value's field, with a point or a comma; unit: its unit's field, maybe empty
    /// Returns: the quantity
    /// Purpose: a given value, as it is typed in its block or on its variables page
    pub fn read(number: &str, unit: &str) -> Result<Quantity, Fault> {
        let written = number.trim().replace(',', ".").replace('−', "-");
        let value: f64 = written
            .parse()
            .map_err(|_| Fault::Refused(format!("{} is not a number", number.trim())))?;

        if !value.is_finite() {
            return Err(Fault::TooLarge);
        }

        Ok(match Unit::read(unit)? {
            Some(unit) => Quantity::of(value, &Arc::new(unit)),
            None => Quantity::plain(value),
        })
    }

    /// Whether it has no unit: an angle and a percentage have none either.
    pub fn is_plain(&self) -> bool {
        self.dims == PLAIN
    }

    /// Whether it is a number alone, with no unit, nor one shown: 3, not 90°.
    pub fn is_bare(&self) -> bool {
        self.is_plain() && self.hint.is_none()
    }

    /// The unit it is shown in, when it has one.
    pub fn unit(&self) -> Option<Unit> {
        match &self.hint {
            Some(hint) => Some(hint.scaled(self.value)),
            None if self.is_plain() => None,
            None => Some(natural(&self.dims, self.value)),
        }
    }

    /// Its unit in an error's words.
    pub fn unit_words(&self) -> String {
        if self.is_plain() {
            return "a plain number".to_owned();
        }

        self.hint
            .as_ref()
            .map_or_else(|| natural(&self.dims, 1.0).text(), |unit| unit.text())
    }

    /// shown
    ///
    /// Args:    chosen: the unit the line is asked in, kept as it is
    /// Returns: the number and its unit; without one chosen, the unit typed or the natural one, with the
    ///          prefix that reads best
    pub fn shown(&self, chosen: Option<&Unit>) -> Shown {
        match chosen.cloned().or_else(|| self.unit()) {
            Some(unit) => Shown {
                number: figures((self.value - unit.offset) / unit.factor),
                unit: unit.text(),
            },
            None => Shown {
                number: figures(self.value),
                unit: String::new(),
            },
        }
    }
}

impl Value {
    /// See Quantity::shown; a test says "True", "True, 51 of 51" or "False from n = 40".
    pub fn shown(&self, chosen: Option<&Unit>) -> Shown {
        let number = match self {
            Value::Number(quantity) => return quantity.shown(chosen),
            Value::Test(Test { holds, over: None }) => {
                (if *holds { "True" } else { "False" }).to_owned()
            }
            Value::Test(Test {
                over: Some(over), ..
            }) => match over.fails {
                Some(first) => format!("False from {} = {first}", over.name),
                None => format!("True, {0} of {0}", over.cases),
            },
        };

        Shown {
            number,
            unit: String::new(),
        }
    }
}

/// figures
///
/// Args:    value: a finite number
/// Returns: it with four figures and every one before its point, without the zeros that say nothing;
///          with a power of ten under a ten-thousandth and from 10^15. A formula reads it back
pub fn figures(value: f64) -> String {
    let size = value.abs();

    if size == 0.0 {
        return "0".to_owned();
    }

    let trimmed = |text: &str| -> String {
        if text.contains('.') {
            text.trim_end_matches('0').trim_end_matches('.').to_owned()
        } else {
            text.to_owned()
        }
    };

    if !(1e-4..1e15).contains(&size) {
        let text = format!("{value:.3e}");
        return match text.split_once('e') {
            Some((number, power)) => format!("{}e{power}", trimmed(number)),
            None => text,
        };
    }

    let decimals = usize::try_from(3 - size.log10().floor() as i64).unwrap_or(0);
    let text = trimmed(&format!("{value:.decimals$}"));

    // -0.00001 rounds to "-0"
    if text == "-0" { "0".to_owned() } else { text }
}

/// equal
///
/// Args:    left, right: two quantities of the same unit
/// Returns: whether they differ by less than a billionth: of one for plain numbers, of the larger one
///          for what has a unit, as 1 nF and 2 nF are only a billionth of a farad apart
pub fn equal(left: &Quantity, right: &Quantity) -> bool {
    let size = left.value.abs().max(right.value.abs());
    let least = if left.is_plain() { size.max(1.0) } else { size };
    (left.value - right.value).abs() <= EQUAL * least
}

/// snapped
///
/// Args:    value: a plain number
/// Returns: the whole number it is when a calculation left it a hair away from it: 540 / 180 rounds
///          up to 3, never to 4
pub fn snapped(value: f64) -> f64 {
    let whole = value.round();

    if (value - whole).abs() <= (EQUAL * value.abs().max(1.0)).min(1e-6) {
        whole
    } else {
        value
    }
}
