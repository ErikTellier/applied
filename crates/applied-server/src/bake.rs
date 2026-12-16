// Baking the board (docs/specs/engine-optimisation.md, Baked assets), as apps/api's board.bake.ts
// baked it: the bricks sorted into chunks of 16 × 16 cells in drawing order (chunks row by row,
// id order within one), each chunk encoded then gzipped; and the preview atlas, every chunk's
// preview tile (its 256 level-0 tiles reduced three times, then joined) laid in one image encoded
// as one indexed PNG. A board past 8 chunks on an axis has tiles of half the side, so that the
// image never passes MAX_ATLAS_PX whatever the board (docs/specs/wide-preview.md).

use std::collections::{BTreeMap, HashMap};
use std::io::Write;

use applied_contracts::brick::{Bricks, MAX_USUAL_SIDE, Paints, angle_of, in_inside, turned_box};
use applied_contracts::change::BOARD_EXTENT;
use applied_contracts::chunk::{
    CELL_SIZE, CHUNK_CELLS, CHUNK_SIZE, PREVIEW_TILE_PX, cell_of, chunk_of, encode_chunk,
};
use flate2::Compression;
use flate2::write::GzEncoder;

use crate::clips::Clips;
use crate::db::DbError;
use crate::palette::{to_given_palette, to_preview_image};
use crate::png::{FAST, SMALLEST, decode_png, encode_png};
use crate::raster::{TILE_PX, TilePixels, paint_tile, reduce_tiles};

const CHANNELS: usize = 4;

/// The side of the preview atlas at most, in pixels.
pub const MAX_ATLAS_PX: usize = 4096;

// The side of a chunk's tile on a board too wide for PREVIEW_TILE_PX: the 16 chunks a side a board
// may have, the most there can be, fill MAX_ATLAS_PX
const WIDE_TILE_PX: usize = PREVIEW_TILE_PX / 2;

/// preview_tile_px
///
/// Args:    columns, rows: the chunks a preview spans
/// Returns: its tiles' side in pixels, halved once the atlas would exceed MAX_ATLAS_PX
pub fn preview_tile_px(columns: i64, rows: i64) -> usize {
    if columns.max(rows) as usize * PREVIEW_TILE_PX <= MAX_ATLAS_PX {
        PREVIEW_TILE_PX
    } else {
        WIDE_TILE_PX
    }
}

/// BakedChunk
///
/// Usage:  a row of board_chunk: its place, its count, its bytes gzipped.
#[derive(Clone, Debug)]
pub struct BakedChunk {
    pub cx: i64,
    pub cy: i64,
    pub count: usize,
    pub bytes: Vec<u8>,
}

/// BakedPreview
///
/// Usage:  the row of board_preview: columns × rows tiles, the one at its top-left that of chunk
/// (cx, cy), as one PNG. A tile's side is the image's width over its columns.
#[derive(Clone, Debug)]
pub struct BakedPreview {
    pub cx: i64,
    pub cy: i64,
    pub columns: i64,
    pub rows: i64,
    pub png: Vec<u8>,
}

/// ChunkOfBricks
///
/// Usage:  a chunk and the indices of its bricks in the board, in drawing order.
pub struct ChunkOfBricks {
    pub cx: i64,
    pub cy: i64,
    pub indices: Vec<u32>,
}

/// sort_into_chunks
///
/// Args:    bricks: the board, in id order
/// Returns: its non-empty chunks, row by row (cy, then cx), each with its bricks in id order
pub fn sort_into_chunks(bricks: &Bricks) -> Vec<ChunkOfBricks> {
    let mut groups: BTreeMap<(i64, i64), Vec<u32>> = BTreeMap::new();

    for i in 0..bricks.len() {
        let (cx, cy) = chunk_of(bricks.x[i], bricks.y[i]);
        groups.entry((cy, cx)).or_default().push(i as u32);
    }

    // Each chunk in drawing order: by order, then id (docs/specs/stacking-order.md)
    groups
        .into_iter()
        .map(|((cy, cx), mut indices)| {
            indices.sort_by_key(|&i| (bricks.order.get(i as usize).copied().unwrap_or(0), i));
            ChunkOfBricks { cx, cy, indices }
        })
        .collect()
}

