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

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::sync::{Arc, Mutex, PoisonError};

use applied_contracts::brick::parse_hex;
use applied_formulas::parse::{Node, Op, Ref};
use applied_formulas::plot::Sight;
use applied_formulas::sheet::Given;
use applied_formulas::{
    Entry, Fault, Formula, Line, Names, Outcome, Place, Quantity, Sheet, Unit, Value as Worth,
    bind, bind_typed, show,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::changes::BatchError;
use crate::db::DbError;

/// The kind of a test, as stored (the others are in variables.rs).
pub const KIND_TEST: i64 = 3;
/// The most points a curve has.
pub const MAX_POINTS: usize = 400;
/// The most values of a list its result sends: its row shows the first ones and draws them as a spark line.
pub const LIST_SENT: usize = 200;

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

/// The sections a variables page is offered in: one is for anything, the others say what they are for.
pub const OFFERED: [&str; 3] = ["Constants", "Sizes", "Colours"];

/// offer_sections
///
/// Args:    connection: in a write transaction; home: a variables page
/// Returns: once a page without any section has the three offered (docs/specs/formulas-for-people.md,
///          item 48), made with its first line: one nobody wrote on stays empty
pub fn offer_sections(connection: &Connection, home: i64) -> Result<(), DbError> {
    let any: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM variable_section WHERE page = ?1)",
        [home],
        |row| row.get(0),
    )?;

    if !any {
        for title in OFFERED {
            section_for(connection, home, title)?;
        }
    }

    Ok(())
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
    let whole = text.trim();
    let text = &ungrouped(whole);

    if let Some(formula) = whole.strip_prefix('=') {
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
        _ => Input::Formula(whole.to_owned()),
    }
}

