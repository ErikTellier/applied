// The formulas among the words of a text (docs/specs/formulas-for-people.md, items 35 and 36). A text holds each one
// whole, as one run of its characters (applied-contracts, rich_text.rs): its number here, its letters placed
// and what it reads as. The text alone says which formulas there are: the page writes the run where the caret is
// and saves its text as any other, and `sync` follows, in the same batch. A formula whose run is there has a
// line on the whiteboard, named by its title; one whose run is gone has none, and an undo that gives the run back
// gives the line back with it. A run never changes: a formula written again is another run of the same line, so that
// an undo of the text is an undo of the formula. Two texts may hold one run, a copy: they show the same line, until
// one of them is written again.

use std::collections::{HashMap, HashSet};

use applied_contracts::brick::MAX_TEXT_LENGTH;
use applied_contracts::rich_text::{RUN_IDS, RunPart, TextRun, split_runs, write_link, write_run};
use applied_formulas::{Names, Place, bind_typed, lex::piece};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::blocks::{
    SHOWN_FORMULA, SHOWN_RESULT, block_input, block_name, free_name, kept_line, page_of, page_title,
};
use crate::changes::{BatchError, log_as_it_is};
use crate::db::DbError;
use crate::lines::{Engine, is_home, split_name};
use crate::variables::{delete_variable, set_variables, variable_by_id};

const SHOWN_BOTH: i64 = SHOWN_FORMULA | SHOWN_RESULT;

// The bricks whose text holds a formula, read through the index of them alone
const WITH_RUNS: &str = "SELECT id, text FROM brick WHERE instr(text, char(57350)) > 0 ORDER BY id";

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

// A refusal of the variables without its place in a list nobody typed
fn plain_words(error: DbError) -> DbError {
    let message = error.to_string();

    match message.split_once("]: ") {
        Some((place, rest)) if place.starts_with("variables[") => refused(rest),
        _ => error,
    }
}

/// any
///
/// Args:    connection
/// Returns: whether the project has a formula in a text, or had one
pub fn any(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached("SELECT EXISTS (SELECT 1 FROM text_formula)")?
        .query_row([], |row| row.get(0))?)
}

// A formula's row
struct Row {
    line: Option<i64>,
    shown: i64,
    kept: Value,
    held: bool,
}

