// The marks of a database page (docs/specs/database-diagram.md, item 18, and docs/specs/database-behaviour.md, item
// 11): what is surely a slip in what it holds, and what nothing describes. Told and never refused, by the page's
// panel and by the agents' tool alike; a name that leads nowhere is one of them. Pure, over the database as it was
// read (database.rs).

use std::collections::{HashMap, HashSet};

use applied_contracts::database::{
    Column, EVERYONE, Right, State, Table, Trigger, TypeDef, TypeWhat, full_name, function_at,
    function_name, named_at, same_type, type_names,
};

use crate::database::{Block, Database};

/// Mark
///
/// Usage:  what is surely a slip on a page (item 18), told and never refused: its rule, the brick and
///         the column, or the arrow, it is on, none for what has no place on the board; `name`, what it
///         is about when that is none of them (a trigger, a role), "" otherwise; and a sentence that says
///         it. All are listed, and all but a purpose not said and a filter that may be missing are
///         underlined on the board.
#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub rule: &'static str,
    pub brick: Option<i64>,
    pub column: Option<u32>,
    pub arrow: Option<i64>,
    pub name: String,
    pub text: String,
}

/// The rules of the marks: two tables of the same name, a table without a key, a column without a
/// type, a relation between two different types, a table nothing says the purpose of.
pub const SAME_NAME: &str = "sameName";
pub const NO_KEY: &str = "noKey";
pub const NO_TYPE: &str = "noType";
pub const TYPES_DIFFER: &str = "typesDiffer";
pub const NO_PURPOSE: &str = "noPurpose";

/// Those of what a database does (docs/specs/database-behaviour.md, item 11): a name that leads nowhere on
/// the page; row rules on a table whose rows are not filtered; rows filtered without a rule, so that
/// nobody reads them; a table left without the filter while most of those holding the same column have it.
pub const NOT_THERE: &str = "notThere";
pub const FILTER_OFF: &str = "filterOff";
pub const NO_RULE: &str = "noRule";
pub const NOT_FILTERED: &str = "notFiltered";

/// How many tables must hold a column, more than half of them filtered, for one without the filter to be
/// told: of two, nothing says which is the slip.
const LEAST_HOLDING: usize = 3;

/// marks_of
///
/// Args:    database: a page's
/// Returns: its marks, table by table, then the relations'
pub fn marks_of(database: &Database) -> Vec<Mark> {
    let mut names: HashMap<String, usize> = HashMap::new();
    let mut marks = Vec::new();

    // A view and a table are named in one place
    for name in named_blocks(database) {
        *names.entry(name.to_lowercase()).or_default() += 1;
    }

    for table in &database.tables {
        let name = full_name(&table.def.schema, &table.def.name);
        let mut mark = |rule: &'static str, column: Option<u32>, text: String| {
            marks.push(Mark {
                rule,
                brick: Some(table.id),
                column,
                arrow: None,
                name: String::new(),
                text,
            });
        };

        if names[&name.to_lowercase()] > 1 {
            let text = format!("Another table is named {name} too");
            mark(SAME_NAME, None, text);
        }

        if !table.def.columns.iter().any(|column| column.key) {
            mark(NO_KEY, None, format!("{name} has no primary key"));
        }

        for column in table.def.columns.iter().filter(|c| c.kind.is_empty()) {
            let text = format!("{name}.{} has no type", column.name);
            mark(NO_TYPE, Some(column.id), text);
        }

        if table.def.purpose.is_empty() {
            mark(NO_PURPOSE, None, format!("Nothing says what {name} is for"));
        }
    }

    let types = type_names(database.types.iter().map(|one| &one.def));
    // A named type points at what it is made of as well as at itself
    let base = |kind: &str| base_type(kind, &database.types, &types);
    let joined = database
        .links
        .iter()
        .flat_map(|link| link.def.pairs.iter().map(move |pair| (link, *pair)));

    for (link, (from, to)) in joined {
        let ends = (
            column_of(database, link.from, from),
            column_of(database, link.to, to),
        );

        if let (Some((from, a)), Some((to, b))) = ends
            && !a.kind.is_empty()
            && !b.kind.is_empty()
            && !same_type(&a.kind, &b.kind)
            && !same_type(&base(&a.kind), &base(&b.kind))
        {
            marks.push(Mark {
                rule: TYPES_DIFFER,
                brick: None,
                column: None,
                arrow: Some(link.id),
                name: String::new(),
                text: format!(
                    "{}.{} is {} and {}.{} is {}",
                    full_name(&from.schema, &from.name),
                    a.name,
                    a.kind,
                    full_name(&to.schema, &to.name),
                    b.name,
                    b.kind
                ),
            });
        }
    }

    view_marks(database, &names, &mut marks);
    filter_marks(database, &mut marks);
    missing_marks(database, &mut marks);
    unsaid_marks(database, &mut marks);

    marks
}