// A value typed with its thousands apart, "25 000 kg" or "1,200", without them: figures grouped by three
// alone, as "2,5" is two and a half
fn ungrouped(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let digits = |mut at: usize| {
        while chars.get(at).is_some_and(char::is_ascii_digit) {
            at += 1;
        }

        at
    };
    let start = usize::from(matches!(chars.first(), Some('-' | '−' | '+')));
    let first = digits(start);

    if first == start || first - start > 3 || chars[start] == '0' {
        return text.to_owned();
    }

    let mut kept: String = chars[..first].iter().collect();
    let mut at = first;

    if let Some(sign @ (' ' | '\u{a0}' | '\u{202f}' | '\u{2009}' | ',')) = chars.get(first) {
        while chars.get(at) == Some(sign) && digits(at + 1) == at + 4 {
            kept.extend(&chars[at + 1..at + 4]);
            at += 4;
        }
    }

    kept.extend(&chars[at..]);
    kept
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

        // f(x) = x^2: the line f, whose formula is the function x -> x^2
        if let Some((name, letters)) = Formula::head(left.trim()) {
            let letters = match letters.as_slice() {
                [one] => one.clone(),
                _ => format!("({})", letters.join("; ")),
            };
            return (Some(name), format!("{letters} -> {}", right.trim()));
        }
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

// Whether a formula starts as a function does, its letters then its arrow: "x -> …", "(a; b) -> …". A line
// typed is kept so until it is bound, which may read lines that call it
fn lambda_head(text: &str) -> bool {
    let Some((head, _)) = text.split_once("->") else {
        return false;
    };
    let head = head.trim();
    let inside = head
        .strip_prefix('(')
        .and_then(|rest| rest.strip_suffix(')'))
        .unwrap_or(head);

    inside.split([';', ',']).all(|letter| {
        let letter = letter.trim();
        letter.chars().next().is_some_and(char::is_alphabetic)
            && letter.chars().all(|c| c.is_alphanumeric() || c == '_')
    })
}

/// Whether a formula ends in true or false, and so is a test.
pub fn is_test(formula: &Formula) -> bool {
    formula.is_test()
}

/// A line as the engine knows it beside the sheet.
#[derive(Debug, Clone, Default)]
struct Known {
    place: Option<Place>,
    /// Its formula as stored, or its unit given.
    stored: Option<String>,
    /// That formula read, once for all that is asked of it; None when it cannot be, or is only written.
    read: Option<Formula>,
    unit: Option<String>,
    chosen: Option<Unit>,
    formula: Option<Formula>,
    /// Whether it is calculated without units.
    loose: bool,
    /// Whether it is only written: its formula is as typed, and has no value.
    written: bool,
    /// How its result is shown when it is known exactly: 0 both ways, 1 exact, 2 as a number.
    form: i64,
}

/// The lines last calculated, whatever the project: a line that is the same and reads the same is worth the same, so
/// each reading of a project goes on from the one before (`Sheet::resume`) instead of drawing all its plots again.
static LAST: Mutex<Option<Last>> = Mutex::new(None);

// What the lines are worth as they are sent and shown (`Engine::result`), by their ids
type Told = Arc<Mutex<HashMap<i64, Arc<Value>>>>;

// The lines last calculated, what was said of them, and what that reads beside the sheet: the numbers' sign, and
// each line's name, title and tolerance as one number
struct Last {
    sheet: Sheet,
    told: Told,
    comma: bool,
    said_with: HashMap<i64, u64>,
}

/// calculate
///
/// Args:    sheet: lines, some of them changed
/// Returns: those whose outcome changed (`Sheet::calculate`), the time it took and the lines it really calculated kept
///          while a session is recorded (docs/specs/session-recorder.md); a call that found nothing to do is no step
pub fn calculate(sheet: &mut Sheet) -> Vec<i64> {
    let mut step = crate::trace::mark("formulas calculate");
    let changed = sheet.calculate();
    step.count("lines", sheet.calculated());

    if sheet.calculated() == 0 && step.elapsed_ms() < 1.0 {
        step.forget();
    }

    changed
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
    /// What a line is shown as when that is not its name: "" for a box without a title.
    titles: HashMap<i64, String>,
    /// Whether the blocks write their numbers with a comma.
    pub comma: bool,
    /// The arrows that carry a value, and the totals the blocks read (crate::flows).
    pub flows: crate::flows::Flows,
    /// What each value given may be off by, as typed (crate::cases).
    tolerances: HashMap<i64, applied_formulas::doubt::Tolerance>,
    /// The copies of the calculations: each one's lines by the line they follow, and those that are its
    /// own inputs.
    copies: Vec<(HashMap<i64, i64>, HashSet<i64>)>,
    /// The formulas whose names were found since they were stored, to store again with ids.
    pub rebound: Vec<(i64, String)>,
    /// Those kept as typed, for they could not be read then, that can be now: to store as any other.
    pub reread: Vec<(i64, String)>,
    /// What the lines are worth, as `result` said it: a write asks each twice, for the blocks and for its answer.
    told: Told,
}

thread_local! {
    // The lines a write has calculated, for the answer it ends with (`expect_engine`)
    static HANDED: RefCell<Handed> = const { RefCell::new(Handed::Unwanted) };
}

enum Handed {
    Unwanted,
    Wanted,
    // With what they were read from (`digest`)
    Given(u64, Box<Engine>),
}

/// expect_engine
///
/// Returns: once the next lines calculated on this thread are kept for `handed_engine`, any of before forgotten
/// Purpose: a write calculates the lines, then answers with them: they are not calculated again for that
pub fn expect_engine() {
    HANDED.with(|handed| *handed.borrow_mut() = Handed::Wanted);
}

/// hand_engine
///
/// Args:    connection; engine: what `recalculate` has just given
/// Returns: once it is kept, when the write expects one; not when it stored a formula again, which its lines then do
///          not know
pub fn hand_engine(connection: &Connection, engine: Engine) -> Result<(), DbError> {
    if HANDED.with(|handed| matches!(*handed.borrow(), Handed::Unwanted)) {
        return Ok(());
    }

    let kept = if engine.rebound.is_empty() && engine.reread.is_empty() {
        Handed::Given(digest(connection)?, Box::new(engine))
    } else {
        Handed::Wanted
    };
    HANDED.with(|handed| *handed.borrow_mut() = kept);

    Ok(())
}

/// handed_engine
///
/// Args:    digest: of the project now
/// Returns: the lines the write calculated, None when it did not or changed since what they are read from
pub fn handed_engine(digest: u64) -> Option<Engine> {
    match HANDED.with(|handed| handed.replace(Handed::Unwanted)) {
        Handed::Given(of, engine) if of == digest => Some(*engine),
        _ => None,
    }
}

/// Tried
///
/// Usage:  what Engine::trial finds.
/// Fields: results (`{ id: result }`, as JSON); on_blocks (the same, of the lines some block shows alone);
///         carried (the arrows whose value changes, each with the line that gives it and its result)
pub struct Tried {
    pub results: String,
    pub on_blocks: Value,
    pub carried: Vec<(i64, Option<i64>, Value)>,
}

impl Engine {
    /// load
    ///
    /// Args:    connection
    /// Returns: every number and test of the project, calculated
    pub fn load(connection: &Connection) -> Result<Engine, DbError> {
        Self::load_typed(connection, None)
    }

    /// load_typed
    ///
    /// Args:    connection; typed: a line and the block it is typed in, when it may read what that block's
    ///          arrows bring: it may not be a line yet
    /// Returns: as `load`
    pub fn load_typed(
        connection: &Connection,
        typed: Option<(i64, i64)>,
    ) -> Result<Engine, DbError> {
        let mut engine = Self::read(connection, typed)?;
        crate::flows::set_flows(connection, &mut engine)?;
        let said_with = engine.said_with();
        let mut last = LAST.lock().unwrap_or_else(PoisonError::into_inner);

        if let Some(last) = last.as_ref() {
            engine.sheet.resume(&last.sheet);

            if last.comma == engine.comma {
                engine.told = engine.still_told(last, &said_with);
            }
        }

        calculate(&mut engine.sheet);
        *last = Some(Last {
            sheet: engine.sheet.clone(),
            told: engine.told.clone(),
            comma: engine.comma,
            said_with,
        });
        Ok(engine)
    }

    /// load_afresh
    ///
    /// Args:    connection
    /// Returns: as `load`, everything calculated and said again, whatever was before: what `load` must always equal
    /// Purpose: the tests compare the two
    pub fn load_afresh(connection: &Connection) -> Result<Engine, DbError> {
        let mut engine = Self::read(connection, None)?;
        crate::flows::set_flows(connection, &mut engine)?;
        engine.sheet.calculate();
        Ok(engine)
    }

    // What the result of a line says of others beside what they are worth: how each is called, and its tolerance
    fn said_with(&self) -> HashMap<i64, u64> {
        use std::hash::{Hash, Hasher};

        let mut hashers: HashMap<i64, std::hash::DefaultHasher> = HashMap::new();

        for id in self.known.keys() {
            if let Some(entry) = self.names.entry(*id) {
                entry.name.hash(hashers.entry(*id).or_default());
            }
        }

        for (id, title) in &self.titles {
            (1u8, title).hash(hashers.entry(*id).or_default());
        }

        for (id, name) in &self.gone {
            (2u8, name).hash(hashers.entry(*id).or_default());
        }

        for (id, tolerance) in &self.tolerances {
            (3u8, format!("{tolerance:?}")).hash(hashers.entry(*id).or_default());
        }

        hashers
            .into_iter()
            .map(|(id, hasher)| (id, hasher.finish()))
            .collect()
    }

    // What was said of the lines the change does not reach, asked before they are calculated. The arrows' values and
    // totals, whose ids are given anew at each reading, are counted as changed, and so is all that reads them
    fn still_told(&self, last: &Last, said_with: &HashMap<i64, u64>) -> Told {
        let mut changed: Vec<i64> = said_with
            .iter()
            .filter(|(id, now)| last.said_with.get(id) != Some(now))
            .map(|(id, _)| *id)
            .collect();
        changed.extend(
            last.said_with
                .keys()
                .filter(|id| !said_with.contains_key(id)),
        );
        changed.extend(self.sheet.ids().filter(|id| *id < 0));

        let reached = self.sheet.reached(&changed);
        let told = last.told.lock().unwrap_or_else(PoisonError::into_inner);

        Arc::new(Mutex::new(
            told.iter()
                .filter(|(id, _)| !reached.contains(id))
                .map(|(id, said)| (*id, said.clone()))
                .collect(),
        ))
    }

    /// bound
    ///
    /// Args:    connection
    /// Returns: the lines with their names and formulas, nothing calculated
    /// Purpose: a name looked for, a formula bound or its unknown letters listed: done for each block of a write,
    ///          where calculating every line each time took a second with a thousand plots
    pub fn bound(connection: &Connection) -> Result<Engine, DbError> {
        Self::read(connection, None)
    }

    // The lines as they are kept, before any is calculated
    fn read(connection: &Connection, typed: Option<(i64, i64)>) -> Result<Engine, DbError> {
        type Row = (
            i64,
            String,
            i64,
            Option<f64>,
            Option<String>,
            Option<String>,
            String,
            Option<String>,
            bool,
            bool,
            Option<String>,
            i64,
        );
        let rows: Vec<Row> = connection
            .prepare_cached(
                "SELECT variable.id, variable.name, variable.kind, variable.number, variable.unit,
                        variable.formula, coalesce(page.title, ''), variable.title, variable.loose,
                        variable.written, variable.view, variable.form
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
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                    row.get(11)?,
                ))
            })?
            .collect::<Result<_, _>>()?;
        let gone: HashMap<i64, String> = connection
            .prepare_cached("SELECT id, name FROM variable_deleted")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let entries: Vec<Entry> = rows
            .iter()
            .map(|(id, name, _, _, _, _, page, ..)| {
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
        let titles: HashMap<i64, String> = rows
            .iter()
            .filter_map(|row| Some((row.0, row.7.clone()?)))
            .collect();
        let unnamed = titles
            .iter()
            .filter(|(_, title)| title.is_empty())
            .map(|(id, _)| *id)
            .collect();
        // The lines that are functions, f(x) = x^2 or g = f', which a bracket right after calls
        let functions: HashSet<i64> = rows
            .iter()
            .filter(|row| {
                row.5.as_deref().is_some_and(|stored| {
                    (stored.contains("->")
                        || Formula::may_give_function(stored)
                        || stored.trim_end().ends_with(['\'', '′', '″']))
                        && (lambda_head(stored)
                            || Formula::read(stored).is_ok_and(|formula| formula.is_function()))
                })
            })
            .map(|row| row.0)
            .collect();
        let mut engine = Engine {
            sheet: Sheet::new(),
            names: Names::new(entries)
                .with(crate::boxes::groups(connection)?, unnamed)
                .with_functions(functions),
            known: HashMap::new(),
            gone,
            titles,
            comma: crate::boxes::comma(connection)?,
            flows: crate::flows::Flows::load(connection, typed)?,
            tolerances: crate::cases::tolerances(connection)?,
            copies: copies_of(connection)?,
            rebound: Vec::new(),
            reread: Vec::new(),
            told: Told::default(),
        };

        for (id, _, kind, number, unit, formula, _, _, loose, written, view, form) in rows {
            // An empty formula is a value nobody has filled yet
            let formula = formula.filter(|formula| !formula.is_empty());
            let place = places.get(&id).cloned();
            let mut known = Known {
                place: place.clone(),
                unit: unit.clone(),
                loose,
                written,
                form,
                ..Known::default()
            };
            let line = match formula {
                Some(stored) if written => {
                    known.stored = Some(stored);

                    Line {
                        id,
                        given: Given::Fault(Fault::Written),
                        chosen: None,
                        loose: false,
                    }
                }
                Some(stored) => {
                    let place = place.unwrap_or(Place {
                        page: String::new(),
                        section: None,
                    });
                    let read = Formula::read(&stored).ok();
                    let given =
                        engine.given_formula(connection, id, &stored, read.clone(), &place)?;
                    known.read = read;
                    // One read again shows as it will be stored
                    known.stored = match engine.reread.last() {
                        Some((last, text)) if *last == id => {
                            known.read = Formula::read(text).ok();
                            Some(text.clone())
                        }
                        _ => Some(stored),
                    };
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
                        loose,
                    }
                }
                None => {
                    let given = match number.map(|number| {
                        Quantity::read(&format!("{number}"), unit.as_deref().unwrap_or(""))
                    }) {
                        Some(Ok(quantity)) => Given::Value(quantity),
                        Some(Err(fault)) => Given::Fault(fault),
                        None => Given::Fault(Fault::Empty),
                    };
                    Line {
                        id,
                        given,
                        chosen: None,
                        loose: false,
                    }
                }
            };

            engine.known.insert(id, known);
            engine.sheet.set(line);

            if let Some(view) = view.as_deref().and_then(crate::variables::read_view) {
                engine.sheet.set_view(id, Some(view));
            }
        }

        Ok(engine)
    }

    // A formula stored, and read, its names found since bound now; a name still found nowhere says why. One the strict reader does
    // not take was kept as typed (variables.rs, bind_formula): it is read as it was typed, so that it says what the trial
    // said, and is calculated once what it lacked is made
    fn given_formula(
        &mut self,
        connection: &Connection,
        id: i64,
        stored: &str,
        read: Option<Formula>,
        place: &Place,
    ) -> Result<Given, DbError> {
        let formula = match read {
            Some(formula) => formula,
            None => {
                return Ok(match self.read_typed(stored, id, place) {
                    Ok((bound, settled)) => {
                        self.reread.push((id, bound.stored()));
                        Given::Formula(expanded(connection, settled, id)?)
                    }
                    Err(fault) => Given::Fault(fault),
                });
            }
        };
        let formula = self.flows.with_totals(formula, id);

        if let Ok(settled) = formula.clone().settle() {
            return Ok(Given::Formula(expanded(connection, settled, id)?));
        }

        Ok(
            match bind(&show(&formula, &self.names, place), &self.names, place).and_then(|bound| {
                let settled = self.flows.with_totals(bound.clone(), id).settle()?;
                Ok((bound, settled))
            }) {
                Ok((bound, settled)) => {
                    self.rebound.push((id, bound.stored()));
                    Given::Formula(expanded(connection, settled, id)?)
                }
                Err(fault) => Given::Fault(fault),
            },
        )
    }

    // A formula as typed: as it is stored, and with every name found, ready to be calculated. A name found nowhere is
    // said with the one it looks like
    fn read_typed(&self, text: &str, id: i64, place: &Place) -> Result<(Formula, Formula), Fault> {
        let bound = bind_typed(text, &self.names, place, false)?;
        let settled = self.flows.with_totals(bound.clone(), id).settle();

        match settled {
            Ok(settled) => Ok((bound, settled)),
            Err(fault) => Err(bind_typed(text, &self.names, place, true)
                .err()
                .unwrap_or(fault)),
        }
    }

    /// Where a line is, for the names its formula reads.
    pub fn place_of(&self, id: i64) -> Place {
        self.known
            .get(&id)
            .and_then(|known| known.place.clone())
            .unwrap_or(Place {
                page: String::new(),
                section: None,
            })
    }

    /// The unit chosen for a line's result.
    pub fn chosen(&self, id: i64) -> Option<Unit> {
        self.known.get(&id).and_then(|known| known.chosen.clone())
    }

    /// The value an arrow carries, as `outcome_json` gives it.
    pub fn flow_result(&self, flow: &crate::flows::Flow) -> Value {
        self.sheet
            .outcome(flow.line)
            .map_or(Value::Null, |outcome| {
                self.outcome_json(outcome, flow.chosen.as_ref())
            })
    }

    /// A line's name, a deleted one's too.
    pub fn name(&self, id: i64) -> String {
        self.names
            .entry(id)
            .map(|entry| entry.name.clone())
            .or_else(|| self.flows.name(id).cloned())
            .or_else(|| self.gone.get(&id).map(|name| split_name(name).1.to_owned()))
            .unwrap_or_else(|| format!("{{{id}}}"))
    }

    // What a plot calls a line it draws: its title, or its name when it has none
    fn said(&self, id: i64) -> String {
        let title = self.title(id);

        if title.is_empty() {
            self.name(id)
        } else {
            title
        }
    }

    /// What the blocks and the formulas show a line as: its title, "" for a box without one.
    pub fn title(&self, id: i64) -> String {
        self.titles
            .get(&id)
            .cloned()
            .unwrap_or_else(|| self.name(id))
    }

    /// called
    ///
    /// Args:    id: a line; results: a trial's, by the lines' ids
    /// Returns: its title, or what it is worth when it has none: "12 kg"
    pub fn called(&self, id: i64, results: &serde_json::Map<String, Value>) -> String {
        let title = self.title(id);

        if !title.is_empty() {
            return title;
        }

        let key = id.to_string();
        let known;
        let result = match results.get(&key) {
            Some(result) => result,
            None => {
                known = self.sheet.outcome(id).map_or(Value::Null, |outcome| {
                    self.outcome_json(
                        outcome,
                        self.known.get(&id).and_then(|known| known.chosen.as_ref()),
                    )
                });
                &known
            }
        };

        match result.get("text").and_then(Value::as_str) {
            Some(text) => text.to_owned(),
            None => "?".to_owned(),
        }
    }

    // A line as an error names it
    fn told(&self, id: i64) -> String {
        match self.title(id) {
            title if title.is_empty() => "a box without a title".to_owned(),
            title => title,
        }
    }

    /// Whether a line is one of the project's numbers and tests.
    pub fn knows(&self, id: i64) -> bool {
        self.known.contains_key(&id)
    }

    /// set_line
    ///
    /// Args:    id: a line; results: a trial's, by the lines' ids; before: what is written before it, "Q = "
    /// Returns: its formula laid out as a block's line holds it (crate::formulas_set), and as a person types
    ///          it, a box without a title by its value; None for a value given
    pub fn set_line(
        &self,
        id: i64,
        results: &serde_json::Map<String, Value>,
        before: &str,
    ) -> Option<(Arc<str>, String)> {
        let (pieces, typed) = self.pieces(id, results)?;

        Some((
            crate::formulas_set::set_text(&format!("{before}{pieces}"), self.comma),
            format!("{}{typed}", if before.is_empty() { "= " } else { before }),
        ))
    }

    /// pieces
    ///
    /// Args:    id, results: as set_line's
    /// Returns: its formula to lay out, what it reads written as pieces, and as a person types it, on one line
    pub fn pieces(
        &self,
        id: i64,
        results: &serde_json::Map<String, Value>,
    ) -> Option<(String, String)> {
        // What it reads goes whole, whatever its name is made of; on paper a name's page is left out
        let pieces = self.written(id, &|read, _| {
            applied_formulas::lex::piece(read, &self.called(read, results))
        })?;
        let typed = self.written(id, &|read, place| match self.titles.get(&read) {
            Some(_) => self.called(read, results),
            None => self.spell(read, place),
        })?;

        Some((pieces, typed.replace('\n', " ")))
    }

    /// Whether a line's formula draws a plot, once the letters it reads are known.
    pub fn plots(&self, id: i64) -> bool {
        self.known.get(&id).is_some_and(|known| {
            !known.written && known.read.as_ref().is_some_and(Formula::is_plot)
        })
    }

    /// How a line's result is shown when it is known exactly: 0 both ways, 1 exact, 2 as a number.
    pub fn form(&self, id: i64) -> i64 {
        self.known.get(&id).map_or(0, |known| known.form)
    }

    /// Whether a line is a formula only written.
    pub fn only_written(&self, id: i64) -> bool {
        self.known.get(&id).is_some_and(|known| known.written)
    }

    /// unknown
    ///
    /// Args:    id: a line
    /// Returns: the letters its formula reads that nobody has made (applied_formulas::unknown)
    pub fn unknown(&self, id: i64) -> Vec<String> {
        let Some(known) = self.known.get(&id).filter(|known| !known.written) else {
            return Vec::new();
        };

        match (&known.read, &known.place) {
            (Some(formula), Some(place)) => applied_formulas::unknown(formula, &self.names, place),
            _ => Vec::new(),
        }
    }

    /// typed_text
    ///
    /// Args:    id: a line
    /// Returns: its formula as its field shows it to be changed: as a person types it, a line whose title is
    ///          not its name written as a piece that keeps which one it is
    pub fn typed_text(&self, id: i64) -> Option<String> {
        self.written(id, &|read, place| match self.titles.get(&read) {
            Some(_) => applied_formulas::lex::piece(read, &self.called(read, &Default::default())),
            None => self.spell(read, place),
        })
    }

    // A line's name from a place, a deleted one's by its last
    fn spell(&self, id: i64, place: &Place) -> String {
        self.names
            .spell(id, place)
            .unwrap_or_else(|| applied_formulas::parse::name_text(&self.name(id)))
    }

    // A line's formula, its names written one way
    fn written(&self, id: i64, name: &dyn Fn(i64, &Place) -> String) -> Option<String> {
        let known = self.known.get(&id)?;
        let stored = known.stored.as_ref()?;
        let place = known.place.as_ref()?;

        if known.written {
            return Some(stored.clone());
        }

        Some(match &known.read {
            Some(formula) => formula.written(&applied_formulas::Spelling {
                line: &|read| name(read, place),
                group: &|group| self.spell_group(group, place),
                typed: true,
            }),
            None => stored.clone(),
        })
    }

    // A section's or a frame's title, from a place
    fn spell_group(&self, group: applied_formulas::Group, place: &Place) -> String {
        self.names
            .spell_group(group, place)
            .unwrap_or_else(|| "'a group that is no more'".to_owned())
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

        if known.written {
            return Some(stored.clone());
        }

        Some(match &known.read {
            Some(formula) => self.spelled(formula, place),
            None => stored.clone(),
        })
    }

    // A formula with names, a deleted line's by its last name
    fn spelled(&self, formula: &Formula, place: &Place) -> String {
        formula.written(&applied_formulas::Spelling {
            line: &|id| self.spell(id, place),
            group: &|group| self.spell_group(group, place),
            typed: false,
        })
    }

    /// outcome_json
    ///
    /// Args:    outcome: a line's; chosen: the unit it is shown in
    /// Returns: `{ text, number, unit, value?, test?, cases?, fails? }`, or `{ error, waits?, loop?,
    ///          at?, empty?, letters? }`, or `{ text: "", written }` for a formula only written
    pub fn outcome_json(&self, outcome: &Outcome, chosen: Option<&Unit>) -> Value {
        match outcome {
            Err(Fault::Written) => json!({ "text": "", "written": true }),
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

                        match &quantity.known {
                            Some(applied_formulas::Known::Exactly(exact, asked)) => {
                                // One too long to write has its figures alone
                                if let Some(exact) = applied_formulas::algebra::exact_text(exact) {
                                    let read = applied_formulas::algebra::pretty(&exact);

                                    // 0.5 and 3 are exact already; a fraction asked of the algebra is told as one
                                    if read != shown.number
                                        && (*asked || quantity.value.fract() != 0.0)
                                    {
                                        value["exact"] = json!(read);
                                        value["typed"] = json!(exact);
                                    }
                                }
                            }
                            Some(applied_formulas::Known::Calculated) => {
                                value["calculated"] = json!(true)
                            }
                            None => {}
                        }

                        // Its unit could not be followed: the number is the SI's
                        if quantity.loose {
                            value["loose"] = json!(true);
                        }
                    }
                    // Its first values, for its row and its spark line, and how many it has
                    Worth::List(list) => {
                        value["list"] = json!({
                            "count": list.len(),
                            "values": if list.tests {
                                list.values.iter().take(LIST_SENT).map(|one| json!(*one != 0.0)).collect::<Vec<_>>()
                            } else {
                                list.shown_values(chosen, LIST_SENT).into_iter().map(|one| json!(one)).collect()
                            },
                            "tests": list.tests,
                        });
                    }
                    Worth::Plot(plot) => {
                        value["view"] = json!(plot.view.ends());
                        value["plot"] = json!(crate::formulas_set::plot_text(
                            plot,
                            &|id| self.said(id),
                            self.comma
                        ));
                    }
                    // Its turn is in its text, and beside its view only when it was turned
                    Worth::Surfaces(drawn) => {
                        value["view"] = json!(drawn.view.ends());
                        value["plot"] =
                            json!(crate::formulas_set::surface_text(drawn, &|id| self.said(id)));
                        // What an agent reads of it: a picture says nothing to one
                        value["surface"] = json!({
                            "axes": drawn.axes.iter().zip(&drawn.letters).map(|(axis, letter)| json!({
                                "name": letter, "from": axis.from, "to": axis.to, "unit": axis.unit,
                            })).collect::<Vec<_>>(),
                            "surfaces": drawn.parts.len(),
                        });
                    }
                    Worth::Law(_) | Worth::Tested(_) | Worth::Pairs(_) => {}
                    // Read and drawn as a number is, with what it is exactly beside its figures
                    Worth::Complex(own) => {
                        if let Some(exact) = own
                            .known
                            .as_ref()
                            .and_then(|exact| applied_formulas::algebra::exact_text(exact))
                        {
                            let read = applied_formulas::algebra::pretty(&exact);

                            if read != shown.number {
                                value["exact"] = json!(read);
                                value["typed"] = json!(exact);
                            }
                        }
                    }
                    // An answer is drawn as a formula is, the lines it holds by their names
                    Worth::Exact(answer) => {
                        let pieces =
                            answer.typed(&|id| applied_formulas::lex::piece(id, &self.told(id)));
                        value["text"] = json!(applied_formulas::algebra::pretty(
                            &answer.typed(&|id| self.told(id))
                        ));
                        value["number"] = value["text"].clone();
                        value["answer"] = json!({
                            "typed": pieces,
                            "set": *crate::formulas_set::set_text(&pieces, self.comma),
                            "solution": answer.is_solution(),
                        });

                        // Read by another line it is a function: its next steps are one's
                        if let Some(letters) = answer.letters() {
                            value["function"] = json!({ "letters": letters, "order": 0 });
                        }
                    }
                    Worth::Function(function) => {
                        value["function"] = json!({
                            "letters": function.letters.to_vec(),
                            "order": function.order,
                        });
                    }
                }

                value
            }
            Err(fault) => {
                // A loop through the arrows is told by the lines a person wrote
                let written = match fault {
                    Fault::Loop(ids) if ids.iter().any(|id| *id < 0) => {
                        let mut named: Vec<i64> =
                            ids.iter().copied().filter(|id| *id > 0).collect();

                        if named.first() != named.last() || named.len() == 1 {
                            named.extend(named.first().copied());
                        }

                        (!named.is_empty()).then_some(Fault::Loop(named))
                    }
                    _ => None,
                };
                let fault = written.as_ref().unwrap_or(fault);
                let mut value = json!({ "error": fault.words(&|id| self.told(id)) });

                // Still being typed: not an error yet
                if fault.unfinished() {
                    value["unfinished"] = json!(true);
                }

                if let Some((name, near)) = fault.near() {
                    value["near"] = json!([name, near]);
                }

                match fault {
                    Fault::Waits(id) if *id < 0 => {
                        if let Some(arrow) = self.flows.arrow_of(*id) {
                            value["waitsArrow"] = json!(arrow);
                        }
                    }
                    Fault::Waits(id) => value["waits"] = json!(id),
                    Fault::Loop(ids) => value["loop"] = json!(ids),
                    Fault::Empty => value["empty"] = json!(true),
                    Fault::Letters(names) => value["letters"] = json!(names),
                    Fault::Unreadable { start, end, .. } => value["at"] = json!([start, end]),
                    // "Calculate without units" is offered beside it
                    Fault::Units { .. } | Fault::ChosenUnit { .. } => value["units"] = json!(true),
                    _ => {}
                }

                value
            }
        }
    }

    /// The result of a line, as `outcome_json` gives it, with its range or what a test is at worst when it
    /// depends on a value with a tolerance; null for a line that is no number.
    pub fn result(&self, id: i64) -> Value {
        let mut told = self.told.lock().unwrap_or_else(PoisonError::into_inner);
        let said = told.entry(id).or_insert_with(|| {
            Arc::new(self.result_in(&self.sheet, id, &self.tolerances_in(&self.sheet)))
        });

        Value::clone(said)
    }

    /// Of how many lines the result is kept.
    #[cfg(test)]
    pub(crate) fn results_kept(&self) -> usize {
        self.told.lock().map_or(0, |told| told.len())
    }

    /// The same lines, in a case that is not in use: its sheet in the place of theirs.
    pub fn in_sheet(mut self, sheet: Sheet) -> Engine {
        self.sheet = sheet;
        self.told = Told::default();
        self
    }

    /// result_in
    ///
    /// Args:    sheet: the lines as they are, in a case or in a trial; id: a line; tolerances: as
    ///          `tolerances_in` gives them for that sheet
    /// Returns: as `result`
    pub fn result_in(&self, sheet: &Sheet, id: i64, tolerances: &HashMap<i64, f64>) -> Value {
        let chosen = self.known.get(&id).and_then(|known| known.chosen.as_ref());
        self.result_as(sheet, id, chosen, tolerances)
    }

    // As result_in, in the unit given
    fn result_as(
        &self,
        sheet: &Sheet,
        id: i64,
        chosen: Option<&Unit>,
        tolerances: &HashMap<i64, f64>,
    ) -> Value {
        let Some(outcome) = sheet.outcome(id) else {
            return Value::Null;
        };
        let mut value = self.outcome_json(outcome, chosen);

        // Every value nobody has filled yet, not the first one alone (item 16)
        if let Err(Fault::Waits(_)) = outcome {
            let empties = sheet.empties(id);

            if !empties.is_empty() {
                let names: Vec<String> = empties.iter().map(|id| self.told(*id)).collect();
                value["error"] = json!(Fault::Letters(names).plain());
                value["fill"] = json!(empties);
            }
        }

        // A value given has its own tolerance to show: no need to say its range
        let calculated = matches!(
            sheet.line(id),
            Some(Line {
                given: Given::Formula(_),
                ..
            })
        );

        if calculated
            && !tolerances.is_empty()
            && let Some(doubt) = applied_formulas::doubt::doubt(sheet, id, tolerances)
        {
            crate::cases::tell_doubt(&doubt, chosen, &|id| self.told(id), sheet, &mut value);
        }

        value
    }

    /// How far each value given may be in a sheet, in its base unit.
    pub fn tolerances_in(&self, sheet: &Sheet) -> HashMap<i64, f64> {
        self.tolerances
            .iter()
            .filter_map(|(id, tolerance)| match &sheet.line(*id)?.given {
                Given::Value(quantity) => Some((*id, tolerance.far(quantity)?)),
                _ => None,
            })
            .collect()
    }

    /// The unit a value is given in.
    pub fn given_unit(&self, id: i64) -> Option<Unit> {
        self.known
            .get(&id)
            .and_then(|known| known.unit.as_deref())
            .and_then(|unit| Unit::read(unit).ok().flatten())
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
            .into_iter()
            .filter(|read| *read > 0)
            .collect()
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
        // Through the arrows too, whose values are lines of the sheet
        let mut given: Vec<i64> = self
            .sheet
            .behind(id)
            .given()
            .into_iter()
            .map(|(read, _)| read)
            .filter(|read| *read > 0 && *read != id)
            .collect();

        given.sort_unstable();
        given
    }

    // The line the engine takes for a value or a formula as typed, its names bound from a place
    fn line_at(
        &self,
        id: i64,
        input: &str,
        place: &Place,
        holds: &Holds<'_>,
    ) -> Result<Line, String> {
        let chosen = self.known.get(&id).and_then(|known| known.chosen.clone());
        let loose = self.known.get(&id).is_some_and(|known| known.loose);

        match read_input(input) {
            Input::Number { value, unit } => {
                Quantity::read(&format!("{value}"), unit.as_deref().unwrap_or(""))
                    .map(|quantity| Line::value(id, quantity))
                    .map_err(|fault| fault.plain())
            }
            Input::Colour { .. } => Err("A colour is not calculated".to_owned()),
            Input::Formula(text) => Ok(Line {
                id,
                given: match self.read_typed(&text, id, place) {
                    Ok((_, formula)) => Given::Formula(formula.expand(&|group| holds(group, id))),
                    Err(fault) => Given::Fault(fault),
                },
                chosen,
                loose,
            }),
        }
    }

    /// titled
    ///
    /// Args:    id: the line typed, one of none for a new one; input: what is typed in a block; place:
    ///          where it is; words: whether it is among the words of a text, where "Q = V * S" names
    ///          it though another page has a Q
    /// Returns: the name "Area = 12 * 3" gives, and what comes after it; nothing when its left side is
    ///          another line, as it is then a test, or is more than a name
    pub fn titled(
        &self,
        id: i64,
        input: &str,
        place: &Place,
        words: bool,
    ) -> Option<(String, String)> {
        let typed = input.trim();
        let (name, rest) = read_line_text(typed.strip_prefix('=').unwrap_or(typed));
        let name = name?;
        let other = match bind_typed(&name, &self.names, place, true) {
            Ok(formula) => match formula.root {
                Node::Ref(Ref::Id(read)) => {
                    read != id && !(words && self.place_of(read).page != place.page)
                }
                _ => true,
            },
            Err(_) => false,
        };

        (!other && !rest.is_empty()).then_some((name, rest))
    }

    /// trial
    ///
    /// Args:    lines: `[{ id, input }]`, values or formulas being typed or dragged, with the `unit` of the
    ///          result, `loose` and a plot's `view` when they change too; `{ id, input, page }`
    ///          for one not made yet, under an id of the caller's that is no line's, read from the page
    ///          of that title; `block: true` for one typed in a block, where "Area = 12 * 3" gives a name, `words: true`
    ///          for one among the words of a text;
    ///          shown: the lines some block shows; holds: the values of a section or a frame
    /// Returns: the results of the lines given and of those they change; nothing is written
    pub fn trial(
        &self,
        lines: &[Value],
        shown: &HashSet<i64>,
        holds: &Holds<'_>,
    ) -> Result<Tried, String> {
        let mut given = Vec::new();
        let mut ids = Vec::new();
        // The formulas typed, laid out
        let mut sets: HashMap<i64, Value> = HashMap::new();
        // The units tried, in place of those the lines have
        let mut units: HashMap<i64, Option<Unit>> = HashMap::new();
        // What their plots show; a formula typed shows its own range
        let mut views: Vec<(i64, Option<Sight>)> = Vec::new();

        for (at, entry) in lines.iter().enumerate() {
            let id = entry
                .get("id")
                .and_then(Value::as_i64)
                .ok_or_else(|| format!("lines[{at}].id: needed"))?;
            let input = entry
                .get("input")
                .and_then(Value::as_str)
                .ok_or_else(|| format!("lines[{at}].input: needed"))?;
            let place = match entry.get("page").and_then(Value::as_str) {
                Some(page) if !self.knows(id) => Place {
                    page: page.to_owned(),
                    section: None,
                },
                _ => self.place_of(id),
            };
            // As it would be set, above the line typed (item 32)
            if matches!(read_input(input), Input::Formula(_)) {
                sets.insert(
                    id,
                    crate::formulas_set::set_typed(input, &self.names, &place, self.comma),
                );
            }

            let titled = (entry.get("block") == Some(&json!(true)))
                .then(|| self.titled(id, input, &place, entry.get("words") == Some(&json!(true))))
                .flatten();
            let read = titled.map_or_else(|| input.to_owned(), |(_, rest)| format!("= {rest}"));
            let typed = read.trim_start().strip_prefix('=').unwrap_or(&read);
            let written = match entry.get("written").and_then(Value::as_bool) {
                Some(written) => written,
                None => {
                    let only =
                        |text: &str| crate::formulas_set::only_written(text, &self.names, &place);
                    // One a person made only written stays so while it is changed
                    matches!(read_input(&read), Input::Formula(_))
                        && (only(typed)
                            || (entry.get("words") == Some(&json!(true))
                                && crate::text_formulas::unmade(typed, &self.names, &place))
                            || (self.only_written(id)
                                && self.typed_text(id).is_some_and(|was| !only(&was))))
                }
            };

            let mut line = if written {
                Line {
                    id,
                    given: Given::Fault(Fault::Written),
                    chosen: None,
                    loose: false,
                }
            } else {
                self.line_at(id, &read, &place, holds)?
            };

            // Letters that will be made when the formula is ended are no error
            if entry.get("fill") == Some(&json!(true))
                && let Given::Fault(Fault::NotAName { .. }) = &line.given
                && let Input::Formula(text) = read_input(&read)
                && let Ok(formula) = bind_typed(&text, &self.names, &place, false)
            {
                let letters = applied_formulas::unknown(&formula, &self.names, &place);

                if !letters.is_empty() {
                    line.given = Given::Fault(Fault::Letters(letters));
                }
            }

            let view = crate::variables::view_of(entry)
                .map_err(|error| format!("lines[{at}].{error}"))?
                .flatten();
            views.push((id, view.as_deref().and_then(crate::variables::read_view)));

            // Its unit and whether units count, as they are being changed too
            if let Some(unit) = entry.get("unit") {
                line.chosen = unit
                    .as_str()
                    .and_then(|unit| Unit::read(unit).ok().flatten());
                units.insert(id, line.chosen.clone());
            }

            if let Some(loose) = entry.get("loose").and_then(Value::as_bool) {
                line.loose = loose;
            }

            // Where the fault is in what was typed, whose end is what was read
            if let Given::Fault(Fault::Unreadable { start, end, .. }) = &mut line.given {
                let formula = read.trim().trim_start_matches('=').trim();
                let before = input.trim_end().chars().count() - formula.chars().count();
                *start += before;
                *end += before;
            }

            given.push(line);
            ids.push(id);
        }

        // What a formula typed calculates that a person may not expect
        let notes: HashMap<i64, String> = given
            .iter()
            .filter_map(|line| match &line.given {
                Given::Formula(formula) => {
                    Some((line.id, applied_formulas::typed::surprise(formula)?))
                }
                _ => None,
            })
            .collect();
        let mut sheet = self.sheet.clone();
        sheet.hold_views(&ids);

        for (id, view) in views {
            sheet.set_view(id, view);
        }

        for line in given {
            // A calculation's line tried is tried in its copies too
            for (lines, inputs) in &self.copies {
                let Some(&copy) = lines.get(&line.id).filter(|copy| !inputs.contains(copy)) else {
                    continue;
                };
                let mut tried = Line {
                    id: copy,
                    ..line.clone()
                };

                if let Given::Formula(formula) = &mut tried.given {
                    formula.each_ref(&mut |read| {
                        if let Ref::Id(id) = read
                            && let Some(&own) = lines.get(id)
                        {
                            *read = Ref::Id(own);
                        }
                    });
                    *formula = self.flows.retold(formula.clone(), line.id, copy);
                }

                sheet.set(tried);
            }

            sheet.set(line);
        }

        let mut changed = calculate(&mut sheet);
        changed.extend(ids.iter().copied());
        let changed: HashSet<i64> = changed.into_iter().collect();
        // The ranges are worth a wait when few lines change, not while a slider moves a thousand
        let tolerances = if changed.len() <= DOUBTED {
            self.tolerances_in(&sheet)
        } else {
            HashMap::new()
        };
        let carried = self
            .flows
            .carried
            .iter()
            .filter(|flow| changed.contains(&flow.line))
            .filter_map(|flow| {
                let outcome = sheet.outcome(flow.line)?;
                let result = self.outcome_json(outcome, flow.chosen.as_ref());
                Some((flow.arrow, flow.giver, result))
            })
            .collect();

        // Written as they are found: an object made for each took a third of a trial over ten thousand lines
        let mut results = String::from("{");
        let mut on_blocks = serde_json::Map::new();

        let chosen_of = |id: i64| match units.get(&id) {
            Some(tried) => tried.as_ref(),
            None => self.known.get(&id).and_then(|known| known.chosen.as_ref()),
        };

        for id in changed.into_iter().filter(|id| *id > 0 || ids.contains(id)) {
            let Some(outcome) = sheet.outcome(id) else {
                continue;
            };

            if results.len() > 1 {
                results.push(',');
            }

            let _ = write!(results, "\"{id}\":");

            if let Ok(Worth::Number(quantity)) = outcome
                && !quantity.loose
                && tolerances.is_empty()
                && !notes.contains_key(&id)
                && !sets.contains_key(&id)
                && !shown.contains(&id)
            {
                let chosen = chosen_of(id);
                // Its unit found once for both; neither figures nor units' symbols need escaping
                let found;
                let chosen = match chosen {
                    Some(unit) => Some(unit),
                    None => {
                        found = quantity.unit();
                        found.as_ref()
                    }
                };
                let says = quantity.shown(chosen);
                let space = if says.unit.is_empty() { "" } else { " " };
                let _ = write!(
                    results,
                    r#"{{"text":"{0}{space}{1}","number":"{0}","unit":"{1}","value":{2}}}"#,
                    says.number,
                    says.unit,
                    json!(shown_number(quantity, chosen))
                );
            } else {
                let mut result = self.result_as(&sheet, id, chosen_of(id), &tolerances);

                if let Some(note) = notes.get(&id) {
                    result["note"] = json!(note);
                }

                if let Some(Value::Object(set)) = sets.remove(&id) {
                    for (key, value) in set {
                        result[key] = value;
                    }
                }

                let _ = write!(results, "{result}");

                if shown.contains(&id) {
                    on_blocks.insert(id.to_string(), result);
                }
            }
        }

        results.push('}');

        Ok(Tried {
            results,
            on_blocks: Value::Object(on_blocks),
            carried,
        })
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
                loose: false,
            });
        }

        // A test's point is whether it holds there: "Try a range" on a test shows its cases
        let y = |sheet: &Sheet, id: i64| match sheet.outcome(id) {
            Some(Ok(Worth::Number(quantity))) => json!(shown_number(quantity, y_unit.as_ref())),
            Some(Ok(Worth::Test(test))) => json!(test.holds),
            _ => Value::Null,
        };
        let mut points = Vec::with_capacity(count);

        let mut timed = crate::trace::mark("formulas calculate");
        let mut calculated = 0;

        for step in 0..count {
            let x = from + (to - from) * step as f64 / (count - 1) as f64;
            let quantity = match &x_unit {
                Some(unit) => Quantity::of(x, unit),
                None => Quantity::plain(x),
            };
            sheet.set(Line::value(of, quantity));
            sheet.calculate();
            calculated += sheet.calculated();
            points.push(json!([x, y(&sheet, line), y(&sheet, LIMIT_LINE)]));
        }

        timed.count("lines", calculated);
        drop(timed);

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

                    Some(other.clone().into())
                }
                _ => None,
            }
        })
    }
}

