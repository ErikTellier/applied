// What a line is worth when values given are known only within a tolerance (docs/specs/formulas.md,
// items 36 and 37). Two ways of looking, each sure of one answer only:
// - a calculation on intervals (interval.rs), which holds every case at once. It may find a range too
//   wide, as it forgets that a value read twice is the same one, so its cases are cut finer until they
//   settle: "True" comes from it alone;
// - cases really calculated, the extremes first: "False at worst" is one of them, shown, and so is the
//   range of a number.
// What neither settles within the budget is "Not sure", never guessed.

use std::collections::HashMap;

use crate::interval::certain;
use crate::parse::{Formula, Node, Op};
use crate::sheet::{Given, Line, Sheet};
use crate::value::{Quantity, Value};

/// The toleranced values whose extremes are all tried together; past it, each alone, then the two
/// cases that push them all the same way.
const CORNERS: usize = 8;
/// The cases tried inside, past the extremes.
const INSIDE: usize = 120;

/// What a test with tolerances answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    /// It holds in every case, and this is certain.
    Holds,
    /// A case that fails was calculated.
    Fails,
    /// Neither could be settled.
    Unsure,
}

/// Doubt
///
/// Usage:  a line read with its tolerances: the least and the largest number of the cases calculated
///         (a number), or the verdict and the case that fails, by the ids of the values given (a
///         test).
#[derive(Debug, Clone, PartialEq)]
pub enum Doubt {
    Range {
        least: f64,
        most: f64,
    },
    Test {
        verdict: Verdict,
        case: Vec<(i64, f64)>,
    },
}

/// Axis
///
/// Usage:  a value given and how far it may be, either way, in its base unit.
pub(crate) struct Axis {
    pub id: i64,
    pub quantity: Quantity,
    pub far: f64,
}

/// doubt
///
/// Args:    sheet: the project's, left as it is; line: the line doubted; tolerances: how far each value
///          given may be, either way, in its base unit
/// Returns: nothing when the line depends on none of them, or cannot be calculated
pub fn doubt(sheet: &Sheet, line: i64, tolerances: &HashMap<i64, f64>) -> Option<Doubt> {
    let behind = sheet.behind(line);
    let axes: Vec<Axis> = behind
        .given()
        .into_iter()
        .filter_map(|(id, quantity)| {
            let far = tolerances.get(&id).copied().filter(|far| *far > 0.0)?;
            Some(Axis {
                id,
                quantity: quantity.clone(),
                far,
            })
        })
        .collect();

    if axes.is_empty() {
        return None;
    }

    match behind.outcome(line)?.as_ref().ok()? {
        Value::Number(now) => {
            let (mut least, mut most) = (now.value, now.value);
            Cases::new(&behind, line, &axes).each(&mut |_, worth| {
                if let Some(Value::Number(found)) = worth {
                    least = least.min(found.value);
                    most = most.max(found.value);
                }

                true
            });
            Some(Doubt::Range { least, most })
        }
        Value::Test(_) => Some(test_doubt(&behind, line, &axes)),
    }
}

fn test_doubt(behind: &Sheet, line: i64, axes: &[Axis]) -> Doubt {
    let mut failing = None;
    let mut broken = false;
    Cases::new(behind, line, axes).each(&mut |at, worth| match worth {
        Some(Value::Test(test)) if test.holds => true,
        Some(Value::Test(_)) => {
            failing = Some(at.to_vec());
            false
        }
        // A case that cannot be calculated: nothing is certain any more
        _ => {
            broken = true;
            true
        }
    });

    if let Some(at) = failing {
        return Doubt::Test {
            verdict: Verdict::Fails,
            case: axes.iter().map(|axis| axis.id).zip(at).collect(),
        };
    }

    Doubt::Test {
        verdict: if !broken && certain(behind, line, axes) {
            Verdict::Holds
        } else {
            Verdict::Unsure
        },
        case: Vec::new(),
    }
}

// The cases really calculated
struct Cases<'a> {
    sheet: Sheet,
    line: i64,
    axes: &'a [Axis],
}

