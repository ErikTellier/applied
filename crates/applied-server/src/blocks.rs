// The blocks of a whiteboard that calculate (docs/specs/formulas.md, step 3). A block shows a line: its
// name, its formula and its result, each shown or not. Typing "=" first in a block makes its line, which
// belongs to the whiteboard and goes with the block; "Show a value" makes a block show a line that lives
// elsewhere. What a block shows is written in its text, as a linked number is written on its brick: the
// board, the thumbnails and the search read it as any text, and a result that shows the same text writes
// nothing.
//
// A change of a block is one step of the page's history: `set_blocks` answers the states of the blocks
// before and after it, and takes a state back. What a batch does to the blocks is followed in the batch
// itself (`after_batch`): one deleted takes its line with it, one made again by an undo gives it back,
// one copied takes a line of its own, named anew, and blocks copied together read one another.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE, SHAPE_TEXT, inside_at,
    text_size_code,
};
use applied_contracts::change::{BoardChange, BrickPatch};
use applied_contracts::look::NO_LOOK;
use applied_contracts::rich_text::{
    LINE_FORMULA, LINE_NAME, LINE_PLOT, LINE_RESULT, LINE_SET, RUN_MARK, RichLine, SET_MARK, tone,
    write_lines,
};
use applied_formulas::parse::Ref;
use applied_formulas::{Formula, Place};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::calculations::{CopyLines, copy_lines, result_of};
use crate::changes::{BatchError, log_as_it_is, read_brick, update_brick_as};
use crate::db::DbError;
use crate::lettering::{Lettered, SET_MAX_WIDTH, TextFont, hugged_width, text_height};
use crate::lines::{Engine, Input, read_input, split_name};
use crate::prefabs::Parts;
use crate::variables::{KIND_NUMBER, KIND_TEST, Variable, bump, set_variables, variable_by_id};

/// The parts a block shows, added: its name, its formula, its result.
pub const SHOWN_NAME: i64 = 1;
pub const SHOWN_FORMULA: i64 = 2;
pub const SHOWN_RESULT: i64 = 4;
const SHOWN_ALL: i64 = SHOWN_NAME | SHOWN_FORMULA | SHOWN_RESULT;

// The theme's colours: a unit (grey), a test (green, red), a value given (yellow)
const PLAIN: u8 = 0;
const GREY: u8 = 1;
const GREEN: u8 = 3;
const YELLOW: u8 = 4;
const RED: u8 = 6;

// The widest a block grows to show its lines (text-layout.ts, FIT_MAX_WIDTH)
const WIDEST: f64 = 400.0;

thread_local! {
    // The bricks made from another without a batch that says so, the prefabs' copies given what their
    // original gained: (from, to), their blocks made once the batch ends
    static COPIED: RefCell<Vec<(i64, i64)>> = const { RefCell::new(Vec::new()) };
}

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

/// copied
///
/// Args:    from: a brick; to: the one just made from it, outside a batch's own creations
/// Returns: once its block is known to be copied too, when the batch ends
pub(crate) fn copied(from: i64, to: i64) {
    COPIED.with(|copied| copied.borrow_mut().push((from, to)));
}

/// Copies
///
/// Usage:  held while bricks are made from others (`copied`): once dropped, whatever the way out, those whose blocks
///         were not made are forgotten. A batch refused or a preview is never written: its bricks' ids are given again
///         to the next ones drawn, which must not take these blocks.
pub(crate) struct Copies;

impl Drop for Copies {
    fn drop(&mut self) {
        COPIED.with(|copied| copied.borrow_mut().clear());
    }
}

/// after_copies
///
/// Args:    connection: in a write transaction, bricks made from others out of a batch
/// Returns: once their blocks are made, as at the end of a batch
pub(crate) fn after_copies(connection: &Connection) -> Result<(), DbError> {
    if COPIED.with(|copied| !copied.borrow().is_empty()) {
        after_batch(connection, &[], &[], &Parts::default())?;
    }

    Ok(())
}

/// any
///
/// Args:    connection
/// Returns: whether the project has a block that calculates or an object watched, or had one
/// Purpose: a board without a formula reads nothing more
pub fn any(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM brick_formula) OR EXISTS (SELECT 1 FROM brick_test)
                 OR EXISTS (SELECT 1 FROM arrow_formula) OR EXISTS (SELECT 1 FROM text_formula)",
        )?
        .query_row([], |row| row.get(0))?)
}