/// What a section or a frame holds for the line that reads it.
pub type Holds<'a> = dyn Fn(applied_formulas::Group, i64) -> Vec<Node> + 'a;

// A formula with the values of its sections and frames in their place
fn expanded(connection: &Connection, formula: Formula, line: i64) -> Result<Formula, DbError> {
    let mut holds = HashMap::new();

    for group in formula.groups() {
        holds.insert(group, crate::boxes::held(connection, group, line)?);
    }

    if holds.is_empty() {
        return Ok(formula);
    }

    Ok(formula.expand(&|group| holds.get(&group).cloned().unwrap_or_default()))
}

// The most lines a trial says the range of
const DOUBTED: usize = 40;

// The copies' lines by those they follow, a section after the other
#[allow(clippy::type_complexity)]
fn copies_of(connection: &Connection) -> Result<Vec<(HashMap<i64, i64>, HashSet<i64>)>, DbError> {
    let rows: Vec<(i64, i64, i64, bool)> = connection
        .prepare_cached(
            "SELECT section, source, id, coalesce(part, 0) = 1 FROM variable
             WHERE section IN (SELECT id FROM variable_section WHERE copy_of IS NOT NULL)
               AND source IS NOT NULL ORDER BY section",
        )?
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })?
        .collect::<Result<_, _>>()?;
    let mut copies: Vec<(HashMap<i64, i64>, HashSet<i64>)> = Vec::new();
    let mut at = None;

    for (section, source, id, input) in rows {
        if at != Some(section) {
            at = Some(section);
            copies.push(Default::default());
        }

        if let Some((lines, inputs)) = copies.last_mut() {
            lines.insert(source, id);

            if input {
                inputs.insert(id);
            }
        }
    }

    Ok(copies)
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
            loaded = Engine::bound(connection)?;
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

    Ok(match bind_typed(text, names, &place, false) {
        Ok(formula) => formula.stored(),
        Err(_) => text.to_owned(),
    })
}

