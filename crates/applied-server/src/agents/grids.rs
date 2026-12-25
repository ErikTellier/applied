// The small tables of a whiteboard as agents write and read them (docs/specs/one-simple-app.md, items 21 and 22):
// kind "table", its rows of texts, the first its head, its columns' widths and alignments, and its cells
// changed one at a time. The contracts hold what a table may be (grid.rs).

use applied_contracts::brick::{Paints, text_size_code};
use applied_contracts::change::BrickFields;
use applied_contracts::grid::{
    Grid, GridCell, GridColumn, MAX_COLUMN_WIDTH, MAX_GRID_COLUMNS, MAX_GRID_ROWS,
    MIN_COLUMN_WIDTH, cell_text, read_grid, write_grid,
};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::board::{fill_named, fill_view};
use super::visual::{ALIGN_NAMES, known_fields};
use super::{ToolError, refuse};
use crate::grid_paint::grid_height;
use crate::lettering::TextFont;

/// A new column's width, in board units, as the board gives one.
const NEW_COLUMN: u32 = 140;

/// What only a table takes.
const FIELDS: [&str; 3] = ["rows", "columns", "cells"];

fn list<'a>(args: &'a Value, name: &str) -> Result<Option<&'a Vec<Value>>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(items)) => Ok(Some(items)),
        Some(_) => refuse(format!("{name}: a list")),
    }
}

// A cell's words, a number written as it is given
fn words(value: &Value, at: &str) -> Result<String, ToolError> {
    match value {
        Value::String(text) => Ok(cell_text(text)),
        Value::Number(number) => Ok(number.to_string()),
        Value::Null => Ok(String::new()),
        _ => refuse(format!("{at}: a text")),
    }
}

fn whole(value: &Value, name: &str, at: &str, below: usize) -> Result<usize, ToolError> {
    match value.get(name).and_then(Value::as_u64) {
        Some(index) if (index as usize) < below => Ok(index as usize),
        _ => refuse(format!(
            "{at}.{name}: a whole number from 0 to {}",
            below - 1
        )),
    }
}

fn change_column(column: &mut GridColumn, given: &Value, at: &str) -> Result<(), ToolError> {
    if given.is_null() {
        return Ok(());
    }

    known_fields(given, at, &["width", "align"])?;

    if let Some(width) = given.get("width").filter(|width| !width.is_null()) {
        let range = f64::from(MIN_COLUMN_WIDTH)..=f64::from(MAX_COLUMN_WIDTH);

        match width.as_f64().filter(|width| range.contains(width)) {
            Some(width) => column.width = width.round() as u32,
            None => {
                return refuse(format!(
                    "{at}.width: {MIN_COLUMN_WIDTH} to {MAX_COLUMN_WIDTH}"
                ));
            }
        }
    }

    if let Some(align) = given.get("align").filter(|align| !align.is_null()) {
        column.align = match align.as_str() {
            Some("auto") => None,
            Some(name) if ALIGN_NAMES.contains(&name) => ALIGN_NAMES
                .iter()
                .position(|one| *one == name)
                .map(|at| at as u8),
            _ => return refuse(format!("{at}.align: auto, {}", ALIGN_NAMES.join(", "))),
        };
    }

    Ok(())
}

/// apply_grid
///
/// Args:    connection; args: what an agent gives a brick: `{ rows?, columns?, cells? }`; brick: a table, new
///          (its text empty) or as it is; sized: whether its width was given with them
/// Returns: once its cells and columns are as asked, its brick as wide as its columns when they changed and as
///          tall as its rows
pub fn apply_grid(
    connection: &Connection,
    args: &Value,
    brick: &mut BrickFields,
    sized: bool,
) -> Result<(), ToolError> {
    let held = read_grid(&brick.text);
    let new = held.is_none();
    let mut grid = held.unwrap_or_else(|| Grid {
        columns: Vec::new(),
        rows: Vec::new(),
    });

    if !new {
        // The columns as they are drawn: shares of the brick's width
        let total: f64 = (grid.columns.iter()).map(|one| f64::from(one.width)).sum();

        for column in &mut grid.columns {
            let width = f64::from(column.width) / total * brick.width;
            column.width = (width.round() as u32).clamp(MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH);
        }
    }

    let empty = vec![json!(["", "", ""]); 3];
    let rows = list(args, "rows")?;
    let columns = list(args, "columns")?;

    if let Some(rows) = rows.or(new.then_some(&empty)) {
        if rows.is_empty() || rows.len() > MAX_GRID_ROWS {
            return refuse(format!("rows: 1 to {MAX_GRID_ROWS}, the first the head"));
        }

        let mut read = Vec::with_capacity(rows.len());

        for (r, row) in rows.iter().enumerate() {
            let Some(cells) = row.as_array() else {
                return refuse(format!("rows[{r}]: a list of texts, a cell each"));
            };
            let mut line = Vec::with_capacity(cells.len());

            for (c, cell) in cells.iter().enumerate() {
                // A cell keeps its fill where it was
                let fill = (grid.rows.get(r).and_then(|row| row.get(c))).and_then(|cell| cell.fill);
                let text = words(cell, &format!("rows[{r}][{c}]"))?;
                line.push(GridCell { text, fill });
            }

            read.push(line);
        }

        let across = read.iter().map(Vec::len).max().unwrap_or(0);

        if across == 0 || across > MAX_GRID_COLUMNS {
            return refuse(format!("rows: 1 to {MAX_GRID_COLUMNS} cells each"));
        }

        for row in &mut read {
            row.resize(across, GridCell::default());
        }

        grid.rows = read;
        grid.columns.resize(
            across,
            GridColumn {
                width: NEW_COLUMN,
                align: None,
            },
        );
    }

    if let Some(columns) = columns {
        if columns.len() > grid.columns.len() {
            return refuse(format!("columns: the table has {}", grid.columns.len()));
        }

        for (c, given) in columns.iter().enumerate() {
            change_column(&mut grid.columns[c], given, &format!("columns[{c}]"))?;
        }
    }

    for (i, given) in list(args, "cells")?.into_iter().flatten().enumerate() {
        let at = format!("cells[{i}]");
        known_fields(given, &at, &["row", "column", "text", "fill"])?;
        let row = whole(given, "row", &at, grid.rows.len())?;
        let column = whole(given, "column", &at, grid.columns.len())?;
        let cell = &mut grid.rows[row][column];

        if let Some(text) = given.get("text") {
            cell.text = words(text, &format!("{at}.text"))?;
        }

        match given.get("fill") {
            None => {}
            Some(Value::Null) => cell.fill = None,
            Some(Value::String(name)) if name == "none" => cell.fill = None,
            Some(Value::String(name)) => cell.fill = Some(fill_named(connection, name)?),
            Some(_) => return refuse(format!("{at}.fill: a colour's name, or none")),
        }
    }

    let text = write_grid(&grid);

    if read_grid(&text).is_none() {
        return refuse("a table: 100000 characters at most, its cells together");
    }

    if !sized && (new || rows.is_some() || columns.is_some()) {
        brick.width = (grid.columns.iter()).map(|one| f64::from(one.width)).sum();
    }

    brick.text = text;
    brick.height = height_of(brick);
    Ok(())
}