/// page_of
///
/// Args:    connection; brick: an id
/// Returns: the page the brick is on, None for none (an inside that is no page's)
pub fn page_of(connection: &Connection, brick: i64) -> Result<Option<i64>, DbError> {
    let place: Option<(f64, f64)> = connection
        .prepare_cached("SELECT x, y FROM brick WHERE id = ?1")?
        .query_row([brick], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?;
    let Some((x, y)) = place else {
        return Ok(None);
    };

    Ok(connection
        .prepare_cached("SELECT id FROM page WHERE region = ?1")?
        .query_row([inside_at(x, y)], |row| row.get(0))
        .optional()?)
}

/// free_name
///
/// Args:    connection; home: a page; wanted: a line's name; except: a line that may hold it
/// Returns: it when the page has none, else it with the first number that is free: "Cables 2", then
///          "Cables 3"
pub fn free_name(
    connection: &Connection,
    home: i64,
    wanted: &str,
    except: i64,
) -> Result<String, DbError> {
    let mut taken = connection.prepare_cached(
        "SELECT EXISTS (SELECT 1 FROM variable WHERE home = ?1 AND name = ?2 AND id <> ?3)",
    )?;
    let mut is_taken =
        |name: &str| taken.query_row(params![home, name, except], |row| row.get::<_, bool>(0));

    if !is_taken(wanted)? {
        return Ok(wanted.to_owned());
    }

    // "Cables 2" copied is "Cables 3"
    let (stem, first) = match wanted.rsplit_once(' ') {
        Some((stem, number)) if !stem.trim().is_empty() => match number.parse::<u32>() {
            Ok(number) => (stem, number.saturating_add(1)),
            Err(_) => (wanted, 2),
        },
        _ => (wanted, 2),
    };
    let mut number = first.max(2);

    loop {
        let name = format!("{stem} {number}");

        if !is_taken(&name)? {
            return Ok(name);
        }

        number += 1;
    }
}

// The first "Block n" the page has not: the name of a line no person named, shown to none
pub(crate) fn block_name(connection: &Connection, home: i64) -> Result<String, DbError> {
    let mut taken = connection
        .prepare_cached("SELECT EXISTS (SELECT 1 FROM variable WHERE home = ?1 AND name = ?2)")?;
    let mut number = 1;

    loop {
        let name = format!("Block {number}");

        if !taken.query_row(params![home, name], |row| row.get::<_, bool>(0))? {
            return Ok(name);
        }

        number += 1;
    }
}

/// block_input
///
/// Args:    text: what was typed in a block, its "=" first or not
/// Returns: what its line is given: a number alone, with its unit, is a value given ("= 180 per min" is
///          "180 /min"); anything else a formula
pub fn block_input(text: &str) -> String {
    let text = text.trim();
    let rest = text.strip_prefix('=').unwrap_or(text).trim();

    for given in [rest.to_owned(), rest.replace(" per ", "/")] {
        if let Input::Number { value, unit } = read_input(&given) {
            return match unit {
                Some(unit) => format!("{value} {unit}"),
                None => format!("{value}"),
            };
        }
    }

    format!("= {rest}")
}

// ---------------------------------------------------------------------------------------------
// What a block shows

// The words of a text in a colour of the theme, each in its tone so that a line that wraps between two
// keeps both, up to the line's own colour again
fn toned(text: &str, color: u8) -> String {
    text.split(' ')
        .map(|word| {
            if word.is_empty() {
                String::new()
            } else {
                format!("{}{word}{}", tone(color), tone(PLAIN))
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

// What a result may be, its values off by their tolerances: "from 3.1 to 3.4 V"
fn range_words(result: &Value) -> Option<String> {
    let range = result.get("range")?.as_array()?;
    let (least, most) = (range.first()?.as_str()?, range.get(1)?.as_str()?);
    let unit = result.get("unit").and_then(Value::as_str).unwrap_or("");

    Some(
        format!("from {least} to {most} {unit}")
            .trim_end()
            .to_owned(),
    )
}

/// Face
///
/// Usage:  what a block shows: its text, and the fill its line gives it (0 for none of its own).
#[derive(Debug, Clone, PartialEq)]
pub struct Face {
    pub text: String,
    pub fill: u8,
}

/// The least sides a block takes when it becomes a plot.
const PLOT_SIDES: (f64, f64) = (320.0, 220.0);

/// face_of
///
/// Args:    engine: the lines calculated; results: a trial's, by the lines' ids; result: the line's result
///          (Engine::outcome_json), as it is or as a trial gives it; line: its id; shown: the parts shown
/// Returns: the block's lines and fill. An error is always said, whatever the parts shown
pub fn face_of(
    engine: &Engine,
    results: &Map<String, Value>,
    result: &Value,
    line: i64,
    shown: i64,
) -> Face {
    signed(engine, face_of_points(engine, results, result, line, shown))
}

/// result_words
///
/// Args:    result: a line's (Engine::outcome_json); form: how it is shown (Engine::form)
/// Returns: its result on one line, both exact and as a number when it is known so: "2√2 ≈ 2.828"
pub fn result_words(result: &Value, form: i64) -> String {
    let text = result.get("text").and_then(Value::as_str).unwrap_or("");

    match result.get("exact").and_then(Value::as_str) {
        Some(exact) if form == 1 => exact.to_owned(),
        Some(exact) if form == 0 => format!("{exact} ≈ {text}"),
        _ if result.get("calculated").is_some() => format!("≈ {text}"),
        _ => text.to_owned(),
    }
}

// A face with its numbers as the person's PC writes them
fn signed(engine: &Engine, face: Face) -> Face {
    if engine.comma {
        Face {
            text: crate::boxes::commas(&face.text),
            ..face
        }
    } else {
        face
    }
}

fn face_of_points(
    engine: &Engine,
    results: &Map<String, Value>,
    result: &Value,
    line: i64,
    shown: i64,
) -> Face {
    let mut lines = Vec::new();
    let mut push = |kind: u8, text: String| {
        lines.push(RichLine {
            kind,
            text,
            ..RichLine::default()
        });
    };
    let text = result.get("text").and_then(Value::as_str).unwrap_or("");
    let written = result.get("written").is_some();
    let title = engine.title(line);
    let named = shown & SHOWN_NAME != 0 && !title.is_empty();
    // A letter starts its formula, "Q = …"; a name is a line of its own over it
    let before = if named && crate::formulas_set::is_symbol(&title) {
        format!("{title} = ")
    } else {
        String::new()
    };
    let formula = engine.set_line(line, results, &before);
    // One only written shows nothing else
    let formula_shown = formula.is_some() && (shown & SHOWN_FORMULA != 0 || written);

    if named && (before.is_empty() || !formula_shown) {
        push(LINE_NAME, title.clone());
    }

    // A plot fills its block: its formula, which its curve says, is left to the field and the inspector
    if let Some(plot) = result.get("plot").and_then(Value::as_str) {
        if named && !before.is_empty() {
            push(LINE_NAME, title);
        }

        lines.push(RichLine {
            kind: LINE_PLOT,
            set: plot.to_owned(),
            ..RichLine::default()
        });
        return Face {
            text: write_lines(&lines),
            fill: PLAIN,
        };
    }

    if formula_shown && let Some((set, typed)) = &formula {
        lines.push(RichLine {
            kind: LINE_SET,
            text: typed.clone(),
            set: set.to_string(),
            ..RichLine::default()
        });
    }

    if written {
        return Face {
            text: write_lines(&lines),
            fill: PLAIN,
        };
    }

    let mut push = |kind: u8, text: String| {
        lines.push(RichLine {
            kind,
            text,
            ..RichLine::default()
        });
    };

    if let Some(error) = result.get("error").and_then(Value::as_str) {
        // Left half typed, or with values to fill: it waits, and is no fault
        let empty = result.get("empty").is_some();
        push(
            LINE_FORMULA,
            if result.get("unfinished").is_some() {
                toned("To finish", GREY)
            } else if empty || result.get("fill").is_some() {
                toned(error, GREY)
            } else {
                toned(error, RED)
            },
        );
        return Face {
            text: write_lines(&lines),
            fill: if empty { YELLOW } else { PLAIN },
        };
    }

    let holds = result.get("test").and_then(Value::as_bool);
    let sure = result.get("verdict") != Some(&json!("unsure"));
    let fill = match holds {
        Some(true) if !sure => PLAIN,
        Some(true) => GREEN,
        Some(false) => RED,
        None if formula.is_none() => YELLOW,
        None => PLAIN,
    };

    // A block shows something: its result when its other parts are hidden or it has none of them
    if shown & SHOWN_RESULT != 0
        || ((shown & SHOWN_NAME == 0 || title.is_empty()) && formula.is_none())
        || (shown & SHOWN_FORMULA == 0 && title.is_empty())
    {
        let unit = result.get("unit").and_then(Value::as_str).unwrap_or("");
        let told = result_words(result, engine.form(line));

        // An answer is set as a formula is: its fractions, its powers
        if let Some(set) = result.pointer("/answer/set").and_then(Value::as_str) {
            lines.push(RichLine {
                kind: LINE_SET,
                text: text.to_owned(),
                set: set.to_owned(),
                ..RichLine::default()
            });
            return Face {
                text: write_lines(&lines),
                fill,
            };
        }

        let mut push = |kind: u8, text: String| {
            lines.push(RichLine {
                kind,
                text,
                ..RichLine::default()
            });
        };
        push(
            LINE_RESULT,
            match holds {
                Some(true) if !sure => text.to_owned(),
                Some(holds) => toned(text, if holds { GREEN } else { RED }),
                None => match text.strip_suffix(unit) {
                    Some(number) if !unit.is_empty() => format!("{number}{}", toned(unit, GREY)),
                    _ => told,
                },
            },
        );

        if result.get("calculated").is_some() {
            push(LINE_FORMULA, toned("No closed form found", GREY));
        }

        if let Some(range) = range_words(result) {
            push(LINE_FORMULA, range);
        }
    }

    Face {
        text: write_lines(&lines),
        fill,
    }
}

/// copy_face
///
/// Args:    engine: the lines calculated; results: a trial's, by the lines' ids; copy: a calculation's copy;
///          shown: the parts shown, its inputs being what its formula is to another block
/// Returns: the block's lines: its name after the prefabs' diamond, its first result large, the others and
///          the inputs in grey, and the red of a test that is false
pub fn copy_face(
    engine: &Engine,
    results: &Map<String, Value>,
    copy: &CopyLines,
    shown: i64,
) -> Face {
    signed(engine, copy_face_points(engine, results, copy, shown))
}

fn copy_face_points(
    engine: &Engine,
    results: &Map<String, Value>,
    copy: &CopyLines,
    shown: i64,
) -> Face {
    let mut lines = Vec::new();
    let mut push = |kind: u8, text: String| {
        lines.push(RichLine {
            kind,
            text,
            ..RichLine::default()
        });
    };
    let mut fill = PLAIN;

    if shown & SHOWN_NAME != 0 {
        push(LINE_NAME, format!("◆ {}", copy.title));
    }

    let mut told = Vec::new();

    for (at, (line, name)) in copy.results.iter().enumerate() {
        let result = result_of(engine, results, *line);

        if let Some(error) = result.get("error").and_then(Value::as_str) {
            if !told.contains(&error.to_owned()) {
                push(LINE_FORMULA, toned(error, RED));
                told.push(error.to_owned());
            }

            continue;
        }

        if shown & SHOWN_RESULT == 0 && shown & !SHOWN_RESULT != 0 {
            continue;
        }

        let text = result.get("text").and_then(Value::as_str).unwrap_or("");
        let holds = result.get("test").and_then(Value::as_bool);

        if holds == Some(false) {
            fill = RED;
        }

        let words = match holds {
            Some(holds) => format!("{name}: {}", toned(text, if holds { GREEN } else { RED })),
            None => format!("{text} {}", toned(name, GREY)),
        };
        push(if at == 0 { LINE_RESULT } else { LINE_FORMULA }, words);
    }

    if shown & SHOWN_FORMULA != 0 && !copy.inputs.is_empty() {
        let inputs: Vec<String> = copy
            .inputs
            .iter()
            .map(|(line, name)| {
                let result = result_of(engine, results, *line);
                let text = result.get("text").and_then(Value::as_str).unwrap_or("?");
                format!("{name} {text}")
            })
            .collect();
        push(
            LINE_FORMULA,
            inputs.join(if engine.comma { "; " } else { ", " }),
        );
    }

    // Nothing to show is still a block to press
    if lines.is_empty() {
        lines.push(RichLine {
            kind: LINE_NAME,
            text: format!("◆ {}", copy.title),
            ..RichLine::default()
        });
    }

    Face {
        text: write_lines(&lines),
        fill,
    }
}

// A block whose line is no more
fn deleted_face(engine: &Engine, line: i64) -> Face {
    Face {
        text: write_lines(&[RichLine {
            kind: LINE_FORMULA,
            text: toned(&format!("{} was deleted", engine.title(line)), RED),
            ..RichLine::default()
        }]),
        fill: PLAIN,
    }
}

/// write_blocks
///
/// Args:    connection: in a write transaction; engine: the lines calculated
/// Returns: the last change logged (0 for none): every block that no longer shows its line as it is
///          given its text, and the fill its line gives it
pub fn write_blocks(connection: &Connection, engine: &Engine) -> Result<i64, DbError> {
    type Row = (i64, i64, i64, bool, String, u8, bool, u8, Option<i64>, bool);
    let rows: Vec<Row> = connection
        .prepare_cached(
            "SELECT brick_formula.brick, line, shown, painted, brick.text, brick.fill, brick.rich, shape,
                    section, plain
             FROM brick_formula JOIN brick ON brick.id = brick_formula.brick",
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
            ))
        })?
        .collect::<Result<_, _>>()?;
    let mut seq = 0;
    let none = Map::new();

    for (brick, line, shown, painted, text, fill, rich, shape, section, plain) in rows {
        if plain {
            if let Some(text) = followed(connection, engine, line, &text, rich)? {
                connection
                    .prepare_cached("UPDATE brick SET text = ?2 WHERE id = ?1")?
                    .execute(params![brick, text])?;
                seq = log_as_it_is(connection, brick)?;
            }

            continue;
        }

        let copy = match section {
            Some(section) => copy_lines(connection, section)?,
            None => None,
        };
        let face = if let Some(copy) = copy {
            copy_face(engine, &none, &copy, shown)
        } else if engine.knows(line) {
            face_of(engine, &none, &engine.result(line), line, shown)
        } else {
            deleted_face(engine, line)
        };
        let filled = filled(face.fill, fill, painted, shape);

        if text == face.text && rich && filled.is_none() {
            continue;
        }

        if let Some((fill, painted)) = filled {
            connection
                .prepare_cached("UPDATE brick_formula SET painted = ?2 WHERE brick = ?1")?
                .execute(params![brick, painted])?;
            connection
                .prepare_cached("UPDATE brick SET fill = ?2 WHERE id = ?1")?
                .execute(params![brick, fill])?;
        }

        // A formula of before, set for the first time: its block keeps its width, and is as tall as it needs
        let tall = face.text.contains(SET_MARK) && !text.contains(SET_MARK);
        connection
            .prepare_cached("UPDATE brick SET text = ?2, rich = 1 WHERE id = ?1")?
            .execute(params![brick, face.text])?;

        if tall {
            heighten(connection, brick)?;
        }

        seq = log_as_it_is(connection, brick)?;
    }

    seq = seq.max(crate::text_formulas::write_runs(connection, engine)?);
    // And the texts that cite a value (docs/specs/one-simple-app.md, item 24)
    Ok(seq.max(crate::text_links::refresh(connection, Some(engine))?))
}

// The text of a box read as a person wrote it, once something else than its text changed its value
fn followed(
    connection: &Connection,
    engine: &Engine,
    line: i64,
    text: &str,
    rich: bool,
) -> Result<Option<String>, DbError> {
    let Some((read, _)) = crate::boxes::read_box(text, rich).value else {
        return Ok(None);
    };
    let Some(variable) = variable_by_id(connection, line)?.filter(|own| own.formula.is_none())
    else {
        return Ok(None);
    };
    let unit = crate::boxes::read_box(text, rich)
        .value
        .and_then(|(_, unit)| unit);

    let Some(number) = variable.number else {
        return Ok(None);
    };

    if number == read && unit == variable.unit {
        return Ok(None);
    }

    let mut value = format!("{number}");

    if engine.comma || text.contains(',') {
        value = value.replace('.', ",");
    }

    if let Some(unit) = &variable.unit {
        value = format!("{value} {unit}");
    }

    Ok(Some(crate::boxes::write_box(text, rich, &value)))
}

/// page_title
///
/// Args:    connection; page: an id
/// Returns: its title, "" for no such page: where a formula's names are read from
pub fn page_title(connection: &Connection, page: i64) -> Result<String, DbError> {
    Ok(connection
        .query_row("SELECT title FROM page WHERE id = ?1", [page], |row| {
            row.get(0)
        })
        .optional()?
        .unwrap_or_default())
}

/// shown_lines
///
/// Args:    connection
/// Returns: the lines some block shows, alone or in its copy of a calculation: a change of ten thousand
///          looks for the blocks of those alone
pub fn shown_lines(connection: &Connection) -> Result<HashSet<i64>, DbError> {
    let mut lines: HashSet<i64> = connection
        .prepare_cached(
            "SELECT line FROM brick_formula WHERE section IS NULL AND line IS NOT NULL
             UNION ALL
             SELECT variable.id FROM brick_formula
               JOIN variable ON variable.section = brick_formula.section
               WHERE brick_formula.section IS NOT NULL",
        )?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let texts = crate::text_formulas::places(connection)?;
    lines.extend(texts.iter().map(|(line, _)| *line));

    Ok(lines)
}

/// faces
///
/// Args:    connection; engine: the lines as they are; results: those of a trial, by the lines' ids
/// Returns: `[{ brick, text, fill }]`: what the blocks that show those lines would show, their fill only
///          when it would change
pub fn faces(
    connection: &Connection,
    engine: &Engine,
    results: &Value,
) -> Result<Vec<Value>, DbError> {
    let empty = Map::new();
    let results = results.as_object().unwrap_or(&empty);
    let mut blocks = connection.prepare_cached(
        "SELECT brick_formula.brick, shown, painted, brick.fill, shape, plain, text, rich
         FROM brick_formula
         JOIN brick ON brick.id = brick_formula.brick WHERE line = ?1 AND section IS NULL",
    )?;
    let mut copies = connection.prepare_cached(
        "SELECT brick_formula.brick, shown, painted, brick.fill, shape, brick_formula.section
         FROM brick_formula JOIN brick ON brick.id = brick_formula.brick
         WHERE brick_formula.section = (SELECT section FROM variable WHERE id = ?1)",
    )?;
    let mut found = Vec::new();
    // The blocks of the copies, each once, whatever the number of its lines that change
    let mut told: Vec<i64> = Vec::new();

    for (id, result) in results {
        let Ok(line) = id.parse::<i64>() else {
            continue;
        };

        let mut rows = blocks.query([line])?;

        while let Some(row) = rows.next()? {
            // A box's own text, its number alone changed
            if row.get(5)? {
                if let Some(value) = result.get("text").and_then(Value::as_str) {
                    let text: String = row.get(6)?;
                    let value = if engine.comma || text.contains(',') {
                        crate::boxes::commas(value)
                    } else {
                        value.to_owned()
                    };
                    let text = crate::boxes::write_box(&text, row.get(7)?, &value);
                    found.push(json!({ "brick": row.get::<_, i64>(0)?, "text": text }));
                }

                continue;
            }

            let face = face_of(engine, results, result, line, row.get(1)?);
            let mut block = json!({ "brick": row.get::<_, i64>(0)?, "text": face.text });

            if let Some((fill, _)) = filled(face.fill, row.get(3)?, row.get(2)?, row.get(4)?) {
                block["fill"] = json!(fill);
            }

            found.push(block);
        }

        let mut rows = copies.query([line])?;

        while let Some(row) = rows.next()? {
            let brick: i64 = row.get(0)?;

            if told.contains(&brick) {
                continue;
            }

            told.push(brick);

            if let Some(copy) = copy_lines(connection, row.get(5)?)? {
                let face = copy_face(engine, results, &copy, row.get(1)?);
                let mut block = json!({ "brick": brick, "text": face.text });

                if let Some((fill, _)) = filled(face.fill, row.get(3)?, row.get(2)?, row.get(4)?) {
                    block["fill"] = json!(fill);
                }

                found.push(block);
            }
        }
    }

    // And the texts with one of them among their words
    found.extend(crate::text_formulas::faces(connection, engine, results)?);

    Ok(found)
}

/// filled
///
/// Args:    wanted: the fill a line gives its block; fill: the one it has; painted: whether its line gave
///          it that one; shape: the brick's
/// Returns: the fill to write and whether it is the line's; None to leave it: a person's own choice stays,
///          and a free text, an icon, a picture and a stroke have none
pub fn filled(wanted: u8, fill: u8, painted: bool, shape: u8) -> Option<(u8, bool)> {
    if [SHAPE_TEXT, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE].contains(&shape) {
        return None;
    }

    let its = if painted {
        [YELLOW, GREEN, RED].contains(&fill)
    } else {
        fill == PLAIN
    };

    (its && wanted != fill).then_some((wanted, wanted != PLAIN))
}

// A block made as tall as its lines, its width kept
fn heighten(connection: &Connection, brick: i64) -> Result<(), DbError> {
    let Some(fields) = read_brick(connection, brick)? else {
        return Ok(());
    };
    let lettered = Lettered {
        text: &fields.text,
        size: text_size_code(fields.text_size, fields.text_px),
        shape: fields.shape,
        look: fields.look.unwrap_or(NO_LOOK),
        rich: true,
        font: TextFont::of(fields.font, fields.line_height, &fields.style_more),
    };

    match text_height(&lettered, fields.width) {
        Some(height) if height > fields.height => sized(connection, brick, None, Some(height)),
        _ => Ok(()),
    }
}

// A block grown to show its lines whole, never made smaller
fn fit(connection: &Connection, brick: i64) -> Result<(), DbError> {
    let Some(fields) = read_brick(connection, brick)? else {
        return Ok(());
    };
    let lettered = Lettered {
        text: &fields.text,
        size: text_size_code(fields.text_size, fields.text_px),
        shape: fields.shape,
        look: fields.look.unwrap_or(NO_LOOK),
        rich: true,
        font: TextFont::of(fields.font, fields.line_height, &fields.style_more),
    };
    let wide = hugged_width(&lettered).unwrap_or(fields.width);
    // A long formula makes its block wider than a text does (docs/specs/formulas-for-people.md, item 37)
    let widest = if fields.text.contains(SET_MARK) {
        SET_MAX_WIDTH
    } else {
        WIDEST
    };
    let width = fields.width.max(wide.min(widest.max(fields.width)));
    let height = text_height(&lettered, width)
        .unwrap_or(fields.height)
        .max(fields.height);

    if width > fields.width || height > fields.height {
        sized(connection, brick, Some(width), Some(height))?;
    }

    Ok(())
}

// Whether a block's formula draws a plot, though it may wait for its letters
fn shows_plot(connection: &Connection, brick: i64) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT variable.formula FROM brick_formula JOIN variable ON variable.id = brick_formula.line
             WHERE brick_formula.brick = ?1 AND brick_formula.gone IS NULL",
        )?
        .query_row([brick], |row| row.get::<_, Option<String>>(0))
        .optional()?
        .flatten()
        // Read only when it may be one
        .filter(|formula| Formula::may_plot(formula))
        .is_some_and(|formula| Formula::read(&formula).is_ok_and(|one| one.is_plot())))
}

