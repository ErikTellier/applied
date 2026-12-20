// The calculations written once (docs/specs/formulas.md, items 27 to 29; docs/specs/variables-pages.md,
// items 22 and 23). A calculation is a section of a variables page marked as such. A copy of it is a
// section of its own, on a variables page or on the whiteboard of the block that shows it, whose lines are
// lines as any other: "Cables.machines" is read as any name. `sync` writes the copies' lines again from
// the original's at each change, all but their inputs, which are the copy's own.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::changes::BatchError;
use crate::db::DbError;
use crate::lines::{Engine, section_of, split_name, whole_name};
use crate::variables::{KIND_TEST, set_variables};

/// What a line of a calculation is.
pub const PART_INPUT: i64 = 1;
pub const PART_STEP: i64 = 2;
pub const PART_RESULT: i64 = 3;
/// The arrows that carry a line's value.
pub const GIVEN_ARRIVING: i64 = 1;
pub const GIVEN_LEAVING: i64 = 2;

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

/// Row
///
/// Usage:  a line of a calculation or of a copy, as stored.
#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub id: i64,
    pub name: String,
    kind: i64,
    number: Option<f64>,
    formula: Option<String>,
    unit: Option<String>,
    note: Option<String>,
    tolerance: Option<String>,
    ord: i64,
    source: Option<i64>,
    part: Option<i64>,
    given: i64,
    per_arrow: bool,
}

