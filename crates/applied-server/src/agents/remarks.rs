// The agents' remarks (docs/specs/variables-and-prefabs.md, step 7 and item 50): add_remark on a
// brick, an arrow or a place of a page, answer_remark under one, finish_remark to put one away, and
// the remarks read_whiteboard gives with the objects they are on. A person leaves ten remarks on a
// screen, then asks the agent to go through them: it reads them with the bricks, answers each and
// marks it done. They write through remarks.rs as the page's own requests do, so the page open
// shows them at its next poll. A remark is no drawing: it is not a step of the agent journal, and
// the person deletes one from the page.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::Connection;
use serde_json::{Value, json};

use super::{
    Region, ToolError, ToolResult, integer_arg, number_arg, refuse, required_integer,
    required_text, text_arg, whiteboard_of,
};
use crate::notebook::Outcome;
use crate::remarks::{
    Anchor, MAX_AUTHOR, NewRemark, Remark, add_remark as write_remark, finish_remark as finish,
    page_remarks, read_remark,
};

/// The author written when an agent gives none.
pub const AGENT_AUTHOR: &str = "Agent";

// A refusal of remarks.rs made the agent's
fn outcome<T>(outcome: Outcome<T>) -> Result<T, ToolError> {
    match outcome? {
        Ok(value) => Ok(value),
        Err(refused) => Err(ToolError(refused.message)),
    }
}

// The author an agent gives, or AGENT_AUTHOR
fn author_of(args: &Value) -> Result<String, ToolError> {
    let author = text_arg(args, "author")?
        .map(|author| author.trim().to_owned())
        .filter(|author| !author.is_empty())
        .unwrap_or_else(|| AGENT_AUTHOR.to_owned());

    if author.chars().count() > MAX_AUTHOR {
        return refuse(format!("author: longer than {MAX_AUTHOR} characters"));
    }

    Ok(author)
}

/// remark_view
///
/// Args:    remark: one remark; region: its page's; answers: its answers, in order
/// Returns: the remark as agents read it: `{ id, on, text, author, by, day, done, answers }`,
///          `on` its brick's or arrow's id, or its place in the page's coordinates, `by` "person"
///          or "agent"
pub fn remark_view(remark: &Remark, region: &Region, answers: &[&Remark]) -> Value {
    let on = match remark.on {
        Anchor::Brick(id) => json!({ "brick": id }),
        Anchor::Arrow(id) => json!({ "arrow": id }),
        Anchor::Place(x, y) => {
            json!({ "x": x - region.origin.0, "y": y - region.origin.1 })
        }
    };
    let by = |remark: &Remark| if remark.agent { "agent" } else { "person" };
    let mut view = json!({
        "id": remark.id,
        "on": on,
        "text": remark.text,
        "by": by(remark),
        "day": remark.day,
        "done": remark.done,
    });

    if let Some(record) = view.as_object_mut() {
        if !remark.author.is_empty() {
            record.insert("author".into(), json!(remark.author));
        }

        if !answers.is_empty() {
            record.insert(
                "answers".into(),
                json!(
                    answers
                        .iter()
                        .map(|answer| {
                            let mut view = json!({
                                "id": answer.id,
                                "text": answer.text,
                                "by": by(answer),
                                "day": answer.day,
                            });

                            if !answer.author.is_empty()
                                && let Some(record) = view.as_object_mut()
                            {
                                record.insert("author".into(), json!(answer.author));
                            }

                            view
                        })
                        .collect::<Vec<_>>()
                ),
            );
        }
    }

    view
}

