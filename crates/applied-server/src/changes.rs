// Saving the changes to the bricks and arrows (docs/specs/live-layer.md, API; docs/specs/
// arrows.md), as apps/api's board.changes.ts saved them: a batch written in one transaction, each
// brick in `brick` and each change in the log `brick_change` (an arrow's in `arrow` and
// `arrow_change`, numbered from the same counter), or nothing when one of them cannot be. SQLite
// has one writer at a time, so the batches are numbered in the order they commit, as the
// advisory lock made them.

use std::collections::HashMap;

use applied_contracts::brick::turned_box;
use applied_contracts::brick::{
    MAX_ORDER, ORDER_START, ORDER_STEP, groups_from_blob, groups_to_blob,
};
use applied_contracts::change::{BoardChange, BrickFields, BrickPatch, brick_rule};
use applied_contracts::chunk::{cell_of, chunk_of};
use applied_contracts::numbers::{f32_stored, f32_value};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};

use crate::arrows::{ArrowRefError, save_arrow_create, save_arrow_delete, save_arrow_update};
use crate::db::{DbError, board_version, next_value};
use crate::notebook::title_from_card;

/// BatchError
///
/// Usage:  nothing was written: 404 for a brick or an arrow that no longer exists, 400 for an
/// arrow's end naming a reference the batch did not create, 409 when the board is not the
/// version the page has.
#[derive(Debug)]
pub struct BatchError {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for BatchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for BatchError {}

/// SavedBatch
///
/// Usage:  the answer to a batch: its last change's number, and the ids of what it created, by
/// the page's reference, in the order they were created.
pub struct SavedBatch {
    pub seq: i64,
    pub ids: Vec<(String, i64)>,
}

/// save_changes
///
/// Args:    connection; version: the board's version the page changed; changes: checked
/// Returns: the batch's last change's number and the ids created; a BatchError (boxed) when
/// nothing was written for one of the reasons it says
pub fn save_changes(
    connection: &mut Connection,
    version: i64,
    changes: &[BoardChange],
) -> Result<SavedBatch, DbError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;

    if board_version(&transaction)? != Some(version) {
        return Err(Box::new(BatchError {
            status: 409,
            message: "Not the board’s current version.".into(),
        }));
    }

    let saved = apply_changes(&transaction, changes)?;
    transaction.commit()?;

    Ok(saved)
}

/// apply_changes
///
/// Args:    connection: within a transaction the caller commits; changes: checked
/// Returns: as save_changes, the board's version not checked: the agents' writes
///          (docs/specs/mcp.md), which run several batches in one transaction, use it directly
pub fn apply_changes(
    transaction: &Connection,
    changes: &[BoardChange],
) -> Result<SavedBatch, DbError> {
    let mut touched = crate::models::Touched::default();
    let mut saved = apply_list(transaction, changes, Some(&mut touched))?;
    // The models the batch touched kept whole (docs/specs/database-model-pages.md): their copies
    // written by follow-up changes of the same transaction, followed no further
    let follow = crate::models::follow_batch(transaction, &touched)?;

    if !follow.is_empty() {
        saved.seq = apply_list(transaction, &follow, None)?.seq.max(saved.seq);
    }

    Ok(saved)
}

