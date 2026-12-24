// The prefabs (docs/specs/variables-and-prefabs.md, steps 3 and 4): a piece of a board with a name,
// placed as many times as wanted, each copy following its original. A copy is made of real bricks,
// read by the engine, the chunks, the preview and the agents as any other; what is added is the link
// of each of its bricks to the original's brick it follows (`prefab_part`), with the fields changed
// in the copy, which a change of the original leaves alone.
//
// A batch (changes.rs) watches what it touches: before it, the state of the copies' bricks it
// changes and the originals it touches; after it, the bricks it created as parts are linked, the
// fields a person changed in a copy marked, and every original it touched carried to its copies in
// the same transaction, their layout frames placed again as an agent's change places them
// (agents/layout.rs). A copy within an original carries on to that original's copies, five levels
// at most. Undo needs nothing of its own: the page's undo changes the original back, and the change
// is carried as the first one was. But for a deletion: an original deleted is kept aside with its
// prefab and its copies' links (`prefab_gone`), and an undo making its frame again (a brick made
// from the one deleted, `Parts::links`, as the page's undo and the agents' make it) makes it the
// prefab's original again. The links of Play are carried beside, as they are written
// (prefab_links.rs).

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use applied_contracts::brick::{SHAPE_FRAME, inside_at};
use applied_contracts::change::{BoardChange, BrickFields, BrickPatch, BrickRef, brick_rule};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::agents::Region;
use crate::agents::journal::{Recorder, brick_difference, brick_json};
use crate::agents::layout::relayout;
use crate::agents::tree::Touched;
use crate::changes::{
    BRICK_COLUMNS, MAX_FRAME_DEPTH, apply_changes, apply_changes_with, brick_of_row, create_brick,
    delete_brick_as, read_brick, refused, update_brick_as,
};
use crate::db::{DbError, next_value};
use crate::play::{EVENTS, Link, Links, link_json, put_link, read_links};
use crate::prefab_links::{
    carry_link, link_bit, link_changed, link_mask, links_to_variants, rename_in_links, take_links,
};

/// The most objects an original holds, itself included (docs/specs/variables-and-prefabs.md).
pub const MAX_OBJECTS: usize = 500;

/// The deepest prefabs lie one in another.
pub const MAX_LEVELS: usize = 5;

/// The most properties a prefab's variants are described by.
pub const MAX_PROPERTIES: usize = 3;

/// The fields a copy may change, one bit each in `prefab_part.changed`, by the names the page and
/// the agents read. "place" is a brick's place from its copy's corner, "size" its width and height;
/// a pair the inspector changes together is one field (a border and its width, a text and its rich
/// flag). A brick's lock, order, groups and frame are always its copy's own; so are the place and
/// the name of the copy itself. The last two are its links (play.rs), which are no values of the brick:
/// what compares and takes fields passes over them, prefab_links.rs carries them.
pub const FIELDS: [&str; 30] = [
    "place",
    "size",
    "fill",
    "color",
    "border",
    "strokeColor",
    "dashed",
    "text",
    "textSize",
    "align",
    "font",
    "lineHeight",
    "shape",
    "handSized",
    "points",
    "angle",
    "image",
    "inside",
    "layout",
    "look",
    "shadow",
    "sizing",
    "absolute",
    "clip",
    "styleMore",
    "hidden",
    "name",
    "pressLink",
    "hoverLink",
    "definition",
];

const PLACE: usize = 0;
const NAME: usize = 26;
pub(crate) const PRESS_LINK: usize = 27;
pub(crate) const HOVER_LINK: usize = 28;

/// Parts
///
/// Usage:  what a batch says of the bricks it creates, by their reference: `sources`, the original's
/// brick each brick of a copy follows; `links`, the brick whose links each takes (the one it was
/// copied from, or the one deleted that an undo makes again), else its original's; `arrows`, the arrow
/// each arrow was copied from, or made again from (docs/specs/formulas.md, step 4).
#[derive(Clone, Debug, Default)]
pub struct Parts {
    pub sources: HashMap<String, i64>,
    pub links: HashMap<String, i64>,
    pub arrows: HashMap<String, i64>,
}

// What a place or a size may differ by and still be the same, in board units
const SAME_PLACE: f64 = 0.01;

thread_local! {
    // While the prefabs carry a change: the bricks the batches they write touch, for the originals
    // holding them to be carried in turn, and no mark set by those writes
    static CARRYING: RefCell<Option<Vec<i64>>> = const { RefCell::new(None) };
}

// Held while the prefabs carry a change: dropped whatever the way out, so that no later batch on the thread passes for
// one of theirs, and is carried to no copy
struct Carrying;

impl Carrying {
    fn begin() -> Self {
        CARRYING.with(|carrying| *carrying.borrow_mut() = Some(Vec::new()));
        Self
    }

    // The bricks the batches touched
    fn end(self) -> Vec<i64> {
        CARRYING.with(|carrying| carrying.borrow_mut().take().unwrap_or_default())
    }
}

impl Drop for Carrying {
    fn drop(&mut self) {
        CARRYING.with(|carrying| *carrying.borrow_mut() = None);
    }
}

// ---------------------------------------------------------------------------------------------
// Fields

/// field_differs
///
/// Args:    a, b: two bricks; field: an index of FIELDS, not "place"
/// Returns: whether they differ in it
pub fn field_differs(a: &BrickFields, b: &BrickFields, field: usize) -> bool {
    match field {
        1 => (a.width - b.width).abs() > SAME_PLACE || (a.height - b.height).abs() > SAME_PLACE,
        2 => a.fill != b.fill,
        3 => a.color != b.color,
        4 => a.border != b.border || a.border_width != b.border_width,
        5 => a.stroke_color != b.stroke_color,
        6 => a.dashed != b.dashed || a.dotted != b.dotted,
        7 => a.text != b.text || a.rich.unwrap_or(false) != b.rich.unwrap_or(false),
        8 => a.text_size != b.text_size || a.text_px != b.text_px,
        9 => a.align != b.align,
        10 => a.font != b.font,
        11 => a.line_height != b.line_height,
        12 => a.shape != b.shape,
        13 => a.hand_sized != b.hand_sized,
        14 => a.points != b.points,
        15 => a.angle != b.angle,
        16 => a.image != b.image || a.image_fit != b.image_fit,
        17 => {
            a.inside.unwrap_or(0) != b.inside.unwrap_or(0)
                || a.inside_scale.unwrap_or(1.0) != b.inside_scale.unwrap_or(1.0)
        }
        18 => a.layout.unwrap_or(0) != b.layout.unwrap_or(0) || a.layout_more != b.layout_more,
        19 => a.look.unwrap_or(0) != b.look.unwrap_or(0),
        20 => a.shadow != b.shadow,
        21 => a.sizing != b.sizing,
        22 => a.absolute != b.absolute,
        23 => a.clip != b.clip,
        24 => a.style_more != b.style_more,
        25 => a.hidden != b.hidden,
        26 => a.name != b.name,
        29 => a.definition != b.definition,
        _ => false,
    }
}

// The field `field` of `from` written on `into`, "place" left out
fn take_field(into: &mut BrickFields, from: &BrickFields, field: usize) {
    match field {
        1 => {
            into.width = from.width;
            into.height = from.height;
        }
        2 => into.fill = from.fill,
        3 => into.color = from.color,
        4 => {
            into.border = from.border;
            into.border_width = from.border_width;
        }
        5 => into.stroke_color = from.stroke_color,
        6 => {
            into.dashed = from.dashed;
            into.dotted = from.dotted;
        }
        7 => {
            into.text = from.text.clone();
            into.rich = from.rich;
        }
        8 => {
            into.text_size = from.text_size;
            into.text_px = from.text_px;
        }
        9 => into.align = from.align,
        10 => into.font = from.font,
        11 => into.line_height = from.line_height,
        12 => into.shape = from.shape,
        13 => into.hand_sized = from.hand_sized,
        14 => into.points = from.points.clone(),
        15 => into.angle = from.angle,
        16 => {
            into.image = from.image.clone();
            into.image_fit = from.image_fit;
        }
        17 => {
            into.inside = from.inside;
            into.inside_scale = from.inside_scale;
        }
        18 => {
            into.layout = from.layout;
            into.layout_more = from.layout_more.clone();
        }
        19 => into.look = from.look,
        20 => into.shadow = from.shadow,
        21 => into.sizing = from.sizing,
        22 => into.absolute = from.absolute,
        23 => into.clip = from.clip,
        24 => into.style_more = from.style_more.clone(),
        25 => into.hidden = from.hidden,
        26 => into.name = from.name.clone(),
        29 => into.definition = from.definition.clone(),
        _ => {}
    }
}

// Whether a brick lies elsewhere from its copy's corner than its original's from the original's
fn place_differs(
    copy: &BrickFields,
    copy_root: &BrickFields,
    source: &BrickFields,
    source_root: &BrickFields,
) -> bool {
    let (a, b) = (copy.x - copy_root.x, copy.y - copy_root.y);
    let (c, d) = (source.x - source_root.x, source.y - source_root.y);

    (a - c).abs() > SAME_PLACE || (b - d).abs() > SAME_PLACE
}

/// mask_of
///
/// Args:    copy, copy_root: a brick of a copy and the copy's frame; source, source_root: the
///          original's brick it follows and the original's frame; is_root: whether it is the
///          copy's frame itself
/// Returns: the fields in which it differs from the original, one bit each (FIELDS): the copy's
///          place and name are its own, never marked
pub fn mask_of(
    copy: &BrickFields,
    copy_root: &BrickFields,
    source: &BrickFields,
    source_root: &BrickFields,
    is_root: bool,
) -> u64 {
    let mut mask = 0;

    for field in 1..FIELDS.len() {
        if is_root && field == NAME {
            continue;
        }

        if field_differs(copy, source, field) {
            mask |= 1 << field;
        }
    }

    if !is_root && place_differs(copy, copy_root, source, source_root) {
        mask |= 1 << PLACE;
    }

    mask
}

/// merged
///
/// Args:    copy: a brick of a copy as it is; source: the original's brick it follows; mask: the
///          fields changed in the copy; is_root: whether it is the copy's frame; copy_root,
///          source_root: the copy's frame and the original's; parent: its frame in the copy
/// Returns: the brick as its original makes it: the original's values, but for the fields changed
///          in the copy and those always its own (its lock, order, groups, and for the copy's frame
///          its place and name)
pub fn merged(
    copy: &BrickFields,
    source: &BrickFields,
    mask: u64,
    is_root: bool,
    copy_root: &BrickFields,
    source_root: &BrickFields,
    parent: BrickRef,
) -> BrickFields {
    let mut want = source.clone();

    if is_root {
        want.x = copy.x;
        want.y = copy.y;
        want.name = copy.name.clone();
        want.parent = copy.parent.clone();
    } else {
        want.x = copy_root.x + (source.x - source_root.x);
        want.y = copy_root.y + (source.y - source_root.y);
        want.parent = parent;
    }

    want.locked = copy.locked;
    want.order = copy.order;
    want.groups = copy.groups.clone();

    for field in 0..FIELDS.len() {
        if mask & (1 << field) == 0 {
            continue;
        }

        if field == PLACE {
            want.x = copy.x;
            want.y = copy.y;
        } else {
            take_field(&mut want, copy, field);
        }
    }

    want
}