/// remarks_read
///
/// Args:
///   - connection; page: the page's id; region: its region
///   - bricks, arrows: the ids read_whiteboard gives
///   - places: the box of the board read, for the remarks left on a place; None to leave them out
///
/// Returns: the remarks on those objects and places, each with its answers nested, the open ones
///          first; an empty list when there is none
pub fn remarks_read(
    connection: &Connection,
    page: i64,
    region: &Region,
    bricks: &[i64],
    arrows: &BTreeMap<i64, impl Sized>,
    places: Option<((f64, f64), (f64, f64))>,
) -> Result<Vec<Value>, ToolError> {
    let remarks = page_remarks(connection, page)?;

    if remarks.is_empty() {
        return Ok(Vec::new());
    }

    let bricks: HashSet<i64> = bricks.iter().copied().collect();
    let shown = |remark: &Remark| match remark.on {
        Anchor::Brick(id) => bricks.contains(&id),
        Anchor::Arrow(id) => arrows.contains_key(&id),
        Anchor::Place(x, y) => {
            places.is_some_and(|(min, max)| x >= min.0 && x <= max.0 && y >= min.1 && y <= max.1)
        }
    };
    let mut answers: HashMap<i64, Vec<&Remark>> = HashMap::new();

    for remark in &remarks {
        if let Some(first) = remark.answers {
            answers.entry(first).or_default().push(remark);
        }
    }

    let mut firsts: Vec<&Remark> = remarks
        .iter()
        .filter(|remark| remark.answers.is_none() && shown(remark))
        .collect();
    firsts.sort_by_key(|remark| (remark.done, remark.id));

    Ok(firsts
        .into_iter()
        .map(|remark| {
            remark_view(
                remark,
                region,
                answers.get(&remark.id).map_or(&[][..], Vec::as_slice),
            )
        })
        .collect())
}

/// add_remark
///
/// Args:    connection: in the step's transaction; args: `{ page, brick? | arrow? | x?, y?, text,
///          author? }`, a place in the page's coordinates
/// Returns: `{ remark }`, the remark written as read_whiteboard gives it
pub fn add_remark(connection: &Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let brick = integer_arg(args, "brick")?;
    let arrow = integer_arg(args, "arrow")?;
    let x = number_arg(args, "x")?;
    let y = number_arg(args, "y")?;
    let on = match (brick, arrow, x, y) {
        (Some(id), None, None, None) => Anchor::Brick(id),
        (None, Some(id), None, None) => Anchor::Arrow(id),
        (None, None, Some(x), Some(y)) => Anchor::Place(region.origin.0 + x, region.origin.1 + y),
        _ => return refuse("brick, arrow, or x and y: give one of the three"),
    };

    if let Anchor::Place(x, y) = on
        && !region.holds(x, y)
    {
        return refuse(format!("x and y: outside page {}", page.id));
    }

    let remark = outcome(write_remark(
        connection,
        NewRemark {
            page: page.id,
            on: Some(on),
            text: required_text(args, "text")?,
            author: author_of(args)?,
            agent: true,
            answers: None,
        },
    ))?;

    Ok(json!({ "remark": remark_view(&remark, &region, &[]) }))
}

/// answer_remark
///
/// Args:    connection: in the step's transaction; args: `{ remark, text, author? }`
/// Returns: `{ remark, answer }`: the remark answered and the answer's id
pub fn answer_remark(connection: &Connection, args: &Value) -> ToolResult {
    let first = required_integer(args, "remark")?;
    let Some(answered) = read_remark(connection, first)? else {
        return refuse(format!("remark: there is no remark {first}"));
    };
    let answer = outcome(write_remark(
        connection,
        NewRemark {
            page: answered.page,
            on: None,
            text: required_text(args, "text")?,
            author: author_of(args)?,
            agent: true,
            answers: Some(first),
        },
    ))?;

    Ok(json!({ "remark": first, "answer": answer.id }))
}

/// finish_remark
///
/// Args:    connection: in the step's transaction; args: `{ remark, done? }`, done true by default
///          (false opens it again)
/// Returns: `{ remark, done }`
pub fn finish_remark(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "remark")?;
    let done = match args.get("done") {
        None | Some(Value::Null) => true,
        Some(Value::Bool(done)) => *done,
        Some(_) => return refuse("done: not true or false"),
    };
    let remark = outcome(finish(connection, id, done))?;

    Ok(json!({ "remark": remark.id, "done": remark.done }))
}
