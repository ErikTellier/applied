// The agents' way to the remarks (docs/specs/one-simple-app.md, item 28): the open ones listed, one answered, one
// settled, one pinned. applied has no AI inside: what an agent answers is signed with the name it gives. Each write is
// a step of the journal, which the person undoes as any other.

use rusqlite::{Connection, params};
use serde_json::{Value, json};

use super::{
    Region, ToolError, ToolResult, flag_arg, integer_arg, journal, number_arg, page_of, refuse,
    required_integer, required_text, text_arg,
};
use crate::remarks::{self, Pin};
use crate::text_links::{from_words, to_words};

// The most remarks an answer lists, and the longest name an agent signs with
const LISTED: usize = 100;
const NAME_LETTERS: usize = 40;

// Who writes when the agent does not say its name
const NO_NAME: &str = "Your agent";

/// list_remarks_tool
///
/// Args:    connection; args: { page?, settled? }
/// Returns: the open remarks, the settled ones too when asked: each with its page, the object or the place it is on, in
///          the page's coordinates, and its thread
pub fn list_remarks_tool(connection: &Connection, args: &Value) -> ToolResult {
    let page = integer_arg(args, "page")?;
    let all = flag_arg(args, "settled")?.unwrap_or(false);

    if let Some(page) = page {
        page_of(connection, page)?;
    }

    let mut shown: Vec<Pin> = remarks::pins(connection)?
        .into_iter()
        .filter(|pin| page.is_none_or(|page| page == pin.page) && (all || !pin.settled))
        .collect();
    let more = shown.len().saturating_sub(LISTED);
    shown.truncate(LISTED);
    let mut listed = Vec::with_capacity(shown.len());

    for pin in shown {
        let mut value = json!({
            "remark": pin.id,
            "page": pin.page,
            "pageTitle": pin.title,
            "thread": pin.texts.iter().map(|text| json!({
                "by": if text.author.is_empty() { "the person" } else { &text.author },
                "at": text.at,
                "text": to_words(&text.text),
            })).collect::<Vec<_>>(),
        });

        match pin.brick {
            Some((brick, name)) => value["on"] = json!({ "brick": brick, "name": name }),
            None => {
                let (x, y) = Region::of(page_of(connection, pin.page)?.region).origin;
                value["on"] = json!({ "x": pin.place.0 - x, "y": pin.place.1 - y });
            }
        }

        if pin.settled {
            value["settled"] = json!(true);
        }

        listed.push(value);
    }

    let mut answer = json!({ "remarks": listed });

    if more > 0 {
        answer["more"] = json!(more);
    }

    Ok(answer)
}

// The name it signs with
fn signed(args: &Value) -> Result<String, ToolError> {
    let name = text_arg(args, "agent")?.unwrap_or_default();
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");

    if name.chars().count() > NAME_LETTERS {
        return refuse(format!("agent: {NAME_LETTERS} letters at most"));
    }

    Ok(if name.is_empty() {
        NO_NAME.into()
    } else {
        name
    })
}

// The text it writes, its links as a text holds them
fn written(connection: &Connection, args: &Value) -> Result<String, ToolError> {
    match from_words(connection, &required_text(args, "text")?)? {
        Ok((text, _)) => Ok(text),
        Err(message) => refuse(format!("text: {message}")),
    }
}

// The remark named, as it is now
fn asked(connection: &Connection, args: &Value) -> Result<Pin, ToolError> {
    let id = required_integer(args, "remark")?;

    match remarks::pins(connection)?
        .into_iter()
        .find(|pin| pin.id == id)
    {
        Some(pin) => Ok(pin),
        None => refuse(format!(
            "There is no remark {id}: call list_remarks for their ids."
        )),
    }
}

// What a step says it was about
fn about(pin: &Pin) -> String {
    match &pin.brick {
        Some((_, name)) => format!("on \"{name}\""),
        None => format!("of \"{}\"", pin.title),
    }
}