/// lines_of
///
/// Args:    connection; section: a variables section
/// Returns: its numbers and tests, in their order
pub fn lines_of(connection: &Connection, section: i64) -> Result<Vec<Row>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT id, name, kind, number, formula, unit, note, tolerance, ord, source, part, given,
                    per_arrow
             FROM variable WHERE section = ?1 AND kind IN (1, 3) ORDER BY ord, id",
        )?
        .query_map([section], |row| {
            Ok(Row {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                number: row.get(3)?,
                formula: row.get(4)?,
                unit: row.get(5)?,
                note: row.get(6)?,
                tolerance: row.get(7)?,
                ord: row.get(8)?,
                source: row.get(9)?,
                part: row.get(10)?,
                given: row.get(11)?,
                per_arrow: row.get(12)?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

/// parts_of
///
/// Args:    lines: a calculation's, or a copy's
/// Returns: what each is. One not told is an input when it is given a value, a result when it is a test or
///          a formula that no other of them reads and that no arrow carries, else a step
pub fn parts_of(lines: &[Row]) -> HashMap<i64, i64> {
    let read: HashSet<i64> = lines
        .iter()
        .filter_map(|line| applied_formulas::Formula::read(line.formula.as_deref()?).ok())
        .flat_map(|formula| formula.reads())
        .collect();

    lines
        .iter()
        .map(|line| {
            let part = line.part.unwrap_or(if line.kind == KIND_TEST {
                PART_RESULT
            } else if line.formula.as_deref().is_none_or(str::is_empty) || line.per_arrow {
                PART_INPUT
            } else if read.contains(&line.id) || line.given != 0 {
                PART_STEP
            } else {
                PART_RESULT
            });
            (line.id, part)
        })
        .collect()
}

/// sync
///
/// Args:    connection: in a write transaction
/// Returns: once each copy has the lines of its calculation: those added, renamed, reordered, changed and
///          taken away follow it, and a copy's inputs keep their values
/// Purpose: "a formula changed in it changes in all its copies" (item 29). A calculation with no line left
///          is being deleted: its copies are left as they are, for an undo to find them
pub fn sync(connection: &Connection) -> Result<(), DbError> {
    let copies: Vec<(i64, i64, String, i64)> = connection
        .prepare_cached(
            "SELECT copy.id, copy.page, copy.title, copy.copy_of FROM variable_section AS copy
             JOIN variable_section AS original ON original.id = copy.copy_of
             WHERE copy.copy_of IS NOT NULL ORDER BY copy.copy_of",
        )?
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })?
        .collect::<Result<_, _>>()?;
    let mut original: Option<(i64, Vec<Row>, HashMap<i64, i64>)> = None;

    for (copy, page, title, of) in copies {
        if original.as_ref().is_none_or(|(id, _, _)| *id != of) {
            let lines = lines_of(connection, of)?;
            let parts = parts_of(&lines);
            original = Some((of, lines, parts));
        }

        if let Some((_, lines, parts)) = &original
            && !lines.is_empty()
        {
            sync_copy(connection, (copy, page, &title), lines, parts)?;
        }
    }

    Ok(())
}

// One copy made as its calculation is
fn sync_copy(
    connection: &Connection,
    (copy, page, title): (i64, i64, &str),
    lines: &[Row],
    parts: &HashMap<i64, i64>,
) -> Result<(), DbError> {
    let mut now: HashMap<i64, Row> = HashMap::new();

    for row in lines_of(connection, copy)? {
        match row.source {
            Some(source)
                if lines.iter().any(|line| line.id == source) && !now.contains_key(&source) =>
            {
                now.insert(source, row);
            }
            // A line its calculation has no more
            _ => {
                crate::variables::delete_variable(connection, row.id)?;
            }
        }
    }

    // Those it lacks, made first: the formulas then read the copy's own lines
    let mut ids: HashMap<i64, i64> = now.iter().map(|(source, row)| (*source, row.id)).collect();

    // Two names that change places: each out of the other's way first
    let renamed: Vec<&Row> = lines
        .iter()
        .filter(|line| {
            now.get(&line.id)
                .is_some_and(|row| split_name(&row.name).1 != split_name(&line.name).1)
        })
        .collect();

    if renamed.len() > 1 {
        for line in &renamed {
            connection.execute(
                "UPDATE variable SET name = '~' || id WHERE id = ?1",
                [ids[&line.id]],
            )?;
        }
    }

    for line in lines {
        if let Entry::Vacant(place) = ids.entry(line.id) {
            let name = whole_name(title, split_name(&line.name).1);
            connection.execute(
                "INSERT INTO variable (name, kind, number, formula, ord, home, section, source)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    name,
                    line.kind,
                    line.number,
                    line.formula,
                    line.ord,
                    page,
                    copy,
                    line.id
                ],
            )?;
            place.insert(connection.last_insert_rowid());
        }
    }

    connection
        .prepare_cached(
            "UPDATE variable SET written = NOT written WHERE section = ?1 AND source IS NOT NULL
               AND written <> (SELECT own.written FROM variable AS own WHERE own.id = variable.source)",
        )?
        .execute([copy])?;

    for line in lines {
        let id = ids[&line.id];
        let part = parts[&line.id];
        let row = now.get(&line.id);
        // An input stays the copy's own, once it is one
        let own = part == PART_INPUT && row.is_some_and(|row| row.part == Some(PART_INPUT));
        let name = whole_name(title, split_name(&line.name).1);
        let formula = line
            .formula
            .as_ref()
            .map(|stored| crate::blocks::read_instead(stored, &ids).unwrap_or(stored.clone()));
        let wanted = Row {
            id,
            name,
            kind: line.kind,
            number: line.number,
            formula,
            unit: line.unit.clone(),
            note: line.note.clone(),
            tolerance: line.tolerance.clone(),
            ord: line.ord,
            source: Some(line.id),
            part: Some(part),
            given: line.given,
            per_arrow: line.per_arrow,
        };
        let wanted = match row {
            Some(row) if own => Row {
                kind: row.kind,
                number: row.number,
                formula: row.formula.clone(),
                unit: row.unit.clone(),
                tolerance: row.tolerance.clone(),
                ..wanted
            },
            // A formula's last result is the copy's, calculated after
            Some(row) if line.formula.is_some() => Row {
                number: row.number,
                ..wanted
            },
            _ => wanted,
        };

        if row == Some(&wanted) && renamed.len() < 2 {
            continue;
        }

        connection
            .prepare_cached(
                "UPDATE variable SET name = ?2, kind = ?3, number = ?4, formula = ?5, unit = ?6,
                   note = ?7, tolerance = ?8, ord = ?9, part = ?10, given = ?11, per_arrow = ?12
                 WHERE id = ?1",
            )?
            .execute(params![
                id,
                wanted.name,
                wanted.kind,
                wanted.number,
                wanted.formula,
                wanted.unit,
                wanted.note,
                wanted.tolerance,
                wanted.ord,
                wanted.part,
                wanted.given,
                wanted.per_arrow
            ])?;
    }

    Ok(())
}

/// free_title
///
/// Args:    connection; page: where a copy goes; wanted: its name; except: a section that may hold it
/// Returns: it when no section of the page has it, else with the first number that is free: "Cables 2"
pub fn free_title(
    connection: &Connection,
    page: i64,
    wanted: &str,
    except: i64,
) -> Result<String, DbError> {
    let mut taken = connection.prepare_cached(
        "SELECT EXISTS (SELECT 1 FROM variable_section WHERE page = ?1 AND title = ?2 AND id <> ?3)",
    )?;
    let stem = match wanted.rsplit_once(' ') {
        Some((stem, number)) if !stem.trim().is_empty() && number.parse::<u32>().is_ok() => stem,
        _ => wanted,
    };
    let mut name = wanted.to_owned();
    let mut number = 2;

    while taken.query_row(params![page, name, except], |row| row.get::<_, bool>(0))? {
        name = format!("{stem} {number}");
        number += 1;
    }

    Ok(name)
}

/// place
///
/// Args:    connection: in a write transaction; page: where the copy goes; of: a calculation's section;
///          name: the copy's, the calculation's own title when None
/// Returns: the copy's section, its lines there with the calculation's values
pub fn place(
    connection: &Connection,
    page: i64,
    of: i64,
    name: Option<&str>,
) -> Result<i64, DbError> {
    let original: Option<String> = connection
        .query_row(
            "SELECT title FROM variable_section WHERE id = ?1 AND calculation = 1",
            [of],
            |row| row.get(0),
        )
        .optional()?;
    let title = original.ok_or_else(|| refused("calculation: no such calculation"))?;
    let wanted = match name.map(str::trim) {
        Some(name) if !name.is_empty() => name,
        _ if title.is_empty() => "Calculation",
        _ => &title,
    };

    if wanted.chars().count() > 70 || wanted.contains('/') {
        return Err(refused("name: up to 70 characters, without \"/\""));
    }

    let title = free_title(connection, page, wanted, 0)?;
    let ord: i64 = connection.query_row(
        "SELECT coalesce(max(ord) + 1, 0) FROM variable_section WHERE page = ?1",
        [page],
        |row| row.get(0),
    )?;
    connection.execute(
        "INSERT INTO variable_section (page, title, ord, copy_of) VALUES (?1, ?2, ?3, ?4)",
        params![page, title, ord, of],
    )?;
    let copy = connection.last_insert_rowid();
    let lines = lines_of(connection, of)?;

    if !lines.iter().any(|line| !line.name.is_empty()) {
        return Err(refused("calculation: it has no line yet"));
    }

    sync_copy(connection, (copy, page, &title), &lines, &parts_of(&lines))?;

    Ok(copy)
}

/// input_changes
///
/// Args:    connection; section: a copy; inputs: `{ "time": "0.5 s" }`, by the lines' names or ids
/// Returns: the changes `set_variables` takes to give the copy those inputs
pub fn input_changes(
    connection: &Connection,
    section: i64,
    inputs: &Map<String, Value>,
) -> Result<Vec<Value>, DbError> {
    let lines = lines_of(connection, section)?;
    let mut changes = Vec::with_capacity(inputs.len());

    for (key, input) in inputs {
        let line = lines
            .iter()
            .find(|line| split_name(&line.name).1 == key || line.id.to_string() == *key)
            .filter(|line| line.part == Some(PART_INPUT));
        let Some(line) = line else {
            let known: Vec<&str> = lines
                .iter()
                .filter(|line| line.part == Some(PART_INPUT))
                .map(|line| split_name(&line.name).1)
                .collect();
            return Err(refused(format!(
                "inputs: {key} is not an input here. The inputs are {}",
                known.join(", ")
            )));
        };
        let text = match input {
            Value::String(text) => text.clone(),
            Value::Number(number) => number.to_string(),
            _ => return Err(refused(format!("inputs: {key}: not a value"))),
        };
        changes.push(json!({ "id": line.id, "input": crate::blocks::block_input(&text) }));
    }

    Ok(changes)
}

/// check_copy
///
/// Args:    connection; line: a line an entry changes; entry: as set_variables takes it
/// Returns: an error for a change that is its calculation's to make: a copy's line is its own in its value
///          alone, when it is an input
pub fn check_copy(
    connection: &Connection,
    line: i64,
    name: &str,
    entry: &Value,
) -> Result<(), DbError> {
    let has = |keys: &[&str]| keys.iter().any(|key| entry.get(key).is_some());

    // A line given back whole, by an undo
    if has(&["stored", "source"]) {
        return Ok(());
    }

    let row: Option<(Option<i64>, Option<i64>, Option<i64>)> = connection
        .prepare_cached("SELECT source, part, section FROM variable WHERE id = ?1")?
        .query_row([line], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .optional()?;
    let Some((Some(_), part, Some(section))) = row else {
        return Ok(());
    };
    let of: Option<String> = connection
        .query_row(
            "SELECT original.title FROM variable_section AS copy
             JOIN variable_section AS original ON original.id = copy.copy_of WHERE copy.id = ?1",
            [section],
            |row| row.get(0),
        )
        .optional()?;
    let Some(of) = of else {
        return Ok(());
    };
    let own = part == Some(PART_INPUT);

    if has(&[
        "name", "line", "section", "home", "part", "given", "perArrow",
    ]) || (!own
        && has(&[
            "input",
            "text",
            "formula",
            "value",
            "kind",
            "unit",
            "tolerance",
        ]))
    {
        return Err(refused(format!(
            "{}: it is the calculation {of} that says it. Change it there",
            name.replace('/', ".")
        )));
    }

    Ok(())
}

/// write_marks
///
/// Args:    connection; line: a line just written; entry: with any of `part` ("input", "step", "result",
///          null to tell by itself), `given` ("arriving", "leaving", null), `perArrow` and `source`
/// Returns: once they are kept; one line of a section is given to the arrows of each way
pub fn write_marks(connection: &Connection, line: i64, entry: &Value) -> Result<(), DbError> {
    if let Some(part) = entry.get("part") {
        let part = match part {
            Value::Null => None,
            Value::String(part) if part == "input" => Some(PART_INPUT),
            Value::String(part) if part == "step" => Some(PART_STEP),
            Value::String(part) if part == "result" => Some(PART_RESULT),
            _ => return Err(refused("part: input, step, result or null")),
        };
        connection.execute(
            "UPDATE variable SET part = ?2 WHERE id = ?1",
            params![line, part],
        )?;
    }

    if let Some(given) = entry.get("given") {
        let given = match given {
            Value::Null => 0,
            Value::String(way) if way == "arriving" => GIVEN_ARRIVING,
            Value::String(way) if way == "leaving" => GIVEN_LEAVING,
            _ => return Err(refused("given: arriving, leaving or null")),
        };

        if given != 0 {
            connection.execute(
                "UPDATE variable SET given = 0 WHERE given = ?2 AND id <> ?1
                   AND section = (SELECT section FROM variable WHERE id = ?1)",
                params![line, given],
            )?;
        }

        connection.execute(
            "UPDATE variable SET given = ?2 WHERE id = ?1",
            params![line, given],
        )?;
    }

    if let Some(own) = entry.get("perArrow").and_then(Value::as_bool) {
        connection.execute(
            "UPDATE variable SET per_arrow = ?2 WHERE id = ?1",
            params![line, own],
        )?;
    }

    if let Some(source) = entry.get("source") {
        connection.execute(
            "UPDATE variable SET source = ?2 WHERE id = ?1",
            params![line, source.as_i64()],
        )?;
    }

    Ok(())
}

/// part_name
///
/// Args:    part: as stored
/// Returns: as the JSON says it
pub fn part_name(part: i64) -> &'static str {
    match part {
        PART_INPUT => "input",
        PART_RESULT => "result",
        _ => "step",
    }
}

/// given_name
///
/// Args:    given: as stored
/// Returns: as the JSON says it, None for a value no arrow carries
pub fn given_name(given: i64) -> Option<&'static str> {
    match given {
        GIVEN_ARRIVING => Some("arriving"),
        GIVEN_LEAVING => Some("leaving"),
        _ => None,
    }
}

