// The size of a Database page's blocks, from their definitions (docs/specs/database-editor.md,
// "The size of a block"): the server's side of apps/web/src/diagrams/database-layout.ts, the same
// geometry measured with Inter's own widths (lettering.rs), so a table an agent adds has the box
// the front would give it, and the chunks and the preview know the block's true box. The shared
// fixture packages/contracts/fixtures/database-sizes.json holds the sizes these give; the front
// checks its own against them with a small tolerance (its fonts are the browser's).

use super::indexes::{footer_summary, is_indexed};
use super::model::{ColumnDef, Detail, EnumDef, TableDef};
use super::routines::{FOOTER_HEIGHT, FooterBadge, footer_badges, footer_width};
use super::views::{ViewDef, full_name};
use crate::lettering::{face_of, measure_in};

/// A table's and an enum's least width.
pub const BLOCK_MIN_WIDTH: f64 = 280.0;
/// The card's border.
pub const BLOCK_BORDER: f64 = 1.0;
/// The header band's height.
pub const BLOCK_HEADER: f64 = 44.0;
/// The body's padding above and below the rows, and at their sides.
pub const BODY_PADDING_Y: f64 = 10.0;
pub const BODY_PADDING_X: f64 = 8.0;
/// A column's row, and the gap between two rows.
pub const ROW_HEIGHT: f64 = 34.0;
pub const ROW_GAP: f64 = 2.0;
/// An enum value's row.
pub const VALUE_HEIGHT: f64 = 30.0;
/// Inside a row: its padding, the badge's column, the gap between its cells.
pub const ROW_PADDING: f64 = 10.0;
pub const BADGE_COLUMN: f64 = 22.0;
pub const CELL_GAP: f64 = 10.0;
/// A flag's pill: its padding around its label, and the gap between two pills.
pub const FLAG_PADDING: f64 = 5.0;
pub const FLAG_GAP: f64 = 4.0;
/// The header: its padding at the left and the right, its icon.
pub const HEADER_PADDING_LEFT: f64 = 16.0;
pub const HEADER_PADDING_RIGHT: f64 = 14.0;
pub const HEADER_ICON: f64 = 16.0;
/// The footer of a table with indexes or checks (docs/specs/database-indexes.md, items 11–13):
/// its line across the card, its padding above and below its lines, and a line's height.
pub const FOOTER_LINE: f64 = 1.0;
pub const FOOTER_PADDING_Y: f64 = 6.0;
pub const FOOTER_ROW: f64 = 26.0;
/// The room kept at the header's right for the count of hidden rows (`+n`) of a block not at full
/// detail, whatever n, so its width never depends on its level's rows
/// (docs/specs/database-detail-levels.md; database-layout.ts's HIDDEN_PILL_ROOM).
pub const HIDDEN_PILL_ROOM: f64 = 40.0;

/// BlockFont
///
/// Usage:  the texts a block measures, each in its font (database-layout.ts's BLOCK_FONTS).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BlockFont {
    Header,
    Name,
    Kind,
    Flag,
}

// Each font's size and face. The header is Inter 500 and a flag 600 in the front; the server
// bundles no Inter Medium nor SemiBold, so both are measured in Bold, the nearest wider face (a
// block a hair too wide is drawn whole, one too narrow would cut its text)
fn font_of(font: BlockFont) -> (f64, usize) {
    match font {
        BlockFont::Header => (14.0, face_of(true, false, false)),
        BlockFont::Name => (13.0, face_of(false, false, false)),
        BlockFont::Kind => (12.5, face_of(false, false, false)),
        BlockFont::Flag => (10.5, face_of(true, false, false)),
    }
}

/// measure_block_text
///
/// Args:    text: a line; font: the block's text it is
/// Returns: its width in board units, in Inter at that font's size (0 when the font cannot be
///          read, so a size is still given)
pub fn measure_block_text(text: &str, font: BlockFont) -> f64 {
    let (size, face) = font_of(font);

    measure_in(face, text).unwrap_or(0.0) * size
}

