// The names of the lines, by their place (docs/specs/formulas.md, items 3 to 5 and 39): `L` alone is the
// page's own, `Tube.L` its section Tube's, `Arm.L` the page Arm's, `Arm.Tube.L` both. The nearest wins:
// the range's letter, the page's own lines, the constants, then the other pages'. A formula typed with
// names is kept with ids, so that a line renamed or moved breaks nothing, and shown with the shortest
// spelling that still reads the same line from where it is shown.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use crate::fault::Fault;
use crate::parse::{Const, Formula, Group, Ref, name_text};

/// Entry
///
/// Usage:  a line as the names know it: its id, its name, its page and its section, if any.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub id: i64,
    pub name: String,
    pub page: String,
    pub section: Option<String>,
}

/// Place
///
/// Usage:  where a formula is written: the page of its line, and its section.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    pub page: String,
    pub section: Option<String>,
}

/// Names
///
/// Usage:  the lines of a project by their names, to bind a formula typed and to show one stored.
pub struct Names {
    entries: Vec<Entry>,
    by_name: HashMap<String, Vec<usize>>,
    by_id: HashMap<i64, usize>,
    /// The entries by their names without capitals, made when a typed name first asks for it.
    by_lower: OnceLock<HashMap<String, Vec<usize>>>,
    /// The sections and frames whose values a function takes together, by their titles.
    groups: Vec<Titled>,
    /// The lines a person gave no name: theirs is never proposed for another.
    unnamed: HashSet<i64>,
    /// The lines whose formula is a function, which a bracket right after calls.
    functions: HashSet<i64>,
}

/// Titled
///
/// Usage:  a section or a frame as the names know it: its title and its page's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Titled {
    pub group: Group,
    pub title: String,
    pub page: String,
}

/// The totals of the arrows that leave a block and arrive at it (items 31): names its own lines alone read,
/// found by what calculates them, and left as names here unless a line has that name.
pub const TOTALS: [&str; 2] = ["leaving", "arriving"];

/// What a name reads.
enum Found {
    Line(i64),
    Const(Const),
    /// The entries it could be.
    Several(Vec<usize>),
    Nothing,
}

