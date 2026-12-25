// The links among the words of the texts (docs/specs/one-simple-app.md, items 24 and 25). A text holds each one whole,
// as one run of its characters (applied-contracts, rich_text.rs): the id of the page, the object or the value it leads
// to, and the words it shows, which are written again here whenever what it leads to is renamed, is worth something
// else, is deleted or comes back. Every drawer of a text then has them without asking anyone, the open pages learn of
// them as of any change, and only the texts that cite it are written: they are found through the index of the texts
// holding a run. A web address is kept as it was given.
//
// Agents read and write a link in words: `@[page 12: The plan]`, `[the shop](https://...)`.

use std::collections::HashMap;

use applied_contracts::brick::{
    MAX_TEXT_LENGTH, SHAPE_ENUM, SHAPE_GRID, SHAPE_ICON, SHAPE_TABLE, hex_of,
};
use applied_contracts::change::BoardChange;
use applied_contracts::grid::grid_plain;
use applied_contracts::rich_text::{
    LINK_MARK, LinkKind, RUN_MARK, RunPart, TextLink, is_web_address, parse_lines, split_runs,
    untoned, write_link, write_run,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::blocks::{page_of, result_words};
use crate::changes::log_as_it_is;
use crate::db::DbError;
use crate::lines::Engine;
use crate::prefabs::Parts;
use crate::variables::variable_by_id;

// The bricks whose text holds a link, read through the index of those holding a run (brick_with_formula_idx)
const WITH_LINKS: &str = "SELECT id, text FROM brick
     WHERE instr(text, char(57350)) > 0 AND instr(text, char(57353)) > 0 ORDER BY id";

// The remarks' texts that hold one, of which a project has a few dozen (crate::remarks)
const REMARKS_WITH_LINKS: &str =
    "SELECT id, text FROM remark_text WHERE instr(text, char(57353)) > 0 ORDER BY id";

// The most letters of an object's name a link shows, and what one without a name nor words is called
const NAME_LETTERS: usize = 60;
const UNTITLED: &str = "Untitled";

// A name on one line, and no longer than a link shows
fn short(name: &str) -> String {
    let words = name.split_whitespace().collect::<Vec<_>>().join(" ");

    if words.is_empty() {
        return UNTITLED.to_owned();
    }

    if words.chars().count() <= NAME_LETTERS {
        return words;
    }

    let cut: String = words.chars().take(NAME_LETTERS - 1).collect();
    format!("{}…", cut.trim_end())
}

// What an object is called: its name, else its first line of words. The links in it are left out: two texts citing
// each other would otherwise be written again and again
pub(crate) fn object_name(connection: &Connection, id: i64) -> Result<Option<String>, DbError> {
    let row: Option<(u8, String, String, bool, Option<String>)> = connection
        .prepare_cached(
            "SELECT shape, name, text, rich, CASE WHEN shape IN (10, 11) THEN definition ->> '$.name' END
             FROM brick WHERE id = ?1",
        )?
        .query_row([id], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })
        .optional()?;
    let Some((shape, name, text, rich, defined)) = row else {
        return Ok(None);
    };

    // One on no page any more is out of reach, as if deleted
    if page_of(connection, id)?.is_none() {
        return Ok(None);
    }

    if !name.is_empty() {
        return Ok(Some(short(&name)));
    }

    let said = match shape {
        SHAPE_TABLE | SHAPE_ENUM => defined.unwrap_or_default(),
        // Its head's words
        SHAPE_GRID => grid_plain(&text)
            .lines()
            .next()
            .unwrap_or_default()
            .to_owned(),
        SHAPE_ICON => text.rsplit('/').next().unwrap_or_default().to_owned(),
        _ if rich => parse_lines(&text)
            .iter()
            .map(|line| {
                let words: String = split_runs(&line.text)
                    .iter()
                    .map(|part| match part {
                        RunPart::Words(words) => words,
                        RunPart::Run(run) => run.text,
                        RunPart::Link(_) => "",
                    })
                    .collect();
                untoned(&words)
            })
            .find(|line| !line.trim().is_empty())
            .unwrap_or_default(),
        _ => text
            .lines()
            .find(|line| !line.trim().is_empty())
            .unwrap_or_default()
            .to_owned(),
    };

    Ok(Some(short(&said)))
}