/// flags_of
///
/// Args:    column: a column; indexed: whether it is a part of one of its table's indexes
/// Returns: the short flags its row shows before its type, in order: AI (auto-increment), GEN
///          (generated), NN (not null, for a column that is not a key), CK (a check) and IX (in
///          an index)
pub fn flags_of(column: &ColumnDef, indexed: bool) -> Vec<&'static str> {
    let mut flags = Vec::new();

    if column.increment.is_some() {
        flags.push("AI");
    }

    if column.generated.is_some() {
        flags.push("GEN");
    }

    if column.not_null && !column.pk {
        flags.push("NN");
    }

    if column.check.is_some() {
        flags.push("CK");
    }

    if indexed {
        flags.push("IX");
    }

    flags
}

/// rows_height
///
/// Args:    count: the rows; row: one row's height
/// Returns: the body's height for them: its padding, the rows and the gaps between them; 0 with no
///          row (the block is its header alone)
pub fn rows_height(count: usize, row: f64) -> f64 {
    if count == 0 {
        return 0.0;
    }

    BODY_PADDING_Y * 2.0 + count as f64 * row + (count as f64 - 1.0) * ROW_GAP
}

/// row_top
///
/// Args:    index: a row's place; row: the rows' height
/// Returns: the row's top, from the block's top
pub fn row_top(index: usize, row: f64) -> f64 {
    BLOCK_BORDER + BLOCK_HEADER + BODY_PADDING_Y + index as f64 * (row + ROW_GAP)
}

/// row_middle
///
/// Args:    index: a column's place; height: its table block's height
/// Returns: the middle of its row as a share of the block's height, where a relation's end on
///          that column is anchored (an end's `at` on a west or east side)
pub fn row_middle(index: usize, height: f64) -> f64 {
    if height <= 0.0 {
        return 0.5;
    }

    ((row_top(index, ROW_HEIGHT) + ROW_HEIGHT / 2.0) / height).clamp(0.0, 1.0)
}

/// column_width
///
/// Args:    column: a column; indexed: whether it is in an index
/// Returns: the width its row needs whole: its padding, the badge's column, its name, its flags
///          and its type, with the gaps between them
pub fn column_width(column: &ColumnDef, indexed: bool) -> f64 {
    let flags = flags_of(column, indexed);
    let flags_width: f64 = flags
        .iter()
        .enumerate()
        .map(|(index, flag)| {
            measure_block_text(flag, BlockFont::Flag)
                + FLAG_PADDING * 2.0
                + if index > 0 { FLAG_GAP } else { 0.0 }
        })
        .sum();

    ROW_PADDING * 2.0
        + BADGE_COLUMN
        + CELL_GAP
        + measure_block_text(&column.name, BlockFont::Name)
        + CELL_GAP
        + if flags.is_empty() {
            0.0
        } else {
            flags_width + CELL_GAP
        }
        + measure_block_text(&column.kind, BlockFont::Kind)
}

/// footer_height
///
/// Args:    lines: the footer's lines (1 folded), 0 for none
/// Returns: its height: its line across the card, its padding and its lines; 0 with no line
pub fn footer_height(lines: usize) -> f64 {
    if lines == 0 {
        return 0.0;
    }

    FOOTER_LINE + FOOTER_PADDING_Y * 2.0 + lines as f64 * FOOTER_ROW
}

/// footer_line_width
///
/// Args:    text: a footer line's text in the type's font
/// Returns: the width the line needs: a row's padding, the glyph in the badge's column, the text
pub fn footer_line_width(text: &str) -> f64 {
    ROW_PADDING * 2.0 + BADGE_COLUMN + CELL_GAP + measure_block_text(text, BlockFont::Kind)
}

/// header_width
///
/// Args:    name: a block's name
/// Returns: the width its header needs at full: its padding, its icon, the gap and its name
pub fn header_width(name: &str) -> f64 {
    header_width_at(name, Detail::Full)
}

/// header_width_at
///
/// Args:    name: a block's name; detail: its level
/// Returns: the width its header needs: its padding, its icon, the gap and its name, and the room
///          of its `+n` pill below full
pub fn header_width_at(name: &str, detail: Detail) -> f64 {
    HEADER_PADDING_LEFT
        + HEADER_ICON
        + CELL_GAP
        + measure_block_text(name, BlockFont::Header)
        + HEADER_PADDING_RIGHT
        + if detail == Detail::Full {
            0.0
        } else {
            HIDDEN_PILL_ROOM
        }
}

