// What the project's search finds in its databases (docs/specs/database-diagram.md, item 16): the tables,
// their columns, the enums and their values, the named types, by name and by what is written about them, and
// what a group or a relation is for; and its views, its triggers, its row rules, and its page's roles, functions and
// extensions (docs/specs/database-behaviour.md, item 12). The words are looked for in the definitions as they read, never in their
// JSON, whose own words ("kind", "purpose") would find every table. Read through the two small indexes of the
// definitions, so that a board of a million bricks costs no more here than one of a hundred.

use applied_contracts::database::{
    Definition, PageDef, Table, TypeDef, TypeWhat, function_name, read_definition, read_page_def,
};
use applied_contracts::fold::fold;
use rusqlite::Connection;

use crate::db::DbError;

/// DatabaseHit
///
/// Usage:  something found: the brick or the arrow it is on, its box, the title of the group it is in;
///         `text`, what holds the words; `of`, what that is said of ("auth.session.user_id" for what a
///         column is for), "" when the text is the name itself; the column to select, if one. A role,
///         a function or an extension has no place on the board: `held` says which it is and on which
///         page, `id` being its number there.
pub struct DatabaseHit {
    pub arrow: bool,
    pub held: Option<(&'static str, i64)>,
    pub id: i64,
    pub at: [f64; 4],
    pub group: Option<String>,
    pub text: String,
    pub of: String,
    pub column: Option<u32>,
}

// What is found in one definition: whether it is a name, its text, what it is said of, its column
type Said = (bool, String, String, Option<u32>);

/// qualified
///
/// Args:    schema, name: a table's or a type's
/// Returns: the name that tells it from one of another schema ("auth.session"), the name alone without one
pub fn qualified(schema: &str, name: &str) -> String {
    if schema.is_empty() {
        name.to_owned()
    } else {
        format!("{schema}.{name}")
    }
}

fn in_table(table: &Table, holds: &dyn Fn(&str) -> bool) -> Vec<Said> {
    let name = qualified(&table.schema, &table.name);
    let mut found = Vec::new();

    if holds(&name) {
        found.push((true, name.clone(), String::new(), None));
    }

    if holds(&table.purpose) {
        found.push((false, table.purpose.clone(), name.clone(), None));
    }

    for column in &table.columns {
        // By its whole name too ("session.user_id"), but not each of a table's because the table's is found
        let whole = format!("{name}.{}", column.name);

        if holds(&column.name) || (holds(&whole) && !holds(&name)) {
            found.push((true, column.name.clone(), name.clone(), Some(column.id)));
        }

        if holds(&column.purpose) {
            found.push((false, column.purpose.clone(), whole, Some(column.id)));
        }
    }

    for index in &table.indexes {
        for text in [&index.name, &index.purpose] {
            if holds(text) {
                found.push((false, text.clone(), name.clone(), None));
            }
        }
    }

    for rule in &table.rules {
        for text in [&rule.name, &rule.purpose] {
            if holds(text) {
                found.push((false, text.clone(), name.clone(), None));
            }
        }
    }

    let triggers = table.triggers.iter().map(|one| (&one.name, &one.purpose));
    let policies = table.policies.iter().map(|one| (&one.name, &one.purpose));
    found.extend(in_named(&name, triggers.chain(policies), holds));

    found
}

// The triggers and the row rules of a block, each its name and what it is for
fn in_named<'a>(
    of: &str,
    list: impl Iterator<Item = (&'a String, &'a String)>,
    holds: &dyn Fn(&str) -> bool,
) -> Vec<Said> {
    let mut found = Vec::new();

    for (its, purpose) in list {
        if holds(its) {
            found.push((true, its.clone(), of.to_owned(), None));
        }

        if holds(purpose) {
            found.push((false, purpose.clone(), format!("{of}.{its}"), None));
        }
    }

    found
}

// What a page holds that is no block: what it is, its number, and what is found in it
fn in_page(
    page: &PageDef,
    holds: &dyn Fn(&str) -> bool,
) -> Vec<(&'static str, u32, bool, String, String)> {
    let roles = page
        .roles
        .iter()
        .map(|one| ("role", one.id, one.name.clone(), one.purpose.as_str()));
    let functions = page
        .functions
        .iter()
        .map(|one| ("function", one.id, function_name(one), one.purpose.as_str()));
    let extensions = page
        .extensions
        .iter()
        .map(|one| ("extension", 0, one.clone(), ""));
    let mut found = Vec::new();

    for (kind, id, name, purpose) in roles.chain(functions).chain(extensions) {
        if holds(&name) {
            found.push((kind, id, true, name.clone(), kind.to_owned()));
        }

        if holds(purpose) {
            found.push((kind, id, false, purpose.to_owned(), name));
        }
    }

    found
}

