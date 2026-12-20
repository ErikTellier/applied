// Baking the changes again (docs/specs/live-layer.md, API), as apps/api's board.rebake.ts did:
// the chunks the changes after the last bake touched, read back and encoded as the seed encodes
// them, written with the number of the last change they hold; then, less often, the preview's
// tiles those changes covered painted again into the atlas (the whole atlas when none is
// recorded, the board outgrew it, or fits again in one of finer tiles).
//
// SQLite has one writer, and a batch must never wait for a bake: so a bake reads in a snapshot (a
// read transaction, which a batch does not block), computes off any lock, then writes what it
// baked in one short write transaction, after checking that the board is still the version and
// the bake it read. A batch saved meanwhile only adds to the log after the snapshot: the next
// bake takes it. One bake at a time (the baker runs them in turn).

use std::collections::{BTreeSet, HashMap};

use applied_contracts::brick::{
    Bricks, INSIDE_ORIGIN, MAX_BRICK_SIDE, angle_step, groups_from_blob, in_inside, turned_box,
};
use applied_contracts::change::BOARD_EXTENT;
use applied_contracts::chunk::{CHUNK_CELLS, CHUNK_SIZE, chunk_of};
use applied_contracts::numbers::f32_stored;
use rusqlite::{Connection, TransactionBehavior, params};

use crate::arrows::bake_arrows;
use crate::bake::{
    BakedChunk, BakedPreview, bake_chunk, bake_preview, patch_preview, preview_tile_px,
};
use crate::clips::Clips;
use crate::db::DbError;

/// ChunksBaked
///
/// Usage:  what bake_changes did: the last change now in the chunks, and the chunks written.
#[derive(Debug, PartialEq)]
pub struct ChunksBaked {
    pub baked: i64,
    pub chunks: usize,
}

// What a bake of the chunks read and computed in its snapshot
struct ChunkBake {
    version: i64,
    baked: i64,
    seq: i64,
    chunks: Vec<((i64, i64), Option<BakedChunk>)>,
    dirty: BTreeSet<(i64, i64)>,
    count: i64,
    bounds: Option<[f64; 4]>,
    arrows: Option<(i64, Vec<u8>)>,
}

/// bake_changes
///
/// Args:    reader: a connection of its own for the snapshot; writer: the board's writing
///          connection, taken only to write the result
/// Returns: the chunks baked again (none when nothing changed); None without a board, or when
/// the board changed under the bake (a seed: tried again later)
pub fn bake_changes(
    reader: &mut Connection,
    writer: &std::sync::Mutex<Connection>,
) -> Result<Option<ChunksBaked>, DbError> {
    let Some(bake) = read_chunk_bake(reader)? else {
        return Ok(None);
    };

    if bake.seq == bake.baked {
        return Ok(Some(ChunksBaked {
            baked: bake.baked,
            chunks: 0,
        }));
    }

    let mut writer = writer
        .lock()
        .map_err(|_| "The writer's lock is poisoned.")?;
    let transaction = writer.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now: Option<(i64, i64)> = rusqlite::OptionalExtension::optional(transaction.query_row(
        "SELECT version, baked FROM board",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    ))?;

    if now != Some((bake.version, bake.baked)) {
        return Ok(None);
    }

    for ((cx, cy), chunk) in &bake.chunks {
        match chunk {
            Some(chunk) => transaction.execute(
                "INSERT INTO board_chunk (cx, cy, count, bytes, rev) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (cy, cx) DO UPDATE SET count = ?3, bytes = ?4, rev = ?5",
                params![cx, cy, chunk.count as i64, chunk.bytes, bake.seq],
            )?,
            None => transaction.execute(
                "DELETE FROM board_chunk WHERE cx = ?1 AND cy = ?2",
                params![cx, cy],
            )?,
        };
    }

    // The preview shows the board alone: a chunk of an inside's region is never its (it would
    // stretch the atlas to 2^30; docs/specs/insides.md)
    for (cx, cy) in bake
        .dirty
        .iter()
        .filter(|&&(cx, cy)| !in_inside(cx as f64 * CHUNK_SIZE, cy as f64 * CHUNK_SIZE))
    {
        transaction.execute(
            "INSERT OR IGNORE INTO board_preview_dirty (cx, cy) VALUES (?1, ?2)",
            params![cx, cy],
        )?;
    }

    // An empty board keeps the bounds it had
    match bake.bounds {
        Some(bounds) => transaction.execute(
            "UPDATE board SET baked = ?1, count = ?2, min_x = ?3, min_y = ?4, max_x = ?5, max_y = ?6",
            params![bake.seq, bake.count, f32_stored(bounds[0]), f32_stored(bounds[1]), f32_stored(bounds[2]), f32_stored(bounds[3])],
        )?,
        None => transaction.execute("UPDATE board SET baked = ?1, count = ?2", params![bake.seq, bake.count])?,
    };
    transaction.execute("DELETE FROM brick_change WHERE seq <= ?1", [bake.seq])?;

    if let Some((count, bytes)) = &bake.arrows {
        transaction.execute("DELETE FROM board_arrows", [])?;
        transaction.execute(
            "INSERT INTO board_arrows (rev, count, bytes) VALUES (?1, ?2, ?3)",
            params![bake.seq, count, bytes],
        )?;
        transaction.execute("DELETE FROM arrow_change WHERE seq <= ?1", [bake.seq])?;
    }

    transaction.commit()?;

    Ok(Some(ChunksBaked {
        baked: bake.seq,
        chunks: bake.chunks.len(),
    }))
}

