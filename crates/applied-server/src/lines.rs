// The variables pages' lines and their formulas (docs/specs/variables-pages.md, step 1, and
// docs/specs/formulas.md, step 2). A variable has a home, a variables page, and a section there whose
// title is its group: "Brand/Main" is the line Main of the section Brand. A number may be given, with
// its unit, or calculated by a formula, kept with the ids of what it reads; a test is a formula that
// ends in true or false.
//
// The engine (crates/applied-formulas) calculates every line of the project. After each write the
// lines are calculated again, and a number whose result changed is written in its row and on the
// bricks that follow it, as a number changed by hand is. A trial calculates without writing: the
// slider being dragged, the formula being typed, the curve of "Try a range".

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use applied_contracts::brick::parse_hex;
use applied_formulas::parse::{Node, Op, Ref};
use applied_formulas::sheet::Given;
use applied_formulas::{
    Entry, Fault, Formula, Line, Names, Outcome, Place, Quantity, Sheet, Unit, Value as Worth,
    bind, bind_some, show,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::changes::BatchError;
use crate::db::DbError;

/// The kind of a test, as stored (the others are in variables.rs).
pub const KIND_TEST: i64 = 3;
/// The most points a curve has.
pub const MAX_POINTS: usize = 400;

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

/// split_name
///
/// Args:    name: a variable's whole name, "Brand/Main"
/// Returns: its group, the title of its section ("" for none), and the line's own name
pub fn split_name(name: &str) -> (&str, &str) {
    name.rsplit_once('/').unwrap_or(("", name))
}

/// The whole name of a line in a section.
pub fn whole_name(group: &str, line: &str) -> String {
    if group.is_empty() {
        line.to_owned()
    } else {
        format!("{group}/{line}")
    }
}

/// default_home
///
/// Args:    connection: in a write transaction
/// Returns: the first variables page of the tree, made at its top and named "Variables" when the
///          project has none (item 16): no variable is ever without a page
pub fn default_home(connection: &Connection) -> Result<i64, DbError> {
    let first: Option<i64> = connection
        .query_row(
            "SELECT page.id FROM page JOIN section ON section.id = page.section
             WHERE page.kind = 1 ORDER BY section.ord, page.ord, page.id LIMIT 1",
            [],
            |row| row.get(0),
        )
        .optional()?;

    if let Some(page) = first {
        return Ok(page);
    }

    let section: i64 = connection.query_row(
        "SELECT id FROM section ORDER BY ord, id LIMIT 1",
        [],
        |row| row.get(0),
    )?;
    let made = crate::notebook::create_page(
        connection,
        &json!({ "section": section, "title": "Variables", "kind": "variables", "first": true }),
    )?
    .map_err(|refusal| refused(refusal.message))?;

    made.get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| refused("The variables page could not be made."))
}

/// is_home
///
/// Args:    connection; page: a page's id
/// Returns: whether it is a variables page
pub fn is_home(connection: &Connection, page: i64) -> Result<bool, DbError> {
    Ok(connection
        .query_row(
            "SELECT 1 FROM page WHERE id = ?1 AND kind = 1",
            [page],
            |row| row.get::<_, i64>(0),
        )
        .optional()?
        .is_some())
}

/// section_for
///
/// Args:    connection: in a write transaction; home: a variables page; title: a section's title
/// Returns: the page's section of that title, made after its last one (the untitled one before its
///          first) when it has none
pub fn section_for(connection: &Connection, home: i64, title: &str) -> Result<i64, DbError> {
    let found: Option<i64> = connection
        .query_row(
            "SELECT id FROM variable_section WHERE page = ?1 AND title = ?2",
            params![home, title],
            |row| row.get(0),
        )
        .optional()?;

    if let Some(id) = found {
        return Ok(id);
    }

    let ord: i64 = connection.query_row(
        if title.is_empty() {
            "SELECT coalesce(min(ord) - 1, 0) FROM variable_section WHERE page = ?1"
        } else {
            "SELECT coalesce(max(ord) + 1, 0) FROM variable_section WHERE page = ?1"
        },
        [home],
        |row| row.get(0),
    )?;
    connection.execute(
        "INSERT INTO variable_section (page, title, ord) VALUES (?1, ?2, ?3)",
        params![home, title, ord],
    )?;

    Ok(connection.last_insert_rowid())
}

