// The rules of the diagram pages (docs/specs/diagram-pages.md, item 6): a type's rules read the
// page's bricks and arrows with their roles and give problems, each a severity, a message and the
// bricks and arrows it is about. A problem marks, it never refuses: the page saves whatever it is
// given, and the problems are worked out after, from what was saved. Pure functions of a page's
// bricks and arrows, so they are tested without a server; `problems_of_page` reads a page and
// runs its type's rules.

pub mod columns;
pub mod database;
pub mod database_design;
pub mod index_rules;
pub mod indexes;
pub mod layout;
pub mod model;
pub mod naming;
pub mod reserved;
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
/// is likely a slip, a hint (grey) is advice a sound schema may go without
/// (docs/specs/database-design-checks.md, item 1). In that order, the list's.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    Error,
    Warning,
    Hint,
}

impl Severity {
    /// name
    ///
    /// Returns: its name as the API and the agents give it
    pub fn name(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
            Severity::Hint => "hint",
        }
    }
}

/// Owner
///
/// Usage:  the object a problem's ignore is kept on (docs/specs/database-design-checks.md, item
/// 23): a table's or an enum's brick, a column of a table, or a relation's arrow; None for a
/// problem nothing owns (it cannot be ignored).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Owner {
    None,
    Brick(i64),
    Column(i64, u32),
    Arrow(i64),
}

impl Owner {
    /// json
    ///
    /// Returns: the owner as the API gives it: `{ brick }`, `{ brick, column }`, `{ arrow }`, or
    ///          null
    pub fn json(self) -> Value {
        match self {
            Owner::None => Value::Null,
            Owner::Brick(brick) => json!({ "brick": brick }),
            Owner::Column(brick, column) => json!({ "brick": brick, "column": column }),
            Owner::Arrow(arrow) => json!({ "arrow": arrow }),
        }
    }
}

/// Fix
///
/// Usage:  a quick fix (docs/specs/database-design-checks.md, item 25): its label as its button
/// says it, the edit the front makes through DatabaseEditing (`{ kind, … }` by ids: `rename`,
/// `set_column`, `set_relation`, `delete_relation`), and the `edit_database` operation an agent
/// applies for the same edit.
#[derive(Clone, Debug, PartialEq)]
pub struct Fix {
    pub label: String,
    pub edit: Value,
    pub op: Value,
}

/// Problem
///
/// Usage:  a broken rule: its severity, its message as the panel shows it, the bricks and arrows
/// it is about (their ids), the first being where the panel flies to, and the columns it is about
/// (a table brick's id and a column's id in its definition), whose rows the front outlines. Its
/// rule's id, the object its ignore is kept on and its quick fixes
/// (docs/specs/database-design-checks.md, items 3, 23 and 25).
#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub severity: Severity,
    pub message: String,
    pub bricks: Vec<i64>,
    pub arrows: Vec<i64>,
    pub columns: Vec<(i64, u32)>,
    pub rule: &'static str,
    pub owner: Owner,
    pub fixes: Vec<Fix>,
}

impl Problem {
    /// new
    ///
    /// Args:    rule: its id; severity; message
    /// Returns: a problem about nothing yet, owned by nothing, with no fix
    pub fn new(rule: &'static str, severity: Severity, message: String) -> Self {
        Self {
            severity,
            message,
            bricks: Vec::new(),
            arrows: Vec::new(),
            columns: Vec::new(),
            rule,
            owner: Owner::None,
            fixes: Vec::new(),
        }
    }

    /// rule
    ///
    /// Args:    rule: its rule's id
    /// Returns: the problem with it, its owner made the default one (`owned`) when it has none
    pub fn rule(mut self, rule: &'static str) -> Self {
        self.rule = rule;
        if self.owner == Owner::None {
            self.owner = self.default_owner();
        }
        self
    }

    /// owned
    ///
    /// Args:    owner: where its ignore is kept
    /// Returns: the problem with it
    pub fn owned(mut self, owner: Owner) -> Self {
        self.owner = owner;
        self
    }

    /// fix
    ///
    /// Args:    fix: one more quick fix
    /// Returns: the problem with it
    pub fn fix(mut self, fix: Fix) -> Self {
        self.fixes.push(fix);
        self
    }

    // Its first column, else its first relation, else its first brick: the object a problem is
    // first about
    fn default_owner(&self) -> Owner {
        if let Some((brick, column)) = self.columns.first() {
            Owner::Column(*brick, *column)
        } else if let Some(arrow) = self.arrows.first() {
            Owner::Arrow(*arrow)
        } else if let Some(brick) = self.bricks.first() {
            Owner::Brick(*brick)
        } else {
            Owner::None
        }
    }

    /// json
    ///
    /// Returns: the problem as the API and the agents give it; `columns` is `[{ brick, id }]`,
    ///          empty when the problem is about no column
    pub fn json(&self) -> Value {
        json!({
            "rule": self.rule,
            "severity": self.severity.name(),
            "message": self.message,
            "bricks": self.bricks,
            "arrows": self.arrows,
            "columns": self
                .columns
                .iter()
                .map(|(brick, id)| json!({ "brick": brick, "id": id }))
                .collect::<Vec<_>>(),
            "owner": self.owner.json(),
            "fixes": self
                .fixes
                .iter()
                .map(|fix| {
                    let mut edit = fix.edit.clone();
                    if let Value::Object(map) = &mut edit {
                        map.insert("label".into(), json!(fix.label));
                        map.insert("op".into(), fix.op.clone());
                    }
                    edit
                })
                .collect::<Vec<_>>(),
        })
    }
}