// A batch's changes applied in order; `touched` notes what they did to the objects of Database
// pages, for the models to follow
fn apply_list(
    transaction: &Connection,
    changes: &[BoardChange],
    mut touched: Option<&mut crate::models::Touched>,
) -> Result<SavedBatch, DbError> {
    let mut ids: HashMap<String, i64> = HashMap::new();
    // The arrows the batch created, by reference: the hosts an end may name before they have an
    // id (docs/specs/free-anchors.md)
    let mut arrows: HashMap<String, i64> = HashMap::new();
    let mut created: Vec<(String, i64)> = Vec::new();
    let mut seq = 0;
    // The cards whose title the batch wrote: their pages take it (docs/specs/notebook.md, item 4)
    let mut retitled: Vec<i64> = Vec::new();

    for change in changes {
        seq = match change {
            BoardChange::CreateBrick { reference, brick } => {
                let (id, seq) = create_brick(transaction, brick)?;
                ids.insert(reference.clone(), id);
                created.push((reference.clone(), id));

                if let Some(touched) = touched.as_deref_mut()
                    && brick.role > 0
                {
                    touched.created.push(id);
                }

                seq
            }
            BoardChange::UpdateBrick { id, fields } => {
                if fields.text.is_some() {
                    retitled.push(*id as i64);
                }

                if let Some(touched) = touched.as_deref_mut()
                    && (fields.text.is_some()
                        || fields.color.is_some()
                        || fields.width.is_some()
                        || fields.height.is_some())
                {
                    let before = read_brick(transaction, *id as i64)?;

                    if before.as_ref().is_some_and(|brick| brick.role > 0) {
                        let text = fields.text.as_ref().and(before.map(|brick| brick.text));
                        touched.updated.push((*id as i64, text));
                    }
                }

                update_brick(transaction, *id, fields)?
            }
            BoardChange::DeleteBrick { id } => {
                if let Some(touched) = touched.as_deref_mut()
                    && let Some(before) = read_brick(transaction, *id as i64)?
                    && before.role > 0
                {
                    touched.deleted.push((*id as i64, before));
                }

                delete_brick(transaction, *id)?
            }
            BoardChange::CreateArrow { reference, arrow } => {
                let seq = save_arrow_create(transaction, reference, arrow, &mut ids, &mut arrows)
                    .map_err(as_batch)?;
                created.push((reference.clone(), ids[reference]));

                if let Some(touched) = touched.as_deref_mut()
                    && arrow.role > 0
                {
                    touched.arrows_created.push(ids[reference]);
                }

                seq
            }
            BoardChange::UpdateArrow { id, fields } => {
                if let Some(touched) = touched.as_deref_mut()
                    && (fields.text.is_some()
                        || fields.start_head.is_some()
                        || fields.end_head.is_some())
                    && let Some(before) = crate::models::read_arrow(transaction, *id as i64)?
                    && before.role > 0
                {
                    let text = fields.text.as_ref().map(|_| before.text);
                    touched.arrows_updated.push((*id as i64, text));
                }

                save_arrow_update(transaction, *id, fields, &ids, &arrows).map_err(as_batch)?
            }
            BoardChange::DeleteArrow { id } => {
                if let Some(touched) = touched.as_deref_mut()
                    && let Some(before) = crate::models::read_arrow(transaction, *id as i64)?
                    && before.role > 0
                {
                    touched.arrows_deleted.push((*id as i64, before));
                }

                save_arrow_delete(transaction, *id).map_err(as_batch)?
            }
        };
    }

    for id in retitled {
        if let Some(last) = title_from_card(transaction, id)? {
            seq = last;
        }
    }

    Ok(SavedBatch { seq, ids: created })
}

// An arrow's reference error as the batch's
fn as_batch(error: DbError) -> DbError {
    match error.downcast::<ArrowRefError>() {
        Ok(error) => Box::new(BatchError {
            status: error.status,
            message: error.message,
        }),
        Err(error) => error,
    }
}

// The chunks a brick covers: its top-left corner's, the bottom-right corner's of the box holding
// it turned, and that box's top-left corner's (docs/specs/rotation.md)
type Span = (i64, i64, i64, i64, i64, i64);

/// The brick table's columns, in the order `brick_of_row` reads them.
pub const BRICK_COLUMNS: &str = "x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich, role";

// The order of a brick created without one: over the board's top, within the orders' range (at
// its end, one order for every brick then created, the id deciding; docs/specs/stacking-order.md)
fn top_order(connection: &Connection) -> Result<u32, DbError> {
    let top: Option<i64> =
        connection.query_row("SELECT max(ord) FROM brick", [], |row| row.get(0))?;

    Ok(top.map_or(ORDER_START, |top| {
        (top + i64::from(ORDER_STEP)).min(i64::from(MAX_ORDER)) as u32
    }))
}

fn create_brick(connection: &Connection, brick: &BrickFields) -> Result<(i64, i64), DbError> {
    // The corner kept as a double, already on the 1/32 grid: a brick of an inside's region, past
    // 2^30, would lose its step to a float32 (docs/specs/insides.md)
    let x = brick.x;
    let y = brick.y;
    let order = match brick.order {
        Some(order) => order,
        None => top_order(connection)?,
    };
    known_image(connection, &brick.image)?;
    let id: i64 = connection.query_row(
        &format!("INSERT INTO brick ({BRICK_COLUMNS}, cell_x, cell_y) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27) RETURNING id"),
        params![
            x,
            y,
            f32_stored(brick.width),
            f32_stored(brick.height),
            brick.fill,
            brick.border,
            brick.dashed,
            brick.text,
            brick.text_size,
            brick.shape,
            brick.hand_sized,
            brick.color,
            brick.align,
            brick.points,
            order,
            groups_to_blob(&brick.groups),
            brick.angle,
            brick.locked,
            stored_image(&brick.image),
            brick.inside.unwrap_or(0),
            f64::from(brick.inside_scale.unwrap_or(1.0)),
            brick.layout.unwrap_or(0),
            brick.look.unwrap_or(0),
            brick.rich.unwrap_or(false),
            brick.role,
            cell_of(x),
            cell_of(y),
        ],
        |row| row.get(0),
    )?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    Ok((id, log_change(connection, id, 0, None, Some(&stored))?))
}