// The bake of the chunks, read and computed in one snapshot; None without a board
fn read_chunk_bake(reader: &mut Connection) -> Result<Option<ChunkBake>, DbError> {
    let snapshot = reader.transaction_with_behavior(TransactionBehavior::Deferred)?;
    let Some(state) = crate::store::read_state(&snapshot)? else {
        return Ok(None);
    };
    let mut bake = ChunkBake {
        version: state.version,
        baked: state.baked,
        seq: state.seq,
        chunks: Vec::new(),
        dirty: BTreeSet::new(),
        count: 0,
        bounds: None,
        arrows: None,
    };

    if state.seq == state.baked {
        return Ok(Some(bake));
    }

    let mut places: BTreeSet<(i64, i64)> = BTreeSet::new();
    {
        let mut statement = snapshot.prepare(
            "SELECT op, from_cx, from_cy, from_cx2, from_cy2, x, y, width, height, coalesce(angle, 0), from_bx, from_by FROM brick_change WHERE seq > ?1",
        )?;
        let mut rows = statement.query([state.baked])?;

        while let Some(row) = rows.next()? {
            let op: i64 = row.get(0)?;
            let from: Option<i64> = row.get(1)?;

            if let (Some(fx), Some(fy)) = (from, row.get::<_, Option<i64>>(2)?) {
                places.insert((fx, fy));
                // A change logged without the bottom-right corner it had takes the chunks right
                // of and below its corner's
                let fx2 = row.get::<_, Option<i64>>(3)?.unwrap_or(fx + 1);
                let fy2 = row.get::<_, Option<i64>>(4)?.unwrap_or(fy + 1);
                // A turned brick's box may start left of or above its corner's chunk (rotation.md)
                let bx = row.get::<_, Option<i64>>(10)?.unwrap_or(fx).min(fx);
                let by = row.get::<_, Option<i64>>(11)?.unwrap_or(fy).min(fy);

                for gy in by..=fy2 {
                    for gx in bx..=fx2 {
                        bake.dirty.insert((gx, gy));
                    }
                }
            }

            if op == 0 {
                let (x, y, width, height, angle): (f64, f64, f64, f64, f64) = (
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                );
                places.insert(chunk_of(x, y));
                // The tiles of the box holding it turned (docs/specs/rotation.md)
                let (left, top, right, bottom) = turned_box(x, y, width, height, angle);
                let (bx, by) = chunk_of(left, top);
                let (cx2, cy2) = chunk_of(right, bottom);

                for gy in by..=cy2 {
                    for gx in bx..=cx2 {
                        bake.dirty.insert((gx, gy));
                    }
                }
            }
        }
    }

    // What a frame that changed holds, at any depth, may be seen more or less for it: it clips or
    // not, or is in another frame that does (docs/specs/layouts-without-limits.md, step 3)
    {
        let mut statement = snapshot.prepare(
            "WITH RECURSIVE held(id) AS (
               SELECT brick_id FROM brick_change WHERE seq > ?1 AND op = 0 AND shape = 5
               UNION SELECT brick.id FROM brick JOIN held ON brick.parent = held.id)
             SELECT x, y, width, height, angle FROM brick WHERE parent IN (SELECT id FROM held)",
        )?;
        let mut rows = statement.query([state.baked])?;

        while let Some(row) = rows.next()? {
            let (left, top, right, bottom) = turned_box(
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            );
            let (bx, by) = chunk_of(left, top);
            let (cx2, cy2) = chunk_of(right, bottom);

            for gy in by..=cy2 {
                for gx in bx..=cx2 {
                    bake.dirty.insert((gx, gy));
                }
            }
        }
    }

    for &(cx, cy) in &places {
        let (ids, bricks) = bricks_in_chunk(&snapshot, cx, cy)?;
        let chunk = if bricks.is_empty() {
            None
        } else {
            Some(bake_chunk(cx, cy, &bricks, &ids)?)
        };
        bake.chunks.push(((cx, cy), chunk));
    }

    // The bounds are the board's alone, an inside's region aside (docs/specs/insides.md); the
    // count is every brick's
    let (count, bounds) = snapshot.query_row(
        "SELECT count(*), min(x) FILTER (WHERE x < ?1 AND y < ?1), min(y) FILTER (WHERE x < ?1 AND y < ?1),
         max(x + width) FILTER (WHERE x < ?1 AND y < ?1), max(y + height) FILTER (WHERE x < ?1 AND y < ?1)
         FROM brick",
        [INSIDE_ORIGIN],
        |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<f64>>(1)?
                    .map(|min_x| -> rusqlite::Result<[f64; 4]> {
                        Ok([min_x, row.get(2)?, row.get(3)?, row.get(4)?])
                    }),
            ))
        },
    )?;
    bake.count = count;
    bake.bounds = bounds.transpose()?;
    bake.arrows = bake_arrows(&snapshot, state.baked, state.seq)?;
    snapshot.commit()?;

    Ok(Some(bake))
}

