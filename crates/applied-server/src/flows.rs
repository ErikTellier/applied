// The values the arrows carry (docs/specs/formulas.md, items 30 to 34). A line "given to the arrows that
// arrive" (or leave) is the value of those arrows; `leaving` and `arriving`, in the lines of a block, are
// the totals of the arrows that leave it and arrive at it; an arrow's label may be a formula of its own,
// its value when no block gives it one.
//
// All of it is calculated by the sheet that calculates the lines, under ids of its own, below zero: an
// arrow's value, the totals of a block, and the steps that depend on what belongs to each arrow, made once
// an arrow. Nothing of it is read when no line and no arrow speaks to the others.

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::HEAD_NONE;
use applied_contracts::brick::inside_at;
use applied_formulas::parse::{Node, Op, Ref};
use applied_formulas::sheet::Given;
use applied_formulas::{Fault, Formula, Line, Quantity, Unit, bind_typed};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::arrows::log_arrow_as_it_is;
use crate::blocks::{block_input, free_name, kept_line};
use crate::calculations::GIVEN_ARRIVING;
use crate::changes::BatchError;
use crate::db::DbError;
use crate::lines::{Engine, Input, read_input};
use crate::variables::{delete_variable, set_variables, variable_by_id};

/// The line that is always 0: the total of a block no arrow reaches.
pub const NOTHING: i64 = -2;

// The ids of the lines nobody wrote: the blocks' totals, the arrows' values, then the steps made for one
const TOTALS: i64 = -(1 << 40);
const CARRIED: i64 = -(1 << 41);
const STEPS: i64 = -(1 << 42);
// The numbers of the boxes an arrow brings that no formula read yet
const BOXES: i64 = -(1 << 43);

// The longest label the server writes on an arrow
const LONGEST: usize = 200;

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

// The total of a block's arrows, by its brick: those that arrive, or those that leave
fn total_id(brick: i64, leaving: bool) -> i64 {
    TOTALS - brick * 2 - i64::from(leaving)
}

/// Flow
///
/// Usage:  an arrow that carries a value: the line of the sheet that is its value, the unit it is shown
///         in, the line that gives it (none for two that do, or for its own formula), and the inputs it has
///         for itself, by the calculation's line: what was typed, None for the block's own value.
#[derive(Debug, Clone)]
pub struct Flow {
    pub arrow: i64,
    pub line: i64,
    pub chosen: Option<Unit>,
    pub giver: Option<i64>,
    pub inputs: Vec<(i64, i64, Option<String>)>,
}

// An arrow near the blocks: its bricks the way it goes, and the line of its own formula
type Near = (i64, Option<i64>, Option<i64>, Option<i64>);

/// Flows
///
/// Usage:  the arrows' side of an engine: who speaks to the arrows of which brick, and what they carry.
#[derive(Debug, Clone, Default)]
pub struct Flows {
    // The brick whose arrows a line speaks to, 0 for a calculation that no block shows
    speakers: HashMap<i64, i64>,
    // The totals some arrow enters, by their id
    reached: HashSet<i64>,
    pub carried: Vec<Flow>,
    names: HashMap<i64, String>,
    arrows: Vec<Near>,
}

/// speaks
///
/// Args:    connection
/// Returns: whether a line or an arrow of the project speaks to the others: a board where none does reads
///          none of its arrows
pub fn speaks(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM variable WHERE given <> 0)
                 OR EXISTS (SELECT 1 FROM arrow_formula WHERE gone IS NULL)
                 OR EXISTS (SELECT 1 FROM variable WHERE formula LIKE '%leaving%'
                                                      OR formula LIKE '%arriving%')",
        )?
        .query_row([], |row| row.get(0))?)
}