// A value with what it is worth now: "Takeoff mass = 3.31 kg", a colour by its name and its colour
fn value_words(
    connection: &Connection,
    engine: &Engine,
    id: i64,
) -> Result<Option<String>, DbError> {
    let Some(variable) = variable_by_id(connection, id)? else {
        return Ok(None);
    };

    if !engine.knows(id) {
        let name = short(crate::lines::split_name(&variable.name).1);
        return Ok(Some(match variable.rgba {
            Some(rgba) => format!("{name} = {}", hex_of(rgba)),
            None => name,
        }));
    }

    let result = engine.result(id);
    let title = engine.title(id);
    let worth = match result.get("text") {
        Some(_) => result_words(&result, engine.form(id)),
        None => String::new(),
    };
    let worth = if engine.comma {
        crate::boxes::commas(&worth)
    } else {
        worth
    };

    Ok(Some(match (title.is_empty(), worth.is_empty()) {
        (true, true) => UNTITLED.to_owned(),
        (true, false) => worth,
        (false, true) => title,
        (false, false) => format!("{title} = {worth}"),
    }))
}

// The words a link shows now, None when what it leads to is not there
fn words(
    connection: &Connection,
    engine: &Engine,
    kind: LinkKind,
    id: i64,
) -> Result<Option<String>, DbError> {
    match kind {
        LinkKind::Value => value_words(connection, engine, id),
        _ => named(connection, kind, id),
    }
}

// The same for a page or an object, which need no calculation
fn named(connection: &Connection, kind: LinkKind, id: i64) -> Result<Option<String>, DbError> {
    if kind == LinkKind::Object {
        return object_name(connection, id);
    }

    Ok(connection
        .prepare_cached("SELECT title FROM page WHERE id = ?1")?
        .query_row([id], |row| row.get::<_, String>(0))
        .optional()?
        .map(|title| short(&title)))
}