// A chunk's bricks, read back in drawing order (by order, then id), with their ids
fn bricks_in_chunk(
    connection: &Connection,
    cx: i64,
    cy: i64,
) -> Result<(Vec<u64>, Bricks), DbError> {
    let mut statement = connection.prepare_cached(
        "SELECT id, x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, color, align, points, ord, groups, angle, locked, image,
         (SELECT average FROM image WHERE image.hash = brick.image), inside, inside_scale, layout, look, rich, border_width, text_px,
         font, line_height, shadow, sizing, image_fit, stroke_color, parent, absolute, clip, layout_more, hidden, name, style_more FROM brick
         WHERE cell_y BETWEEN ?2 AND ?2 + ?3 - 1 AND cell_x BETWEEN ?1 AND ?1 + ?3 - 1 ORDER BY ord, id",
    )?;
    let mut rows = statement.query(params![cx * CHUNK_CELLS, cy * CHUNK_CELLS, CHUNK_CELLS])?;
    let mut ids = Vec::new();
    let mut bricks = Bricks::default();

    while let Some(row) = rows.next()? {
        ids.push(row.get::<_, i64>(0)? as u64);
        bricks.x.push(row.get(1)?);
        bricks.y.push(row.get(2)?);
        bricks.width.push(row.get::<_, f64>(3)? as f32);
        bricks.height.push(row.get::<_, f64>(4)? as f32);
        bricks.fill.push(row.get(5)?);
        bricks.border.push(row.get(6)?);
        bricks.dashed.push(row.get(7)?);
        bricks.text.push(row.get(8)?);
        bricks.text_size.push(row.get(9)?);
        bricks.shape.push(row.get(10)?);
        bricks.hand_sized.push(row.get(11)?);
        bricks.color.push(row.get(12)?);
        bricks.align.push(row.get(13)?);
        bricks.points.push(row.get(14)?);
        bricks.order.push(row.get(15)?);
        bricks
            .groups
            .push(groups_from_blob(&row.get::<_, Vec<u8>>(16)?));
        bricks.angle.push(angle_step(row.get(17)?));
        bricks.locked.push(row.get(18)?);
        // An image's hash and its average colour (docs/specs/images.md)
        bricks
            .image
            .push(row.get::<_, Option<String>>(19)?.unwrap_or_default());
        bricks
            .image_average
            .push(row.get::<_, Option<i64>>(20)?.unwrap_or(0) as u32);
        // A frame's inside and its scale (docs/specs/insides.md)
        bricks.inside.push(row.get(21)?);
        bricks.inside_scale.push(row.get::<_, f64>(22)? as f32);
        // A frame's layout (docs/specs/container-layout.md)
        bricks.layout.push(row.get(23)?);
        // A brick's look (docs/specs/shape-settings.md)
        bricks.look.push(row.get(24)?);
        // Whether its text is rich (docs/specs/rich-text.md)
        bricks.rich.push(row.get(25)?);
        // Its border's own width (docs/specs/free-values.md)
        bricks.border_width.push(row.get(26)?);
        // Its text's own size (docs/specs/free-values.md)
        bricks.text_px.push(row.get(27)?);
        // Its POCs' values, a dotted border in `dashed` (docs/specs/figma-like-pocs.md), and its
        // border's own colour (docs/specs/stroke-colour.md)
        bricks.push_extras(
            row.get(28)?,
            row.get(29)?,
            row.get(30)?,
            row.get(31)?,
            row.get(32)?,
            row.get(33)?,
        );
        // Its frame, 0 for none (docs/specs/layouts-without-limits.md)
        bricks.push_parent(
            row.get::<_, Option<i64>>(34)?.unwrap_or(0) as u32,
            row.get(35)?,
            row.get(36)?,
            row.get_ref(37)?.as_str()?,
        );
        // Whether it is hidden, and its name (docs/specs/layers-and-modes.md)
        bricks.push_layer(row.get(38)?, row.get_ref(39)?.as_str()?);
        // What its look says past its columns (docs/specs/inspector-looks.md)
        bricks.push_style(row.get_ref(40)?.as_str()?);
    }

    Ok((ids, bricks))
}