fn row_of(connection: &Connection, run: i64) -> Result<Option<Row>, DbError> {
    let row: Option<(Option<i64>, i64, String, bool)> = connection
        .prepare_cached("SELECT line, shown, kept, held FROM text_formula WHERE id = ?1")?
        .query_row([run], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
        .optional()?;

    Ok(row.map(|(line, shown, kept, held)| Row {
        line,
        shown,
        kept: serde_json::from_str(&kept).unwrap_or(Value::Null),
        held,
    }))
}

// The formulas the texts hold, each with the bricks that do, in the bricks' order. Those this project does not
// know, pasted from another, stay the letters they were
fn present(connection: &Connection) -> Result<Vec<(i64, Vec<i64>)>, DbError> {
    let mut found: Vec<(i64, Vec<i64>)> = Vec::new();
    let mut places: HashMap<i64, usize> = HashMap::new();
    let mut known = connection.prepare_cached("SELECT 1 FROM text_formula WHERE id = ?1")?;
    let mut texts = connection.prepare_cached(WITH_RUNS)?;
    let mut rows = texts.query([])?;

    while let Some(row) = rows.next()? {
        let brick: i64 = row.get(0)?;
        let text: String = row.get(1)?;

        for part in split_runs(&text) {
            let RunPart::Run(run) = part else {
                continue;
            };

            if let Some(&at) = places.get(&run.id) {
                if !found[at].1.contains(&brick) {
                    found[at].1.push(brick);
                }
            } else if known.exists([run.id])? {
                places.insert(run.id, found.len());
                found.push((run.id, vec![brick]));
            }
        }
    }

    Ok(found)
}

// A formula's line as set_variables takes it: on its page, under a name free there, in place of `line` when it has one
fn entry(
    connection: &Connection,
    kept: &Value,
    line: Option<i64>,
    home: i64,
) -> Result<Value, DbError> {
    let mut entry = kept.clone();
    let title = match kept.get("title").and_then(Value::as_str) {
        Some(title) => title.to_owned(),
        None => split_name(kept.get("name").and_then(Value::as_str).unwrap_or(""))
            .1
            .to_owned(),
    };

    if let Some(fields) = entry.as_object_mut() {
        for key in ["id", "ord", "section", "page", "line"] {
            fields.remove(key);
        }
    }

    let name = if title.is_empty() {
        block_name(connection, home)?
    } else {
        free_name(connection, home, &title, line.unwrap_or(0))?
    };
    entry["home"] = json!(home);
    entry["title"] = crate::boxes::titled_as(&title, &name);
    entry["name"] = json!(name);

    if let Some(line) = line {
        entry["id"] = json!(line);
    }

    Ok(entry)
}

// A formula's line made as the formula says, or made again: its id
fn hold(
    connection: &Connection,
    run: i64,
    kept: &Value,
    line: Option<i64>,
    home: i64,
) -> Result<i64, DbError> {
    let entry = entry(connection, kept, line, home)?;
    let made = set_variables(connection, &json!({ "variables": [entry] })).map_err(plain_words)?;
    let line = match line {
        Some(line) => line,
        None => made.created[0],
    };
    connection.execute(
        "UPDATE text_formula SET line = ?2, held = 1 WHERE id = ?1",
        params![run, line],
    )?;

    Ok(line)
}

/// sync
///
/// Args:    connection: in a write transaction, the texts written
/// Returns: whether a line changed: each formula in a text has its line, as it was written, on the page it is
///          on; one in no text has none any more, kept for an undo
pub fn sync(connection: &Connection) -> Result<bool, DbError> {
    if !any(connection)? {
        return Ok(false);
    }

    let present = present(connection)?;
    let there: HashSet<i64> = present.iter().map(|(run, _)| *run).collect();
    let held: Vec<(i64, i64)> = connection
        .prepare_cached("SELECT id, line FROM text_formula WHERE held = 1 ORDER BY id")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut changed = false;
    // The lines no text shows any more as they are
    let mut left: HashSet<i64> = HashSet::new();

    for (run, line) in held {
        if there.contains(&run) {
            continue;
        }

        if let Some(variable) = variable_by_id(connection, line)? {
            connection.execute(
                "UPDATE text_formula SET kept = ?2 WHERE id = ?1",
                params![run, kept_line(&variable).to_string()],
            )?;
            left.insert(line);
        }

        connection.execute("UPDATE text_formula SET held = 0 WHERE id = ?1", [run])?;
        changed = true;
    }

    let mut back = Vec::new();

    for (run, bricks) in &present {
        let Some(row) = row_of(connection, *run)? else {
            continue;
        };

        if let (true, Some(line)) = (row.held, row.line) {
            changed |= follow_page(connection, line, bricks)?;
            continue;
        }

        // Written again, the line is the same one, unless another text still shows it as it was
        let line = match row.line {
            Some(line) if left.remove(&line) || variable_by_id(connection, line)?.is_none() => {
                Some(line)
            }
            _ => None,
        };
        back.push((*run, row.kept, line, bricks[0]));
    }

    // Their names are free for those that come back
    for &line in &left {
        delete_variable(connection, line)?;
    }

    for (run, kept, line, brick) in back {
        if let Some(home) = page_of(connection, brick)? {
            hold(connection, run, &kept, line, home)?;
            changed = true;
        }
    }

    if changed {
        crate::lines::recalculate(connection)?;
        crate::variables::bump(connection)?;
    }

    Ok(changed)
}

// A formula whose text went to another page: its line is that page's, under a name free there
fn follow_page(connection: &Connection, line: i64, bricks: &[i64]) -> Result<bool, DbError> {
    let Some(variable) = variable_by_id(connection, line)? else {
        return Ok(false);
    };
    let home = variable.home.unwrap_or(0);

    if is_home(connection, home)? {
        return Ok(false);
    }

    let mut first = None;

    for &brick in bricks {
        let page = page_of(connection, brick)?;

        if page == Some(home) {
            return Ok(false);
        }

        first = first.or(page);
    }

    let Some(page) = first else {
        return Ok(false);
    };
    let name = free_name(connection, page, &variable.name, line)?;
    connection.execute(
        "UPDATE variable SET home = ?2, section = NULL, name = ?3 WHERE id = ?1",
        params![line, page, name],
    )?;

    Ok(true)
}

// ---------------------------------------------------------------------------------------------
// What a formula shows

// A formula as a text holds it: its title, its formula and its result, those shown, one after the other
fn drawn(engine: &Engine, results: &Map<String, Value>, run: i64, line: i64, shown: i64) -> String {
    let known;
    let result = match results.get(&line.to_string()) {
        Some(result) => result,
        None => {
            known = engine.result(line);
            &known
        }
    };
    let written = result.get("written").is_some();
    let title = engine.title(line);
    let formula = engine.pieces(line, results);
    let with_result = !written && (shown & SHOWN_RESULT != 0 || formula.is_none());
    // The result alone is a value in its sentence; with more, it says what it is the value of
    let alone = with_result && shown & SHOWN_FORMULA == 0;
    let mut laid = Vec::new();
    let mut typed = Vec::new();

    if !alone {
        if !title.is_empty() {
            laid.push(piece(line, &title));
            typed.push(title);
        }

        if let Some((pieces, text)) = formula {
            laid.push(pieces);
            typed.push(text);
        }
    }

    let (mut laid, mut typed) = (laid.join(" = "), typed.join(" = "));

    if with_result {
        let worth = match result.get("text") {
            Some(_) => crate::blocks::result_words(result, engine.form(line)),
            None => "?".to_owned(),
        };
        let worth = worth.as_str();
        let worth = if engine.comma {
            crate::boxes::commas(worth)
        } else {
            worth.to_owned()
        };
        let sign = match (laid.is_empty(), result.get("test").is_some()) {
            (true, _) => "",
            (_, true) => " -> ",
            // "solve(x^2 = 4; x) = x = 2" would say twice that one is another
            _ if result.pointer("/answer/solution") == Some(&json!(true)) => " => ",
            _ => " = ",
        };
        // An answer is set as a formula is, a number written as it is
        laid = match result.pointer("/answer/typed").and_then(Value::as_str) {
            Some(answer) => format!("{laid}{sign}{answer}"),
            None => format!("{laid}{sign}\"{worth}\""),
        };
        typed = format!("{typed}{sign}{worth}");
    }

    write_run(&TextRun {
        id: run,
        set: &crate::formulas_set::set_text(&laid, engine.comma),
        text: &typed.replace('\n', " "),
    })
}

// A text with its formulas as the lines now are, or as a trial's results make them, those of its lines alone; None
// when it is the same
fn redrawn(
    connection: &Connection,
    engine: &Engine,
    tried: Option<&Map<String, Value>>,
    text: &str,
) -> Result<Option<String>, DbError> {
    let none = Map::new();
    let mut out = String::with_capacity(text.len());

    for part in split_runs(text) {
        let run = match part {
            RunPart::Words(words) => {
                out.push_str(words);
                continue;
            }
            RunPart::Link(link) => {
                out.push_str(&write_link(&link));
                continue;
            }
            RunPart::Run(run) => run,
        };
        let line = row_of(connection, run.id)?.and_then(|row| Some((row.line?, row.shown)));

        match line {
            Some((line, shown))
                if engine.knows(line)
                    && tried.is_none_or(|tried| tried.contains_key(&line.to_string())) =>
            {
                out.push_str(&drawn(engine, tried.unwrap_or(&none), run.id, line, shown));
            }
            _ => out.push_str(&write_run(&run)),
        }
    }

    Ok((out != text).then_some(out))
}

fn texts(connection: &Connection) -> Result<Vec<(i64, String)>, DbError> {
    Ok(connection
        .prepare_cached(WITH_RUNS)?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?)
}

/// write_runs
///
/// Args:    connection: in a write transaction; engine: the lines calculated
/// Returns: the last change logged (0 for none): every text whose formulas are no longer as their lines are,
///          written again
pub fn write_runs(connection: &Connection, engine: &Engine) -> Result<i64, DbError> {
    if !any(connection)? {
        return Ok(0);
    }

    let mut seq = 0;

    for (brick, text) in texts(connection)? {
        // One that a longer result would make too long to be read again stays as it was
        if let Some(text) = redrawn(connection, engine, None, &text)?
            && text.chars().count() <= MAX_TEXT_LENGTH
        {
            connection
                .prepare_cached("UPDATE brick SET text = ?2, rich = 1 WHERE id = ?1")?
                .execute(params![brick, text])?;
            seq = log_as_it_is(connection, brick)?;
        }
    }

    Ok(seq)
}

/// faces
///
/// Args:    connection; engine: the lines as they are; results: those of a trial, by the lines' ids
/// Returns: `[{ brick, text }]`: the texts whose formulas would show something else
pub fn faces(
    connection: &Connection,
    engine: &Engine,
    results: &Map<String, Value>,
) -> Result<Vec<Value>, DbError> {
    if !any(connection)? {
        return Ok(Vec::new());
    }

    let mut found = Vec::new();

    for (brick, text) in texts(connection)? {
        if let Some(text) = redrawn(connection, engine, Some(results), &text)? {
            found.push(json!({ "brick": brick, "text": text }));
        }
    }

    Ok(found)
}

/// places
///
/// Args:    connection
/// Returns: the formulas the texts hold: each one's line, with `{ brick, run, shown }`
pub fn places(connection: &Connection) -> Result<Vec<(i64, Value)>, DbError> {
    if !any(connection)? {
        return Ok(Vec::new());
    }

    let mut found = Vec::new();

    for (run, bricks) in present(connection)? {
        let Some(row) = row_of(connection, run)? else {
            continue;
        };

        if let Some(line) = row.line {
            for brick in bricks {
                found.push((
                    line,
                    json!({ "brick": brick, "run": run, "shown": row.shown }),
                ));
            }
        }
    }

    Ok(found)
}

// ---------------------------------------------------------------------------------------------
// A formula written

/// unmade
///
/// Args:    formula: one typed among words, without its "="; names, place: those it may read, and where it is
/// Returns: whether it reads letters that stand for nothing there: it is then only written
pub fn unmade(formula: &str, names: &Names, place: &Place) -> bool {
    bind_typed(formula, names, place, false).is_ok_and(|read| {
        !applied_formulas::unknown(&read, &Names::new(Vec::new()), place).is_empty()
    })
}

// What a person wrote, its name apart: `title`, `input`, and `written` when it reads letters nobody has made: in a
// sentence no box is made for them to be filled
fn typed(
    engine: &Engine,
    connection: &Connection,
    input: &str,
    line: i64,
    home: i64,
) -> Result<Value, DbError> {
    let place = Place {
        page: page_title(connection, home)?,
        section: None,
    };
    let input = crate::boxes::resolved(connection, input)?;
    let (title, rest) = engine
        .titled(line, &input, &place, true)
        .unwrap_or((String::new(), input));

    if title.contains('/') {
        return Err(refused("name: a name without \"/\""));
    }

    let input = block_input(&rest);
    let unmade = input
        .strip_prefix('=')
        .is_some_and(|formula| unmade(formula, &engine.names, &place));
    let mut kept = json!({ "title": title, "input": input });

    if unmade {
        kept["written"] = json!(true);
    }

    Ok(kept)
}

/// make
///
/// Args:    connection: in a write transaction; body: `{ page, input?, of?, shown?, written?, unit?, loose? }`: the
///          page the text is on, what was typed, "= Q = V*S" or "= 3 m", and the formula it takes the place of,
///          which it is but for what is given
/// Returns: `{ run, text }`: the formula and what a text holds of it. No line is made nor changed until a text
///          has it; a BatchError (400) says what is refused
pub fn make(connection: &Connection, body: &Value) -> Result<Value, DbError> {
    let home = body
        .get("page")
        .and_then(Value::as_i64)
        .ok_or_else(|| refused("page: needed"))?;
    let engine = Engine::load(connection)?;
    let of = match body.get("of").and_then(Value::as_i64) {
        Some(of) => Some(row_of(connection, of)?.ok_or_else(|| refused("of: no such formula"))?),
        None => None,
    };
    let line = of.as_ref().and_then(|of| of.line);
    let held = match line {
        Some(line) if of.as_ref().is_some_and(|of| of.held) => variable_by_id(connection, line)?,
        _ => None,
    };
    let was = match (&held, &of) {
        (Some(variable), _) => kept_line(variable),
        (None, Some(of)) => of.kept.clone(),
        (None, None) => Value::Null,
    };
    let given = match (body.get("input").and_then(Value::as_str), &held) {
        (Some(input), _) => Some(input.to_owned()),
        // To calculate, or only written: read again, as it was typed
        (None, held) if body.get("written").is_some() && !was.is_null() => {
            let typed = match held {
                Some(variable) => engine.typed_text(variable.id),
                // In no text yet, or not any more: its line is made for the time of reading it
                None => {
                    connection.execute_batch("SAVEPOINT text_formula_read")?;
                    let read = entry(connection, &was, None, home).and_then(|entry| {
                        let made = set_variables(connection, &json!({ "variables": [entry] }))?;
                        Ok(Engine::load(connection)?.typed_text(made.created[0]))
                    });
                    connection.execute_batch(
                        "ROLLBACK TO text_formula_read; RELEASE text_formula_read",
                    )?;
                    read?
                }
            };
            typed.map(|text| format!("= {text}"))
        }
        _ => None,
    };
    let mut kept = match given {
        Some(input) => {
            let mut kept = typed(&engine, connection, &input, line.unwrap_or(0), home)?;

            if body.get("input").is_none() {
                kept["title"] = was["title"].clone();
                kept["name"] = was["name"].clone();
            }

            // A formula changed stays in the unit it was shown in
            let formula = kept["input"]
                .as_str()
                .is_some_and(|input| input.starts_with('='));

            for key in ["unit", "loose", "form"] {
                if formula && was["formula"].is_string() && !was[key].is_null() {
                    kept[key] = was[key].clone();
                }
            }

            kept
        }
        None if was.is_null() => return Err(refused("input: needed")),
        None => was,
    };

    // The unit of a value is in what was typed
    let formula = kept["formula"].is_string()
        || kept["input"]
            .as_str()
            .is_some_and(|input| input.starts_with('='));

    for key in ["written", "unit", "loose", "form"] {
        if let Some(value) = body.get(key).filter(|_| formula) {
            kept[key] = value.clone();
        }
    }

    let shown = body
        .get("shown")
        .and_then(Value::as_i64)
        .or(of.as_ref().map(|of| of.shown));

    if shown.is_some_and(|shown| ![SHOWN_FORMULA, SHOWN_RESULT, SHOWN_BOTH].contains(&shown)) {
        return Err(refused("shown: 2, 4 or 6"));
    }

    // Drawn as a text will have it, then left until one does
    let run = free_id(connection)?;
    connection.execute_batch("SAVEPOINT text_formula")?;
    let drawing = drawn_once(connection, run, &kept, line, home, shown);
    connection.execute_batch("ROLLBACK TO text_formula; RELEASE text_formula")?;
    let (text, shown) = drawing?;
    connection.execute(
        "INSERT INTO text_formula (id, line, shown, kept) VALUES (?1, ?2, ?3, ?4)",
        params![run, line, shown, kept.to_string()],
    )?;

    Ok(json!({ "run": run, "text": text }))
}

// What a text will hold of a formula, its line made for it, and the parts shown: a test says its formula alone
fn drawn_once(
    connection: &Connection,
    run: i64,
    kept: &Value,
    line: Option<i64>,
    home: i64,
    shown: Option<i64>,
) -> Result<(String, i64), DbError> {
    connection.execute(
        "INSERT INTO text_formula (id, kept) VALUES (?1, ?2)",
        params![run, kept.to_string()],
    )?;
    let line = hold(connection, run, kept, line, home)?;
    let engine = Engine::load(connection)?;
    let test = engine.result(line).get("test").is_some();
    let shown = shown.unwrap_or(if test { SHOWN_FORMULA } else { SHOWN_BOTH });

    Ok((drawn(&engine, &Map::new(), run, line, shown), shown))
}

// A number no formula has, at random: a text pasted in another project does not name one of its own
fn free_id(connection: &Connection) -> Result<i64, DbError> {
    loop {
        let id: i64 = connection.query_row(
            "SELECT (random() & 9223372036854775807) % ?1",
            [RUN_IDS],
            |row| row.get(0),
        )?;

        if row_of(connection, id)?.is_none() {
            return Ok(id);
        }
    }
}

/// said
///
/// Args:    connection; run: a formula's number
/// Returns: `{ run, input, shown, line? }`, what its field shows to change it, its title with it; None for no such
///          formula
pub fn said(connection: &Connection, run: i64) -> Result<Option<Value>, DbError> {
    let Some(row) = row_of(connection, run)? else {
        return Ok(None);
    };
    let held = match row.line.filter(|_| row.held) {
        Some(line) => variable_by_id(connection, line)?,
        None => None,
    };
    let engine = Engine::load(connection)?;
    let (title, input) = match &held {
        Some(variable) => {
            let told = variable.json_with(&engine);
            (
                engine.title(variable.id),
                told.get("typed").unwrap_or(&told["input"]).clone(),
            )
        }
        None => (
            row.kept["title"].as_str().unwrap_or("").to_owned(),
            row.kept["input"].clone(),
        ),
    };
    let input = input
        .as_str()
        .unwrap_or("")
        .trim_start_matches(['=', ' '])
        .to_owned();
    let mut value = json!({
        "run": run,
        "shown": row.shown,
        "input": if title.is_empty() {
            format!("= {input}")
        } else {
            format!("= {title} = {input}")
        },
    });

    if let Some(variable) = held {
        value["line"] = json!(variable.id);
    }

    Ok(Some(value))
}
