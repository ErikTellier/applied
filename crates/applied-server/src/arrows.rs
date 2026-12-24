// The arrows in SQLite (docs/specs/arrows.md, Data and API; their labels, arrow-text.md; their
// heads and routes, arrow-heads-and-curves.md), as apps/api's board.arrows.ts kept
// them: an arrow's change of a batch written to `arrow` and logged in `arrow_change`, numbered
// from the bricks' counter; the snapshot of every arrow baked into `board_arrows`; the arrows
// changed since the last bake, read for the board's description. An end may sit on another arrow,
// its host, or be carried (docs/specs/free-anchors.md): a change is refused for a host that is not
// there, a loop of hosts or a chain too deep, as the page would draw neither.

use std::collections::HashMap;

use applied_contracts::arrow::{
    ARROW_TEXT_SIZE, ArrowEnd, ArrowFields, LABEL_MIDDLE, bends_from_blob, bends_to_blob,
    encode_arrows,
};
use applied_contracts::brick::{DASH_DOTTED, INSIDE_ORIGIN, groups_from_blob, groups_to_blob};
use applied_contracts::change::{ArrowPatch, BrickRef};
use applied_contracts::numbers::{f32_stored, f32_value};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::bake::gzip;
use crate::db::{DbError, next_value};

/// The columns of an arrow, in the order they are written and read.
pub const ARROW_COLUMNS: &str = "start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, \
     end_x, end_y, width, dashed, start_head, end_head, route, bends, text, text_size, label_at, color, groups, locked, \
     start_arrow, end_arrow, start_carried, end_carried, line_width, text_px, line_height, ord, hidden, name, definition";

// The number of ARROW_COLUMNS
const ARROW_COLUMN_COUNT: usize = 33;

// The last ARROW_COLUMNS but `ord`, the hosts and the carried flags (docs/specs/free-anchors.md),
// then the POCs' values (docs/specs/figma-like-pocs.md), which arrow_change keeps NOT NULL: a
// deletion's change writes them 0
const ZERO_COLUMNS: std::ops::Range<usize> = 22..29;

// `hidden` and `name` (docs/specs/layers-and-modes.md) and a relation's `definition`
// (docs/specs/database-diagram.md), NOT NULL as well: 0 and '' in a deletion's change
const HIDDEN_COLUMN: usize = 30;
const NAME_COLUMN: usize = 31;
const DEFINITION_COLUMN: usize = 32;

/// The most arrows a chain of hosts holds, the arrow and those it sits on, through others
/// (docs/specs/free-anchors.md: a note on a message on a lifeline on a frame's line).
pub const MAX_HOST_CHAIN: usize = 4;

