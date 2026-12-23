// The cases side by side of a variables page, the tolerances and the value found (docs/specs/formulas.md,
// items 35 to 38; docs/specs/variables-pages.md, items 10, 20 and 21).
//
// A page has no case, or two to eight of them, one in use. A line given a value has the same in every case
// until it is changed in one: it then has a row a case. The lines hold the values of the case in use, so
// that the rest of the project reads them as it reads any; the others are calculated beside, on the same
// sheet. The page's cases are set whole (`set_cases`): each action of the page is undone by the cases as
// they were.

use std::collections::{HashMap, HashSet};

use applied_formulas::find::{Search, find, nearest_part};
use applied_formulas::sheet::Sheet;
use applied_formulas::{Line, Quantity, Unit, Value as Worth};
use rusqlite::{Connection, params};
use serde_json::{Value, json};

use crate::changes::BatchError;
use crate::db::DbError;
use crate::lines::{Engine, Input, read_input, shown_number};

/// The most cases a page has.
pub const MAX_CASES: usize = 8;

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

// A value given as its cell shows it
fn written(number: f64, unit: Option<&str>) -> String {
    match unit {
        Some(unit) => format!("{number} {unit}"),
        None => format!("{number}"),
    }
}

/// cases_json
///
/// Args:    connection
/// Returns: the pages' cases, `[{ id, page, name, inUse, values: { line: "220 mm" } }]`, in their order:
///          `values` has the lines whose value is not the same in all
pub fn cases_json(connection: &Connection) -> Result<Vec<Value>, DbError> {
    let mut cases: Vec<Value> = connection
        .prepare_cached("SELECT id, page, name, in_use FROM variable_case ORDER BY page, ord, id")?
        .query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "page": row.get::<_, i64>(1)?,
                "name": row.get::<_, String>(2)?,
                "inUse": row.get::<_, bool>(3)?,
                "values": {},
            }))
        })?
        .collect::<Result<_, _>>()?;

    if cases.is_empty() {
        return Ok(cases);
    }

    let places: HashMap<i64, usize> = cases
        .iter()
        .enumerate()
        .filter_map(|(at, case)| Some((case["id"].as_i64()?, at)))
        .collect();
    let mut values = connection.prepare_cached(
        "SELECT \"case\", line, variable_case_value.number, variable_case_value.unit
         FROM variable_case_value JOIN variable ON variable.id = line
         WHERE variable.formula IS NULL ORDER BY line",
    )?;
    let mut rows = values.query([])?;

    while let Some(row) = rows.next()? {
        if let Some(&at) = places.get(&row.get(0)?) {
            let unit: Option<String> = row.get(3)?;
            cases[at]["values"][row.get::<_, i64>(1)?.to_string()] =
                json!(written(row.get(2)?, unit.as_deref()));
        }
    }

    Ok(cases)
}

