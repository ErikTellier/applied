// A small table of a whiteboard laid out and painted by the server (docs/specs/one-simple-app.md, items 21 and
// 22), for its thumbnails, its pictures and the sizes an agent's table takes: where its cells lie, their
// words, their fills and the lines between them, as the board draws them (apps/web, grid-layout.ts).

use applied_contracts::brick::{MAX_BRICK_SIDE, font_of, text_units};
use applied_contracts::grid::{Grid, column_align, read_grid};

use crate::lettering::{TextFont, TextLayout, face_of, line_ratio, paint_text, wrapped};

/// The space beside a cell's words, and over and under them, in board units.
const CELL_PAD_X: f64 = 12.0;
const CELL_PAD_Y: f64 = 7.5;

/// The fill of the head's cells that have none of their own, and the head's weight.
const HEAD_FILL: u8 = 1;
const HEAD_WEIGHT: u8 = 2;

/// How much of its colour a line between the cells keeps, and its corners' radius (grid-layout.ts).
const LINES_FADE: f64 = 0.4;
const CORNER: f64 = 8.0;

/// How far the fills go under the border's inner edge, so that nothing shows between them.
const UNDER_BORDER: f64 = 0.5;

/// GridPlaces
///
/// Usage:  where a grid's cells lie in its brick, in board units: its columns' edges and its rows', the height
///         its rows need, and each cell's words wrapped in its column.
pub struct GridPlaces {
    pub xs: Vec<f64>,
    pub ys: Vec<f64>,
    pub needed: f64,
    pub lines: Vec<Vec<Vec<String>>>,
}

fn grid_face(font: u8, head: bool) -> usize {
    let font = if head {
        font_of(font & 3, HEAD_WEIGHT)
    } else {
        font
    };
    face_of(font, false, false, false)
}

/// place_grid
///
/// Args:    grid; size: its text's size code; font: its font and line height; width, height: its brick's
/// Returns: where its cells lie, None when a face cannot be read
pub fn place_grid(
    grid: &Grid,
    size: u8,
    font: TextFont,
    width: f64,
    height: f64,
) -> Option<GridPlaces> {
    let font_size = text_units(size);
    let total: f64 = (grid.columns.iter())
        .map(|column| f64::from(column.width))
        .sum();
    let mut xs = vec![0.0];

    for column in &grid.columns {
        xs.push(xs[xs.len() - 1] + f64::from(column.width) / total * width);
    }

    let mut lines = Vec::with_capacity(grid.rows.len());
    let mut heights = Vec::with_capacity(grid.rows.len());

    for (r, row) in grid.rows.iter().enumerate() {
        let face = grid_face(font.font, r == 0);
        let mut most = 1;
        let mut cells = Vec::with_capacity(row.len());

        for (c, cell) in row.iter().enumerate() {
            let room = (xs[c + 1] - xs[c] - 2.0 * CELL_PAD_X).max(0.0) / font_size;
            let words = wrapped(face, &cell.text, room)?;
            most = most.max(words.len());
            cells.push(words);
        }

        lines.push(cells);
        heights.push(most as f64 * font_size * line_ratio(font.line_height) + 2.0 * CELL_PAD_Y);
    }

    let needed: f64 = heights.iter().sum();
    let more = (height - needed).max(0.0) / heights.len() as f64;
    let mut ys = vec![0.0];

    for one in heights {
        ys.push(ys[ys.len() - 1] + one + more);
    }

    Some(GridPlaces {
        xs,
        ys,
        needed,
        lines,
    })
}

/// grid_height
///
/// Args:    text: a grid's; size, font: its text's; width: its brick's
/// Returns: how tall its brick is, its rows' height (text-layout.ts, textHeight); None for a text that is no
///          grid, or when a face cannot be read
pub fn grid_height(text: &str, size: u8, font: TextFont, width: f64) -> Option<f64> {
    let needed = place_grid(&read_grid(text)?, size, font, width, 0.0)?.needed;
    Some(needed.ceil().clamp(1.0, MAX_BRICK_SIDE))
}

/// GridInks
///
/// Usage:  what a grid is painted in: its words' colour, its lines', and a paint's as a fill; and its border's width
///         in board units, over which nothing of it goes.
pub struct GridInks<F: Fn(u8) -> [u8; 4]> {
    pub text: [u8; 4],
    pub line: [u8; 4],
    pub fill: F,
    pub border: f64,
}