/// A name as it is compared: its words separated by one space.
pub fn normal(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl Names {
    /// new
    ///
    /// Args:    entries: the project's lines
    /// Returns: their names, ready to be read
    pub fn new(entries: Vec<Entry>) -> Names {
        let entries: Vec<Entry> = entries
            .into_iter()
            .map(|entry| Entry {
                name: normal(&entry.name),
                ..entry
            })
            .collect();
        let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();
        let mut by_id = HashMap::new();

        for (at, entry) in entries.iter().enumerate() {
            by_name.entry(entry.name.clone()).or_default().push(at);
            by_id.insert(entry.id, at);
        }

        Names {
            entries,
            by_name,
            by_id,
            by_lower: OnceLock::new(),
            groups: Vec::new(),
            unnamed: HashSet::new(),
            functions: HashSet::new(),
        }
    }

    /// with_functions
    ///
    /// Args:    functions: the lines whose formula is a function, "f(x) = x^2"
    /// Returns: the names, a bracket right after one of those calling it, as "k(n + 1)" multiplies
    pub fn with_functions(self, functions: HashSet<i64>) -> Names {
        Names { functions, ..self }
    }

    /// Whether a typed name is that of a line whose formula is a function.
    pub(crate) fn is_function(&self, parts: &[String], here: &Place) -> bool {
        matches!(self.find_typed(parts, here), Found::Line(id) if self.functions.contains(&id))
    }

    /// Whether a line's formula is a function.
    pub(crate) fn is_function_id(&self, id: i64) -> bool {
        self.functions.contains(&id)
    }

    /// with
    ///
    /// Args:    groups: the project's sections and frames; unnamed: the lines a person gave no name
    /// Returns: the names, with them
    pub fn with(self, groups: Vec<Titled>, unnamed: HashSet<i64>) -> Names {
        let groups = groups
            .into_iter()
            .map(|one| Titled {
                title: normal(&one.title),
                ..one
            })
            .filter(|one| !one.title.is_empty())
            .collect();

        Names {
            groups,
            unnamed,
            ..self
        }
    }

    // The section or the frame a name typed stands for: this page's first, then the only one elsewhere
    fn group(&self, parts: &[String], here: &Place) -> Option<Group> {
        let lower = |text: &str| normal(text).to_lowercase();
        let (title, page) = match parts {
            [title] => (lower(title), None),
            [page, title] => (lower(title), Some(lower(page))),
            _ => return None,
        };
        let titled = |one: &&Titled| one.title.to_lowercase() == title;
        let one = |found: Vec<&Titled>| match found.as_slice() {
            [one] => Some(one.group),
            _ => None,
        };

        match page {
            Some(page) => one(self
                .groups
                .iter()
                .filter(titled)
                .filter(|one| lower(&one.page) == page)
                .collect()),
            None => one(self
                .groups
                .iter()
                .filter(titled)
                .filter(|one| one.page == here.page)
                .collect())
            .or_else(|| one(self.groups.iter().filter(titled).collect())),
        }
    }

    /// spell_group
    ///
    /// Args:    group: a section or a frame; here: where it is shown
    /// Returns: its title, after its page's when it is of another; None for one that is no more
    pub fn spell_group(&self, group: Group, here: &Place) -> Option<String> {
        let one = self.groups.iter().find(|one| one.group == group)?;
        let title = name_text(&one.title);

        Some(if one.page == here.page {
            title
        } else {
            format!("{}.{title}", name_text(&one.page))
        })
    }

    /// The line of an id, when there is one.
    pub fn entry(&self, id: i64) -> Option<&Entry> {
        self.by_id.get(&id).map(|at| &self.entries[*at])
    }

    // The entries of a name kept by a test
    fn named(&self, name: &str, keep: &dyn Fn(&Entry) -> bool) -> Vec<usize> {
        self.by_name
            .get(name)
            .map(|all| {
                all.iter()
                    .copied()
                    .filter(|at| keep(&self.entries[*at]))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn one_of(&self, found: Vec<usize>) -> Option<Found> {
        match found.as_slice() {
            [] => None,
            [one] => Some(Found::Line(self.entries[*one].id)),
            _ => Some(Found::Several(found)),
        }
    }

    // What a name read from a place stands for
    fn find(&self, parts: &[String], here: &Place) -> Found {
        let parts: Vec<String> = parts.iter().map(|part| normal(part)).collect();

        match parts.as_slice() {
            [name] => {
                let own = self.named(name, &|entry| entry.page == here.page);

                if own.len() > 1
                    && let Some(section) = here.section.as_deref()
                {
                    let nearest: Vec<usize> = own
                        .iter()
                        .copied()
                        .filter(|at| self.entries[*at].section.as_deref() == Some(section))
                        .collect();

                    if nearest.len() == 1 {
                        return Found::Line(self.entries[nearest[0]].id);
                    }
                }

                if let Some(found) = self.one_of(own) {
                    return found;
                }

                // i is the root of -1 only where no line has that name, on any page
                let constant = Const::named(name);

                if let Some(constant) = constant.filter(|one| *one != Const::I) {
                    return Found::Const(constant);
                }

                self.one_of(self.named(name, &|_| true))
                    .unwrap_or(constant.map_or(Found::Nothing, Found::Const))
            }
            [first, name] => {
                let section = self.named(name, &|entry| {
                    entry.page == here.page && entry.section.as_deref() == Some(first)
                });
                let page = || self.named(name, &|entry| entry.page == *first);
                let elsewhere =
                    || self.named(name, &|entry| entry.section.as_deref() == Some(first));

                self.one_of(section)
                    .or_else(|| self.one_of(page()))
                    .or_else(|| self.one_of(elsewhere()))
                    .unwrap_or(Found::Nothing)
            }
            [page, section, name] => self
                .one_of(self.named(name, &|entry| {
                    entry.page == *page && entry.section.as_deref() == Some(section)
                }))
                .unwrap_or(Found::Nothing),
            _ => Found::Nothing,
        }
    }

    // What a typed name stands for: its capitals are looked at first, then let go when one line alone
    // differs by them. Never for a letter: in D^4 - d^4, d not made yet is not D
    fn find_typed(&self, parts: &[String], here: &Place) -> Found {
        let found = self.find(parts, here);

        if !matches!(found, Found::Nothing) {
            return found;
        }

        let lower = |text: &str| normal(text).to_lowercase();
        let Some((name, places)) = parts.split_last() else {
            return Found::Nothing;
        };
        // E and G are letters a person may mean: only pi has no other meaning
        if places.is_empty() && lower(name) == "pi" {
            return Found::Const(Const::Pi);
        }

        if crate::typed::one_letter(name) {
            return Found::Nothing;
        }

        let name = lower(name);

        let by_lower = self.by_lower.get_or_init(|| {
            let mut all: HashMap<String, Vec<usize>> = HashMap::new();

            for (at, entry) in self.entries.iter().enumerate() {
                all.entry(entry.name.to_lowercase()).or_default().push(at);
            }

            all
        });
        let places: Vec<String> = places.iter().map(|place| lower(place)).collect();
        let kept = |keep: &dyn Fn(&Entry) -> bool| -> Option<Found> {
            self.one_of(
                by_lower
                    .get(&name)?
                    .iter()
                    .copied()
                    .filter(|at| keep(&self.entries[*at]))
                    .collect(),
            )
        };
        let section = |entry: &Entry| entry.section.as_deref().map(lower);

        match places.as_slice() {
            [] => kept(&|entry| entry.page == here.page).or_else(|| kept(&|_| true)),
            [place] => kept(&|entry| {
                lower(&entry.page) == *place || section(entry).as_deref() == Some(place)
            }),
            [page, within] => kept(&|entry| {
                lower(&entry.page) == *page && section(entry).as_deref() == Some(within)
            }),
            _ => None,
        }
        .unwrap_or(Found::Nothing)
    }

    /// Whether a typed name is i, the square root of -1, no line having that name.
    pub(crate) fn is_unit_i(&self, parts: &[String], here: &Place) -> bool {
        matches!(self.find_typed(parts, here), Found::Const(Const::I))
    }

    /// Whether a typed name is a line's, several lines' or a constant's.
    pub(crate) fn knows(&self, parts: &[String], here: &Place) -> bool {
        !matches!(self.find_typed(parts, here), Found::Nothing) || self.group(parts, here).is_some()
    }

    /// spell
    ///
    /// Args:    id: a line; here: where it is shown
    /// Returns: the shortest way to write it from there that reads it back, between quotes where needed
    pub fn spell(&self, id: i64, here: &Place) -> Option<String> {
        let entry = self.entry(id)?;
        let mut ways: Vec<Vec<String>> = vec![vec![entry.name.clone()]];

        if let Some(section) = &entry.section {
            ways.push(vec![section.clone(), entry.name.clone()]);
        }

        ways.push(vec![entry.page.clone(), entry.name.clone()]);

        if let Some(section) = &entry.section {
            ways.push(vec![
                entry.page.clone(),
                section.clone(),
                entry.name.clone(),
            ]);
        }

        let last = ways.last().cloned().unwrap_or_default();
        let parts = ways
            .into_iter()
            .find(|parts| matches!(self.find(parts, here), Found::Line(found) if found == id))
            .unwrap_or(last);
        let written: Vec<String> = parts.iter().map(|part| name_text(part)).collect();
        Some(written.join("."))
    }

    // The name nearest to one that is none, as a person mistypes it
    fn near(&self, name: &str) -> Option<String> {
        let wanted: Vec<char> = name.to_lowercase().chars().collect();
        let most = (wanted.len() / 3).max(1);

        self.by_name
            .iter()
            .filter(|(_, lines)| {
                lines
                    .iter()
                    .any(|at| !self.unnamed.contains(&self.entries[*at].id))
            })
            .map(|(known, _)| {
                (
                    distance(&wanted, &known.to_lowercase().chars().collect::<Vec<_>>()),
                    known,
                )
            })
            .filter(|(far, _)| *far <= most)
            .min_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(b.1)))
            .map(|(_, known)| known.clone())
    }
}

// Whether a word is another but for one letter changed, added or left out, or two exchanged
fn is_slip(a: &str, b: &str) -> bool {
    let chars = |text: &str| text.to_lowercase().chars().collect::<Vec<_>>();
    let (a, b) = (chars(a), chars(b));
    let differs: Vec<usize> = (0..a.len().min(b.len()))
        .filter(|at| a[*at] != b[*at])
        .collect();
    let exchanged = a.len() == b.len()
        && matches!(differs[..], [i, j] if j == i + 1 && a[i] == b[j] && a[j] == b[i]);

    exchanged || distance(&a, &b) <= 1
}

// How many letters to change, add or remove to go from one word to the other
fn distance(a: &[char], b: &[char]) -> usize {
    let mut row: Vec<usize> = (0..=b.len()).collect();

    for (i, ca) in a.iter().enumerate() {
        let mut last = row[0];
        row[0] = i + 1;

        for (j, cb) in b.iter().enumerate() {
            let next = (last + usize::from(ca != cb))
                .min(row[j] + 1)
                .min(row[j + 1] + 1);
            last = row[j + 1];
            row[j + 1] = next;
        }
    }

    row[b.len()]
}

/// bind
///
/// Args:    text: a formula as typed, with names; names: the project's lines; here: where it is typed
/// Returns: the formula with its lines by their ids, ready to be stored (`stored()`) and calculated
pub fn bind(text: &str, names: &Names, here: &Place) -> Result<Formula, Fault> {
    bind_names(Formula::read(text)?, names, here, true, false)
}

/// bind_some
///
/// Args:    as for `bind`
/// Returns: the formula with the names found made ids, and the others left as names, to be found
///          once a line of that name is made; an error only when the formula cannot be read
/// Purpose: a formula is kept as typed even while it reads a line not made yet
pub fn bind_some(text: &str, names: &Names, here: &Place) -> Result<Formula, Fault> {
    bind_names(Formula::read(text)?, names, here, false, false)
}

/// bind_typed
///
/// Args:    text: a formula as a person types it, read by typed.rs; strict: whether a name found nowhere is an
///          error, as for `bind`, or is left as `bind_some` does
/// Returns: the formula, its lines by their ids
pub fn bind_typed(text: &str, names: &Names, here: &Place, strict: bool) -> Result<Formula, Fault> {
    bind_names(
        crate::typed::read(text, names, here)?,
        names,
        here,
        strict,
        true,
    )
}

fn bind_names(
    mut formula: Formula,
    names: &Names,
    here: &Place,
    strict: bool,
    typed: bool,
) -> Result<Formula, Fault> {
    let mut fault = None;
    // In the algebra a letter is a line's only when that line is on the same page: an x made elsewhere is no reason
    // for solve(x^2 = 4) to have nothing to look for
    formula.keep_letters(&|name| {
        let parts = [name.to_owned()];
        let afar = |id: i64| {
            crate::typed::one_letter(name)
                && !names.functions.contains(&id)
                && names.entry(id).is_some_and(|entry| entry.page != here.page)
        };

        match names.find_typed(&parts, here) {
            Found::Line(id) => afar(id),
            Found::Several(all) => all.iter().all(|at| afar(names.entries[*at].id)),
            Found::Const(constant) => constant == Const::I,
            Found::Nothing => names.group(&parts, here).is_none() && !TOTALS.contains(&name),
        }
    });

    formula.each_ref(&mut |reference| {
        let Ref::Name(parts) = reference else {
            return;
        };
        let found = if typed {
            names.find_typed(parts, here)
        } else {
            names.find(parts, here)
        };
        let written = parts.join(".");

        match found {
            Found::Line(id) => *reference = Ref::Id(id),
            Found::Const(constant) => *reference = Ref::Const(constant),
            Found::Nothing if typed && names.group(parts, here).is_some() => {
                if let Some(group) = names.group(parts, here) {
                    *reference = Ref::Group(group);
                }
            }
            _ if fault.is_some() || !strict => {}
            Found::Several(entries) => {
                let ways = entries
                    .iter()
                    .filter_map(|at| names.spell(names.entries[*at].id, here))
                    .collect();
                fault = Some(Fault::SeveralNames {
                    name: written,
                    ways,
                });
            }
            Found::Nothing if TOTALS.contains(&written.as_str()) => {}
            Found::Nothing => {
                fault = Some(Fault::NotAName {
                    near: names.near(parts.last().map_or("", String::as_str)),
                    name: written,
                });
            }
        }
    });

    match fault {
        Some(fault) => Err(fault),
        None => Ok(formula),
    }
}

/// unknown
///
/// Args:    formula: one read by `bind_typed`, the names found made ids; names, here: as for `bind`
/// Returns: the letters and names nobody has made, each once, in their order: they become values to fill
///          (docs/specs/formulas-for-people.md, item 16). None when one of them is rather a slip (item 17), or is
///          the name of several lines
pub fn unknown(formula: &Formula, names: &Names, here: &Place) -> Vec<String> {
    let mut made: Vec<String> = Vec::new();
    let mut asks = false;

    formula.clone().each_ref(&mut |reference| {
        let Ref::Name(parts) = reference else {
            return;
        };
        let [name] = parts.as_slice() else {
            asks = true;
            return;
        };

        if TOTALS.contains(&name.as_str()) {
            return;
        }

        // A word of four letters that one letter makes another's name
        let slips =
            name.chars().count() >= 4 && names.by_name.keys().any(|known| is_slip(name, known));
        asks |= slips || !matches!(names.find_typed(parts, here), Found::Nothing);

        if !made.contains(name) {
            made.push(name.clone());
        }
    });

    if asks { Vec::new() } else { made }
}

/// show
///
/// Args:    formula: a formula stored, its lines by their ids; names, here: as for `bind`
/// Returns: the formula with names, as a person reads it there; a line no more is left as its id
pub fn show(formula: &Formula, names: &Names, here: &Place) -> String {
    formula.write(&|id| names.spell(id, here).unwrap_or_else(|| format!("{{{id}}}")))
}