/// set_cases
///
/// Args:    connection: in a write transaction; body: `{ cases: [{ page, cases: [{ id?, name, inUse?,
///          values? }] }] }`, a page's cases whole, as `cases_json` gives them: none, or two to eight
/// Returns: whether anything was set; the values of the case in use are the lines' from then on
pub fn set_cases(connection: &Connection, body: &Value) -> Result<bool, DbError> {
    let Some(pages) = body.get("cases").and_then(Value::as_array) else {
        return Ok(false);
    };

    for (index, entry) in pages.iter().enumerate() {
        let fault = |message: &str| refused(format!("cases[{index}]: {message}"));
        let page = entry
            .get("page")
            .and_then(Value::as_i64)
            .ok_or_else(|| fault("page: needed"))?;

        if !crate::lines::is_home(connection, page)? {
            return Err(fault("page: not a variables page"));
        }

        let cases = entry
            .get("cases")
            .and_then(Value::as_array)
            .ok_or_else(|| fault("cases: needed"))?;

        if cases.len() == 1 || cases.len() > MAX_CASES {
            return Err(fault("a page has two to eight cases, or none"));
        }

        let names: HashSet<&str> = cases
            .iter()
            .filter_map(|case| case.get("name").and_then(Value::as_str))
            .map(str::trim)
            .filter(|name| !name.is_empty() && name.chars().count() <= 40)
            .collect();

        if names.len() < cases.len() {
            return Err(fault(
                "each case has a name of its own, up to 40 characters",
            ));
        }

        connection.execute(
            "DELETE FROM variable_case_value WHERE \"case\" IN
               (SELECT id FROM variable_case WHERE page = ?1)",
            [page],
        )?;
        connection.execute("DELETE FROM variable_case WHERE page = ?1", [page])?;
        let used = cases
            .iter()
            .position(|case| case.get("inUse").and_then(Value::as_bool) == Some(true))
            .unwrap_or(0);

        for (at, case) in cases.iter().enumerate() {
            connection.execute(
                "INSERT INTO variable_case (id, page, name, ord, in_use) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    case.get("id").and_then(Value::as_i64),
                    page,
                    case["name"].as_str().unwrap_or("").trim(),
                    at as i64,
                    at == used
                ],
            )?;
            let id = connection.last_insert_rowid();

            for (line, text) in case
                .get("values")
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
            {
                let line: i64 = line
                    .parse()
                    .map_err(|_| fault("values: by the lines' ids"))?;
                let Input::Number { value, unit } = read_input(text.as_str().unwrap_or("")) else {
                    return Err(fault(
                        "a case changes a value: a formula is the same in all",
                    ));
                };
                let here = connection.execute(
                    "INSERT INTO variable_case_value (\"case\", line, number, unit)
                     SELECT ?1, id, ?3, ?4 FROM variable
                     WHERE id = ?2 AND home = ?5 AND kind = 1 AND formula IS NULL",
                    params![id, line, value, unit, page],
                )?;

                if here > 0 && at == used {
                    connection.execute(
                        "UPDATE variable SET number = ?2, unit = ?3 WHERE id = ?1",
                        params![line, value, unit],
                    )?;
                    crate::variables::write_followers(connection, line, &json!(value))?;
                }
            }
        }
    }

    Ok(!pages.is_empty())
}

/// keep
///
/// Args:    connection: in a write transaction
/// Returns: once the case in use has the values its lines have now, a slider or a block having changed
///          them; a line made a formula is the same in all
pub fn keep(connection: &Connection) -> Result<(), DbError> {
    let any: bool = connection
        .prepare_cached("SELECT EXISTS (SELECT 1 FROM variable_case_value)")?
        .query_row([], |row| row.get(0))?;

    if any {
        connection.execute_batch(
            "DELETE FROM variable_case_value WHERE line IN
               (SELECT id FROM variable WHERE formula IS NOT NULL);
             UPDATE variable_case_value SET number = variable.number, unit = variable.unit
               FROM variable, variable_case
               WHERE variable.id = line AND variable_case.id = variable_case_value.\"case\"
                 AND variable_case.in_use = 1
                 AND (variable_case_value.number IS NOT variable.number
                   OR variable_case_value.unit IS NOT variable.unit);",
        )?;
    }

    Ok(())
}

/// in_case
///
/// Args:    engine: the lines calculated; case: one of cases_json's
/// Returns: a sheet where its values stand in place of those in use, and the lines that changes
pub fn in_case(engine: &Engine, case: &Value) -> (Sheet, HashSet<i64>) {
    let mut sheet = engine.sheet.clone();

    for (line, text) in case["values"].as_object().into_iter().flatten() {
        let Ok(id) = line.parse::<i64>() else {
            continue;
        };

        if let Input::Number { value, unit } = read_input(text.as_str().unwrap_or(""))
            && let Ok(quantity) = Quantity::read(&format!("{value}"), unit.as_deref().unwrap_or(""))
        {
            sheet.set(Line::value(id, quantity));
        }
    }

    let changed = crate::lines::calculate(&mut sheet).into_iter().collect();
    (sheet, changed)
}