fn update_brick(connection: &Connection, id: u64, fields: &BrickPatch) -> Result<i64, DbError> {
    let id = id as i64;
    let before = place_of(connection, id)?;
    let prior = read_brick(connection, id)?;
    let was = prior.as_ref().map(|brick| brick.shape);

    let mut sets: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = vec![id.into()];
    let mut set = |column: &str, value: rusqlite::types::Value| {
        values.push(value);
        sets.push(format!("{column} = ?{}", values.len()));
    };

    if let Some(x) = fields.x {
        set("x", x.into());
        set("cell_x", cell_of(x).into());
    }

    if let Some(y) = fields.y {
        set("y", y.into());
        set("cell_y", cell_of(y).into());
    }

    if let Some(width) = fields.width {
        set("width", f32_stored(width).into());
    }

    if let Some(height) = fields.height {
        set("height", f32_stored(height).into());
    }

    if let Some(fill) = fields.fill {
        set("fill", i64::from(fill).into());
    }

    if let Some(border) = fields.border {
        set("border", i64::from(border).into());
    }

    if let Some(dashed) = fields.dashed {
        set("dashed", i64::from(dashed).into());
    }

    if let Some(text) = &fields.text {
        set("text", text.clone().into());
    }

    if let Some(text_size) = fields.text_size {
        set("text_size", i64::from(text_size).into());
    }

    if let Some(shape) = fields.shape {
        set("shape", i64::from(shape).into());
    }

    if let Some(hand_sized) = fields.hand_sized {
        set("hand_sized", i64::from(hand_sized).into());
    }

    if let Some(color) = fields.color {
        set("color", i64::from(color).into());
    }

    if let Some(align) = fields.align {
        set("align", i64::from(align).into());
    }

    if let Some(points) = &fields.points {
        set("points", points.clone().into());
    }

    if let Some(order) = fields.order {
        set("ord", i64::from(order).into());
    }

    if let Some(groups) = &fields.groups {
        set("groups", groups_to_blob(groups).into());
    }

    if let Some(angle) = fields.angle {
        set("angle", angle.into());
    }

    if let Some(locked) = fields.locked {
        set("locked", i64::from(locked).into());
    }

    if let Some(image) = &fields.image {
        known_image(connection, image)?;
        set(
            "image",
            stored_image(image).map_or(rusqlite::types::Value::Null, Into::into),
        );
    }

    if let Some(inside) = fields.inside {
        set("inside", i64::from(inside).into());
    }

    if let Some(scale) = fields.inside_scale {
        set("inside_scale", f64::from(scale).into());
    }

    if let Some(layout) = fields.layout {
        set("layout", i64::from(layout).into());
    }

    if let Some(look) = fields.look {
        set("look", i64::from(look).into());
    }

    if let Some(rich) = fields.rich {
        set("rich", i64::from(rich).into());
    }

    if let Some(role) = fields.role {
        set("role", i64::from(role).into());
    }

    connection.execute(
        &format!("UPDATE brick SET {} WHERE id = ?1", sets.join(", ")),
        rusqlite::params_from_iter(values),
    )?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    // A locked brick takes no change but to its lock and its order (docs/specs/lock.md): a page
    // sends a brick's fields whole, so what changed is read on the brick as it now is
    if let Some(prior) = prior.filter(|brick| brick.locked)
        && !same_but_lock(&prior, &stored)
    {
        return Err(locked_error("Brick", id));
    }

    // The rules no field alone can say, on the brick as it now is (docs/specs/free-text.md): the
    // transaction is dropped with the batch
    if let Some(reason) = brick_rule(&stored, was) {
        return Err(Box::new(BatchError {
            status: 400,
            message: format!("Brick {id}: {reason}."),
        }));
    }

    log_change(connection, id, 0, Some(before), Some(&stored))
}

