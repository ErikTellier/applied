// The agents' formulas (docs/specs/formulas.md, items 43 to 45): `name` with `formula` or `value` on a
// block, `calculation` with `inputs` to place a copy of one, `formula` and `inputs` on an arrow, in
// edit_whiteboard and draw_diagram; what calculates, in read_whiteboard; and find_value, which changes
// nothing. `written` makes a formula only written, and each formula is given back as it was read
// (docs/specs/formulas-for-people.md, item 45).
//
// The tools themselves know bricks and arrows alone: these fields are taken out before they run, and set on
// what they made or changed after, in the same step of the journal, undone with it.

use std::collections::HashMap;

use applied_contracts::rich_text::{parse_lines, untoned, without_runs};
use rusqlite::{Connection, params};
use serde_json::{Map, Value, json};

use super::journal::{change_counter, record};
use super::{ToolError, ToolResult, refuse};
use crate::lines::Engine;

// What a change of the call says of a block or an arrow: where it is named (its key, its id, or its place
// among a diagram's edges), and the fields taken out of it
#[derive(Debug)]
struct Asked {
    at: String,
    arrow: bool,
    key: Option<String>,
    id: Option<i64>,
    edge: Option<usize>,
    fields: Map<String, Value>,
}

// The fields taken out
const FIELDS: [&str; 6] = [
    "formula",
    "value",
    "calculation",
    "inputs",
    "unit",
    "written",
];

// The key given to an add without one, taken out of the answer (as variables.rs does)
const MADE_KEY: &str = "__formula_";

// The fields of the formulas taken out of the call's changes
fn take(connection: &Connection, tool: &str, args: &mut Value) -> Result<Vec<Asked>, ToolError> {
    let mut asked = Vec::new();
    let lists: &[(&str, bool)] = if tool == "draw_diagram" {
        &[("nodes", false), ("edges", true)]
    } else {
        &[("changes", false)]
    };

    for &(list, edges) in lists {
        let Some(changes) = args.get_mut(list).and_then(Value::as_array_mut) else {
            continue;
        };
        let mut emptied = Vec::new();

        for (index, change) in changes.iter_mut().enumerate() {
            let op = change
                .get("op")
                .and_then(Value::as_str)
                .unwrap_or("add")
                .to_owned();
            let arrow = edges || op.ends_with("_arrow");
            let Some(record) = change.as_object_mut() else {
                continue;
            };
            let id = record.get("id").and_then(Value::as_i64);

            if op.starts_with("delete") {
                continue;
            }

            let mut fields: Map<String, Value> = FIELDS
                .iter()
                .filter_map(|field| Some(((*field).to_owned(), record.remove(*field)?)))
                .collect();

            // A label the server writes is taken over by hand, not written over
            if op == "update_arrow"
                && let Some(id) = id
                && record.contains_key("text")
                && crate::flows::is_written(connection, id)?
                && let Some(text) = record.remove("text")
            {
                fields.insert("text".into(), text);
            }

            if fields.is_empty() {
                continue;
            }

            // The name of what calculates, which is the layers' too
            if !arrow && let Some(name) = record.get("name") {
                fields.insert("name".into(), name.clone());
            }

            let adds = op.starts_with("add");

            if adds && !edges && !record.contains_key("key") {
                record.insert("key".into(), json!(format!("{MADE_KEY}{index}")));
            }

            // An update that says nothing else leaves the board nothing to change
            if !adds && record.keys().all(|key| key == "op" || key == "id") {
                emptied.push(index);
            }

            asked.push(Asked {
                at: format!("{list}[{index}]"),
                arrow,
                key: record
                    .get("key")
                    .map(|key| key.as_str().map_or_else(|| key.to_string(), str::to_owned)),
                id: if adds { None } else { id },
                edge: edges.then_some(index),
                fields,
            });
        }

        for index in emptied.into_iter().rev() {
            changes.remove(index);
        }
    }

    Ok(asked)
}

