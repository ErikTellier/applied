// What a line is worth, a quantity (a number with its unit), a test, a list or a function, and how each
// is written (docs/specs/formulas.md, items 7, 10, 12 and 16; docs/specs/plots-and-algebra.md, items 1 to
// 5). A number keeps four figures, and all those before its point: 1.592 kHz, but 16 275 stays 16 275.
// A list is a column of numbers with one unit, never a vector of values, so that a hundred thousand
// measures cost a hundred thousand numbers.

use std::sync::Arc;

use crate::algebra::{Answer, pretty};
use crate::complex::Complex;
use crate::exact::tree::Ex;
use crate::fault::Fault;
use crate::hypothesis::Tested;
use crate::laws::Law;
use crate::parse::Node;
use crate::plot::Plot;
use crate::surface::Surfaces;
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
    /// How it is known, when it is more than its figures: set on a line's value alone, never on what is calculated
    /// from it, which `Run` reads without.
    pub known: Option<Known>,
}

/// How a number is known (docs/specs/plots-and-algebra.md, items 26 and 31).
#[derive(Debug, Clone, PartialEq)]
pub enum Known {
    /// Exactly, 2√2; and whether it was asked so, by an algebra function.
    Exactly(Arc<Ex>, bool),
    /// By numbers, no closed form being found.
    Calculated,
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

/// The most values a list holds.
pub const MAX_LIST: usize = 100_000;
/// The values of a list its block writes before "… n values".
const LIST_SHOWN: usize = 3;

/// List
///
/// Usage:  numbers in one unit, or tests: `values` in the bases (1 for true and 0 for false when `tests`),
///         `dims`, `hint` and `loose` as a quantity's (docs/specs/plots-and-algebra.md, item 2).
#[derive(Debug, Clone, PartialEq)]
pub struct List {
    pub values: Arc<[f64]>,
    pub dims: Dims,
    pub hint: Option<Held>,
    pub loose: bool,
    pub tests: bool,
}

impl List {
    /// A list of plain numbers.
    pub fn plain(values: Vec<f64>) -> List {
        List {
            values: values.into(),
            dims: PLAIN,
            hint: None,
            loose: false,
            tests: false,
        }
    }

    /// of
    ///
    /// Args:    values: as typed, in the unit; unit: theirs, maybe none
    /// Returns: the list, its values in the bases
    pub fn of(values: &[f64], unit: Option<&Held>) -> List {
        match unit {
            Some(unit) => List {
                values: values
                    .iter()
                    .map(|value| value * unit.factor + unit.offset)
                    .collect(),
                dims: unit.dims,
                hint: Some(unit.clone()),
                loose: false,
                tests: false,
            },
            None => List::plain(values.to_vec()),
        }
    }

    /// How many values it has.
    pub fn len(&self) -> usize {
        self.values.len()
    }

    /// Whether it has none.
    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }

    /// Its value at a place counted from 0, as a quantity or a test.
    pub fn item(&self, at: usize) -> Value {
        let value = self.values[at];

        if self.tests {
            return Value::Test(Test {
                holds: value != 0.0,
                over: None,
            });
        }

        Value::Number(self.quantity(value))
    }

    /// A number of its unit.
    pub fn quantity(&self, value: f64) -> Quantity {
        Quantity {
            value,
            dims: self.dims,
            hint: self.hint.clone(),
            loose: self.loose,
            known: None,
        }
    }

    /// The unit its values are written in: the one that reads best for the largest.
    pub fn unit(&self, chosen: Option<&Unit>) -> Option<Unit> {
        let largest = self
            .values
            .iter()
            .copied()
            .max_by(|a, b| a.abs().total_cmp(&b.abs()))
            .unwrap_or(0.0);

        chosen.cloned().or_else(|| self.quantity(largest).unit())
    }

    /// shown_values
    ///
    /// Args:    chosen: the unit the line is asked in; most: how many values
    /// Returns: its first values in the unit it is written in, as numbers
    pub fn shown_values(&self, chosen: Option<&Unit>, most: usize) -> Vec<f64> {
        let unit = self.unit(chosen);
        self.values
            .iter()
            .take(most)
            .map(|value| match &unit {
                Some(unit) => (value - unit.offset) / unit.factor,
                None => *value,
            })
            .collect()
    }
}

/// Function
///
/// Usage:  a function's letters and the formula of them it calculates, "x -> x^2" (item 4). `reads` keeps
///         the values of the lines its formula reads, as they were when it was calculated, so that a
///         function whose line changes is another function; `order` is how many times it was derived,
///         f' being f of order 1.
#[derive(Debug, Clone, PartialEq)]
pub struct Function {
    pub letters: Arc<[String]>,
    pub body: Arc<Node>,
    pub reads: Arc<[(i64, Value)]>,
    pub order: u8,
    /// Whether its formula was worked out for a letter that is real, |x| for √x²: it holds of no other.
    pub real: bool,
}

