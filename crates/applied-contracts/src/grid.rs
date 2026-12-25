// A small table of a whiteboard (docs/specs/one-simple-app.md, items 21 and 22): one brick, its cells in
// its text, read and written as packages/contracts/src/board.grid.ts reads and writes it: a mark nobody
// types, its columns' widths and alignments, the fills of its cells, then a line a row, its cells apart by
// tabs. The first row is its head. The shared cases are fixtures/grids.json.

use crate::brick::{ALIGN_LEFT, ALIGN_RIGHT, MAX_PAINT};

/// What a grid's text starts with.
pub const GRID_MARK: char = '\u{E00A}';

/// The most columns and rows of a grid, its head with them.
pub const MAX_GRID_COLUMNS: usize = 50;
pub const MAX_GRID_ROWS: usize = 500;

/// The longest text of a cell and of a whole grid, in characters.
pub const MAX_CELL_LENGTH: usize = 1000;
pub const MAX_GRID_LENGTH: usize = 100_000;

/// The least and the most a column is wide, in board units.
pub const MIN_COLUMN_WIDTH: u32 = 24;
pub const MAX_COLUMN_WIDTH: u32 = 2000;

/// GridColumn
///
/// Usage:  a column: its width in board units, and its alignment (ALIGN_*), None for one that follows what
/// it holds: at the right for numbers alone, else at the left.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GridColumn {
    pub width: u32,
    pub align: Option<u8>,
}

/// A cell: its words, on one line, and its fill, a paint, None for none of its own.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct GridCell {
    pub text: String,
    pub fill: Option<u8>,
}

/// A grid: its columns, then its rows, the first its head, each with a cell a column.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Grid {
    pub columns: Vec<GridColumn>,
    pub rows: Vec<Vec<GridCell>>,
}

// The characters of Unicode's private use, which mark a formula, a link or a grid (rich_text.rs): none is in a cell,
// whose words are plain, so nothing that looks for them in the texts takes a grid for one of its own
fn is_mark(c: char) -> bool {
    ('\u{E000}'..='\u{F8FF}').contains(&c)
}

// The letters of the alignments, by value: centred, left, right
const LETTERS: &str = "clr";

// A whole number written one way: no sign, no zero before it
fn whole(text: &str, digits: usize) -> Option<u32> {
    let written = !text.is_empty()
        && text.len() <= digits
        && text.bytes().all(|b| b.is_ascii_digit())
        && (text.len() == 1 || !text.starts_with('0'));

    if written { text.parse().ok() } else { None }
}

fn read_column(text: &str) -> Option<GridColumn> {
    let align = text.chars().last().and_then(|letter| LETTERS.find(letter));
    let digits = if align.is_some() {
        &text[..text.len() - 1]
    } else {
        text
    };
    let width = whole(digits, 4)?;

    (MIN_COLUMN_WIDTH..=MAX_COLUMN_WIDTH)
        .contains(&width)
        .then_some(GridColumn {
            width,
            align: align.map(|at| at as u8),
        })
}

/// read_grid
///
/// Args:    text: a brick's
/// Returns: the grid it holds; None for a text that is none, or is not written as write_grid writes it
pub fn read_grid(text: &str) -> Option<Grid> {
    let held = text.strip_prefix(GRID_MARK)?;

    if held.contains(|c| c == '\r' || is_mark(c)) || text.chars().count() > MAX_GRID_LENGTH {
        return None;
    }

    let (head, lines) = held.split_once('\n')?;
    let (said, painted) = match head.split_once(';') {
        Some((said, painted)) => (said, Some(painted)),
        None => (head, None),
    };
    let columns = said
        .split(' ')
        .map(read_column)
        .collect::<Option<Vec<_>>>()?;
    let mut rows: Vec<Vec<GridCell>> = lines
        .split('\n')
        .map(|line| {
            line.split('\t')
                .map(|cell| GridCell {
                    text: cell.to_owned(),
                    fill: None,
                })
                .collect()
        })
        .collect();

    if columns.len() > MAX_GRID_COLUMNS
        || rows.len() > MAX_GRID_ROWS
        || rows.iter().any(|row| {
            row.len() != columns.len()
                || row
                    .iter()
                    .any(|cell| cell.text.chars().count() > MAX_CELL_LENGTH)
        })
    {
        return None;
    }

    // Row after row: written one way, so that a text is known to be the same by its letters
    let mut last = None;

    for one in painted.into_iter().flat_map(|painted| painted.split(' ')) {
        let (place, paint) = one.split_once('=')?;
        let (row, column) = place.split_once('.')?;
        let place = Some((whole(row, 3)? as usize, whole(column, 2)? as usize));
        let paint = whole(paint, 3)?;

        if place <= last || paint > u32::from(MAX_PAINT) {
            return None;
        }

        let (row, column) = place?;
        rows.get_mut(row)?.get_mut(column)?.fill = Some(paint as u8);
        last = place;
    }

    Some(Grid { columns, rows })
}