// What the fields give: a formula, or a value, after the "=" it is typed with
fn input_of(fields: &Map<String, Value>) -> Option<String> {
    let given = fields.get("formula").or(fields.get("value"))?;
    let text = given
        .as_str()
        .map_or_else(|| given.to_string(), str::to_owned);

    Some(format!("= {}", text.trim().trim_start_matches('=').trim()))
}

// The calculation an agent names: its section's title, alone or after its page's, or its id
fn calculation_of(connection: &Connection, named: &Value) -> Result<i64, ToolError> {
    let list: Vec<(i64, String, String)> = connection
        .prepare(
            "SELECT variable_section.id, variable_section.title, page.title
             FROM variable_section JOIN page ON page.id = variable_section.page
             WHERE calculation = 1 ORDER BY variable_section.id",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    let wanted = named.as_str().unwrap_or("").trim();
    let found = list.iter().find(|(id, title, page)| {
        named.as_i64() == Some(*id) || wanted == title || wanted == format!("{page}.{title}")
    });

    if let Some((id, _, _)) = found {
        return Ok(*id);
    }

    let there: Vec<&str> = list.iter().map(|(_, title, _)| title.as_str()).collect();
    refuse(if there.is_empty() {
        "calculation: the project has none. set_variables makes one: its calculations names the sections that are."
            .to_owned()
    } else {
        format!(
            "calculation: none named {named}. There are {}.",
            there.join(", ")
        )
    })
}

/// with_formulas
///
/// Args:    connection: in the step's transaction; tool: "edit_whiteboard" or "draw_diagram"; args: its
///          arguments; run: the tool
/// Returns: the tool's answer, the formulas, the values and the calculations it named set on what it made
///          or changed, with `formulas` (each as it was read), `results` (what each gives) and `errors`
///          (those that give nothing, in words)
pub fn with_formulas(
    connection: &Connection,
    tool: &str,
    args: &Value,
    run: impl FnOnce(&Connection, &Value) -> ToolResult,
) -> ToolResult {
    let mut args = args.clone();
    let asked = take(connection, tool, &mut args)?;

    if asked.is_empty() {
        return run(connection, &args);
    }

    let alone = tool == "edit_whiteboard"
        && args
            .get("changes")
            .and_then(Value::as_array)
            .is_some_and(Vec::is_empty);
    let page = args.get("page").and_then(Value::as_i64);
    let from = change_counter(connection)?;
    let mut answer = if alone {
        json!({ "page": page, "added": 0, "changed": asked.len(), "deleted": 0, "ids": {} })
    } else {
        run(connection, &args)?
    };
    let ids = answer
        .get(if tool == "draw_diagram" {
            "nodes"
        } else {
            "ids"
        })
        .cloned()
        .unwrap_or(Value::Null);
    let edges = answer.get("edges").cloned().unwrap_or(Value::Null);
    let mut blocks = Vec::with_capacity(asked.len());
    // The arrows' own inputs, by the names of the lines: known once the blocks give their values
    let mut inputs: Vec<(String, i64, Map<String, Value>)> = Vec::new();
    let mut told: Vec<(String, bool, i64)> = Vec::with_capacity(asked.len());

    for one in &asked {
        let at = |error: ToolError| ToolError(format!("{}: {}", one.at, error.0));
        let made = one.key.as_ref().and_then(|key| ids.get(key)?.as_i64());
        let drawn = one.edge.and_then(|edge| edges.get(edge)?.as_i64());
        let Some(id) = one.id.or(drawn).or(made) else {
            return refuse(format!("{}: nothing is there to calculate", one.at));
        };
        let named = one.key.clone().filter(|key| !key.starts_with(MADE_KEY));
        told.push((
            match one.edge {
                Some(edge) => format!("edges[{edge}]"),
                None => named.unwrap_or_else(|| id.to_string()),
            },
            one.arrow,
            id,
        ));
        let input = input_of(&one.fields);

        if one.arrow {
            let mut entry = json!({ "arrow": id });

            if let Some(text) = one.fields.get("text") {
                entry["text"] = text.clone();
            }

            if let Some(input) = input {
                entry["input"] = json!(input);
            }

            if let Some(own) = one.fields.get("inputs").and_then(Value::as_object) {
                inputs.push((one.at.clone(), id, own.clone()));
            }

            blocks.push(entry);
            continue;
        }

        let mut entry = json!({ "brick": id });

        if let Some(named) = one.fields.get("calculation") {
            entry["calculation"] = json!(calculation_of(connection, named).map_err(at)?);
        } else if one.fields.get("value") == Some(&json!("")) {
            // Left for the person to fill
            entry["empty"] = json!(true);
        } else if let Some(input) = input {
            entry["input"] = json!(input);
        }

        for field in ["name", "inputs", "unit", "written"] {
            if let Some(value) = one.fields.get(field) {
                entry[field] = value.clone();
            }
        }

        blocks.push(entry);
    }

    let done = crate::blocks::set_blocks(connection, &json!({ "blocks": blocks }))?;
    let mut before = done["before"].as_array().cloned().unwrap_or_default();

    if !inputs.is_empty() {
        let own = own_inputs(connection, inputs)?;
        let done = crate::blocks::set_blocks(connection, &json!({ "blocks": own }))?;
        // Each arrow as it was before both: the first state of it is the one kept
        let known: Vec<Value> = before.iter().map(|state| state["arrow"].clone()).collect();
        before.extend(
            done["before"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|state| !known.contains(&state["arrow"]))
                .cloned(),
        );
    }

    keep_undo(connection, tool, page, from, &before, alone)?;
    tell(connection, &told, &mut answer)?;

    // The keys given here are not the agent's
    if let Some(Value::Object(ids)) = answer.get_mut("ids") {
        ids.retain(|key, _| !key.starts_with(MADE_KEY));
    }

    Ok(answer)
}

// The arrows' inputs given by the names of their lines, as set_blocks takes them
fn own_inputs(
    connection: &Connection,
    inputs: Vec<(String, i64, Map<String, Value>)>,
) -> Result<Vec<Value>, ToolError> {
    let engine = Engine::load(connection)?;
    let mut set = Vec::with_capacity(inputs.len());

    for (at, arrow, own) in inputs {
        // The inputs the value carried depends on: (the block's line, the calculation's, its own value)
        let known: HashMap<String, i64> = engine
            .flows
            .carried
            .iter()
            .filter(|flow| flow.arrow == arrow)
            .flat_map(|flow| &flow.inputs)
            .map(|(line, source, _)| {
                let name = engine.name(*line);
                (name.rsplit('.').next().unwrap_or(&name).to_owned(), *source)
            })
            .collect();
        let mut by_source = Map::new();

        for (name, value) in own {
            let Some(source) = known.get(&name) else {
                let mut names: Vec<&str> = known.keys().map(String::as_str).collect();
                names.sort_unstable();
                return refuse(format!(
                    "{at}.inputs: {name} is not an input of this arrow. {}",
                    if names.is_empty() {
                        "No calculation gives it a value with an input of its own.".to_owned()
                    } else {
                        format!("It takes {}.", names.join(", "))
                    }
                ));
            };
            let text = match value {
                Value::Number(number) => json!(number.to_string()),
                value => value,
            };
            by_source.insert(source.to_string(), text);
        }

        set.push(json!({ "arrow": arrow, "inputs": by_source }));
    }

    Ok(set)
}

// What a state says of the calculation, without what the results of others change in it
fn meant(state: &Value) -> Value {
    let mut state = state.clone();

    if let Some(record) = state.get_mut("state").and_then(Value::as_object_mut) {
        for key in ["text", "rich", "fill", "align", "width", "height"] {
            record.remove(key);
        }
    }

    state
}

// A block or an arrow as it is now; null for one that is gone
fn state_now(connection: &Connection, state: &Value) -> Result<Value, ToolError> {
    let now = match (state["brick"].as_i64(), state["arrow"].as_i64()) {
        (Some(brick), _) => crate::blocks::state_of(connection, brick)?,
        (None, Some(arrow)) => crate::flows::state_of(connection, arrow)?,
        _ => None,
    };

    Ok(now.unwrap_or(Value::Null))
}

// The blocks as they were and as they are left, kept with the step just recorded, which then ends with what
// they wrote; or in a step of their own when the board itself was not changed
fn keep_undo(
    connection: &Connection,
    tool: &str,
    page: Option<i64>,
    from: i64,
    before: &[Value],
    alone: bool,
) -> Result<(), ToolError> {
    let left: Vec<Value> = before
        .iter()
        .map(|state| Ok(meant(&state_now(connection, state)?)))
        .collect::<Result<_, ToolError>>()?;

    if alone {
        let count = before.len();
        let summary = format!("Set {count} formula{}", if count == 1 { "" } else { "s" });
        // What it wrote, so that an earlier step knows it for an agent's
        let wrote = [from, change_counter(connection)?];
        let undo = json!({ "blocks": before, "blocksLeft": left, "wrote": wrote });
        record(connection, tool, page, &summary, &undo)?;
        return Ok(());
    }

    connection.execute(
        "UPDATE agent_step
         SET undo = json_set(undo, '$.board.after', ?1, '$.blocks', json(?2), '$.blocksLeft', json(?3))
         WHERE id = (SELECT max(id) FROM agent_step)",
        params![
            change_counter(connection)?,
            json!(before).to_string(),
            json!(left).to_string()
        ],
    )?;

    Ok(())
}

/// blocks_left
///
/// Args:    connection; undo: a step's
/// Returns: a refusal when a formula the step set was changed since
pub fn blocks_left(connection: &Connection, undo: &Value) -> Result<(), ToolError> {
    for left in undo
        .get("blocksLeft")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if meant(&state_now(connection, left)?) != *left {
            return refuse(
                "A formula this agent change set was changed since: undo or change it by hand.",
            );
        }
    }

    Ok(())
}