/// add_parts
///
/// Args:    connection; variables: the lines as the description gives them
/// Returns: once each line of a calculation or of a copy says what it is (`part`), told or not
pub fn add_parts(connection: &Connection, variables: &mut [Value]) -> Result<(), DbError> {
    let sections: Vec<i64> = connection
        .prepare_cached(
            "SELECT id FROM variable_section WHERE calculation = 1 OR copy_of IS NOT NULL",
        )?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    if sections.is_empty() {
        return Ok(());
    }

    let mut parts: HashMap<i64, i64> = HashMap::new();

    for section in sections {
        parts.extend(parts_of(&lines_of(connection, section)?));
    }

    for variable in variables {
        if let Some(part) = variable
            .get("id")
            .and_then(Value::as_i64)
            .and_then(|id| parts.get(&id))
        {
            variable["part"] = json!(part_name(*part));
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The block of a copy

/// CopyLines
///
/// Usage:  what the block of a copy shows: its name, its results, its inputs (id and name).
pub struct CopyLines {
    pub title: String,
    pub results: Vec<(i64, String)>,
    pub inputs: Vec<(i64, String)>,
}

/// copy_lines
///
/// Args:    connection; section: a copy's
/// Returns: what its block shows; None when there is no such section. The inputs each arrow has for itself
///          are said on the arrows
pub fn copy_lines(connection: &Connection, section: i64) -> Result<Option<CopyLines>, DbError> {
    let Some((_, title)) = section_of(connection, section)? else {
        return Ok(None);
    };
    let lines = lines_of(connection, section)?;
    let parts = parts_of(&lines);
    let of = |part: i64| -> Vec<(i64, String)> {
        lines
            .iter()
            .filter(|line| parts[&line.id] == part && !(part == PART_INPUT && line.per_arrow))
            .map(|line| (line.id, split_name(&line.name).1.to_owned()))
            .collect()
    };

    Ok(Some(CopyLines {
        title,
        results: of(PART_RESULT),
        inputs: of(PART_INPUT),
    }))
}

/// kept
///
/// Args:    connection; section: a copy's
/// Returns: the copy whole, `{ section, lines }`, as `give_back` takes it; None for no such section
pub fn kept(connection: &Connection, section: i64) -> Result<Option<Value>, DbError> {
    let found: Option<(i64, String, i64, Option<i64>)> = connection
        .query_row(
            "SELECT page, title, ord, copy_of FROM variable_section WHERE id = ?1",
            [section],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()?;
    let Some((page, title, ord, of)) = found else {
        return Ok(None);
    };
    let mut lines = Vec::new();

    for line in lines_of(connection, section)? {
        if let Some(variable) = crate::variables::variable_by_id(connection, line.id)? {
            lines.push(crate::blocks::kept_line(&variable));
        }
    }

    Ok(Some(json!({
        "section": { "id": section, "page": page, "title": title, "ord": ord, "copyOf": of },
        "lines": lines,
    })))
}

/// give_back
///
/// Args:    connection: in a write transaction; kept: as `kept` gave it; page: where it goes now, the one
///          it had when None
/// Returns: the copy's section, made again under its ids when it was gone, its inputs as they were
pub fn give_back(
    connection: &Connection,
    kept: &Value,
    page: Option<i64>,
) -> Result<Option<i64>, DbError> {
    let mut section = kept["section"].clone();
    let Some(id) = section.get("id").and_then(Value::as_i64) else {
        return Ok(None);
    };
    let Some(page) = page.or_else(|| section.get("page").and_then(Value::as_i64)) else {
        return Ok(None);
    };
    let wanted = section
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("Calculation")
        .to_owned();
    let title = free_title(connection, page, &wanted, id)?;
    section["title"] = json!(title);
    section["page"] = json!(page);
    let lines: Vec<Value> = kept["lines"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|line| {
            let mut line = line.clone();
            let own = line
                .get("line")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            line["name"] = json!(whole_name(&title, &own));
            line["home"] = json!(page);
            line["section"] = json!(id);
            line
        })
        .collect();
    set_variables(
        connection,
        &json!({ "sections": [section], "variables": lines }),
    )?;

    Ok(Some(id))
}

/// take
///
/// Args:    connection: in a write transaction; section: a copy's
/// Returns: the copy as it was (`kept`), once it and its lines are deleted
pub fn take(connection: &Connection, section: i64) -> Result<Option<Value>, DbError> {
    let was = kept(connection, section)?;

    for line in lines_of(connection, section)? {
        crate::variables::delete_variable(connection, line.id)?;
    }

    connection.execute("DELETE FROM variable_section WHERE id = ?1", [section])?;

    Ok(was)
}

/// duplicate
///
/// Args:    connection: in a write transaction; section: a copy's; page: where the new one goes; lines: the
///          lines to read for others, to which its own are added
/// Returns: the new section, its inputs those of the one copied
pub fn duplicate(
    connection: &Connection,
    section: i64,
    page: i64,
    lines: &mut HashMap<i64, i64>,
) -> Result<Option<i64>, DbError> {
    let Some((_, title)) = section_of(connection, section)? else {
        return Ok(None);
    };
    let title = free_title(connection, page, &title, 0)?;
    connection.execute(
        "INSERT INTO variable_section (page, title, ord, copy_of)
         SELECT ?2, ?3, (SELECT coalesce(max(ord) + 1, 0) FROM variable_section WHERE page = ?2), copy_of
         FROM variable_section WHERE id = ?1",
        params![section, page, title],
    )?;
    let made = connection.last_insert_rowid();

    for line in lines_of(connection, section)? {
        connection.execute(
            "INSERT INTO variable (name, kind, number, ord, home, section, formula, unit, note,
                                   tolerance, result_unit, source, part, given, per_arrow, written)
             SELECT ?2, kind, number, ord, ?3, ?4, formula, unit, note, tolerance, result_unit,
                    source, part, given, per_arrow, written
             FROM variable WHERE id = ?1",
            params![
                line.id,
                whole_name(&title, split_name(&line.name).1),
                page,
                made
            ],
        )?;
        lines.insert(line.id, connection.last_insert_rowid());
    }

    Ok(Some(made))
}

/// moved
///
/// Args:    connection: in a write transaction; section: a copy's; page: the one its block went to
/// Returns: whether it had to follow: the section and its lines are that page's, under a title free there
pub fn moved(connection: &Connection, section: i64, page: i64) -> Result<bool, DbError> {
    let Some((was, title)) = section_of(connection, section)? else {
        return Ok(false);
    };

    if was == page {
        return Ok(false);
    }

    let free = free_title(connection, page, &title, section)?;
    connection.execute(
        "UPDATE variable_section SET page = ?2, title = ?3 WHERE id = ?1",
        params![section, page, free],
    )?;

    for line in lines_of(connection, section)? {
        connection.execute(
            "UPDATE variable SET home = ?2, name = ?3 WHERE id = ?1",
            params![line.id, page, whole_name(&free, split_name(&line.name).1)],
        )?;
    }

    Ok(true)
}

/// result_of
///
/// Args:    engine: the lines calculated; results: a trial's, by the lines' ids; line: a line
/// Returns: its result, the trial's when it has one
pub fn result_of(engine: &Engine, results: &Map<String, Value>, line: i64) -> Value {
    results
        .get(&line.to_string())
        .cloned()
        .unwrap_or_else(|| engine.result(line))
}
