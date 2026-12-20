// A value found the other way round (docs/specs/formulas.md, item 35): "I want gain to be 0.7, by
// changing C". The range is searched for a change of sign, at regular and at growing steps, then closed
// on by halves. A value where the curve touches without crossing may be missed, so the answer is always
// said with the range searched. For resistors, capacitors and coils, the nearest part sold is given too.

use std::sync::Arc;

use crate::sheet::{Line, Sheet};
use crate::unit::Unit;
use crate::value::{Quantity, Value, equal};

/// The regular steps of a search, and as many growing ones.
const STEPS: usize = 400;
/// The halvings that close on a value: past what a 64-bit float can tell apart.
const HALVINGS: usize = 200;
/// The most values given.
const MOST: usize = 12;

/// The values sold between 1 and 10 (E24, of which E12 is one in two).
const E24: [f64; 24] = [
    1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6,
    6.2, 6.8, 7.5, 8.2, 9.1,
];

/// Search
///
/// Usage:  what is looked for: the line wanted and what it is to be, the value changed, and the range
///         it is searched in, both ends in its base unit.
#[derive(Debug, Clone)]
pub struct Search {
    pub line: i64,
    pub goal: Quantity,
    pub by: i64,
    pub from: f64,
    pub to: f64,
}

// How far the line is from the goal for a value, nothing where it cannot be calculated
type Off<'a> = dyn FnMut(f64) -> Option<f64> + 'a;

/// find
///
/// Args:    sheet: the project's, left as it is; search: what is wanted
/// Returns: the values that give it, from the smallest, in the base unit; the words of what cannot be
///          looked for (the line is no number, its unit is another, the value is not one it reads)
pub fn find(sheet: &Sheet, search: &Search) -> Result<Vec<f64>, String> {
    let mut sheet = sheet.behind(search.line);
    let by = sheet
        .given()
        .into_iter()
        .find(|(id, _)| *id == search.by)
        .map(|(_, quantity)| quantity.clone())
        .ok_or("It does not depend on this value")?;
    let goal = &search.goal;

    match sheet.outcome(search.line) {
        Some(Ok(Value::Number(now))) if now.dims != goal.dims => {
            return Err(format!(
                "It is in {}, not in {}",
                now.unit_words(),
                goal.unit_words()
            ));
        }
        Some(Ok(Value::Test(_))) => {
            return Err("A test is true or false: choose a formula that gives a number".to_owned());
        }
        _ => {}
    }

    let (from, to) = (search.from.min(search.to), search.from.max(search.to));

    if !from.is_finite() || !to.is_finite() || from == to {
        return Err("The range needs two different ends".to_owned());
    }

    let mut off = |x: f64| -> Option<f64> {
        sheet.set(Line::value(
            search.by,
            Quantity {
                value: x,
                ..by.clone()
            },
        ));
        sheet.calculate();

        match sheet.outcome(search.line) {
            Some(Ok(Value::Number(found))) if found.dims == goal.dims => {
                Some(if equal(found, goal) {
                    0.0
                } else {
                    found.value - goal.value
                })
            }
            _ => None,
        }
    };
    let mut found: Vec<f64> = Vec::new();
    let mut last: Option<(f64, f64)> = None;

    for x in steps(from, to) {
        let Some(y) = off(x) else {
            last = None;
            continue;
        };

        match last {
            // A run of values that all give it (a rounded result): where it starts
            Some((before, was)) if y == 0.0 && was != 0.0 => {
                found.push(edge(&mut off, before, x));
            }
            None if y == 0.0 => found.push(x),
            Some((before, was)) if y != 0.0 && was != 0.0 && (y < 0.0) != (was < 0.0) => {
                found.extend(close(&mut off, (before, was), (x, y)));
            }
            _ => {}
        }

        last = Some((x, y));

        if found.len() >= MOST {
            break;
        }
    }

    Ok(found)
}

// The values tried, in order: regular steps, and growing ones from the end nearest to 0
fn steps(from: f64, to: f64) -> Vec<f64> {
    let part = |step: usize| step as f64 / STEPS as f64;
    let mut all: Vec<f64> = (0..=STEPS)
        .map(|step| from + (to - from) * part(step))
        .collect();
    let largest = from.abs().max(to.abs());
    let least = if from > 0.0 {
        from
    } else if to < 0.0 {
        -to
    } else {
        largest * 1e-9
    };

    for step in 0..=STEPS {
        let size = least * (largest / least).powf(part(step));
        all.extend(
            [size, -size]
                .into_iter()
                .filter(|x| (from..=to).contains(x)),
        );
    }

    all.sort_by(f64::total_cmp);
    all.dedup();
    all
}

// The first value of a run that gives the goal exactly, between one that does not and one that does
fn edge(off: &mut Off, outside: f64, inside: f64) -> f64 {
    let (mut outside, mut inside) = (outside, inside);

    for _ in 0..HALVINGS {
        let middle = outside + (inside - outside) / 2.0;

        if middle == outside || middle == inside {
            break;
        }

        if off(middle) == Some(0.0) {
            inside = middle;
        } else {
            outside = middle;
        }
    }

    inside
}

// The value where the line crosses the goal between two of either side of it; nothing where it jumps
// over it instead (1 / x at 0, a rounded result)
fn close(off: &mut Off, low: (f64, f64), high: (f64, f64)) -> Option<f64> {
    let (mut low, mut high) = (low, high);
    let widest = low.1.abs().max(high.1.abs());

    for _ in 0..HALVINGS {
        let middle = low.0 + (high.0 - low.0) / 2.0;

        if middle == low.0 || middle == high.0 {
            break;
        }

        let y = off(middle)?;

        if y == 0.0 {
            return Some(middle);
        }

        if (y < 0.0) == (low.1 < 0.0) {
            low = (middle, y);
        } else {
            high = (middle, y);
        }
    }

    let nearest = if low.1.abs() < high.1.abs() {
        low
    } else {
        high
    };
    (nearest.1.abs() <= widest * 1e-6).then_some(nearest.0)
}

/// nearest_part
///
/// Args:    quantity: a value found
/// Returns: the nearest part sold, in its unit, for a resistance (E24), a capacitance or an inductance
///          (E12); nothing for the rest, nor at or under 0
pub fn nearest_part(quantity: &Quantity) -> Option<Quantity> {
    let of = |unit: &str| {
        Unit::read(unit)
            .ok()
            .flatten()
            .is_some_and(|unit| unit.dims == quantity.dims)
    };
    let every = if of("Ω") {
        1
    } else if of("F") || of("H") {
        2
    } else {
        return None;
    };

    if quantity.value.is_nan() || quantity.value <= 0.0 {
        return None;
    }

    // By their ratio, as the series goes
    let far = |part: f64| (part / quantity.value).ln().abs();
    let decade = quantity.value.log10().floor() as i32;
    let value = (decade - 1..=decade + 1)
        .flat_map(|decade| {
            E24.iter()
                .step_by(every)
                .map(move |part| part * 10f64.powi(decade))
        })
        .min_by(|a, b| far(*a).total_cmp(&far(*b)))?;

    Some(Quantity {
        value,
        hint: quantity
            .hint
            .clone()
            .or_else(|| quantity.unit().map(Arc::new)),
        ..quantity.clone()
    })
}