/// height_of
///
/// Args:    brick: a table
/// Returns: how tall it is: its rows, whatever it was given
pub fn height_of(brick: &BrickFields) -> f64 {
    let size = text_size_code(brick.text_size, brick.text_px);
    let font = TextFont::of(brick.font, brick.line_height, "");
    grid_height(&brick.text, size, font, brick.width).unwrap_or(brick.height)
}

/// no_grid
///
/// Args:    args: given to a brick that is no table
/// Returns: a refusal when they hold what only a table takes
pub fn no_grid(args: &Value) -> Result<(), ToolError> {
    match FIELDS
        .iter()
        .find(|name| args.get(**name).is_some_and(|value| !value.is_null()))
    {
        Some(name) => refuse(format!("{name}: only for kind table")),
        None => Ok(()),
    }
}

/// grid_view
///
/// Args:    brick: a table; paints: the board's colours; value: the brick as agents read it, given its rows, its
///          columns and its cells' own fills as edit_whiteboard takes them
pub fn grid_view(brick: &BrickFields, paints: &Paints, value: &mut Map<String, Value>) {
    let Some(grid) = read_grid(&brick.text) else {
        return;
    };
    let rows: Vec<Vec<&str>> = (grid.rows.iter())
        .map(|row| row.iter().map(|cell| cell.text.as_str()).collect())
        .collect();
    let columns: Vec<Value> = (grid.columns.iter())
        .map(|column| {
            let align = column
                .align
                .map_or("auto", |at| ALIGN_NAMES[usize::from(at)]);
            json!({ "width": column.width, "align": align })
        })
        .collect();
    let mut filled = Vec::new();

    for (r, row) in grid.rows.iter().enumerate() {
        for (c, cell) in row.iter().enumerate() {
            if let Some(fill) = cell.fill {
                filled.push(json!({ "row": r, "column": c, "fill": fill_view(fill, paints) }));
            }
        }
    }

    value.insert("rows".into(), json!(rows));
    value.insert("columns".into(), json!(columns));

    if !filled.is_empty() {
        value.insert("cells".into(), json!(filled));
    }
}

/// rows_schema, columns_schema, cells_schema
///
/// Returns: what a table takes, as the tools say it
pub fn rows_schema() -> Value {
    json!({ "type": "array", "items": { "type": "array", "items": { "type": ["string", "number"] } }, "description": "kind table: its cells, a list a row, the first its head: [[\"Part\", \"Price\"], [\"Camera\", \"410 €\"]]. On update, all of its rows. 50 columns and 500 rows at most. A column that holds only numbers is at the right." })
}

pub fn columns_schema() -> Value {
    json!({ "type": "array", "items": { "type": ["object", "null"], "properties": { "width": { "type": "number" }, "align": { "type": "string", "enum": ["auto", "left", "center", "right"] } } }, "description": "kind table: its columns in their order: a width in units (140 by default), an alignment." })
}

pub fn cells_schema() -> Value {
    json!({ "type": "array", "items": { "type": "object", "properties": { "row": { "type": "integer" }, "column": { "type": "integer" }, "text": { "type": "string" }, "fill": { "type": ["string", "null"] } }, "required": ["row", "column"] }, "description": "kind table: some of its cells changed, each by its row (0 the head) and its column (from 0): its text, its fill." })
}