/// changed_names
///
/// Args:    mask: fields, one bit each
/// Returns: their names (FIELDS)
pub fn changed_names(mask: u64) -> Vec<&'static str> {
    FIELDS
        .iter()
        .enumerate()
        .filter(|(i, _)| mask & (1 << i) != 0)
        .map(|(_, name)| *name)
        .collect()
}

// A patch giving a brick every one of its values
fn whole_patch(brick: &BrickFields) -> BrickPatch {
    BrickPatch {
        x: Some(brick.x),
        y: Some(brick.y),
        width: Some(brick.width),
        height: Some(brick.height),
        fill: Some(brick.fill),
        color: Some(brick.color),
        border: Some(brick.border),
        border_width: Some(brick.border_width),
        text_px: Some(brick.text_px),
        dashed: Some(brick.dashed),
        text: Some(brick.text.clone()),
        text_size: Some(brick.text_size),
        align: Some(brick.align),
        shape: Some(brick.shape),
        hand_sized: Some(brick.hand_sized),
        points: Some(brick.points.clone()),
        order: brick.order,
        groups: Some(brick.groups.clone()),
        angle: Some(brick.angle),
        locked: Some(brick.locked),
        image: Some(brick.image.clone()),
        inside: Some(brick.inside.unwrap_or(0)),
        inside_scale: Some(brick.inside_scale.unwrap_or(1.0)),
        layout: Some(brick.layout.unwrap_or(0)),
        look: Some(brick.look.unwrap_or(0)),
        rich: Some(brick.rich.unwrap_or(false)),
        font: Some(brick.font),
        line_height: Some(brick.line_height),
        shadow: Some(brick.shadow),
        sizing: Some(brick.sizing),
        image_fit: Some(brick.image_fit),
        dotted: Some(brick.dotted),
        stroke_color: Some(brick.stroke_color),
        parent: Some(brick.parent.clone()),
        absolute: Some(brick.absolute),
        clip: Some(brick.clip),
        layout_more: Some(brick.layout_more.clone()),
        style_more: Some(brick.style_more.clone()),
        definition: Some(brick.definition.clone()),
        hidden: Some(brick.hidden),
        name: Some(brick.name.clone()),
    }
}

// Two bricks the same to the eye and to the tables: the floats compared as stored
fn same_brick(a: &BrickFields, b: &BrickFields) -> bool {
    (a.x - b.x).abs() <= SAME_PLACE
        && (a.y - b.y).abs() <= SAME_PLACE
        && (1..FIELDS.len()).all(|field| !field_differs(a, b, field))
        && a.parent == b.parent
        && a.order == b.order
        && a.locked == b.locked
}

// ---------------------------------------------------------------------------------------------
// Reading

/// any_prefab
///
/// Args:    connection
/// Returns: whether the board has a prefab or a copy's brick: a board without either pays one
///          query a batch
pub fn any_prefab(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT EXISTS (SELECT 1 FROM prefab_original) OR EXISTS (SELECT 1 FROM prefab_part)",
        )?
        .query_row([], |row| row.get(0))?)
}

// A brick's frame, None for none or no brick
pub(crate) fn parent_of(connection: &Connection, id: i64) -> Result<Option<i64>, DbError> {
    Ok(connection
        .prepare_cached("SELECT parent FROM brick WHERE id = ?1")?
        .query_row([id], |row| row.get::<_, Option<i64>>(0))
        .optional()?
        .flatten())
}

// The prefab of an original's frame, None for any other brick
pub(crate) fn prefab_of_original(connection: &Connection, id: i64) -> Result<Option<i64>, DbError> {
    Ok(connection
        .prepare_cached("SELECT prefab FROM prefab_original WHERE brick = ?1")?
        .query_row([id], |row| row.get(0))
        .optional()?)
}

// A copy's brick: its copy's frame, the original's brick it follows and its changed fields
pub(crate) fn part_of(
    connection: &Connection,
    id: i64,
) -> Result<Option<(i64, i64, u64)>, DbError> {
    Ok(connection
        .prepare_cached("SELECT root, source, changed FROM prefab_part WHERE brick = ?1")?
        .query_row([id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get::<_, i64>(2)? as u64))
        })
        .optional()?)
}

/// originals_of
///
/// Args:    connection; id: a brick
/// Returns: the originals' frames holding it, itself included, the innermost first
pub fn originals_of(connection: &Connection, id: i64) -> Result<Vec<i64>, DbError> {
    let mut found = Vec::new();
    let mut at = Some(id);
    let mut steps = 0;

    while let Some(brick) = at {
        if prefab_of_original(connection, brick)?.is_some() {
            found.push(brick);
        }

        steps += 1;

        if steps > MAX_FRAME_DEPTH {
            break;
        }

        at = parent_of(connection, brick)?;
    }

    Ok(found)
}

/// tree_of
///
/// Args:    connection; root: a frame
/// Returns: it and what it holds at any depth, each before what it holds, siblings in their
///          order, with their values
pub fn tree_of(connection: &Connection, root: i64) -> Result<Vec<(i64, BrickFields)>, DbError> {
    let Some(fields) = read_brick(connection, root)? else {
        return Ok(Vec::new());
    };
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {BRICK_COLUMNS} FROM brick WHERE parent = ?1 ORDER BY ord, id"
    ))?;
    let mut out = vec![(root, fields)];
    let mut at = 0;

    while at < out.len() {
        let (id, _) = out[at];
        let children: Vec<(i64, BrickFields)> = statement
            .query_map([id], |row| Ok((row.get(0)?, brick_of_row(row, 1)?)))?
            .collect::<Result<_, _>>()?;
        // Each child right after its frame, so that a frame is always made before what it holds
        let place = at + 1;

        for (k, child) in children.into_iter().enumerate() {
            out.insert(place + k, child);
        }

        at += 1;

        if out.len() > MAX_OBJECTS * 4 {
            break;
        }
    }

    Ok(out)
}

// The bricks of a copy, by id, with their links: (brick, source, changed, values)
fn copy_parts(
    connection: &Connection,
    root: i64,
) -> Result<Vec<(i64, i64, u64, BrickFields)>, DbError> {
    let mut statement = connection.prepare_cached(&format!(
        "SELECT prefab_part.brick, prefab_part.source, prefab_part.changed, {BRICK_COLUMNS}
         FROM prefab_part JOIN brick ON brick.id = prefab_part.brick WHERE prefab_part.root = ?1"
    ))?;
    let parts = statement
        .query_map([root], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get::<_, i64>(2)? as u64,
                brick_of_row(row, 3)?,
            ))
        })?
        .collect::<Result<_, _>>()?;

    Ok(parts)
}

// The prefab's revision moved on: the pages read the prefabs again
pub(crate) fn moved_on(connection: &Connection) -> Result<(), DbError> {
    next_value(connection, "prefab_rev")?;
    Ok(())
}