// A text with each part that is a link as `change` makes it, the others as they are
fn with_links(
    text: &str,
    mut change: impl FnMut(&TextLink<'_>) -> Result<Option<String>, DbError>,
) -> Result<String, DbError> {
    let mut out = String::with_capacity(text.len());

    for part in split_runs(text) {
        match part {
            RunPart::Words(words) => out.push_str(words),
            RunPart::Run(run) => out.push_str(&write_run(&run)),
            RunPart::Link(link) => match change(&link)? {
                Some(changed) => out.push_str(&changed),
                None => out.push_str(&write_link(&link)),
            },
        }
    }

    Ok(out)
}

// Each text holding a link, written again when `change` makes it another: the last change logged, 0 for none. Those of
// the remarks with them, which are no change of the board
fn rewrite(
    connection: &Connection,
    mut change: impl FnMut(&TextLink<'_>) -> Result<Option<String>, DbError>,
) -> Result<i64, DbError> {
    let texts: Vec<(i64, String)> = connection
        .prepare_cached(WITH_LINKS)?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut seq = 0;

    for (brick, text) in texts {
        let now = with_links(&text, &mut change)?;

        // One that a longer name would make too long to be read again stays as it was
        if now != text && now.chars().count() <= MAX_TEXT_LENGTH {
            connection
                .prepare_cached("UPDATE brick SET text = ?2, rich = 1 WHERE id = ?1")?
                .execute(params![brick, now])?;
            seq = log_as_it_is(connection, brick)?;
        }
    }

    let remarks: Vec<(i64, String)> = connection
        .prepare_cached(REMARKS_WITH_LINKS)?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut said = false;

    for (id, text) in remarks {
        let now = with_links(&text, &mut change)?;

        if now != text {
            connection
                .prepare_cached("UPDATE remark_text SET text = ?2 WHERE id = ?1")?
                .execute(params![id, now])?;
            said = true;
        }
    }

    if said {
        crate::remarks::bump(connection)?;
    }

    Ok(seq)
}

/// refresh
///
/// Args:    connection: in a write transaction; engine: the lines calculated, None when no value can have changed: the
///          links to them then stay as they are
/// Returns: the last change logged (0 for none): every text whose links no longer say what they lead to, written
///          again; one to what was deleted keeps its last words, marked as gone
pub fn refresh(connection: &Connection, engine: Option<&Engine>) -> Result<i64, DbError> {
    // What is cited many times is looked at once
    let mut known: HashMap<(char, i64), Option<String>> = HashMap::new();

    rewrite(connection, |link| {
        let key = match link.kind {
            LinkKind::Web => return Ok(None),
            LinkKind::Page => 'p',
            LinkKind::Object => 'o',
            LinkKind::Value => 'v',
        };
        let now = match known.get(&(key, link.id)) {
            Some(now) => now.clone(),
            None => {
                let now = match (link.kind, engine) {
                    (LinkKind::Value, None) => return Ok(None),
                    (_, Some(engine)) => words(connection, engine, link.kind, link.id)?,
                    (kind, None) => named(connection, kind, link.id)?,
                };
                known.insert((key, link.id), now.clone());
                now
            }
        };

        Ok(Some(write_link(&TextLink {
            gone: now.is_none(),
            text: now.as_deref().unwrap_or(link.text),
            ..*link
        })))
    })
}

/// after_batch
///
/// Args:    connection: in the batch's transaction, the batch written; changes: the batch; created: the ids it
///          created, by reference; parts: those made from another brick
/// Returns: the last change logged (0 for none): the texts that cite an object the batch renamed, wrote or deleted. An
///          object made again by an undo has another id: the links to the one deleted lead to it
pub fn after_batch(
    connection: &Connection,
    changes: &[BoardChange],
    created: &[(String, i64)],
    parts: &Parts,
) -> Result<i64, DbError> {
    let mut said = !parts.links.is_empty();
    let mut values = false;

    for change in changes {
        let text = match change {
            BoardChange::UpdateBrick { fields, .. } => {
                said |= fields.text.is_some() || fields.name.is_some();
                fields.text.as_deref()
            }
            BoardChange::CreateBrick { brick, .. } => Some(brick.text.as_str()),
            BoardChange::DeleteBrick { .. } => {
                said = true;
                None
            }
            _ => None,
        };

        // One saved by a page that had not heard yet of a change, or pasted from elsewhere
        if let Some(text) = text.filter(|text| text.contains(LINK_MARK)) {
            said = true;
            values |= text.contains(&format!("{LINK_MARK}v"));
        }
    }

    if !said {
        return Ok(0);
    }

    let cited: bool = connection
        .prepare_cached(&format!(
            "SELECT EXISTS ({WITH_LINKS}) OR EXISTS ({REMARKS_WITH_LINKS})"
        ))?
        .query_row([], |row| row.get(0))?;

    if !cited {
        return Ok(0);
    }

    let mut again: HashMap<i64, i64> = HashMap::new();

    for (reference, id) in created {
        if let Some(&from) = parts.links.get(reference) {
            let there: bool = connection
                .prepare_cached("SELECT EXISTS (SELECT 1 FROM brick WHERE id = ?1)")?
                .query_row([from], |row| row.get(0))?;

            if !there {
                again.insert(from, *id);
            }
        }
    }

    let mut seq = 0;

    if !again.is_empty() {
        seq = rewrite(connection, |link| {
            Ok(again
                .get(&link.id)
                .filter(|_| link.kind == LinkKind::Object)
                .map(|&id| write_link(&TextLink { id, ..*link })))
        })?;
    }

    let engine = if values {
        Some(Engine::load(connection)?)
    } else {
        None
    };

    Ok(seq.max(refresh(connection, engine.as_ref())?))
}

/// kind_named
///
/// Args:    name: "page", "object" or "value"
/// Returns: that kind of link, None for another word
pub fn kind_named(name: &str) -> Option<LinkKind> {
    match name {
        "page" => Some(LinkKind::Page),
        "object" => Some(LinkKind::Object),
        "value" => Some(LinkKind::Value),
        _ => None,
    }
}

/// target
///
/// Args:    connection; kind, id: what a link leads to
/// Returns: `{ text, page, object?, box? }`: the words it shows, the page to go to, and the object to show there with
///          its box: a value's is the first block that shows it; None when it is not there any more
pub fn target(connection: &Connection, kind: LinkKind, id: i64) -> Result<Option<Value>, DbError> {
    let words = match kind {
        LinkKind::Value => value_words(connection, &Engine::load(connection)?, id)?,
        _ => named(connection, kind, id)?,
    };
    let Some(text) = words else {
        return Ok(None);
    };
    let mut value = json!({ "text": text });
    let mut page = Some(id);
    let mut object = None;

    if kind == LinkKind::Object {
        object = Some(id);
    } else if kind == LinkKind::Value {
        page = variable_by_id(connection, id)?.and_then(|one| one.home);
        object = connection
            .prepare_cached("SELECT min(brick) FROM brick_formula WHERE line = ?1 AND plain = 0")?
            .query_row([id], |row| row.get(0))?;
    }

    if let Some(object) = object
        && let Some(on) = page_of(connection, object)?
    {
        page = Some(on);
        value["object"] = json!(object);
        value["box"] = connection.query_row(
            "SELECT x, y, width, height FROM brick WHERE id = ?1",
            [object],
            |row| {
                let side = |at: usize| row.get::<_, f64>(at);
                Ok(json!([side(0)?, side(1)?, side(2)?, side(3)?]))
            },
        )?;
    }

    value["page"] = json!(page);

    Ok(Some(value))
}

// ---------------------------------------------------------------------------------------------
// As agents read and write them

/// to_words
///
/// Args:    text: a brick's
/// Returns: it with each link in words: `@[page 12: The plan]`, "deleted" after the words of one that leads nowhere,
///          `[the shop](https://...)`, an address alone as it is
pub fn to_words(text: &str) -> String {
    if !text.contains(LINK_MARK) {
        return text.to_owned();
    }

    split_runs(text)
        .iter()
        .map(|part| match part {
            RunPart::Words(words) => (*words).to_owned(),
            RunPart::Run(run) => write_run(run),
            RunPart::Link(link) => {
                let kind = match link.kind {
                    LinkKind::Web if link.text == link.url => return link.url.to_owned(),
                    LinkKind::Web => return format!("[{}]({})", link.text, link.url),
                    LinkKind::Page => "page",
                    LinkKind::Object => "object",
                    LinkKind::Value => "value",
                };
                let gone = if link.gone { " (deleted)" } else { "" };
                let words = link.text.replace(']', ")");
                format!("@[{kind} {}: {words}{gone}]", link.id)
            }
        })
        .collect()
}

// A link typed in words at the start of a text, and how long it is there
fn read_link(text: &str) -> Option<(TextLink<'_>, usize)> {
    if let Some(rest) = text.strip_prefix("@[") {
        let end = rest.find([']', '\n'])?;
        let (kind, after) = rest[..end].split_once(' ')?;
        let (id, words) = after.split_once(':').unwrap_or((after, ""));
        let long = rest[end..].starts_with(']').then_some(2 + end + 1)?;

        return Some((
            TextLink {
                kind: kind_named(kind)?,
                id: id.trim().parse().ok().filter(|id| *id > 0)?,
                url: "",
                gone: false,
                text: words.trim(),
            },
            long,
        ));
    }

    let web = |url, words| TextLink {
        kind: LinkKind::Web,
        id: 0,
        url,
        gone: false,
        text: words,
    };

    if let Some(rest) = text.strip_prefix('[') {
        let (words, after) = rest.split_once("](")?;
        let (url, _) = after.split_once(')')?;

        return (!words.trim().is_empty() && !words.contains(['\n', ']']) && is_web_address(url))
            .then(|| (web(url, words), 1 + words.len() + 2 + url.len() + 1));
    }

    if !text.starts_with("https://") && !text.starts_with("http://") {
        return None;
    }

    let end = text
        .find(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"' | RUN_MARK))
        .unwrap_or(text.len());
    // What ends the sentence is not the address's
    let url = text[..end].trim_end_matches(['.', ',', ';', ':', '!', '?', ')', '\'', '*', '_']);

    is_web_address(url).then(|| (web(url, url), url.len()))
}

/// from_words
///
/// Args:    connection; text: what an agent writes
/// Returns: it with its links as a text holds them, and whether it is a rich text, for its links or its checkboxes;
///          in Err, what is refused: a link to what is not there
pub fn from_words(
    connection: &Connection,
    text: &str,
) -> Result<Result<(String, bool), String>, DbError> {
    let mut out = String::with_capacity(text.len());
    let mut engine = None;
    let mut from = 0;
    let mut at = 0;
    let mut linked = false;

    while let Some(c) = text[at..].chars().next() {
        // An address starts a word: none is read inside another one
        let starts = matches!(c, '@' | '[')
            || (c == 'h' && !text[..at].ends_with(|c: char| c.is_alphanumeric()));
        let Some((link, long)) = starts.then(|| read_link(&text[at..])).flatten() else {
            at += c.len_utf8();
            continue;
        };
        let now = match link.kind {
            LinkKind::Web => Some(link.text.to_owned()),
            LinkKind::Value => {
                if engine.is_none() {
                    engine = Some(Engine::load(connection)?);
                }

                match &engine {
                    Some(engine) => value_words(connection, engine, link.id)?,
                    None => None,
                }
            }
            kind => named(connection, kind, link.id)?,
        };
        let Some(now) = now else {
            return Ok(Err(format!("{}: nothing there", &text[at..at + long])));
        };
        out.push_str(&text[from..at]);
        out.push_str(&write_link(&TextLink { text: &now, ..link }));
        at += long;
        from = at;
        linked = true;
    }

    out.push_str(&text[from..]);
    let checks = text
        .lines()
        .any(|line| line.starts_with("- [ ] ") || line.starts_with("- [x] "));

    Ok(Ok((out, linked || checks)))
}

// ---------------------------------------------------------------------------------------------

/// keep_old_brackets
///
/// Args:    connection: just migrated
/// Returns: once the rich texts written before the checkboxes have none for having held "- [ ] ": a second space,
///          which is not drawn, keeps their bullet and their brackets as they were. Done once, when the migration
///          (20270304000000_text_checkboxes.sql) says so
pub fn keep_old_brackets(connection: &mut Connection) -> Result<(), DbError> {
    let transaction =
        connection.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;

    if transaction.execute("DELETE FROM meta WHERE key = 'checkbox_lines_to_keep'", [])? == 0 {
        return Ok(());
    }

    let texts: Vec<(i64, String)> = transaction
        .prepare(
            "SELECT id, text FROM brick WHERE rich = 1 AND instr(text, '- [') > 0 ORDER BY id",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    for (brick, text) in texts {
        let kept: Vec<String> = text
            .split('\n')
            .map(|line| {
                if line.starts_with("- [ ] ") || line.starts_with("- [x] ") {
                    format!("-  {}", &line[2..])
                } else {
                    line.to_owned()
                }
            })
            .collect();
        let kept = kept.join("\n");

        if kept != text {
            transaction.execute(
                "UPDATE brick SET text = ?2 WHERE id = ?1",
                params![brick, kept],
            )?;
            log_as_it_is(&transaction, brick)?;
        }
    }

    transaction.commit()?;

    Ok(())
}