/// undo_blocks
///
/// Args:    connection: in an undo's transaction, the board put back; undo: the step's
/// Returns: whether it had blocks, each then as it was before the step. One the step made is gone with its
///          line, the board's undo having deleted it
pub fn undo_blocks(connection: &Connection, undo: &Value) -> Result<bool, ToolError> {
    let Some(blocks) = undo.get("blocks").and_then(Value::as_array) else {
        return Ok(false);
    };
    let mut back = Vec::with_capacity(blocks.len());

    for block in blocks {
        if !state_now(connection, block)?.is_null() {
            back.push(block.clone());
        }
    }

    crate::blocks::set_blocks(connection, &json!({ "blocks": back }))?;

    Ok(true)
}

// Whether a block shows a line
fn shows(line: &Value, brick: &Value) -> bool {
    line["blocks"]
        .as_array()
        .is_some_and(|blocks| blocks.iter().any(|block| &block["brick"] == brick))
}

// The lines of the project once, as they are read by the tools
struct Lines {
    variables: Vec<Value>,
    sections: Vec<Value>,
    arrows: Vec<Value>,
}

impl Lines {
    fn read(connection: &Connection) -> Result<Self, ToolError> {
        let mut lines = crate::variables::lines_json(connection)?;
        let mut list = |key: &str| match lines[key].take() {
            Value::Array(list) => list,
            _ => Vec::new(),
        };

        Ok(Self {
            variables: list("variables"),
            sections: list("sections"),
            arrows: list("arrows"),
        })
    }

