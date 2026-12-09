// The raster tiles' pixels (docs/specs/board-tiles.md, Geometry), as apps/api's board.raster.ts
// painted them: a tile of level 0 painted from bricks, a tile of level z + 1 reduced from its four
// children. 256 × 256 RGBA pixels, not premultiplied; None for a tile with nothing on it. An
// ellipse (docs/specs/ellipse.md) paints the pixels whose centre lies inside it, and so does a
// diamond (docs/specs/diamond-and-colours.md). A free text (docs/specs/free-text.md) has no fill:
// it paints its box in the Grey fill, the bar a far text is, whatever its colour.

use applied_contracts::brick::{BRICK_FILLS, Bricks, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_TEXT};
use applied_contracts::chunk::CELL_SIZE;
use applied_contracts::numbers::js_round;

/// The side of a tile, in pixels.
pub const TILE_PX: usize = 256;

// Board units a pixel of level 0 covers
const UNITS_PER_PX: f64 = CELL_SIZE / TILE_PX as f64;

const CHANNELS: usize = 4;

// A free text's bar: the Grey fill, already in every preview's palette, so a tile patched later
// finds it there
const TEXT_BAR: u32 = BRICK_FILLS[1];

/// A tile's pixels: TILE_PX × TILE_PX × RGBA.
pub type TilePixels = Vec<u8>;

/// paint_tile
///
/// Args:    bricks: in drawing order, those off the tile clipped; origin_x, origin_y: the board
///          point at the tile's top-left corner
/// Returns: the tile of level 0 there, or None when no brick touches it: each brick's fill over
/// the whole pixels between its rounded edges, one at least, opaque, a later brick over an earlier;
/// for an ellipse or a diamond, those of them whose centre lies in the shape inscribed in these
/// edges
pub fn paint_tile(bricks: &Bricks, origin_x: f64, origin_y: f64) -> Option<TilePixels> {
    let mut pixels: Option<TilePixels> = None;
    let tile = TILE_PX as f64;

    for i in 0..bricks.len() {
        let x = (f64::from(bricks.x[i]) - origin_x) / UNITS_PER_PX;
        let y = (f64::from(bricks.y[i]) - origin_y) / UNITS_PER_PX;
        let width = f64::from(bricks.width[i]) / UNITS_PER_PX;
        let height = f64::from(bricks.height[i]) / UNITS_PER_PX;
        let left = js_round(x);
        let top = js_round(y);
        let right = js_round(x + width).max(left + 1.0);
        let bottom = js_round(y + height).max(top + 1.0);
        let x0 = left.max(0.0);
        let y0 = top.max(0.0);
        let x1 = right.min(tile);
        let y1 = bottom.min(tile);

        if x0 >= x1 || y0 >= y1 {
            continue;
        }

        let color = if bricks.shape.get(i) == Some(&SHAPE_TEXT) {
            TEXT_BAR
        } else {
            BRICK_FILLS
                .get(usize::from(bricks.fill[i]))
                .copied()
                .unwrap_or(BRICK_FILLS[0])
        };
        let rgba = [(color >> 16) as u8, (color >> 8) as u8, color as u8, 255];
        let pixels = pixels.get_or_insert_with(|| vec![0; TILE_PX * TILE_PX * CHANNELS]);
        let ellipse = bricks.shape.get(i) == Some(&SHAPE_ELLIPSE);
        let diamond = bricks.shape.get(i) == Some(&SHAPE_DIAMOND);
        // The shape's centre and half axes, in pixels; its centre pixel is always inside
        let (center_x, center_y) = ((left + right) / 2.0, (top + bottom) / 2.0);
        let (half_x, half_y) = ((right - left) / 2.0, (bottom - top) / 2.0);

        for row in y0 as usize..y1 as usize {
            for column in x0 as usize..x1 as usize {
                if ellipse || diamond {
                    let dx = (column as f64 + 0.5 - center_x) / half_x;
                    let dy = (row as f64 + 0.5 - center_y) / half_y;
                    let outside = if diamond {
                        dx.abs() + dy.abs() > 1.0
                    } else {
                        dx * dx + dy * dy > 1.0
                    };

                    if outside {
                        continue;
                    }
                }

                let at = (row * TILE_PX + column) * CHANNELS;
                pixels[at..at + CHANNELS].copy_from_slice(&rgba);
            }
        }
    }

    pixels
}

