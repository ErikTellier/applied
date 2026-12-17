// The frames of a page and what they hold, in memory, while a tool's change settles
// (docs/specs/layouts-without-limits.md, step 2): the bricks read once, changed there as many times
// as it takes, then written in one batch. `settle` gives what an agent adds, moves or draws the
// frame a person's same gesture would, and keeps a child over its frame; layout.rs then places the
// layout frames on the same bricks.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use applied_contracts::brick::{MAX_ORDER, ORDER_STEP, SHAPE_FRAME, SHAPE_STROKE};
use applied_contracts::change::{BrickFields, BrickRef};
use rusqlite::Connection;
use serde_json::{Value, json};

use super::board::{SAME, bricks_in};
use super::journal::brick_difference;
use super::{Region, ToolError};
use crate::changes::{BRICK_COLUMNS, MAX_FRAME_DEPTH, brick_of_row, read_brick};

/// Touch
///
/// Usage:  what a change touched, for the frames and their layouts, each brick named by its id, or
/// by its reference until the change is saved.
#[derive(Default)]
pub struct Touch {
    /// The bricks made or moved without saying their frame: it is worked out from their places.
    pub placed: Vec<Value>,
    /// The bricks whose frame was said, or whose place in it changed nothing.
    pub joined: Vec<Value>,
    /// The frames made, then those made or made larger: they take the free bricks they cover.
    pub made: Vec<Value>,
    pub grown: Vec<Value>,
    /// The frames to place again, if they have a layout.
    pub frames: Vec<Value>,
    /// The bricks changed without moving, whose frame may have to be placed again.
    pub changed: Vec<Value>,
    /// The frames moved, and how far: what they hold follows, but the bricks of `own`, whose place
    /// was given in the same call.
    pub carried: Vec<(i64, f64, f64)>,
    pub own: BTreeSet<i64>,
}

/// Touched
///
/// Usage:  a Touch once the change is saved, its bricks by id.
#[derive(Default)]
pub struct Touched {
    pub placed: Vec<i64>,
    pub joined: Vec<i64>,
    pub made: Vec<i64>,
    pub grown: Vec<i64>,
    pub frames: Vec<i64>,
    pub changed: Vec<i64>,
    pub carried: Vec<(i64, f64, f64)>,
    pub own: BTreeSet<i64>,
}

impl Touch {
    /// resolve
    ///
    /// Args:    id_of: a brick's id from its id or its reference
    /// Returns: it by ids, what has none (deleted in the same call) left out
    pub fn resolve(self, id_of: &dyn Fn(&Value) -> Option<i64>) -> Touched {
        let ids = |values: &[Value]| values.iter().filter_map(id_of).collect();

        Touched {
            placed: ids(&self.placed),
            joined: ids(&self.joined),
            made: ids(&self.made),
            grown: ids(&self.grown),
            frames: ids(&self.frames),
            changed: ids(&self.changed),
            carried: self.carried,
            own: self.own,
        }
    }
}

/// Tree
///
/// Usage:  the bricks read so far, as changed since, and what each frame read holds.
pub struct Tree<'c> {
    pub connection: &'c Connection,
    bricks: HashMap<i64, Option<BrickFields>>,
    // Those changed, as they are in the board
    before: BTreeMap<i64, BrickFields>,
    // Those changed as the call itself left them, before the layouts (given)
    given: BTreeMap<i64, BrickFields>,
    children: HashMap<i64, Vec<i64>>,
    top: Option<u32>,
}

impl<'c> Tree<'c> {
    pub fn new(connection: &'c Connection) -> Self {
        Self {
            connection,
            bricks: HashMap::new(),
            before: BTreeMap::new(),
            given: BTreeMap::new(),
            children: HashMap::new(),
            top: None,
        }
    }

    /// brick
    ///
    /// Args:    id: a brick's
    /// Returns: it as it now is, None when there is none
    pub fn brick(&mut self, id: i64) -> Result<Option<BrickFields>, ToolError> {
        if let Some(known) = self.bricks.get(&id) {
            return Ok(known.clone());
        }

        let read = read_brick(self.connection, id)?;
        self.bricks.insert(id, read.clone());

        Ok(read)
    }