/// add_cases
///
/// Args:    connection; engine; variables: the lines as the description gives them
/// Returns: the cases (`cases_json`), once each line whose result differs in a case that is not in use
///          says it: `cases: { case: { input?, result } }`
pub fn add_cases(
    connection: &Connection,
    engine: &Engine,
    variables: &mut [Value],
) -> Result<Vec<Value>, DbError> {
    let cases = cases_json(connection)?;

    for case in cases.iter().filter(|case| case["inUse"] == json!(false)) {
        let id = case["id"].to_string();
        let (sheet, changed) = in_case(engine, case);
        let tolerances = engine.tolerances_in(&sheet);

        for variable in variables.iter_mut() {
            let Some(line) = variable.get("id").and_then(Value::as_i64) else {
                continue;
            };

            if variable["home"] != case["page"] || !changed.contains(&line) {
                continue;
            }

            let mut told = json!({ "result": engine.result_in(&sheet, line, &tolerances) });

            if let Some(text) = case["values"].get(line.to_string()) {
                told["input"] = text.clone();
            }

            if variable.get("cases").is_none() {
                variable["cases"] = json!({});
            }

            variable["cases"][&id] = told;
        }
    }

    Ok(cases)
}

// ---------------------------------------------------------------------------------------------
// Find a value

// The range searched when none is given: from a thousandth to a thousand times the value, on its side of 0;
// a value of 0 is looked for around it
fn around(value: f64, factor: f64) -> (f64, f64) {
    if value == 0.0 {
        (-1000.0 * factor, 1000.0 * factor)
    } else {
        (value / 1000.0, value * 1000.0)
    }
}

/// find_value
///
/// Args:    engine: the lines calculated; body: `{ line, goal, by, from?, to? }`: the line wanted, what it
///          is to be ("0.7", "12 V", in the line's unit when it has none), the value changed, and the ends
///          of the range searched, in that value's unit
/// Returns: `{ solutions: [{ input, text, gives, nearest?: { input, text, gives } }], from, to, now }`: every value
///          that gives it, with the nearest part sold of a resistance, a capacitance or an inductance and
///          what the line is with it, and the range searched. Nothing is changed
pub fn find_value(engine: &Engine, body: &Value) -> Result<Value, String> {
    let id = |key: &str| {
        body.get(key)
            .and_then(Value::as_i64)
            .filter(|id| engine.knows(*id))
            .ok_or_else(|| format!("{key}: no such line"))
    };
    let (line, by) = (id("line")?, id("by")?);
    let goal = match body.get("goal") {
        Some(Value::String(goal)) => goal.trim().to_owned(),
        Some(Value::Number(goal)) => goal.to_string(),
        _ => return Err("goal: needed".into()),
    };
    let shown_in = match engine.sheet.outcome(line) {
        Some(Ok(Worth::Number(now))) => engine.chosen(line).or_else(|| now.unit()),
        _ => engine.chosen(line),
    };
    let goal = match read_input(&goal) {
        Input::Number { value, unit: None } => match &shown_in {
            Some(unit) => Quantity::of(value, &unit.clone().into()),
            None => Quantity::plain(value),
        },
        Input::Number {
            value,
            unit: Some(unit),
        } => Quantity::read(&format!("{value}"), &unit).map_err(|fault| fault.plain())?,
        _ => return Err(format!("{goal} is not a value")),
    };
    let now = match &engine.sheet.line(by).map(|line| &line.given) {
        Some(applied_formulas::sheet::Given::Value(quantity)) => quantity.clone(),
        _ => return Err(format!("{} is calculated, not given", engine.name(by))),
    };
    let unit = engine.given_unit(by);
    let (factor, offset) = unit
        .as_ref()
        .map_or((1.0, 0.0), |unit| (unit.factor, unit.offset));
    let number = |key: &str| body.get(key).and_then(Value::as_f64);
    let (least, most) = around(now.value, factor);
    let from = number("from").map_or(least, |from| from * factor + offset);
    let to = number("to").map_or(most, |to| to * factor + offset);
    let step = crate::trace::mark("formulas calculate");
    let found = find(
        &engine.sheet,
        &Search {
            line,
            goal,
            by,
            from,
            to,
        },
    )?;
    drop(step);
    let mut sheet = engine.sheet.behind(line);
    let mut gives = |quantity: &Quantity| {
        sheet.set(Line::value(by, quantity.clone()));
        sheet.calculate();
        sheet.outcome(line).map_or(Value::Null, |outcome| {
            engine.outcome_json(outcome, engine.chosen(line).as_ref())
        })
    };
    let told = |quantity: &Quantity| {
        let shown = quantity.shown(None);
        // As its cell takes it, whole: 16.2 nF is shown, 16.2417 nF is kept
        let own = quantity.unit();
        let number = round_to(shown_number(quantity, own.as_ref()));
        json!({
            "input": written(number, own.map(|unit| unit.text()).as_deref()),
            "text": shown.text(),
        })
    };
    let solutions: Vec<Value> = found
        .into_iter()
        .map(|value| {
            let quantity = Quantity {
                value,
                ..now.clone()
            };
            let mut solution = told(&quantity);
            solution["gives"] = gives(&quantity);

            if let Some(part) = nearest_part(&quantity) {
                let mut nearest = told(&part);
                nearest["gives"] = gives(&part);
                solution["nearest"] = nearest;
            }

            solution
        })
        .collect();
    let end = |value: f64| {
        json!(
            Quantity {
                value,
                ..now.clone()
            }
            .shown(None)
            .text()
        )
    };

    Ok(json!({
        "solutions": solutions,
        "from": end(from.min(to)),
        "to": end(from.max(to)),
        "now": engine.result(line),
    }))
}