/// A section's page and title, when it is one.
pub fn section_of(connection: &Connection, section: i64) -> Result<Option<(i64, String)>, DbError> {
    Ok(connection
        .query_row(
            "SELECT page, title FROM variable_section WHERE id = ?1",
            [section],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?)
}

/// home_all
///
/// Args:    connection: in a write transaction
/// Returns: once every variable has a home, and a section when that home is a variables page (a
///          block's line is on its whiteboard, in no section)
/// Purpose: the variables of a project made before go to one page, "Variables", at the top of the
///          tree, each group a section (item 19); run at every start, nothing to do afterwards
pub fn home_all(connection: &Connection) -> Result<(), DbError> {
    let homeless: Vec<(i64, String)> = connection
        .prepare(
            "SELECT id, name FROM variable
             WHERE home IS NULL
                OR (section IS NULL AND home IN (SELECT id FROM page WHERE kind = 1))
             ORDER BY ord, id",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    if homeless.is_empty() {
        return Ok(());
    }

    let home = default_home(connection)?;

    for (id, name) in homeless {
        let (group, _) = split_name(&name);
        let section = section_for(connection, home, group)?;
        connection.execute(
            "UPDATE variable SET home = ?2, section = ?3 WHERE id = ?1",
            params![id, home, section],
        )?;
    }

    crate::variables::bump(connection)?;
    Ok(())
}

/// What a cell of "Value or formula" holds.
#[derive(Debug, Clone, PartialEq)]
pub enum Input {
    /// A number with its unit as typed: "10 nF".
    Number { value: f64, unit: Option<String> },
    /// A colour: "#FF6B3D", or its light and dark values: "#2563EB / #60A5FA".
    Colour { rgba: u32, dark: Option<u32> },
    /// A formula, as typed with names.
    Formula(String),
}

/// read_input
///
/// Args:    text: what is typed in a line's "Value or formula", with a point or a comma
/// Returns: a number and its unit, a colour, or else a formula; an "=" first makes it a formula
pub fn read_input(text: &str) -> Input {
    let text = text.trim();

    if let Some(formula) = text.strip_prefix('=') {
        return Input::Formula(formula.trim().to_owned());
    }

    if let Some(rgba) = parse_hex(text) {
        return Input::Colour { rgba, dark: None };
    }

    // A colour's light and dark values, as the cell shows them when they differ
    if let Some((light, dark)) = text.split_once('/')
        && let (Some(rgba), Some(dark)) = (parse_hex(light.trim()), parse_hex(dark.trim()))
    {
        return Input::Colour {
            rgba,
            dark: Some(dark),
        };
    }

    // The number, then the unit from its first letter or sign
    let split = text
        .char_indices()
        .find(|(at, c)| {
            !(c.is_ascii_digit()
                || matches!(c, '.' | ',' | '-' | '−' | '+')
                || ((*c == 'e' || *c == 'E')
                    && text[at + 1..]
                        .chars()
                        .next()
                        .is_some_and(|next| next.is_ascii_digit() || next == '-')))
        })
        .map_or(text.len(), |(at, _)| at);
    let (number, unit) = text.split_at(split);
    let unit = unit.trim();

    match Quantity::read(number, unit) {
        Ok(quantity) if !number.trim().is_empty() => Input::Number {
            value: number_written(number).unwrap_or(quantity.value),
            unit: (!unit.is_empty()).then(|| unit.to_owned()),
        },
        _ => Input::Formula(text.to_owned()),
    }
}

// A number as typed, a comma for a point
fn number_written(text: &str) -> Option<f64> {
    text.trim().replace(',', ".").replace('−', "-").parse().ok()
}

/// read_line_text
///
/// Args:    text: what is typed in the field at the end of a section: `tau = Rf * C`, `C = 10 nF`,
///          or a test alone
/// Returns: the name given, if any, and the value or formula
pub fn read_line_text(text: &str) -> (Option<String>, String) {
    let chars: Vec<char> = text.chars().collect();

    for (at, c) in chars.iter().enumerate() {
        if *c != '=' {
            continue;
        }

        let before = at.checked_sub(1).map(|before| chars[before]);
        let after = chars.get(at + 1).copied();

        if matches!(before, Some('<' | '>' | '!' | '=')) || after == Some('=') {
            return (None, text.trim().to_owned());
        }

        let left: String = chars[..at].iter().collect();
        let right: String = chars[at + 1..].iter().collect();
        let named = matches!(
            Formula::read(&left).map(|formula| (formula.root, formula.over)),
            Ok((Node::Ref(Ref::Name(parts)), None)) if parts.len() == 1
        );

        return if named && !left.trim().is_empty() {
            (Some(left.trim().to_owned()), right.trim().to_owned())
        } else {
            (None, text.trim().to_owned())
        };
    }

    (None, text.trim().to_owned())
}

/// Whether a formula ends in true or false, and so is a test.
pub fn is_test(formula: &Formula) -> bool {
    formula.over.is_some()
        || matches!(
            formula.root,
            Node::Binary(Op::Cmp(_) | Op::And | Op::Or, _, _) | Node::Not(_)
        )
}

/// A line as the engine knows it beside the sheet.
#[derive(Debug, Clone, Default)]
struct Known {
    place: Option<Place>,
    /// Its formula as stored, or its unit given.
    stored: Option<String>,
    unit: Option<String>,
    chosen: Option<Unit>,
    formula: Option<Formula>,
}

/// Engine
///
/// Usage:  the project's lines calculated: `load` reads them, `result` says one, `trial` and
///         `curve` calculate without writing.
pub struct Engine {
    pub sheet: Sheet,
    pub names: Names,
    known: HashMap<i64, Known>,
    gone: HashMap<i64, String>,
    /// The formulas whose names were found since they were stored, to store again with ids.
    pub rebound: Vec<(i64, String)>,
}

impl Engine {
    /// load
    ///
    /// Args:    connection
    /// Returns: every number and test of the project, calculated
    pub fn load(connection: &Connection) -> Result<Engine, DbError> {
        type Row = (
            i64,
            String,
            i64,
            Option<f64>,
            Option<String>,
            Option<String>,
            String,
        );
        let rows: Vec<Row> = connection
            .prepare_cached(
                "SELECT variable.id, variable.name, variable.kind, variable.number, variable.unit,
                        variable.formula, coalesce(page.title, '')
                 FROM variable LEFT JOIN page ON page.id = variable.home
                 WHERE variable.kind IN (1, 3)",
            )?
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                ))
            })?
            .collect::<Result<_, _>>()?;
        let gone: HashMap<i64, String> = connection
            .prepare_cached("SELECT id, name FROM variable_deleted")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let entries: Vec<Entry> = rows
            .iter()
            .map(|(id, name, _, _, _, _, page)| {
                let (group, line) = split_name(name);
                Entry {
                    id: *id,
                    name: line.to_owned(),
                    page: page.clone(),
                    section: (!group.is_empty()).then(|| group.to_owned()),
                }
            })
            .collect();
        let places: HashMap<i64, Place> = entries
            .iter()
            .map(|entry| {
                (
                    entry.id,
                    Place {
                        page: entry.page.clone(),
                        section: entry.section.clone(),
                    },
                )
            })
            .collect();
        let mut engine = Engine {
            sheet: Sheet::new(),
            names: Names::new(entries),
            known: HashMap::new(),
            gone,
            rebound: Vec::new(),
        };

        for (id, _, kind, number, unit, formula, _) in rows {
            let place = places.get(&id).cloned();
            let mut known = Known {
                place: place.clone(),
                unit: unit.clone(),
                ..Known::default()
            };
            let line = match formula {
                Some(stored) => {
                    let place = place.unwrap_or(Place {
                        page: String::new(),
                        section: None,
                    });
                    let given = engine.given_formula(id, &stored, &place);
                    known.stored = Some(stored);
                    known.chosen = unit
                        .as_deref()
                        .filter(|_| kind == crate::variables::KIND_NUMBER)
                        .and_then(|unit| Unit::read(unit).ok().flatten());

                    if let Given::Formula(formula) = &given {
                        known.formula = Some(formula.clone());
                    }

                    Line {
                        id,
                        given,
                        chosen: known.chosen.clone(),
                    }
                }
                None => {
                    let given = match Quantity::read(
                        &format!("{}", number.unwrap_or(0.0)),
                        unit.as_deref().unwrap_or(""),
                    ) {
                        Ok(quantity) => Given::Value(quantity),
                        Err(fault) => Given::Fault(fault),
                    };
                    Line {
                        id,
                        given,
                        chosen: None,
                    }
                }
            };

            engine.known.insert(id, known);
            engine.sheet.set(line);
        }

        engine.sheet.calculate();
        Ok(engine)
    }

    // A formula stored, its names found since bound now; a name still found nowhere says why
    fn given_formula(&mut self, id: i64, stored: &str, place: &Place) -> Given {
        let formula = match Formula::read(stored) {
            Ok(formula) => formula,
            Err(fault) => return Given::Fault(fault),
        };

        if let Ok(settled) = formula.clone().settle() {
            return Given::Formula(settled);
        }

        match bind(&show(&formula, &self.names, place), &self.names, place)
            .and_then(Formula::settle)
        {
            Ok(bound) => {
                self.rebound.push((id, bound.stored()));
                Given::Formula(bound)
            }
            Err(fault) => Given::Fault(fault),
        }
    }

    /// A line's name, a deleted one's too.
    pub fn name(&self, id: i64) -> String {
        self.names
            .entry(id)
            .map(|entry| entry.name.clone())
            .or_else(|| self.gone.get(&id).map(|name| split_name(name).1.to_owned()))
            .unwrap_or_else(|| format!("{{{id}}}"))
    }

    /// Whether a line is one of the project's numbers and tests.
    pub fn knows(&self, id: i64) -> bool {
        self.known.contains_key(&id)
    }

    /// formula_toned
    ///
    /// Args:    id: a line; name: what each name it reads is written as, a block's in colour
    /// Returns: its formula as `formula_text`, its names written so; None for a value given
    pub fn formula_toned(&self, id: i64, name: &dyn Fn(&str) -> String) -> Option<String> {
        let known = self.known.get(&id)?;
        let stored = known.stored.as_ref()?;
        let place = known.place.as_ref()?;

        Some(match Formula::read(stored) {
            Ok(formula) => formula.write(&|read| {
                name(
                    &self
                        .names
                        .spell(read, place)
                        .unwrap_or_else(|| applied_formulas::parse::name_text(&self.name(read))),
                )
            }),
            Err(_) => stored.clone(),
        })
    }

    /// The unit a line's number is in, "" for none.
    pub fn unit(&self, id: i64) -> Option<String> {
        let chosen = self.known.get(&id).and_then(|known| known.chosen.as_ref());

        match self.sheet.outcome(id)? {
            Ok(worth @ Worth::Number(_)) => Some(worth.shown(chosen).unit),
            _ => None,
        }
    }

    /// The formula of a line as a person reads it from its place.
    pub fn formula_text(&self, id: i64) -> Option<String> {
        let known = self.known.get(&id)?;
        let stored = known.stored.as_ref()?;
        let place = known.place.as_ref()?;

        Some(match Formula::read(stored) {
            Ok(formula) => self.spelled(&formula, place),
            Err(_) => stored.clone(),
        })
    }

    // A formula with names, a deleted line's by its last name
    fn spelled(&self, formula: &Formula, place: &Place) -> String {
        formula.write(&|id| {
            self.names
                .spell(id, place)
                .unwrap_or_else(|| applied_formulas::parse::name_text(&self.name(id)))
        })
    }

    /// outcome_json
    ///
    /// Args:    outcome: a line's; chosen: the unit it is shown in
    /// Returns: `{ text, number, unit, value?, test?, cases?, fails? }`, or `{ error, waits?, loop?,
    ///          at? }`
    pub fn outcome_json(&self, outcome: &Outcome, chosen: Option<&Unit>) -> Value {
        match outcome {
            Ok(worth) => {
                let shown = worth.shown(chosen);
                let mut value =
                    json!({ "text": shown.text(), "number": shown.number, "unit": shown.unit });

                match worth {
                    Worth::Test(test) => {
                        value["test"] = json!(test.holds);

                        if let Some(over) = &test.over {
                            value["cases"] = json!(over.cases);
                            value["from"] = json!(over.from);
                            value["letter"] = json!(over.name);
                            value["first"] = json!(over.fails);
                            value["fails"] = json!(over.failed);
                        }
                    }
                    Worth::Number(quantity) => {
                        value["value"] = json!(shown_number(quantity, chosen));
                    }
                }

                value
            }
            Err(fault) => {
                let mut value = json!({ "error": fault.words(&|id| self.name(id)) });

                match fault {
                    Fault::Waits(id) => value["waits"] = json!(id),
                    Fault::Loop(ids) => value["loop"] = json!(ids),
                    Fault::Unreadable { start, end, .. } => value["at"] = json!([start, end]),
                    _ => {}
                }

                value
            }
        }
    }

    /// The result of a line, as `outcome_json` gives it; null for a line that is no number.
    pub fn result(&self, id: i64) -> Value {
        let chosen = self.known.get(&id).and_then(|known| known.chosen.as_ref());

        self.sheet
            .outcome(id)
            .map_or(Value::Null, |outcome| self.outcome_json(outcome, chosen))
    }

    /// The number a line's result is, in the unit it is shown in, when it is one.
    pub fn number(&self, id: i64) -> Option<f64> {
        let chosen = self.known.get(&id).and_then(|known| known.chosen.as_ref());

        match self.sheet.outcome(id)? {
            Ok(Worth::Number(quantity)) => Some(shown_number(quantity, chosen)),
            _ => None,
        }
    }

    /// The lines a line's formula reads.
    pub fn reads(&self, id: i64) -> Vec<i64> {
        self.known
            .get(&id)
            .and_then(|known| known.formula.as_ref())
            .map(Formula::reads)
            .unwrap_or_default()
    }

    /// The lines whose formula reads a line.
    pub fn readers(&self, id: i64) -> Vec<i64> {
        let mut readers: Vec<i64> = self
            .known
            .iter()
            .filter(|(_, known)| {
                known
                    .formula
                    .as_ref()
                    .is_some_and(|formula| formula.reads().contains(&id))
            })
            .map(|(reader, _)| *reader)
            .collect();
        readers.sort_unstable();
        readers
    }

    /// The values given that a line depends on, near or far.
    pub fn given_behind(&self, id: i64) -> Vec<i64> {
        let mut seen = HashSet::new();
        let mut stack = self.reads(id);
        let mut given = Vec::new();

        while let Some(read) = stack.pop() {
            if !seen.insert(read) {
                continue;
            }

            match self.known.get(&read) {
                Some(known) if known.stored.is_none() => given.push(read),
                Some(_) => stack.extend(self.reads(read)),
                None => {}
            }
        }

        given.sort_unstable();
        given
    }

    /// line_of
    ///
    /// Args:    id: a line; input: its value or formula as typed
    /// Returns: the line the engine takes, its formula bound from the line's place
    pub fn line_of(&self, id: i64, input: &str) -> Result<Line, String> {
        let place = self
            .known
            .get(&id)
            .and_then(|known| known.place.clone())
            .unwrap_or(Place {
                page: String::new(),
                section: None,
            });
        self.line_at(id, input, &place)
    }

    // A line as `line_of`, from a place given: one not made yet has none of its own
    fn line_at(&self, id: i64, input: &str, place: &Place) -> Result<Line, String> {
        let chosen = self.known.get(&id).and_then(|known| known.chosen.clone());

        match read_input(input) {
            Input::Number { value, unit } => {
                Quantity::read(&format!("{value}"), unit.as_deref().unwrap_or(""))
                    .map(|quantity| Line::value(id, quantity))
                    .map_err(|fault| fault.plain())
            }
            Input::Colour { .. } => Err("A colour is not calculated".to_owned()),
            Input::Formula(text) => Ok(match bind_some(&text, &self.names, place) {
                Ok(formula) => Line::formula(id, &formula.stored()).in_unit(chosen),
                Err(fault) => Line {
                    id,
                    given: Given::Fault(fault),
                    chosen,
                },
            }),
        }
    }

    /// trial
    ///
    /// Args:    lines: `[{ id, input }]`, values or formulas being typed or dragged; `{ id, input, page }`
    ///          for one not made yet, under an id of the caller's that is no line's, read from the page
    ///          of that title
    /// Returns: `{ results: { id: result } }` for the lines given and those they change; nothing
    ///          is written
    pub fn trial(&self, lines: &[Value]) -> Result<Value, String> {
        let mut given = Vec::new();
        let mut ids = Vec::new();

        for (at, entry) in lines.iter().enumerate() {
            let id = entry
                .get("id")
                .and_then(Value::as_i64)
                .ok_or_else(|| format!("lines[{at}].id: needed"))?;
            let input = entry
                .get("input")
                .and_then(Value::as_str)
                .ok_or_else(|| format!("lines[{at}].input: needed"))?;
            given.push(match entry.get("page").and_then(Value::as_str) {
                Some(page) if !self.knows(id) => self.line_at(
                    id,
                    input,
                    &Place {
                        page: page.to_owned(),
                        section: None,
                    },
                )?,
                _ => self.line_of(id, input)?,
            });
            ids.push(id);
        }

        let mut sheet = self.sheet.clone();

        for line in given {
            sheet.set(line);
        }

        let mut changed = sheet.calculate();
        changed.extend(ids);
        let mut results = serde_json::Map::new();

        for id in changed {
            if let Some(outcome) = sheet.outcome(id) {
                let chosen = self.known.get(&id).and_then(|known| known.chosen.as_ref());
                results.insert(id.to_string(), self.outcome_json(outcome, chosen));
            }
        }

        Ok(json!({ "results": results }))
    }

    /// curve
    ///
    /// Args:    line: a number or a test; of: a value given it depends on; from, to: the range of that value,
    ///          in its unit; count: how many points, 2 to MAX_POINTS
    /// Returns: `{ points: [[x, y, limit]], unit, xUnit, at }`: the line's result for each value (for
    ///          a test, true or false), and
    ///          the other side of the first test that compares the line, both in the line's unit
    ///          (null where there is none), and where the value stands now
    /// Purpose: "Try a range" (item 8): its 200 trials in one request, calculated by the engine that
    ///          calculates the page
    pub fn curve(
        &self,
        line: i64,
        of: i64,
        from: f64,
        to: f64,
        count: usize,
    ) -> Result<Value, String> {
        let known = self.known.get(&of).ok_or("of: not a number given")?;

        if known.stored.is_some() || !from.is_finite() || !to.is_finite() {
            return Err("of: not a number given".to_owned());
        }

        let count = count.clamp(2, MAX_POINTS);
        let x_unit = known
            .unit
            .as_deref()
            .and_then(|unit| Unit::read(unit).ok().flatten())
            .map(Arc::new);
        let y_unit: Option<Unit> = self
            .known
            .get(&line)
            .and_then(|known| known.chosen.clone())
            .or_else(|| match self.sheet.outcome(line) {
                Some(Ok(Worth::Number(quantity))) => quantity.unit(),
                _ => None,
            });
        let at = match self.sheet.outcome(of) {
            Some(Ok(Worth::Number(quantity))) => Some(shown_number(quantity, x_unit.as_deref())),
            _ => None,
        };
        let limit = self.limit_of(line);
        let mut sheet = self.sheet.clone();

        if let Some(limit) = &limit {
            sheet.set(Line {
                id: LIMIT_LINE,
                given: Given::Formula(limit.clone()),
                chosen: None,
            });
        }

        // A test's point is whether it holds there: "Try a range" on a test shows its cases
        let y = |sheet: &Sheet, id: i64| match sheet.outcome(id) {
            Some(Ok(Worth::Number(quantity))) => json!(shown_number(quantity, y_unit.as_ref())),
            Some(Ok(Worth::Test(test))) => json!(test.holds),
            _ => Value::Null,
        };
        let mut points = Vec::with_capacity(count);

        for step in 0..count {
            let x = from + (to - from) * step as f64 / (count - 1) as f64;
            let quantity = match &x_unit {
                Some(unit) => Quantity::of(x, unit),
                None => Quantity::plain(x),
            };
            sheet.set(Line::value(of, quantity));
            sheet.calculate();
            points.push(json!([x, y(&sheet, line), y(&sheet, LIMIT_LINE)]));
        }

        Ok(json!({
            "points": points,
            "unit": y_unit.map(|unit| unit.text()).unwrap_or_default(),
            "xUnit": x_unit.map(|unit| unit.text()).unwrap_or_default(),
            "at": at,
            "limit": limit.is_some(),
        }))
    }

    // The other side of the first test that compares the line with something: `bend < L / 100`
    // gives L / 100
    fn limit_of(&self, line: i64) -> Option<Formula> {
        self.readers(line).into_iter().find_map(|reader| {
            let formula = self.known.get(&reader)?.formula.as_ref()?;

            match &formula.root {
                Node::Binary(Op::Cmp(_), left, right) if formula.over.is_none() => {
                    let other = match (left.as_ref(), right.as_ref()) {
                        (Node::Ref(Ref::Id(id)), other) if *id == line => other,
                        (other, Node::Ref(Ref::Id(id))) if *id == line => other,
                        _ => return None,
                    };

                    Some(Formula {
                        root: other.clone(),
                        over: None,
                    })
                }
                _ => None,
            }
        })
    }
}