    // The copy a block shows
    fn copy_in(&self, brick: &Value) -> Option<&Value> {
        self.sections
            .iter()
            .find(|section| &section["brick"] == brick)
    }

    fn part<'a>(&'a self, section: &'a Value, part: &'a str) -> impl Iterator<Item = &'a Value> {
        self.variables
            .iter()
            .filter(move |line| line["section"] == section["id"] && line["part"] == part)
    }
}

// What the blocks and the arrows set give, and the errors made
fn tell(
    connection: &Connection,
    told: &[(String, bool, i64)],
    answer: &mut Value,
) -> Result<(), ToolError> {
    let lines = Lines::read(connection)?;
    let mut formulas = Map::new();
    let mut results = Map::new();
    let mut errors = Vec::new();

    for (key, arrow, id) in told {
        let id = json!(id);
        let mut push = |name: String, result: &Value| {
            if let Some(error) = result.get("error") {
                errors.push(json!({ "at": key, "name": name, "error": error }));
            } else if result.get("written").is_none()
                && let Some(text) = result.get("text")
            {
                results.insert(name, text.clone());
            }
        };

        if *arrow {
            for one in lines.arrows.iter().filter(|one| one["arrow"] == id) {
                push(key.clone(), &one["result"]);
            }
        } else if let Some(copy) = lines.copy_in(&id) {
            for line in lines.part(copy, "result") {
                let name = format!(
                    "{}.{}",
                    copy["title"].as_str().unwrap_or(""),
                    line["line"].as_str().unwrap_or("")
                );
                push(name, &line["result"]);
            }
        } else {
            for line in lines.variables.iter().filter(|line| shows(line, &id)) {
                let name = line["line"].as_str().unwrap_or("").to_owned();
                push(name.clone(), &line["result"]);

                if let Some(formula) = line["formula"].as_str() {
                    formulas.insert(name, json!(formula));
                }
            }
        }
    }

    if !formulas.is_empty() {
        answer["formulas"] = json!(formulas);
    }

    if !results.is_empty() {
        answer["results"] = json!(results);
    }

    if !errors.is_empty() {
        answer["errors"] = json!(errors);
    }

    Ok(())
}

