// The order and the choice of a list's values (docs/specs/plots-and-algebra.md, item 18): each answers the places to take,
// counted from 0, so that a list of numbers, of tests and pairs are ordered by the same functions, their unit kept.

use crate::value::{List, Quantity, equal};

/// sorted
///
/// Args:    list: a list
/// Returns: the places of its values, from the smallest to the largest, those that are equal in their first order
pub fn sorted(list: &List) -> Vec<usize> {
    let mut places: Vec<usize> = (0..list.len()).collect();
    places.sort_by(|a, b| list.values[*a].total_cmp(&list.values[*b]));
    places
}

/// firsts
///
/// Args:    list: a list
/// Returns: the places of its values without those already there, in their first order; two values are the same as they
///          are for "=", within a billionth
pub fn firsts(list: &List) -> Vec<usize> {
    let one = |at: usize| -> Quantity { list.quantity(list.values[at]) };
    let mut kept: Vec<usize> = Vec::new();
    let mut leads: Option<Quantity> = None;

    // Values that are equal follow one another once sorted: each run keeps the one that came first
    for at in sorted(list) {
        let own = one(at);

        match (&leads, kept.last_mut()) {
            (Some(lead), Some(first)) if equal(lead, &own) => *first = (*first).min(at),
            _ => {
                kept.push(at);
                leads = Some(own);
            }
        }
    }

    kept.sort_unstable();
    kept
}

/// taken
///
/// Args:    list: a list; places: those to take, counted from 0
/// Returns: the list of these values, in its unit
pub fn taken(list: &List, places: &[usize]) -> List {
    List {
        values: places.iter().map(|at| list.values[*at]).collect(),
        ..list.clone()
    }
}

/// running
///
/// Args:    values: a list's
/// Returns: each value added to all those before it
pub fn running(values: &[f64]) -> Vec<f64> {
    let mut sum = 0.0;
    values
        .iter()
        .map(|value| {
            sum += value;
            sum
        })
        .collect()
}

/// steps
///
/// Args:    values: a list's
/// Returns: each value less the one before it, one fewer than they are
pub fn steps(values: &[f64]) -> Vec<f64> {
    values.windows(2).map(|two| two[1] - two[0]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_values_keep_their_first_order() {
        let list = List::plain(vec![3.0, 1.0, 3.0, 0.1 + 0.2, 0.3]);
        assert_eq!(sorted(&list), [4, 3, 1, 0, 2]);
        // 0.1 + 0.2 is 0.3 for "=": the one typed first stays
        assert_eq!(firsts(&list), [0, 1, 3]);
        assert_eq!(firsts(&List::plain(Vec::new())), [0_usize; 0]);
        assert_eq!(*taken(&list, &[1, 0]).values, [1.0, 3.0]);
    }

    #[test]
    fn sums_and_steps_undo_one_another() {
        assert_eq!(running(&[1.0, 2.0, 4.0]), [1.0, 3.0, 7.0]);
        assert_eq!(steps(&[0.0, 1.0, 3.0, 7.0]), [1.0, 2.0, 4.0]);
        assert_eq!(steps(&[1.0]), [0.0_f64; 0]);
    }
}