// All that Engine::load reads, the flows' part included: a table or a column read there is told here too. A
// formula's result (`number`) is left out, for the engine writes it and never reads it
const READ: &[&str] = &[
    "SELECT variable.id, variable.name, variable.kind,
            CASE WHEN variable.formula IS NULL THEN variable.number END,
            variable.unit, variable.formula, page.title, variable.tolerance, variable.given,
            variable.per_arrow, variable.source, variable.section, variable.part, variable.title,
            variable.loose, variable.written, variable.view, variable.form, variable.ord
     FROM variable LEFT JOIN page ON page.id = variable.home
     WHERE variable.kind IN (1, 3) ORDER BY variable.id",
    "SELECT id, name FROM variable_deleted ORDER BY id",
    "SELECT id, calculation, copy_of, title FROM variable_section ORDER BY id",
    "SELECT comma FROM board",
    "SELECT brick, line, own, section, gone IS NULL FROM brick_formula ORDER BY brick",
    "SELECT arrow, line, gone IS NULL FROM arrow_formula ORDER BY arrow",
    "SELECT arrow, source, input FROM arrow_input ORDER BY arrow, source",
];
// And the arrows, read only where lines speak to one another, then the texts of the boxes they join to a block that
// show no number's line: one may be a number, which its arrow brings (crate::flows::set_flows)
const READ_ARROWS: &[&str] = &[
    "SELECT id, start_brick, end_brick, start_head, end_head FROM arrow
     WHERE start_brick IN (SELECT brick FROM brick_formula WHERE gone IS NULL)
        OR end_brick IN (SELECT brick FROM brick_formula WHERE gone IS NULL)
        OR id IN (SELECT arrow FROM arrow_formula WHERE gone IS NULL)
     ORDER BY id",
    "SELECT arrow.id, box.id, box.text, box.rich FROM arrow
     JOIN brick AS box ON box.id IN (start_brick, end_brick)
     WHERE (start_brick IN (SELECT brick FROM brick_formula WHERE gone IS NULL)
         OR end_brick IN (SELECT brick FROM brick_formula WHERE gone IS NULL))
       AND NOT EXISTS (SELECT 1 FROM brick_formula JOIN variable ON variable.id = line
                       WHERE brick = box.id AND gone IS NULL AND brick_formula.section IS NULL
                         AND variable.kind = 1)
     ORDER BY arrow.id, box.id",
];