// A line as an agent reads it: its name, its formula or its value, its result or its error
fn said(line: &Value) -> Value {
    let mut said = json!({ "name": line["line"] });

    if line
        .get("formula")
        .is_some_and(|formula| !formula.is_null())
    {
        said["formula"] = line["formula"].clone();
    } else {
        said["value"] = line["input"].clone();
    }

    // Only written: it has no result to tell
    if line["result"].get("written").is_some() {
        said["written"] = json!(true);
        return said;
    }

    for (from, to) in [
        ("text", "result"),
        ("error", "error"),
        ("range", "range"),
        ("worst", "worst"),
        ("list", "list"),
        ("function", "function"),
        ("surface", "surface"),
    ] {
        if let Some(told) = line["result"].get(from) {
            said[to] = told.clone();
        }
    }

    said
}

/// told_of_lines
///
/// Args:    connection; answer: read_whiteboard's
/// Returns: it, each block that calculates with its text as it reads and `calculates` (`{ name, formula? |
///          value?, result? | error? | written? }`, or a copy's `{ name, calculation, inputs, results }`), and each
///          arrow that carries a value with it (`carries`)
pub fn told_of_lines(connection: &Connection, mut answer: Value) -> ToolResult {
    if !crate::blocks::any(connection)? {
        return Ok(answer);
    }

    let lines = Lines::read(connection)?;

    for brick in answer
        .get_mut("bricks")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        let calculates = if let Some(copy) = lines.copy_in(&brick["id"]) {
            let of = lines
                .sections
                .iter()
                .find(|one| one["id"] == copy["copyOf"])
                .map(|one| one["title"].clone());
            json!({
                "name": copy["title"],
                "calculation": of,
                "inputs": lines.part(copy, "input").map(said).collect::<Vec<_>>(),
                "results": lines.part(copy, "result").map(said).collect::<Vec<_>>(),
            })
        } else if let Some(line) = lines
            .variables
            .iter()
            .find(|line| shows(line, &brick["id"]))
        {
            said(line)
        } else {
            // The formulas among its words, as they are typed
            if let Some(text) = brick["text"].as_str() {
                brick["text"] = json!(without_runs(text));
            }

            continue;
        };
        brick["calculates"] = calculates;

        // The words without the marks of their kinds and colours
        if let Some(text) = brick["text"].as_str() {
            let plain: Vec<String> = parse_lines(text)
                .iter()
                .map(|line| untoned(&line.text))
                .collect();
            brick["text"] = json!(plain.join("\n"));
        }
    }

    for arrow in answer
        .get_mut("arrows")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        if let Some(one) = lines.arrows.iter().find(|one| one["arrow"] == arrow["id"]) {
            let result = &one["result"];
            arrow["carries"] = result
                .get("text")
                .or(result.get("error"))
                .cloned()
                .unwrap_or(Value::Null);
        }
    }

    Ok(answer)
}