// A value found without the digits no calculation can tell: nine figures
fn round_to(value: f64) -> f64 {
    format!("{value:.8e}").parse().unwrap_or(value)
}

/// tell_doubt
///
/// Args:    doubt: a line's; chosen: the unit it is shown in; name: a line's name; sheet: where the values
///          given are; value: the line's result, which is told the rest
/// Purpose: the range of a number ("from 3.1 V to 3.4 V"), what a test is at worst and the case that fails
pub fn tell_doubt(
    doubt: &applied_formulas::doubt::Doubt,
    chosen: Option<&Unit>,
    name: &dyn Fn(i64) -> String,
    sheet: &Sheet,
    value: &mut Value,
) {
    use applied_formulas::doubt::{Doubt, Verdict};

    match doubt {
        Doubt::Range { least, most } => {
            // In the unit of the result itself, so that the three read together
            let unit = value.get("unit").and_then(Value::as_str).unwrap_or("");
            let unit = chosen
                .cloned()
                .or_else(|| Unit::read(unit).ok().flatten())
                .map_or((1.0, 0.0), |unit| (unit.factor, unit.offset));
            let end = |at: f64| applied_formulas::value::figures((at - unit.1) / unit.0);
            value["range"] = json!([end(*least), end(*most)]);
        }
        Doubt::Test { verdict, case } => match verdict {
            Verdict::Holds => value["verdict"] = json!("holds"),
            Verdict::Unsure => {
                value["verdict"] = json!("unsure");
                value["text"] = json!("Not sure");
            }
            Verdict::Fails => {
                let worst: Vec<String> = case
                    .iter()
                    .map(|(id, at)| {
                        let given = match sheet.line(*id).map(|line| &line.given) {
                            Some(applied_formulas::sheet::Given::Value(quantity)) => Quantity {
                                value: *at,
                                ..quantity.clone()
                            },
                            _ => Quantity::plain(*at),
                        };
                        format!("{} = {}", name(*id), given.shown(None).text())
                    })
                    .collect();
                value["verdict"] = json!("fails");
                value["test"] = json!(false);
                value["text"] = json!("False at worst");
                value["worst"] = json!(worst);
            }
        },
    }
}

/// tolerances
///
/// Args:    connection
/// Returns: the tolerances given, by the line
pub fn tolerances(
    connection: &Connection,
) -> Result<HashMap<i64, applied_formulas::doubt::Tolerance>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT id, tolerance FROM variable WHERE tolerance IS NOT NULL AND formula IS NULL",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get::<_, String>(1)?)))?
        .filter_map(|row| {
            row.map(|(id, text)| Some((id, applied_formulas::doubt::Tolerance::read(&text)?)))
                .transpose()
        })
        .collect::<Result<_, _>>()?)
}

/// taken
///
/// Args:    connection; page: one being deleted
/// Returns: its cases as `set_cases` takes them back, once they are deleted
pub fn taken(connection: &Connection, page: i64) -> Result<Vec<Value>, DbError> {
    let cases: Vec<Value> = cases_json(connection)?
        .into_iter()
        .filter(|case| case["page"] == json!(page))
        .collect();
    connection.execute(
        "DELETE FROM variable_case_value WHERE \"case\" IN
           (SELECT id FROM variable_case WHERE page = ?1)",
        [page],
    )?;
    connection.execute("DELETE FROM variable_case WHERE page = ?1", [page])?;

    Ok(cases)
}
