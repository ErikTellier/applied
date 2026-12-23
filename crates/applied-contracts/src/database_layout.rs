// The size of a database page's blocks from their definitions (docs/specs/database-diagram.md): a
// table's height follows its rows and its width its widest one, an enum's its values. The server
// needs the size, to make and change tables for an agent, and the height of each column's middle, to
// put a relation's ends there; the front, which draws and points, needs every part's box too
// (packages/contracts/src/board.database-layout.ts). The same fixtures hold both to the same numbers
// (fixtures/database.json).
//
// The letters' widths are a table written here rather than a font measured: the two sides then agree
// to the unit, whatever font a computer draws with.

use crate::arrow::{SIDE_E, SIDE_W};
use crate::database::{Column, Level, State, Table, TypeDef, TypeWhat};

/// The parts' heights, the least and the most width, in board units, from the approved drawing.
pub const HEADER: u32 = 34;
pub const PURPOSE: u32 = 26;
pub const ROW: u32 = 28;
pub const MORE: u32 = 26;
pub const MIN_WIDTH: u32 = 236;
pub const MAX_WIDTH: u32 = 520;
pub const ENUM_HEADER: u32 = 32;
pub const ENUM_ROW: u32 = 26;
pub const ENUM_MIN_WIDTH: u32 = 190;

// The room at a row's sides, between its icon and its name, between its name and its type; the icons;
// a mark's pill and the room before it
const PAD: u32 = 10;
const GAP: u32 = 8;
const APART: u32 = 16;
const HEADER_ICON: u32 = 15;
const ROW_ICON: u32 = 14;
const PILL: u32 = 16;
const PILL_GAP: u32 = 4;
const PILL_PAD: u32 = 6;
const MAX_TYPE: u32 = 240;
// The schema before a name: its letters' size, the most room it takes, and that after it
const SCHEMA_SIZE: u32 = 11;
const MAX_SCHEMA: u32 = 160;
const SCHEMA_GAP: u32 = 2;

// What a letter past the tables takes, in thousandths of the size: one of an alphabet, one of the
// scripts written in squares
const OTHER_LETTER: u32 = 650;
const SQUARE_LETTER: u32 = 1_000;
const FIRST_SQUARE: u32 = 0x2e80;

// Inter's widths of U+0020 to U+00FF, Regular and SemiBold, in thousandths of the size
const REGULAR: [u16; 224] = [
    281, 288, 466, 633, 642, 982, 644, 300, 365, 365, 501, 662, 288, 460, 288, 360, 631, 407, 610,
    618, 646, 593, 620, 566, 619, 620, 288, 302, 662, 662, 662, 511, 966, 690, 654, 730, 722, 601,
    590, 746, 743, 269, 571, 672, 565, 903, 753, 765, 639, 765, 644, 642, 646, 744, 690, 985, 682,
    679, 629, 365, 360, 365, 471, 456, 323, 562, 612, 571, 612, 583, 370, 613, 591, 242, 242, 549,
    242, 876, 591, 600, 612, 612, 376, 528, 327, 591, 562, 818, 546, 562, 552, 426, 333, 426, 662,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 281, 288, 571, 611, 725, 550, 270, 568, 591, 914, 454, 583, 662, 656, 666, 478, 456, 662,
    442, 446, 323, 586, 603, 288, 268, 304, 482, 583, 802, 847, 882, 511, 690, 690, 690, 690, 690,
    690, 994, 730, 601, 601, 601, 601, 269, 269, 269, 269, 735, 753, 765, 765, 765, 765, 765, 662,
    765, 744, 744, 744, 744, 679, 636, 616, 562, 562, 562, 562, 562, 562, 917, 571, 583, 583, 583,
    583, 242, 242, 242, 242, 583, 591, 600, 600, 600, 600, 600, 662, 600, 591, 591, 591, 591, 562,
    612, 562,
];
const SEMI_BOLD: [u16; 224] = [
    252, 321, 523, 644, 650, 1004, 663, 326, 373, 373, 540, 673, 319, 465, 319, 379, 660, 423, 623,
    636, 666, 612, 640, 576, 640, 640, 319, 329, 673, 673, 673, 543, 999, 728, 659, 737, 722, 605,
    588, 749, 746, 277, 580, 703, 565, 922, 759, 769, 645, 773, 652, 650, 660, 736, 728, 1020, 720,
    713, 652, 373, 379, 373, 481, 469, 351, 574, 624, 583, 624, 591, 389, 625, 612, 262, 262, 569,
    262, 900, 612, 609, 624, 624, 397, 549, 353, 612, 587, 839, 569, 588, 566, 455, 359, 455, 673,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 252, 321, 583, 629, 749, 563, 316, 568, 612, 914, 460, 634, 673, 656, 664, 452, 458, 673,
    454, 463, 351, 614, 600, 319, 332, 324, 487, 634, 831, 870, 907, 543, 728, 728, 728, 728, 728,
    728, 1013, 737, 605, 605, 605, 605, 277, 277, 277, 277, 751, 759, 769, 769, 769, 769, 769, 673,
    769, 736, 736, 736, 736, 713, 658, 644, 574, 574, 574, 574, 574, 574, 913, 583, 591, 591, 591,
    591, 262, 262, 262, 262, 594, 612, 609, 609, 609, 609, 609, 673, 609, 612, 612, 612, 612, 588,
    624, 588,
];