/// prefab_rev
///
/// Args:    connection
/// Returns: the prefabs' revision, 0 for a board that never had one
pub fn prefab_rev(connection: &Connection) -> Result<i64, DbError> {
    Ok(connection
        .query_row(
            "SELECT value FROM meta WHERE key = 'prefab_rev'",
            [],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(0))
}

// ---------------------------------------------------------------------------------------------
// The batch's watch

/// Watch
///
/// Usage:  what a batch touches of the prefabs, read before it: the copies' bricks it changes as
/// they were, the originals it changes, and the originals' frames it deletes.
#[derive(Default)]
pub struct Watch {
    active: bool,
    carrying: bool,
    prior: HashMap<i64, BrickFields>,
    originals: BTreeSet<i64>,
    deleted_originals: Vec<i64>,
}

impl Watch {
    /// before
    ///
    /// Args:    connection: in the batch's transaction, before it writes; changes: the batch;
    ///          parts: the parts it creates
    /// Returns: the watch: nothing to do for a board without prefabs
    pub fn before(
        connection: &Connection,
        changes: &[BoardChange],
        parts: &Parts,
    ) -> Result<Self, DbError> {
        if CARRYING.with(|carrying| carrying.borrow().is_some()) {
            return Ok(Self {
                carrying: true,
                ..Self::default()
            });
        }

        if parts.sources.is_empty() && !any_prefab(connection)? {
            return Ok(Self::default());
        }

        let mut watch = Self {
            active: true,
            ..Self::default()
        };

        for change in changes {
            let (id, deleted) = match change {
                BoardChange::UpdateBrick { id, .. } => (*id as i64, false),
                BoardChange::DeleteBrick { id } => (*id as i64, true),
                _ => continue,
            };

            if let Some((root, _, _)) = part_of(connection, id)? {
                for brick in [id, root] {
                    if let std::collections::hash_map::Entry::Vacant(entry) =
                        watch.prior.entry(brick)
                        && let Some(fields) = read_brick(connection, brick)?
                    {
                        entry.insert(fields);
                    }
                }
            }

            watch.originals.extend(originals_of(connection, id)?);

            if deleted && prefab_of_original(connection, id)?.is_some() {
                watch.deleted_originals.push(id);
            }
        }

        Ok(watch)
    }

    /// after
    ///
    /// Args:    connection: in the batch's transaction, the batch written; changes: the batch;
    ///          created: the ids it created, by reference; parts: the parts among them
    /// Returns: the last change's number the prefabs wrote, None when they wrote none
    /// Purpose: the parts linked, the fields a person changed in a copy marked, a deleted original's
    ///          copies left as ordinary objects, and every original touched carried to its copies.
    ///          A prefab holding itself, more than MAX_LEVELS deep or of more than MAX_OBJECTS
    ///          objects refuses the batch
    pub fn after(
        self,
        connection: &Connection,
        changes: &[BoardChange],
        created: &[(String, i64)],
        parts: &Parts,
    ) -> Result<Option<i64>, DbError> {
        if self.carrying {
            CARRYING.with(|carrying| {
                if let Some(touched) = carrying.borrow_mut().as_mut() {
                    touched.extend(touched_ids(changes, created));
                }
            });
            return Ok(None);
        }

        if !self.active {
            return Ok(None);
        }

        let mut moved = false;
        let mut originals = self.originals;

        for change in changes {
            if let BoardChange::DeleteBrick { id } = change {
                let id = *id as i64;
                moved |= connection.execute(
                    "DELETE FROM prefab_part WHERE brick = ?1 OR root = ?1",
                    [id],
                )? > 0;
            }
        }

        for &original in &self.deleted_originals {
            keep_gone(connection, original)?;
            forget_original(connection, original)?;
            originals.remove(&original);
            moved = true;
        }

        // The parts made: linked, then given their copy's frame, then their marks
        let mut made: Vec<i64> = Vec::new();

        for (reference, id) in created {
            if let Some(&source) = parts.sources.get(reference)
                && source != *id
                && read_brick(connection, source)?.is_some()
            {
                connection.execute(
                    "INSERT OR REPLACE INTO prefab_part (brick, root, source, changed) VALUES (?1, 0, ?2, 0)",
                    params![id, source],
                )?;

                if !parts.links.contains_key(reference) {
                    take_links(connection, source, *id)?;
                }

                made.push(*id);
            }
        }

        for &id in &made {
            match root_of_new(connection, id)? {
                Some(root) => {
                    connection.execute(
                        "UPDATE prefab_part SET root = ?2 WHERE brick = ?1",
                        params![id, root],
                    )?;
                }
                None => {
                    connection.execute("DELETE FROM prefab_part WHERE brick = ?1", [id])?;
                }
            }
        }

        for &id in &made {
            mark_whole(connection, id)?;
            moved = true;
        }

        // The fields a person changed in a copy
        for change in changes {
            if let BoardChange::UpdateBrick { id, .. } = change {
                moved |= mark_changed(connection, *id as i64, &self.prior)?;
            }
        }

        for change in changes {
            if let BoardChange::UpdateBrick { id, .. } = change {
                originals.extend(originals_of(connection, *id as i64)?);
            }
        }

        for (_, id) in created {
            originals.extend(originals_of(connection, *id)?);
        }

        originals.retain(|&original| {
            prefab_of_original(connection, original)
                .ok()
                .flatten()
                .is_some()
        });

        for &original in &originals {
            check_original(connection, original)?;
        }

        let last = carry(connection, originals.iter().copied().collect())?;

        if moved || last.is_some() {
            moved_on(connection)?;
        }

        Ok(last)
    }
}

// The bricks a batch touched, by id
fn touched_ids(changes: &[BoardChange], created: &[(String, i64)]) -> Vec<i64> {
    let mut ids: Vec<i64> = created.iter().map(|(_, id)| *id).collect();

    for change in changes {
        match change {
            BoardChange::UpdateBrick { id, .. } | BoardChange::DeleteBrick { id } => {
                ids.push(*id as i64);
            }
            _ => {}
        }
    }

    ids
}

// A part just made: its copy's frame, the nearest brick holding it (itself included) that follows
// an original's frame; None when there is none, and it is no part
fn root_of_new(connection: &Connection, id: i64) -> Result<Option<i64>, DbError> {
    let mut at = Some(id);
    let mut steps = 0;

    while let Some(brick) = at {
        if let Some((_, source, _)) = part_of(connection, brick)?
            && prefab_of_original(connection, source)?.is_some()
        {
            return Ok(Some(brick));
        }

        steps += 1;

        if steps > MAX_FRAME_DEPTH {
            break;
        }

        at = parent_of(connection, brick)?;
    }

    Ok(None)
}

// A part's marks worked out whole: every field in which it differs from its original
fn mark_whole(connection: &Connection, id: i64) -> Result<(), DbError> {
    let Some((root, source, _)) = part_of(connection, id)? else {
        return Ok(());
    };
    let Some(root_source) = part_of(connection, root)?.map(|(_, source, _)| source) else {
        return Ok(());
    };
    let (Some(copy), Some(copy_root), Some(original), Some(original_root)) = (
        read_brick(connection, id)?,
        read_brick(connection, root)?,
        read_brick(connection, source)?,
        read_brick(connection, root_source)?,
    ) else {
        return Ok(());
    };
    let mask = mask_of(&copy, &copy_root, &original, &original_root, id == root)
        | link_mask(
            &read_links(connection, id)?,
            &read_links(connection, source)?,
        );
    connection.execute(
        "UPDATE prefab_part SET changed = ?2 WHERE brick = ?1",
        params![id, mask as i64],
    )?;

    Ok(())
}

// A part a batch changed: each field it changed is marked when it now differs from the original,
// unmarked when it is the original's again; whether a mark moved
fn mark_changed(
    connection: &Connection,
    id: i64,
    prior: &HashMap<i64, BrickFields>,
) -> Result<bool, DbError> {
    let Some((root, source, was)) = part_of(connection, id)? else {
        return Ok(false);
    };
    let Some(before) = prior.get(&id) else {
        return Ok(false);
    };
    let Some(root_source) = part_of(connection, root)?.map(|(_, source, _)| source) else {
        return Ok(false);
    };
    let (Some(now), Some(root_now), Some(original), Some(original_root)) = (
        read_brick(connection, id)?,
        read_brick(connection, root)?,
        read_brick(connection, source)?,
        read_brick(connection, root_source)?,
    ) else {
        return Ok(false);
    };
    let root_before = prior.get(&root).unwrap_or(&root_now);
    let is_root = id == root;
    let mut touched: u64 = 0;

    for field in 1..FIELDS.len() {
        if field_differs(before, &now, field) {
            touched |= 1 << field;
        }
    }

    if !is_root && place_differs(&now, &root_now, before, root_before) {
        touched |= 1 << PLACE;
    }

    if touched == 0 {
        return Ok(false);
    }

    let differs = mask_of(&now, &root_now, &original, &original_root, is_root);
    let mask = (was & !touched) | (differs & touched);

    if mask == was {
        return Ok(false);
    }

    connection.execute(
        "UPDATE prefab_part SET changed = ?2 WHERE brick = ?1",
        params![id, mask as i64],
    )?;

    Ok(true)
}

// An original deleted: its copies stay as they are, as ordinary objects; its prefab goes with its
// last original
// How many originals deleted are kept for an undo
const GONE_KEPT: i64 = 100;

// An original about to be deleted kept aside: its prefab as it is, its variant, and its copies'
// bricks' rows, for an undo making its frame again (bring_back_originals)
fn keep_gone(connection: &Connection, original: i64) -> Result<(), DbError> {
    let Some(prefab) = prefab_of_original(connection, original)? else {
        return Ok(());
    };
    let rows: Vec<[i64; 4]> = connection
        .prepare(
            "SELECT brick, root, source, changed FROM prefab_part WHERE root IN
             (SELECT brick FROM prefab_part WHERE source = ?1 AND brick = root)",
        )?
        .query_map([original], |row| {
            Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?])
        })?
        .collect::<Result<_, _>>()?;
    connection.execute(
        "INSERT OR REPLACE INTO prefab_gone (brick, prefab, name, grp, properties, variant, main, parts)
         SELECT ?1, prefab.id, prefab.name, prefab.grp, prefab.properties, prefab_original.variant,
                prefab.original = ?1, ?3
         FROM prefab JOIN prefab_original ON prefab_original.prefab = prefab.id
         WHERE prefab.id = ?2 AND prefab_original.brick = ?1",
        params![original, prefab, json!(rows).to_string()],
    )?;
    connection.execute(
        "DELETE FROM prefab_gone WHERE id <= (SELECT max(id) FROM prefab_gone) - ?1",
        [GONE_KEPT],
    )?;

    Ok(())
}

/// bring_back_originals
///
/// Args:    connection: in the batch's transaction, its bricks written; made: the bricks a batch made
///          from deleted ones (`Parts::links`), the new id by the deleted one's
/// Returns: once each deleted original among them is its prefab's original again under its new id
///          (the prefab made again under its own id when it went with it), and its copies follow it
///          again, their marks kept; whether any was
/// Purpose: an original's deletion undone, by the page or by the agents, gives back the prefab and
///          its copies, not a plain frame
pub fn bring_back_originals(
    connection: &Connection,
    made: &HashMap<i64, i64>,
) -> Result<bool, DbError> {
    let mut back = false;

    for (&from, &to) in made {
        let gone: Option<(i64, String, String, String, String, bool, String)> = connection
            .query_row(
                "SELECT prefab, name, grp, properties, variant, main, parts FROM prefab_gone
                 WHERE brick = ?1",
                [from],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                    ))
                },
            )
            .optional()?;
        let Some((prefab, name, group, properties, variant, main, parts)) = gone else {
            continue;
        };

        // Made again as a frame that is nothing else yet
        let frame = read_brick(connection, to)?.is_some_and(|brick| brick.shape == SHAPE_FRAME);

        if from == to
            || !frame
            || prefab_of_original(connection, to)?.is_some()
            || part_of(connection, to)?.is_some()
        {
            continue;
        }

        connection.execute("DELETE FROM prefab_gone WHERE brick = ?1", [from])?;
        connection.execute(
            "INSERT OR IGNORE INTO prefab (id, name, grp, original, properties)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![prefab, name, group, to, properties],
        )?;
        connection.execute(
            "INSERT INTO prefab_original (brick, prefab, variant) VALUES (?1, ?2, ?3)",
            params![to, prefab, variant],
        )?;

        if main {
            connection.execute(
                "UPDATE prefab SET original = ?2 WHERE id = ?1",
                params![prefab, to],
            )?;
        }

        // Its copies' bricks, by the ids they and the original's bricks have now
        let now = |id: i64| made.get(&id).copied().unwrap_or(id);
        let rows: Vec<[i64; 4]> = serde_json::from_str::<Vec<[i64; 4]>>(&parts)
            .unwrap_or_default()
            .into_iter()
            .map(|[brick, root, source, changed]| [now(brick), now(root), now(source), changed])
            .collect();
        link_again(connection, &rows)?;
        back = true;
    }

    if back {
        moved_on(connection)?;
    }

    Ok(back)
}

fn forget_original(connection: &Connection, original: i64) -> Result<(), DbError> {
    let Some(prefab) = prefab_of_original(connection, original)? else {
        return Ok(());
    };
    connection.execute(
        "DELETE FROM prefab_part WHERE root IN
         (SELECT brick FROM prefab_part WHERE source = ?1 AND brick = root)",
        [original],
    )?;
    connection.execute("DELETE FROM prefab_original WHERE brick = ?1", [original])?;
    let left: Option<i64> = connection.query_row(
        "SELECT min(brick) FROM prefab_original WHERE prefab = ?1",
        [prefab],
        |row| row.get(0),
    )?;

    match left {
        None => {
            connection.execute("DELETE FROM prefab WHERE id = ?1", [prefab])?;
        }
        Some(first) => {
            connection.execute(
                "UPDATE prefab SET original = ?2 WHERE id = ?1 AND original = ?3",
                params![prefab, first, original],
            )?;
        }
    }

    Ok(())
}

/// check_original
///
/// Args:    connection; original: an original's frame
/// Returns: a refusal when it holds more than MAX_OBJECTS objects, a copy of its own prefab at any
///          depth, or prefabs more than MAX_LEVELS deep
pub fn check_original(connection: &Connection, original: i64) -> Result<(), DbError> {
    let Some(prefab) = prefab_of_original(connection, original)? else {
        return Ok(());
    };
    let tree = tree_of(connection, original)?;

    if tree.len() > MAX_OBJECTS {
        return Err(refused(format!(
            "A prefab holds {MAX_OBJECTS} objects at most."
        )));
    }

    held_within(connection, prefab, original, 1, &mut HashSet::new())
}