/// find_value_tool
///
/// Args:    connection; args: `{ line, goal, by, from?, to? }`, the lines by their names ("gain",
///          "Filter.gain", "Page.Filter.gain") or their ids
/// Returns: as crate::cases::find_value; nothing is changed
pub fn find_value_tool(connection: &Connection, args: &Value) -> ToolResult {
    let engine = Engine::load(connection)?;
    let nowhere = applied_formulas::Place {
        page: String::new(),
        section: None,
    };
    let mut body = args.clone();

    for key in ["line", "by"] {
        let Some(name) = args.get(key).and_then(Value::as_str) else {
            continue;
        };
        let id = applied_formulas::bind(name, &engine.names, &nowhere)
            .map_err(|fault| ToolError(format!("{key}: {}", fault.words(&|id| engine.name(id)))))?
            .reads()
            .first()
            .copied();

        match id {
            Some(id) => body[key] = json!(id),
            None => return refuse(format!("{key}: {name} is not a line")),
        }
    }

    crate::cases::find_value(&engine, &body).map_err(ToolError)
}

/// calculate_tool
///
/// Args:    connection; args: `{ formula, page? }`: a formula as a person types it ("mean(Times)",
///          "[k^2, k = 1..10]", "f'(2)"), reading the lines of the page named, or of any page by their whole
///          names ("Rotor.Times")
/// Returns: `{ result? | error?, list?, function?, surface? }`: what it gives, as a line would, a list's first values
///          and its count, a plot3d's axes; nothing is changed
/// Purpose: an agent works a number out on the project's lines without making a line for it
///          (docs/specs/plots-and-algebra.md, item 45)
pub fn calculate_tool(connection: &Connection, args: &Value) -> ToolResult {
    let Some(formula) = args.get("formula").and_then(Value::as_str) else {
        return refuse("formula: needed");
    };
    let page = args.get("page").and_then(Value::as_str).unwrap_or("");
    let engine = Engine::load(connection)?;
    let input = format!("= {}", formula.trim().trim_start_matches('='));
    let lines = [json!({ "id": -1, "input": input, "page": page })];
    let holds = |group, line| crate::boxes::held(connection, group, line).unwrap_or_default();
    let tried = engine
        .trial(&lines, &std::collections::HashSet::new(), &holds)
        .map_err(ToolError)?;
    let results: Value = serde_json::from_str(&tried.results)
        .map_err(|error| ToolError(format!("results: {error}")))?;
    let result = &results["-1"];
    let mut said = json!({ "formula": formula });

    for (from, to) in [
        ("text", "result"),
        ("error", "error"),
        ("range", "range"),
        ("list", "list"),
        ("function", "function"),
        ("surface", "surface"),
    ] {
        if let Some(told) = result.get(from) {
            said[to] = told.clone();
        }
    }

    Ok(said)
}