/// bake_board
///
/// Args:    bricks: the board, in id order (the seed gives them ids 1, 2, 3…)
/// Returns: its chunks and its preview atlas (for no brick, chunk (0, 0)'s tile, the background
/// alone)
pub fn bake_board(bricks: &Bricks) -> Result<(Vec<BakedChunk>, BakedPreview), DbError> {
    let chunks = sort_into_chunks(bricks);
    let cells = cells_in_drawing_order(bricks, &chunks);
    let mut baked = Vec::with_capacity(chunks.len());

    for chunk in &chunks {
        let ids: Vec<u64> = chunk.indices.iter().map(|&i| u64::from(i) + 1).collect();
        baked.push(bake_chunk(
            chunk.cx,
            chunk.cy,
            &bricks.subset(&chunk.indices),
            &ids,
        )?);
    }

    // A board of no brick, or of bricks in insides' regions alone, has a blank preview
    let mut places = preview_chunks(bricks);

    if places.is_empty() {
        places.push((0, 0));
    }

    let clips = Clips::of_board(bricks);
    // A board baked whole is a new one, painted in the theme's colours: it holds none of its own
    let preview = preview_atlas(bricks, &clips, &Paints::default(), &cells, &places)?
        .ok_or("The bake gave no preview.")?;

    Ok((baked, preview))
}

/// bake_chunk
///
/// Args:    cx, cy: a chunk; bricks: its bricks in id order (one at least); ids: theirs
/// Returns: the chunk encoded and gzipped, the same for the seed and the bakes of the changes
pub fn bake_chunk(cx: i64, cy: i64, bricks: &Bricks, ids: &[u64]) -> Result<BakedChunk, DbError> {
    Ok(BakedChunk {
        cx,
        cy,
        count: bricks.len(),
        bytes: gzip(&encode_chunk(cx, cy, bricks, ids)?, 9)?,
    })
}

/// gzip
///
/// Args:    bytes; level: 0 to 9
/// Returns: them gzipped
pub fn gzip(bytes: &[u8], level: u32) -> Result<Vec<u8>, DbError> {
    let mut encoder = GzEncoder::new(Vec::with_capacity(bytes.len() / 2), Compression::new(level));
    encoder.write_all(bytes)?;

    Ok(encoder.finish()?)
}

/// bake_preview
///
/// Args:    bricks: the board, in id order (their places, sizes and fills read); clips: theirs
/// (clips.rs); paints: its colours (docs/specs/free-values.md)
/// Returns: its preview atlas, None for no brick
pub fn bake_preview(
    bricks: &Bricks,
    clips: &Clips,
    paints: &Paints,
) -> Result<Option<BakedPreview>, DbError> {
    let cells = cells_in_drawing_order(bricks, &sort_into_chunks(bricks));

    preview_atlas(bricks, clips, paints, &cells, &preview_chunks(bricks))
}