// The line of the curve's limit, an id no line has
const LIMIT_LINE: i64 = -1;

/// The number a quantity is in the unit it is shown in, or in the unit chosen.
pub fn shown_number(quantity: &Quantity, chosen: Option<&Unit>) -> f64 {
    match chosen.cloned().or_else(|| quantity.unit()) {
        Some(unit) => (quantity.value - unit.offset) / unit.factor,
        None => quantity.value,
    }
}

/// bind_input
///
/// Args:    connection; names: the project's, read once for a whole set (read here when None);
///          text: a formula as typed; home, group: where its line is
/// Returns: the formula as stored, with the ids of the lines it found; a formula that cannot be read
///          is kept as typed, and says why when it is calculated
pub fn bind_input(
    connection: &Connection,
    names: Option<&Names>,
    text: &str,
    home: i64,
    group: &str,
) -> Result<String, DbError> {
    let loaded;
    let names = match names {
        Some(names) => names,
        None => {
            loaded = Engine::load(connection)?;
            &loaded.names
        }
    };
    let page: String = connection
        .query_row("SELECT title FROM page WHERE id = ?1", [home], |row| {
            row.get(0)
        })
        .optional()?
        .unwrap_or_default();
    let place = Place {
        page,
        section: (!group.is_empty()).then(|| group.to_owned()),
    };

    Ok(match bind_some(text, names, &place) {
        Ok(formula) => formula.stored(),
        Err(_) => text.to_owned(),
    })
}

