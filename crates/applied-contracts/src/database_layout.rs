// The size of a database page's blocks from their definitions (docs/specs/database-diagram.md): a
// name over a card, whose height follows its rows and whose width its widest one. The server
// needs the size, to make and change tables for an agent, and the height of each column's middle, to
// put a relation's ends there; the front, which draws and points, needs every part's box too
// (packages/contracts/src/board.database-layout.ts). The same fixtures hold both to the same numbers
// (fixtures/database.json).
//
// The letters' widths are a table written here rather than a font measured: the two sides then agree
// to the unit, whatever font a computer draws with.

use crate::arrow::{SIDE_E, SIDE_W};
use crate::database::{Column, Level, State, Table, TypeDef, TypeWhat};

/// The parts' heights, the least and the most width, in board units, from the approved drawing (step
/// DB6). A block is its name, HEADER high, then its card: EDGE of line and room, its rows, EDGE again. A
/// block with no row to show is a card alone, BARE high, with its name in it.
pub const HEADER: u32 = 22;
const EDGE: u32 = 5;
const ROW: u32 = 26;
const BARE: u32 = 30;
const MIN_WIDTH: u32 = 232;
const BARE_MIN_WIDTH: u32 = 140;
const MAX_WIDTH: u32 = 520;

// The letters' sizes: a name or a schema; a type, a mark, a state's word
const NAME_SIZE: u32 = 12;
const NOTE_SIZE: u32 = 11;

// The icons and the "held once" mark; the room at a row's sides, its card's line included; between
// its icon and its name; between its name and its type; between its type and its marks, the "may be
// empty" one being a letter; between a name's icon and the name
const ICON: u32 = 14;
const ONCE: u32 = 12;
const PAD: u32 = 11;
const GAP: u32 = 8;
const APART: u32 = 16;
const MARK_GAP: u32 = 5;
const EMPTY: u32 = 6;
const NAME_GAP: u32 = 5;
// Between the signs at the right of a name (its triggers', its row rules'); before a key column's rank
const SIGN_GAP: u32 = 3;
const RANK_GAP: u32 = 4;
const MAX_TYPE: u32 = 240;
// The most room a schema takes before a name
const MAX_SCHEMA: u32 = 160;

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
}

impl TableSize {
    /// middle_of
    ///
    /// Args:    column: one of the table's
    /// Returns: how far down the block its row's middle is; its card's for a column not shown
    pub fn middle_of(&self, column: u32) -> f64 {
        match self.shown.iter().position(|id| *id == column) {
            Some(at) => f64::from(HEADER + EDGE + at as u32 * ROW + ROW / 2),
            None if self.shown.is_empty() => f64::from(self.height) / 2.0,
            None => f64::from(HEADER + self.height) / 2.0,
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
    let rows: Vec<u32> = shown
        .iter()
        .map(|column| {
            PAD * 2
                + ICON
                + GAP
                + text_width(&column.name, NAME_SIZE, column.key)
                + rank_width(table, column.id)
                + APART
                + text_width(&type_label(&column.kind, &column.size), NOTE_SIZE, false)
                    .min(MAX_TYPE)
                + if column.empty { MARK_GAP + EMPTY } else { 0 }
                + if column.unique { MARK_GAP + ONCE } else { 0 }
        })
        .collect();
    // The signs that it has triggers, and that its rows are filtered
    let signs = signs_width(u32::from(!table.triggers.is_empty()) + u32::from(table.filtered));
    let (width, height) = block_size(&table.schema, &table.name, table.state, &rows, signs);

    TableSize {
        width,
        height,
        shown: shown.iter().map(|column| column.id).collect(),
    }
}

// The room of the signs at the right of a name, none without one
fn signs_width(signs: u32) -> u32 {
    if signs == 0 {
        0
    } else {
        GAP + signs * (ICON + SIGN_GAP) - SIGN_GAP
    }
}

// The room of a column's place in the primary key, none when the table says no order for it
fn rank_width(table: &Table, column: u32) -> u32 {
    match table.key_order.iter().position(|id| *id == column) {
        Some(at) => RANK_GAP + text_width(&(at + 1).to_string(), NOTE_SIZE, false),
        None => 0,
    }
}

/// type_size
///
/// Args:    def: an enum, a named type or a view; level: its page's level of detail: its rows are shown at
///          "all" alone
/// Returns: its block's width and height
pub fn type_size(def: &TypeDef, level: Level) -> (u32, u32) {
    let room = |text: &str| PAD * 2 + ICON + GAP + text_width(text, NAME_SIZE, false);
    let first = |text: &str| text.split('\n').next().unwrap_or("").to_owned();
    let with = |text: &str, note: &str| {
        room(text)
            + if note.is_empty() {
                0
            } else {
                APART + text_width(note, NOTE_SIZE, false)
            }
    };
    // An enum's values; a named type's own type, with the first line of the check it keeps; what a view
    // reads, the first line of its condition, its own columns
    let rows: Vec<u32> = match &def.what {
        _ if level != Level::All => Vec::new(),
        TypeWhat::Enum(values) => values.iter().map(|value| room(&value.name)).collect(),
        TypeWhat::Named { kind, size, check } => {
            vec![with(&type_label(kind, size), &first(check))]
        }
        TypeWhat::View(view) => std::iter::once(room(&view.reads.join(", ")))
            .chain((!view.condition.is_empty()).then(|| room(&first(&view.condition))))
            .chain(view.columns.iter().map(|column| {
                with(&column.name, &type_label(&column.kind, &column.size))
                    + if column.empty { MARK_GAP + EMPTY } else { 0 }
            }))
            .collect(),
    };
    let signs = def.view().is_some_and(|view| !view.triggers.is_empty());

    block_size(
        &def.schema,
        &def.name,
        def.state,
        &rows,
        signs_width(u32::from(signs)),
    )
}

// A block's size from the width each of its rows wants: its name over its card, or in it when there is
// no row, with the room of its signs. A medium name is counted as a semi-bold one, a little wider
fn block_size(schema: &str, name: &str, state: State, rows: &[u32], signs: u32) -> (u32, u32) {
    let schema = if schema.is_empty() {
        0
    } else {
        text_width(&format!("{schema}."), NAME_SIZE, false).min(MAX_SCHEMA)
    };
    let word = match state {
        State::InPlace => 0,
        State::Planned => GAP + text_width("Planned", NOTE_SIZE, false),
        State::Remove => GAP + text_width("To remove", NOTE_SIZE, false),
    };
    let header = ICON + NAME_GAP + schema + text_width(name, NAME_SIZE, true) + signs + word;

    if rows.is_empty() {
        ((header + PAD * 2).clamp(BARE_MIN_WIDTH, MAX_WIDTH), BARE)
    } else {
        (
            rows.iter()
                .fold(header, |widest, row| widest.max(*row))
                .clamp(MIN_WIDTH, MAX_WIDTH),
            HEADER + EDGE * 2 + rows.len() as u32 * ROW,
        )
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