/// paint_grid
///
/// Args:    text: a grid's; size, font: its text's; place: its box, in pixels; scale: pixels a board unit;
///          readable: whether its words are written; inks; blend: called with a pixel, a colour and its share
/// Returns: whether the text is a grid, painted
pub fn paint_grid<F: Fn(u8) -> [u8; 4]>(
    text: &str,
    (size, font): (u8, TextFont),
    (x, y, width, height): (f64, f64, f64, f64),
    scale: f64,
    readable: bool,
    inks: &GridInks<F>,
    blend: &mut impl FnMut(i64, i64, [u8; 4], f64),
) -> bool {
    let Some(grid) = read_grid(text) else {
        return false;
    };
    let Some(places) = place_grid(&grid, size, font, width / scale, height / scale) else {
        return false;
    };
    // Under the border, as grid-layout.ts keeps it
    let edge = ((inks.border - UNDER_BORDER).max(1.0) * scale).max(1.0);
    let radius = CORNER * scale;
    // Within the round corners of the border's inside
    let within = |column: i64, row: i64| {
        let (px, py) = (column as f64 + 0.5 - x, row as f64 + 0.5 - y);
        let dx = (radius - px).max(px - (width - radius)).max(0.0);
        let dy = (radius - py).max(py - (height - radius)).max(0.0);
        (dx == 0.0 && dy == 0.0) || dx.hypot(dy) <= radius - edge
    };
    let mut rect = |left: f64, top: f64, right: f64, bottom: f64, ink: [u8; 4], share: f64| {
        let (left, right) = (left.max(x + edge), right.min(x + width - edge));
        let (top, bottom) = (top.max(y + edge), bottom.min(y + height - edge));

        for row in top.round() as i64..bottom.round() as i64 {
            for column in left.round() as i64..right.round() as i64 {
                if within(column, row) {
                    blend(column, row, ink, share);
                }
            }
        }
    };

    for (r, row) in grid.rows.iter().enumerate() {
        for (c, cell) in row.iter().enumerate() {
            if let Some(fill) = cell.fill.or((r == 0).then_some(HEAD_FILL)) {
                rect(
                    x + places.xs[c] * scale,
                    y + places.ys[r] * scale,
                    x + places.xs[c + 1] * scale,
                    y + places.ys[r + 1] * scale,
                    (inks.fill)(fill),
                    1.0,
                );
            }
        }
    }

    // A line thinner than a pixel is a pixel wide, lighter
    let thick = scale.round().max(1.0);
    let share = LINES_FADE * scale.clamp(0.25, 1.0);

    for at in &places.xs[1..places.xs.len() - 1] {
        let left = (x + at * scale - thick / 2.0).round();
        rect(left, y, left + thick, y + height, inks.line, share);
    }

    for at in &places.ys[1..places.ys.len() - 1] {
        let top = (y + at * scale - thick / 2.0).round();
        rect(x, top, x + width, top + thick, inks.line, share);
    }

    if !readable {
        return true;
    }

    let font_size = text_units(size);

    for (c, _) in grid.columns.iter().enumerate() {
        let align = column_align(&grid, c);

        for (r, row) in places.lines.iter().enumerate() {
            if row[c].is_empty() {
                continue;
            }

            let layout = TextLayout {
                lines: row[c].clone(),
                face: grid_face(font.font, r == 0),
                font_size,
                line_height: font_size * line_ratio(font.line_height),
                align,
                room: places.xs[c + 1] - places.xs[c] - 2.0 * CELL_PAD_X,
                offset_y: 0.0,
                spacing: 0.0,
            };
            let centre = (
                x + (places.xs[c] + places.xs[c + 1]) / 2.0 * scale,
                y + (places.ys[r] + places.ys[r + 1]) / 2.0 * scale,
            );
            paint_text(&layout, centre, scale, |column, row, coverage| {
                blend(column, row, inks.text, f64::from(coverage));
            });
        }
    }

    true
}

#[cfg(test)]
mod tests {
    use super::*;

    const COSTS: &str = "\u{E00A}191 130 110;4.0=4\nPart\tSupplier\tPrice\n4 motors\tTurnigy\t96 €\nCamera\tSony\t410 €\nBattery\tTattu\t148 €\nTotal\t\t654 €";

    #[test]
    fn a_grid_is_as_tall_as_its_rows_and_grows_where_a_cell_wraps() {
        let font = TextFont::default();
        // Five rows of a line of 20 and 15 around it, as the board has them
        assert_eq!(grid_height(COSTS, 1, font, 431.0), Some(175.0));
        assert!(grid_height(COSTS, 1, font, 150.0) > Some(175.0));
        assert_eq!(grid_height("Part", 1, font, 431.0), None);
    }

    #[test]
    fn paints_its_fills_its_lines_and_its_words() {
        let inks = GridInks {
            text: [0, 0, 0, 255],
            line: [90, 90, 90, 255],
            fill: |paint| [paint, 0, 0, 255],
            border: 1.5,
        };
        let mut seen = std::collections::HashMap::new();
        let painted = paint_grid(
            COSTS,
            (1, TextFont::default()),
            (0.0, 0.0, 431.0, 175.0),
            1.0,
            true,
            &inks,
            &mut |x, y, ink, _| {
                seen.insert((x, y), ink);
            },
        );

        assert!(painted);
        assert_eq!(seen.get(&(150, 5)), Some(&[1, 0, 0, 255]));
        assert_eq!(seen.get(&(150, 160)), Some(&[4, 0, 0, 255]));
        assert_eq!(seen.get(&(191, 60)), Some(&[90, 90, 90, 255]));
        // Its round corner is left
        assert_eq!(seen.get(&(1, 1)), None);
        // The numbers at the right of their column, nothing at its left
        assert!((400..419).any(|x| seen.contains_key(&(x, 52))));
        assert!(!(325..370).any(|x| seen.contains_key(&(x, 52))));
    }

    #[test]
    fn paints_nothing_over_a_thick_border() {
        let inks = GridInks {
            text: [0, 0, 0, 255],
            line: [90, 90, 90, 255],
            fill: |paint| [paint, 0, 0, 255],
            border: 12.0,
        };
        let mut seen = std::collections::HashSet::new();
        paint_grid(
            COSTS,
            (1, TextFont::default()),
            (0.0, 0.0, 431.0, 175.0),
            1.0,
            false,
            &inks,
            &mut |x, y, _, _| {
                seen.insert((x, y));
            },
        );

        assert!(seen.contains(&(20, 14)));
        assert!((seen.iter()).all(|(x, y)| (11..420).contains(x) && (11..164).contains(y)));
    }
}