impl<'a> Cases<'a> {
    fn new(sheet: &Sheet, line: i64, axes: &'a [Axis]) -> Cases<'a> {
        Cases {
            sheet: sheet.clone(),
            line,
            axes,
        }
    }

    // The line's value at a case, each axis from -1 (its least) to 1 (its most)
    fn at(&mut self, place: &[f64]) -> (Vec<f64>, Option<Value>) {
        let values: Vec<f64> = self
            .axes
            .iter()
            .zip(place)
            .map(|(axis, side)| axis.quantity.value + axis.far * side)
            .collect();

        for (axis, value) in self.axes.iter().zip(&values) {
            self.sheet.set(Line::value(
                axis.id,
                Quantity {
                    value: *value,
                    ..axis.quantity.clone()
                },
            ));
        }

        self.sheet.calculate();
        let worth = self
            .sheet
            .outcome(self.line)
            .and_then(|outcome| outcome.as_ref().ok())
            .cloned();
        (values, worth)
    }

    // Every case worth trying, the extremes first, until `visit` says to stop
    fn each(&mut self, visit: &mut dyn FnMut(&[f64], Option<Value>) -> bool) {
        let count = self.axes.len();
        let mut tries: Vec<Vec<f64>> = Vec::new();

        if count <= CORNERS {
            for corner in 0..1_usize << count {
                tries.push(
                    (0..count)
                        .map(|axis| if corner >> axis & 1 == 1 { 1.0 } else { -1.0 })
                        .collect(),
                );
            }
        } else {
            tries.push(vec![-1.0; count]);
            tries.push(vec![1.0; count]);
            tries.extend(self.pushed());
        }

        for axis in 0..count {
            for side in [-1.0, 1.0] {
                let mut place = vec![0.0; count];
                place[axis] = side;
                tries.push(place);
            }
        }

        // Inside: spread evenly, the same at every call (Halton's sequence)
        for at in 1..=INSIDE {
            tries.push(
                (0..count)
                    .map(|axis| 2.0 * halton(at, PRIMES[axis % PRIMES.len()]) - 1.0)
                    .collect(),
            );
        }

        for place in tries {
            let (values, worth) = self.at(&place);

            if !visit(&values, worth) {
                return;
            }
        }
    }

    // With many values, the two extremes found by pushing each the way that moves the line's number,
    // or the two sides of the comparison a test makes
    fn pushed(&mut self) -> Vec<Vec<f64>> {
        let count = self.axes.len();
        let watched = match self.sheet.line(self.line).map(|line| line.given.clone()) {
            Some(Given::Formula(Formula {
                root: Node::Binary(Op::Cmp(_), left, right),
                over: None,
            })) => {
                // left - right says how far the test is from turning
                self.sheet.set(Line {
                    id: WATCHED,
                    given: Given::Formula(Formula {
                        root: Node::Binary(Op::Sub, left, right),
                        over: None,
                    }),
                    chosen: None,
                });
                WATCHED
            }
            _ => self.line,
        };
        let line = std::mem::replace(&mut self.line, watched);
        let mut push = vec![0.0; count];

        for axis in 0..count {
            let mut sides = [0.0; 2];

            for (side, found) in [-1.0, 1.0].into_iter().zip(&mut sides) {
                let mut place = vec![0.0; count];
                place[axis] = side;

                if let (_, Some(Value::Number(number))) = self.at(&place) {
                    *found = number.value;
                }
            }

            push[axis] = if sides[1] >= sides[0] { 1.0 } else { -1.0 };
        }

        self.line = line;
        self.sheet.remove(WATCHED);
        vec![push.iter().map(|side| -side).collect(), push]
    }
}

// A line no project has: how far a test is from turning
const WATCHED: i64 = i64::MIN;
const PRIMES: [usize; 12] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];

fn halton(mut at: usize, base: usize) -> f64 {
    let mut fraction = 1.0;
    let mut result = 0.0;

    while at > 0 {
        fraction /= base as f64;
        result += fraction * (at % base) as f64;
        at /= base;
    }

    result
}