/// recalculate
///
/// Args:    connection: in a write transaction
/// Returns: the lines calculated, and the last change logged on a brick that follows a number whose
///          result changed (0 for none)
/// Purpose: after each write: a formula's result is written in its row and on its followers
pub fn recalculate(connection: &Connection) -> Result<(Engine, i64), DbError> {
    let engine = Engine::load(connection)?;

    for (id, stored) in &engine.rebound {
        connection.execute(
            "UPDATE variable SET formula = ?2 WHERE id = ?1",
            params![id, stored],
        )?;
    }

    type Row = (i64, Option<f64>, Option<String>);
    let numbers: Vec<Row> = connection
        .prepare_cached(
            "SELECT id, number, result_unit FROM variable WHERE kind = 1 AND formula IS NOT NULL",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    let mut seq = 0;

    for (id, before, before_unit) in numbers {
        let Some(now) = engine.number(id) else {
            continue;
        };
        let unit = engine.unit(id).unwrap_or_default();
        let same = before.is_some_and(|before| (before - now).abs() <= 1e-12 * now.abs().max(1.0))
            && before_unit.as_deref().unwrap_or("") == unit;

        if !same {
            connection.execute(
                "UPDATE variable SET number = ?2, result_unit = ?3 WHERE id = ?1",
                params![id, now, unit],
            )?;
            seq = seq.max(crate::variables::write_followers(
                connection,
                id,
                &json!(now),
            )?);
        }
    }

    // What the blocks show (docs/specs/formulas.md, step 3)
    seq = seq.max(crate::blocks::write_blocks(connection, &engine)?);

    Ok((engine, seq))
}

/// sections_json
///
/// Args:    connection
/// Returns: the variables pages' sections, `[{ id, page, title, ord, calculation, prefabs }]`, in
///          their order
pub fn sections_json(connection: &Connection) -> Result<Value, DbError> {
    let sections: Vec<Value> = connection
        .prepare_cached(
            "SELECT id, page, title, ord, calculation, prefabs FROM variable_section
             ORDER BY page, ord, id",
        )?
        .query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "page": row.get::<_, i64>(1)?,
                "title": row.get::<_, String>(2)?,
                "ord": row.get::<_, i64>(3)?,
                "calculation": row.get::<_, i64>(4)? == 1,
                "prefabs": row.get::<_, i64>(5)? == 1,
            }))
        })?
        .collect::<Result<_, _>>()?;

    Ok(Value::Array(sections))
}