/// shown_columns
///
/// Args:    table: a definition
/// Returns: the columns its block shows as rows, in order (docs/specs/database-detail-levels.md,
///          item 1; database-layout.ts's shownColumns): all at full, none at header; at keys its
///          primary keys, its unique columns and those a relation joins (`linked`)
pub fn shown_columns(table: &TableDef) -> Vec<&ColumnDef> {
    match table.detail {
        Detail::Full => table.columns.iter().collect(),
        Detail::Header => Vec::new(),
        Detail::Keys => table
            .columns
            .iter()
            .filter(|column| column.pk || column.unique || table.linked.contains(&column.id))
            .collect(),
    }
}

/// header_at
///
/// Args:    height: a block's
/// Returns: the `at` of the header's middle on its sides, where a relation's end goes when its
///          column's row is not shown (database-layout.ts's headerAt)
pub fn header_at(height: f64) -> f64 {
    if height <= 0.0 {
        return 0.5;
    }

    ((BLOCK_BORDER + BLOCK_HEADER / 2.0) / height).min(1.0)
}

/// column_at
///
/// Args:    table: a definition; column: a column's id; height: its block's
/// Returns: the `at` of a relation's end on that column: its row's middle among the rows shown,
///          the header's middle when its row is not shown (database-relations.ts's columnAt)
pub fn column_at(table: &TableDef, column: u32, height: f64) -> f64 {
    match shown_columns(table)
        .iter()
        .position(|shown| shown.id == column)
    {
        Some(place) if height > 0.0 => row_middle(place, height),
        _ => header_at(height),
    }
}

/// table_height
///
/// Args:    table: a definition
/// Returns: its block's height: its header, the rows its level shows and, at full, its band of
///          badges and its folded footer
pub fn table_height(table: &TableDef) -> f64 {
    BLOCK_BORDER * 2.0
        + BLOCK_HEADER
        + rows_height(shown_columns(table).len(), ROW_HEIGHT)
        + if shown_badges(table).is_empty() {
            0.0
        } else {
            FOOTER_HEIGHT
        }
        + footer_height(usize::from(!shown_summary(table).is_empty()))
}

/// shown_badges
///
/// Args:    table: a definition
/// Returns: the badges of its band (docs/specs/database-routines.md, item 14) its level shows:
///          all at full, none below (Keys and Name only show their rows alone)
pub fn shown_badges(table: &TableDef) -> Vec<FooterBadge> {
    if table.detail == Detail::Full {
        footer_badges(table)
    } else {
        Vec::new()
    }
}

/// shown_summary
///
/// Args:    table: a definition
/// Returns: its folded footer's summary (docs/specs/database-indexes.md, item 11) its level
///          shows: at full, else empty (no footer)
pub fn shown_summary(table: &TableDef) -> String {
    if table.detail == Detail::Full {
        footer_summary(table)
    } else {
        String::new()
    }
}

/// block_width
///
/// Args:    inner: the width a block's content needs
/// Returns: the block's width: 280 at least, on the grid of 8
pub fn block_width(inner: f64) -> f64 {
    BLOCK_MIN_WIDTH.max((inner / 8.0).ceil() * 8.0)
}

/// table_content_width
///
/// Args:    table: a definition
/// Returns: the width its content needs, before the least width and the grid of 8: its widest
///          row, its footer's summary or its header, with the body's padding and the border (the
///          shared fixture gives it, so the front compares its own measure with a tolerance the
///          grid would hide)
pub fn table_content_width(table: &TableDef) -> f64 {
    let summary = footer_summary(table);
    let footer = if summary.is_empty() {
        0.0
    } else {
        footer_line_width(&summary)
    };
    let rows = table
        .columns
        .iter()
        .map(|column| column_width(column, is_indexed(table, column.id)))
        .fold(footer, f64::max);

    (rows + (BODY_PADDING_X + BLOCK_BORDER) * 2.0)
        .max(
            header_width_at(
                &full_name(table.schema.as_deref(), &table.name),
                table.detail,
            ) + BLOCK_BORDER * 2.0,
        )
        .max(footer_width(&footer_badges(table)))
}

