// Saving the changes to the bricks and arrows (docs/specs/live-layer.md, API; docs/specs/
// arrows.md), as apps/api's board.changes.ts saved them: a batch written in one transaction, each
// brick in `brick` and each change in the log `brick_change` (an arrow's in `arrow` and
// `arrow_change`, numbered from the same counter), or nothing when one of them cannot be. SQLite
// has one writer at a time, so the batches are numbered in the order they commit, as the
// advisory lock made them.

use std::collections::HashMap;

use applied_contracts::brick::turned_box;
use applied_contracts::brick::{
    DASH_DOTTED, MAX_ORDER, ORDER_START, ORDER_STEP, SHAPE_CARD, SHAPE_FRAME, groups_from_blob,
    groups_to_blob,
};
use applied_contracts::change::{
    ArrowPatch, BoardChange, BrickFields, BrickPatch, BrickRef, brick_rule,
};
use applied_contracts::chunk::{cell_of, chunk_of};
use applied_contracts::numbers::{f32_stored, f32_value};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};

use crate::arrows::{ArrowRefError, save_arrow_create, save_arrow_delete, save_arrow_update};
use crate::db::{DbError, board_version, next_value};
use crate::notebook::title_from_card;
use crate::prefabs::Parts;

/// The deepest a brick may lie in frames: far past any board's, it bounds the walk out of one
/// (docs/specs/layouts-without-limits.md).
pub const MAX_FRAME_DEPTH: usize = 1000;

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
#[derive(Clone, Debug)]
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
    save_changes_with(connection, version, changes, &Parts::default())
}

/// save_changes_with
///
/// Args:    as save_changes; parts: the bricks the batch creates as parts of a prefab's copies,
///          by their reference, each with the original's brick it follows, and those whose links are
///          another brick's (prefabs.rs)
/// Returns: as save_changes
pub fn save_changes_with(
    connection: &mut Connection,
    version: i64,
    changes: &[BoardChange],
    parts: &Parts,
) -> Result<SavedBatch, DbError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;

    if board_version(&transaction)? != Some(version) {
        return Err(Box::new(BatchError {
            status: 409,
            message: "Not the board’s current version.".into(),
        }));
    }

    let saved = apply_changes_with(&transaction, changes, parts)?;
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
    apply_changes_with(transaction, changes, &Parts::default())
}