/// reduce_tiles
///
/// Args:    children: the four tiles of the level below (top-left, top-right, bottom-left,
///          bottom-right), None when empty
/// Returns: their parent, each pixel the mean of the four it covers (the colour weighted by the
/// opacity), or None when all are empty
pub fn reduce_tiles(children: [Option<&TilePixels>; 4]) -> Option<TilePixels> {
    if children.iter().all(Option::is_none) {
        return None;
    }

    let mut parent = vec![0u8; TILE_PX * TILE_PX * CHANNELS];
    let half = TILE_PX / 2;

    for (quarter, child) in children.iter().enumerate() {
        let Some(child) = child else {
            continue;
        };
        let offset_x = (quarter % 2) * half;
        let offset_y = (quarter / 2) * half;

        for row in 0..half {
            for column in 0..half {
                reduce_pixel(
                    child,
                    column * 2,
                    row * 2,
                    &mut parent,
                    offset_x + column,
                    offset_y + row,
                );
            }
        }
    }

    Some(parent)
}

// One parent pixel from the 2 × 2 child pixels whose top-left one is (x, y)
fn reduce_pixel(
    child: &[u8],
    x: usize,
    y: usize,
    parent: &mut [u8],
    parent_x: usize,
    parent_y: usize,
) {
    let top_left = (y * TILE_PX + x) * CHANNELS;
    let bottom_left = top_left + TILE_PX * CHANNELS;
    let a = [
        f64::from(child[top_left + 3]),
        f64::from(child[top_left + CHANNELS + 3]),
        f64::from(child[bottom_left + 3]),
        f64::from(child[bottom_left + CHANNELS + 3]),
    ];
    let alpha = a[0] + a[1] + a[2] + a[3];

    if alpha == 0.0 {
        return;
    }

    let target = (parent_y * TILE_PX + parent_x) * CHANNELS;

    for c in 0..3 {
        let sum = f64::from(child[top_left + c]) * a[0]
            + f64::from(child[top_left + CHANNELS + c]) * a[1]
            + f64::from(child[bottom_left + c]) * a[2]
            + f64::from(child[bottom_left + CHANNELS + c]) * a[3];
        parent[target + c] = js_round(sum / alpha) as u8;
    }

    parent[target + 3] = js_round(alpha / 4.0) as u8;
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::Brick;

    #[test]
    fn paints_a_brick_and_reduces_it() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 80.0,
            height: 40.0,
            fill: 2,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, 0.0, 0.0).unwrap();
        assert_eq!(&tile[0..4], &[0xdc, 0xe8, 0xff, 255]);
        assert_eq!(tile[(4 * TILE_PX + 9) * 4 + 3], 255);
        assert_eq!(tile[(5 * TILE_PX + 10) * 4 + 3], 0);
        assert!(paint_tile(&bricks, 4096.0, 0.0).is_none());
        let parent = reduce_tiles([Some(&tile), None, None, None]).unwrap();
        assert_eq!(&parent[0..4], &[0xdc, 0xe8, 0xff, 255]);
        assert!(reduce_tiles([None, None, None, None]).is_none());
    }

    #[test]
    fn paints_an_ellipse_without_its_corners() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 160.0,
            height: 80.0,
            fill: 2,
            shape: SHAPE_ELLIPSE,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, 0.0, 0.0).unwrap();
        // 20 × 10 pixels: the corner is empty, the centre and the middle of each side painted
        assert_eq!(tile[3], 0);
        assert_eq!(tile[(5 * TILE_PX + 10) * 4 + 3], 255);
        assert_eq!(tile[(5 * TILE_PX) * 4 + 3], 255);
        assert_eq!(tile[10 * 4 + 3], 255);
    }

    #[test]
    fn paints_a_diamond_without_its_corners_or_the_middle_of_its_quarters() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            width: 160.0,
            height: 80.0,
            fill: 2,
            shape: SHAPE_DIAMOND,
            ..Brick::default()
        });
        let tile = paint_tile(&bricks, 0.0, 0.0).unwrap();
        // 20 × 10 pixels: the centre painted, the corner empty, and the point a quarter in from
        // the top-left corner too (inside an ellipse, outside the diamond)
        assert_eq!(tile[(5 * TILE_PX + 10) * 4 + 3], 255);
        assert_eq!(tile[3], 0);
        assert_eq!(tile[(TILE_PX + 3) * 4 + 3], 0);
    }
}
