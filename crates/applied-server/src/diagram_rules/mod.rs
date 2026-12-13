// The rules of the diagram pages (docs/specs/diagram-pages.md, item 6): a type's rules read the
// page's bricks and arrows with their roles and give problems, each a severity, a message and the
// bricks and arrows it is about. A problem marks, it never refuses: the page saves whatever it is
// given, and the problems are worked out after, from what was saved. Pure functions of a page's
// bricks and arrows, so they are tested without a server; `problems_of_page` reads a page and
// runs its type's rules.

pub mod columns;
pub mod database;
pub mod index_rules;
pub mod indexes;
pub mod layout;
pub mod model;
pub mod routine_rules;
pub mod routines;
pub mod views;

use applied_contracts::arrow::ArrowFields;
use applied_contracts::change::BrickFields;
use applied_contracts::chunk::cell_of;
use rusqlite::{Connection, params};
use serde_json::{Value, json};

use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::{BRICK_COLUMNS, brick_of_row};

/// Severity
///
/// Usage:  how bad a problem is: an error (red) breaks the diagram's meaning, a warning (amber)
/// is likely a slip.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Severity {
    Error,
    Warning,
}

/// Problem
///
/// Usage:  a broken rule: its severity, its message as the panel shows it, the bricks and arrows
/// it is about (their ids), the first being where the panel flies to, and the columns it is about
/// (a table brick's id and a column's id in its definition), whose rows the front outlines.
#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub severity: Severity,
    pub message: String,
    pub bricks: Vec<i64>,
    pub arrows: Vec<i64>,
    pub columns: Vec<(i64, u32)>,
}

impl Problem {
    /// json
    ///
    /// Returns: the problem as the API and the agents give it; `columns` is `[{ brick, id }]`,
    ///          empty when the problem is about no column
    pub fn json(&self) -> Value {
        json!({
            "severity": match self.severity {
                Severity::Error => "error",
                Severity::Warning => "warning",
            },
            "message": self.message,
            "bricks": self.bricks,
            "arrows": self.arrows,
            "columns": self
                .columns
                .iter()
                .map(|(brick, id)| json!({ "brick": brick, "id": id }))
                .collect::<Vec<_>>(),
        })
    }
}

/// problems_of_page
///
/// Args:    connection; page: a page's id
/// Returns: its problems, errors first, in the order its rules give them; none for a page that is
///          not a diagram, or of a type with no rules here; None when there is no such page
pub fn problems_of_page(
    connection: &Connection,
    page: i64,
) -> Result<Option<Vec<Problem>>, crate::db::DbError> {
    Ok(problems_with_pages(connection, page)?
        .map(|problems| problems.into_iter().map(|(problem, _)| problem).collect()))
}

/// problems_with_pages
///
/// Args:    connection; page: a page's id
/// Returns: as problems_of_page, each with the page whose ids it names: on a page of a model with
///          views (docs/specs/database-model-pages.md, item 18), the model's problems, found on
///          its main page, named by this page's copies when it holds them all, else by the main
///          page's; and the objects on a view that are not in the model
pub fn problems_with_pages(
    connection: &Connection,
    page: i64,
) -> Result<Option<Vec<(Problem, i64)>>, crate::db::DbError> {
    if let Some(model) =
        crate::models::model_of_page(connection, page)?.filter(crate::models::Model::has_views)
    {
        return Ok(Some(crate::models::model_problems(
            connection, &model, page,
        )?));
    }

    Ok(page_problems(connection, page)?.map(|problems| {
        problems
            .into_iter()
            .map(|problem| (problem, page))
            .collect()
    }))
}

/// page_problems
///
/// Args:    connection; page: a page's id
/// Returns: its own problems, its type's rules run on its bricks and arrows alone
pub fn page_problems(
    connection: &Connection,
    page: i64,
) -> Result<Option<Vec<Problem>>, crate::db::DbError> {
    let Some((diagram, _, region)) = crate::notebook::diagram_of(connection, page)? else {
        return Ok(None);
    };
    let Some(diagram) = diagram else {
        return Ok(Some(Vec::new()));
    };
    let (bricks, arrows) = page_contents(connection, region)?;
    let mut problems = match diagram.as_str() {
        "database" => database::problems(&bricks, &arrows),
        _ => Vec::new(),
    };
    problems.sort_by_key(|problem| problem.severity == Severity::Warning);

    Ok(Some(problems))
}

/// Contents
///
/// Usage:  a page's bricks and arrows, by id, as the rules read them.
pub type Contents = (Vec<(i64, BrickFields)>, Vec<(i64, ArrowFields)>);

/// page_contents
///
/// Args:    connection; region: a page's
/// Returns: its bricks with a role, and its arrows with one, by id: the rules read nothing else
///          (an annotation is never checked). Read through the cells' index over the region's box
pub fn page_contents(connection: &Connection, region: u32) -> Result<Contents, crate::db::DbError> {
    let area = crate::agents::Region::of(region);
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {BRICK_COLUMNS} FROM brick
         WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
           AND x >= ?5 AND x < ?6 AND y >= ?7 AND y < ?8 AND role > 0
         ORDER BY id"
    ))?;
    let bricks = statement
        .query_map(
            params![
                cell_of(area.min.1),
                cell_of(area.max.1),
                cell_of(area.min.0),
                cell_of(area.max.0),
                area.min.0,
                area.max.0,
                area.min.1,
                area.max.1
            ],
            |row| Ok((row.get::<_, i64>(0)?, brick_of_row(row, 1)?)),
        )?
        .collect::<Result<Vec<_>, _>>()?;
    // An arrow is the page's when its start lies in the region; a diagram page is never the
    // board's own region (its first page, a whiteboard), so the insides' index serves
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {ARROW_COLUMNS} FROM arrow
         WHERE start_x >= 1073741824.0 AND role > 0 AND start_x >= ?1 AND start_x < ?2 AND start_y >= ?3 AND start_y < ?4
         ORDER BY id"
    ))?;
    let arrows = statement
        .query_map(
            params![area.min.0, area.max.0, area.min.1, area.max.1],
            |row| Ok((row.get::<_, i64>(0)?, fields_of(row, 1)?)),
        )?
        .collect::<Result<Vec<_>, _>>()?;

    Ok((bricks, arrows))
}