// The prefabs whose copies lie in an original, at any depth: none is `prefab`, none deeper than
// MAX_LEVELS
fn held_within(
    connection: &Connection,
    prefab: i64,
    original: i64,
    depth: usize,
    seen: &mut HashSet<i64>,
) -> Result<(), DbError> {
    if depth > MAX_LEVELS {
        return Err(refused(format!(
            "Prefabs lie {MAX_LEVELS} levels one in another at most."
        )));
    }

    if !seen.insert(original) {
        return Ok(());
    }

    for (id, _) in tree_of(connection, original)?.into_iter().skip(1) {
        let Some((root, source, _)) = part_of(connection, id)? else {
            continue;
        };

        if root != id {
            continue;
        }

        let Some(held) = prefab_of_original(connection, source)? else {
            continue;
        };

        if held == prefab {
            return Err(refused("A prefab cannot hold a copy of itself.".into()));
        }

        held_within(connection, prefab, source, depth + 1, seen)?;
    }

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Carrying an original's change

/// carry
///
/// Args:    connection: in the batch's transaction; originals: the originals' frames changed
/// Returns: the last change's number written, None when nothing was
/// Purpose: every copy of each made again from its original, then their layout frames placed
///          again; the originals holding what that wrote carried in turn, MAX_LEVELS + 1 rounds at
///          most
pub fn carry(connection: &Connection, originals: Vec<i64>) -> Result<Option<i64>, DbError> {
    let mut round: BTreeSet<i64> = originals.into_iter().collect();
    let mut last: Option<i64> = None;
    let mut rounds = 0;

    while !round.is_empty() && rounds <= MAX_LEVELS {
        rounds += 1;
        let mut written: Vec<i64> = Vec::new();
        let mut roots: Vec<i64> = Vec::new();
        let mut trees: HashMap<i64, Vec<(i64, BrickFields)>> = HashMap::new();

        for &original in &round {
            let copies: Vec<i64> = connection
                .prepare_cached(
                    "SELECT brick FROM prefab_part WHERE source = ?1 AND brick = root ORDER BY brick",
                )?
                .query_map([original], |row| row.get(0))?
                .collect::<Result<_, _>>()?;

            if copies.is_empty() {
                continue;
            }

            let tree = match trees.entry(original) {
                std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
                std::collections::hash_map::Entry::Vacant(entry) => {
                    entry.insert(tree_of(connection, original)?)
                }
            };

            for root in copies {
                let (seq, wrote) = sync_copy(connection, root, tree)?;

                if let Some(seq) = seq {
                    last = Some(last.map_or(seq, |was: i64| was.max(seq)));
                }

                if !wrote.is_empty() {
                    roots.push(root);
                    written.extend(wrote);
                }
            }
        }

        if written.is_empty() {
            break;
        }

        // Their layout frames placed again, as an agent's change places them; what that writes
        // noted for the next round
        let touched_by_layout = lay_out(connection, &roots, &written)?;
        written.extend(touched_by_layout);

        if let Ok(seq) = connection.query_row(
            "SELECT value FROM meta WHERE key = 'change_seq'",
            [],
            |row| row.get::<_, i64>(0),
        ) && last.is_some()
        {
            last = Some(seq);
        }

        let mut next: BTreeSet<i64> = BTreeSet::new();

        for id in written {
            next.extend(originals_of(connection, id)?);
        }

        round = next;
    }

    Ok(last)
}

// The layout frames of the copies written placed again, page by page; the bricks that wrote
pub(crate) fn lay_out(
    connection: &Connection,
    roots: &[i64],
    written: &[i64],
) -> Result<Vec<i64>, DbError> {
    let mut by_region: BTreeMap<u32, (Vec<i64>, Vec<i64>)> = BTreeMap::new();

    for &id in written.iter().chain(roots) {
        let Some(brick) = read_brick(connection, id)? else {
            continue;
        };
        let entry = by_region.entry(inside_at(brick.x, brick.y)).or_default();

        if brick.shape == SHAPE_FRAME {
            entry.0.push(id);
        }

        entry.1.push(id);
    }

    let carrying = Carrying::begin();
    let mut result: Result<(), DbError> = Ok(());

    for (region, (frames, changed)) in by_region {
        let touched = Touched {
            frames,
            changed,
            ..Touched::default()
        };
        let laid = Recorder::start(connection).and_then(|mut recorder| {
            relayout(connection, &Region::of(region), &touched, &mut recorder)
                .map(|_| ())
                .map_err(|error| DbError::from(error.0))
        });

        if let Err(error) = laid {
            result = Err(error);
            break;
        }
    }

    let touched = carrying.end();
    result?;

    Ok(touched)
}

/// sync_copy
///
/// Args:    connection: in the batch's transaction; root: a copy's frame; tree: its original as
///          tree_of reads it
/// Returns: the last change's number written, and the bricks written
/// Purpose: the copy made again from its original: its bricks whose original's brick is gone
///          deleted, those it lacks made, their order among their siblings the original's, and
///          every value the original's but those changed in the copy
pub fn sync_copy(
    connection: &Connection,
    root: i64,
    tree: &[(i64, BrickFields)],
) -> Result<(Option<i64>, Vec<i64>), DbError> {
    let mut last: Option<i64> = None;
    let mut written: Vec<i64> = Vec::new();
    let Some((source_root_id, source_root)) = tree.first() else {
        return Ok((None, written));
    };
    let parts = copy_parts(connection, root)?;
    let in_tree: HashSet<i64> = tree.iter().map(|(id, _)| *id).collect();
    let mut by_source: HashMap<i64, (i64, u64)> = HashMap::new();
    let mut fields: HashMap<i64, BrickFields> = HashMap::new();

    for (brick, source, changed, values) in parts {
        // The root follows the original's frame; a brick whose original's brick left it goes
        let wanted = if brick == root {
            source == *source_root_id
        } else {
            in_tree.contains(&source) && source != *source_root_id
        };

        if !wanted || by_source.contains_key(&source) {
            last = Some(delete_brick_as(connection, brick as u64, false)?);
            connection.execute("DELETE FROM prefab_part WHERE brick = ?1", [brick])?;
            written.push(brick);
            continue;
        }

        by_source.insert(source, (brick, changed));
        fields.insert(brick, values);
    }

    let Some(copy_root) = fields.get(&root).cloned() else {
        return Ok((last, written));
    };

    // The bricks it lacks, each after its frame
    for (source, original) in tree.iter().skip(1) {
        if by_source.contains_key(source) {
            continue;
        }

        let parent = original
            .parent_id()
            .and_then(|parent| by_source.get(&(parent as i64)))
            .map_or(BrickRef::None, |(brick, _)| BrickRef::Id(*brick as u64));
        let mut brick = original.clone();
        brick.x = copy_root.x + (original.x - source_root.x);
        brick.y = copy_root.y + (original.y - source_root.y);
        brick.parent = parent;
        brick.order = None;
        brick.groups = Vec::new();
        let (id, seq) = create_brick(connection, &brick)?;
        last = Some(seq);
        connection.execute(
            "INSERT OR REPLACE INTO prefab_part (brick, root, source, changed) VALUES (?1, ?2, ?3, 0)",
            params![id, root, source],
        )?;
        take_links(connection, *source, id)?;
        crate::blocks::copied(*source, id);
        by_source.insert(*source, (id, 0));

        if let Some(made) = read_brick(connection, id)? {
            fields.insert(id, made);
        }

        written.push(id);
    }

    // The order among siblings: the copy's own orders, given out in the original's order
    let mut siblings: BTreeMap<i64, Vec<(u32, i64)>> = BTreeMap::new();

    for (source, original) in tree.iter().skip(1) {
        siblings
            .entry(original.parent_id().map_or(0, |parent| parent as i64))
            .or_default()
            .push((original.order.unwrap_or(0), *source));
    }

    let mut orders: HashMap<i64, Option<u32>> = HashMap::new();

    for (_, mut group) in siblings {
        group.sort_unstable();
        let mut held: Vec<Option<u32>> = group
            .iter()
            .filter_map(|(_, source)| by_source.get(source))
            .map(|(brick, _)| fields.get(brick).and_then(|values| values.order))
            .collect();
        held.sort_unstable();

        for ((_, source), order) in group.iter().zip(held) {
            if let Some((brick, _)) = by_source.get(source) {
                orders.insert(*brick, order);
            }
        }
    }

    // Every value the original's, but those changed in the copy
    for (source, original) in tree {
        let Some(&(brick, mask)) = by_source.get(source) else {
            continue;
        };
        let Some(now) = fields.get(&brick) else {
            continue;
        };
        let is_root = brick == root;
        let parent = original
            .parent_id()
            .and_then(|parent| by_source.get(&(parent as i64)))
            .map_or(BrickRef::None, |(brick, _)| BrickRef::Id(*brick as u64));
        let mut want = merged(
            now,
            original,
            mask,
            is_root,
            &copy_root,
            source_root,
            parent.clone(),
        );

        if let Some(order) = orders.get(&brick) {
            want.order = *order;
        }

        // A change of the copy that the original's new values make impossible gives way to them
        if brick_rule(&want, Some(now.shape)).is_some() {
            want = merged(now, original, 0, is_root, &copy_root, source_root, parent);
            want.order = orders.get(&brick).copied().flatten().or(now.order);

            if brick_rule(&want, Some(now.shape)).is_some() {
                continue;
            }
        }

        if same_brick(&want, now) {
            continue;
        }

        last = Some(update_brick_as(
            connection,
            brick as u64,
            &whole_patch(&want),
            false,
        )?);
        written.push(brick);
    }

    Ok((last, written))
}

// ---------------------------------------------------------------------------------------------
// Making, placing and changing prefabs

/// Made
///
/// Usage:  a prefab just made: its id and its original's frame.
pub struct Made {
    pub prefab: i64,
    pub original: i64,
}

/// make_prefab
///
/// Args:    connection: in a transaction the caller commits; bricks: the selection; name: the
///          prefab's, None for the frame's title or "Prefab n"; group: its group in Insert
/// Returns: the prefab and its original: the selection itself when it is one frame, else a frame
///          made around it, in the frame they share if they share one
pub fn make_prefab(
    connection: &Connection,
    bricks: &[i64],
    name: Option<&str>,
    group: &str,
) -> Result<Made, DbError> {
    let mut found: Vec<(i64, BrickFields)> = Vec::new();

    for &id in bricks {
        let Some(brick) = read_brick(connection, id)? else {
            return Err(refused(format!("No brick {id}.")));
        };

        if let Some((root, _, _)) = part_of(connection, id)?
            && root != id
        {
            return Err(refused(format!(
                "Brick {id} is within a copy of a prefab: detach it first."
            )));
        }

        found.push((id, brick));
    }

    let Some((first, first_fields)) = found.first().cloned() else {
        return Err(refused("Nothing to make a prefab of.".into()));
    };

    let frame = if found.len() == 1
        && first_fields.shape == SHAPE_FRAME
        && first_fields.inside.unwrap_or(0) == 0
    {
        first
    } else {
        wrap_in_frame(connection, &found, name.unwrap_or(""))?
    };

    if prefab_of_original(connection, frame)?.is_some() {
        return Err(refused(format!("Brick {frame} is already a prefab.")));
    }

    let title = read_brick(connection, frame)?
        .map(|brick| brick.text.trim().to_owned())
        .unwrap_or_default();
    let count: i64 = connection.query_row("SELECT count(*) FROM prefab", [], |row| row.get(0))?;
    let name = match name.map(str::trim).filter(|name| !name.is_empty()) {
        Some(name) => name.to_owned(),
        None if !title.is_empty() => title,
        None => format!("Prefab {}", count + 1),
    };
    let name: String = name.chars().take(100).collect();
    let group: String = group.trim().chars().take(100).collect();
    let prefab: i64 = connection.query_row(
        "INSERT INTO prefab (name, grp, original) VALUES (?1, ?2, ?3) RETURNING id",
        params![name, group, frame],
        |row| row.get(0),
    )?;
    connection.execute(
        "INSERT INTO prefab_original (brick, prefab) VALUES (?1, ?2)",
        params![frame, prefab],
    )?;
    check_original(connection, frame)?;
    moved_on(connection)?;

    Ok(Made {
        prefab,
        original: frame,
    })
}

// A frame made around bricks, in the frame they all share if they share one, the bricks put in it
fn wrap_in_frame(
    connection: &Connection,
    bricks: &[(i64, BrickFields)],
    title: &str,
) -> Result<i64, DbError> {
    let left = bricks.iter().map(|(_, b)| b.x).fold(f64::MAX, f64::min);
    let top = bricks.iter().map(|(_, b)| b.y).fold(f64::MAX, f64::min);
    let right = bricks
        .iter()
        .map(|(_, b)| b.x + b.width)
        .fold(f64::MIN, f64::max);
    let bottom = bricks
        .iter()
        .map(|(_, b)| b.y + b.height)
        .fold(f64::MIN, f64::max);
    let shared = bricks
        .first()
        .map(|(_, b)| b.parent.clone())
        .filter(|parent| bricks.iter().all(|(_, b)| b.parent == *parent))
        .unwrap_or(BrickRef::None);
    let order = bricks.iter().filter_map(|(_, b)| b.order).min();
    let frame = BrickFields {
        x: left,
        y: top,
        width: (right - left).max(40.0),
        height: (bottom - top).max(40.0),
        fill: 0,
        color: 0,
        border: 0,
        border_width: 0,
        text_px: 0,
        dashed: false,
        text: title.chars().take(100).collect(),
        text_size: 1,
        align: 0,
        shape: SHAPE_FRAME,
        hand_sized: true,
        points: Vec::new(),
        order: order.map(|order| order.saturating_sub(1)),
        groups: Vec::new(),
        angle: 0.0,
        locked: false,
        image: String::new(),
        inside: None,
        inside_scale: None,
        layout: None,
        look: None,
        rich: None,
        font: 0,
        line_height: 0,
        shadow: 0,
        sizing: 0,
        image_fit: 0,
        dotted: false,
        stroke_color: None,
        parent: shared,
        absolute: false,
        clip: false,
        layout_more: String::new(),
        style_more: String::new(),
        definition: String::new(),
        hidden: false,
        name: String::new(),
    };
    let mut changes = vec![BoardChange::CreateBrick {
        reference: "frame".into(),
        brick: frame,
    }];

    for (id, _) in bricks {
        changes.push(BoardChange::UpdateBrick {
            id: *id as u64,
            fields: BrickPatch {
                parent: Some(BrickRef::Ref("frame".into())),
                ..BrickPatch::default()
            },
        });
    }

    let saved = apply_changes(connection, &changes)?;

    saved
        .ids
        .first()
        .map(|(_, id)| *id)
        .ok_or_else(|| "The prefab's frame was not made.".into())
}

/// unmake_prefab
///
/// Args:    connection; prefab: a prefab's id
/// Returns: once it is no prefab: its originals and copies left as ordinary objects
pub fn unmake_prefab(connection: &Connection, prefab: i64) -> Result<(), DbError> {
    let originals: Vec<i64> = connection
        .prepare("SELECT brick FROM prefab_original WHERE prefab = ?1")?
        .query_map([prefab], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    for original in originals {
        forget_original(connection, original)?;
    }

    connection.execute("DELETE FROM prefab WHERE id = ?1", [prefab])?;
    // Unmade: none of its originals deleted is ever its original again
    connection.execute("DELETE FROM prefab_gone WHERE prefab = ?1", [prefab])?;
    moved_on(connection)
}

/// original_for
///
/// Args:    connection; prefab: its id; variant: the values asked, by property name, None for its
///          first original
/// Returns: the original's frame that best has them: every value said, else the most of them
pub fn original_for(
    connection: &Connection,
    prefab: i64,
    variant: Option<&Map<String, Value>>,
) -> Result<Option<i64>, DbError> {
    let Some((first, properties)) = connection
        .query_row(
            "SELECT original, properties FROM prefab WHERE id = ?1",
            [prefab],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?
    else {
        return Ok(None);
    };
    let Some(variant) = variant.filter(|variant| !variant.is_empty()) else {
        return Ok(Some(first));
    };
    let properties: Vec<String> = serde_json::from_str(&properties).unwrap_or_default();
    let mut best = (0, first);

    for (brick, values) in variants_of(connection, prefab)? {
        let score = properties
            .iter()
            .zip(&values)
            .filter(|(property, value)| {
                variant
                    .get(property.as_str())
                    .and_then(Value::as_str)
                    .is_some_and(|wanted| wanted.eq_ignore_ascii_case(value))
            })
            .count();

        if score > best.0 {
            best = (score, brick);
        }
    }

    Ok(Some(best.1))
}

/// variants_of
///
/// Args:    connection; prefab: its id
/// Returns: its originals' frames and their values, in the order they were made
pub fn variants_of(
    connection: &Connection,
    prefab: i64,
) -> Result<Vec<(i64, Vec<String>)>, DbError> {
    let rows: Vec<(i64, String)> = connection
        .prepare_cached(
            "SELECT brick, variant FROM prefab_original WHERE prefab = ?1 ORDER BY brick",
        )?
        .query_map([prefab], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    Ok(rows
        .into_iter()
        .map(|(brick, values)| (brick, serde_json::from_str(&values).unwrap_or_default()))
        .collect())
}

/// place_copy
///
/// Args:    connection: in a transaction; original: an original's frame; x, y: the copy's corner;
///          parent: the frame it goes in, if any; texts, hidden: by the name of a brick of the
///          original (its name, or a frame's title, or its text), its text and whether it is hidden
///          in the copy
/// Returns: the copy's frame: the original's bricks made again there, each linked to its own
pub fn place_copy(
    connection: &Connection,
    original: i64,
    x: f64,
    y: f64,
    parent: Option<i64>,
    texts: &Map<String, Value>,
    hidden: &Map<String, Value>,
) -> Result<i64, DbError> {
    let tree = tree_of(connection, original)?;
    let Some((_, root)) = tree.first() else {
        return Err(refused(format!("No original {original}.")));
    };
    let (dx, dy) = (x - root.x, y - root.y);
    let mut changes = Vec::new();
    let mut parts: HashMap<String, i64> = HashMap::new();
    let refs: HashMap<i64, String> = tree.iter().map(|(id, _)| (*id, format!("p{id}"))).collect();

    for (k, (id, brick)) in tree.iter().enumerate() {
        let mut copy = brick.clone();
        copy.x += dx;
        copy.y += dy;
        copy.order = None;
        copy.groups = Vec::new();
        copy.locked = false;
        copy.parent = if k == 0 {
            parent.map_or(BrickRef::None, |parent| BrickRef::Id(parent as u64))
        } else {
            brick
                .parent_id()
                .and_then(|parent| refs.get(&(parent as i64)))
                .map_or(BrickRef::None, |reference| BrickRef::Ref(reference.clone()))
        };
        let key = key_name(brick);

        if !key.is_empty() {
            if let Some(text) = texts.get(&key).and_then(Value::as_str) {
                copy.text = text.chars().take(5000).collect();
                copy.rich = None;
            }

            if let Some(hide) = hidden.get(&key).and_then(Value::as_bool) {
                copy.hidden = hide;
            }
        }

        changes.push(BoardChange::CreateBrick {
            reference: refs[id].clone(),
            brick: copy,
        });
        parts.insert(refs[id].clone(), *id);
    }

    let parts = Parts {
        sources: parts,
        ..Parts::default()
    };
    let saved = apply_changes_with(connection, &changes, &parts)?;

    saved
        .ids
        .iter()
        .find(|(reference, _)| *reference == refs[&original])
        .map(|(_, id)| *id)
        .ok_or_else(|| "The copy was not made.".into())
}

/// key_name
///
/// Args:    brick: a brick of an original
/// Returns: the name a copy's agent or variant finds it by: its name, else its text (a frame's
///          title), empty for none
pub fn key_name(brick: &BrickFields) -> String {
    if !brick.name.trim().is_empty() {
        brick.name.trim().to_owned()
    } else if brick.points.is_empty() && brick.image.is_empty() {
        brick.text.trim().chars().take(60).collect()
    } else {
        String::new()
    }
}

// What finds a brick again in another variant: its name, else its place among its frame's
// bricks of its shape, from the copy's frame down
fn variant_keys(tree: &[(i64, BrickFields)]) -> HashMap<i64, String> {
    let mut keys: HashMap<i64, String> = HashMap::new();
    let mut counts: HashMap<(i64, u8), usize> = HashMap::new();

    for (k, (id, brick)) in tree.iter().enumerate() {
        if k == 0 {
            keys.insert(*id, "/".into());
            continue;
        }

        let parent = brick.parent_id().map_or(0, |parent| parent as i64);
        let path = keys.get(&parent).cloned().unwrap_or_default();
        let count = counts.entry((parent, brick.shape)).or_default();
        let place = format!("{path}/{}#{}", brick.shape, count);
        *count += 1;
        let key = if brick.name.trim().is_empty() {
            place
        } else {
            format!("name:{}", brick.name.trim())
        };
        keys.insert(*id, key);
    }

    keys
}

/// switch_variant
///
/// Args:    connection: in a transaction; root: a copy's frame; original: the variant's original
/// Returns: once the copy follows that original: each of its bricks follows the one found in
///          the same place, or of the same name, keeping its changes; the others made or deleted
pub fn switch_variant(connection: &Connection, root: i64, original: i64) -> Result<(), DbError> {
    let Some((_, from_root, _)) = part_of(connection, root)? else {
        return Err(refused(format!("Brick {root} is no copy of a prefab.")));
    };

    if from_root == original {
        return Ok(());
    }

    let (Some(from_prefab), Some(to_prefab)) = (
        prefab_of_original(connection, from_root)?,
        prefab_of_original(connection, original)?,
    ) else {
        return Err(refused("No such variant.".into()));
    };

    if from_prefab != to_prefab {
        return Err(refused("That original is of another prefab.".into()));
    }

    let _copies = crate::blocks::Copies;
    let from = template_of(connection, from_root)?;
    let to = template_of(connection, original)?;
    let written = retarget(connection, root, &from, &to)?;
    lay_out(connection, &[root], &written)?;

    // The links it changed in a copy within an original are that original's copies' too
    for (brick, _, _, _) in copy_parts(connection, root)? {
        for event in 0..EVENTS.len() {
            carry_link(connection, brick, event)?;
        }
    }

    let mut originals: BTreeSet<i64> = BTreeSet::new();

    for id in written {
        originals.extend(originals_of(connection, id)?);
    }

    carry(connection, originals.into_iter().collect())?;
    crate::blocks::after_copies(connection)?;
    moved_on(connection)
}

/// Template
///
/// Usage:  an original as a copy is switched from it or to it: its prefab, its bricks (tree_of), what
/// finds each again in another variant, and their links.
pub(crate) struct Template {
    pub original: i64,
    pub prefab: i64,
    pub tree: Vec<(i64, BrickFields)>,
    pub keys: HashMap<i64, String>,
    pub links: HashMap<i64, Links>,
}

/// template_of
///
/// Args:    connection; original: an original's frame
/// Returns: it, as it now is
pub(crate) fn template_of(connection: &Connection, original: i64) -> Result<Template, DbError> {
    let Some(prefab) = prefab_of_original(connection, original)? else {
        return Err(refused(format!(
            "Brick {original} is no prefab's original."
        )));
    };
    let tree = tree_of(connection, original)?;
    let mut links = HashMap::new();

    for (id, _) in &tree {
        links.insert(*id, read_links(connection, *id)?);
    }

    Ok(Template {
        original,
        prefab,
        keys: variant_keys(&tree),
        tree,
        links,
    })
}

/// retarget
///
/// Args:    connection: in a transaction; root: a copy's frame; from: the original it follows; to: the
///          one it follows from now on, of the same prefab
/// Returns: the bricks written, its layouts not placed again yet (lay_out) and nothing carried: each of
///          its bricks follows the one found in the same place, or of the same name, keeping its
///          changes, its links among them; the others made or deleted
pub(crate) fn retarget(
    connection: &Connection,
    root: i64,
    from: &Template,
    to: &Template,
) -> Result<Vec<i64>, DbError> {
    let new: HashMap<&String, i64> = to.keys.iter().map(|(id, key)| (key, *id)).collect();

    for (brick, source, _, _) in copy_parts(connection, root)? {
        let target = if brick == root {
            Some(to.original)
        } else {
            from.keys.get(&source).and_then(|key| new.get(key)).copied()
        };
        // One with no such brick is left to sync_copy, which deletes it: its source is in no tree of
        // the new original
        connection.execute(
            "UPDATE prefab_part SET source = ?2 WHERE brick = ?1",
            params![brick, target.unwrap_or(-1)],
        )?;
    }

    let (_, written) = sync_copy(connection, root, &to.tree)?;
    let none: Links = [None, None];

    for (brick, source, changed, _) in copy_parts(connection, root)? {
        let wanted = to.links.get(&source).unwrap_or(&none);
        let now = read_links(connection, brick)?;

        for (event, link) in wanted.iter().enumerate() {
            if changed & link_bit(event) == 0 && now[event] != *link {
                put_link(connection, brick, event as i64, link.as_ref())?;
            }
        }
    }

    Ok(written)
}

/// add_variant
///
/// Args:    connection: in a transaction; original: an original's frame
/// Returns: the new variant's original: the original made again beside it, in the frame holding
///          the prefab's variants (made around the first one the first time), with values of its own
pub fn add_variant(connection: &Connection, original: i64) -> Result<i64, DbError> {
    let Some(prefab) = prefab_of_original(connection, original)? else {
        return Err(refused(format!(
            "Brick {original} is no prefab's original."
        )));
    };
    let mut properties: Vec<String> = serde_json::from_str(&connection.query_row(
        "SELECT properties FROM prefab WHERE id = ?1",
        [prefab],
        |row| row.get::<_, String>(0),
    )?)
    .unwrap_or_default();
    let variants = variants_of(connection, prefab)?;

    if properties.is_empty() {
        properties.push("Property 1".into());
        connection.execute(
            "UPDATE prefab SET properties = ?2 WHERE id = ?1",
            params![prefab, json!(properties).to_string()],
        )?;

        for (k, (brick, _)) in variants.iter().enumerate() {
            let value = if k == 0 {
                "Default".to_owned()
            } else {
                format!("Variant {}", k + 1)
            };
            connection.execute(
                "UPDATE prefab_original SET variant = ?2 WHERE brick = ?1",
                params![brick, json!([value]).to_string()],
            )?;
        }
    }

    let tree = tree_of(connection, original)?;
    let Some((_, root)) = tree.first().cloned() else {
        return Err(refused(format!("No original {original}.")));
    };

    // The frame holding the variants: the one the originals share, made the first time
    let set = match root.parent_id() {
        Some(parent) if variants.len() > 1 => parent as i64,
        _ => {
            let frame = wrap_in_frame(connection, &[(original, root.clone())], "")?;
            pad_frame(connection, frame, 40.0)?;
            frame
        }
    };
    let rightmost = variants
        .iter()
        .filter_map(|(brick, _)| read_brick(connection, *brick).ok().flatten())
        .map(|brick| brick.x + brick.width)
        .fold(root.x + root.width, f64::max);
    let root = read_brick(connection, original)?.unwrap_or(root);
    let (dx, dy) = (rightmost + 40.0 - root.x, 0.0);
    let refs: HashMap<i64, String> = tree.iter().map(|(id, _)| (*id, format!("v{id}"))).collect();
    let mut changes = Vec::new();

    for (k, (id, brick)) in tree.iter().enumerate() {
        let mut copy = brick.clone();
        copy.x = brick.x + dx;
        copy.y = brick.y + dy;
        copy.order = None;
        copy.groups = Vec::new();
        copy.parent = if k == 0 {
            BrickRef::Id(set as u64)
        } else {
            brick
                .parent_id()
                .and_then(|parent| refs.get(&(parent as i64)))
                .map_or(BrickRef::None, |reference| BrickRef::Ref(reference.clone()))
        };
        changes.push(BoardChange::CreateBrick {
            reference: refs[id].clone(),
            brick: copy,
        });
    }

    // The bricks of copies within the original are copies in the new variant too
    let mut parts: HashMap<String, i64> = HashMap::new();

    for (id, _) in &tree {
        if let Some((_, source, _)) = part_of(connection, *id)? {
            parts.insert(refs[id].clone(), source);
        }
    }

    let parts = Parts {
        sources: parts,
        // Its links are the original's, each brick's
        links: refs.iter().map(|(id, name)| (name.clone(), *id)).collect(),
        ..Parts::default()
    };
    let saved = apply_changes_with(connection, &changes, &parts)?;
    let made = saved
        .ids
        .iter()
        .find(|(reference, _)| *reference == refs[&original])
        .map(|(_, id)| *id)
        .ok_or("The variant was not made.")?;
    let values: Vec<String> = properties
        .iter()
        .enumerate()
        .map(|(k, _)| {
            if k == 0 {
                format!("Variant {}", variants.len() + 1)
            } else {
                "Default".into()
            }
        })
        .collect();
    connection.execute(
        "INSERT INTO prefab_original (brick, prefab, variant) VALUES (?1, ?2, ?3)",
        params![made, prefab, json!(values).to_string()],
    )?;
    fit_frame(connection, set, 40.0)?;
    moved_on(connection)?;

    Ok(made)
}

// A frame grown by `pad` on every side, what it holds staying where it is
fn pad_frame(connection: &Connection, frame: i64, pad: f64) -> Result<(), DbError> {
    let Some(brick) = read_brick(connection, frame)? else {
        return Ok(());
    };
    update_brick_as(
        connection,
        frame as u64,
        &BrickPatch {
            x: Some(brick.x - pad),
            y: Some(brick.y - pad),
            width: Some(brick.width + 2.0 * pad),
            height: Some(brick.height + 2.0 * pad),
            ..BrickPatch::default()
        },
        false,
    )?;

    Ok(())
}

// A frame grown to hold its children with `pad` around them
fn fit_frame(connection: &Connection, frame: i64, pad: f64) -> Result<(), DbError> {
    let tree = tree_of(connection, frame)?;
    let Some((_, brick)) = tree.first() else {
        return Ok(());
    };
    let children: Vec<&BrickFields> = tree
        .iter()
        .skip(1)
        .filter(|(_, child)| child.parent_id() == Some(frame as u64))
        .map(|(_, child)| child)
        .collect();

    if children.is_empty() {
        return Ok(());
    }

    let right = children
        .iter()
        .map(|child| child.x + child.width)
        .fold(brick.x, f64::max);
    let bottom = children
        .iter()
        .map(|child| child.y + child.height)
        .fold(brick.y, f64::max);
    update_brick_as(
        connection,
        frame as u64,
        &BrickPatch {
            width: Some((right + pad - brick.x).min(2047.0)),
            height: Some((bottom + pad - brick.y).min(2047.0)),
            ..BrickPatch::default()
        },
        false,
    )?;

    Ok(())
}

/// set_properties
///
/// Args:    connection; prefab: its id; properties: one to MAX_PROPERTIES names; values: by
///          original's frame, one value a property
/// Returns: once they are the prefab's; a refusal for a count out of bounds, an empty name or
///          two originals with the same values
pub fn set_properties(
    connection: &Connection,
    prefab: i64,
    properties: &[String],
    values: &BTreeMap<i64, Vec<String>>,
) -> Result<(), DbError> {
    if properties.is_empty() || properties.len() > MAX_PROPERTIES {
        return Err(refused(format!(
            "A prefab's variants have 1 to {MAX_PROPERTIES} properties."
        )));
    }

    if properties.iter().any(|name| name.trim().is_empty()) {
        return Err(refused("A property has a name.".into()));
    }

    // The links that change its variants name them: renamed with them
    let before: Vec<String> = serde_json::from_str(&connection.query_row(
        "SELECT properties FROM prefab WHERE id = ?1",
        [prefab],
        |row| row.get::<_, String>(0),
    )?)
    .unwrap_or_default();
    let links = links_to_variants(connection, prefab)?;
    let mut seen: HashSet<Vec<String>> = HashSet::new();

    for (brick, old) in variants_of(connection, prefab)? {
        let mut now = values.get(&brick).cloned().unwrap_or(old);
        now.resize(properties.len(), "Default".into());

        if !seen.insert(now.iter().map(|v| v.trim().to_lowercase()).collect()) {
            return Err(refused("Two variants have the same values.".into()));
        }

        connection.execute(
            "UPDATE prefab_original SET variant = ?2 WHERE brick = ?1",
            params![brick, json!(now).to_string()],
        )?;
    }

    connection.execute(
        "UPDATE prefab SET properties = ?2 WHERE id = ?1",
        params![prefab, json!(properties).to_string()],
    )?;
    rename_in_links(connection, prefab, &before, links)?;
    moved_on(connection)
}

/// rename_prefab
///
/// Args:    connection; prefab; name, group: None to keep them
/// Returns: once they are its own
pub fn rename_prefab(
    connection: &Connection,
    prefab: i64,
    name: Option<&str>,
    group: Option<&str>,
) -> Result<(), DbError> {
    if let Some(name) = name {
        let name = name.trim();

        if name.is_empty() || name.chars().count() > 100 {
            return Err(refused("A prefab's name has 1 to 100 characters.".into()));
        }

        connection.execute(
            "UPDATE prefab SET name = ?2 WHERE id = ?1",
            params![prefab, name],
        )?;
    }

    if let Some(group) = group {
        let group: String = group.trim().chars().take(100).collect();
        connection.execute(
            "UPDATE prefab SET grp = ?2 WHERE id = ?1",
            params![prefab, group],
        )?;
    }

    moved_on(connection)
}

/// copy_root_of
///
/// Args:    connection; id: a brick
/// Returns: the copy's frame it is in, None for a brick of no copy
pub fn copy_root_of(connection: &Connection, id: i64) -> Result<Option<i64>, DbError> {
    Ok(part_of(connection, id)?.map(|(root, _, _)| root))
}

/// detach
///
/// Args:    connection; root: a copy's frame
/// Returns: its links as they were (brick, root, source, changed), the copy now ordinary objects
pub fn detach(connection: &Connection, root: i64) -> Result<Vec<[i64; 4]>, DbError> {
    let rows: Vec<[i64; 4]> = connection
        .prepare("SELECT brick, root, source, changed FROM prefab_part WHERE root = ?1")?
        .query_map([root], |row| {
            Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?])
        })?
        .collect::<Result<_, _>>()?;
    connection.execute("DELETE FROM prefab_part WHERE root = ?1", [root])?;
    moved_on(connection)?;

    Ok(rows)
}

/// relink
///
/// Args:    connection; rows: links as detach gave them
/// Returns: once they are set again, those whose bricks are still there
pub fn relink(connection: &Connection, rows: &[[i64; 4]]) -> Result<(), DbError> {
    for [brick, root, source, changed] in rows {
        if read_brick(connection, *brick)?.is_some() && read_brick(connection, *source)?.is_some() {
            connection.execute(
                "INSERT OR REPLACE INTO prefab_part (brick, root, source, changed) VALUES (?1, ?2, ?3, ?4)",
                params![brick, root, source, changed],
            )?;
        }
    }

    moved_on(connection)
}

/// part_rows
///
/// Args:    connection; id: a brick
/// Returns: what its deletion unlinks, as (brick, root, source, changed): its own row when a copy
///          holds it, the whole copy's when it is the copy's frame
pub fn part_rows(connection: &Connection, id: i64) -> Result<Vec<[i64; 4]>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT brick, root, source, changed FROM prefab_part WHERE brick = ?1 OR root = ?1",
        )?
        .query_map([id], |row| {
            Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?])
        })?
        .collect::<Result<_, _>>()?)
}