/// bake_preview_again
///
/// Args:    reader: a connection of its own for the snapshot; writer: the board's writing one
/// Returns: whether the preview was baked again (not when it already holds the last bake); its
/// revision the board's `baked` as the snapshot read it
pub fn bake_preview_again(
    reader: &mut Connection,
    writer: &std::sync::Mutex<Connection>,
) -> Result<bool, DbError> {
    let snapshot = reader.transaction_with_behavior(TransactionBehavior::Deferred)?;
    let Some(state) = crate::store::read_state(&snapshot)? else {
        return Ok(false);
    };

    if state.preview_rev >= state.baked {
        return Ok(false);
    }

    let dirty: Vec<(i64, i64)> = snapshot
        .prepare("SELECT cx, cy FROM board_preview_dirty ORDER BY cy, cx")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let stored = snapshot.query_row(
        "SELECT cx, cy, columns, rows, png FROM board_preview",
        [],
        |row| {
            Ok(BakedPreview {
                cx: row.get(0)?,
                cy: row.get(1)?,
                columns: row.get(2)?,
                rows: row.get(3)?,
                png: row.get(4)?,
            })
        },
    )?;
    let paints = crate::colours::board_paints(&snapshot)?;
    let patched = if dirty.is_empty() || fits_finer_tiles(&snapshot, &stored)? {
        None
    } else {
        let bricks = preview_bricks_around(&snapshot, &dirty)?;
        let clips = Clips::read(&snapshot, &bricks.parent)?;

        patch_preview(&stored, &bricks, &clips, &paints, &dirty)?
    };
    let preview = match patched {
        Some(preview) => Some(preview),
        None => {
            let bricks = all_preview_bricks(&snapshot)?;
            let clips = Clips::read(&snapshot, &bricks.parent)?;

            bake_preview(&bricks, &clips, &paints)?
        }
    };
    snapshot.commit()?;

    let Some(preview) = preview else {
        return Ok(false);
    };
    let mut writer = writer
        .lock()
        .map_err(|_| "The writer's lock is poisoned.")?;
    let transaction = writer.transaction_with_behavior(TransactionBehavior::Immediate)?;

    if crate::db::board_version(&transaction)? != Some(state.version) {
        return Ok(false);
    }

    transaction.execute(
        "UPDATE board_preview SET cx = ?1, cy = ?2, columns = ?3, rows = ?4, png = ?5, rev = ?6",
        params![
            preview.cx,
            preview.cy,
            preview.columns,
            preview.rows,
            preview.png,
            state.baked
        ],
    )?;

    for (cx, cy) in &dirty {
        transaction.execute(
            "DELETE FROM board_preview_dirty WHERE cx = ?1 AND cy = ?2",
            params![cx, cy],
        )?;
    }

    transaction.commit()?;

    Ok(true)
}