/// set_sections
///
/// Args:    connection: in a write transaction; body: `{ sections?: [{ id?, page, title?, ord?,
///          calculation?, prefabs? }], deleteSections?: [ids] }`: a section with an id it does not
///          have yet is made with it (an undo); a title changed renames its lines' groups
/// Returns: the sections made, by the order given
pub fn set_sections(connection: &Connection, body: &Value) -> Result<Vec<i64>, DbError> {
    let mut made = Vec::new();

    for id in body
        .get("deleteSections")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_i64)
    {
        let holds: i64 = connection.query_row(
            "SELECT count(*) FROM variable WHERE section = ?1",
            [id],
            |row| row.get(0),
        )?;

        if holds > 0 {
            return Err(refused(
                "deleteSections: a section with lines; delete them first",
            ));
        }

        connection.execute("DELETE FROM variable_section WHERE id = ?1", [id])?;
    }

    for (at, entry) in body
        .get("sections")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
    {
        let fault = |message: &str| refused(format!("sections[{at}]: {message}"));
        let title = match entry.get("title") {
            None => None,
            Some(title) => {
                let title = title
                    .as_str()
                    .ok_or_else(|| fault("title: not a text"))?
                    .trim();

                if title.chars().count() > 80 || title.contains('/') {
                    return Err(fault("title: up to 80 characters, without \"/\""));
                }

                Some(title.to_owned())
            }
        };
        let id = entry.get("id").and_then(Value::as_i64);
        let known = match id {
            Some(id) => section_of(connection, id)?,
            None => None,
        };
        let flag = |key: &str| entry.get(key).and_then(Value::as_bool).map(i64::from);

        let id = match known {
            Some((page, before)) => {
                let id = id.unwrap_or(0);

                if let Some(title) = title.filter(|title| *title != before) {
                    rename_section(connection, id, page, &before, &title)
                        .map_err(|error| fault(&error))??;
                }

                id
            }
            None => {
                let page = entry
                    .get("page")
                    .and_then(Value::as_i64)
                    .ok_or_else(|| fault("page: needed"))?;

                let there: bool = connection.query_row(
                    "SELECT EXISTS (SELECT 1 FROM page WHERE id = ?1)",
                    [page],
                    |row| row.get(0),
                )?;

                if !there {
                    return Err(fault("page: no such page"));
                }

                let title = title.unwrap_or_default();
                let taken: bool = connection.query_row(
                    "SELECT EXISTS (SELECT 1 FROM variable_section WHERE page = ?1 AND title = ?2)",
                    params![page, title],
                    |row| row.get(0),
                )?;

                if taken {
                    return Err(fault("title: the page has a section of that title"));
                }

                let ord: i64 = connection.query_row(
                    "SELECT coalesce(max(ord) + 1, 0) FROM variable_section WHERE page = ?1",
                    [page],
                    |row| row.get(0),
                )?;
                connection.execute(
                    "INSERT INTO variable_section (id, page, title, ord) VALUES (?1, ?2, ?3, ?4)",
                    params![id, page, title, ord],
                )?;
                let made_id = connection.last_insert_rowid();
                made.push(made_id);
                made_id
            }
        };

        if let Some(ord) = entry.get("ord").and_then(Value::as_i64) {
            connection.execute(
                "UPDATE variable_section SET ord = ?2 WHERE id = ?1",
                params![id, ord],
            )?;
        }

        for key in ["calculation", "prefabs"] {
            if let Some(on) = flag(key) {
                connection.execute(
                    &format!("UPDATE variable_section SET {key} = ?2 WHERE id = ?1"),
                    params![id, on],
                )?;
            }
        }
    }

    Ok(made)
}