/// link_again
///
/// Args:    connection: in a transaction; rows: the copies' bricks a deletion unlinked, by their ids
///          now that it is undone (part_rows)
/// Returns: once they are linked again with their marks, and given what their originals changed
///          meanwhile; a copy whose original is gone is left as ordinary objects, as is a brick
///          whose original's brick is gone or has another in the copy
pub fn link_again(connection: &Connection, rows: &[[i64; 4]]) -> Result<(), DbError> {
    let _copies = crate::blocks::Copies;
    let mut originals: BTreeSet<i64> = BTreeSet::new();
    // The copies' frames first: the rest of a copy is nothing without it
    let (frames, held): (Vec<[i64; 4]>, Vec<[i64; 4]>) =
        rows.iter().partition(|[brick, root, _, _]| brick == root);

    for [brick, root, source, changed] in frames.into_iter().chain(held) {
        let follows = if brick == root {
            prefab_of_original(connection, source)?.is_some()
        } else {
            let taken: bool = connection
                .prepare_cached(
                    "SELECT EXISTS (SELECT 1 FROM prefab_part WHERE root = ?1 AND source = ?2)",
                )?
                .query_row([root, source], |row| row.get(0))?;

            !taken && part_of(connection, root)?.is_some()
        };

        if !follows
            || part_of(connection, brick)?.is_some()
            || read_brick(connection, brick)?.is_none()
            || read_brick(connection, source)?.is_none()
        {
            continue;
        }

        connection.execute(
            "INSERT INTO prefab_part (brick, root, source, changed) VALUES (?1, ?2, ?3, ?4)",
            params![brick, root, source, changed],
        )?;

        if brick == root {
            originals.insert(source);
        }

        for original in originals_of(connection, brick)? {
            check_original(connection, original)?;
            originals.insert(original);
        }
    }

    if originals.is_empty() {
        return Ok(());
    }

    // Their links of Play as their values: the original's now, but those of their own
    for [_, _, source, _] in rows {
        for event in 0..EVENTS.len() {
            carry_link(connection, *source, event)?;
        }
    }

    carry(connection, originals.into_iter().collect())?;
    crate::blocks::after_copies(connection)?;
    moved_on(connection)
}