/// table_size
///
/// Args:    table: a definition
/// Returns: its block's width (its content's, 280 at least, on the grid of 8) and height (its
///          header, its rows and its folded footer when it has indexes or checks)
pub fn table_size(table: &TableDef) -> (f64, f64) {
    (block_width(table_content_width(table)), table_height(table))
}

/// enum_content_width
///
/// Args:    enumeration: a definition
/// Returns: the width its content needs, as table_content_width's, its rows a value's name alone
pub fn enum_content_width(enumeration: &EnumDef) -> f64 {
    let rows = enumeration
        .values
        .iter()
        .map(|value| ROW_PADDING * 2.0 + measure_block_text(&value.name, BlockFont::Name))
        .fold(0.0, f64::max);

    (rows + (BODY_PADDING_X + BLOCK_BORDER) * 2.0).max(
        header_width_at(
            &full_name(enumeration.schema.as_deref(), &enumeration.name),
            enumeration.detail,
        ) + BLOCK_BORDER * 2.0,
    )
}

/// enum_size
///
/// Args:    enumeration: a definition
/// Returns: its block's width and height, as a table's with rows of VALUE_HEIGHT and no badge,
///          flag or type
pub fn enum_size(enumeration: &EnumDef) -> (f64, f64) {
    (
        block_width(enum_content_width(enumeration)),
        BLOCK_BORDER * 2.0
            + BLOCK_HEADER
            + if enumeration.detail == Detail::Full {
                rows_height(enumeration.values.len(), VALUE_HEIGHT)
            } else {
                0.0
            },
    )
}

/// view_content_width
///
/// Args:    view: a definition
/// Returns: the width its content needs, as table_content_width's, a row its name and type with
///          the badge column and no flag (docs/specs/database-schemas-views.md, "Sizes")
pub fn view_content_width(view: &ViewDef) -> f64 {
    let rows = view
        .columns
        .iter()
        .map(|column| {
            ROW_PADDING * 2.0
                + BADGE_COLUMN
                + CELL_GAP
                + measure_block_text(&column.name, BlockFont::Name)
                + CELL_GAP
                + measure_block_text(&column.kind, BlockFont::Kind)
        })
        .fold(0.0, f64::max);

    (rows + (BODY_PADDING_X + BLOCK_BORDER) * 2.0)
        .max(header_width(&full_name(view.schema.as_deref(), &view.name)) + BLOCK_BORDER * 2.0)
}

/// view_size
///
/// Args:    view: a definition
/// Returns: its block's width and height, a table's rule with the view's rows
pub fn view_size(view: &ViewDef) -> (f64, f64) {
    (
        block_width(view_content_width(view)),
        BLOCK_BORDER * 2.0 + BLOCK_HEADER + rows_height(view.columns.len(), ROW_HEIGHT),
    )
}

#[cfg(test)]
mod tests {
    use super::super::model::{read_enum, read_table};
    use super::*;
    use serde_json::Value;