/// digest
///
/// Args:    connection
/// Returns: a number that stays the same as long as Engine::load would read the same things
/// Purpose: reading the lines takes a tenth of the time of calculating them: those calculated are kept
///          through the writes that leave them alone (a brick moved, a chunk baked)
pub fn digest(connection: &Connection) -> Result<u64, DbError> {
    use rusqlite::types::ValueRef;
    use std::hash::{Hash, Hasher};

    let mut hasher = std::hash::DefaultHasher::new();
    let arrows: &[&str] = if crate::flows::speaks(connection)? {
        READ_ARROWS
    } else {
        &[]
    };

    for sql in READ.iter().chain(arrows) {
        let mut statement = connection.prepare_cached(sql)?;
        let columns = statement.column_count();
        let mut rows = statement.query([])?;

        while let Some(row) = rows.next()? {
            for column in 0..columns {
                match row.get_ref(column)? {
                    ValueRef::Null => 0u8.hash(&mut hasher),
                    ValueRef::Integer(value) => (1u8, value).hash(&mut hasher),
                    ValueRef::Real(value) => (2u8, value.to_bits()).hash(&mut hasher),
                    ValueRef::Text(value) => (3u8, value).hash(&mut hasher),
                    ValueRef::Blob(value) => (4u8, value).hash(&mut hasher),
                }
            }
        }

        // Where a list ends, so that a row moved from one to the next is seen
        u8::MAX.hash(&mut hasher);
    }

    // The frames by their titles, and what those read whole hold
    for one in crate::boxes::groups(connection)? {
        (one.group, one.title, one.page).hash(&mut hasher);
    }

    for id in crate::boxes::frames_read(connection)? {
        let group = applied_formulas::Group { frame: true, id };
        format!("{:?}", crate::boxes::held(connection, group, 0)?).hash(&mut hasher);
    }

    Ok(hasher.finish())
}