impl Flows {
    /// load
    ///
    /// Args:    connection; typed: a line being typed and its block, which may be no line yet
    /// Returns: who speaks to the arrows, and the arrows that touch them
    pub fn load(connection: &Connection, typed: Option<(i64, i64)>) -> Result<Flows, DbError> {
        let mut flows = Flows::default();

        if typed.is_none() && !speaks(connection)? {
            return Ok(flows);
        }

        // A block's own line; every line of the copy it shows; those of the calculations themselves
        flows.speakers = connection
            .prepare_cached(
                "SELECT id, 0 FROM variable WHERE section IN
                   (SELECT id FROM variable_section WHERE calculation = 1 OR copy_of IS NOT NULL)
                 UNION ALL
                 SELECT line, brick FROM brick_formula
                   WHERE own = 1 AND gone IS NULL AND section IS NULL
                 UNION ALL
                 SELECT variable.id, brick FROM brick_formula
                   JOIN variable ON variable.section = brick_formula.section WHERE gone IS NULL",
            )?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        flows.speakers.extend(typed);

        // An arrow goes the way of its head: one with a head at its start alone goes backwards
        flows.arrows = connection
            .prepare_cached(
                "SELECT arrow.id, start_brick, end_brick, start_head, end_head, arrow_formula.line
                 FROM arrow LEFT JOIN arrow_formula ON arrow_formula.arrow = arrow.id
                   AND arrow_formula.gone IS NULL
                 WHERE start_brick IN (SELECT brick FROM brick_formula WHERE gone IS NULL)
                    OR end_brick IN (SELECT brick FROM brick_formula WHERE gone IS NULL)
                    OR arrow.id IN (SELECT arrow FROM arrow_formula WHERE gone IS NULL)
                    OR start_brick = ?1 OR end_brick = ?1
                 ORDER BY arrow.id",
            )?
            .query_map([typed.map(|(_, brick)| brick)], |row| {
                let (start, end): (Option<i64>, Option<i64>) = (row.get(1)?, row.get(2)?);
                let (first, last): (u8, u8) = (row.get(3)?, row.get(4)?);
                let back = first != HEAD_NONE && last == HEAD_NONE;

                Ok((
                    row.get(0)?,
                    if back { end } else { start },
                    if back { start } else { end },
                    row.get(5)?,
                ))
            })?
            .collect::<Result<_, _>>()?;

        for (_, from, to, _) in &flows.arrows {
            if let Some(brick) = from {
                flows.reached.insert(total_id(*brick, true));
            }

            if let Some(brick) = to {
                flows.reached.insert(total_id(*brick, false));
            }
        }

        Ok(flows)
    }

    /// with_totals
    ///
    /// Args:    formula: a line's, its names found; line: its id
    /// Returns: it with `leaving` and `arriving` read as its block's totals, when it is a block's or a
    ///          calculation's
    pub fn with_totals(&self, mut formula: Formula, line: i64) -> Formula {
        let Some(&brick) = self.speakers.get(&line) else {
            return formula;
        };

        formula.each_ref(&mut |read| {
            let leaving = match read {
                Ref::Name(parts) if parts.as_slice() == ["leaving"] => true,
                Ref::Name(parts) if parts.as_slice() == ["arriving"] => false,
                _ => return,
            };
            let total = total_id(brick, leaving);
            *read = Ref::Id(if brick == 0 || self.reached.contains(&total) {
                total
            } else {
                NOTHING
            });
        });

        formula
    }

    /// A calculation's formula tried in a copy: the totals it reads are those of the copy's own arrows.
    pub fn retold(&self, mut formula: Formula, line: i64, copy: i64) -> Formula {
        let (Some(&from), Some(&to)) = (self.speakers.get(&line), self.speakers.get(&copy)) else {
            return formula;
        };

        formula.each_ref(&mut |read| {
            let Ref::Id(id) = read else {
                return;
            };

            for leaving in [true, false] {
                if *id == total_id(from, leaving) {
                    let total = total_id(to, leaving);
                    *id = if self.reached.contains(&total) {
                        total
                    } else {
                        NOTHING
                    };
                    return;
                }
            }
        });

        formula
    }

    /// The name of a line nobody wrote, for what waits for it.
    pub fn name(&self, id: i64) -> Option<&String> {
        self.names.get(&id)
    }

    /// The flow whose value a line of the sheet is.
    pub fn arrow_of(&self, id: i64) -> Option<i64> {
        self.carried
            .iter()
            .find(|flow| flow.line == id)
            .map(|flow| flow.arrow)
    }
}

// A line's formula, when it has one
fn formula_of(engine: &Engine, line: i64) -> Option<Formula> {
    match &engine.sheet.line(line)?.given {
        Given::Formula(formula) => Some(formula.clone()),
        _ => None,
    }
}

// The lines that depend on one that belongs to each arrow, and those themselves
fn depend(
    engine: &Engine,
    line: i64,
    own: &HashMap<i64, i64>,
    seen: &mut HashMap<i64, bool>,
) -> bool {
    if own.contains_key(&line) {
        return true;
    }

    if let Some(&known) = seen.get(&line) {
        return known;
    }

    // One in a ring is in none: the sheet says the loop
    seen.insert(line, false);
    let depends = line > 0
        && formula_of(engine, line).is_some_and(|formula| {
            formula
                .reads()
                .into_iter()
                .any(|read| depend(engine, read, own, seen))
        });
    seen.insert(line, depends);

    depends
}