/// text_width
///
/// Args:    text; size: its size in board units; bold: whether it is semi-bold
/// Returns: its width, rounded up to the unit
pub fn text_width(text: &str, size: u32, bold: bool) -> u32 {
    let widths = if bold { &SEMI_BOLD } else { &REGULAR };
    let total: u32 = text
        .chars()
        .map(|letter| {
            let code = u32::from(letter);

            match code.checked_sub(32).and_then(|at| widths.get(at as usize)) {
                Some(&width) => u32::from(width),
                None if code >= FIRST_SQUARE => SQUARE_LETTER,
                None => OTHER_LETTER,
            }
        })
        .sum();

    (total * size).div_ceil(1000)
}

/// type_label
///
/// Args:    kind, size: a column's type, or a named type's, and its length or precision
/// Returns: the type as its row says it, its length or precision in brackets
pub fn type_label(kind: &str, size: &str) -> String {
    if size.is_empty() {
        kind.to_owned()
    } else {
        format!("{kind}({size})")
    }
}

/// TableSize
///
/// Usage:  a table's block as it is laid out: its size, and the columns it shows, in order.
#[derive(Clone, Debug, PartialEq)]
pub struct TableSize {
    pub width: u32,
    pub height: u32,
    pub shown: Vec<u32>,
    first_row: u32,
}

impl TableSize {
    /// middle_of
    ///
    /// Args:    column: one of the table's
    /// Returns: how far down the block its row's middle is; the header's for a column not shown
    pub fn middle_of(&self, column: u32) -> f64 {
        match self.shown.iter().position(|id| *id == column) {
            Some(at) => f64::from(self.first_row + at as u32 * ROW + ROW / 2),
            None => f64::from(HEADER) / 2.0,
        }
    }
}