// A section renamed: its lines' whole names follow
fn rename_section(
    connection: &Connection,
    id: i64,
    page: i64,
    before: &str,
    title: &str,
) -> Result<Result<(), DbError>, String> {
    let taken: bool = connection
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM variable_section WHERE page = ?1 AND title = ?2)",
            params![page, title],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if taken {
        return Err("title: the page has a section of that title".to_owned());
    }

    Ok((|| -> Result<(), DbError> {
        connection.execute(
            "UPDATE variable_section SET title = ?2 WHERE id = ?1",
            params![id, title],
        )?;
        let lines: Vec<(i64, String)> = connection
            .prepare("SELECT id, name FROM variable WHERE section = ?1")?
            .query_map([id], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;

        for (line, name) in lines {
            let (group, own) = split_name(&name);
            debug_assert_eq!(group, before);
            connection.execute(
                "UPDATE variable SET name = ?2 WHERE id = ?1",
                params![line, whole_name(title, own)],
            )?;
        }

        Ok(())
    })())
}

/// has_lines
///
/// Args:    connection; page: a page's id
/// Returns: whether any line or section is on it: a variables page's, or a whiteboard's blocks'
pub fn has_lines(connection: &Connection, page: i64) -> Result<bool, DbError> {
    Ok(connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM variable WHERE home = ?1)
             OR EXISTS (SELECT 1 FROM variable_section WHERE page = ?1)",
        [page],
        |row| row.get(0),
    )?)
}