/// The most problems an answer lists (docs/specs/database-design-checks.md, "Performance"): the
/// first ones, errors first; the counts stay true.
pub const LISTED_PROBLEMS: usize = 1000;

/// Checked
///
/// Usage:  a page's problems, errors then warnings then hints, and those ignored on their objects
/// apart (docs/specs/database-design-checks.md, items 22 and 24).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Checked {
    pub problems: Vec<Problem>,
    pub ignored: Vec<Problem>,
}

impl Checked {
    /// json
    ///
    /// Returns: `{ problems, ignored, counts: { error, warning, hint, ignored } }`, each list
    ///          cut at LISTED_PROBLEMS
    pub fn json(&self) -> Value {
        let count = |severity| {
            self.problems
                .iter()
                .filter(|problem| problem.severity == severity)
                .count()
        };
        let listed = |list: &[Problem]| -> Vec<Value> {
            list.iter()
                .take(LISTED_PROBLEMS)
                .map(Problem::json)
                .collect()
        };

        json!({
            "problems": listed(&self.problems),
            "ignored": listed(&self.ignored),
            "counts": {
                "error": count(Severity::Error),
                "warning": count(Severity::Warning),
                "hint": count(Severity::Hint),
                "ignored": self.ignored.len(),
            },
        })
    }
}

/// problems_of_page
///
/// Args:    connection; page: a page's id
/// Returns: its problems not ignored, errors first, in the order its rules give them; none for a
///          page that is not a diagram, or of a type with no rules here; None when there is no
///          such page
pub fn problems_of_page(
    connection: &Connection,
    page: i64,
) -> Result<Option<Vec<Problem>>, crate::db::DbError> {
    Ok(checked_with_pages(connection, page)?.map(|checked| {
        checked
            .problems
            .into_iter()
            .map(|(problem, _)| problem)
            .collect()
    }))
}

/// CheckedPages
///
/// Usage:  a page's problems and those ignored, as Checked, each with the page whose ids it
/// names: another page of its model for a problem about objects this page lacks
/// (docs/specs/database-model-pages.md, item 18).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CheckedPages {
    pub problems: Vec<(Problem, i64)>,
    pub ignored: Vec<(Problem, i64)>,
}

impl CheckedPages {
    /// json
    ///
    /// Args:    page: the page asked
    /// Returns: as Checked's json, a problem about another page's objects naming that `page`
    pub fn json(&self, page: i64) -> Value {
        let checked = Checked {
            problems: self
                .problems
                .iter()
                .map(|(problem, _)| problem.clone())
                .collect(),
            ignored: self
                .ignored
                .iter()
                .map(|(problem, _)| problem.clone())
                .collect(),
        };
        let mut value = checked.json();

        for (list, pages) in [("problems", &self.problems), ("ignored", &self.ignored)] {
            if let Some(Value::Array(items)) = value.get_mut(list) {
                for (item, (_, on)) in items.iter_mut().zip(pages.iter()) {
                    if let Some(fields) = item.as_object_mut()
                        && *on != page
                    {
                        fields.insert("page".into(), json!(on));
                    }
                }
            }
        }

        value
    }
}

/// checked_with_pages
///
/// Args:    connection; page: a page's id
/// Returns: as checked_page, each problem with the page whose ids it names: on a page of a model
///          with views (docs/specs/database-model-pages.md, item 18), the model's problems, found
///          on its main page, named by this page's copies when it holds them all, else by the
///          main page's; and the objects on a view that are not in the model
pub fn checked_with_pages(
    connection: &Connection,
    page: i64,
) -> Result<Option<CheckedPages>, crate::db::DbError> {
    if let Some(model) =
        crate::models::model_of_page(connection, page)?.filter(crate::models::Model::has_views)
    {
        return Ok(Some(crate::models::model_problems(
            connection, &model, page,
        )?));
    }

    Ok(checked_page(connection, page)?.map(|checked| CheckedPages {
        problems: checked
            .problems
            .into_iter()
            .map(|problem| (problem, page))
            .collect(),
        ignored: checked
            .ignored
            .into_iter()
            .map(|problem| (problem, page))
            .collect(),
    }))
}

/// checked_page
///
/// Args:    connection; page: a page's id
/// Returns: its own problems, its type's rules run on its bricks and arrows alone, errors then
///          warnings then hints, in the order its rules give them, and those ignored apart; the
///          page's settings turn design checks off (docs/specs/database-design-checks.md, item
///          21). None when there is no such page
pub fn checked_page(
    connection: &Connection,
    page: i64,
) -> Result<Option<Checked>, crate::db::DbError> {
    let Some((diagram, settings, region)) = crate::notebook::diagram_of(connection, page)? else {
        return Ok(None);
    };
    let Some(diagram) = diagram else {
        return Ok(Some(Checked::default()));
    };
    let (bricks, arrows) = page_contents(connection, region)?;
    let checked = match diagram.as_str() {
        "database" => database::checked(&bricks, &arrows, &database_design::Checks::of(&settings)),
        _ => Checked::default(),
    };

    Ok(Some(checked))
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
