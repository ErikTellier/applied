// The project's variables as they are sent (docs/specs/variables-pages.md, Performance): the whole list
// to a page that has none, and to one that says which list it has, the lines that differ alone. A page
// reads the list at its opening, after each change and with each new description; a project of 10 000
// lines weighs 3 MB, whose reading alone made a frame of 60 ms each time.
//
// A list is known by its stamp, made of what it holds: the same lines always have the same one, so a list
// read with the description is also the one a save answers, and a server started again knows none and
// sends all. What is kept of a list is a number a line, enough to say which lines differ.
use std::collections::VecDeque;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::Arc;

use serde_json::Value;

use crate::db::DbError;

/// The header a page names the list it has with, when it asks for the description.
pub const KNOWN_HEADER: &str = "x-variables-known";

// The lists sent last that are remembered: a few pages open, each a change or two behind
const REMEMBERED: usize = 8;

/// Listed
///
/// Usage:  what is remembered of a list sent: its stamp, and each line's id and what it held, as a number.
pub struct Listed {
    pub stamp: String,
    lines: Vec<(i64, u64)>,
}

/// Lines
///
/// Usage:  a list ready to be sent: its lines' JSON one after the other, with commas between, and where
///         each ends.
pub struct Lines {
    pub listed: Arc<Listed>,
    json: Vec<u8>,
    ends: Vec<usize>,
}

impl Lines {
    /// of
    ///
    /// Args:    variables: the list (crate::variables::lines_json)
    /// Returns: it ready to be sent
    pub fn of(variables: &Value) -> Result<Self, DbError> {
        let list = variables.as_array().map(Vec::as_slice).unwrap_or_default();
        let mut json = Vec::new();
        let mut ends = Vec::with_capacity(list.len());
        let mut lines = Vec::with_capacity(list.len());

        for line in list {
            if !json.is_empty() {
                json.push(b',');
            }

            let start = json.len();
            serde_json::to_writer(&mut json, line)?;
            let mut hasher = DefaultHasher::new();
            json[start..].hash(&mut hasher);
            lines.push((
                line.get("id").and_then(Value::as_i64).unwrap_or_default(),
                hasher.finish(),
            ));
            ends.push(json.len());
        }

        let mut hasher = DefaultHasher::new();
        lines.hash(&mut hasher);

        Ok(Self {
            listed: Arc::new(Listed {
                stamp: format!("{:016x}", hasher.finish()),
                lines,
            }),
            json,
            ends,
        })
    }

    /// within
    ///
    /// Args:    body: the answer they are part of, a JSON object with other members; known: the list the
    ///          page has, when it named one that is remembered
    /// Returns: the answer with the list's `variablesStamp`, and `variables`, the whole list, or
    ///          `variablesChanged`, the lines that differ from those known. A line made, deleted or moved in
    ///          the list has it sent whole: the page only puts lines in the place of others
    pub fn within(&self, mut body: Vec<u8>, known: Option<&Listed>) -> Vec<u8> {
        debug_assert!(body.len() > 2 && body.ends_with(b"}"));
        body.pop();
        body.extend_from_slice(b",\"variablesStamp\":\"");
        body.extend_from_slice(self.listed.stamp.as_bytes());

        match known.and_then(|known| self.differing(known)) {
            Some(changed) => {
                body.extend_from_slice(b"\",\"variablesChanged\":[");

                for (nth, at) in changed.into_iter().enumerate() {
                    if nth > 0 {
                        body.push(b',');
                    }

                    // After the line before and its comma
                    let start = if at == 0 { 0 } else { self.ends[at - 1] + 1 };
                    body.extend_from_slice(&self.json[start..self.ends[at]]);
                }
            }
            None => {
                body.extend_from_slice(b"\",\"variables\":[");
                body.extend_from_slice(&self.json);
            }
        }

        body.extend_from_slice(b"]}");
        body
    }

    // The places of the lines that differ from a list's, none when its lines are not the same ones
    fn differing(&self, known: &Listed) -> Option<Vec<usize>> {
        let lines = &self.listed.lines;

        if lines.len() != known.lines.len() {
            return None;
        }

        let mut changed = Vec::new();

        for (at, (line, before)) in lines.iter().zip(&known.lines).enumerate() {
            if line.0 != before.0 {
                return None;
            }

            if line.1 != before.1 {
                changed.push(at);
            }
        }

        Some(changed)
    }
}

/// Remembered
///
/// Usage:  the lists sent last, the most recent last.
#[derive(Default)]
pub struct Remembered(VecDeque<Arc<Listed>>);

impl Remembered {
    /// find
    ///
    /// Args:    stamp: the one a page gave, if any
    /// Returns: the list it has, None when it is not remembered
    pub fn find(&self, stamp: Option<&str>) -> Option<Arc<Listed>> {
        self.0
            .iter()
            .find(|listed| Some(listed.stamp.as_str()) == stamp)
            .cloned()
    }

    /// keep
    ///
    /// Args:    listed: a list being sent
    /// Returns: once it is the most recent of those remembered
    pub fn keep(&mut self, listed: &Arc<Listed>) {
        self.0.retain(|one| one.stamp != listed.stamp);
        self.0.push_back(listed.clone());

        if self.0.len() > REMEMBERED {
            self.0.pop_front();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn read(lines: &Lines, known: Option<&Listed>) -> Value {
        serde_json::from_slice(&lines.within(b"{\"seq\":1}".to_vec(), known)).expect("JSON")
    }

    #[test]
    fn sends_the_whole_list_then_the_lines_that_differ() {
        let before = Lines::of(
            &json!([{ "id": 1, "value": 1 }, { "id": 2, "value": 2 }, { "id": 3, "value": 3 }]),
        )
        .expect("lines");
        let after = Lines::of(
            &json!([{ "id": 1, "value": 5 }, { "id": 2, "value": 2 }, { "id": 3, "value": 7 }]),
        )
        .expect("lines");

        assert_eq!(
            read(&before, None),
            json!({ "seq": 1, "variablesStamp": before.listed.stamp, "variables": [{ "id": 1, "value": 1 }, { "id": 2, "value": 2 }, { "id": 3, "value": 3 }] })
        );
        assert_eq!(
            read(&after, Some(&before.listed)),
            json!({ "seq": 1, "variablesStamp": after.listed.stamp, "variablesChanged": [{ "id": 1, "value": 5 }, { "id": 3, "value": 7 }] })
        );
        assert_eq!(
            read(&after, Some(&after.listed))["variablesChanged"],
            json!([])
        );
    }

    #[test]
    fn sends_the_whole_list_when_its_lines_are_others() {
        let before = Lines::of(&json!([{ "id": 1 }, { "id": 2 }])).expect("lines");

        for other in [
            json!([]),
            json!([{ "id": 1 }]),
            json!([{ "id": 2 }, { "id": 1 }]),
        ] {
            let after = Lines::of(&other).expect("lines");
            assert_eq!(read(&after, Some(&before.listed))["variables"], other);
        }
    }

    #[test]
    fn remembers_the_last_lists_alone() {
        let lists: Vec<Lines> = (0..=REMEMBERED)
            .map(|value| Lines::of(&json!([{ "id": 1, "value": value }])).expect("lines"))
            .collect();
        let mut remembered = Remembered::default();

        for lines in &lists {
            remembered.keep(&lines.listed);
        }

        assert!(remembered.find(Some(&lists[0].listed.stamp)).is_none());
        assert!(remembered.find(Some(&lists[1].listed.stamp)).is_some());
        assert!(remembered.find(None).is_none());
    }
}