/// apply_changes_with
///
/// Args:    as apply_changes; parts: as save_changes_with
/// Returns: as apply_changes, the change of a prefab's original carried to its copies in the same
///          transaction (docs/specs/variables-and-prefabs.md, step 3)
pub fn apply_changes_with(
    transaction: &Connection,
    changes: &[BoardChange],
    parts: &Parts,
) -> Result<SavedBatch, DbError> {
    let _copies = crate::blocks::Copies;
    let watch = crate::prefabs::Watch::before(transaction, changes, parts)?;
    let mut ids: HashMap<String, i64> = HashMap::new();
    // The arrows the batch created, by reference: the hosts an end may name before they have an
    // id (docs/specs/free-anchors.md)
    let mut arrows: HashMap<String, i64> = HashMap::new();
    let mut created: Vec<(String, i64)> = Vec::new();
    let mut seq = 0;
    // The cards whose title the batch wrote: their pages take it (docs/specs/notebook.md, item 4)
    let mut retitled: Vec<i64> = Vec::new();
    // The bricks whose frame the batch gives, and those it gives by the reference of a frame it
    // creates, maybe after them (docs/specs/layouts-without-limits.md)
    let mut held: Vec<i64> = Vec::new();
    let mut awaiting: Vec<(i64, String)> = Vec::new();

    for change in changes {
        seq = match change {
            BoardChange::CreateBrick { reference, brick } => {
                let known = known_parent(&brick.parent, &ids).map(|parent| BrickFields {
                    parent,
                    ..brick.clone()
                });
                let brick = known.as_ref().unwrap_or(brick);
                let (id, seq) = create_brick(transaction, brick)?;
                ids.insert(reference.clone(), id);
                created.push((reference.clone(), id));

                match &brick.parent {
                    BrickRef::None => {}
                    BrickRef::Id(_) => held.push(id),
                    BrickRef::Ref(frame) => awaiting.push((id, frame.clone())),
                }

                seq
            }
            BoardChange::UpdateBrick { id, fields } => {
                let known = fields
                    .parent
                    .as_ref()
                    .and_then(|parent| known_parent(parent, &ids))
                    .map(|parent| BrickPatch {
                        parent: Some(parent),
                        ..fields.clone()
                    });
                let fields = known.as_ref().unwrap_or(fields);

                match &fields.parent {
                    Some(BrickRef::Id(_)) => held.push(*id as i64),
                    Some(BrickRef::Ref(frame)) => {
                        awaiting.push((*id as i64, frame.clone()));
                    }
                    _ => {}
                }

                if fields.text.is_some() {
                    retitled.push(*id as i64);
                }

                // A block's text is its line's (docs/specs/formulas.md, step 3): a page sends a brick's
                // fields whole, the text as it last saw it
                if fields.text.is_some() && crate::blocks::is_block(transaction, *id as i64)? {
                    let kept = BrickPatch {
                        text: None,
                        rich: None,
                        ..fields.clone()
                    };
                    update_brick(transaction, *id, &kept)?
                } else {
                    update_brick(transaction, *id, fields)?
                }
            }
            BoardChange::DeleteBrick { id } => delete_brick(transaction, *id)?,
            BoardChange::CreateArrow { reference, arrow } => {
                let seq = save_arrow_create(transaction, reference, arrow, &mut ids, &mut arrows)
                    .map_err(as_batch)?;
                created.push((reference.clone(), ids[reference]));
                seq
            }
            BoardChange::UpdateArrow { id, fields } => {
                // A label the server writes stays its own, as a block's text does
                if fields.text.is_some() && crate::flows::is_written(transaction, *id as i64)? {
                    let kept = ArrowPatch {
                        text: None,
                        ..fields.clone()
                    };

                    if kept == ArrowPatch::default() {
                        crate::arrows::log_arrow_as_it_is(transaction, *id as i64)?
                    } else {
                        save_arrow_update(transaction, *id, &kept, &ids, &arrows)
                            .map_err(as_batch)?
                    }
                } else {
                    save_arrow_update(transaction, *id, fields, &ids, &arrows).map_err(as_batch)?
                }
            }
            BoardChange::DeleteArrow { id } => {
                save_arrow_delete(transaction, *id).map_err(as_batch)?
            }
        };
    }

    for (id, frame) in awaiting {
        let Some(&frame) = ids.get(&frame) else {
            return Err(refused(format!("No brick {frame} created in the batch.")));
        };
        let patch = BrickPatch {
            parent: Some(BrickRef::Id(frame as u64)),
            ..BrickPatch::default()
        };
        seq = update_brick(transaction, id as u64, &patch)?;
        held.push(id);
    }

    for id in held {
        check_parent(transaction, id)?;
    }

    for id in retitled {
        if let Some(last) = title_from_card(transaction, id)? {
            seq = last;
        }
    }

    // Before the prefabs read them: a copy's link that is not its original's is its own change
    for (reference, id) in &created {
        if let Some(&from) = parts.links.get(reference) {
            crate::prefab_links::made_from(transaction, from, *id)?;
        }
    }

    // An original deleted, made again by an undo: its prefab's original again, its copies with it
    if !parts.links.is_empty() {
        let made: HashMap<i64, i64> = created
            .iter()
            .filter_map(|(reference, id)| Some((*parts.links.get(reference)?, *id)))
            .collect();

        if crate::prefabs::bring_back_originals(transaction, &made)? {
            seq = seq.max(crate::agents::journal::change_counter(transaction)?);
        }
    }

    if let Some(last) = watch.after(transaction, changes, &created, parts)? {
        seq = seq.max(last);
    }

    // The blocks that calculate follow theirs (docs/specs/formulas.md, step 3)
    if let Some(last) = crate::blocks::after_batch(transaction, changes, &created, parts)? {
        seq = seq.max(last);
    }

    // The remarks of an object made again (docs/specs/one-simple-app.md, item 27)
    crate::remarks::after_batch(transaction, changes, &created, parts)?;

    // The texts that cite an object renamed, deleted or made again (docs/specs/one-simple-app.md, item 24)
    seq = seq.max(crate::text_links::after_batch(
        transaction,
        changes,
        &created,
        parts,
    )?);

    Ok(SavedBatch { seq, ids: created })
}