    #[test]
    fn gives_the_shared_fixtures_sizes() {
        let fixtures: Value = serde_json::from_str(include_str!(
            "../../../../packages/contracts/fixtures/database-sizes.json"
        ))
        .expect("the fixtures are JSON");

        for case in fixtures["tables"].as_array().expect("tables") {
            let table = read_table(case["text"].as_str().expect("a text")).expect("a table");
            let (width, height) = table_size(&table);

            assert_eq!(
                width,
                case["width"].as_f64().expect("a width"),
                "{}",
                table.name
            );
            let content = (table_content_width(&table) * 100.0).round() / 100.0;
            assert_eq!(
                content,
                case["contentWidth"].as_f64().expect("a content width")
            );
            assert_eq!(
                height,
                case["height"].as_f64().expect("a height"),
                "{}",
                table.name
            );
        }

        for case in fixtures["views"].as_array().expect("views") {
            let view = super::super::views::read_view(case["text"].as_str().expect("a text"))
                .expect("a view");
            let (width, height) = view_size(&view);

            assert_eq!(width, case["width"].as_f64().expect("a width"));
            let content = (view_content_width(&view) * 100.0).round() / 100.0;
            assert_eq!(
                content,
                case["contentWidth"].as_f64().expect("a content width")
            );
            assert_eq!(height, case["height"].as_f64().expect("a height"));
        }

        for case in fixtures["enums"].as_array().expect("enums") {
            let enumeration = read_enum(case["text"].as_str().expect("a text")).expect("an enum");
            let (width, height) = enum_size(&enumeration);

            assert_eq!(width, case["width"].as_f64().expect("a width"));
            let content = (enum_content_width(&enumeration) * 100.0).round() / 100.0;
            assert_eq!(
                content,
                case["contentWidth"].as_f64().expect("a content width")
            );
            assert_eq!(height, case["height"].as_f64().expect("a height"));
        }
    }

    #[test]
    fn a_table_grows_with_its_rows_and_its_widest_row() {
        let mut table = super::super::model::new_table_def("t");
        let (width, height) = table_size(&table);
        assert_eq!(width, BLOCK_MIN_WIDTH);
        // Border, header, padding, one row
        assert_eq!(height, 2.0 + 44.0 + 10.0 + 34.0 + 10.0);

        table.columns.push(ColumnDef::blank(
            2,
            "a_rather_long_column_name_indeed",
            "timestamp with time zone",
        ));
        let (wide, taller) = table_size(&table);
        assert!(wide > BLOCK_MIN_WIDTH && wide % 8.0 == 0.0, "{wide}");
        assert_eq!(taller, height + 36.0);
        assert_eq!(rows_height(0, ROW_HEIGHT), 0.0);
    }

    #[test]
    fn flags_and_row_middles() {
        let mut column = ColumnDef::blank(1, "n", "int");
        assert!(flags_of(&column, false).is_empty());
        column.increment = Some("identity".into());
        column.not_null = true;
        column.check = Some("n > 0".into());
        assert_eq!(flags_of(&column, false), ["AI", "NN", "CK"]);
        column.pk = true;
        assert_eq!(flags_of(&column, true), ["AI", "CK", "IX"]);
        column.generated = Some(super::super::indexes::GeneratedDef {
            expr: "1".into(),
            stored: true,
        });
        assert_eq!(flags_of(&column, false), ["AI", "GEN", "CK"]);

        // The first row's middle: 1 + 44 + 10 + 17 = 72 of a block 100 high
        assert_eq!(row_middle(0, 100.0), 0.72);
    }

    #[test]
    fn detail_levels_show_their_rows_and_place_ends_on_them_or_the_header() {
        let mut table = super::super::model::new_table_def("t");
        table.columns.push(ColumnDef::blank(2, "a", "int"));
        table.columns.push(ColumnDef::blank(3, "b", "int"));
        let (full_width, _) = table_size(&table);

        table.detail = Detail::Keys;
        table.linked = vec![3];
        let names: Vec<&str> = shown_columns(&table)
            .iter()
            .map(|column| column.name.as_str())
            .collect();
        assert_eq!(names, ["id", "b"]);
        let (width, height) = table_size(&table);
        assert_eq!(height, table_height(&table));
        assert_eq!(height, 2.0 + 44.0 + 20.0 + 2.0 * 34.0 + 2.0);
        assert!(width >= full_width);
        // b is the second row shown; a, hidden, goes to the header
        assert_eq!(column_at(&table, 3, height), row_middle(1, height));
        assert_eq!(column_at(&table, 2, height), header_at(height));

        table.detail = Detail::Header;
        assert!(shown_columns(&table).is_empty());
        assert_eq!(table_size(&table).1, 46.0);
        // The level last in the text, and read back
        let text = super::super::model::write_table(&table);
        assert!(text.ends_with(r#"],"detail":"header"}"#), "{text}");
        assert_eq!(
            super::super::model::read_table(&text).map(|t| t.detail),
            Some(Detail::Header)
        );
    }
}
