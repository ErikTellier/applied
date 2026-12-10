// The arrows in SQLite (docs/specs/arrows.md, Data and API; their labels, arrow-text.md; their
// heads and routes, arrow-heads-and-curves.md), as apps/api's board.arrows.ts kept
// them: an arrow's change of a batch written to `arrow` and logged in `arrow_change`, numbered
// from the bricks' counter; the snapshot of every arrow baked into `board_arrows`; the arrows
// changed since the last bake, read for the board's description.

use std::collections::HashMap;

use applied_contracts::arrow::{
    ARROW_TEXT_SIZE, ArrowEnd, ArrowFields, LABEL_MIDDLE, bends_from_blob, bends_to_blob,
    encode_arrows,
};
use applied_contracts::brick::{INSIDE_ORIGIN, groups_from_blob, groups_to_blob};
use applied_contracts::change::{ArrowPatch, BrickRef};
use applied_contracts::numbers::{f32_stored, f32_value};
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::bake::gzip;
use crate::db::{DbError, next_value};

/// The columns of an arrow, in the order they are written and read.
pub const ARROW_COLUMNS: &str = "start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, \
     end_x, end_y, width, dashed, start_head, end_head, route, bends, text, text_size, label_at, color, groups, locked";

// The number of ARROW_COLUMNS
const ARROW_COLUMN_COUNT: usize = 22;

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
///          gave so far, by reference
/// Returns: the change's number; an ArrowRefError (boxed) for an arrow gone or an unknown
/// reference
pub fn save_arrow_create(
    connection: &Connection,
    reference: &str,
    arrow: &ArrowFields<BrickRef>,
    ids: &mut HashMap<String, i64>,
) -> Result<i64, DbError> {
    let arrow = ArrowFields {
        start: resolved_end(&arrow.start, ids)?,
        end: resolved_end(&arrow.end, ids)?,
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
    };
    let id: i64 = connection.query_row(
        &format!(
            "INSERT INTO arrow ({ARROW_COLUMNS}) VALUES ({}) RETURNING id",
            placeholders(1, ARROW_COLUMN_COUNT)
        ),
        rusqlite::params_from_iter(values_of(&arrow)),
        |row| row.get(0),
    )?;
    ids.insert(reference.to_owned(), id);

    log_arrow(connection, id, 0, Some(&arrow))
}

pub fn save_arrow_update(
    connection: &Connection,
    id: u64,
    fields: &ArrowPatch,
    ids: &HashMap<String, i64>,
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
            let end = resolved_end(end, ids)?;
            set(&format!("{name}_brick"), end.brick.map(|b| b as i64).into());
            set(&format!("{name}_side"), i64::from(end.side).into());
            set(&format!("{name}_at"), f32_stored(end.at).into());
            set(&format!("{name}_x"), stored_place(end.x).into());
            set(&format!("{name}_y"), stored_place(end.y).into());
        }
    }

    if let Some(width) = fields.width {
        set("width", i64::from(width).into());
    }

    if let Some(dashed) = fields.dashed {
        set("dashed", i64::from(dashed).into());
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

    if let Some(color) = fields.color {
        set("color", i64::from(color).into());
    }

    if let Some(groups) = &fields.groups {
        set("groups", groups_to_blob(groups).into());
    }

    if let Some(locked) = fields.locked {
        set("locked", i64::from(locked).into());
    }

    let arrow = connection.query_row(
        &format!(
            "UPDATE arrow SET {} WHERE id = ?1 RETURNING {ARROW_COLUMNS}",
            sets.join(", ")
        ),
        rusqlite::params_from_iter(values),
        |row| fields_of(row, 0),
    )?;

    // A locked arrow takes no change but to its lock (docs/specs/lock.md): a page sends an
    // arrow's fields whole, so what changed is read on the arrow as it now is
    if prior.locked
        && prior
            != (ArrowFields {
                locked: true,
                ..arrow.clone()
            })
    {
        return Err(crate::changes::locked_error("Arrow", id as i64));
    }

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

    Ok(ArrowFields {
        start: ArrowEnd {
            brick: brick(0)?,
            side: small(1)?,
            at: real(2)?,
            x: place(3)?,
            y: place(4)?,
        },
        end: ArrowEnd {
            brick: brick(5)?,
            side: small(6)?,
            at: real(7)?,
            x: place(8)?,
            y: place(9)?,
        },
        width: row.get::<_, Option<i64>>(first + 10)?.unwrap_or(1) as u8,
        dashed: row.get::<_, Option<i64>>(first + 11)?.unwrap_or(0) != 0,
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
    })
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
        None => values.extend((0..ARROW_COLUMN_COUNT).map(|_| rusqlite::types::Value::Null)),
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

fn resolved_end(end: &ArrowEnd<BrickRef>, ids: &HashMap<String, i64>) -> Result<ArrowEnd, DbError> {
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
    })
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

// A place read back: as the NestJS API read a `real` when a float32 holds it, else whole
fn read_place(value: f64) -> f64 {
    if f64::from(value as f32) == value {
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
        i64::from(arrow.dashed).into(),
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
    ]
}

impl std::fmt::Display for ArrowRefError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ArrowRefError {}
