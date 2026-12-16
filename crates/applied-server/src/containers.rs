// What the frames of a board hold, worked out from places (docs/specs/layouts-without-limits.md,
// step 2). A brick says which frame it is in; before, that was guessed each time from its place:
// wholly in the frame's box, and drawn over it. This gives that guess to the bricks of a board made
// before, once, and to those of a board seeded, whose code places bricks without saying. The frames
// were drawn under every other brick whatever their order: they are numbered there, so the board
// looks the same now that they share one order with the others.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use applied_contracts::brick::{Bricks, MAX_ORDER, SHAPE_FRAME};
use rusqlite::{Connection, OptionalExtension};

use crate::changes::log_as_it_is;
use crate::db::DbError;

/// How far past a frame's edge a brick may reach and still be in it, in units: what a float32
/// loses.
pub const SAME: f64 = 1.0 / 64.0;

// The side of the squares the bricks are sorted into to find those a frame covers, in units
const SQUARE: f64 = 1024.0;

/// Boxed
///
/// Usage:  a brick as its containment reads it: its box, whether it is a frame, its order and its
/// id (which decides between two of one order).
#[derive(Clone, Copy, Debug)]
pub struct Boxed {
    pub id: i64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub frame: bool,
    pub order: u32,
}

impl Boxed {
    /// holds
    ///
    /// Args:    other: another brick
    /// Returns: whether this frame holds it by the places: its box wholly within the frame's, and
    /// drawn over it (any brick but a frame, or a frame later than it; docs/specs/frames.md)
    pub fn holds(&self, other: &Boxed) -> bool {
        (!other.frame || (other.order, other.id) > (self.order, self.id))
            && other.x >= self.x - SAME
            && other.y >= self.y - SAME
            && other.x + other.width <= self.x + self.width + SAME
            && other.y + other.height <= self.y + self.height + SAME
    }
}

/// parents_of
///
/// Args:    bricks: a board's
/// Returns: the index, among them, of the innermost frame holding each, None for none
/// Purpose: the frames are taken from the largest to the smallest, each naming itself on what it
///          holds, so the last to do so is the innermost; a frame's square of the board finds what
///          it may hold without reading every brick
pub fn parents_of(bricks: &[Boxed]) -> Vec<Option<usize>> {
    let mut parents = vec![None; bricks.len()];
    let mut frames: Vec<usize> = (0..bricks.len()).filter(|&i| bricks[i].frame).collect();

    if frames.is_empty() {
        return parents;
    }

    let square = |v: f64| (v / SQUARE).floor() as i64;
    let mut squares: HashMap<(i64, i64), Vec<usize>> = HashMap::new();

    for (i, brick) in bricks.iter().enumerate() {
        squares
            .entry((square(brick.x), square(brick.y)))
            .or_default()
            .push(i);
    }

    frames.sort_by(|&a, &b| {
        let area = |i: usize| bricks[i].width * bricks[i].height;

        area(b)
            .total_cmp(&area(a))
            .then((bricks[a].order, bricks[a].id).cmp(&(bricks[b].order, bricks[b].id)))
    });

    for &f in &frames {
        let frame = bricks[f];

        for sy in square(frame.y - SAME)..=square(frame.y + frame.height) {
            for sx in square(frame.x - SAME)..=square(frame.x + frame.width) {
                for &i in squares.get(&(sx, sy)).map_or(&[][..], Vec::as_slice) {
                    if i != f && frame.holds(&bricks[i]) {
                        parents[i] = Some(f);
                    }
                }
            }
        }
    }

    parents
}