// A block that has just become a plot, made large enough for its axes to be read
fn unfold(connection: &Connection, brick: i64) -> Result<(), DbError> {
    let Some(fields) = read_brick(connection, brick)? else {
        return Ok(());
    };
    let (width, height) = (
        fields.width.max(PLOT_SIDES.0),
        fields.height.max(PLOT_SIDES.1),
    );

    if width > fields.width || height > fields.height {
        sized(connection, brick, Some(width), Some(height))?;
    }

    Ok(())
}

// A block given a size, its chunk following
fn sized(
    connection: &Connection,
    brick: i64,
    width: Option<f64>,
    height: Option<f64>,
) -> Result<(), DbError> {
    let patch = BrickPatch {
        width,
        height,
        ..BrickPatch::default()
    };
    update_brick_as(connection, brick as u64, &patch, false)?;

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// A block set

// A block's row: its line, the parts shown, whether the line is its own
fn row_of(connection: &Connection, brick: i64) -> Result<Option<(i64, i64, bool)>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT line, shown, own FROM brick_formula WHERE brick = ?1 AND gone IS NULL",
        )?
        .query_row([brick], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .optional()?)
}

// A line as a state keeps it: whole, so that what it was replaces what it is
pub(crate) fn kept_line(variable: &Variable) -> Value {
    let mut value = variable.stored_json();
    value["unit"] = json!(variable.unit);
    value["note"] = json!(variable.note);

    if variable.formula.is_none() {
        value["formula"] = Value::Null;
    }

    // What it is in its calculation, nothing said being something to give back too
    for key in ["part", "given", "source"] {
        if value.get(key).is_none() {
            value[key] = Value::Null;
        }
    }

    value["perArrow"] = json!(variable.per_arrow);
    value["title"] = json!(variable.title);
    value["loose"] = json!(variable.loose);
    value["written"] = json!(variable.written);
    value["view"] = json!(variable.view.map(|view| view.ends()));
    value["form"] = json!(variable.form_name());
    value
}