/// write_grid
///
/// Args:    grid: a grid, its cells' words on one line each (cell_text)
/// Returns: the text that holds it, which read_grid reads back
pub fn write_grid(grid: &Grid) -> String {
    let columns: Vec<String> = grid
        .columns
        .iter()
        .map(|column| {
            let letter = column
                .align
                .and_then(|align| LETTERS.chars().nth(usize::from(align)));
            format!(
                "{}{}",
                column.width,
                letter.map(String::from).unwrap_or_default()
            )
        })
        .collect();
    let mut fills = Vec::new();
    let mut lines = Vec::new();

    for (r, row) in grid.rows.iter().enumerate() {
        for (c, cell) in row.iter().enumerate() {
            if let Some(fill) = cell.fill {
                fills.push(format!("{r}.{c}={fill}"));
            }
        }

        let cells: Vec<&str> = row.iter().map(|cell| cell.text.as_str()).collect();
        lines.push(cells.join("\t"));
    }

    let apart = if fills.is_empty() { "" } else { ";" };
    format!(
        "{GRID_MARK}{}{apart}{}\n{}",
        columns.join(" "),
        fills.join(" "),
        lines.join("\n")
    )
}

/// cell_text
///
/// Args:    text: what is given for a cell
/// Returns: it as a cell holds it: on one line, no tab nor mark, of MAX_CELL_LENGTH characters at most
pub fn cell_text(text: &str) -> String {
    let apart = |c: char| matches!(c, '\t' | '\r' | '\n') || is_mark(c);
    let mut kept = String::new();
    let mut gap = false;

    for c in text.chars() {
        if apart(c) {
            gap = true;
            continue;
        }

        if std::mem::take(&mut gap) {
            kept.push(' ');
        }

        kept.push(c);
    }

    kept.trim().chars().take(MAX_CELL_LENGTH).collect()
}

/// grid_plain
///
/// Args:    text: a brick's
/// Returns: a grid's cells alone, a line a row, apart by tabs; any other text as it is
pub fn grid_plain(text: &str) -> &str {
    if text.starts_with(GRID_MARK) {
        text.split_once('\n').map_or(text, |(_, cells)| cells)
    } else {
        text
    }
}

/// is_number_cell
///
/// Args:    text: a cell's
/// Returns: whether it is a number as people write one: "96 €", "-3.5", "1 200,50", "12 %"; not "4 motors"
pub fn is_number_cell(text: &str) -> bool {
    const MONEY: [char; 4] = ['€', '$', '£', '¥'];
    let text = text.strip_prefix(['-', '+', '\u{2212}']).unwrap_or(text);
    let text = text.strip_prefix(MONEY).unwrap_or(text);
    let text = text.strip_prefix(' ').unwrap_or(text);
    let text = text
        .strip_suffix(|c| c == '%' || MONEY.contains(&c))
        .unwrap_or(text);
    let text = text.strip_suffix(' ').unwrap_or(text);

    text.starts_with(|c: char| c.is_ascii_digit())
        && text.ends_with(|c: char| c.is_ascii_digit())
        && text.chars().all(|c| {
            c.is_ascii_digit()
                || matches!(
                    c,
                    '.' | ',' | '\'' | '\u{2019}' | ' ' | '\u{A0}' | '\u{202F}'
                )
        })
}

/// column_align
///
/// Args:    grid; column: one of its columns'
/// Returns: how its cells are aligned (ALIGN_*): as it says, else at the right when what is under its head
///          is numbers alone, one at least
pub fn column_align(grid: &Grid, column: usize) -> u8 {
    if let Some(align) = grid.columns.get(column).and_then(|column| column.align) {
        return align;
    }

    let mut held = grid
        .rows
        .iter()
        .skip(1)
        .filter_map(|row| row.get(column))
        .filter(|cell| !cell.text.is_empty())
        .peekable();

    if held.peek().is_some() && held.all(|cell| is_number_cell(&cell.text)) {
        ALIGN_RIGHT
    } else {
        ALIGN_LEFT
    }
}