/// What a line is worth.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Number(Quantity),
    Test(Test),
    List(List),
    Function(Function),
    Plot(Box<Plot>),
    /// The surfaces a plot3d draws.
    Surfaces(Box<Surfaces>),
    Law(Box<Chance>),
    /// What an algebra function gives, when it is no number.
    Exact(Box<Answer>),
    /// What a test of hypotheses answers, on its own line alone: read by another formula it is its p-value.
    Tested(Box<Tested>),
    /// Two lists side by side, a point each, as zip gives them.
    Pairs(Box<(List, List)>),
    /// A number that is not real, 1 + 2i.
    Complex(Box<Complex>),
}

/// Chance
///
/// Usage:  a law of chance, its numbers in the SI's, and one of what it gives, for its unit.
#[derive(Debug, Clone, PartialEq)]
pub struct Chance {
    pub law: Law,
    pub one: Quantity,
}

impl Chance {
    /// What it gives, for a number in the SI's.
    pub fn of(&self, value: f64) -> Quantity {
        Quantity {
            value,
            ..self.one.clone()
        }
    }

    // "Normal law (12 s, 0.5 s)"
    fn words(&self) -> String {
        let own = |value: f64| self.of(value).shown(None).text();
        let given = match self.law {
            Law::Normal(mean, spread) => {
                let apart = Quantity {
                    value: spread,
                    hint: self.one.hint.clone().filter(|hint| !hint.has_offset()),
                    ..self.one.clone()
                };
                format!("{}, {}", own(mean), apart.shown(None).text())
            }
            Law::Uniform(from, to) => format!("{}, {}", own(from), own(to)),
            Law::Exponential(rate) => format!("mean {}", own(1.0 / rate)),
            Law::Binomial(tries, share) => format!("{}, {}", figures(tries), figures(share)),
            Law::Poisson(of) | Law::Student(of) | Law::Chi2(of) => figures(of),
        };
        format!("{} ({given})", self.law.name())
    }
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
            known: None,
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
            known: None,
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
    /// See Quantity::shown; a test says "True", "True, 51 of 51" or "False from n = 40", a list its first
    /// values and its count, "[12.1, 11.8, 12.6, … 5 values]", a function its letters.
    pub fn shown(&self, chosen: Option<&Unit>) -> Shown {
        let number = match self {
            Value::Number(quantity) => return quantity.shown(chosen),
            Value::List(list) => return list_shown(list, chosen),
            Value::Function(function) => {
                let letters = function.letters.join(", ");
                match function.order {
                    0 => format!("Function of {letters}"),
                    1 => format!("Derivative of a function of {letters}"),
                    2 => format!("Second derivative of a function of {letters}"),
                    3 => format!("Third derivative of a function of {letters}"),
                    order => {
                        format!("Derivative of order {order} of a function of {letters}")
                    }
                }
            }
            Value::Plot(_) | Value::Surfaces(_) => "Plot".to_owned(),
            Value::Law(chance) => chance.words(),
            Value::Complex(own) => own.text(),
            Value::Exact(answer) => pretty(&answer.typed(&|id| format!("{{{id}}}"))),
            Value::Tested(tested) => tested.words(&figures),
            Value::Pairs(pairs) => pairs_shown(pairs),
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

// A list as its block writes it: its first values, then how many it has when they are more
fn list_shown(list: &List, chosen: Option<&Unit>) -> Shown {
    let count = list.len();
    let whole = count <= LIST_SHOWN + 1;
    let first = if whole { count } else { LIST_SHOWN };
    let mut items: Vec<String> = if list.tests {
        list.values
            .iter()
            .take(first)
            .map(|value| (if *value != 0.0 { "true" } else { "false" }).to_owned())
            .collect()
    } else {
        list.shown_values(chosen, first)
            .into_iter()
            .map(figures)
            .collect()
    };

    if !whole {
        items.push(format!("… {} values", group_thousands(count)));
    }

    Shown {
        number: format!("[{}]", items.join(", ")),
        unit: if list.tests {
            String::new()
        } else {
            list.unit(chosen)
                .map(|unit| unit.text())
                .unwrap_or_default()
        },
    }
}

// Pairs as their block writes them, each value with its unit: "[(100 N, 2.1 mm), (200 N, 3.9 mm)]"
fn pairs_shown((xs, ys): &(List, List)) -> String {
    let count = xs.len();
    let whole = count <= LIST_SHOWN + 1;
    let first = if whole { count } else { LIST_SHOWN };
    let column = |list: &List| -> Vec<String> {
        let unit = list.unit(None).map(|unit| unit.text());
        list.shown_values(None, first)
            .into_iter()
            .map(|value| match &unit {
                _ if list.tests => (if value != 0.0 { "true" } else { "false" }).to_owned(),
                Some(unit) if !unit.is_empty() => format!("{} {unit}", figures(value)),
                _ => figures(value),
            })
            .collect()
    };
    let mut items: Vec<String> = column(xs)
        .into_iter()
        .zip(column(ys))
        .map(|(x, y)| format!("({x}, {y})"))
        .collect();

    if !whole {
        items.push(format!("… {} pairs", group_thousands(count)));
    }

    format!("[{}]", items.join(", "))
}

// A count with its thousands apart, "12 500"
fn group_thousands(count: usize) -> String {
    let digits = count.to_string();
    let mut out = String::new();

    for (at, digit) in digits.chars().enumerate() {
        if at > 0 && (digits.len() - at).is_multiple_of(3) {
            out.push(' ');
        }

        out.push(digit);
    }

    out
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