// The copy of a calculation a block shows, with the parts shown
fn section_row(connection: &Connection, brick: i64) -> Result<Option<(i64, i64)>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT section, shown FROM brick_formula
             WHERE brick = ?1 AND gone IS NULL AND section IS NOT NULL",
        )?
        .query_row([brick], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?)
}

// A block made the one of a copy
fn put_section(
    connection: &Connection,
    brick: i64,
    section: i64,
    shown: i64,
) -> Result<(), DbError> {
    let first = copy_lines(connection, section)?
        .and_then(|copy| copy.results.first().or(copy.inputs.first()).cloned())
        .map_or(0, |(line, _)| line);
    put_row(connection, brick, first, shown, false)?;
    connection.execute(
        "UPDATE brick_formula SET section = ?2 WHERE brick = ?1",
        params![brick, section],
    )?;

    Ok(())
}

/// state_of
///
/// Args:    connection; brick: an object's id
/// Returns: `{ brick, state }`, what `set_blocks` takes back: its text, its look where a formula touches
///          it, the line it shows, with the line itself when it is its own, and the test that watches it;
///          None when there is no such brick
pub fn state_of(connection: &Connection, brick: i64) -> Result<Option<Value>, DbError> {
    let Some(fields) = read_brick(connection, brick)? else {
        return Ok(None);
    };
    let watch: Option<i64> = connection
        .prepare_cached("SELECT test FROM brick_test WHERE brick = ?1")?
        .query_row([brick], |row| row.get(0))
        .optional()?;
    let mut state = json!({
        "text": fields.text,
        "rich": fields.rich.unwrap_or(false),
        "fill": fields.fill,
        "align": fields.align,
        "width": fields.width,
        "height": fields.height,
        "watch": watch,
    });

    if let Some((section, shown)) = section_row(connection, brick)? {
        state["shown"] = json!(shown);
        state["copy"] = json!(crate::calculations::kept(connection, section)?);
    } else if let Some((line, shown, own)) = row_of(connection, brick)? {
        state["line"] = json!(line);
        state["shown"] = json!(shown);
        state["own"] = json!(own);
        state["plain"] = json!(crate::boxes::plain_line(connection, brick)?.is_some());

        if let Some(variable) = variable_by_id(connection, line)? {
            state["variable"] = kept_line(&variable);
        }
    }

    Ok(Some(json!({ "brick": brick, "state": state })))
}

// A block taken back to a state; its line set with the others', after
fn restore(
    connection: &Connection,
    brick: i64,
    state: &Value,
    lines: &mut Vec<Value>,
) -> Result<(), DbError> {
    let line = state.get("line").and_then(Value::as_i64);

    let back = state.get("back").filter(|back| back.is_object());

    if let Some((was, _, true)) = row_of(connection, brick)?
        && line != Some(was)
    {
        match back {
            Some(back) if back["id"] == json!(was) => lines.push(back.clone()),
            _ => delete_line(connection, was)?,
        }
    }

    let copy = state.get("copy").filter(|copy| copy.is_object());

    if let Some((section, _)) = section_row(connection, brick)?
        && copy.is_none_or(|copy| copy["section"]["id"] != json!(section))
    {
        crate::calculations::take(connection, section)?;
    }

    let copy = match copy {
        Some(copy) => {
            crate::calculations::give_back(connection, copy, page_of(connection, brick)?)?
        }
        None => None,
    };

    match line {
        _ if copy.is_some() => {
            let shown = state
                .get("shown")
                .and_then(Value::as_i64)
                .unwrap_or(SHOWN_ALL);
            put_section(connection, brick, copy.unwrap_or(0), shown)?;
        }
        Some(line) => {
            let shown = state
                .get("shown")
                .and_then(Value::as_i64)
                .unwrap_or(SHOWN_ALL);
            let own = state.get("own").and_then(Value::as_bool).unwrap_or(true);
            put_row(connection, brick, line, shown, own)?;
            set_plain(connection, brick, state.get("plain") == Some(&json!(true)))?;
        }
        None => {
            connection.execute("DELETE FROM brick_formula WHERE brick = ?1", [brick])?;
        }
    }

    if let Some(variable) = state
        .get("variable")
        .filter(|variable| variable.is_object())
    {
        lines.push(variable.clone());
    }

    watch(
        connection,
        brick,
        state.get("watch").and_then(Value::as_i64),
    )?;
    connection.execute(
        "UPDATE brick SET text = coalesce(?2, text), rich = coalesce(?3, rich),
           fill = coalesce(?4, fill), align = coalesce(?5, align)
         WHERE id = ?1",
        params![
            brick,
            state.get("text").and_then(Value::as_str),
            state.get("rich").and_then(Value::as_bool),
            state.get("fill").and_then(Value::as_i64),
            state.get("align").and_then(Value::as_i64),
        ],
    )?;
    connection.execute(
        "UPDATE brick_formula SET painted = (SELECT fill IN (3, 4, 6) FROM brick WHERE id = ?1)
         WHERE brick = ?1",
        [brick],
    )?;
    let side = |key: &str| state.get(key).and_then(Value::as_f64);
    sized(connection, brick, side("width"), side("height"))?;
    log_as_it_is(connection, brick)?;

    Ok(())
}

// The test that watches an object set, or taken away
fn watch(connection: &Connection, brick: i64, test: Option<i64>) -> Result<(), DbError> {
    match test {
        Some(test) => connection.execute(
            "INSERT OR REPLACE INTO brick_test (brick, test) VALUES (?1, ?2)",
            params![brick, test],
        )?,
        None => connection.execute("DELETE FROM brick_test WHERE brick = ?1", [brick])?,
    };

    Ok(())
}

fn delete_line(connection: &Connection, line: i64) -> Result<(), DbError> {
    crate::variables::delete_variable(connection, line)?;
    Ok(())
}

// A block's row written
fn put_row(
    connection: &Connection,
    brick: i64,
    line: i64,
    shown: i64,
    own: bool,
) -> Result<(), DbError> {
    connection.execute(
        "INSERT OR REPLACE INTO brick_formula (brick, line, shown, own) VALUES (?1, ?2, ?3, ?4)",
        params![brick, line, shown.clamp(1, SHOWN_ALL), own],
    )?;

    Ok(())
}

// Whether a block is a box whose own text says its value
fn set_plain(connection: &Connection, brick: i64, plain: bool) -> Result<(), DbError> {
    connection.execute(
        "UPDATE brick_formula SET plain = ?2 WHERE brick = ?1",
        params![brick, plain],
    )?;

    Ok(())
}