    /// keep_given
    ///
    /// Returns: once the bricks as they now are are what `given` answers, whatever changes them next
    pub fn keep_given(&mut self) {
        self.given = self
            .before
            .keys()
            .filter_map(|id| Some((*id, self.bricks.get(id)?.clone()?)))
            .collect();
    }

    /// given, saved
    ///
    /// Args:    id: a brick's
    /// Returns: it as the call left it, before any layout (keep_given); it as the board has it, the
    ///          call's changes saved; None when there is none
    pub fn given(&mut self, id: i64) -> Result<Option<BrickFields>, ToolError> {
        match self.given.get(&id) {
            Some(brick) => Ok(Some(brick.clone())),
            None => self.saved(id),
        }
    }

    pub fn saved(&mut self, id: i64) -> Result<Option<BrickFields>, ToolError> {
        match self.before.get(&id) {
            Some(brick) => Ok(Some(brick.clone())),
            None => self.brick(id),
        }
    }

    /// parent
    ///
    /// Args:    id: a brick's
    /// Returns: the frame it is in: None when it is in none, or in one that is gone
    pub fn parent(&mut self, id: i64) -> Result<Option<i64>, ToolError> {
        let Some(parent) = self.brick(id)?.and_then(|brick| brick.parent_id()) else {
            return Ok(None);
        };
        let parent = parent as i64;

        Ok(self
            .brick(parent)?
            .filter(|frame| frame.shape == SHAPE_FRAME)
            .map(|_| parent))
    }

    /// ancestors
    ///
    /// Args:    id: a brick's
    /// Returns: the frames holding it, from its own out
    pub fn ancestors(&mut self, id: i64) -> Result<Vec<i64>, ToolError> {
        let mut found = Vec::new();
        let mut at = id;

        while let Some(parent) = self.parent(at)? {
            if found.contains(&parent) || found.len() >= MAX_FRAME_DEPTH {
                break;
            }

            found.push(parent);
            at = parent;
        }

        Ok(found)
    }

    /// children
    ///
    /// Args:    id: a frame's
    /// Returns: the bricks it holds itself, by id
    pub fn children(&mut self, id: i64) -> Result<Vec<i64>, ToolError> {
        if let Some(known) = self.children.get(&id) {
            return Ok(known.clone());
        }

        let mut statement = self.connection.prepare_cached(&format!(
            "SELECT id, {BRICK_COLUMNS} FROM brick WHERE parent = ?1"
        ))?;
        let rows = statement.query_map([id], |row| {
            Ok((row.get::<_, i64>(0)?, brick_of_row(row, 1)?))
        })?;
        let mut found = BTreeSet::new();

        for row in rows {
            let (child, brick) = row?;
            self.bricks.entry(child).or_insert(Some(brick));
            found.insert(child);
        }

        // As changed since they were read
        for child in found
            .iter()
            .copied()
            .chain(self.before.keys().copied())
            .collect::<Vec<_>>()
        {
            let here = self
                .bricks
                .get(&child)
                .and_then(Option::as_ref)
                .is_some_and(|brick| brick.parent_id() == Some(id as u64));

            if here {
                found.insert(child);
            } else {
                found.remove(&child);
            }
        }

        let found: Vec<i64> = found.into_iter().collect();
        self.children.insert(id, found.clone());

        Ok(found)
    }

    /// contents
    ///
    /// Args:    id: a brick's; except: bricks left out, with what they hold
    /// Returns: every brick it holds, at any depth, a frame before what it holds
    pub fn contents(&mut self, id: i64, except: &BTreeSet<i64>) -> Result<Vec<i64>, ToolError> {
        let mut found: Vec<i64> = Vec::new();
        let mut seen: BTreeSet<i64> = BTreeSet::from([id]);
        let mut left = vec![id];

        while let Some(at) = left.pop() {
            // A brick that is no frame holds nothing: no need to ask the board
            if !self
                .brick(at)?
                .is_some_and(|brick| brick.shape == SHAPE_FRAME)
            {
                continue;
            }

            for child in self.children(at)? {
                if !except.contains(&child) && seen.insert(child) {
                    found.push(child);
                    left.push(child);
                }
            }
        }

        Ok(found)
    }