/// patch_preview
///
/// Args:
///   - preview: the atlas as baked last
///   - bricks:  in id order, the bricks of the chunks given and of those left, above and
///     above-left of them
///   - clips:   theirs (clips.rs)
///   - paints:  the board's colours (docs/specs/free-values.md)
///   - places:  the chunks whose tile to paint again
///
/// Returns: the atlas with those tiles painted again, the colours it lacks added while there is
/// room; None when a tile with something on it falls outside the atlas (the board grew), or when the
/// atlas is an opaque one of before (docs/specs/page-settings.md)
pub fn patch_preview(
    preview: &BakedPreview,
    bricks: &Bricks,
    clips: &Clips,
    paints: &Paints,
    places: &[(i64, i64)],
) -> Result<Option<BakedPreview>, DbError> {
    let cells = cells_in_drawing_order(bricks, &sort_into_chunks(bricks));
    let (mut image, width, height) = decode_png(&preview.png)?;

    if image.alphas.is_empty() {
        return Ok(None);
    }

    // The side the tiles were baked at
    let side = width / preview.columns as usize;
    let empty = vec![0u8; side * side * CHANNELS];
    let edge = (BOARD_EXTENT / CHUNK_SIZE) as i64;

    for &(cx, cy) in places {
        // Past the board's edge, where a large brick may reach: the atlas has no tile there
        if cx >= edge || cy >= edge {
            continue;
        }

        let tile = preview_tile(bricks, clips, paints, &cells, cx, cy, side);
        let column = cx - preview.cx;
        let row = cy - preview.cy;

        if column < 0 || column >= preview.columns || row < 0 || row >= preview.rows {
            if tile.is_some() {
                return Ok(None);
            }

            continue;
        }

        let painted = to_given_palette(tile.as_ref().unwrap_or(&empty), &image);
        image.palette = painted.palette;
        image.alphas = painted.alphas;

        for y in 0..side {
            let to = (row as usize * side + y) * width + column as usize * side;
            image.indices[to..to + side]
                .copy_from_slice(&painted.indices[y * side..(y + 1) * side]);
        }
    }

    let png = encode_png(&image, width, height, FAST)?;

    Ok(Some(BakedPreview {
        png,
        ..preview.clone()
    }))
}

// The atlas: the rectangle of chunks spanning the places, each one's tile at its place, the rest
// seen through (the page's background shows under it); None when there is no place
fn preview_atlas(
    bricks: &Bricks,
    clips: &Clips,
    paints: &Paints,
    cells: &Cells,
    places: &[(i64, i64)],
) -> Result<Option<BakedPreview>, DbError> {
    let (Some(cx), Some(cy)) = (
        places.iter().map(|p| p.0).min(),
        places.iter().map(|p| p.1).min(),
    ) else {
        return Ok(None);
    };
    let columns = places.iter().map(|p| p.0).max().unwrap_or(cx) - cx + 1;
    let rows = places.iter().map(|p| p.1).max().unwrap_or(cy) - cy + 1;
    let side = preview_tile_px(columns, rows);
    let width = columns as usize * side;
    let height = rows as usize * side;

    let mut atlas = vec![0u8; width * height * CHANNELS];

    for &(px, py) in places {
        let Some(tile) = preview_tile(bricks, clips, paints, cells, px, py, side) else {
            continue;
        };

        for row in 0..side {
            let to =
                (((py - cy) as usize * side + row) * width + (px - cx) as usize * side) * CHANNELS;
            atlas[to..to + side * CHANNELS]
                .copy_from_slice(&tile[row * side * CHANNELS..(row + 1) * side * CHANNELS]);
        }
    }

    let png = encode_png(&to_preview_image(&atlas), width, height, SMALLEST)?;

    Ok(Some(BakedPreview {
        cx,
        cy,
        columns,
        rows,
        png,
    }))
}

// The chunks a preview tile shows something on, row by row: those every brick's rectangle meets,
// a brick of an inside's region aside (the preview shows the board alone; docs/specs/insides.md)
fn preview_chunks(bricks: &Bricks) -> Vec<(i64, i64)> {
    let mut places: BTreeMap<(i64, i64), ()> = BTreeMap::new();

    for i in 0..bricks.len() {
        let x = bricks.x[i];
        let y = bricks.y[i];

        if in_inside(x, y) {
            continue;
        }

        let first = chunk_of(x, y);
        let last = chunk_of(
            x + f64::from(bricks.width[i]),
            y + f64::from(bricks.height[i]),
        );

        // A large brick may reach past the board's edge: the atlas stops there
        let edge = (BOARD_EXTENT / CHUNK_SIZE) as i64 - 1;

        for cy in first.1..=last.1.min(edge) {
            for cx in first.0..=last.0.min(edge) {
                places.insert((cy, cx), ());
            }
        }
    }

    places.into_keys().map(|(cy, cx)| (cx, cy)).collect()
}

