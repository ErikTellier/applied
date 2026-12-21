// What can be wrong with a line, said in words on its block (docs/specs/formulas.md, items 13 and 39 to
// 42). A fault that speaks of other lines holds their ids, as their names may change after it.

/// The longest formula, in characters.
pub const MAX_CHARS: usize = 1_000;
/// The deepest brackets.
pub const MAX_BRACKETS: usize = 64;
/// The most steps a range takes.
pub const MAX_STEPS: i64 = 100_000;
/// How many names of a loop are said; a longer one is cut in the middle.
const LOOP_NAMES: usize = 8;

/// What a formula still being typed says: it ends before it is whole.
pub(crate) const ENDS_SOON: &str = "The formula ends too soon";
pub(crate) const QUOTE_OPEN: &str = "A quote is never closed";
pub(crate) const BAR_OPEN: &str = "A bar | is never closed";

/// Fault
///
/// Usage:  a line's error. `words` says it to a person.
#[derive(Debug, Clone, PartialEq)]
pub enum Fault {
    /// A formula that cannot be read: why, and the characters concerned.
    Unreadable {
        why: String,
        start: usize,
        end: usize,
    },
    /// A name nothing has here, and the one it looks like.
    NotAName {
        name: String,
        near: Option<String>,
    },
    /// A name several lines have, and how to write each of them.
    SeveralNames {
        name: String,
        ways: Vec<String>,
    },
    /// A unit's field that cannot be read.
    NotAUnit(String),
    /// Two quantities that do not go together: "V and Ω cannot be subtracted".
    Units {
        left: String,
        right: String,
        verb: &'static str,
    },
    /// A unit chosen for a result that is not of its kind.
    ChosenUnit {
        result: String,
        chosen: String,
    },
    /// What a function or an operation cannot take, in whole words.
    Refused(String),
    DividesByZero,
    TooLarge,
    TooLong,
    /// The lines that read one another, the first one said again at the end.
    Loop(Vec<i64>),
    /// A line read that has a fault: the first fault, where the chain of faults starts.
    Waits(i64),
    /// A line read that is no more.
    Deleted(i64),
    /// A value nobody has filled yet.
    Empty,
    /// A formula only written, which has no value (docs/specs/formulas-for-people.md, item 31).
    Written,
    /// Letters nobody has made, while a formula is typed: they become values to fill (item 16).
    Letters(Vec<String>),
    /// Two lists calculated item by item that do not have as many values: each list's line, when it is
    /// one, and its count (docs/specs/plots-and-algebra.md, item 3).
    Lengths {
        left: (Option<i64>, usize),
        right: (Option<i64>, usize),
    },
}

// "1 value", "12 values"
fn values(count: usize) -> String {
    if count == 1 {
        "1 value".to_owned()
    } else {
        format!("{count} values")
    }
}

// The most names a wait tells
const TOLD: usize = 4;

/// listed
///
/// Args:    names: those of several lines
/// Returns: them as a sentence says them: "A, R_h and S", the first ones alone when they are many
pub fn listed(names: &[String]) -> String {
    let (told, last) = match names {
        [] => return String::new(),
        [one] => return one.clone(),
        [told @ .., last] if names.len() <= TOLD => (told, last.clone()),
        _ => (
            &names[..TOLD - 1],
            format!("{} others", names.len() - TOLD + 1),
        ),
    };

    format!("{} and {last}", told.join(", "))
}

impl Fault {
    /// words
    ///
    /// Args:    name: a line's name by its id, a deleted line's too
    /// Returns: the fault as a person reads it
    /// Purpose: what a block shows under its formula
    pub fn words(&self, name: &dyn Fn(i64) -> String) -> String {
        match self {
            Fault::Unreadable { why, .. } => why.clone(),
            Fault::NotAName { name, near } => match near {
                Some(near) => format!("{name} is not a name here. {near}?"),
                None => format!("{name} is not a name here"),
            },
            Fault::SeveralNames { name, ways } => {
                format!(
                    "Several lines are named {name}: write {}",
                    ways.join(" or ")
                )
            }
            Fault::NotAUnit(unit) => format!("{unit} is not a unit"),
            Fault::Units { left, right, verb } => format!("{left} and {right} cannot be {verb}"),
            Fault::ChosenUnit { result, chosen } => {
                format!("The result is in {result}: it cannot be shown in {chosen}")
            }
            Fault::Refused(why) => why.clone(),
            Fault::DividesByZero => "Divides by 0".to_owned(),
            Fault::TooLarge => "Too large to calculate".to_owned(),
            Fault::TooLong => "Too long to calculate".to_owned(),
            Fault::Loop(ids) => {
                let mut names: Vec<String> = ids.iter().map(|id| name(*id)).collect();

                if names.len() > LOOP_NAMES + 1 {
                    let last = names.pop().unwrap_or_default();
                    names.truncate(LOOP_NAMES - 1);
                    names.push("…".to_owned());
                    names.push(last);
                }

                format!("Loop: {}", names.join(", "))
            }
            Fault::Waits(id) => format!("Waits for {}", name(*id)),
            Fault::Deleted(id) => format!("{} was deleted", name(*id)),
            Fault::Empty => "To fill".to_owned(),
            Fault::Written => "Only written".to_owned(),
            Fault::Letters(names) => format!("Waits for {}", listed(names)),
            Fault::Lengths { left, right } => match (left.0, right.0) {
                (Some(a), Some(b)) => {
                    format!(
                        "{} has {} and {} {}",
                        name(a),
                        values(left.1),
                        name(b),
                        right.1
                    )
                }
                (Some(a), None) => format!(
                    "{} has {} and the other list {}",
                    name(a),
                    values(left.1),
                    right.1
                ),
                (None, Some(b)) => {
                    format!(
                        "One list has {} and {} {}",
                        values(left.1),
                        name(b),
                        right.1
                    )
                }
                (None, None) => {
                    format!("One list has {} and the other {}", values(left.1), right.1)
                }
            },
        }
    }

    /// unfinished
    ///
    /// Returns: whether the formula only stops too soon, so that typing on may make it whole
    pub fn unfinished(&self) -> bool {
        matches!(self, Fault::Unreadable { why, .. } if [ENDS_SOON, QUOTE_OPEN, BAR_OPEN].contains(&why.as_str()))
    }

    /// The name of a line that a name found nowhere looks like, "Cables" for "Cabels".
    pub fn near(&self) -> Option<(&str, &str)> {
        match self {
            Fault::NotAName {
                name,
                near: Some(near),
            } => Some((name, near)),
            _ => None,
        }
    }

    /// plain
    ///
    /// Returns: the words of a fault, its lines written by their ids
    /// Purpose: the tests, and the faults that name no line
    pub fn plain(&self) -> String {
        self.words(&|id| format!("{{{id}}}"))
    }
}