// The whole names of the tables, then of the views: what a view reads is looked for among them
fn named_blocks(database: &Database) -> impl Iterator<Item = String> {
    read_from(database)
        .into_iter()
        .map(|(schema, name)| full_name(schema, name))
}

/// read_from
///
/// Args:    database: a page's
/// Returns: the schema and the name of what a view may read, as named_at takes them: the tables, then the
///          views
pub fn read_from(database: &Database) -> Vec<(&str, &str)> {
    let tables = database.tables.iter();
    let views = database.types.iter().filter(|one| one.def.view().is_some());

    tables
        .map(|one| (one.def.schema.as_str(), one.def.name.as_str()))
        .chain(views.map(|one| (one.def.schema.as_str(), one.def.name.as_str())))
        .collect()
}

fn on(rule: &'static str, brick: Option<i64>, name: &str, text: String) -> Mark {
    Mark {
        rule,
        brick,
        column: None,
        arrow: None,
        name: name.to_owned(),
        text,
    }
}

// Each view: its name, and what it reads
fn view_marks(database: &Database, names: &HashMap<String, usize>, marks: &mut Vec<Mark>) {
    let known = read_from(database);

    for (block, view) in database
        .types
        .iter()
        .filter_map(|one| Some((one, one.def.view()?)))
    {
        let name = full_name(&block.def.schema, &block.def.name);

        if names[&name.to_lowercase()] > 1 {
            let text = format!("Another table or view is named {name} too");
            marks.push(on(SAME_NAME, Some(block.id), "", text));
        }

        for read in &view.reads {
            if named_at(read, &known).is_none() {
                let text = format!("{name} reads {read}, which is not on the page");
                marks.push(on(NOT_THERE, Some(block.id), "", text));
            }
        }
    }
}

// The filter of the rows: off with rules, on without one, and missing where most have it
fn filter_marks(database: &Database, marks: &mut Vec<Mark>) {
    for table in &database.tables {
        let def = &table.def;
        let name = full_name(&def.schema, &def.name);

        if !def.policies.is_empty() && !def.filtered {
            let text = format!("{name} has row rules, but its rows are not filtered");
            marks.push(on(FILTER_OFF, Some(table.id), "", text));
        }

        if def.filtered && def.policies.is_empty() {
            let text = format!("{name} filters its rows without a rule: nobody reads them");
            marks.push(on(NO_RULE, Some(table.id), "", text));
        }
    }

    // The columns that tell whose a row is: those a rule's condition of their table names, as a word, else,
    // where the conditions name none (a function does it), those that point at another table. Any column
    // of the same name would do otherwise, and every table has an "id"
    let mut telling: HashSet<String> = HashSet::new();

    for table in database.tables.iter().map(|table| &table.def) {
        for policy in &table.policies {
            let said = format!("{} {}", policy.using, policy.check).to_lowercase();
            let words: HashSet<&str> = said
                .split(|letter: char| !letter.is_alphanumeric() && letter != '_')
                .collect();
            telling.extend(
                table
                    .columns
                    .iter()
                    .map(|column| column.name.to_lowercase())
                    .filter(|name| words.contains(name.as_str())),
            );
        }
    }

    if telling.is_empty() {
        for link in &database.links {
            for (from, _) in &link.def.pairs {
                if let Some((_, column)) = column_of(database, link.from, *from) {
                    telling.insert(column.name.to_lowercase());
                }
            }
        }
    }

    // Those that hold each, and how many of them are filtered
    let mut holding: HashMap<String, (usize, usize)> = HashMap::new();

    for table in &database.tables {
        for column in &table.def.columns {
            let name = column.name.to_lowercase();

            if telling.contains(&name) {
                let (held, filtered) = holding.entry(name).or_default();
                *held += 1;
                *filtered += usize::from(table.def.filtered);
            }
        }
    }

    for table in &database.tables {
        let def = &table.def;
        // Its rules say it already
        if def.filtered || !def.policies.is_empty() || def.state == State::Remove {
            continue;
        }

        let alone = def.columns.iter().find_map(|column| {
            let (held, filtered) = holding.get(&column.name.to_lowercase())?;
            (*held >= LEAST_HOLDING && filtered * 2 > *held).then_some((column, held, filtered))
        });

        if let Some((column, held, filtered)) = alone {
            marks.push(on(
                NOT_FILTERED,
                Some(table.id),
                "",
                format!(
                    "{} does not filter its rows, and {filtered} of the {held} tables with {} do",
                    full_name(&def.schema, &def.name),
                    column.name
                ),
            ));
        }
    }
}

// Every trigger with the block it is on, the tables' then the views'
fn triggers_of(database: &Database) -> impl Iterator<Item = (i64, String, &Trigger)> {
    let tables = database.tables.iter().map(|one| {
        let name = full_name(&one.def.schema, &one.def.name);
        (one.id, name, &one.def.triggers)
    });
    let views = database.types.iter().filter_map(|one| {
        let name = full_name(&one.def.schema, &one.def.name);
        Some((one.id, name, &one.def.view()?.triggers))
    });

    tables
        .chain(views)
        .flat_map(|(id, name, triggers)| triggers.iter().map(move |one| (id, name.clone(), one)))
}