// A chunk's preview tile: each of its 256 cells painted at level 0 with the bricks that may reach
// it (its own, those of the cells left and above, and the large ones over it), in drawing order,
// reduced until the tiles left make `side_px` a side, then joined; None when nothing lies on it
fn preview_tile(
    bricks: &Bricks,
    clips: &Clips,
    paints: &Paints,
    cells: &Cells,
    cx: i64,
    cy: i64,
    side_px: usize,
) -> Option<TilePixels> {
    let side = CHUNK_CELLS as usize;
    let mut level: Vec<Option<TilePixels>> = Vec::with_capacity(side * side);

    for row in 0..CHUNK_CELLS {
        for column in 0..CHUNK_CELLS {
            let gx = cx * CHUNK_CELLS + column;
            let gy = cy * CHUNK_CELLS + row;
            // Every large brick that meets the cell, wherever it starts
            let mut reaching = cells.large.get(&(gx, gy)).cloned().unwrap_or_default();

            for key in [(gx - 1, gy - 1), (gx, gy - 1), (gx - 1, gy), (gx, gy)] {
                if let Some(list) = cells.by_key.get(&key) {
                    reaching.extend_from_slice(list);
                }
            }

            if reaching.is_empty() {
                level.push(None);
                continue;
            }

            reaching.sort_by_key(|&i| cells.rank[i as usize]);
            level.push(paint_tile(
                &bricks.subset_shapes(&reaching),
                &clips.picked(&reaching),
                paints,
                gx as f64 * CELL_SIZE,
                gy as f64 * CELL_SIZE,
            ));
        }
    }

    let mut size = side;

    while size > side_px / TILE_PX {
        let half = size / 2;
        let mut above = Vec::with_capacity(half * half);

        for row in 0..half {
            for column in 0..half {
                let at = |r: usize, c: usize| level[r * size + c].as_ref();
                above.push(reduce_tiles([
                    at(row * 2, column * 2),
                    at(row * 2, column * 2 + 1),
                    at(row * 2 + 1, column * 2),
                    at(row * 2 + 1, column * 2 + 1),
                ]));
            }
        }

        level = above;
        size = half;
    }

    join_tiles(&level, size)
}

// Tiles of TILE_PX, `size` a side row after row, joined into one; None when all are empty
fn join_tiles(tiles: &[Option<TilePixels>], size: usize) -> Option<TilePixels> {
    if tiles.iter().all(Option::is_none) {
        return None;
    }

    let side = size * TILE_PX;
    let mut joined = vec![0u8; side * side * CHANNELS];

    for (index, tile) in tiles.iter().enumerate() {
        let Some(tile) = tile else {
            continue;
        };
        let (ty, tx) = (index / size, index % size);

        for y in 0..TILE_PX {
            let to = ((ty * TILE_PX + y) * side + tx * TILE_PX) * CHANNELS;
            joined[to..to + TILE_PX * CHANNELS]
                .copy_from_slice(&tile[y * TILE_PX * CHANNELS..(y + 1) * TILE_PX * CHANNELS]);
        }
    }

    Some(joined)
}

// The board's bricks by cell, each list in drawing order, and each brick's rank in that order. A
// brick is listed in its corner's cell; a large one, which reaches past the next cell, is listed
// apart in every cell its box meets (docs/specs/layouts-without-limits.md)
struct Cells {
    by_key: HashMap<(i64, i64), Vec<u32>>,
    large: HashMap<(i64, i64), Vec<u32>>,
    rank: Vec<u32>,
}