// A box whose text is a number made a line, when a formula is to read it: nothing of it is changed. A box
// that is one already stays as it is
fn read_as_value(connection: &Connection, brick: i64) -> Result<Result<(), String>, DbError> {
    if row_of(connection, brick)?.is_some() || section_row(connection, brick)?.is_some() {
        return Ok(Ok(()));
    }

    let (Some(fields), Some(home)) = (read_brick(connection, brick)?, page_of(connection, brick)?)
    else {
        return Ok(Err("brick: on no page".into()));
    };
    let read = crate::boxes::read_box(&fields.text, fields.rich.unwrap_or(false));
    let Some((value, unit)) = read.value else {
        return Ok(Err("read: its text is not a number".into()));
    };
    let wanted = read.title.unwrap_or_default().replace('/', " ");
    let name = if wanted.is_empty() {
        block_name(connection, home)?
    } else {
        free_name(connection, home, &wanted, 0)?
    };
    let title = crate::boxes::titled_as(&wanted, &name);
    let line = json!({ "home": home, "name": name, "title": title, "kind": "number", "value": value,
                       "unit": unit });
    let saved = set_variables(connection, &json!({ "variables": [line] }))
        .map_err(|error| refused(plain_words(&error.to_string())))?;
    put_row(connection, brick, saved.created[0], SHOWN_ALL, true)?;
    set_plain(connection, brick, true)?;

    Ok(Ok(()))
}

// A block's line put on a variables page, under its title, the block going on showing it: the change of
// the line (docs/specs/formulas-for-people.md, item 51)
fn constant(
    connection: &Connection,
    brick: i64,
    page: Option<i64>,
) -> Result<Result<Value, String>, DbError> {
    let Some((line, _, true)) = row_of(connection, brick)? else {
        return Ok(Err("constant: its value is kept elsewhere already".into()));
    };
    let Some(variable) = variable_by_id(connection, line)? else {
        return Ok(Err("constant: no such value".into()));
    };
    let (_, own) = split_name(&variable.name);
    let title = variable.title.as_deref().unwrap_or(own);

    if title.is_empty() {
        return Ok(Err(
            "constant: give it a title first, a constant is read by its name".into(),
        ));
    }

    let home = match page {
        Some(page) if crate::lines::is_home(connection, page)? => page,
        Some(_) => return Ok(Err("constant: not a variables page".into())),
        None => crate::lines::default_home(connection)?,
    };
    crate::lines::offer_sections(connection, home)?;
    let name = free_name(
        connection,
        home,
        &crate::lines::whole_name(crate::lines::OFFERED[0], &title.replace('/', " ")),
        line,
    )?;
    put_row(connection, brick, line, SHOWN_ALL, false)?;
    connection.execute(
        "UPDATE brick SET align = ?2 WHERE id = ?1 AND align = ?3",
        params![brick, ALIGN_LEFT, ALIGN_CENTER],
    )?;

    Ok(Ok(
        json!({ "id": line, "home": home, "name": name, "title": null }),
    ))
}

// A line of a variables page made a block's own, on its whiteboard: the change of the line. A calculation's
// stays with it, and so does one whose page has cases, which are read there
fn taken(connection: &Connection, brick: i64, line: i64) -> Result<Result<Value, String>, DbError> {
    let Some(variable) = variable_by_id(connection, line)?
        .filter(|found| found.kind == KIND_NUMBER || found.kind == KIND_TEST)
    else {
        return Ok(Err("take: not a value".into()));
    };
    let Some(home) = page_of(connection, brick)? else {
        return Ok(Err("brick: on no page".into()));
    };
    let stays: bool = connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM variable_section
                            WHERE id = ?1 AND (calculation = 1 OR copy_of IS NOT NULL))
                 OR EXISTS (SELECT 1 FROM variable_case WHERE page = ?2)",
        )?
        .query_row(params![variable.section, variable.home], |row| row.get(0))?;

    if stays {
        return Ok(Err(
            "take: a line of a calculation, or of a page with cases, stays there".into(),
        ));
    }

    end(connection, brick, "")?;
    let (_, own) = split_name(&variable.name);
    let name = free_name(connection, home, own, line)?;
    let title = crate::boxes::titled_as(own, &name);
    put_row(connection, brick, line, SHOWN_ALL, true)?;
    connection.execute(
        "UPDATE brick SET align = ?2 WHERE id = ?1 AND align = ?3",
        params![brick, ALIGN_LEFT, ALIGN_CENTER],
    )?;

    Ok(Ok(
        json!({ "id": line, "home": home, "name": name, "title": title }),
    ))
}