// The placeholders ?first to ?(first + count - 1), for an INSERT's VALUES
fn placeholders(first: usize, count: usize) -> String {
    (first..first + count)
        .map(|k| format!("?{k}"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// ArrowRefError
///
/// Usage:  an arrow naming what is not there: 404 for an arrow gone, 400 for an end naming a
/// reference no brick of the batch has.
#[derive(Debug)]
pub struct ArrowRefError {
    pub status: u16,
    pub message: String,
}

/// LiveArrow
///
/// Usage:  an arrow changed after the last bake: its id, its last change's number, its fields
/// since (None once deleted).
pub struct LiveArrow {
    pub id: i64,
    pub seq: i64,
    pub arrow: Option<ArrowFields>,
}

/// save_arrow_create, save_arrow_update, save_arrow_delete
///
/// Args:    connection: the batch's transaction; the change's values; ids: the ids the batch
///          gave so far, by reference; arrows: those of them the batch's arrows have, the hosts
///          an end may name by reference
/// Returns: the change's number; an ArrowRefError (boxed) for an arrow gone, an unknown
/// reference, or ends the hosts' rules refuse (check_anchors)
pub fn save_arrow_create(
    connection: &Connection,
    reference: &str,
    arrow: &ArrowFields<BrickRef>,
    ids: &mut HashMap<String, i64>,
    arrows: &mut HashMap<String, i64>,
) -> Result<i64, DbError> {
    let arrow = ArrowFields {
        start: resolved_end(&arrow.start, ids, arrows)?,
        end: resolved_end(&arrow.end, ids, arrows)?,
        width: arrow.width,
        dashed: arrow.dashed,
        start_head: arrow.start_head,
        end_head: arrow.end_head,
        route: arrow.route,
        bends: arrow.bends.clone(),
        text: arrow.text.clone(),
        text_size: arrow.text_size,
        label_at: arrow.label_at,
        color: arrow.color,
        groups: arrow.groups.clone(),
        locked: arrow.locked,
        line_width: arrow.line_width,
        text_px: arrow.text_px,
        line_height: arrow.line_height,
        dotted: arrow.dotted,
        order: arrow.order,
        hidden: arrow.hidden,
        name: arrow.name.clone(),
        definition: arrow.definition.clone(),
    };
    let id: i64 = connection.query_row(
        &format!(
            "INSERT INTO arrow ({ARROW_COLUMNS}) VALUES ({}) RETURNING id",
            placeholders(1, ARROW_COLUMN_COUNT)
        ),
        rusqlite::params_from_iter(values_of(&arrow)),
        |row| row.get(0),
    )?;
    check_anchors(connection, id, &arrow, [true, true])?;
    ids.insert(reference.to_owned(), id);
    arrows.insert(reference.to_owned(), id);

    log_arrow(connection, id, 0, Some(&arrow))
}

pub fn save_arrow_update(
    connection: &Connection,
    id: u64,
    fields: &ArrowPatch,
    ids: &HashMap<String, i64>,
    arrows: &HashMap<String, i64>,
) -> Result<i64, DbError> {
    exists(connection, id)?;

    let prior = connection.query_row(
        &format!("SELECT {ARROW_COLUMNS} FROM arrow WHERE id = ?1"),
        [id as i64],
        |row| fields_of(row, 0),
    )?;
    let mut sets: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = vec![(id as i64).into()];
    let mut set = |column: &str, value: rusqlite::types::Value| {
        values.push(value);
        sets.push(format!("{column} = ?{}", values.len()));
    };

    for (name, end) in [("start", &fields.start), ("end", &fields.end)] {
        if let Some(end) = end {
            let end = resolved_end(end, ids, arrows)?;
            set(&format!("{name}_brick"), end.brick.map(|b| b as i64).into());
            set(&format!("{name}_side"), i64::from(end.side).into());
            set(&format!("{name}_at"), f32_stored(end.at).into());
            set(&format!("{name}_x"), stored_place(end.x).into());
            set(&format!("{name}_y"), stored_place(end.y).into());
            set(&format!("{name}_arrow"), host_value(end.arrow).into());
            set(&format!("{name}_carried"), i64::from(end.carried).into());
        }
    }

    if let Some(width) = fields.width {
        set("width", i64::from(width).into());
    }

    // A dotted line is stored as dashed 2 (docs/specs/figma-like-pocs.md): a patch giving its
    // dashes gives its dots too (change.rs), one giving its dots alone keeps its dashes
    if fields.dashed.is_some() || fields.dotted.is_some() {
        let dashed = fields.dashed.unwrap_or(prior.dashed);
        let dotted = fields.dotted.unwrap_or(prior.dotted);
        set("dashed", dash_value(dashed, dotted).into());
    }

    for (column, value) in [
        ("line_width", fields.line_width),
        ("text_px", fields.text_px),
        ("line_height", fields.line_height),
    ] {
        if let Some(value) = value {
            set(column, i64::from(value).into());
        }
    }

    for (column, value) in [
        ("start_head", fields.start_head),
        ("end_head", fields.end_head),
        ("route", fields.route),
    ] {
        if let Some(value) = value {
            set(column, i64::from(value).into());
        }
    }

    if let Some(bends) = &fields.bends {
        set("bends", stored_bends(bends).into());
    }

    if let Some(text) = &fields.text {
        set("text", text.clone().into());
    }

    if let Some(text_size) = fields.text_size {
        set("text_size", i64::from(text_size).into());
    }

    if let Some(label_at) = fields.label_at {
        set("label_at", f32_stored(label_at).into());
    }

    // Its place among the bricks, null over them all (docs/specs/layouts-without-limits.md)
    if let Some(order) = fields.order {
        set("ord", order.map(i64::from).into());
    }

    if let Some(color) = fields.color {
        set("color", i64::from(color).into());
    }

    if let Some(groups) = &fields.groups {
        set("groups", groups_to_blob(groups).into());
    }

    if let Some(locked) = fields.locked {
        set("locked", i64::from(locked).into());
    }

    if let Some(hidden) = fields.hidden {
        set("hidden", i64::from(hidden).into());
    }

    if let Some(name) = &fields.name {
        set("name", name.clone().into());
    }

    if let Some(definition) = &fields.definition {
        set("definition", definition.clone().into());
    }

    let arrow = connection.query_row(
        &format!(
            "UPDATE arrow SET {} WHERE id = ?1 RETURNING {ARROW_COLUMNS}",
            sets.join(", ")
        ),
        rusqlite::params_from_iter(values),
        |row| fields_of(row, 0),
    )?;

    // A locked arrow takes no change but to its lock, its order (docs/specs/lock.md), its name and
    // whether it is hidden (docs/specs/layers-and-modes.md): a page sends an
    // arrow's fields whole, so what changed is read on the arrow as it now is
    if prior.locked
        && prior
            != (ArrowFields {
                locked: true,
                order: prior.order,
                hidden: prior.hidden,
                name: prior.name.clone(),
                ..arrow.clone()
            })
    {
        return Err(crate::changes::locked_error("Arrow", id as i64));
    }

    // The hosts' rules on the arrow as it now is, its two ends merged: the transaction is dropped
    // with the batch
    check_anchors(
        connection,
        id as i64,
        &arrow,
        [fields.start.is_some(), fields.end.is_some()],
    )?;

    log_arrow(connection, id as i64, 0, Some(&arrow))
}

pub fn save_arrow_delete(connection: &Connection, id: u64) -> Result<i64, DbError> {
    exists(connection, id)?;

    if is_locked(connection, id)? {
        return Err(crate::changes::locked_error("Arrow", id as i64));
    }

    connection.execute("DELETE FROM arrow WHERE id = ?1", [id as i64])?;

    log_arrow(connection, id as i64, 1, None)
}

/// bake_arrows
///
/// Args:    connection: in a read snapshot; baked: the last change baked; rev: the last change
///          the bake takes
/// Returns: the snapshot's count and bytes (gzipped) when an arrow changed in (baked, rev], else
/// None
pub fn bake_arrows(
    connection: &Connection,
    baked: i64,
    rev: i64,
) -> Result<Option<(i64, Vec<u8>)>, DbError> {
    let changed: Option<i64> = connection
        .query_row(
            "SELECT 1 FROM arrow_change WHERE seq > ?1 AND seq <= ?2 LIMIT 1",
            [baked, rev],
            |row| row.get(0),
        )
        .optional()?;

    if changed.is_none() {
        return Ok(None);
    }

    let mut statement = connection.prepare(&format!(
        "SELECT id, {ARROW_COLUMNS} FROM arrow ORDER BY id"
    ))?;
    let mut ids = Vec::new();
    let mut arrows = Vec::new();
    let mut rows = statement.query([])?;

    while let Some(row) = rows.next()? {
        ids.push(row.get::<_, i64>(0)? as u64);
        arrows.push(fields_of(row, 1)?);
    }

    Ok(Some((
        ids.len() as i64,
        gzip(&encode_arrows(&ids, &arrows)?, 6)?,
    )))
}

/// read_arrows
///
/// Args:    connection: in the description's snapshot; baked: the board's last bake
/// Returns: the snapshot's revision and count (0, 0 when none), and the arrows changed after
/// `baked`, each one's last change, by id
pub fn read_arrows(
    connection: &Connection,
    baked: i64,
) -> Result<((i64, i64), Vec<LiveArrow>), DbError> {
    let snapshot = connection
        .query_row("SELECT rev, count FROM board_arrows", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .optional()?
        .unwrap_or((0, 0));
    let mut statement = connection.prepare(&format!(
        "SELECT arrow_id, max(seq), op, {ARROW_COLUMNS} FROM arrow_change WHERE seq > ?1
         GROUP BY arrow_id ORDER BY arrow_id"
    ))?;
    let live = statement
        .query_map([baked], |row| {
            let op: i64 = row.get(2)?;

            Ok(LiveArrow {
                id: row.get(0)?,
                seq: row.get(1)?,
                arrow: if op == 1 {
                    None
                } else {
                    Some(fields_of(row, 3)?)
                },
            })
        })?
        .collect::<Result<_, _>>()?;

    Ok((snapshot, live))
}

/// write_seed_arrows
///
/// Args:    connection: the seed's transaction, the arrows' tables emptied, the counter at 0;
///          arrows: their ends' bricks by id
/// Returns: once they are stored (ids from 1) and baked into the snapshot, its revision the
/// counter's next number, so no later bake's revision names another snapshot
pub fn write_seed_arrows(connection: &Connection, arrows: &[ArrowFields]) -> Result<(), DbError> {
    if arrows.is_empty() {
        return Ok(());
    }

    let mut statement = connection.prepare(&format!(
        "INSERT INTO arrow (id, {ARROW_COLUMNS}) VALUES ({})",
        placeholders(1, ARROW_COLUMN_COUNT + 1)
    ))?;

    for (i, arrow) in arrows.iter().enumerate() {
        let mut values: Vec<rusqlite::types::Value> = vec![(i as i64 + 1).into()];
        values.extend(values_of(arrow));
        statement.execute(rusqlite::params_from_iter(values))?;
    }

    // The groups' counter past every id the arrows hold (docs/specs/groups.md)
    let highest = arrows
        .iter()
        .flat_map(|arrow| arrow.groups.iter())
        .max()
        .copied()
        .unwrap_or(0);
    connection.execute(
        "UPDATE meta SET value = max(value, ?1) WHERE key = 'group_seq'",
        [i64::from(highest)],
    )?;
    let rev = next_value(connection, "change_seq")?;
    let ids: Vec<u64> = (1..=arrows.len() as u64).collect();
    let bytes = gzip(&encode_arrows(&ids, arrows)?, 6)?;
    connection.execute(
        "INSERT INTO board_arrows (rev, count, bytes) VALUES (?1, ?2, ?3)",
        params![rev, arrows.len() as i64, bytes],
    )?;

    Ok(())
}

/// fields_of
///
/// Args:    row: a row holding ARROW_COLUMNS from column `first`; null columns only in a
///          deleted arrow's change
/// Returns: the arrow's fields, its places as the NestJS API read a `real` back
pub fn fields_of(row: &Row, first: usize) -> rusqlite::Result<ArrowFields> {
    let real = |k: usize| -> rusqlite::Result<f64> {
        Ok(f32_value(
            row.get::<_, Option<f64>>(first + k)?.unwrap_or(0.0),
        ))
    };
    let place = |k: usize| -> rusqlite::Result<f64> {
        Ok(read_place(
            row.get::<_, Option<f64>>(first + k)?.unwrap_or(0.0),
        ))
    };
    let small = |k: usize| -> rusqlite::Result<u8> {
        Ok(row.get::<_, Option<i64>>(first + k)?.unwrap_or(0) as u8)
    };
    let brick = |k: usize| -> rusqlite::Result<Option<u64>> {
        Ok(row.get::<_, Option<i64>>(first + k)?.map(|b| b as u64))
    };
    let bends: Option<Vec<u8>> = row.get(first + 15)?;
    // An end's host (0 for none) and its carried flag; none and false in a row written before
    // free anchors (docs/specs/free-anchors.md)
    let host = |k: usize| -> rusqlite::Result<Option<u64>> {
        Ok(row
            .get::<_, Option<i64>>(first + k)?
            .filter(|&host| host != 0)
            .map(|host| host as u64))
    };
    let flag = |k: usize| -> rusqlite::Result<bool> {
        Ok(row.get::<_, Option<i64>>(first + k)? == Some(1))
    };

    Ok(ArrowFields {
        start: ArrowEnd {
            brick: brick(0)?,
            side: small(1)?,
            at: real(2)?,
            x: place(3)?,
            y: place(4)?,
            arrow: host(22)?,
            carried: flag(24)?,
        },
        end: ArrowEnd {
            brick: brick(5)?,
            side: small(6)?,
            at: real(7)?,
            x: place(8)?,
            y: place(9)?,
            arrow: host(23)?,
            carried: flag(25)?,
        },
        width: row.get::<_, Option<i64>>(first + 10)?.unwrap_or(1) as u8,
        dashed: row.get::<_, Option<i64>>(first + 11)?.unwrap_or(0) != 0,
        dotted: row.get::<_, Option<i64>>(first + 11)? == Some(i64::from(DASH_DOTTED)),
        start_head: small(12)?,
        end_head: small(13)?,
        route: small(14)?,
        bends: bends_from_blob(&bends.unwrap_or_default())
            .into_iter()
            .map(read_place)
            .collect(),
        // A change logged before labels has none, at the middle
        text: row
            .get::<_, Option<String>>(first + 16)?
            .unwrap_or_default(),
        text_size: row
            .get::<_, Option<i64>>(first + 17)?
            .map_or(ARROW_TEXT_SIZE, |size| size as u8),
        label_at: row
            .get::<_, Option<f64>>(first + 18)?
            .map_or(LABEL_MIDDLE, f32_value),
        // A change logged before the colours is in Ink
        color: small(19)?,
        // One logged before the groups is in none (docs/specs/groups.md)
        groups: groups_from_blob(
            &row.get::<_, Option<Vec<u8>>>(first + 20)?
                .unwrap_or_default(),
        ),
        // One logged before the locks is unlocked (docs/specs/lock.md)
        locked: row.get::<_, Option<i64>>(first + 21)?.unwrap_or(0) != 0,
        // The POCs' values, 0 in a change logged before them (docs/specs/figma-like-pocs.md)
        line_width: small(26)?,
        text_px: small(27)?,
        line_height: small(28)?,
        order: row
            .get::<_, Option<i64>>(first + 29)?
            .map(|order| order as u32),
        hidden: flag(HIDDEN_COLUMN)?,
        name: row
            .get::<_, Option<String>>(first + NAME_COLUMN)?
            .unwrap_or_default(),
        definition: row
            .get::<_, Option<String>>(first + DEFINITION_COLUMN)?
            .unwrap_or_default(),
    })
}

/// log_arrow_as_it_is
///
/// Args:    connection: in a transaction; id: an arrow's, already changed
/// Returns: the change's number: the arrow logged as it now is, so that open pages and the arrows'
///          bake take it (a page recoloured, docs/specs/variables-and-prefabs.md)
pub fn log_arrow_as_it_is(connection: &Connection, id: i64) -> Result<i64, DbError> {
    let arrow = connection.query_row(
        &format!("SELECT {ARROW_COLUMNS} FROM arrow WHERE id = ?1"),
        [id],
        |row| fields_of(row, 0),
    )?;

    log_arrow(connection, id, 0, Some(&arrow))
}

// The arrow's change logged with its fields after; its number
fn log_arrow(
    connection: &Connection,
    id: i64,
    op: i64,
    arrow: Option<&ArrowFields>,
) -> Result<i64, DbError> {
    let seq = next_value(connection, "change_seq")?;
    let mut values: Vec<rusqlite::types::Value> = vec![seq.into(), id.into(), op.into()];

    match arrow {
        Some(arrow) => values.extend(values_of(arrow)),
        None => values.extend((0..ARROW_COLUMN_COUNT).map(|k| {
            if ZERO_COLUMNS.contains(&k) || k == HIDDEN_COLUMN {
                rusqlite::types::Value::Integer(0)
            } else if k == NAME_COLUMN || k == DEFINITION_COLUMN {
                rusqlite::types::Value::Text(String::new())
            } else {
                rusqlite::types::Value::Null
            }
        })),
    }

    connection.execute(
        &format!(
            "INSERT INTO arrow_change (seq, arrow_id, op, {ARROW_COLUMNS}) VALUES ({})",
            placeholders(1, ARROW_COLUMN_COUNT + 3)
        ),
        rusqlite::params_from_iter(values),
    )?;

    Ok(seq)
}

fn is_locked(connection: &Connection, id: u64) -> Result<bool, DbError> {
    Ok(connection.query_row(
        "SELECT locked FROM arrow WHERE id = ?1",
        [id as i64],
        |row| row.get::<_, i64>(0),
    )? != 0)
}

fn exists(connection: &Connection, id: u64) -> Result<(), DbError> {
    let found: Option<i64> = connection
        .query_row("SELECT id FROM arrow WHERE id = ?1", [id as i64], |row| {
            row.get(0)
        })
        .optional()?;

    match found {
        Some(_) => Ok(()),
        None => Err(Box::new(ArrowRefError {
            status: 404,
            message: format!("No arrow {id}."),
        })),
    }
}

// An end with its brick and its host by id: a reference names a brick, or for a host an arrow,
// created earlier in the batch
fn resolved_end(
    end: &ArrowEnd<BrickRef>,
    ids: &HashMap<String, i64>,
    arrows: &HashMap<String, i64>,
) -> Result<ArrowEnd, DbError> {
    let arrow = match &end.arrow {
        BrickRef::None => None,
        BrickRef::Id(id) => Some(*id),
        BrickRef::Ref(reference) => match arrows.get(reference) {
            Some(id) => Some(*id as u64),
            None => {
                return Err(refused(format!(
                    "No arrow {reference} created before in the batch."
                )));
            }
        },
    };
    let brick = match &end.brick {
        BrickRef::None => None,
        BrickRef::Id(id) => Some(*id),
        BrickRef::Ref(reference) => match ids.get(reference) {
            Some(id) => Some(*id as u64),
            None => {
                return Err(Box::new(ArrowRefError {
                    status: 400,
                    message: format!("No brick {reference} created before in the batch."),
                }));
            }
        },
    };

    Ok(ArrowEnd {
        brick,
        side: end.side,
        at: end.at,
        x: end.x,
        y: end.y,
        arrow,
        carried: end.carried,
    })
}

// A refusal of the batch: 400, nothing written
fn refused(message: String) -> DbError {
    Box::new(ArrowRefError {
        status: 400,
        message,
    })
}

// A host as the columns keep it: 0 for none
fn host_value(host: Option<u64>) -> i64 {
    host.map_or(0, |host| host as i64)
}

/// check_anchors
///
/// Args:    connection: the batch's transaction, the arrow written; id: the arrow; arrow: its
///          fields as now stored; given: whether the change gave its start and its end
/// Returns: an ArrowRefError (boxed, 400) for ends the free anchors' rules refuse
///          (docs/specs/free-anchors.md), else nothing
/// Purpose: the page draws an end on a host only if the host is there and the hosts are routed
///          in order, so a change is refused that puts an end on an arrow that is not there or on
///          the arrow itself, makes a loop (an arrow hosted, through others, by itself) or a
///          chain of more than MAX_HOST_CHAIN arrows; and a carried end needs the other end
///          anchored, so one end at most is carried. An end the change does not give keeps its
///          host though it may be gone since (a deleted host is no longer walked), as an end keeps
///          a brick deleted.
pub fn check_anchors(
    connection: &Connection,
    id: i64,
    arrow: &ArrowFields,
    given: [bool; 2],
) -> Result<(), DbError> {
    let ends = [&arrow.start, &arrow.end];

    for (end, given) in ends.into_iter().zip(given) {
        let Some(host) = end.arrow.filter(|_| given) else {
            continue;
        };

        if host as i64 == id {
            return Err(refused(format!("Arrow {id}: an end on the arrow itself.")));
        }

        if !arrow_exists(connection, host as i64)? {
            return Err(refused(format!("No arrow {host} to put an end on.")));
        }
    }

    if arrow.start.carried && arrow.end.carried {
        return Err(refused(format!("Arrow {id}: both ends carried.")));
    }

    for (end, other) in [(&arrow.start, &arrow.end), (&arrow.end, &arrow.start)] {
        if end.carried && other.brick.is_none() && other.arrow.is_none() {
            return Err(refused(format!(
                "Arrow {id}: a carried end with the other end not anchored."
            )));
        }
    }

    if arrow.start.arrow.is_none() && arrow.end.arrow.is_none() {
        return Ok(());
    }

    // The arrows above it, through its hosts, and below it, through its guests: the chain through
    // it holds them and itself
    let above = hosts_above(connection, id, id, 1)?;
    let below = guests_below(connection, id, 1)?;

    if above + below + 1 > MAX_HOST_CHAIN {
        return Err(refused(format!(
            "Arrow {id}: a chain of hosts more than {MAX_HOST_CHAIN} arrows deep."
        )));
    }

    Ok(())
}

// The most arrows above `arrow` through its hosts, those deleted left out; a refusal when the
// walk meets `origin` again (a loop) or goes past the deepest chain kept (level counts the
// arrows from `origin` down to `arrow`)
fn hosts_above(
    connection: &Connection,
    origin: i64,
    arrow: i64,
    level: usize,
) -> Result<usize, DbError> {
    let hosts: Option<(i64, i64)> = connection
        .prepare_cached("SELECT start_arrow, end_arrow FROM arrow WHERE id = ?1")?
        .query_row([arrow], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?;
    let Some((start, end)) = hosts else {
        return Ok(0);
    };
    let mut most = 0;

    for host in [start, end] {
        if host == 0 || !arrow_exists(connection, host)? {
            continue;
        }

        if host == origin {
            return Err(refused(format!("Arrow {origin}: its hosts make a loop.")));
        }

        if level >= MAX_HOST_CHAIN {
            return Err(refused(format!(
                "Arrow {origin}: a chain of hosts more than {MAX_HOST_CHAIN} arrows deep."
            )));
        }

        most = most.max(1 + hosts_above(connection, origin, host, level + 1)?);
    }

    Ok(most)
}

// The most arrows below `arrow` through the arrows on it, its guests, walked no deeper than the
// deepest chain kept
fn guests_below(connection: &Connection, arrow: i64, level: usize) -> Result<usize, DbError> {
    if level >= MAX_HOST_CHAIN {
        return Ok(0);
    }

    let guests: Vec<i64> = connection
        .prepare_cached(
            "SELECT id FROM arrow WHERE start_arrow = ?1 UNION SELECT id FROM arrow WHERE end_arrow = ?1",
        )?
        .query_map([arrow], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut most = 0;

    for guest in guests {
        most = most.max(1 + guests_below(connection, guest, level + 1)?);
    }

    Ok(most)
}

fn arrow_exists(connection: &Connection, id: i64) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached("SELECT 1 FROM arrow WHERE id = ?1")?
        .query_row([id], |_| Ok(()))
        .optional()?
        .is_some())
}

// A place as the table keeps it: a float32 on the board, as the `real` columns always held it; a
// double in an inside's region, past 2^30, where a float32 would lose the 1/32 step
// (docs/specs/insides.md)
fn stored_place(value: f64) -> f64 {
    if value >= INSIDE_ORIGIN {
        value
    } else {
        f32_stored(value)
    }
}

// A place read back: on the board, as the NestJS API read a `real` when a float32 holds it; in an
// inside's region, whole, as stored_place kept it. There a float32's shortest decimal is not the
// place: 1 074 004 480, a float32, would read as 1 074 004 500, and a layout's bends, often on such
// places, would move by 20 units between the server and the page
fn read_place(value: f64) -> f64 {
    if value < INSIDE_ORIGIN && f64::from(value as f32) == value {
        f32_value(value)
    } else {
        value
    }
}

// The bends as the table keeps them, each place as stored_place keeps it
fn stored_bends(bends: &[f64]) -> Vec<u8> {
    bends_to_blob(&bends.iter().map(|&v| stored_place(v)).collect::<Vec<_>>())
}

// An arrow's fields as the columns' values, in ARROW_COLUMNS' order, places rounded to float32
fn values_of(arrow: &ArrowFields) -> Vec<rusqlite::types::Value> {
    vec![
        arrow.start.brick.map(|b| b as i64).into(),
        i64::from(arrow.start.side).into(),
        f32_stored(arrow.start.at).into(),
        stored_place(arrow.start.x).into(),
        stored_place(arrow.start.y).into(),
        arrow.end.brick.map(|b| b as i64).into(),
        i64::from(arrow.end.side).into(),
        f32_stored(arrow.end.at).into(),
        stored_place(arrow.end.x).into(),
        stored_place(arrow.end.y).into(),
        i64::from(arrow.width).into(),
        dash_value(arrow.dashed, arrow.dotted).into(),
        i64::from(arrow.start_head).into(),
        i64::from(arrow.end_head).into(),
        i64::from(arrow.route).into(),
        stored_bends(&arrow.bends).into(),
        arrow.text.clone().into(),
        i64::from(arrow.text_size).into(),
        f32_stored(arrow.label_at).into(),
        i64::from(arrow.color).into(),
        groups_to_blob(&arrow.groups).into(),
        i64::from(arrow.locked).into(),
        host_value(arrow.start.arrow).into(),
        host_value(arrow.end.arrow).into(),
        i64::from(arrow.start.carried).into(),
        i64::from(arrow.end.carried).into(),
        i64::from(arrow.line_width).into(),
        i64::from(arrow.text_px).into(),
        i64::from(arrow.line_height).into(),
        arrow.order.map(i64::from).into(),
        i64::from(arrow.hidden).into(),
        arrow.name.clone().into(),
        arrow.definition.clone().into(),
    ]
}

// The dashed column of a line: 0 solid, 1 dashed, 2 dotted (docs/specs/figma-like-pocs.md)
fn dash_value(dashed: bool, dotted: bool) -> i64 {
    if dotted {
        i64::from(DASH_DOTTED)
    } else {
        i64::from(dashed)
    }
}

impl std::fmt::Display for ArrowRefError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ArrowRefError {}