/// pin_remark_tool
///
/// Args:    connection: in the call's transaction; args: { page, brick? or x and y, text, agent? }
/// Returns: the remark's id
pub fn pin_remark_tool(connection: &Connection, args: &Value) -> ToolResult {
    let page = page_of(connection, required_integer(args, "page")?)?;
    let brick = integer_arg(args, "brick")?;
    let at = match (brick, number_arg(args, "x")?, number_arg(args, "y")?) {
        (Some(_), _, _) => (0.0, 0.0),
        (None, Some(x), Some(y)) => {
            let region = Region::of(page.region);
            let at = (region.origin.0 + x, region.origin.1 + y);

            if !region.holds(at.0, at.1) {
                return refuse("x, y: outside the page");
            }

            at
        }
        _ => return refuse("Give the brick the remark is on, or x and y on the page."),
    };
    let text = written(connection, args)?;
    let id = remarks::pin(connection, page.id, brick, at, &signed(args)?, &text)?;
    let undo = json!({ "remarks": [{ "op": "unpin", "remark": id }] });
    let summary = format!("Pinned a remark on the page \"{}\"", page.title);
    journal::record(connection, "pin_remark", Some(page.id), &summary, &undo)?;

    Ok(json!({ "remark": id }))
}

/// answer_remark_tool
///
/// Args:    connection: in the call's transaction; args: { remark, text, agent? }
/// Returns: the remark's id, answered. One settled is not: the person put it away
pub fn answer_remark_tool(connection: &Connection, args: &Value) -> ToolResult {
    let pin = asked(connection, args)?;

    if pin.settled {
        return refuse(format!("The remark {} is settled.", pin.id));
    }

    let text = written(connection, args)?;
    let id = remarks::answer(connection, pin.id, &signed(args)?, &text)?;
    let undo = json!({ "remarks": [{ "op": "unsay", "text": id }] });
    let summary = format!("Answered a remark {}", about(&pin));
    journal::record(connection, "answer_remark", Some(pin.page), &summary, &undo)?;

    Ok(json!({ "remark": pin.id }))
}

/// settle_remark_tool
///
/// Args:    connection: in the call's transaction; args: { remark }
/// Returns: the remark's id, put away
pub fn settle_remark_tool(connection: &Connection, args: &Value) -> ToolResult {
    let pin = asked(connection, args)?;

    if !pin.settled {
        remarks::settle(connection, pin.id, true)?;
        let undo = json!({ "remarks": [{ "op": "open", "remark": pin.id }] });
        let summary = format!("Settled a remark {}", about(&pin));
        journal::record(connection, "settle_remark", Some(pin.page), &summary, &undo)?;
    }

    Ok(json!({ "remark": pin.id, "settled": true }))
}

/// undo_remarks
///
/// Args:    connection: in the undo's transaction; undo: a step's
/// Returns: once what it did to the remarks is undone; refused for a remark it pinned that was answered since, whose
///          answers would go with it
pub fn undo_remarks(connection: &Connection, undo: &Value) -> Result<(), ToolError> {
    for step in undo
        .get("remarks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let id = |name: &str| step.get(name).and_then(Value::as_i64).unwrap_or(0);

        match step.get("op").and_then(Value::as_str) {
            Some("unpin") => {
                let texts: i64 = connection.query_row(
                    "SELECT count(*) FROM remark_text WHERE pin = ?1",
                    [id("remark")],
                    |row| row.get(0),
                )?;

                if texts > 1 {
                    return refuse("The remark this agent pinned was answered since.");
                }

                connection.execute(
                    "DELETE FROM remark_text WHERE pin = ?1",
                    params![id("remark")],
                )?;
                connection.execute(
                    "DELETE FROM remark_pin WHERE id = ?1",
                    params![id("remark")],
                )?;
                remarks::bump(connection)?;
            }
            Some("unsay") => remarks::remove_text(connection, id("text"))?,
            Some("open") => {
                connection.execute(
                    "UPDATE remark_pin SET settled = 0 WHERE id = ?1",
                    params![id("remark")],
                )?;
                remarks::bump(connection)?;
            }
            _ => {}
        }
    }

    Ok(())
}