/// Pushed
///
/// Usage:  what giving a copy's changes to its original did: the original's bricks as they were
/// (an update each, the page's format), their links as they were (`{ brick, event, link }`) and the
/// copy's marks as they were.
pub struct Pushed {
    pub undo: Vec<Value>,
    pub links: Vec<Value>,
    pub marks: Vec<[i64; 2]>,
}

/// push_to_original
///
/// Args:    connection: in a transaction; root: a copy's frame
/// Returns: what puts it back: the original given the copy's changes, carried to its other copies,
///          the copy following it again
pub fn push_to_original(connection: &Connection, root: i64) -> Result<Pushed, DbError> {
    let Some((_, root_source, _)) = part_of(connection, root)? else {
        return Err(refused(format!("Brick {root} is no copy of a prefab.")));
    };
    let (Some(copy_root), Some(source_root)) = (
        read_brick(connection, root)?,
        read_brick(connection, root_source)?,
    ) else {
        return Err(refused("The copy's original is gone.".into()));
    };
    let mut changes = Vec::new();
    let mut undo = Vec::new();
    let mut marks = Vec::new();
    let mut given_links: Vec<(i64, usize, Option<Link>)> = Vec::new();
    let mut links = Vec::new();

    for (brick, source, mask, copy) in copy_parts(connection, root)? {
        if mask == 0 {
            continue;
        }

        let Some(original) = read_brick(connection, source)? else {
            continue;
        };
        let mut given = original.clone();

        for field in 0..FIELDS.len() {
            if mask & (1 << field) == 0 {
                continue;
            }

            if field == PLACE {
                given.x = source_root.x + (copy.x - copy_root.x);
                given.y = source_root.y + (copy.y - copy_root.y);
            } else {
                take_field(&mut given, &copy, field);
            }
        }

        marks.push([brick, mask as i64]);

        for (event, name) in EVENTS.iter().enumerate() {
            if mask & link_bit(event) != 0 {
                let was = read_links(connection, source)?[event].take();
                links.push(json!({
                    "brick": source,
                    "event": name,
                    "link": was.as_ref().map(link_json),
                }));
                given_links.push((source, event, read_links(connection, brick)?[event].take()));
            }
        }

        let back = brick_difference(&given, &original);

        if back.is_empty() {
            continue;
        }

        undo.push(json!({ "op": "update", "id": source, "fields": back }));
        changes.push(BoardChange::UpdateBrick {
            id: source as u64,
            fields: whole_patch(&given),
        });
    }

    connection.execute("UPDATE prefab_part SET changed = 0 WHERE root = ?1", [root])?;

    for chunk in changes.chunks(applied_contracts::change::MAX_BATCH) {
        apply_changes(connection, chunk)?;
    }

    for (source, event, link) in given_links {
        put_link(connection, source, event as i64, link.as_ref())?;
        link_changed(connection, source, event as i64)?;
    }

    moved_on(connection)?;

    Ok(Pushed { undo, links, marks })
}