// What an arrow's own value is, typed: a value or a formula read from the block's page
fn typed(engine: &Engine, id: i64, line: i64, text: &str) -> Line {
    let given = match read_input(&block_input(text)) {
        Input::Number { value, unit } => {
            match Quantity::read(&format!("{value}"), unit.as_deref().unwrap_or("")) {
                Ok(quantity) => Given::Value(quantity),
                Err(fault) => Given::Fault(fault),
            }
        }
        Input::Colour { .. } => Given::Fault(Fault::Refused("A colour is not a value".into())),
        Input::Formula(text) => {
            match bind_typed(&text, &engine.names, &engine.place_of(line), false)
                .and_then(Formula::settle)
            {
                Ok(formula) => Given::Formula(formula),
                Err(fault) => Given::Fault(fault),
            }
        }
    };

    Line {
        id,
        given,
        chosen: None,
        loose: false,
    }
}

// The sum of some lines, its tree as flat as can be
fn sum_of(lines: &[i64]) -> Node {
    match lines {
        [] => Node::Number {
            value: -0.0,
            unit: None,
            percent: false,
        },
        [one] => Node::Ref(Ref::Id(*one)),
        _ => {
            let (left, right) = lines.split_at(lines.len() / 2);
            Node::Binary(Op::Add, Box::new(sum_of(left)), Box::new(sum_of(right)))
        }
    }
}