fn cells_in_drawing_order(bricks: &Bricks, chunks: &[ChunkOfBricks]) -> Cells {
    let mut by_key: HashMap<(i64, i64), Vec<u32>> = HashMap::new();
    let mut large: HashMap<(i64, i64), Vec<u32>> = HashMap::new();
    let mut rank = vec![0u32; bricks.len()];
    let mut next = 0u32;
    // The whole board by order, then id: the preview paints a brick over those below it
    let mut drawn: Vec<u32> = chunks
        .iter()
        .flat_map(|chunk| chunk.indices.iter().copied())
        .collect();
    drawn.sort_by_key(|&i| (bricks.order.get(i as usize).copied().unwrap_or(0), i));

    {
        for &i in &drawn {
            let at = i as usize;
            let (x, y) = (bricks.x[at], bricks.y[at]);
            let (width, height) = (f64::from(bricks.width[at]), f64::from(bricks.height[at]));

            if width.max(height) > MAX_USUAL_SIDE {
                let angle = angle_of(bricks.angle.get(at).copied().unwrap_or(0));
                let (left, top, right, bottom) = turned_box(x, y, width, height, angle);

                for cell_y in cell_of(top)..=cell_of(bottom) {
                    for cell_x in cell_of(left)..=cell_of(right) {
                        large.entry((cell_x, cell_y)).or_default().push(i);
                    }
                }
            } else {
                by_key.entry((cell_of(x), cell_of(y))).or_default().push(i);
            }

            rank[i as usize] = next;
            next += 1;
        }
    }

    Cells {
        by_key,
        large,
        rank,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::Brick;
    use applied_contracts::chunk::{BOARD_BACKGROUND, decode_chunk};
    use std::io::Read;

    fn brick(x: f64, y: f64, fill: u8) -> Brick {
        Brick {
            x,
            y,
            width: 160.0,
            height: 80.0,
            fill,
            border: 1,
            text: "a".into(),
            ..Brick::default()
        }
    }

    fn gunzip(bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        flate2::read::GzDecoder::new(bytes)
            .read_to_end(&mut out)
            .unwrap();
        out
    }

    #[test]
    fn sorts_bricks_into_chunks_row_by_row_and_bakes_a_preview() {
        let mut bricks = Bricks::default();
        bricks.push(&brick(40_000.0, 10.0, 2));
        bricks.push(&brick(10.0, 40_000.0, 3));
        bricks.push(&brick(20.0, 30.0, 4));
        let (chunks, preview) = bake_board(&bricks).unwrap();
        let places: Vec<(i64, i64)> = chunks.iter().map(|c| (c.cx, c.cy)).collect();
        assert_eq!(places, vec![(0, 0), (1, 0), (0, 1)]);
        let first = decode_chunk(&gunzip(&chunks[0].bytes)).unwrap();
        assert_eq!(first.ids, vec![3]);
        assert_eq!(
            (preview.cx, preview.cy, preview.columns, preview.rows),
            (0, 0, 2, 2)
        );
        let (image, width, height) = decode_png(&preview.png).unwrap();
        assert_eq!((width, height), (1024, 1024));
        assert!(image.palette.len() >= 6);
    }

    #[test]
    fn patches_a_tile_as_the_whole_bake_paints_it() {
        let mut bricks = Bricks::default();
        bricks.push(&brick(10.0, 10.0, 2));
        bricks.push(&brick(40_000.0, 40_000.0, 3));
        let (_, preview) = bake_board(&bricks).unwrap();
        let mut moved = bricks.clone();
        moved.x[0] = 5_000.0;
        let paints = Paints::default();
        let patched = patch_preview(&preview, &moved, &Clips::default(), &paints, &[(0, 0)])
            .unwrap()
            .unwrap();
        let whole = bake_preview(&moved, &Clips::default(), &paints)
            .unwrap()
            .unwrap();
        let (a, _, _) = decode_png(&patched.png).unwrap();
        let (b, _, _) = decode_png(&whole.png).unwrap();
        let (a_looks, b_looks) = (a.over(BOARD_BACKGROUND), b.over(BOARD_BACKGROUND));
        let colour = |looks: &[u8], index: u8| {
            let k = usize::from(index) * 3;
            looks[k..k + 3].to_vec()
        };
        for i in (0..a.indices.len()).step_by(997) {
            assert_eq!(
                colour(&a_looks, a.indices[i]),
                colour(&b_looks, b.indices[i])
            );
        }
        let mut far = bricks.clone();
        far.x[0] = 200_000.0;
        assert!(
            patch_preview(
                &preview,
                &far,
                &Clips::default(),
                &Paints::default(),
                &[(6, 0)]
            )
            .unwrap()
            .is_none()
        );
    }
}