/// set_marks
///
/// Args:    connection; marks: (brick, changed) as push_to_original gave them
/// Returns: once each is the brick's again
pub fn set_marks(connection: &Connection, marks: &[[i64; 2]]) -> Result<(), DbError> {
    for [brick, mask] in marks {
        connection.execute(
            "UPDATE prefab_part SET changed = ?2 WHERE brick = ?1",
            params![brick, mask],
        )?;
    }

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// As the page and the agents read them

// The page holding a brick: its id, 0 for the board itself
fn page_at(connection: &Connection, x: f64, y: f64) -> Result<i64, DbError> {
    let region = inside_at(x, y);

    Ok(connection
        .query_row(
            "SELECT id FROM page WHERE region = ?1",
            [i64::from(region)],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(0))
}

/// prefab_json
///
/// Args:    connection; prefab: its id
/// Returns: its name, group, first original, the page it is on, its properties and its variants
///          (each original with its values), its copies' count and its original's size
pub fn prefab_json(connection: &Connection, prefab: i64) -> Result<Option<Value>, DbError> {
    let row = connection
        .query_row(
            "SELECT name, grp, original, properties FROM prefab WHERE id = ?1",
            [prefab],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )
        .optional()?;
    let Some((name, group, original, properties)) = row else {
        return Ok(None);
    };
    let properties: Vec<String> = serde_json::from_str(&properties).unwrap_or_default();
    let variants: Vec<Value> = variants_of(connection, prefab)?
        .into_iter()
        .map(|(brick, values)| json!({ "brick": brick, "values": values }))
        .collect();
    let copies: i64 = connection.query_row(
        "SELECT count(*) FROM prefab_part WHERE brick = root AND source IN
         (SELECT brick FROM prefab_original WHERE prefab = ?1)",
        [prefab],
        |row| row.get(0),
    )?;
    let frame = read_brick(connection, original)?;
    let page = match &frame {
        Some(frame) => page_at(connection, frame.x, frame.y)?,
        None => 0,
    };

    Ok(Some(json!({
        "id": prefab,
        "name": name,
        "group": group,
        "original": original,
        "page": page,
        "properties": properties,
        "variants": variants,
        "copies": copies,
        "width": frame.as_ref().map_or(0.0, |frame| frame.width),
        "height": frame.as_ref().map_or(0.0, |frame| frame.height),
    })))
}

/// list_json
///
/// Args:    connection
/// Returns: `{ rev, prefabs }`: every prefab as prefab_json gives it, by group then name
pub fn list_json(connection: &Connection) -> Result<Value, DbError> {
    let ids: Vec<i64> = connection
        .prepare("SELECT id FROM prefab ORDER BY grp COLLATE NOCASE, name COLLATE NOCASE, id")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut prefabs = Vec::new();

    for id in ids {
        if let Some(prefab) = prefab_json(connection, id)? {
            prefabs.push(prefab);
        }
    }

    Ok(json!({ "rev": prefab_rev(connection)?, "prefabs": prefabs }))
}

/// page_json
///
/// Args:    connection; region: a page's
/// Returns: `{ rev, parts, originals }`: the copies' bricks on the page, each [brick, source, root,
///          changed], and its originals' frames, each [brick, prefab]: what the page needs to show
///          its own copies following a change at once, and the layers their marks
pub fn page_json(connection: &Connection, region: u32) -> Result<Value, DbError> {
    let mut statement = connection.prepare_cached(
        "SELECT prefab_part.brick, prefab_part.source, prefab_part.root, prefab_part.changed, brick.x, brick.y
         FROM prefab_part JOIN brick ON brick.id = prefab_part.brick",
    )?;
    let parts: Vec<Value> = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, f64>(4)?,
                row.get::<_, f64>(5)?,
            ))
        })?
        .filter_map(Result::ok)
        .filter(|row| inside_at(row.4, row.5) == region)
        .map(|(brick, source, root, changed, _, _)| json!([brick, source, root, changed]))
        .collect();
    let originals: Vec<Value> = connection
        .prepare_cached(
            "SELECT prefab_original.brick, prefab_original.prefab, brick.x, brick.y
             FROM prefab_original JOIN brick ON brick.id = prefab_original.brick",
        )?
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, f64>(2)?,
                row.get::<_, f64>(3)?,
            ))
        })?
        .filter_map(Result::ok)
        .filter(|row| inside_at(row.2, row.3) == region)
        .map(|(brick, prefab, _, _)| json!([brick, prefab]))
        .collect();

    Ok(json!({ "rev": prefab_rev(connection)?, "parts": parts, "originals": originals }))
}