fn in_type(def: &TypeDef, holds: &dyn Fn(&str) -> bool) -> Vec<Said> {
    let name = qualified(&def.schema, &def.name);
    let mut found = Vec::new();

    if holds(&name) {
        found.push((true, name.clone(), String::new(), None));
    }

    if holds(&def.purpose) {
        found.push((false, def.purpose.clone(), name.clone(), None));
    }

    if let TypeWhat::Enum(values) = &def.what {
        for value in values {
            if holds(&value.name) {
                found.push((true, value.name.clone(), name.clone(), None));
            }

            if holds(&value.purpose) {
                found.push((
                    false,
                    value.purpose.clone(),
                    format!("{name}.{}", value.name),
                    None,
                ));
            }
        }
    }

    if let TypeWhat::View(view) = &def.what {
        for column in &view.columns {
            if holds(&column.name) {
                found.push((true, column.name.clone(), name.clone(), None));
            }

            if holds(&column.purpose) {
                let whole = format!("{name}.{}", column.name);
                found.push((false, column.purpose.clone(), whole, None));
            }
        }

        let triggers = view.triggers.iter().map(|one| (&one.name, &one.purpose));
        found.extend(in_named(&name, triggers, holds));
    }

    found
}

/// find_in_databases
///
/// Args:    connection; wanted: the words, folded (applied_contracts::fold), never empty
/// Returns: what holds them, the names first, then what is written about them, each in the order the
///          objects were made
pub fn find_in_databases(
    connection: &Connection,
    wanted: &str,
) -> Result<Vec<DatabaseHit>, DbError> {
    let holds = |text: &str| !text.is_empty() && fold(text).contains(wanted);
    let mut names = Vec::new();
    let mut written = Vec::new();

    for (arrow, sql) in [(false, BLOCKS), (true, RELATIONS)] {
        let mut statement = connection.prepare_cached(sql)?;
        let mut rows = statement.query([])?;

        while let Some(row) = rows.next()? {
            let said = match read_definition(row.get_ref(5)?.as_str().unwrap_or("")) {
                Some(Definition::Table(table)) => in_table(&table, &holds),
                Some(Definition::Type(def)) => in_type(&def, &holds),
                // Its name is its frame's text, found as any text
                Some(Definition::Group(group)) if holds(&group.purpose) => {
                    vec![(false, group.purpose, row.get(6)?, None)]
                }
                Some(Definition::Relation(relation)) => [
                    (true, relation.name, String::new(), None),
                    (false, relation.purpose, String::new(), None),
                ]
                .into_iter()
                .filter(|(_, text, _, _)| holds(text))
                .collect(),
                _ => continue,
            };

            for (named, text, of, column) in said {
                let hit = DatabaseHit {
                    arrow,
                    held: None,
                    id: row.get(0)?,
                    at: [row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?],
                    group: row.get(7)?,
                    text,
                    of,
                    column,
                };
                (if named { &mut names } else { &mut written }).push(hit);
            }
        }
    }

    let mut statement =
        connection.prepare_cached("SELECT id, database FROM page WHERE database <> ''")?;
    let mut rows = statement.query([])?;

    while let Some(row) = rows.next()? {
        let page = read_page_def(row.get_ref(1)?.as_str().unwrap_or("")).unwrap_or_default();

        for (kind, id, named, text, of) in in_page(&page, &holds) {
            let hit = DatabaseHit {
                arrow: false,
                held: Some((kind, row.get(0)?)),
                id: i64::from(id),
                at: [0.0; 4],
                group: None,
                text,
                of,
                column: None,
            };
            (if named { &mut names } else { &mut written }).push(hit);
        }
    }

    names.append(&mut written);
    Ok(names)
}

const BLOCKS: &str = "SELECT b.id, b.x, b.y, b.width, b.height, b.definition, b.text, f.text
     FROM brick b INDEXED BY brick_definition_idx LEFT JOIN brick f ON f.id = b.parent
     WHERE b.definition <> '' ORDER BY b.id";
const RELATIONS: &str = "SELECT a.id, min(s.x, e.x), min(s.y, e.y),
            max(s.x + s.width, e.x + e.width) - min(s.x, e.x),
            max(s.y + s.height, e.y + e.height) - min(s.y, e.y), a.definition, '', NULL
     FROM arrow a INDEXED BY arrow_definition_idx
     JOIN brick s ON s.id = a.start_brick JOIN brick e ON e.id = a.end_brick
     WHERE a.definition <> '' ORDER BY a.id";