fn delete_brick(connection: &Connection, id: u64) -> Result<i64, DbError> {
    let id = id as i64;
    let before = place_of(connection, id)?;

    if read_brick(connection, id)?.is_some_and(|brick| brick.locked) {
        return Err(locked_error("Brick", id));
    }

    connection.execute("DELETE FROM brick WHERE id = ?1", [id])?;

    log_change(connection, id, 1, Some(before), None)
}

// Whether a brick is as it was but for its lock and its order: the changes a locked brick takes,
// as it may still be brought forward or back (docs/specs/lock.md)
fn same_but_lock(prior: &BrickFields, now: &BrickFields) -> bool {
    *prior
        == BrickFields {
            locked: prior.locked,
            order: prior.order,
            ..now.clone()
        }
}

// An image's hash as the tables keep it: NULL for a brick that is not an image
// (docs/specs/images.md)
fn stored_image(hash: &str) -> Option<String> {
    (!hash.is_empty()).then(|| hash.to_owned())
}

// A change naming a picture the server does not keep is refused (docs/specs/images.md)
fn known_image(connection: &Connection, hash: &str) -> Result<(), DbError> {
    if hash.is_empty() {
        return Ok(());
    }

    let known: Option<i64> = connection
        .query_row("SELECT 1 FROM image WHERE hash = ?1", [hash], |row| {
            row.get(0)
        })
        .optional()?;

    match known {
        Some(_) => Ok(()),
        None => Err(Box::new(BatchError {
            status: 400,
            message: format!("No such image: {hash}."),
        })),
    }
}

/// locked_error
///
/// Args:    kind: "Brick" or "Arrow"; id: the locked one
/// Returns: the batch's refusal of a change to it (docs/specs/lock.md): 400, nothing written
pub fn locked_error(kind: &str, id: i64) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: format!("{kind} {id} is locked."),
    })
}