// The functions and the roles named by a trigger, a rule or a right and not on the page: once each, however
// many name it, on the first that does
fn missing_marks(database: &Database, marks: &mut Vec<Mark>) {
    let mut told: HashSet<String> = HashSet::new();
    let mut tell = |kind: &str, word: &str, brick: Option<i64>, by: String| {
        if told.insert(format!("{kind} {}", word.trim().to_lowercase())) {
            let text = format!("The {kind} {word}, named by {by}, is not on the page");
            marks.push(on(NOT_THERE, brick, word, text));
        }
    };
    let roles: Vec<(&str, &str)> = database
        .page
        .roles
        .iter()
        .map(|role| ("", role.name.as_str()))
        .collect();
    let role_there =
        |word: &str| word.trim().eq_ignore_ascii_case(EVERYONE) || named_at(word, &roles).is_some();
    let absent = |rights: &[Right]| -> Vec<String> {
        rights
            .iter()
            .filter(|right| !role_there(&right.role))
            .map(|right| right.role.clone())
            .collect()
    };

    for (id, name, trigger) in triggers_of(database) {
        if !trigger.function.is_empty()
            && function_at(&trigger.function, &database.page.functions).is_none()
        {
            let by = format!("{name}.{}", trigger.name);
            tell("function", &trigger.function, Some(id), by);
        }
    }

    for table in &database.tables {
        let name = full_name(&table.def.schema, &table.def.name);

        for policy in &table.def.policies {
            for role in policy.roles.iter().filter(|role| !role_there(role)) {
                let by = format!("{name}.{}", policy.name);
                tell("role", role, Some(table.id), by);
            }
        }

        for role in absent(&table.def.rights) {
            tell("role", &role, Some(table.id), name.clone());
        }
    }

    for block in &database.types {
        for role in absent(block.def.view().map_or(&[][..], |view| &view.rights)) {
            let by = full_name(&block.def.schema, &block.def.name);
            tell("role", &role, Some(block.id), by);
        }
    }

    for function in &database.page.functions {
        for role in absent(&function.rights) {
            tell("role", &role, None, function_name(function));
        }
    }

    for schema in &database.page.schemas {
        for role in absent(&schema.rights) {
            tell("role", &role, None, format!("the schema {}", schema.name));
        }
    }
}

// What nothing describes, the tables having theirs above: the views, the triggers and the row rules, then the
// roles and the functions
fn unsaid_marks(database: &Database, marks: &mut Vec<Mark>) {
    for block in &database.types {
        if block.def.view().is_some() && block.def.purpose.is_empty() {
            let name = full_name(&block.def.schema, &block.def.name);
            let text = format!("Nothing says what the view {name} is for");
            marks.push(on(NO_PURPOSE, Some(block.id), "", text));
        }
    }

    let policies = database.tables.iter().flat_map(|table| {
        let of = full_name(&table.def.schema, &table.def.name);
        let policies = table.def.policies.iter();
        policies.map(move |one| (table.id, of.clone(), "row rule", &one.name, &one.purpose))
    });
    let said = triggers_of(database)
        .map(|(id, of, one)| (id, of, "trigger", &one.name, &one.purpose))
        .chain(policies);

    for (id, of, kind, name, _) in said.filter(|(.., purpose)| purpose.is_empty()) {
        let text = format!("Nothing says what the {kind} {name} of {of} guarantees");
        marks.push(on(NO_PURPOSE, Some(id), name, text));
    }

    for role in database
        .page
        .roles
        .iter()
        .filter(|one| one.purpose.is_empty())
    {
        let text = format!("Nothing says what the role {} is for", role.name);
        marks.push(on(NO_PURPOSE, None, &role.name, text));
    }

    for one in database
        .page
        .functions
        .iter()
        .filter(|one| one.purpose.is_empty())
    {
        let name = function_name(one);
        let text = format!("Nothing says what the function {name} guarantees");
        marks.push(on(NO_PURPOSE, None, &name, text));
    }
}

// What a column's type is in the end: a named type's own, an enum by its whole name, else the word itself
fn base_type(kind: &str, types: &[Block<TypeDef>], names: &[(&str, &str)]) -> String {
    let mut word = kind.to_owned();

    // One made of another, and so on; as many steps as there are types, as two may name each other
    for _ in 0..types.len() {
        let Some(at) = named_at(&word, names) else {
            break;
        };
        let def = &types[at].def;

        match &def.what {
            TypeWhat::Named { kind, .. } if !kind.is_empty() => word.clone_from(kind),
            _ => return full_name(&def.schema, &def.name),
        }
    }

    word
}

// A table of a page and one of its columns, by their numbers
fn column_of(database: &Database, table: i64, column: u32) -> Option<(&Table, &Column)> {
    let table = database.table(table)?;
    let column = table.columns.iter().find(|found| found.id == column)?;

    Some((table, column))
}