// Whether the preview stored has the smaller tiles of a wide board while the bricks left span few
// enough chunks for the usual ones (docs/specs/wide-preview.md). The bricks are only read for such
// a preview. False for a board with no brick left, which a whole bake has nothing to show of: its
// tiles are patched empty
fn fits_finer_tiles(connection: &Connection, stored: &BakedPreview) -> Result<bool, DbError> {
    let finest = preview_tile_px(1, 1);

    if preview_tile_px(stored.columns, stored.rows) == finest {
        return Ok(false);
    }

    let bounds: Option<[f64; 4]> = connection.query_row(
        "SELECT min(x), min(y), max(x + width), max(y + height) FROM brick WHERE x < ?1 AND y < ?1",
        [INSIDE_ORIGIN],
        |row| {
            row.get::<_, Option<f64>>(0)?
                .map(|left| Ok([left, row.get(1)?, row.get(2)?, row.get(3)?]))
                .transpose()
        },
    )?;
    let Some([left, top, right, bottom]) = bounds else {
        return Ok(false);
    };
    // As the atlas spans them: a large brick's part past the board's edge has no tile
    let last = (BOARD_EXTENT / CHUNK_SIZE) as i64 - 1;
    let (cx, cy) = chunk_of(left, top);
    let (cx2, cy2) = chunk_of(right, bottom);

    Ok(preview_tile_px(cx2.min(last) - cx + 1, cy2.min(last) - cy + 1) == finest)
}

// The bricks of the chunks given, of the two cells left of and above them and of the cell right of
// and below them (a turned brick reaches at most MAX_REACH from its corner, into the second cell
// on, and overhangs at most half a cell before it; docs/specs/rotation.md), and the large bricks,
// found by their own index, that may reach them from further (docs/specs/layouts-without-limits.md),
// in drawing order (by order, then id), their places, sizes, fills, shapes and angles; a hidden one
// left out
fn preview_bricks_around(
    connection: &Connection,
    places: &[(i64, i64)],
) -> Result<Bricks, DbError> {
    const COLUMNS: &str = "SELECT id, x, y, width, height, fill, shape, color, text_size,
         CASE WHEN shape = 5 OR (shape = 4 AND rich = 1) THEN text ELSE '' END, points, ord, angle,
         look, align, rich, parent, style_more, image,
         (SELECT average FROM image WHERE image.hash = brick.image) FROM brick";
    let mut usual = connection.prepare_cached(&format!(
        "{COLUMNS} WHERE hidden = 0 AND cell_y BETWEEN ?2 * ?3 - 2 AND ?2 * ?3 + ?3 AND cell_x BETWEEN ?1 * ?3 - 2 AND ?1 * ?3 + ?3"
    ))?;
    // A large brick turned reaches as far as its two sides together, right and down, and half the
    // longest left and up
    let mut large = connection.prepare_cached(&format!(
        "{COLUMNS} WHERE hidden = 0 AND (width > 2047 OR height > 2047)
         AND y BETWEEN ?2 * ?3 - 2 * ?4 AND (?2 + 1) * ?3 + ?4 AND x BETWEEN ?1 * ?3 - 2 * ?4 AND (?1 + 1) * ?3 + ?4"
    ))?;
    let mut found: HashMap<i64, PreviewRow> = HashMap::new();

    for &(cx, cy) in places {
        let mut rows = usual.query(params![cx, cy, CHUNK_CELLS])?;
        let mut more = large.query(params![cx, cy, CHUNK_SIZE, MAX_BRICK_SIDE])?;

        while let Some(row) = match rows.next()? {
            Some(row) => Some(row),
            None => more.next()?,
        } {
            found.insert(
                row.get(0)?,
                (
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                    row.get(11)?,
                    row.get(12)?,
                    row.get(13)?,
                    row.get(14)?,
                    row.get(15)?,
                    row.get::<_, Option<u32>>(16)?.unwrap_or(0),
                    row.get(17)?,
                    picture_of(row, 18)?,
                ),
            );
        }
    }

    let mut ids: Vec<&i64> = found.keys().collect();
    ids.sort_by_key(|&id| (found[id].10, *id));
    let mut bricks = Bricks::with_capacity(ids.len());

    for id in ids {
        let (
            x,
            y,
            width,
            height,
            fill,
            shape,
            color,
            text_size,
            title,
            points,
            order,
            angle,
            look,
            align,
            rich,
            parent,
            style,
            picture,
        ) = found[id].clone();
        push_shape(
            &mut bricks,
            (x, y, width, height, angle),
            (fill, shape, color, look),
            (text_size, title, points, align, rich),
            parent,
            &style,
            picture,
        );
        bricks.order.push(order);
        // The preview draws no group
        bricks.groups.push(Vec::new());
    }

    Ok(bricks)
}