/// set_flows
///
/// Args:    connection; engine: every line of the project set, none calculated yet
/// Returns: once the arrows' values and the blocks' totals are lines of its sheet too
pub fn set_flows(connection: &Connection, engine: &mut Engine) -> Result<(), DbError> {
    // A calculation no block shows has no arrow: its totals are 0, each under its own id, so that a
    // formula of it tried in a copy finds the copy's
    for id in [NOTHING, total_id(0, true), total_id(0, false)] {
        engine.sheet.set(Line::value(id, Quantity::nothing()));
    }

    if engine.flows.arrows.is_empty() {
        return Ok(());
    }

    let mut flows = std::mem::take(&mut engine.flows);
    // What each block gives its arrows, by its brick and the way
    let mut givers: HashMap<(i64, bool), i64> = HashMap::new();
    let given: Vec<(i64, i64)> = connection
        .prepare_cached("SELECT id, given FROM variable WHERE given <> 0")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    for (line, way) in given {
        if let Some(&brick) = flows.speakers.get(&line).filter(|brick| **brick > 0) {
            givers.insert((brick, way != GIVEN_ARRIVING), line);
        }
    }

    // The inputs that belong to each arrow: the block's line, the calculation's
    let own: HashMap<i64, i64> = connection
        .prepare_cached(
            "SELECT id, coalesce(source, id) FROM variable WHERE per_arrow = 1 AND kind = 1",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let values: HashMap<(i64, i64), String> = connection
        .prepare_cached("SELECT arrow, source, input FROM arrow_input")?
        .query_map([], |row| Ok(((row.get(0)?, row.get(1)?), row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    // The line each block shows, which an arrow brings when nothing says what it carries
    let shows: HashMap<i64, i64> = connection
        .prepare_cached(
            "SELECT brick, line FROM brick_formula JOIN variable ON variable.id = line
             WHERE gone IS NULL AND brick_formula.section IS NULL AND variable.kind = 1",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let blocks: HashSet<i64> = flows.speakers.values().copied().collect();
    let mut dependent: HashMap<i64, bool> = HashMap::new();
    let mut next = STEPS;
    let mut totals: HashMap<i64, Vec<i64>> = HashMap::new();

    for (arrow, from, to, label) in std::mem::take(&mut flows.arrows) {
        let leaving = from.and_then(|brick| givers.get(&(brick, true)).copied());
        let arriving = to.and_then(|brick| givers.get(&(brick, false)).copied());
        let id = CARRIED - arrow;
        let mut flow = Flow {
            arrow,
            line: id,
            chosen: None,
            giver: leaving.or(arriving),
            inputs: Vec::new(),
        };
        let given = match (leaving, arriving) {
            (Some(_), Some(_)) => {
                flow.giver = None;
                Given::Fault(Fault::Refused("Given a value by both its ends".into()))
            }
            (Some(line), None) | (None, Some(line)) => {
                let mut steps: HashMap<i64, i64> = HashMap::new();
                let read = step_for(
                    engine,
                    line,
                    (arrow, &own, &values),
                    &mut dependent,
                    &mut next,
                    &mut steps,
                );
                flow.inputs = steps
                    .keys()
                    .chain(own.contains_key(&line).then_some(&line))
                    .filter_map(|line| Some((*line, *own.get(line)?)))
                    .map(|(line, source)| (line, source, values.get(&(arrow, source)).cloned()))
                    .collect();
                flow.inputs.sort();
                flow.inputs.dedup();
                flow.chosen = engine.chosen(line);
                Given::Formula(reading(read))
            }
            (None, None) => match label {
                Some(line) => {
                    flow.chosen = engine.chosen(line);
                    Given::Formula(reading(line))
                }
                None => {
                    // It carries nothing of its own: the block it arrives at counts the value of the box it
                    // leaves (formulas-for-people.md, item 14), and its label stays as it is
                    if let (Some(from), Some(to)) = (from, to)
                        && blocks.contains(&to)
                    {
                        let line = match shows.get(&from) {
                            Some(line) => Some(*line),
                            None => crate::boxes::quantity_of(connection, from)?.map(|quantity| {
                                engine.sheet.set(Line::value(BOXES - from, quantity));
                                BOXES - from
                            }),
                        };

                        totals.entry(total_id(to, false)).or_default().extend(line);
                    }

                    continue;
                }
            },
        };

        engine.sheet.set(Line {
            id,
            given,
            chosen: None,
            loose: false,
        });
        flows
            .names
            .insert(id, arrow_name(engine, &flows.speakers, from, to));

        if let Some(brick) = from {
            totals.entry(total_id(brick, true)).or_default().push(id);
        }

        if let Some(brick) = to {
            totals.entry(total_id(brick, false)).or_default().push(id);
        }

        flows.carried.push(flow);
    }

    for total in &flows.reached {
        let lines = totals.get(total).map(Vec::as_slice).unwrap_or_default();
        engine.sheet.set(Line {
            id: *total,
            given: Given::Formula(Formula {
                root: sum_of(lines),
                over: None,
            }),
            chosen: None,
            loose: false,
        });
        flows.names.insert(
            *total,
            if (TOTALS - total) % 2 == 1 {
                "leaving".into()
            } else {
                "arriving".into()
            },
        );
    }

    engine.flows = flows;

    Ok(())
}

// A formula that reads one line alone
fn reading(line: i64) -> Formula {
    Formula {
        root: Node::Ref(Ref::Id(line)),
        over: None,
    }
}

// The line an arrow reads in place of one its block gives: itself when it depends on nothing the arrow has
// for itself, else a step of the arrow's own, with those it reads. `steps` keeps those made, and the lines
// that belong to each arrow among them
#[allow(clippy::type_complexity)]
fn step_for(
    engine: &mut Engine,
    line: i64,
    arrow: (i64, &HashMap<i64, i64>, &HashMap<(i64, i64), String>),
    dependent: &mut HashMap<i64, bool>,
    next: &mut i64,
    steps: &mut HashMap<i64, i64>,
) -> i64 {
    if let Some(&made) = steps.get(&line) {
        return made;
    }

    let (id, own, values) = arrow;

    if let Some(source) = own.get(&line) {
        let Some(text) = values.get(&(id, *source)) else {
            steps.insert(line, line);
            return line;
        };
        *next -= 1;
        let step = *next;
        let typed = typed(engine, step, line, text);
        engine.sheet.set(typed);
        steps.insert(line, step);
        return step;
    }

    if !depend(engine, line, own, dependent) {
        return line;
    }

    let Some(mut formula) = formula_of(engine, line) else {
        return line;
    };
    // Before what it reads: one in a ring finds itself, and the sheet says the loop
    *next -= 1;
    let step = *next;
    steps.insert(line, step);
    let mut instead: HashMap<i64, i64> = HashMap::new();

    for read in formula.reads() {
        let to = step_for(engine, read, arrow, dependent, next, steps);
        instead.insert(read, to);
    }

    formula.each_ref(&mut |read| {
        if let Ref::Id(id) = read
            && let Some(&to) = instead.get(id)
        {
            *read = Ref::Id(to);
        }
    });
    let chosen = engine.chosen(line);
    engine.sheet.set(Line {
        id: step,
        given: Given::Formula(formula),
        chosen,
        loose: engine.sheet.line(line).is_some_and(|line| line.loose),
    });

    step
}

// "the arrow from Copper to Cables", as far as its ends have a name
fn arrow_name(
    engine: &Engine,
    speakers: &HashMap<i64, i64>,
    from: Option<i64>,
    to: Option<i64>,
) -> String {
    let name = |brick: Option<i64>| -> Option<String> {
        let brick = brick?;
        let line = *speakers.iter().find(|(_, at)| **at == brick)?.0;
        let entry = engine.names.entry(line)?;
        let name = entry.section.clone().unwrap_or_else(|| engine.title(line));
        (!name.is_empty()).then_some(name)
    };

    match (name(from), name(to)) {
        (Some(from), Some(to)) => format!("the arrow from {from} to {to}"),
        (Some(from), None) => format!("an arrow that leaves {from}"),
        (None, Some(to)) => format!("an arrow that arrives at {to}"),
        (None, None) => "an arrow".into(),
    }
}

/// label_of
///
/// Args:    result: an arrow's value (Engine::outcome_json); comma: whether numbers take one
/// Returns: what its label says: the value, or why there is none
fn label_of(result: &Value, comma: bool) -> String {
    let text = result
        .get("error")
        .or_else(|| result.get("text"))
        .and_then(Value::as_str)
        .unwrap_or("");

    let text: String = text.chars().take(LONGEST).collect();

    if comma {
        crate::boxes::commas(&text)
    } else {
        text
    }
}

/// write_arrows
///
/// Args:    connection: in a write transaction; engine: the lines calculated
/// Returns: the last change logged (0 for none): every arrow that carries a value, or has a formula, has
///          its label written, but where a person wrote another; one that carries no more loses the label
///          it was given
pub fn write_arrows(connection: &Connection, engine: &Engine) -> Result<i64, DbError> {
    type Row = (i64, Option<i64>, String, bool, Option<String>);
    let rows: HashMap<i64, (Option<i64>, String, bool, Option<String>)> = connection
        .prepare_cached(
            "SELECT arrow, line, wrote, hand, arrow.text FROM arrow_formula
             LEFT JOIN arrow ON arrow.id = arrow_formula.arrow WHERE gone IS NULL",
        )?
        .query_map([], |row| -> rusqlite::Result<Row> {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })?
        .map(|row| row.map(|(arrow, line, wrote, hand, text)| (arrow, (line, wrote, hand, text))))
        .collect::<Result<_, _>>()?;
    let mut seq = 0;
    let mut carrying: HashSet<i64> = HashSet::new();

    for flow in &engine.flows.carried {
        let arrow = flow.arrow;
        carrying.insert(arrow);
        let row = rows.get(&arrow);

        if row.is_some_and(|(_, _, hand, _)| *hand) {
            continue;
        }

        // Its own formula is what its label shows, whatever it carries
        let result = match row.and_then(|(line, _, _, _)| *line) {
            Some(line) => engine.result(line),
            None => engine.flow_result(flow),
        };
        let wanted = label_of(&result, engine.comma);
        let text: String = match row {
            Some((_, _, _, Some(text))) => text.clone(),
            _ => connection
                .prepare_cached("SELECT text FROM arrow WHERE id = ?1")?
                .query_row([arrow], |row| row.get(0))?,
        };

        if row.is_none() {
            // A label written before the block gave a value stays the person's
            connection.execute(
                "INSERT OR REPLACE INTO arrow_formula (arrow, hand) VALUES (?1, ?2)",
                params![arrow, !text.is_empty()],
            )?;

            if !text.is_empty() {
                continue;
            }
        }

        if text != wanted {
            connection
                .prepare_cached("UPDATE arrow SET text = ?2 WHERE id = ?1")?
                .execute(params![arrow, wanted])?;
            seq = log_arrow_as_it_is(connection, arrow)?;
        }

        if row.is_none_or(|(_, wrote, _, _)| *wrote != wanted) {
            connection
                .prepare_cached("UPDATE arrow_formula SET wrote = ?2 WHERE arrow = ?1")?
                .execute(params![arrow, wanted])?;
        }
    }

    for (arrow, (line, wrote, _, text)) in rows {
        if carrying.contains(&arrow) || line.is_some() {
            continue;
        }

        connection.execute("DELETE FROM arrow_formula WHERE arrow = ?1", [arrow])?;

        if text.is_some_and(|text| text == wrote && !text.is_empty()) {
            connection.execute("UPDATE arrow SET text = '' WHERE id = ?1", [arrow])?;
            seq = log_arrow_as_it_is(connection, arrow)?;
        }
    }

    Ok(seq)
}

/// labels
///
/// Args:    connection; carried: the values of a trial, by the arrow; comma: whether numbers take one
/// Returns: `[{ arrow, text }]`: what the arrows whose label the server writes would say
pub fn labels(
    connection: &Connection,
    carried: &[(i64, Option<i64>, Value)],
    comma: bool,
) -> Result<Vec<Value>, DbError> {
    let mut found = Vec::new();

    for (arrow, _, result) in carried {
        let written: Option<(Option<i64>, bool)> = connection
            .prepare_cached("SELECT line, hand FROM arrow_formula WHERE arrow = ?1")?
            .query_row([arrow], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()?;

        if written.is_some_and(|(_, hand)| !hand) {
            found.push(json!({ "arrow": arrow, "text": label_of(result, comma) }));
        }
    }

    Ok(found)
}

/// arrows_json
///
/// Args:    connection; engine: the lines calculated
/// Returns: the arrows that carry a value, `[{ arrow, result, giver?, line?, hand?, inputs: [{ line,
///          source, input? }] }]`: the line that gives it, its label's own, whether a person wrote its
///          label, and the inputs it may have for itself
pub fn arrows_json(connection: &Connection, engine: &Engine) -> Result<Value, DbError> {
    let mut arrows = Vec::with_capacity(engine.flows.carried.len());

    for flow in &engine.flows.carried {
        let row: Option<(Option<i64>, bool)> = connection
            .prepare_cached("SELECT line, hand FROM arrow_formula WHERE arrow = ?1")?
            .query_row([flow.arrow], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()?;
        let mut arrow = json!({
            "arrow": flow.arrow,
            "result": engine.flow_result(flow),
            "inputs": flow
                .inputs
                .iter()
                .map(|(line, source, input)| {
                    json!({ "line": line, "source": source, "input": input })
                })
                .collect::<Vec<_>>(),
        });

        if let Some(giver) = flow.giver {
            arrow["giver"] = json!(giver);
        }

        if let Some((line, hand)) = row {
            if let Some(line) = line {
                arrow["line"] = json!(line);
            }

            if hand {
                arrow["hand"] = json!(true);
            }
        }

        arrows.push(arrow);
    }

    Ok(Value::Array(arrows))
}

// ---------------------------------------------------------------------------------------------
// An arrow set

/// page_of
///
/// Args:    connection; arrow: an id
/// Returns: the page it is on
pub fn page_of(connection: &Connection, arrow: i64) -> Result<Option<i64>, DbError> {
    let place: Option<(f64, f64)> = connection
        .query_row(
            "SELECT start_x, start_y FROM arrow WHERE id = ?1",
            [arrow],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((x, y)) = place else {
        return Ok(None);
    };

    Ok(connection
        .query_row(
            "SELECT id FROM page WHERE region = ?1",
            [inside_at(x, y)],
            |row| row.get(0),
        )
        .optional()?)
}

// The line of an arrow's own formula
fn line_of(connection: &Connection, arrow: i64) -> Result<Option<i64>, DbError> {
    Ok(connection
        .query_row(
            "SELECT line FROM arrow_formula WHERE arrow = ?1 AND gone IS NULL",
            [arrow],
            |row| row.get(0),
        )
        .optional()?
        .flatten())
}

/// state_of
///
/// Args:    connection; arrow: an id
/// Returns: `{ arrow, state }`, what `set_arrow` takes back: its label, whether a person wrote it, the line
///          of its formula and the inputs it has for itself; None when there is no such arrow
pub fn state_of(connection: &Connection, arrow: i64) -> Result<Option<Value>, DbError> {
    let text: Option<String> = connection
        .query_row("SELECT text FROM arrow WHERE id = ?1", [arrow], |row| {
            row.get(0)
        })
        .optional()?;
    let Some(text) = text else {
        return Ok(None);
    };
    let hand: Option<bool> = connection
        .query_row(
            "SELECT hand FROM arrow_formula WHERE arrow = ?1 AND gone IS NULL",
            [arrow],
            |row| row.get(0),
        )
        .optional()?;
    let inputs: Map<String, Value> = connection
        .prepare_cached("SELECT source, input FROM arrow_input WHERE arrow = ?1")?
        .query_map([arrow], |row| {
            Ok((
                row.get::<_, i64>(0)?.to_string(),
                json!(row.get::<_, String>(1)?),
            ))
        })?
        .collect::<Result<_, _>>()?;
    let variable = match line_of(connection, arrow)? {
        Some(line) => variable_by_id(connection, line)?.map(|variable| kept_line(&variable)),
        None => None,
    };

    Ok(Some(json!({
        "arrow": arrow,
        "state": { "text": text, "hand": hand, "inputs": inputs, "variable": variable },
    })))
}

/// set_arrow
///
/// Args:    connection: in a write transaction; arrow: an id; entry: `input` ("= Cables", the formula its
///          label shows), `text` (a label written by hand, "" to let the server write it), `inputs` (those
///          it has for itself, by the calculation's line, null for the block's own), or `state`; lines: the
///          variables to set with the others'
/// Returns: once they are written
pub fn set_arrow(
    connection: &Connection,
    arrow: i64,
    entry: &Value,
    lines: &mut Vec<Value>,
) -> Result<(), DbError> {
    if let Some(state) = entry.get("state").filter(|state| state.is_object()) {
        return restore(connection, arrow, state, lines);
    }

    if let Some(input) = entry.get("input").and_then(Value::as_str) {
        let input = crate::boxes::resolved(connection, &block_input(input))?;

        match line_of(connection, arrow)? {
            Some(line) => lines.push(json!({ "id": line, "input": input })),
            None => {
                let home =
                    page_of(connection, arrow)?.ok_or_else(|| refused("arrow: on no page"))?;
                let name = free_name(connection, home, "Arrow", 0)?;
                let saved = set_variables(
                    connection,
                    &json!({ "variables": [{ "home": home, "name": name, "title": "", "input": input }] }),
                )?;
                connection.execute(
                    "INSERT OR REPLACE INTO arrow_formula (arrow, line) VALUES (?1, ?2)",
                    params![arrow, saved.created[0]],
                )?;
            }
        }
    }

    if let Some(text) = entry.get("text").and_then(Value::as_str) {
        if let Some(line) = line_of(connection, arrow)? {
            delete_variable(connection, line)?;
        }

        connection.execute(
            "INSERT OR REPLACE INTO arrow_formula (arrow, hand) VALUES (?1, ?2)",
            params![arrow, !text.trim().is_empty()],
        )?;
        write_label(connection, arrow, text)?;
    }

    for (source, input) in entry
        .get("inputs")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        let source: i64 = source
            .parse()
            .map_err(|_| refused("inputs: by the lines' ids"))?;
        write_input(connection, arrow, source, input)?;
    }

    Ok(())
}

fn write_label(connection: &Connection, arrow: i64, text: &str) -> Result<(), DbError> {
    let changed = connection.execute(
        "UPDATE arrow SET text = ?2 WHERE id = ?1 AND text <> ?2",
        params![arrow, text],
    )?;

    if changed > 0 {
        log_arrow_as_it_is(connection, arrow)?;
    }

    Ok(())
}

// An arrow's own value of an input, "" or null for the block's
fn write_input(
    connection: &Connection,
    arrow: i64,
    source: i64,
    input: &Value,
) -> Result<(), DbError> {
    let text = match input {
        Value::String(text) => text.trim().to_owned(),
        Value::Number(number) => number.to_string(),
        _ => String::new(),
    };

    if text.is_empty() {
        connection.execute(
            "DELETE FROM arrow_input WHERE arrow = ?1 AND source = ?2",
            params![arrow, source],
        )?;
    } else if text.chars().count() > 1000 {
        return Err(refused("inputs: 1 000 characters at most"));
    } else {
        connection.execute(
            "INSERT OR REPLACE INTO arrow_input (arrow, source, input) VALUES (?1, ?2, ?3)",
            params![arrow, source, text],
        )?;
    }

    Ok(())
}

fn restore(
    connection: &Connection,
    arrow: i64,
    state: &Value,
    lines: &mut Vec<Value>,
) -> Result<(), DbError> {
    let variable = state.get("variable").filter(|line| line.is_object());
    let line = variable
        .and_then(|line| line.get("id"))
        .and_then(Value::as_i64);

    if let Some(was) = line_of(connection, arrow)?
        && line != Some(was)
    {
        delete_variable(connection, was)?;
    }

    match (line, state.get("hand").and_then(Value::as_bool)) {
        (None, None) => {
            connection.execute("DELETE FROM arrow_formula WHERE arrow = ?1", [arrow])?;
        }
        (line, hand) => {
            connection.execute(
                "INSERT OR REPLACE INTO arrow_formula (arrow, line, hand) VALUES (?1, ?2, ?3)",
                params![arrow, line, hand.unwrap_or(false)],
            )?;
        }
    }

    lines.extend(variable.cloned());
    connection.execute("DELETE FROM arrow_input WHERE arrow = ?1", [arrow])?;

    for (source, input) in state
        .get("inputs")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        if let Ok(source) = source.parse() {
            write_input(connection, arrow, source, input)?;
        }
    }

    write_label(
        connection,
        arrow,
        state.get("text").and_then(Value::as_str).unwrap_or(""),
    )
}

// ---------------------------------------------------------------------------------------------
// The batches

/// is_written
///
/// Args:    connection; arrow: one a batch updates
/// Returns: whether the server writes its label: a page sends an arrow's fields whole, its label as it last
///          saw it
pub fn is_written(connection: &Connection, arrow: i64) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM arrow_formula WHERE arrow = ?1 AND hand = 0 AND gone IS NULL)",
        )?
        .query_row([arrow], |row| row.get(0))?)
}

/// take_with
///
/// Args:    connection: in a batch; arrow: one deleted
/// Returns: once its line went with it, kept for an undo
pub fn take_with(connection: &Connection, arrow: i64) -> Result<(), DbError> {
    let kept = match line_of(connection, arrow)? {
        Some(line) => {
            let kept = variable_by_id(connection, line)?.map(|variable| kept_line(&variable));
            delete_variable(connection, line)?;
            kept.unwrap_or(Value::Null)
        }
        None => Value::Null,
    };
    connection.execute(
        "UPDATE arrow_formula SET gone = ?2 WHERE arrow = ?1",
        params![arrow, kept.to_string()],
    )?;

    Ok(())
}

/// copy_arrows
///
/// Args:    connection: in a batch; pairs: the arrows made from others, (from, to): copied, or made again by
///          an undo; lines: the lines to read for others, those copied with them; again: the lines to give
///          back
/// Returns: whether one of them has a formula, a label written or an input of its own
pub fn copy_arrows(
    connection: &Connection,
    pairs: &[(i64, i64)],
    lines: &mut HashMap<i64, i64>,
    again: &mut Vec<Value>,
) -> Result<bool, DbError> {
    let mut made = false;

    for &(from, to) in pairs {
        made |= connection.execute(
            "INSERT OR REPLACE INTO arrow_input (arrow, source, input)
             SELECT ?2, source, input FROM arrow_input WHERE arrow = ?1",
            params![from, to],
        )? > 0;
        type Row = (Option<i64>, String, bool, Option<String>);
        let row: Option<Row> = connection
            .query_row(
                "SELECT line, wrote, hand, gone FROM arrow_formula WHERE arrow = ?1",
                [from],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()?;
        let Some((line, wrote, hand, gone)) = row else {
            continue;
        };
        made = true;
        let mut shows = None;

        if let Some(home) = page_of(connection, to)? {
            match (&gone, line) {
                (Some(kept), _) => {
                    let mut kept: Value = serde_json::from_str(kept).unwrap_or(Value::Null);

                    if let Some(id) = kept.get("id").and_then(Value::as_i64) {
                        kept["name"] = json!(free_name(connection, home, "Arrow", id)?);
                        kept["home"] = json!(home);
                        again.push(kept);
                        shows = Some(id);
                    }

                    connection.execute("DELETE FROM arrow_formula WHERE arrow = ?1", [from])?;
                }
                (None, Some(line)) => {
                    connection.execute(
                        "INSERT INTO variable (name, kind, number, ord, home, formula, unit, result_unit)
                         SELECT ?2, kind, number, ord, ?3, formula, unit, result_unit
                         FROM variable WHERE id = ?1",
                        params![line, free_name(connection, home, "Arrow", 0)?, home],
                    )?;
                    let id = connection.last_insert_rowid();
                    lines.insert(line, id);
                    shows = Some(id);
                }
                (None, None) => {}
            }
        }

        connection.execute(
            "INSERT OR REPLACE INTO arrow_formula (arrow, line, wrote, hand) VALUES (?1, ?2, ?3, ?4)",
            params![to, shows, wrote, hand],
        )?;
    }

    Ok(made)
}