/// set_blocks
///
/// Args:    connection: in a write transaction; body: `{ "blocks": [{ "brick", … }] }`, each with any of
///          `calculation` (a calculation's section, a copy of which the block shows, named `name`) and
///          `inputs` (that copy's, by their names or ids), or an `arrow` in place of a brick
///          (crate::flows::set_arrow);
///          `input` ("= Circuits * 3", "180 per min"), `name`, `unit` (the one its result is shown in),
///          `shown` (the parts, added), `show` (a line that lives elsewhere), `watch` (a test, or null),
///          `loose` (calculated without units), `read` (a box whose text is a number, read by a formula),
///          `view` (the ends of x and of y its plot shows, in the SI's, null for its formula's own),
///          `written` (its formula is only written, or is to calculate), `empty` (a value to fill),
///          `off` (a block no more, its text then `text`), `constant` (its line put on a variables page, by
///          its id, or null for the project's first: the block goes on showing it), `take` (a line of a
///          variables page, which the block then has for its own), or `state`, one that was answered before. A
///          name the page has is its title all the same, and "Cables 2" its name; "" leaves it without one. `was`, `{ text, rich }`, is the text an undo
///          gives back when the page already shows another
/// Returns: `{ before, after, created, missing }`: the states of those blocks, for an undo and a redo, the
///          lines made, and, with `fill: true`, the letters nobody has made that the formulas typed read,
///          `[{ brick, letters }]`, for the page to make boxes of; a BatchError (400) naming what is refused
pub fn set_blocks(connection: &Connection, body: &Value) -> Result<Value, DbError> {
    let Some(list) = body.get("blocks").and_then(Value::as_array) else {
        return Err(refused("blocks: not a list"));
    };
    let mut bricks = Vec::with_capacity(list.len());
    let mut before = Vec::with_capacity(list.len());

    for (index, entry) in list.iter().enumerate() {
        if let Some(arrow) = entry.get("arrow").and_then(Value::as_i64) {
            let state = crate::flows::state_of(connection, arrow)?
                .ok_or_else(|| refused(format!("blocks[{index}].arrow: no such arrow")))?;
            bricks.push(0);
            before.push(state);
            continue;
        }

        // A number nothing had read is a value first: an undo gives the box back with it
        if let (Some(brick), Some(_)) = (
            entry.get("brick").and_then(Value::as_i64),
            entry.get("constant"),
        ) {
            read_as_value(connection, brick)?.map_err(|_| {
                refused(format!(
                    "blocks[{index}]: constant: its text is not a number"
                ))
            })?;
        }

        let state = match entry.get("brick").and_then(Value::as_i64) {
            Some(brick) => state_of(connection, brick)?.map(|state| (brick, state)),
            None => None,
        };
        let Some((brick, mut state)) = state else {
            return Err(refused(format!("blocks[{index}].brick: no such object")));
        };

        for key in ["text", "rich"] {
            if let Some(was) = entry.get("was").and_then(|was| was.get(key)) {
                state["state"][key] = was.clone();
            }
        }

        // A line taken from its page goes back there
        if let Some(line) = entry.get("take").and_then(Value::as_i64)
            && let Some(variable) = variable_by_id(connection, line)?
        {
            state["state"]["back"] = kept_line(&variable);
        }

        bricks.push(brick);
        before.push(state);
    }

    // The lines given back, changed and made, in one set: blocks made together read one another
    let mut lines: Vec<Value> = Vec::new();
    let mut made: Vec<(i64, i64)> = Vec::new();
    // Those that show a plot already: a person's own size stays
    let mut plots = HashSet::new();

    for brick in &bricks {
        if shows_plot(connection, *brick)? {
            plots.insert(*brick);
        }
    }

    let mut grown: Vec<i64> = Vec::new();

    for (index, (entry, &brick)) in list.iter().zip(&bricks).enumerate() {
        let fault = |message: &str| refused(format!("blocks[{index}]: {message}"));

        if let Some(arrow) = entry.get("arrow").and_then(Value::as_i64) {
            crate::flows::set_arrow(connection, arrow, entry, &mut lines)?;
            continue;
        }

        if let Some(state) = entry.get("state").filter(|state| state.is_object()) {
            restore(connection, brick, state, &mut lines)?;
            continue;
        }

        if entry.get("read") == Some(&json!(true)) {
            read_as_value(connection, brick)?.map_err(|message| fault(&message))?;
            continue;
        }

        if let Some(page) = entry.get("constant") {
            lines.push(
                constant(connection, brick, page.as_i64())?.map_err(|message| fault(&message))?,
            );
            grown.push(brick);
            continue;
        }

        if let Some(line) = entry.get("take").and_then(Value::as_i64) {
            lines.push(taken(connection, brick, line)?.map_err(|message| fault(&message))?);
            grown.push(brick);
            continue;
        }

        if entry.get("off").and_then(Value::as_bool) == Some(true) {
            let text = entry.get("text").and_then(Value::as_str).unwrap_or("");
            end(connection, brick, text)?;
            continue;
        }

        if let Some(test) = entry.get("watch") {
            if let Some(test) = test.as_i64()
                && variable_by_id(connection, test)?.is_none_or(|found| found.kind != KIND_TEST)
            {
                return Err(fault("watch: not a test"));
            }

            watch(connection, brick, test.as_i64())?;
        }

        if let Some(line) = entry.get("show").and_then(Value::as_i64) {
            let found = variable_by_id(connection, line)?
                .filter(|found| found.kind == KIND_NUMBER || found.kind == KIND_TEST)
                .ok_or_else(|| fault("show: not a value"))?;

            if let Some((was, _, true)) = row_of(connection, brick)?
                && was != found.id
            {
                delete_line(connection, was)?;
            }

            put_row(
                connection,
                brick,
                found.id,
                SHOWN_NAME | SHOWN_RESULT,
                false,
            )?;

            // With its formula, its lines start at the left, as those of a block of its own
            if entry.get("shown").and_then(Value::as_i64).unwrap_or(0) & SHOWN_FORMULA != 0 {
                connection.execute(
                    "UPDATE brick SET align = ?2 WHERE id = ?1 AND align = ?3",
                    params![brick, ALIGN_LEFT, ALIGN_CENTER],
                )?;
            }

            grown.push(brick);
        }

        if let Some(of) = entry.get("calculation").and_then(Value::as_i64) {
            let home = page_of(connection, brick)?.ok_or_else(|| fault("brick: on no page"))?;
            end(connection, brick, "")?;
            let section = crate::calculations::place(
                connection,
                home,
                of,
                entry.get("name").and_then(Value::as_str),
            )?;
            put_section(connection, brick, section, SHOWN_ALL)?;
            connection.execute(
                "UPDATE brick SET align = ?2 WHERE id = ?1 AND align = ?3",
                params![brick, ALIGN_LEFT, ALIGN_CENTER],
            )?;
            grown.push(brick);
        }

        if let Some((section, _)) = section_row(connection, brick)? {
            set_copy(connection, section, entry, &mut lines)
                .map_err(|error| fault(&error.to_string()))?;

            if let Some(shown) = entry.get("shown").and_then(Value::as_i64) {
                connection.execute(
                    "UPDATE brick_formula SET shown = ?2 WHERE brick = ?1",
                    params![brick, shown.clamp(1, SHOWN_ALL)],
                )?;
            }

            grown.push(brick);
            continue;
        }

        let given = match entry.get("input").and_then(Value::as_str) {
            Some(input) => Some(crate::boxes::resolved(connection, input)?),
            None => None,
        };
        let input = given.as_deref();

        // A box that says its value itself, changed by a slider: its own text is
        if let (Some(line), Some(input)) = (crate::boxes::plain_line(connection, brick)?, input) {
            if input.trim_start().starts_with('=') {
                set_plain(connection, brick, false)?;
                connection.execute(
                    "UPDATE brick SET align = ?2 WHERE id = ?1 AND align = ?3",
                    params![brick, ALIGN_LEFT, ALIGN_CENTER],
                )?;
            } else {
                let (text, rich): (String, bool) = connection.query_row(
                    "SELECT text, rich FROM brick WHERE id = ?1",
                    [brick],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?;
                connection.execute(
                    "UPDATE brick SET text = ?2 WHERE id = ?1",
                    params![brick, crate::boxes::write_box(&text, rich, input.trim())],
                )?;
                log_as_it_is(connection, brick)?;
                lines.push(json!({ "id": line, "input": block_input(input) }));
                continue;
            }
        }

        // The title a text already had stays its formula's
        let had = match (input, entry.get("name")) {
            (Some(_), None) if row_of(connection, brick)?.is_none() => connection
                .query_row(
                    "SELECT text, rich FROM brick WHERE id = ?1",
                    [brick],
                    |row| Ok((row.get::<_, String>(0)?, row.get(1)?)),
                )
                .optional()?
                .and_then(|(text, rich)| crate::boxes::title_line(&text, rich))
                .map(|title| title.replace('/', " ")),
            _ => None,
        };
        let name = entry
            .get("name")
            .and_then(Value::as_str)
            .or(had.as_deref())
            .map(str::trim);

        if name.is_some_and(|name| name.contains('/')) {
            return Err(fault("name: a name without \"/\""));
        }

        let row = row_of(connection, brick)?;
        let empty = entry.get("empty") == Some(&json!(true));
        // "Area = 12 * 3" names the block Area
        let titled = match (input, page_of(connection, brick)?) {
            (Some(input), Some(home)) if input.trim_start_matches([' ', '=']).contains('=') => {
                let place = Place {
                    page: page_title(connection, home)?,
                    section: None,
                };
                let line = row.as_ref().map_or(0, |(line, _, _)| *line);
                Engine::bound(connection)?.titled(line, input, &place, false)
            }
            _ => None,
        };
        let (name, input) = match &titled {
            Some((name, rest)) => (Some(name.as_str()), Some(rest.as_str())),
            None => (name, input),
        };

        match (row, input) {
            (Some((line, _, _)), _) => {
                let mut change = Map::new();

                if let Some(input) = input {
                    change.insert("input".into(), json!(block_input(input)));
                }

                if let Some(name) = name
                    && let Some(variable) = variable_by_id(connection, line)?
                {
                    let home = variable.home.unwrap_or(0);

                    if !name.is_empty() {
                        let (group, _) = split_name(&variable.name);
                        let wanted = crate::lines::whole_name(group, name);
                        let free = free_name(connection, home, &wanted, variable.id)?;
                        // Two boxes may have one title; the lines of a variables page each their own name
                        let title = if variable.section.is_none() {
                            crate::boxes::titled_as(name, &free)
                        } else {
                            Value::Null
                        };
                        change.insert("name".into(), json!(free));
                        change.insert("title".into(), title);
                    } else if variable.section.is_none() && variable.title.as_deref() != Some("") {
                        change.insert("name".into(), json!(block_name(connection, home)?));
                        change.insert("title".into(), json!(""));
                    }
                }

                for key in ["unit", "loose", "written", "empty", "view", "form"] {
                    if let Some(value) = entry.get(key) {
                        change.insert(key.into(), value.clone());
                    }
                }

                if !change.is_empty() {
                    change.insert("id".into(), json!(line));
                    lines.push(Value::Object(change));
                    grown.push(brick);
                }
            }
            (None, input) if input.is_some() || empty => {
                let home = page_of(connection, brick)?.ok_or_else(|| fault("brick: on no page"))?;
                let wanted = name.unwrap_or("");
                let name = if wanted.is_empty() {
                    block_name(connection, home)?
                } else {
                    free_name(connection, home, wanted, 0)?
                };
                let title = crate::boxes::titled_as(wanted, &name);
                let mut line = json!({ "home": home, "name": name, "title": title });

                if let Some(input) = input {
                    line["input"] = json!(block_input(input));
                }

                for key in ["unit", "loose", "written", "empty", "form"] {
                    if let Some(value) = entry.get(key) {
                        line[key] = value.clone();
                    }
                }

                let saved = set_variables(connection, &json!({ "variables": [line] }))
                    .map_err(|error| refused(plain_words(&error.to_string())))?;
                let line = saved.created[0];
                put_row(connection, brick, line, SHOWN_ALL, true)?;
                // Its lines start at the left, unless its text was set at the right by hand
                connection.execute(
                    "UPDATE brick SET align = ?2 WHERE id = ?1 AND align = ?3",
                    params![brick, ALIGN_LEFT, ALIGN_CENTER],
                )?;
                made.push((brick, line));
                grown.push(brick);
            }
            (None, _) if name.is_some_and(|name| !name.is_empty()) => {
                return Err(fault("name: not a block that calculates"));
            }
            (None, _) => {}
        }

        if let Some(shown) = entry.get("shown").and_then(Value::as_i64) {
            connection.execute(
                "UPDATE brick_formula SET shown = ?2 WHERE brick = ?1",
                params![brick, shown.clamp(1, SHOWN_ALL)],
            )?;
            grown.push(brick);
        }
    }

    // Writes what each block shows too
    set_variables(connection, &json!({ "variables": lines }))
        .map_err(|error| refused(plain_words(&error.to_string())))?;

    // A text made a formula, or given back, may hold others among its words
    crate::text_formulas::sync(connection)?;

    for brick in grown {
        fit(connection, brick)?;

        if !plots.contains(&brick) && shows_plot(connection, brick)? {
            unfold(connection, brick)?;
        }
    }

    let mut missing = Vec::new();

    if body.get("fill") == Some(&json!(true)) {
        let engine = Engine::bound(connection)?;

        for (entry, &brick) in list.iter().zip(&bricks) {
            if entry.get("input").is_some()
                && let Some((line, _, true)) = row_of(connection, brick)?
            {
                let letters = engine.unknown(line);

                if !letters.is_empty() {
                    let mut wanted = json!({ "brick": brick, "letters": letters });

                    // A curve is seen at once, its letters being moved after (plots-and-algebra.md, item 13)
                    if engine.plots(line) {
                        wanted["start"] = json!("1");
                    }

                    missing.push(wanted);
                }
            }
        }
    }

    let mut after = Vec::with_capacity(bricks.len());

    for (entry, &brick) in list.iter().zip(&bricks) {
        after.extend(match entry.get("arrow").and_then(Value::as_i64) {
            Some(arrow) => crate::flows::state_of(connection, arrow)?,
            None => state_of(connection, brick)?,
        });
    }

    Ok(json!({
        "before": before,
        "after": after,
        "missing": missing,
        "created": made.iter().map(|(brick, line)| json!({ "brick": brick, "line": line })).collect::<Vec<_>>(),
    }))
}

// A copy of a calculation renamed, or given inputs
fn set_copy(
    connection: &Connection,
    section: i64,
    entry: &Value,
    lines: &mut Vec<Value>,
) -> Result<(), DbError> {
    if entry.get("calculation").is_none()
        && let Some(name) = entry.get("name").and_then(Value::as_str).map(str::trim)
        && !name.is_empty()
        && let Some((page, _)) = crate::lines::section_of(connection, section)?
    {
        let title = crate::calculations::free_title(connection, page, name, section)?;
        crate::lines::set_sections(
            connection,
            &json!({ "sections": [{ "id": section, "title": title }] }),
        )?;
    }

    if let Some(inputs) = entry.get("inputs").and_then(Value::as_object) {
        lines.extend(crate::calculations::input_changes(
            connection, section, inputs,
        )?);
    }

    Ok(())
}

// A block that calculates no more: a plain text again, its own line deleted
fn end(connection: &Connection, brick: i64, text: &str) -> Result<(), DbError> {
    if let Some((section, _)) = section_row(connection, brick)? {
        crate::calculations::take(connection, section)?;
    }

    let Some((line, _, own)) = row_of(connection, brick)? else {
        return Ok(());
    };

    if own {
        delete_line(connection, line)?;
    }

    connection.execute(
        "UPDATE brick SET rich = 0, text = ?2,
           fill = CASE WHEN (SELECT painted FROM brick_formula WHERE brick = ?1) = 1
                        AND fill IN (3, 4, 6) THEN 0 ELSE fill END
         WHERE id = ?1",
        params![brick, text],
    )?;
    connection.execute("DELETE FROM brick_formula WHERE brick = ?1", [brick])?;
    log_as_it_is(connection, brick)?;

    Ok(())
}

// A refusal of the variables without its place in a list nobody typed: "variables[0]: name: …"
fn plain_words(message: &str) -> String {
    match message.split_once("]: ") {
        Some((place, rest)) if place.starts_with("variables[") => rest.to_owned(),
        _ => message.to_owned(),
    }
}

/// changed_since
///
/// Args:    connection; seq: a change's number
/// Returns: the bricks written since, up to 500, with what a block changes of them, `[{ brick, text, rich,
///          fill, align, width, height }]`: the page shows them at once, not at its next reading
pub fn changed_since(connection: &Connection, seq: i64) -> Result<Vec<Value>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT id, text, rich, fill, align, width, height FROM brick
             WHERE id IN (SELECT brick_id FROM brick_change WHERE seq > ?1) LIMIT 500",
        )?
        .query_map([seq], |row| {
            Ok(json!({
                "brick": row.get::<_, i64>(0)?,
                "text": row.get::<_, String>(1)?,
                "rich": row.get::<_, bool>(2)?,
                "fill": row.get::<_, i64>(3)?,
                "align": row.get::<_, i64>(4)?,
                "width": row.get::<_, f64>(5)?,
                "height": row.get::<_, f64>(6)?,
            }))
        })?
        .collect::<Result<_, _>>()?)
}