// Every brick's place, size, fill, shape and colour (a free text's bar is painted in it), and a
// frame's title and its size (its bar is painted above it), a rich free text's text, alignment
// and flag (its lines' bars are painted in it, docs/specs/rich-text.md), in drawing order; the board's alone,
// an inside's region and the hidden ones aside (docs/specs/insides.md)
fn all_preview_bricks(connection: &Connection) -> Result<Bricks, DbError> {
    let mut statement = connection.prepare(
        "SELECT x, y, width, height, fill, shape, color, text_size,
         CASE WHEN shape = 5 OR (shape = 4 AND rich = 1) THEN text ELSE '' END, points, ord, angle,
         look, align, rich, parent, style_more, image,
         (SELECT average FROM image WHERE image.hash = brick.image) FROM brick
         WHERE x < ?1 AND y < ?1 AND hidden = 0 ORDER BY ord, id",
    )?;
    let mut rows = statement.query([INSIDE_ORIGIN])?;
    let mut bricks = Bricks::default();

    while let Some(row) = rows.next()? {
        push_shape(
            &mut bricks,
            (
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(11)?,
            ),
            (row.get(4)?, row.get(5)?, row.get(6)?, row.get(12)?),
            (
                row.get(7)?,
                row.get(8)?,
                row.get(9)?,
                row.get(13)?,
                row.get(14)?,
            ),
            row.get::<_, Option<u32>>(15)?.unwrap_or(0),
            &row.get::<_, String>(16)?,
            picture_of(row, 17)?,
        );
        bricks.order.push(row.get(10)?);
        bricks.groups.push(Vec::new());
    }

    Ok(bricks)
}

// A brick read for the preview: its place, size, fill, shape and colour, its text's size, a
// frame's title or a rich free text's text (empty for another brick), a stroke's points (empty for
// another brick), its order and its angle, in turns, its look (docs/specs/shape-settings.md), and
// its alignment and rich flag (docs/specs/rich-text.md), the frame it is in, 0 for none, its
// look past its columns (docs/specs/inspector-looks.md), and its picture with its average colour
type PreviewRow = (
    f64,
    f64,
    f64,
    f64,
    u8,
    u8,
    u8,
    u8,
    String,
    Vec<u8>,
    u32,
    f64,
    u32,
    u8,
    u8,
    u32,
    String,
    (String, u32),
);

// A brick's picture and its average colour, from two columns: none for most
fn picture_of(row: &rusqlite::Row, at: usize) -> Result<(String, u32), rusqlite::Error> {
    Ok((
        row.get::<_, Option<String>>(at)?.unwrap_or_default(),
        row.get::<_, Option<i64>>(at + 1)?.unwrap_or(0) as u32,
    ))
}

fn push_shape(
    bricks: &mut Bricks,
    place: (f64, f64, f64, f64, f64),
    paint: (u8, u8, u8, u32),
    title: (u8, String, Vec<u8>, u8, u8),
    parent: u32,
    style: &str,
    (image, average): (String, u32),
) {
    let (x, y, width, height, angle) = place;
    let (fill, shape, color, look) = paint;
    let (text_size, title, points, align, rich) = title;
    bricks.x.push(x);
    bricks.y.push(y);
    bricks.width.push(width as f32);
    bricks.height.push(height as f32);
    bricks.fill.push(fill);
    bricks.border.push(0);
    bricks.dashed.push(0);
    bricks.text_size.push(text_size);
    bricks.align.push(align);
    bricks.shape.push(shape);
    bricks.hand_sized.push(0);
    bricks.color.push(color);
    bricks.text.push(title);
    bricks.points.push(points);
    bricks.angle.push(angle_step(angle));
    // The preview draws no padlock
    bricks.locked.push(0);
    bricks.image.push(image);
    bricks.image_average.push(average);
    bricks.inside.push(0);
    bricks.inside_scale.push(1.0);
    bricks.layout.push(0);
    // The outline and the fill's opacity the preview paints (docs/specs/shape-settings.md)
    bricks.look.push(look);
    // A rich free text's lines and a rich frame's title, painted as their bars
    // (docs/specs/rich-text.md)
    bricks.rich.push(rich);
    bricks.border_width.push(0);
    bricks.text_px.push(0);
    bricks.push_extras(0, 0, 0, 0, 0, None);
    // The frame it is in, whose clips it is seen through (clips.rs)
    bricks.push_parent(parent, 0, 0, "");
    // One hidden is not read for the preview
    bricks.push_layer(0, "");
    bricks.push_style(style);
}