/// orders_under
///
/// Args:    bricks: a board's
/// Returns: the bricks whose order changes and theirs, so that the frames are under every other
///          brick, in the order they had: nothing when they are already; the others keep theirs
///          unless there is no room under them
pub fn orders_under(bricks: &[Boxed]) -> Vec<(usize, u32)> {
    let mut frames: Vec<usize> = (0..bricks.len()).filter(|&i| bricks[i].frame).collect();
    let lowest = bricks.iter().filter(|b| !b.frame).map(|b| b.order).min();
    let (Some(lowest), Some(highest)) = (lowest, frames.iter().map(|&i| bricks[i].order).max())
    else {
        return Vec::new();
    };

    if highest < lowest {
        return Vec::new();
    }

    let by_order = |&i: &usize| (bricks[i].order, bricks[i].id);
    frames.sort_by_key(by_order);
    let count = frames.len() as u32;

    if lowest >= count {
        return frames
            .iter()
            .zip(lowest - count..)
            .map(|(&i, order)| (i, order))
            .collect();
    }

    // No room under them: every brick numbered again from 0, two of one order keeping their ids'
    let mut others: Vec<usize> = (0..bricks.len()).filter(|&i| !bricks[i].frame).collect();
    others.sort_by_key(by_order);

    frames
        .into_iter()
        .chain(others)
        .enumerate()
        .map(|(order, i)| (i, (order as u32).min(MAX_ORDER)))
        .collect()
}

/// contained
///
/// Args:    bricks: a board's about to be written, ids from 1 in their order
/// Returns: them with their frames and the frames' orders, None when they are so already (no
///          frame, or parents given)
pub fn contained(bricks: &Bricks) -> Option<Bricks> {
    if !bricks.shape.contains(&SHAPE_FRAME) || bricks.parent.iter().any(|&parent| parent != 0) {
        return None;
    }

    let boxes: Vec<Boxed> = (0..bricks.len())
        .map(|i| Boxed {
            id: i as i64 + 1,
            x: bricks.x[i],
            y: bricks.y[i],
            width: f64::from(bricks.width[i]),
            height: f64::from(bricks.height[i]),
            frame: bricks.shape[i] == SHAPE_FRAME,
            order: bricks.order[i],
        })
        .collect();
    let mut held = bricks.clone();

    for (i, parent) in parents_of(&boxes).into_iter().enumerate() {
        held.parent[i] = parent.map_or(0, |parent| parent as u32 + 1);
    }

    for (i, order) in orders_under(&boxes) {
        held.order[i] = order;
    }

    Some(held)
}