    /// change
    ///
    /// Args:    id: a brick's; write: what changes it
    /// Returns: once it is changed here; nothing for a brick that is gone
    pub fn change(
        &mut self,
        id: i64,
        write: impl FnOnce(&mut BrickFields),
    ) -> Result<(), ToolError> {
        if let Some(mut brick) = self.brick(id)? {
            self.before.entry(id).or_insert_with(|| brick.clone());
            write(&mut brick);
            self.bricks.insert(id, Some(brick));
        }

        Ok(())
    }

    /// put_in
    ///
    /// Args:    id: a brick's; frame: the one it goes in, None for none
    /// Returns: once it is in it; in another frame, it is one its layout places
    pub fn put_in(&mut self, id: i64, frame: Option<i64>) -> Result<(), ToolError> {
        let Some(brick) = self.brick(id)? else {
            return Ok(());
        };
        let now = brick.parent_id().map(|parent| parent as i64);

        if now == frame {
            return Ok(());
        }

        if let Some(children) = now.and_then(|now| self.children.get_mut(&now)) {
            children.retain(|&child| child != id);
        }

        if let Some(children) = frame.and_then(|frame| self.children.get_mut(&frame)) {
            let at = children.partition_point(|&child| child < id);
            children.insert(at, id);
        }

        self.change(id, |brick| {
            brick.parent = frame.map_or(BrickRef::None, |frame| BrickRef::Id(frame as u64));
            brick.absolute = false;
        })
    }

    /// carry
    ///
    /// Args:    id: a frame's, just moved; dx, dy: how far; except: bricks left where they are
    /// Returns: once what it holds has followed it, but the locked bricks, which stay, as does what
    ///          a locked frame holds (docs/specs/lock.md)
    pub fn carry(
        &mut self,
        id: i64,
        dx: f64,
        dy: f64,
        except: &BTreeSet<i64>,
    ) -> Result<(), ToolError> {
        let mut staying: BTreeSet<i64> = BTreeSet::new();

        // A frame comes before what it holds
        for inner in self.contents(id, except)? {
            let locked = self.brick(inner)?.is_some_and(|brick| brick.locked);

            if locked || self.parent(inner)?.is_some_and(|at| staying.contains(&at)) {
                staying.insert(inner);
                continue;
            }

            self.change(inner, |brick| {
                brick.x += dx;
                brick.y += dy;
            })?;
        }

        Ok(())
    }

    // The place of a brick in the stacking order
    fn rank(&mut self, id: i64) -> Result<(u32, i64), ToolError> {
        Ok((
            self.brick(id)?.and_then(|brick| brick.order).unwrap_or(0),
            id,
        ))
    }

    // The bricks given put over every other, in the order they have
    fn raise(&mut self, ids: Vec<i64>) -> Result<(), ToolError> {
        let mut ranked = Vec::with_capacity(ids.len());

        for id in ids {
            ranked.push(self.rank(id)?);
        }

        ranked.sort_unstable();

        for (_, id) in ranked {
            let top = match self.top {
                Some(top) => top,
                None => self.connection.query_row(
                    "SELECT coalesce(max(ord), 0) FROM brick",
                    [],
                    |row| row.get(0),
                )?,
            };
            let order = (top + ORDER_STEP).min(MAX_ORDER);
            self.top = Some(order);
            self.change(id, |brick| brick.order = Some(order))?;
        }

        Ok(())
    }

    // A brick raised with what it holds, unless it is over its frame already
    fn over_its_frame(&mut self, id: i64) -> Result<(), ToolError> {
        let Some(parent) = self.parent(id)? else {
            return Ok(());
        };

        if self.rank(id)? > self.rank(parent)? {
            return Ok(());
        }

        let mut ids = self.contents(id, &BTreeSet::new())?;
        ids.push(id);

        self.raise(ids)
    }

    // A frame just drawn put under the lowest brick it holds, over its own frame; with no order
    // left between the two, over every other brick, with what it holds
    fn under_its_contents(&mut self, id: i64) -> Result<(), ToolError> {
        let mut lowest: Option<(u32, i64)> = None;

        for child in self.children(id)? {
            let rank = self.rank(child)?;
            lowest = Some(lowest.map_or(rank, |lowest| lowest.min(rank)));
        }

        let own = self.rank(id)?;
        let Some((order, _)) = lowest.filter(|&lowest| lowest < own) else {
            return Ok(());
        };
        let floor = match self.parent(id)? {
            Some(parent) => Some(self.rank(parent)?.0),
            None => None,
        };

        if order > 0 && floor.is_none_or(|floor| order - 1 > floor) {
            return self.change(id, |brick| brick.order = Some(order - 1));
        }

        let contents = self.contents(id, &BTreeSet::new())?;
        self.raise(vec![id])?;

        self.raise(contents)
    }