// The chunks a brick covers now; a BatchError when it is gone
fn place_of(connection: &Connection, id: i64) -> Result<Span, DbError> {
    let place: Option<(f64, f64, f64, f64, f64)> = connection
        .query_row(
            "SELECT x, y, width, height, angle FROM brick WHERE id = ?1",
            [id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()?;
    let Some((x, y, width, height, angle)) = place else {
        return Err(Box::new(BatchError {
            status: 404,
            message: format!("No brick {id}."),
        }));
    };
    let (width, height) = (f32_value(width), f32_value(height));
    let corner = chunk_of(x, y);
    let (left, top, right, bottom) = turned_box(x, y, width, height, angle);
    let start = chunk_of(left, top);
    let end = chunk_of(right, bottom);

    Ok((corner.0, corner.1, end.0, end.1, start.0, start.1))
}

/// read_brick
///
/// Args:    connection; id: a brick's
/// Returns: its stored values, None when there is no such brick
pub fn read_brick(connection: &Connection, id: i64) -> Result<Option<BrickFields>, DbError> {
    Ok(connection
        .query_row(
            &format!("SELECT {BRICK_COLUMNS} FROM brick WHERE id = ?1"),
            [id],
            |row| brick_of_row(row, 0),
        )
        .optional()?)
}

/// brick_of_row
///
/// Args:    row: a row holding BRICK_COLUMNS from its column `first` on
/// Returns: the brick's values, as read_brick gives them
pub fn brick_of_row(row: &rusqlite::Row, first: usize) -> rusqlite::Result<BrickFields> {
    let at = |k: usize| first + k;

    Ok(BrickFields {
        x: row.get(at(0))?,
        y: row.get(at(1))?,
        width: row.get(at(2))?,
        height: row.get(at(3))?,
        fill: row.get(at(4))?,
        border: row.get(at(5))?,
        dashed: row.get::<_, i64>(at(6))? != 0,
        text: row.get(at(7))?,
        text_size: row.get(at(8))?,
        shape: row.get(at(9))?,
        hand_sized: row.get::<_, i64>(at(10))? != 0,
        color: row.get(at(11))?,
        align: row.get(at(12))?,
        points: row.get(at(13))?,
        order: Some(row.get(at(14))?),
        groups: groups_from_blob(&row.get::<_, Vec<u8>>(at(15))?),
        angle: row.get(at(16))?,
        locked: row.get::<_, i64>(at(17))? != 0,
        image: row.get::<_, Option<String>>(at(18))?.unwrap_or_default(),
        inside: Some(row.get(at(19))?),
        inside_scale: Some(row.get::<_, f64>(at(20))? as f32),
        layout: Some(row.get(at(21))?),
        look: Some(row.get(at(22))?),
        rich: Some(row.get::<_, i64>(at(23))? != 0),
        // A change logged before the roles is of none (docs/specs/diagram-pages.md)
        role: row.get::<_, Option<u8>>(at(24))?.unwrap_or(0),
    })
}

// The change logged, with the chunks the brick covered and its state after; its number
fn log_change(
    connection: &Connection,
    id: i64,
    op: i64,
    before: Option<Span>,
    brick: Option<&BrickFields>,
) -> Result<i64, DbError> {
    let seq = next_value(connection, "change_seq")?;
    connection.execute(
        &format!(
            "INSERT INTO brick_change (seq, brick_id, op, from_cx, from_cy, from_cx2, from_cy2, from_bx, from_by, {BRICK_COLUMNS})
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34)"
        ),
        params![
            seq,
            id,
            op,
            before.map(|span| span.0),
            before.map(|span| span.1),
            before.map(|span| span.2),
            before.map(|span| span.3),
            before.map(|span| span.4),
            before.map(|span| span.5),
            brick.map(|b| b.x),
            brick.map(|b| b.y),
            brick.map(|b| b.width),
            brick.map(|b| b.height),
            brick.map(|b| b.fill),
            brick.map(|b| b.border),
            brick.map(|b| b.dashed),
            brick.map(|b| b.text.clone()),
            brick.map(|b| b.text_size),
            brick.map(|b| b.shape),
            brick.map(|b| b.hand_sized),
            brick.map(|b| b.color),
            brick.map(|b| b.align),
            brick.map(|b| b.points.clone()),
            brick.and_then(|b| b.order),
            brick.map(|b| groups_to_blob(&b.groups)),
            brick.map(|b| b.angle),
            brick.map(|b| b.locked),
            brick.and_then(|b| stored_image(&b.image)),
            brick.map(|b| b.inside.unwrap_or(0)),
            brick.map(|b| f64::from(b.inside_scale.unwrap_or(1.0))),
            brick.map(|b| b.layout.unwrap_or(0)),
            // NOT NULL: a deletion logs today's look
            brick.map_or(0, |b| b.look.unwrap_or(0)),
            // NOT NULL: a deletion logs a text drawn as typed
            brick.is_some_and(|b| b.rich.unwrap_or(false)),
            // NULL for a deletion, which has no brick
            brick.map(|b| b.role),
        ],
    )?;

    Ok(seq)
}

/// retitle_cards
///
/// Args:    connection: in a transaction; region: a page's; title: its title; except: a card
///          left as it is (the one whose title was just written), 0 for none
/// Returns: the last change's number written, None when no card needed one
/// Purpose: every card of a page shows its title (docs/specs/notebook.md, item 4): its frames
///          with that inside take it as plain text, logged as any change so that open pages see
///          it; a locked card too, as its title is its page's and not its own
pub fn retitle_cards(
    connection: &Connection,
    region: i64,
    title: &str,
    except: i64,
) -> Result<Option<i64>, DbError> {
    let cards: Vec<i64> = connection
        .prepare_cached(
            "SELECT id FROM brick WHERE inside = ?1 AND id != ?2 AND (text != ?3 OR rich != 0)",
        )?
        .query_map(params![region, except, title], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut seq = None;

    for id in cards {
        seq = Some(set_card(connection, id, title, region)?);
    }

    Ok(seq)
}

/// set_card
///
/// Args:    connection: in a transaction; id: a frame's; title: its text; inside: its inside
///          (0 to make it a plain frame)
/// Returns: the change's number
/// Purpose: a card retitled, or turned into a plain frame when its page is deleted (and back
///          when the deletion is undone), logged as any change, whether locked or not
pub fn set_card(
    connection: &Connection,
    id: i64,
    title: &str,
    inside: i64,
) -> Result<i64, DbError> {
    let before = place_of(connection, id)?;
    connection.execute(
        "UPDATE brick SET text = ?2, rich = 0, inside = ?3 WHERE id = ?1",
        params![id, title, inside],
    )?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    log_change(connection, id, 0, Some(before), Some(&stored))
}