/// settle_board
///
/// Args:    connection: in a transaction
/// Returns: how many bricks were given a frame or another order; 0 once it was done
/// Purpose: the one pass over a board made before the containers: the frames' contents and orders
///          stored, each brick changed logged as any change, so its chunk is baked again
pub fn settle_board(connection: &Connection) -> Result<usize, DbError> {
    let due: Option<i64> = connection
        .query_row(
            "SELECT value FROM meta WHERE key = 'containers_due'",
            [],
            |row| row.get(0),
        )
        .optional()?;

    if due != Some(1) {
        return Ok(0);
    }

    connection.execute("UPDATE meta SET value = 0 WHERE key = 'containers_due'", [])?;

    if !has_frames(connection)? {
        return Ok(0);
    }

    let bricks: Vec<Boxed> = connection
        .prepare("SELECT id, x, y, width, height, shape, ord FROM brick ORDER BY id")?
        .query_map([], |row| {
            Ok(Boxed {
                id: row.get(0)?,
                x: row.get(1)?,
                y: row.get(2)?,
                width: row.get(3)?,
                height: row.get(4)?,
                frame: row.get::<_, u8>(5)? == SHAPE_FRAME,
                order: row.get(6)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut changed = vec![false; bricks.len()];
    let mut set_parent = connection.prepare("UPDATE brick SET parent = ?2 WHERE id = ?1")?;
    let mut set_order = connection.prepare("UPDATE brick SET ord = ?2 WHERE id = ?1")?;

    for (i, parent) in parents_of(&bricks).into_iter().enumerate() {
        if let Some(parent) = parent {
            set_parent.execute([bricks[i].id, bricks[parent].id])?;
            changed[i] = true;
        }
    }

    for (i, order) in orders_under(&bricks) {
        set_order.execute([bricks[i].id, i64::from(order)])?;
        changed[i] = true;
    }

    let mut count = 0;

    for (brick, _) in bricks.iter().zip(&changed).filter(|(_, changed)| **changed) {
        log_as_it_is(connection, brick.id)?;
        count += 1;
    }

    Ok(count)
}

/// keep_before
///
/// Args:    path: a board's file; connection: open on it, its migrations not applied yet
/// Returns: the copy's path when one was made: the file as it was, beside it
///          (`board.before-containers.db`), when it holds frames and was never given its
///          containers; a copy already there is left
pub fn keep_before(path: &Path, connection: &Connection) -> Result<Option<PathBuf>, DbError> {
    let is_board: bool = connection.query_row(
        "SELECT count(*) = 2 FROM sqlite_master WHERE name IN ('brick', 'schema_migrations')",
        [],
        |row| row.get(0),
    )?;

    if !is_board {
        return Ok(None);
    }

    let columns: Vec<String> = connection
        .prepare("SELECT name FROM pragma_table_info('brick')")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let has = |name: &str| columns.iter().any(|column| column == name);

    // Given its containers, or of before the frames themselves
    if has("parent") || !has("shape") || !has_frames(connection)? {
        return Ok(None);
    }

    let extension = path
        .extension()
        .map_or("db".into(), |extension| extension.to_string_lossy());
    let copy = path.with_extension(format!("before-containers.{extension}"));

    if copy.exists() {
        return Ok(None);
    }

    connection.execute("VACUUM INTO ?1", [copy.to_string_lossy()])?;

    Ok(Some(copy))
}

// Whether a board holds a frame
fn has_frames(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM brick WHERE shape = ?1)",
        [SHAPE_FRAME],
        |row| row.get(0),
    )?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn boxed(id: i64, place: [f64; 4], frame: bool, order: u32) -> Boxed {
        Boxed {
            id,
            x: place[0],
            y: place[1],
            width: place[2],
            height: place[3],
            frame,
            order,
        }
    }

    #[test]
    fn gives_each_brick_its_innermost_frame() {
        let bricks = [
            boxed(1, [0.0, 0.0, 3000.0, 3000.0], true, 10),
            boxed(2, [100.0, 100.0, 500.0, 500.0], true, 12),
            boxed(3, [150.0, 150.0, 40.0, 40.0], false, 14),
            boxed(4, [2500.0, 2500.0, 40.0, 40.0], false, 2),
            // Half out of the large frame
            boxed(5, [2980.0, 2500.0, 40.0, 40.0], false, 16),
            // A frame under the large one is not in it, its bricks are in it alone
            boxed(6, [1000.0, 1000.0, 200.0, 200.0], true, 4),
            boxed(7, [1050.0, 1050.0, 40.0, 40.0], false, 18),
        ];

        assert_eq!(
            parents_of(&bricks),
            [None, Some(0), Some(1), Some(0), None, None, Some(5)]
        );
    }

    #[test]
    fn gives_two_frames_of_one_box_an_order() {
        let bricks = [
            boxed(1, [0.0, 0.0, 300.0, 300.0], true, 10),
            boxed(2, [0.0, 0.0, 300.0, 300.0], true, 10),
            boxed(3, [0.0, 0.0, 300.0, 300.0], false, 10),
        ];

        assert_eq!(parents_of(&bricks), [None, Some(0), Some(1)]);
    }

    #[test]
    fn numbers_the_frames_under_the_others() {
        let frames = [
            boxed(1, [0.0; 4], false, 100),
            boxed(2, [0.0; 4], true, 104),
            boxed(3, [0.0; 4], true, 102),
        ];
        assert_eq!(orders_under(&frames), [(2, 98), (1, 99)]);

        // Already so, or alone
        assert!(orders_under(&[frames[0], boxed(2, [0.0; 4], true, 99)]).is_empty());
        assert!(orders_under(&frames[1..]).is_empty());

        // No room under the lowest
        let low = [
            boxed(1, [0.0; 4], false, 0),
            boxed(2, [0.0; 4], false, 7),
            boxed(3, [0.0; 4], true, 9),
        ];
        assert_eq!(orders_under(&low), [(2, 0), (0, 1), (1, 2)]);
    }
}