/// arrows_since
///
/// Args:    connection; seq: a change's number
/// Returns: the arrows whose label was written since, up to 500, `[{ arrow, text }]`
pub fn arrows_since(connection: &Connection, seq: i64) -> Result<Vec<Value>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT id, text FROM arrow
             WHERE id IN (SELECT arrow_id FROM arrow_change WHERE seq > ?1) LIMIT 500",
        )?
        .query_map([seq], |row| {
            Ok(json!({ "arrow": row.get::<_, i64>(0)?, "text": row.get::<_, String>(1)? }))
        })?
        .collect::<Result<_, _>>()?)
}

/// rehomed
///
/// Args:    connection: in a write transaction; line: a line moved to another page; home: that page
/// Returns: once its blocks say whether it is still theirs: a line moved to a variables page lives there
///          ("Move to a variables page"), one given back to its whiteboard is its block's again
pub fn rehomed(connection: &Connection, line: i64, home: i64) -> Result<(), DbError> {
    let whiteboard = !crate::lines::is_home(connection, home)?;
    let bricks: Vec<i64> = connection
        .prepare_cached("SELECT brick FROM brick_formula WHERE line = ?1 AND gone IS NULL")?
        .query_map([line], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    // One block has it for its own, the one it was taken by or the first: with two, deleting one would take
    // it from the other
    let held: Option<i64> = connection
        .prepare_cached("SELECT brick FROM brick_formula WHERE line = ?1 AND own = 1 LIMIT 1")?
        .query_row([line], |row| row.get(0))
        .optional()?;
    let mut owner = None;

    if whiteboard {
        for &brick in held.iter().chain(&bricks) {
            if page_of(connection, brick)? == Some(home) {
                owner = Some(brick);
                break;
            }
        }
    }

    for brick in bricks {
        let own = owner == Some(brick);
        connection.execute(
            "UPDATE brick_formula SET own = ?2 WHERE brick = ?1",
            params![brick, own],
        )?;
    }

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The batches

/// is_block
///
/// Args:    connection; brick: one a batch updates
/// Returns: whether its text is its line's: a batch writes the whole brick, and the text it holds may be
///          older than the result
pub fn is_block(connection: &Connection, brick: i64) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM brick_formula WHERE brick = ?1 AND plain = 0)",
        )?
        .query_row([brick], |row| row.get(0))?)
}

/// after_batch
///
/// Args:    connection: in the batch's transaction, the batch written; changes: the batch; created: the
///          ids it created, by reference; parts: those made from another brick
/// Returns: the last change logged, None when no block had to follow
pub fn after_batch(
    connection: &Connection,
    changes: &[BoardChange],
    created: &[(String, i64)],
    parts: &Parts,
) -> Result<Option<i64>, DbError> {
    let mut pairs = COPIED.with(|copied| std::mem::take(&mut *copied.borrow_mut()));

    if !any(connection)? {
        return Ok(None);
    }

    let mut touched = false;
    // An arrow drawn, moved to another block or deleted changes what the blocks read of theirs
    let speaks = crate::flows::speaks(connection)?;
    // And a number put in a frame whose values are read together, changed there or taken out
    let framed = !crate::boxes::frames_read(connection)?.is_empty();

    for change in changes {
        match change {
            BoardChange::CreateBrick { .. } => touched |= framed,
            BoardChange::UpdateBrick { id, fields }
                if fields.text.is_some() || (framed && fields.parent.is_some()) =>
            {
                touched |= framed || speaks;
                touched |= crate::boxes::follow(connection, *id as i64)?;
                touched |= follow_page(connection, *id as i64)?;
            }
            BoardChange::CreateArrow { .. } => touched |= speaks,
            BoardChange::UpdateArrow { fields, .. } => {
                touched |= speaks
                    && (fields.start.is_some()
                        || fields.end.is_some()
                        || fields.start_head.is_some()
                        || fields.end_head.is_some());
            }
            BoardChange::DeleteArrow { id } => {
                crate::flows::take_with(connection, *id as i64)?;
                touched |= speaks;
            }
            BoardChange::DeleteBrick { id } => {
                touched |= take_with(connection, *id as i64)? || framed;
            }
            BoardChange::UpdateBrick { id, fields } if fields.x.is_some() || fields.y.is_some() => {
                touched |= follow_page(connection, *id as i64)?;
            }
            _ => {}
        }
    }

    pairs.extend(created.iter().filter_map(|(reference, id)| {
        let from = parts
            .links
            .get(reference)
            .or_else(|| parts.sources.get(reference))?;
        Some((*from, *id))
    }));
    let arrows: Vec<(i64, i64)> = created
        .iter()
        .filter_map(|(reference, id)| Some((*parts.arrows.get(reference)?, *id)))
        .collect();
    touched |= copy_blocks(connection, &pairs, &arrows)?;
    // The formulas among the words follow their texts
    let before = crate::agents::journal::change_counter(connection)?;

    if crate::text_formulas::sync(connection)? && !touched {
        let seq = crate::agents::journal::change_counter(connection)?;
        return Ok((seq > before).then_some(seq));
    }

    if touched {
        let (_, seq) = crate::lines::recalculate(connection)?;
        bump(connection)?;
        return Ok((seq > 0).then_some(seq));
    }

    // A prefab's original writes the fields its copies follow, the texts among them: each copy shows its
    // own results again
    let follows: bool = connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM brick_formula
               JOIN prefab_part ON prefab_part.brick = brick_formula.brick)",
        )?
        .query_row([], |row| row.get(0))?;

    // A page saves the text it has, whose formulas may be older than their results
    let runs = changes.iter().any(|change| {
        let text = match change {
            BoardChange::UpdateBrick { fields, .. } => fields.text.as_deref(),
            BoardChange::CreateBrick { brick, .. } => Some(brick.text.as_str()),
            _ => None,
        };
        text.is_some_and(|text| text.contains(RUN_MARK))
    });

    if !follows && !runs {
        return Ok(None);
    }

    let seq = write_blocks(connection, &Engine::load(connection)?)?;

    Ok((seq > 0).then_some(seq))
}