/// template_json
///
/// Args:    connection; original: an original's frame
/// Returns: `{ original, bricks }`: its bricks, its frame first, each `{ source, fields }` as a
///          change creating it carries them, a frame named by its brick's id: what the page
///          places a copy from
pub fn template_json(connection: &Connection, original: i64) -> Result<Option<Value>, DbError> {
    let tree = tree_of(connection, original)?;

    if tree.is_empty() {
        return Ok(None);
    }

    let bricks: Vec<Value> = tree
        .iter()
        .map(|(id, brick)| {
            let mut fields = brick_json(brick);

            if let Some(record) = fields.as_object_mut() {
                record.remove("order");
                record.remove("groups");
                record.insert("groups".into(), json!([]));

                match brick.parent_id() {
                    Some(parent) if *id != original => {
                        record.insert("parent".into(), json!(parent));
                    }
                    _ => {
                        record.remove("parent");
                    }
                }
            }

            json!({ "source": id, "fields": fields })
        })
        .collect();

    Ok(Some(json!({ "original": original, "bricks": bricks })))
}

/// part_json
///
/// Args:    connection; id: a brick
/// Returns: what the inspector shows of it: `{ role: "copy" | "original" | "none", ... }`; for a
///          brick of a copy its copy's frame, its prefab, the variant it shows, its original, the
///          count of its changes, and each brick changed with its fields and what gives them back
///          (`links` for its links: by event, `{ now, back }`)
pub fn part_json(connection: &Connection, id: i64) -> Result<Value, DbError> {
    if let Some((root, root_source)) = match part_of(connection, id)? {
        Some((root, _, _)) => part_of(connection, root)?.map(|(_, source, _)| (root, source)),
        None => None,
    } {
        let prefab = prefab_of_original(connection, root_source)?;
        let prefab_value = match prefab {
            Some(prefab) => prefab_json(connection, prefab)?,
            None => None,
        };
        let variant: Vec<String> = connection
            .query_row(
                "SELECT variant FROM prefab_original WHERE brick = ?1",
                [root_source],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        let (Some(copy_root), Some(source_root)) = (
            read_brick(connection, root)?,
            read_brick(connection, root_source)?,
        ) else {
            return Ok(json!({ "role": "none" }));
        };
        let mut count = 0;
        let mut changed = Vec::new();

        for (brick, source, mask, copy) in copy_parts(connection, root)? {
            if mask == 0 {
                continue;
            }

            let Some(original) = read_brick(connection, source)? else {
                continue;
            };
            let names = changed_names(mask);
            count += names.len();
            let mut back = Map::new();
            let mut given = copy.clone();

            for (field, name) in FIELDS.iter().enumerate() {
                if mask & (1 << field) == 0 {
                    continue;
                }

                if field == PLACE {
                    given.x = copy_root.x + (original.x - source_root.x);
                    given.y = copy_root.y + (original.y - source_root.y);
                } else {
                    take_field(&mut given, &original, field);
                }

                let difference = brick_difference(&copy, &given);
                back.insert((*name).into(), Value::Object(difference));
                given = copy.clone();
            }

            let mut entry = json!({ "brick": brick, "fields": names, "back": back });

            // Its links are written apart from its values: what it has, and what gives it back
            if mask & (link_bit(0) | link_bit(1)) != 0 {
                let own = read_links(connection, brick)?;
                let theirs = read_links(connection, source)?;
                let links: Map<String, Value> = EVENTS
                    .iter()
                    .enumerate()
                    .filter(|(event, _)| mask & link_bit(*event) != 0)
                    .map(|(event, name)| {
                        let now = own[event].as_ref().map(link_json);
                        let back = theirs[event].as_ref().map(link_json);
                        ((*name).into(), json!({ "now": now, "back": back }))
                    })
                    .collect();
                entry["links"] = Value::Object(links);
            }

            changed.push(entry);
        }

        let page = page_at(connection, source_root.x, source_root.y)?;

        return Ok(json!({
            "role": "copy",
            "brick": id,
            "root": root,
            "prefab": prefab_value,
            "variant": variant,
            "original": root_source,
            "originalPage": page,
            "changes": count,
            "changed": changed,
        }));
    }

    if let Some(prefab) = prefab_of_original(connection, id)? {
        let variant: Vec<String> = connection
            .query_row(
                "SELECT variant FROM prefab_original WHERE brick = ?1",
                [id],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();

        return Ok(json!({
            "role": "original",
            "brick": id,
            "prefab": prefab_json(connection, prefab)?,
            "variant": variant,
        }));
    }

    Ok(json!({ "role": "none" }))
}

/// read_copy_json
///
/// Args:    connection; root: a copy's frame
/// Returns: the copy as one object for the agents: its prefab's name, its variant, and its changes,
///          each brick's by its name in the original (`texts`, `hidden`, `links`, then the other
///          fields); the frame's own link is said by its view
pub fn read_copy_json(connection: &Connection, root: i64) -> Result<Option<Value>, DbError> {
    let Some((_, root_source, _)) = part_of(connection, root)? else {
        return Ok(None);
    };
    let Some(prefab) = prefab_of_original(connection, root_source)? else {
        return Ok(None);
    };
    let name: String =
        connection.query_row("SELECT name FROM prefab WHERE id = ?1", [prefab], |row| {
            row.get(0)
        })?;
    let properties: Vec<String> = serde_json::from_str(&connection.query_row(
        "SELECT properties FROM prefab WHERE id = ?1",
        [prefab],
        |row| row.get::<_, String>(0),
    )?)
    .unwrap_or_default();
    let values: Vec<String> = serde_json::from_str(&connection.query_row(
        "SELECT variant FROM prefab_original WHERE brick = ?1",
        [root_source],
        |row| row.get::<_, String>(0),
    )?)
    .unwrap_or_default();
    let mut texts = Map::new();
    let mut hidden = Map::new();
    let mut other = Map::new();
    let mut links = Map::new();

    for (brick, source, mask, copy) in copy_parts(connection, root)? {
        if mask == 0 {
            continue;
        }

        let Some(original) = read_brick(connection, source)? else {
            continue;
        };
        let key = key_name(&original);
        let key = if key.is_empty() {
            format!("#{source}")
        } else {
            key
        };

        for field in changed_names(mask) {
            match field {
                "text" => {
                    texts.insert(key.clone(), json!(copy.text));
                }
                "hidden" => {
                    hidden.insert(key.clone(), json!(copy.hidden));
                }
                "place" | "size" => {}
                "pressLink" | "hoverLink" => {
                    let event = usize::from(field == "hoverLink");
                    let link = read_links(connection, brick)?[event].take();

                    if brick != root
                        && let Some(events) = links
                            .entry(key.clone())
                            .or_insert_with(|| json!({}))
                            .as_object_mut()
                    {
                        events.insert(
                            EVENTS[event].into(),
                            link.as_ref().map_or(Value::Null, link_json),
                        );
                    }
                }
                field => {
                    if let Some(list) = other
                        .entry(key.clone())
                        .or_insert_with(|| json!([]))
                        .as_array_mut()
                    {
                        list.push(json!(field));
                    }
                }
            }
        }
    }

    let mut answer = json!({ "prefab": name });

    if let Some(record) = answer.as_object_mut() {
        if !properties.is_empty() {
            let variant: Map<String, Value> = properties
                .iter()
                .zip(values)
                .map(|(property, value)| (property.clone(), json!(value)))
                .collect();
            record.insert("variant".into(), Value::Object(variant));
        }

        if !texts.is_empty() {
            record.insert("texts".into(), Value::Object(texts));
        }

        if !hidden.is_empty() {
            record.insert("hidden".into(), Value::Object(hidden));
        }

        if !links.is_empty() {
            record.insert("links".into(), Value::Object(links));
        }

        if !other.is_empty() {
            record.insert("changed".into(), Value::Object(other));
        }
    }

    Ok(Some(answer))
}

/// copy_bricks
///
/// Args:    connection; root: a copy's frame
/// Returns: its bricks but its frame, which the agents' reading leaves out unless asked to open it
pub fn copy_bricks(connection: &Connection, root: i64) -> Result<HashSet<i64>, DbError> {
    Ok(connection
        .prepare_cached("SELECT brick FROM prefab_part WHERE root = ?1 AND brick <> root")?
        .query_map([root], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

/// copy_roots
///
/// Args:    connection
/// Returns: every copy's frame, by id
pub fn copy_roots(connection: &Connection) -> Result<HashSet<i64>, DbError> {
    Ok(connection
        .prepare_cached("SELECT brick FROM prefab_part WHERE brick = root")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

/// prefab_named
///
/// Args:    connection; name: a prefab's name, any case
/// Returns: its id, None when no prefab has it
pub fn prefab_named(connection: &Connection, name: &str) -> Result<Option<i64>, DbError> {
    Ok(connection
        .query_row(
            "SELECT id FROM prefab WHERE name = ?1 COLLATE NOCASE ORDER BY id LIMIT 1",
            [name.trim()],
            |row| row.get(0),
        )
        .optional()?)
}