    /// changes
    ///
    /// Returns: what was changed here, as the page's changes
    pub fn changes(&self) -> Vec<Value> {
        self.before
            .iter()
            .filter_map(|(id, before)| {
                let now = self.bricks.get(id)?.as_ref()?;
                let fields = brick_difference(before, now);

                (!fields.is_empty()).then(|| json!({ "op": "update", "id": id, "fields": fields }))
            })
            .collect()
    }
}

/// settle
///
/// Args:    tree: the board, the change saved; region: the page's; touched: what it touched
/// Returns: the frames that held or hold a brick it touched, once each brick has its frame, what
///          a moved frame holds has followed it, and every child is over its frame
/// Purpose: what a person's gestures do (docs/specs/layouts-without-limits.md, item 7). A brick
///          made or moved goes in the innermost frame holding it wholly, else stays in its own
///          while it touches it, else is in none. A frame made or made larger takes the bricks of
///          its own frame that it covers. A frame a layout has yet to place has no box to judge by:
///          it neither holds nor takes a brick by its place in this call.
pub fn settle(
    tree: &mut Tree,
    region: &Region,
    touched: &Touched,
) -> Result<BTreeSet<i64>, ToolError> {
    let mut holders: BTreeSet<i64> = touched.frames.iter().copied().collect();

    for &(id, dx, dy) in &touched.carried {
        tree.carry(id, dx, dy, &touched.own)?;
    }

    let waiting = awaiting_layout(tree, &touched.joined)?;
    let mut frames: Vec<i64> = Vec::new();

    if !touched.placed.is_empty() {
        for (id, frame) in bricks_in(
            tree.connection,
            region.min,
            region.max,
            &format!(" AND shape = {SHAPE_FRAME}"),
        )? {
            tree.bricks.entry(id).or_insert(Some(frame));

            if !waiting.contains(&id) {
                frames.push(id);
            }
        }
    }

    for &id in &touched.placed {
        holders.extend(tree.parent(id)?);
        let frame = frame_at(tree, &frames, id)?;
        tree.put_in(id, frame)?;
    }

    // The largest first, so that of two drawn at once the innermost has the last word
    let grown = by_area(tree, &touched.grown)?;
    let said: BTreeSet<i64> = touched.joined.iter().copied().collect();
    let mut taken: Vec<i64> = Vec::new();

    for &id in grown.iter().rev().filter(|id| !waiting.contains(id)) {
        taken.extend(take_covered(tree, id, &said, touched.made.contains(&id))?);
    }

    for id in by_area(tree, &touched.made)? {
        tree.under_its_contents(id)?;
    }

    // From the outermost in: one raised raises what it holds
    let mut moved: Vec<(usize, i64)> = Vec::new();

    for &id in touched.placed.iter().chain(&touched.joined).chain(&taken) {
        moved.push((tree.ancestors(id)?.len(), id));
    }

    moved.sort_unstable();

    for (_, id) in moved {
        tree.over_its_frame(id)?;
        holders.extend(tree.parent(id)?);
    }

    for &id in &touched.changed {
        holders.extend(tree.parent(id)?);
    }

    Ok(holders)
}

// The frames put in a layout by this call, with what they hold: until that layout is placed, their
// boxes are only where they wait for it, after its last child
fn awaiting_layout(tree: &mut Tree, joined: &[i64]) -> Result<BTreeSet<i64>, ToolError> {
    let mut waiting = BTreeSet::new();

    for &id in joined {
        let placed_by_layout = match (tree.brick(id)?, tree.parent(id)?) {
            (Some(brick), Some(parent)) if brick.shape == SHAPE_FRAME && !brick.absolute => tree
                .brick(parent)?
                .is_some_and(|parent| parent.layout.is_some_and(|layout| layout != 0)),
            _ => false,
        };

        if placed_by_layout && waiting.insert(id) {
            waiting.extend(tree.contents(id, &BTreeSet::new())?);
        }
    }

    Ok(waiting)
}