/// recalculate
///
/// Args:    connection: in a write transaction
/// Returns: the lines calculated, and the last change logged on a brick that follows a number whose
///          result changed (0 for none)
/// Purpose: after each write: a formula's result is written in its row and on its followers
pub fn recalculate(connection: &Connection) -> Result<(Engine, i64), DbError> {
    crate::calculations::sync(connection)?;
    crate::cases::keep(connection)?;
    let engine = Engine::load(connection)?;

    for (id, stored) in &engine.rebound {
        connection.execute(
            "UPDATE variable SET formula = ?2 WHERE id = ?1",
            params![id, stored],
        )?;
    }

    for (id, stored) in &engine.reread {
        crate::variables::keep_formula(connection, *id, stored)?;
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
    // And what the arrows carry (step 4)
    seq = seq.max(crate::flows::write_arrows(connection, &engine)?);

    Ok((engine, seq))
}

/// sections_json
///
/// Args:    connection
/// Returns: the variables pages' sections, `[{ id, page, title, ord, calculation, prefabs, copyOf?,
///          brick? }]`, in their order: `copyOf` is the calculation one is a copy of, `brick` the block
///          that shows it
pub fn sections_json(connection: &Connection) -> Result<Value, DbError> {
    let sections: Vec<Value> = connection
        .prepare_cached(
            "SELECT id, page, title, ord, calculation, prefabs, copy_of,
                    (SELECT brick FROM brick_formula
                     WHERE brick_formula.section = variable_section.id AND gone IS NULL)
             FROM variable_section ORDER BY page, ord, id",
        )?
        .query_map([], |row| {
            let mut section = json!({
                "id": row.get::<_, i64>(0)?,
                "page": row.get::<_, i64>(1)?,
                "title": row.get::<_, String>(2)?,
                "ord": row.get::<_, i64>(3)?,
                "calculation": row.get::<_, i64>(4)? == 1,
                "prefabs": row.get::<_, i64>(5)? == 1,
            });

            if let Some(of) = row.get::<_, Option<i64>>(6)? {
                section["copyOf"] = json!(of);
            }

            if let Some(brick) = row.get::<_, Option<i64>>(7)? {
                section["brick"] = json!(brick);
            }

            Ok(section)
        })?
        .collect::<Result<_, _>>()?;

    Ok(Value::Array(sections))
}

/// set_sections
///
/// Args:    connection: in a write transaction; body: `{ sections?: [{ id?, page, title?, ord?,
///          calculation?, prefabs?, copyOf? }], deleteSections?: [ids] }`: a section with an id it does
///          not have yet is made with it (an undo); a title changed renames its lines' groups; one made
///          with `copyOf` is a copy of that calculation, under a name free on the page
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

                // A section given back whole, its page beside its id, is titled as it was: a name of before,
                // "Tokens/Brand/Main", made one whose title no one could type
                let back = entry.get("id").is_some_and(Value::is_number)
                    && entry.get("page").is_some_and(Value::is_number);

                if title.chars().count() > 80 || (!back && title.contains('/')) {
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

                // A copy placed: its lines made with it. One an undo gives back has its own again
                if id.is_none()
                    && let Some(of) = entry.get("copyOf").and_then(Value::as_i64)
                {
                    let copy = crate::calculations::place(connection, page, of, title.as_deref())?;
                    made.push(copy);
                    set_section_ord(connection, copy, entry)?;
                    continue;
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
                    "INSERT INTO variable_section (id, page, title, ord, copy_of)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        id,
                        page,
                        title,
                        ord,
                        entry.get("copyOf").and_then(Value::as_i64)
                    ],
                )?;
                let made_id = connection.last_insert_rowid();
                made.push(made_id);
                made_id
            }
        };

        set_section_ord(connection, id, entry)?;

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

fn set_section_ord(connection: &Connection, id: i64, entry: &Value) -> Result<(), DbError> {
    if let Some(ord) = entry.get("ord").and_then(Value::as_i64) {
        connection.execute(
            "UPDATE variable_section SET ord = ?2 WHERE id = ?1",
            params![id, ord],
        )?;
    }

    Ok(())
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
    let cases = crate::cases::taken(connection, page)?;
    let done = crate::variables::set_variables(connection, &json!({ "delete": ids }))?;
    connection.execute("DELETE FROM variable_section WHERE page = ?1", [page])?;

    Ok(json!({
        "sections": sections,
        "variables": lines,
        "cases": cases,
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
    let mut body = json!({ "variables": variables });

    if let Some(cases) = lines.get("cases").filter(|cases| cases[0].is_object()) {
        body["cases"] = json!([{ "page": page, "cases": cases }]);
    }

    crate::variables::set_variables(connection, &body)?;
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