// A block deleted: its own line goes with it, kept for an undo
fn take_with(connection: &Connection, brick: i64) -> Result<bool, DbError> {
    if let Some((section, _)) = section_row(connection, brick)? {
        let kept = crate::calculations::take(connection, section)?;
        connection.execute(
            "UPDATE brick_formula SET gone = ?2 WHERE brick = ?1",
            params![brick, json!(kept).to_string()],
        )?;
        return Ok(true);
    }

    let Some((line, _, true)) = row_of(connection, brick)? else {
        return Ok(false);
    };
    let Some(variable) = variable_by_id(connection, line)? else {
        return Ok(false);
    };
    connection.execute(
        "UPDATE brick_formula SET gone = ?2 WHERE brick = ?1",
        params![brick, kept_line(&variable).to_string()],
    )?;
    delete_line(connection, line)?;

    Ok(true)
}

// A block moved to another page: its own line is that page's, under a name free there
fn follow_page(connection: &Connection, brick: i64) -> Result<bool, DbError> {
    if let Some((section, _)) = section_row(connection, brick)? {
        return match page_of(connection, brick)? {
            Some(page) => crate::calculations::moved(connection, section, page),
            None => Ok(false),
        };
    }

    let Some((line, _, true)) = row_of(connection, brick)? else {
        return Ok(false);
    };
    let (Some(variable), Some(page)) = (
        variable_by_id(connection, line)?,
        page_of(connection, brick)?,
    ) else {
        return Ok(false);
    };

    if variable.home == Some(page) {
        return Ok(false);
    }

    let name = free_name(connection, page, &variable.name, line)?;
    connection.execute(
        "UPDATE variable SET home = ?2, section = NULL, name = ?3 WHERE id = ?1",
        params![line, page, name],
    )?;

    Ok(true)
}

// The blocks of bricks made from others: one made again by an undo gets its line back, with its id; a
// copy gets a line of its own, and those copied together read one another; a block that shows a line from
// elsewhere shows the same one
fn copy_blocks(
    connection: &Connection,
    pairs: &[(i64, i64)],
    arrows: &[(i64, i64)],
) -> Result<bool, DbError> {
    type Row = (i64, i64, bool, bool, Option<String>, Option<i64>, bool);
    // The lines given back, then those copied (from, to)
    let mut again: Vec<Value> = Vec::new();
    let mut lines: HashMap<i64, i64> = HashMap::new();
    // The boxes that say their value themselves, followed once their lines are there
    let mut follows: Vec<i64> = Vec::new();
    let mut made = false;

    for &(from, to) in pairs {
        let row: Option<Row> = connection
            .prepare_cached(
                "SELECT line, shown, own, painted, gone, section, plain FROM brick_formula
                 WHERE brick = ?1",
            )?
            .query_row([from], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                ))
            })
            .optional()?;
        let Some((line, shown, own, painted, gone, section, plain)) = row else {
            continue;
        };
        let home = page_of(connection, to)?;

        // A calculation's copy, given back or copied with its inputs
        if let Some(section) = section {
            let made_one = match (&gone, home) {
                (Some(kept), Some(home)) => {
                    let kept = serde_json::from_str(kept).unwrap_or(Value::Null);
                    connection.execute("DELETE FROM brick_formula WHERE brick = ?1", [from])?;
                    crate::calculations::give_back(connection, &kept, Some(home))?
                }
                (None, Some(home)) if from != to => {
                    crate::calculations::duplicate(connection, section, home, &mut lines)?
                }
                _ => None,
            };

            if let Some(section) = made_one {
                put_section(connection, to, section, shown)?;
                connection.execute(
                    "UPDATE brick_formula SET painted = ?2 WHERE brick = ?1",
                    params![to, painted],
                )?;
                made = true;
            }

            continue;
        }

        let mut shows = line;

        match (gone, own, home) {
            (Some(kept), _, Some(home)) => {
                let mut kept: Value = serde_json::from_str(&kept).unwrap_or_else(|_| json!({}));
                let name = kept.get("name").and_then(Value::as_str).unwrap_or("Block");
                kept["name"] = json!(free_name(connection, home, name, line)?);
                kept["home"] = json!(home);
                again.push(kept);
                connection.execute("DELETE FROM brick_formula WHERE brick = ?1", [from])?;
            }
            (None, true, Some(home)) if from != to => {
                let Some(variable) = variable_by_id(connection, line)? else {
                    continue;
                };
                let name = free_name(connection, home, split_name(&variable.name).1, 0)?;
                connection.execute(
                    "INSERT INTO variable (name, kind, number, ord, home, formula, unit, note,
                                           tolerance, result_unit, loose, written, title, view, form)
                     SELECT ?2, kind, number, ord, ?3, formula, unit, note, tolerance, result_unit,
                            loose, written, CASE WHEN title = '' THEN '' END, view, form
                     FROM variable WHERE id = ?1",
                    params![line, name, home],
                )?;
                shows = connection.last_insert_rowid();
                lines.insert(line, shows);
            }
            _ => {}
        }

        connection.execute(
            "INSERT OR REPLACE INTO brick_formula (brick, line, shown, own, painted, plain)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![to, shows, shown, own, painted, plain],
        )?;
        made = true;

        if plain {
            follows.push(to);
        }
    }

    made |= crate::flows::copy_arrows(connection, arrows, &mut lines, &mut again)?;

    // The formulas copied read the lines copied with them
    for &line in lines.values() {
        let stored: Option<String> = connection.query_row(
            "SELECT formula FROM variable WHERE id = ?1",
            [line],
            |row| row.get(0),
        )?;

        if let Some(stored) = stored
            && let Some(bound) = read_instead(&stored, &lines)
        {
            connection.execute(
                "UPDATE variable SET formula = ?2 WHERE id = ?1",
                params![line, bound],
            )?;
        }
    }

    // An object watched, copied with its test's block, is watched by the copy of the test
    for &(from, to) in pairs {
        let test: Option<i64> = connection
            .prepare_cached("SELECT test FROM brick_test WHERE brick = ?1")?
            .query_row([from], |row| row.get(0))
            .optional()?;

        if let Some(test) = test {
            watch(
                connection,
                to,
                Some(lines.get(&test).copied().unwrap_or(test)),
            )?;
            made = true;
        }
    }

    if !again.is_empty() {
        set_variables(connection, &json!({ "variables": again }))?;
    }

    for brick in follows {
        crate::boxes::follow(connection, brick)?;
    }

    Ok(made)
}

/// read_instead
///
/// Args:    stored: a formula as stored, with ids; lines: the line to read for another, by its id
/// Returns: the formula reading those; None for one that cannot be read or that reads none of them
pub fn read_instead(stored: &str, lines: &HashMap<i64, i64>) -> Option<String> {
    let mut formula = Formula::read(stored).ok()?;
    let mut changed = false;
    formula.each_ref(&mut |read| {
        if let Ref::Id(id) = read
            && let Some(&instead) = lines.get(id)
        {
            *read = Ref::Id(instead);
            changed = true;
        }
    });

    changed.then(|| formula.stored())
}

/// add_places
///
/// Args:    connection; variables: the lines as the description gives them
/// Returns: once each line says the blocks that show it (`blocks: [{ brick, shown, own }]`), the texts that
///          hold it among their words (`texts: [{ brick, run, shown }]`) and the
///          objects a test watches (`watches: [ids]`); a line with none says nothing
pub fn add_places(connection: &Connection, variables: &mut [Value]) -> Result<(), DbError> {
    if !any(connection)? {
        return Ok(());
    }

    let places: HashMap<i64, usize> = variables
        .iter()
        .enumerate()
        .filter_map(|(at, variable)| Some((variable.get("id")?.as_i64()?, at)))
        .collect();
    let mut blocks = connection.prepare_cached(
        "SELECT line, brick_formula.brick, shown, own, plain FROM brick_formula
         JOIN brick ON brick.id = brick_formula.brick WHERE section IS NULL
         ORDER BY line, brick_formula.brick",
    )?;
    let mut rows = blocks.query([])?;

    while let Some(row) = rows.next()? {
        if let Some(&at) = places.get(&row.get(0)?) {
            push_to(
                &mut variables[at],
                "blocks",
                json!({
                    "brick": row.get::<_, i64>(1)?,
                    "shown": row.get::<_, i64>(2)?,
                    "own": row.get::<_, bool>(3)?,
                    "plain": row.get::<_, bool>(4)?,
                }),
            );
        }
    }

    for (line, place) in crate::text_formulas::places(connection)? {
        if let Some(&at) = places.get(&line) {
            push_to(&mut variables[at], "texts", place);
        }
    }

    let mut watched = connection.prepare_cached(
        "SELECT test, brick_test.brick FROM brick_test JOIN brick ON brick.id = brick_test.brick
         ORDER BY test, brick_test.brick",
    )?;
    let mut rows = watched.query([])?;

    while let Some(row) = rows.next()? {
        if let Some(&at) = places.get(&row.get(0)?) {
            push_to(&mut variables[at], "watches", json!(row.get::<_, i64>(1)?));
        }
    }

    Ok(())
}

fn push_to(value: &mut Value, key: &str, entry: Value) {
    match value.get_mut(key).and_then(Value::as_array_mut) {
        Some(list) => list.push(entry),
        None => value[key] = json!([entry]),
    }
}