// A frame named by the reference of one the batch has created, by its id; None for any other
fn known_parent(parent: &BrickRef, ids: &HashMap<String, i64>) -> Option<BrickRef> {
    match parent {
        BrickRef::Ref(frame) => ids.get(frame).map(|&id| BrickRef::Id(id as u64)),
        _ => None,
    }
}

/// refused
///
/// Args:    message: why
/// Returns: a batch refused for what it says (400), nothing written
pub(crate) fn refused(message: String) -> DbError {
    Box::new(BatchError {
        status: 400,
        message,
    })
}

// The frames holding a brick, from its own out: each one a frame, none the brick itself nor met
// twice, or the batch is refused. A frame deleted is none: its children are then in no frame, as
// the page reads them (docs/specs/layouts-without-limits.md)
fn check_parent(connection: &Connection, id: i64) -> Result<(), DbError> {
    let mut read = connection.prepare_cached("SELECT parent, shape FROM brick WHERE id = ?1")?;
    let mut at = id;
    let mut steps = 0;

    loop {
        let row: Option<(Option<i64>, u8)> = read
            .query_row([at], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()?;
        let Some((parent, shape)) = row else {
            return Ok(());
        };

        if at != id && shape != SHAPE_FRAME {
            return Err(refused(format!("Brick {at} is not a frame.")));
        }

        let Some(parent) = parent else {
            return Ok(());
        };

        steps += 1;

        if parent == id || steps > MAX_FRAME_DEPTH {
            return Err(refused(format!("Brick {id} would be in itself.")));
        }

        at = parent;
    }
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
pub const BRICK_COLUMNS: &str = "x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich, border_width, text_px, font, line_height, shadow, sizing, image_fit, stroke_color, parent, absolute, clip, layout_more, hidden, name, style_more, definition";

// The order of a brick created without one: over the board's top, within the orders' range (at
// its end, one order for every brick then created, the id deciding; docs/specs/stacking-order.md)
fn top_order(connection: &Connection) -> Result<u32, DbError> {
    let top: Option<i64> =
        connection.query_row("SELECT max(ord) FROM brick", [], |row| row.get(0))?;

    Ok(top.map_or(ORDER_START, |top| {
        (top + i64::from(ORDER_STEP)).min(i64::from(MAX_ORDER)) as u32
    }))
}

/// create_brick
///
/// Args:    connection; brick: checked
/// Returns: its id and its change's number, the change logged
pub(crate) fn create_brick(
    connection: &Connection,
    brick: &BrickFields,
) -> Result<(i64, i64), DbError> {
    // The corner kept as a double, already on the 1/32 grid: a brick of an inside's region, past
    // 2^30, would lose its step to a float32 (docs/specs/insides.md)
    let x = brick.x;
    let y = brick.y;
    let order = match brick.order {
        Some(order) => order,
        None => top_order(connection)?,
    };
    known_image(connection, &brick.image)?;
    let mut create = connection.prepare_cached(&format!("INSERT INTO brick ({BRICK_COLUMNS}, cell_x, cell_y) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37, ?38, ?39, ?40, ?41, ?42) RETURNING id"))?;
    let id: i64 = create.query_row(
        params![
            x,
            y,
            f32_stored(brick.width),
            f32_stored(brick.height),
            brick.fill,
            brick.border,
            dash_value(brick.dashed, brick.dotted),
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
            brick.border_width,
            brick.text_px,
            brick.font,
            brick.line_height,
            brick.shadow,
            brick.sizing,
            brick.image_fit,
            brick.stroke_color,
            brick.parent_id().map(|parent| parent as i64),
            brick.absolute,
            brick.clip,
            brick.layout_more,
            brick.hidden,
            brick.name,
            brick.style_more,
            brick.definition,
            cell_of(x),
            cell_of(y),
        ],
        |row| row.get(0),
    )?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    Ok((id, log_change(connection, id, 0, None, Some(&stored))?))
}

fn update_brick(connection: &Connection, id: u64, fields: &BrickPatch) -> Result<i64, DbError> {
    update_brick_as(connection, id, fields, true)
}

/// update_brick_as
///
/// Args:    connection; id; fields: the patch; locks: whether a locked brick refuses it. A
///          prefab's copy follows its original locked or not (prefabs.rs): its lock is its own
/// Returns: the change's number, the change logged
pub(crate) fn update_brick_as(
    connection: &Connection,
    id: u64,
    fields: &BrickPatch,
    locks: bool,
) -> Result<i64, DbError> {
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

    // Given with the border (border_of_width), so the pair stays one (docs/specs/free-values.md)
    if let Some(width) = fields.border_width {
        set("border_width", i64::from(width).into());
    }

    // Given with the text size (text_of_size), so the pair stays one (docs/specs/free-values.md)
    if let Some(px) = fields.text_px {
        set("text_px", i64::from(px).into());
    }

    // A dotted border is stored as dashed 2 (docs/specs/figma-like-pocs.md): a patch giving its
    // dashes gives its dots too (change.rs), one giving its dots alone keeps its dashes
    if fields.dashed.is_some() || fields.dotted.is_some() {
        let dashed = fields
            .dashed
            .unwrap_or_else(|| prior.as_ref().is_some_and(|brick| brick.dashed));
        let dotted = fields
            .dotted
            .unwrap_or_else(|| prior.as_ref().is_some_and(|brick| brick.dotted));
        set("dashed", dash_value(dashed, dotted).into());
    }

    // The POCs' values (docs/specs/figma-like-pocs.md)
    for (column, value) in [
        ("font", fields.font),
        ("line_height", fields.line_height),
        ("sizing", fields.sizing),
        ("image_fit", fields.image_fit),
    ] {
        if let Some(value) = value {
            set(column, i64::from(value).into());
        }
    }

    if let Some(shadow) = fields.shadow {
        set("shadow", i64::from(shadow).into());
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

    // Its border's own colour, null to have it follow `color` (docs/specs/stroke-colour.md)
    if let Some(color) = fields.stroke_color {
        set("stroke_color", color.map(i64::from).into());
    }

    // Its frame, null for none (docs/specs/layouts-without-limits.md); one the batch has not
    // created yet is set once it is (apply_changes)
    match &fields.parent {
        Some(BrickRef::None) => set("parent", rusqlite::types::Value::Null),
        Some(BrickRef::Id(parent)) => set("parent", (*parent as i64).into()),
        Some(BrickRef::Ref(_)) | None => {}
    }

    if let Some(absolute) = fields.absolute {
        set("absolute", i64::from(absolute).into());
    }

    if let Some(clip) = fields.clip {
        set("clip", i64::from(clip).into());
    }

    if let Some(more) = &fields.layout_more {
        set("layout_more", more.clone().into());
    }

    if let Some(more) = &fields.style_more {
        set("style_more", more.clone().into());
    }

    if let Some(definition) = &fields.definition {
        set("definition", definition.clone().into());
    }

    if let Some(hidden) = fields.hidden {
        set("hidden", i64::from(hidden).into());
    }

    if let Some(name) = &fields.name {
        set("name", name.clone().into());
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

    // Nothing but a frame the batch has not created yet: it is written once it is
    if sets.is_empty() {
        return Ok(connection.query_row(
            "SELECT value FROM meta WHERE key = 'change_seq'",
            [],
            |row| row.get(0),
        )?);
    }

    connection
        .prepare_cached(&format!(
            "UPDATE brick SET {} WHERE id = ?1",
            sets.join(", ")
        ))?
        .execute(rusqlite::params_from_iter(values))?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    // A locked brick takes no change but to its lock, its order (docs/specs/lock.md), its name and
    // whether it is hidden (docs/specs/layers-and-modes.md): a page
    // sends a brick's fields whole, so what changed is read on the brick as it now is
    if let Some(prior) = prior.filter(|brick| locks && brick.locked)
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
    delete_brick_as(connection, id, true)
}

/// delete_brick_as
///
/// Args:    connection; id; locks: whether a locked brick refuses it
/// Returns: the change's number, the change logged
pub(crate) fn delete_brick_as(
    connection: &Connection,
    id: u64,
    locks: bool,
) -> Result<i64, DbError> {
    let id = id as i64;
    let before = place_of(connection, id)?;

    if locks && read_brick(connection, id)?.is_some_and(|brick| brick.locked) {
        return Err(locked_error("Brick", id));
    }

    connection
        .prepare_cached("DELETE FROM brick WHERE id = ?1")?
        .execute([id])?;

    log_change(connection, id, 1, Some(before), None)
}

// Whether a brick is as it was but for its lock, its order, its frame, its name and whether it is
// hidden: the changes a locked brick takes, as it may still be brought forward or back
// (docs/specs/lock.md), a frame may be drawn around it (docs/specs/layouts-without-limits.md), and it
// may be renamed and hidden from the layers (docs/specs/layers-and-modes.md); a frame's name is its
// title
fn same_but_lock(prior: &BrickFields, now: &BrickFields) -> bool {
    *prior
        == BrickFields {
            locked: prior.locked,
            order: prior.order,
            parent: prior.parent.clone(),
            absolute: prior.absolute,
            hidden: prior.hidden,
            name: prior.name.clone(),
            text: if prior.shape == SHAPE_FRAME {
                prior.text.clone()
            } else {
                now.text.clone()
            },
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
        .prepare_cached("SELECT x, y, width, height, angle FROM brick WHERE id = ?1")?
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

// The dashed column of a border: 0 solid, 1 dashed, 2 dotted (docs/specs/figma-like-pocs.md)
fn dash_value(dashed: bool, dotted: bool) -> u8 {
    if dotted {
        DASH_DOTTED
    } else {
        u8::from(dashed)
    }
}

/// read_brick
///
/// Args:    connection; id: a brick's
/// Returns: its stored values, None when there is no such brick
pub fn read_brick(connection: &Connection, id: i64) -> Result<Option<BrickFields>, DbError> {
    Ok(connection
        .prepare_cached(&format!("SELECT {BRICK_COLUMNS} FROM brick WHERE id = ?1"))?
        .query_row([id], |row| brick_of_row(row, 0))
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
        dotted: row.get::<_, i64>(at(6))? == i64::from(DASH_DOTTED),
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
        border_width: row.get(at(24))?,
        text_px: row.get(at(25))?,
        font: row.get(at(26))?,
        line_height: row.get(at(27))?,
        shadow: row.get(at(28))?,
        sizing: row.get(at(29))?,
        image_fit: row.get(at(30))?,
        stroke_color: row.get(at(31))?,
        parent: row
            .get::<_, Option<i64>>(at(32))?
            .map_or(BrickRef::None, |parent| BrickRef::Id(parent as u64)),
        absolute: row.get::<_, i64>(at(33))? != 0,
        clip: row.get::<_, i64>(at(34))? != 0,
        layout_more: row.get(at(35))?,
        hidden: row.get::<_, i64>(at(36))? != 0,
        name: row.get(at(37))?,
        style_more: row.get(at(38))?,
        definition: row.get(at(39))?,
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
    // Kept prepared: a batch, or a prefab's change carried to its copies, logs thousands
    let mut log = connection.prepare_cached(
        &format!(
            "INSERT INTO brick_change (seq, brick_id, op, from_cx, from_cy, from_cx2, from_cy2, from_bx, from_by, {BRICK_COLUMNS})
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37, ?38, ?39, ?40, ?41, ?42, ?43, ?44, ?45, ?46, ?47, ?48, ?49)"
        ),
    )?;
    log.execute(params![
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
        brick.map(|b| dash_value(b.dashed, b.dotted)),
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
        // NOT NULL: a deletion logs its preset's width
        brick.map_or(0, |b| b.border_width),
        // NOT NULL: a deletion logs its preset's size
        brick.map_or(0, |b| b.text_px),
        // NOT NULL: a deletion logs none of the POCs' values (docs/specs/figma-like-pocs.md)
        brick.map_or(0, |b| b.font),
        brick.map_or(0, |b| b.line_height),
        brick.map_or(0, |b| b.shadow),
        brick.map_or(0, |b| b.sizing),
        brick.map_or(0, |b| b.image_fit),
        brick.and_then(|b| b.stroke_color),
        brick
            .and_then(|b| b.parent_id())
            .map(|parent| parent as i64),
        // NOT NULL: a deletion logs a child its layout places
        brick.is_some_and(|b| b.absolute),
        // NOT NULL: a deletion logs a frame that does not clip
        brick.is_some_and(|b| b.clip),
        // NOT NULL: a deletion logs no layout setting
        brick.map_or("", |b| b.layout_more.as_str()),
        // NOT NULL: a deletion logs one shown, with no name
        brick.is_some_and(|b| b.hidden),
        brick.map_or("", |b| b.name.as_str()),
        // NOT NULL: a deletion logs no look past its columns
        brick.map_or("", |b| b.style_more.as_str()),
        // NOT NULL: a deletion logs no definition
        brick.map_or("", |b| b.definition.as_str()),
    ])?;

    Ok(seq)
}

/// cards_from_frames
///
/// Args:    connection: in a transaction
/// Returns: how many frames became cards
/// Purpose: the cards of before, frames bound to a page (an inside), made cards of their own
///          (docs/specs/page-cards-tile.md, item 9): a white one takes its page's folder colour,
///          each keeps its size whatever its title, and none keeps a turn, a layout, a look or a
///          rich title, which a card has not. Each is
///          logged as any change, so its chunk is baked again. Run at every start: nothing to do
///          once done
pub fn cards_from_frames(connection: &Connection) -> Result<usize, DbError> {
    // `+id`: through the index of the insides, rather than every brick in the order of the ids
    let frames: Vec<(i64, i64)> = connection
        .prepare("SELECT id, inside FROM brick WHERE inside > 0 AND shape = ?1 ORDER BY +id")?
        .query_map([SHAPE_FRAME], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    for &(id, inside) in &frames {
        let before = place_of(connection, id)?;
        let colour: i64 = connection
            .query_row(
                "SELECT section.colour FROM page JOIN section ON section.id = page.section
                 WHERE page.region = ?1",
                [inside],
                |row| row.get(0),
            )
            .optional()?
            .unwrap_or(0);
        connection.execute(
            "UPDATE brick SET shape = ?2, fill = CASE WHEN fill = 0 THEN ?3 ELSE fill END,
               hand_sized = 1, angle = 0, layout = 0, look = 0, rich = 0 WHERE id = ?1",
            params![id, SHAPE_CARD, colour],
        )?;
        let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;
        log_change(connection, id, 0, Some(before), Some(&stored))?;
    }

    Ok(frames.len())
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
/// Args:    connection: in a transaction; id: a card's, or a frame's; title: its text; inside:
///          its page's region (0 to make it a plain frame)
/// Returns: the change's number
/// Purpose: a card retitled, or turned into a plain frame when its page is deleted (and back into
///          a card when the deletion is undone, docs/specs/page-cards-tile.md), logged as any
///          change, whether locked or not
pub fn set_card(
    connection: &Connection,
    id: i64,
    title: &str,
    inside: i64,
) -> Result<i64, DbError> {
    let before = place_of(connection, id)?;
    connection.execute(
        "UPDATE brick SET text = ?2, rich = 0, inside = ?3,
           shape = CASE WHEN ?3 > 0 THEN ?4 ELSE ?5 END WHERE id = ?1",
        params![id, title, inside, SHAPE_CARD, SHAPE_FRAME],
    )?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    log_change(connection, id, 0, Some(before), Some(&stored))
}

/// log_as_it_is
///
/// Args:    connection: in a transaction; id: a brick's, already changed but not moved
/// Returns: the change's number: the brick logged as it now is, so that its chunk is baked again
pub fn log_as_it_is(connection: &Connection, id: i64) -> Result<i64, DbError> {
    let place = place_of(connection, id)?;
    let stored = read_brick(connection, id)?.ok_or("A brick written came back as nothing.")?;

    log_change(connection, id, 0, Some(place), Some(&stored))
}