/// take_page
///
/// Args:    connection: in a write transaction; page: a variables page being deleted
/// Returns: its sections, its lines (as `set_variables` makes them again) and the links they had,
///          once they are deleted: what is drawn with them keeps its last values
pub fn take_page(connection: &Connection, page: i64) -> Result<Value, DbError> {
    let sections = sections_json(connection)?
        .as_array()
        .map(|sections| {
            sections
                .iter()
                .filter(|section| section.get("page").and_then(Value::as_i64) == Some(page))
                .cloned()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let lines: Vec<Value> = crate::variables::read_variables(connection)?
        .iter()
        .filter(|variable| variable.home == Some(page))
        .map(crate::variables::Variable::stored_json)
        .collect();
    let ids: Vec<i64> = lines
        .iter()
        .filter_map(|line| line.get("id").and_then(Value::as_i64))
        .collect();
    let done = crate::variables::set_variables(connection, &json!({ "delete": ids }))?;
    connection.execute("DELETE FROM variable_section WHERE page = ?1", [page])?;

    Ok(json!({
        "sections": sections,
        "variables": lines,
        "links": done.links.iter().map(|(brick, field, variable)| json!({ "brick": brick, "field": field, "variable": variable })).collect::<Vec<_>>(),
    }))
}

/// give_back
///
/// Args:    connection: in a write transaction; page: a variables page given back; lines: what
///          `take_page` gave
/// Returns: once its sections, its lines and their links are there again
pub fn give_back(connection: &Connection, page: i64, lines: &Value) -> Result<(), DbError> {
    let sections: Vec<Value> = lines
        .get("sections")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|section| {
            let mut section = section.clone();
            section["page"] = json!(page);
            section
        })
        .collect();
    set_sections(connection, &json!({ "sections": sections }))?;
    let variables: Vec<Value> = lines
        .get("variables")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|line| {
            let mut line = line.clone();
            line["home"] = json!(page);
            line
        })
        .collect();
    crate::variables::set_variables(connection, &json!({ "variables": variables }))?;
    let links: Vec<crate::variables::Link> = lines
        .get("links")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|link| {
            Some((
                link.get("brick")?.as_i64()?,
                link.get("field")?.as_str()?.to_owned(),
                link.get("variable")?.as_i64(),
            ))
        })
        .collect();
    crate::variables::set_links(connection, &links)?;

    Ok(())
}

/// uses_of_page
///
/// Args:    connection; page: a variables page
/// Returns: `{ lines, objects, formulas }`: how many lines it holds, how many objects follow them,
///          and how many formulas of other pages read them (item 18)
pub fn uses_of_page(connection: &Connection, page: i64) -> Result<Value, DbError> {
    let ids: Vec<i64> = connection
        .prepare("SELECT id FROM variable WHERE home = ?1")?
        .query_map([page], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut objects = 0;

    for id in &ids {
        objects += crate::variables::linked_bricks(connection, *id, None)?.len();
    }

    let engine = Engine::load(connection)?;
    let own: HashSet<i64> = ids.iter().copied().collect();
    let homes: HashMap<i64, Option<i64>> = connection
        .prepare("SELECT id, home FROM variable")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let formulas: HashSet<i64> = ids
        .iter()
        .flat_map(|id| engine.readers(*id))
        .filter(|reader| {
            !own.contains(reader) && homes.get(reader).copied().flatten() != Some(page)
        })
        .collect();

    Ok(json!({ "lines": ids.len(), "objects": objects, "formulas": formulas.len() }))
}