/// table_size
///
/// Args:    table; level: its page's level of detail, used when the table has none of its own;
///          linked: the columns a relation joins
/// Returns: its block's size and what it shows
pub fn table_size(table: &Table, level: Level, linked: &[u32]) -> TableSize {
    let level = table.level.unwrap_or(level);
    let shown: Vec<&Column> = table
        .columns
        .iter()
        .filter(|column| match level {
            Level::All => true,
            Level::Keys => column.key || linked.contains(&column.id),
            Level::Names => false,
        })
        .collect();
    let pill = if table.state == State::Planned {
        GAP + PILL_PAD * 2 + text_width("Planned", 11, true)
    } else {
        0
    };
    let header = PAD * 2
        + HEADER_ICON
        + GAP
        + schema_room(&table.schema)
        + text_width(&table.name, 14, true)
        + pill;
    let widest = shown
        .iter()
        .map(|column| {
            let marks = u32::from(column.empty) + u32::from(column.unique);

            PAD * 2
                + ROW_ICON
                + GAP
                + text_width(&column.name, 13, column.key)
                + APART
                + text_width(&type_label(&column.kind, &column.size), 12, false).min(MAX_TYPE)
                + marks * (PILL_GAP + PILL)
        })
        .fold(header, u32::max);
    let first_row = HEADER + if level == Level::All { PURPOSE } else { 0 };
    let more = if level == Level::Keys && shown.len() < table.columns.len() {
        MORE
    } else {
        0
    };

    TableSize {
        width: widest.clamp(MIN_WIDTH, MAX_WIDTH),
        height: first_row + shown.len() as u32 * ROW + more,
        shown: shown.iter().map(|column| column.id).collect(),
        first_row,
    }
}

/// type_size
///
/// Args:    def: an enum or a named type; level: its page's level of detail: its rows are shown at "all"
///          alone
/// Returns: its block's width and height
pub fn type_size(def: &TypeDef, level: Level) -> (u32, u32) {
    // An enum's values; a named type's own type, then the first line of the check it keeps
    let rows: Vec<String> = match &def.what {
        _ if level != Level::All => Vec::new(),
        TypeWhat::Enum(values) => values.iter().map(|value| value.name.clone()).collect(),
        TypeWhat::Named { kind, size, check } => std::iter::once(type_label(kind, size))
            .chain((!check.is_empty()).then(|| check.split('\n').next().unwrap_or("").to_owned()))
            .collect(),
    };
    let header =
        PAD * 2 + HEADER_ICON + GAP + schema_room(&def.schema) + text_width(&def.name, 13, true);
    let widest = rows
        .iter()
        .map(|row| PAD * 2 + text_width(row, 13, false))
        .fold(header, u32::max);

    (
        widest.clamp(ENUM_MIN_WIDTH, MAX_WIDTH),
        ENUM_HEADER + rows.len() as u32 * ENUM_ROW,
    )
}

// The room a schema takes before the name, in a smaller size, the space between them included
fn schema_room(schema: &str) -> u32 {
    if schema.is_empty() {
        0
    } else {
        text_width(&format!("{schema}."), SCHEMA_SIZE, false).min(MAX_SCHEMA) + SCHEMA_GAP
    }
}

/// Placed
///
/// Usage:  a table's block on the board, and the column a relation holds there.
#[derive(Clone, Copy, Debug)]
pub struct Placed<'a> {
    pub x: f64,
    pub y: f64,
    pub size: &'a TableSize,
    pub column: u32,
}

/// RelationEnd
///
/// Usage:  where an end of a relation is: on which side of its table, how far down it (0 to 1), and the
///         board point there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RelationEnd {
    pub side: u8,
    pub at: f64,
    pub x: f64,
    pub y: f64,
}

/// relation_ends
///
/// Args:    from, to: the relation's two tables with its column in each
/// Returns: its two ends, each at the middle of its column's row, on the sides that face each other;
///          both on the right when the tables overlap from left to right, or are one
pub fn relation_ends(from: Placed, to: Placed) -> (RelationEnd, RelationEnd) {
    let right = |placed: Placed| placed.x + f64::from(placed.size.width);
    let (out, into) = if right(from) <= to.x {
        (SIDE_E, SIDE_W)
    } else if right(to) <= from.x {
        (SIDE_W, SIDE_E)
    } else {
        (SIDE_E, SIDE_E)
    };
    let end = |placed: Placed, side: u8| {
        let middle = placed.size.middle_of(placed.column);

        RelationEnd {
            side,
            at: middle / f64::from(placed.size.height),
            x: if side == SIDE_E {
                right(placed)
            } else {
                placed.x
            },
            y: placed.y + middle,
        }
    };

    (end(from, out), end(to, into))
}