// Whether a frame's box holds a brick's wholly
fn covers(frame: &BrickFields, brick: &BrickFields) -> bool {
    brick.x >= frame.x - SAME
        && brick.y >= frame.y - SAME
        && brick.x + brick.width <= frame.x + frame.width + SAME
        && brick.y + brick.height <= frame.y + frame.height + SAME
}

// Whether two bricks' boxes meet
fn touches(a: &BrickFields, b: &BrickFields) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

// Frames by area, the smallest first, two of one area by id, the later first
fn by_area(tree: &mut Tree, ids: &[i64]) -> Result<Vec<i64>, ToolError> {
    let mut sized: Vec<(f64, i64)> = Vec::new();

    for &id in ids {
        if let Some(brick) = tree.brick(id)?.filter(|brick| brick.shape == SHAPE_FRAME) {
            sized.push((brick.width * brick.height, id));
        }
    }

    sized.sort_by(|a, b| a.0.total_cmp(&b.0).then(b.1.cmp(&a.1)));

    Ok(sized.into_iter().map(|(_, id)| id).collect())
}

// The frame a brick lies in: the innermost holding it wholly, else its own while it touches it. Of
// two frames of one box, the later is in the other. An absolute child floats over what its frame
// holds: it stays in it as long as it lies in it
fn frame_at(tree: &mut Tree, frames: &[i64], id: i64) -> Result<Option<i64>, ToolError> {
    let Some(brick) = tree.brick(id)? else {
        return Ok(None);
    };

    if brick.absolute
        && let Some(own) = tree.parent(id)?
        && tree.brick(own)?.is_some_and(|frame| covers(&frame, &brick))
    {
        return Ok(Some(own));
    }

    let mut found: Option<(f64, std::cmp::Reverse<i64>)> = None;

    for &other in frames {
        let Some(Some(frame)) = tree.bricks.get(&other) else {
            continue;
        };

        if other == id || !covers(frame, &brick) {
            continue;
        }

        let rank = (frame.width * frame.height, std::cmp::Reverse(other));

        if brick.shape == SHAPE_FRAME && rank <= (brick.width * brick.height, std::cmp::Reverse(id))
        {
            continue;
        }

        if found.is_none_or(|found| rank < found) && !tree.ancestors(other)?.contains(&id) {
            found = Some(rank);
        }
    }

    if let Some((_, frame)) = found {
        return Ok(Some(frame.0));
    }

    let Some(parent) = tree.parent(id)? else {
        return Ok(None);
    };

    Ok(tree
        .brick(parent)?
        .filter(|frame| touches(frame, &brick))
        .map(|_| parent))
}

// The bricks a frame now covers put in it: the free ones, and those of the frames around it, but the
// ones a layout places there, which only a frame drawn around them takes. An absolute frame, laid
// over the rest of its own, takes none of it. Gives those taken
fn take_covered(
    tree: &mut Tree,
    id: i64,
    said: &BTreeSet<i64>,
    made: bool,
) -> Result<Vec<i64>, ToolError> {
    let Some(frame) = tree.brick(id)? else {
        return Ok(Vec::new());
    };
    let around = tree.ancestors(id)?;
    let covered = bricks_in(
        tree.connection,
        (frame.x - SAME, frame.y - SAME),
        (frame.x + frame.width, frame.y + frame.height),
        "",
    )?;
    let mut taken = Vec::new();

    for (other, _) in covered {
        let Some(brick) = tree.brick(other)? else {
            continue;
        };
        let larger =
            brick.shape == SHAPE_FRAME && brick.width * brick.height >= frame.width * frame.height;

        if other == id
            || larger
            || said.contains(&other)
            || around.contains(&other)
            || !covers(&frame, &brick)
        {
            continue;
        }

        if let Some(parent) = tree.parent(other)? {
            let laid = tree
                .brick(parent)?
                .is_some_and(|parent| parent.layout.is_some_and(|layout| layout != 0))
                && !brick.absolute
                && brick.shape != SHAPE_STROKE
                && !brick.locked;

            if parent == id || !around.contains(&parent) || frame.absolute || (laid && !made) {
                continue;
            }
        }

        tree.put_in(other, Some(id))?;
        taken.push(other);
    }

    Ok(taken)
}
