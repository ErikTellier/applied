// What a database does and who may touch it, in the agents' tools (docs/specs/database-behaviour.md, item 13):
// a table's triggers, row rules and rights, its views, and what the page holds that is no block, its functions,
// its roles, the rights on its schemas and its extensions. Said by `edit_database` in the very words
// `read_database` gives, so that what is read can be given back.
//
// A list given replaces the one there is, as the indexes and the rules do, but what keeps its name (a role, for
// a right) keeps its number: an undo and the window hold on to it. Everything is named by words: what a word
// does not find is a mark, never a refusal, and what is called otherwise is followed by who names it.

use applied_contracts::database::{
    COLUMN_ACTIONS, Column, FUNCTION_ACTIONS, Function, MAX_DEFINITION_LENGTH, MAX_EXPRESSION,
    POLICY_ACTIONS, PageDef, Policy, Right, Role, SCHEMA_ACTIONS, Schema, State, TABLE_ACTIONS,
    TRIGGER_EVENTS, Table, Trigger, TypeDef, TypeWhat, View, full_name, function_at, function_name,
    renamed_function, renamed_word, write_page_def,
};
use serde_json::{Map, Value, json};

use super::{
    Counts, Item, Model, called_arg, checked_name, flag_arg, lent, line_arg, list_arg, name_arg,
    names_arg, refuse, required_text, same, schema_arg, set_column, set_state, set_text, text_arg,
    told,
};
use crate::agents::ToolError;

/// set_behaviour
///
/// Args:    table; given: a change of it: its `keyOrder`, `triggers`, `filtered`, `forced`, `policies`
///          and `rights`, each left as it is when it is not said
/// Purpose: what a table does and who may touch it, its columns being there already
pub fn set_behaviour(table: &mut Table, given: &Value) -> Result<(), ToolError> {
    if let Some(names) = names_arg(given, "keyOrder")? {
        let order = names
            .iter()
            .map(|name| column_named(&table.columns, name, "keyOrder"))
            .collect::<Result<Vec<u32>, _>>()?;
        let keys = table.columns.iter().filter(|column| column.key).count();
        let whole = order.len() == keys
            && order.iter().enumerate().all(|(at, id)| {
                !order[..at].contains(id) && table.columns.iter().any(|c| c.id == *id && c.key)
            });

        if !order.is_empty() && !whole {
            return refuse(
                "keyOrder: all the columns of the primary key, each once, or [] for none",
            );
        }

        table.key_order = if order.len() < 2 { Vec::new() } else { order };
    }

    if said(given, "triggers") {
        table.triggers = triggers_of(table, list_arg(given, "triggers")?)?;
    }

    if let Some(forced) = flag_arg(given, "forced")? {
        table.forced = forced;
        table.filtered |= forced;
    }

    if let Some(filtered) = flag_arg(given, "filtered")? {
        table.filtered = filtered;
        table.forced &= filtered;
    }

    if said(given, "policies") {
        table.policies = policies_of(table, list_arg(given, "policies")?)?;
    }

    if said(given, "rights") {
        let given = list_arg(given, "rights")?;
        table.rights = rights_of(
            &table.rights,
            given,
            &TABLE_ACTIONS,
            &table.columns,
            &mut table.next,
        )?;
    }

    Ok(())
}

fn said(given: &Value, field: &str) -> bool {
    given.get(field).is_some_and(|value| !value.is_null())
}

fn column_named(columns: &[Column], name: &str, field: &str) -> Result<u32, ToolError> {
    columns
        .iter()
        .find(|column| same(&column.name, name))
        .map(|column| column.id)
        .ok_or_else(|| ToolError(format!("{field}: there is no column \"{}\"", name.trim())))
}

// The number something had under its name, else the next one
fn number_of(known: Option<u32>, next: &mut u32) -> u32 {
    known.unwrap_or_else(|| {
        *next += 1;
        *next - 1
    })
}

fn long_line(given: &Value, field: &str) -> Result<String, ToolError> {
    let text = line_arg(given, field)?.unwrap_or_default();

    if text.chars().count() > MAX_EXPRESSION {
        return refuse(format!("{field}: {MAX_EXPRESSION} characters at most"));
    }

    Ok(text)
}

fn triggers_of(table: &mut Table, given: &[Value]) -> Result<Vec<Trigger>, ToolError> {
    let mut made: Vec<Trigger> = Vec::new();

    for one in given {
        let name = name_arg(one, "name")?;
        let within = |error: ToolError| ToolError(format!("trigger {name}: {}", error.0));

        if made.iter().any(|other| same(&other.name, &name)) {
            return refuse(format!("triggers: two are named {name}"));
        }

        let after = match required_text(one, "when").map_err(within)?.as_str() {
            "before" => false,
            "after" => true,
            _ => return refuse(format!("trigger {name}: when: before or after")),
        };
        let on =
            actions_arg(one, "on", &TRIGGER_EVENTS, &["update"], &table.columns).map_err(within)?;

        if on.is_empty() {
            return refuse(format!(
                "trigger {name}: on: what sets it off, one at least of {}",
                TRIGGER_EVENTS.join(", ")
            ));
        }

        let known = table.triggers.iter().find(|was| same(&was.name, &name));
        let mut trigger = Trigger {
            id: number_of(known.map(|was| was.id), &mut table.next),
            after,
            events: on.iter().map(|(event, _)| *event).collect(),
            columns: on.into_iter().flat_map(|(_, columns)| columns).collect(),
            statement: flag_arg(one, "statement").map_err(within)?.unwrap_or(false),
            function: long_line(one, "function").map_err(within)?,
            ..Trigger::default()
        };
        set_text(&mut trigger.condition, one, "condition").map_err(within)?;
        set_text(&mut trigger.purpose, one, "purpose").map_err(within)?;
        set_state(&mut trigger.state, one).map_err(within)?;
        trigger.name = name;
        made.push(trigger);
    }

    Ok(made)
}

fn policies_of(table: &mut Table, given: &[Value]) -> Result<Vec<Policy>, ToolError> {
    let mut made: Vec<Policy> = Vec::new();

    for one in given {
        let name = name_arg(one, "name")?;
        let within = |error: ToolError| ToolError(format!("policy {name}: {}", error.0));

        if made.iter().any(|other| same(&other.name, &name)) {
            return refuse(format!("policies: two are named {name}"));
        }

        let actions = actions_arg(one, "actions", &POLICY_ACTIONS, &[], &[]).map_err(within)?;
        let known = table.policies.iter().find(|was| same(&was.name, &name));
        let mut policy = Policy {
            id: number_of(known.map(|was| was.id), &mut table.next),
            roles: once(names_arg(one, "roles").map_err(within)?.unwrap_or_default()),
            // All four are said by none
            actions: match actions.len() {
                4 => Vec::new(),
                _ => actions.into_iter().map(|(action, _)| action).collect(),
            },
            restrictive: flag_arg(one, "restrictive")
                .map_err(within)?
                .unwrap_or(false),
            ..Policy::default()
        };
        set_text(&mut policy.using, one, "using").map_err(within)?;
        set_text(&mut policy.check, one, "check").map_err(within)?;
        set_text(&mut policy.purpose, one, "purpose").map_err(within)?;
        set_state(&mut policy.state, one).map_err(within)?;
        policy.name = name;
        made.push(policy);
    }

    Ok(made)
}

// The names, trimmed, each once, the empty ones left out
fn once(names: Vec<String>) -> Vec<String> {
    let mut kept: Vec<String> = Vec::new();

    for name in names {
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");

        if !name.is_empty() && !kept.iter().any(|other| same(other, &name)) {
            kept.push(name);
        }
    }

    kept
}

type Action = (&'static str, Vec<u32>);

// The actions a list says, in their one order: each a word ("select"), one of `partly` with some columns in
// brackets as SQL writes it ("update(email, name)"), or, for a column whose name would be taken for two, an
// object
fn actions_arg(
    given: &Value,
    field: &str,
    known: &[&'static str],
    partly: &[&str],
    columns: &[Column],
) -> Result<Vec<Action>, ToolError> {
    let mut found: Vec<Action> = Vec::new();

    for one in list_arg(given, field)? {
        let (word, names): (&str, Vec<&str>) = match one {
            Value::String(text) => match text.trim().strip_suffix(')') {
                Some(text) => {
                    let (word, names) = text.split_once('(').unwrap_or((text, ""));
                    (word, names.split(',').collect())
                }
                None => (text, Vec::new()),
            },
            one => (
                one["action"].as_str().unwrap_or_default(),
                list_arg(one, "columns")?
                    .iter()
                    .filter_map(Value::as_str)
                    .collect(),
            ),
        };
        let word = word.trim().to_lowercase();
        let Some(action) = known.iter().find(|known| **known == word) else {
            return refuse(format!(
                "{field}: \"{word}\" is none of {}",
                known.join(", ")
            ));
        };

        if !names.is_empty() && !partly.contains(action) {
            return refuse(format!("{field}: {action} is never on some columns only"));
        }

        if found.iter().any(|(other, _)| other == action) {
            return refuse(format!("{field}: {action} is there twice"));
        }

        let mut ids: Vec<u32> = Vec::new();

        for name in names {
            let id = column_named(columns, name, field)?;

            if !ids.contains(&id) {
                ids.push(id);
            }
        }

        found.push((action, ids));
    }

    found.sort_by_key(|(action, _)| known.iter().position(|known| known == action));

    Ok(found)
}

fn actions_view<'a>(
    actions: impl Iterator<Item = (&'a str, &'a [u32])>,
    columns: &[Column],
) -> Value {
    let name = |id: &u32| -> &str {
        columns
            .iter()
            .find(|column| column.id == *id)
            .map_or("", |column| column.name.as_str())
    };

    actions
        .map(|(action, ids)| {
            let names: Vec<&str> = ids.iter().map(name).collect();

            if names.is_empty() {
                json!(action)
            } else if names.iter().any(|name| name.contains(['(', ')', ','])) {
                json!({ "action": action, "columns": names })
            } else {
                json!(format!("{action}({})", names.join(", ")))
            }
        })
        .collect()
}

fn rights_of(
    was: &[Right],
    given: &[Value],
    actions: &[&'static str],
    columns: &[Column],
    next: &mut u32,
) -> Result<Vec<Right>, ToolError> {
    let mut made: Vec<Right> = Vec::new();
    // On some columns, a table's or a view's alone
    let partly: &[&str] = if columns.is_empty() {
        &[]
    } else {
        &COLUMN_ACTIONS
    };

    for one in given {
        let role = name_arg(one, "role")?;
        let within = |error: ToolError| ToolError(format!("rights of {role}: {}", error.0));

        if made.iter().any(|other| same(&other.role, &role)) {
            return refuse(format!("rights: {role} is there twice"));
        }

        let can = actions_arg(one, "can", actions, partly, columns).map_err(within)?;
        let taken = actions_arg(one, "revoked", actions, &[], &[]).map_err(within)?;

        if can.is_empty() && taken.is_empty() {
            return refuse(format!(
                "rights of {role}: say what it can, or what was revoked: {}",
                actions.join(", ")
            ));
        }

        if let Some((twice, _)) = taken
            .iter()
            .find(|(action, _)| can.iter().any(|(other, _)| other == action))
        {
            return refuse(format!(
                "rights of {role}: {twice} is both given and revoked"
            ));
        }

        let known = was.iter().find(|was| same(&was.role, &role));
        let (whole, partly): (Vec<Action>, Vec<Action>) =
            can.into_iter().partition(|(_, columns)| columns.is_empty());
        let mut right = Right {
            id: number_of(known.map(|was| was.id), next),
            given: whole.into_iter().map(|(action, _)| action).collect(),
            partly,
            taken: taken.into_iter().map(|(action, _)| action).collect(),
            ..Right::default()
        };
        set_text(&mut right.purpose, one, "purpose").map_err(within)?;
        right.role = role;
        made.push(right);
    }

    Ok(made)
}

/// set_view
///
/// Args:    view; given: a change of it: what it `reads`, its `condition`, whether it reads as its
///          `caller`, its `columns`, its `rights`, each left as it is when it is not said
pub fn set_view(view: &mut View, given: &Value) -> Result<(), ToolError> {
    if let Some(reads) = names_arg(given, "reads")? {
        view.reads = once(reads);
    }

    set_text(&mut view.condition, given, "condition")?;

    if let Some(caller) = flag_arg(given, "caller")? {
        view.caller = caller;
    }

    if said(given, "columns") {
        let mut columns: Vec<Column> = Vec::new();

        for one in list_arg(given, "columns")? {
            let name = name_arg(one, "name")?;

            if columns.iter().any(|other| same(&other.name, &name)) {
                return refuse(format!("columns: two are named {name}"));
            }

            let known = view.columns.iter().find(|was| same(&was.name, &name));
            let mut column = Column {
                id: number_of(known.map(|was| was.id), &mut view.next),
                ..Column::default()
            };
            set_column(&mut column, one)?;
            // What a view's column says: the rest is its table's
            columns.push(Column {
                id: column.id,
                name,
                kind: column.kind,
                size: column.size,
                purpose: column.purpose,
                state: column.state,
                ..Column::default()
            });
        }

        view.columns = columns;
        let left: Vec<u32> = view.columns.iter().map(|column| column.id).collect();
        keep_rights(&mut view.rights, &left);
    }

    if said(given, "rights") {
        let given = list_arg(given, "rights")?;
        view.rights = rights_of(
            &view.rights,
            given,
            &TABLE_ACTIONS,
            &view.columns,
            &mut view.next,
        )?;
    }

    Ok(())
}

// The rights on some columns, of those left alone; one that says nothing more goes
fn keep_rights(rights: &mut Vec<Right>, left: &[u32]) {
    for right in rights.iter_mut() {
        for (_, columns) in &mut right.partly {
            columns.retain(|id| left.contains(id));
        }

        right.partly.retain(|(_, columns)| !columns.is_empty());
    }

    rights.retain(|right| {
        !(right.given.is_empty() && right.partly.is_empty() && right.taken.is_empty())
    });
}

/// column_gone
///
/// Args:    table: one a column was taken from; id: the column's
/// Purpose: what named it no longer does. A trigger set off by it alone goes, as one left would be set off
///          by any column
pub fn column_gone(table: &mut Table, id: u32) {
    table.triggers.retain(|trigger| trigger.columns != [id]);

    for trigger in &mut table.triggers {
        trigger.columns.retain(|column| *column != id);
    }

    let left: Vec<u32> = table.columns.iter().map(|column| column.id).collect();
    keep_rights(&mut table.rights, &left);
    settle_key(table);
}

/// settle_key
///
/// Args:    table: one whose columns changed
/// Purpose: the order said of its key kept to the columns that are of it: one that joins it comes last, and
///          a key of one column has none
pub fn settle_key(table: &mut Table) {
    if table.key_order.is_empty() {
        return;
    }

    let keys: Vec<u32> = table
        .columns
        .iter()
        .filter(|column| column.key)
        .map(|column| column.id)
        .collect();
    table.key_order.retain(|id| keys.contains(id));

    for id in keys {
        if !table.key_order.contains(&id) {
            table.key_order.push(id);
        }
    }

    if table.key_order.len() < 2 {
        table.key_order.clear();
    }
}

/// apply_to_page
///
/// Args:    model; op: a change that is of no block; change
/// Returns: whether it was one of these: a role, a function, the rights on a schema, the extensions
pub fn apply_to_page(model: &mut Model, op: &str, change: &Value) -> Result<bool, ToolError> {
    match op {
        "add_role" => {
            let name = name_arg(change, "name")?;
            free_role(&model.page, &name, None)?;
            let mut role = Role {
                id: number_of(None, &mut model.page.next),
                name,
                ..Role::default()
            };
            set_text(&mut role.purpose, change, "purpose")?;
            set_state(&mut role.state, change)?;
            model.page.roles.push(role);
        }
        "update_role" => {
            let at = role_at(&model.page, change)?;

            if let Some(name) = text_arg(change, "name")? {
                let name = checked_name(&name, "name")?;
                free_role(&model.page, &name, Some(at))?;
                rename_role(model, at, name);
            }

            let role = &mut model.page.roles[at];
            set_text(&mut role.purpose, change, "purpose")?;
            set_state(&mut role.state, change)?;
        }
        "delete_role" => {
            let at = role_at(&model.page, change)?;
            model.page.roles.remove(at);
        }
        "add_function" => {
            let mut function = Function {
                name: name_arg(change, "name")?,
                schema: schema_arg(change)?.unwrap_or_default(),
                takes: long_line(change, "takes")?,
                ..Function::default()
            };
            free_function(&model.page, &function, None)?;
            function.id = number_of(None, &mut model.page.next);
            set_function(&mut function, &mut model.page.next, change)?;
            model.page.functions.push(function);
        }
        "update_function" => {
            let at = function_arg(&model.page, change)?;
            let mut function = model.page.functions[at].clone();
            let was = (function.schema.clone(), function.name.clone());
            (function.schema, function.name) = called_arg(change, was)?;

            if said(change, "takes") {
                function.takes = long_line(change, "takes")?;
            }

            free_function(&model.page, &function, Some(at))?;
            set_function(&mut function, &mut model.page.next, change)?;
            let before = model.page.functions.clone();
            model.page.functions[at] = function;

            for table in &mut model.tables {
                for trigger in &mut table.def.triggers {
                    let now =
                        renamed_function(&trigger.function, at, &before, &model.page.functions);
                    trigger.function = now.unwrap_or_else(|| std::mem::take(&mut trigger.function));
                }
            }
        }
        "delete_function" => {
            let at = function_arg(&model.page, change)?;
            model.page.functions.remove(at);
        }
        "set_schema" => {
            let name = schema_arg(change)?.unwrap_or_default();

            if name.is_empty() || !said(change, "rights") {
                return refuse("set_schema: say the schema, and all the rights on it");
            }

            let at = model
                .page
                .schemas
                .iter()
                .position(|schema| same(&schema.name, &name));
            let was = at.map_or(&[][..], |at| &model.page.schemas[at].rights);
            let rights = rights_of(
                was,
                list_arg(change, "rights")?,
                &SCHEMA_ACTIONS,
                &[],
                &mut model.page.next,
            )?;

            match at {
                Some(at) if rights.is_empty() => {
                    model.page.schemas.remove(at);
                }
                Some(at) => model.page.schemas[at].rights = rights,
                None if rights.is_empty() => {}
                None => model.page.schemas.push(Schema { name, rights }),
            }
        }
        "set_extensions" => match names_arg(change, "extensions")? {
            Some(names) => model.page.extensions = once(names),
            None => return refuse("set_extensions: extensions: missing"),
        },
        _ => return Ok(false),
    }

    Ok(true)
}

fn role_at(page: &PageDef, change: &Value) -> Result<usize, ToolError> {
    let name = required_text(change, "role")?;

    page.roles
        .iter()
        .position(|role| same(&role.name, &name))
        .ok_or_else(|| ToolError(format!("there is no role \"{name}\" on this page")))
}

fn free_role(page: &PageDef, name: &str, but: Option<usize>) -> Result<(), ToolError> {
    if page
        .roles
        .iter()
        .enumerate()
        .any(|(at, role)| Some(at) != but && same(&role.name, name))
    {
        return refuse(format!(
            "there is a role {name} already: change it with update_role"
        ));
    }

    Ok(())
}

// A role called otherwise: the rights and the row rules that name it follow
fn rename_role(model: &mut Model, at: usize, name: String) {
    let was = std::mem::replace(&mut model.page.roles[at].name, name.clone());
    let recall = |rights: &mut Vec<Right>| {
        let Some(at) = rights.iter().position(|right| same(&right.role, &was)) else {
            return;
        };

        // The name it takes may be one some rights gave already, to a role not on the page: one line then
        match rights
            .iter()
            .position(|right| same(&right.role, &name) && !same(&name, &was))
        {
            None => rights[at].role.clone_from(&name),
            Some(other) => {
                let more = rights[other].clone();
                merge_right(&mut rights[at], more);
                rights[at].role.clone_from(&name);
                rights.remove(other);
            }
        }
    };

    for table in &mut model.tables {
        recall(&mut table.def.rights);

        for policy in &mut table.def.policies {
            for role in &mut policy.roles {
                if same(role, &was) {
                    role.clone_from(&name);
                }
            }

            policy.roles = once(std::mem::take(&mut policy.roles));
        }
    }

    for view in model.types.iter_mut().filter_map(|one| one.def.view_mut()) {
        recall(&mut view.rights);
    }

    for function in &mut model.page.functions {
        recall(&mut function.rights);
    }

    for schema in &mut model.page.schemas {
        recall(&mut schema.rights);
    }
}

// What another line says of the same role, added to one: what this one says of an action stays
fn merge_right(into: &mut Right, more: Right) {
    let told = |right: &Right, action: &str| {
        right.given.contains(&action)
            || right.taken.contains(&action)
            || right.partly.iter().any(|(other, _)| *other == action)
    };
    let given: Vec<_> = more
        .given
        .into_iter()
        .filter(|action| !told(into, action))
        .collect();
    let taken: Vec<_> = more
        .taken
        .into_iter()
        .filter(|action| !told(into, action))
        .collect();
    let partly: Vec<_> = more
        .partly
        .into_iter()
        .filter(|(action, _)| !told(into, action))
        .collect();
    let place = |action: &&str| TABLE_ACTIONS.iter().position(|known| known == action);
    into.given.extend(given);
    into.taken.extend(taken);
    into.partly.extend(partly);
    into.given.sort_by_key(place);
    into.taken.sort_by_key(place);
    into.partly.sort_by_key(|(action, _)| place(action));
}

fn function_arg(page: &PageDef, change: &Value) -> Result<usize, ToolError> {
    let name = required_text(change, "function")?;

    function_at(&name, &page.functions).ok_or_else(|| {
        ToolError(format!(
            "there is no function \"{name}\" on this page, or several: say its schema and what it takes, \"schema.name(tenant uuid)\""
        ))
    })
}

fn free_function(page: &PageDef, function: &Function, but: Option<usize>) -> Result<(), ToolError> {
    let name = function_name(function);

    if page
        .functions
        .iter()
        .enumerate()
        .any(|(at, other)| Some(at) != but && same(&function_name(other), &name))
    {
        return refuse(format!(
            "there is a function {name} already: change it with update_function"
        ));
    }

    Ok(())
}

fn set_function(function: &mut Function, next: &mut u32, given: &Value) -> Result<(), ToolError> {
    if said(given, "gives") {
        function.gives = long_line(given, "gives")?;
    }

    if let Some(definer) = flag_arg(given, "definer")? {
        function.definer = definer;
    }

    set_text(&mut function.purpose, given, "purpose")?;
    set_state(&mut function.state, given)?;

    if said(given, "rights") {
        let rights = list_arg(given, "rights")?;
        function.rights = rights_of(&function.rights, rights, &FUNCTION_ACTIONS, &[], next)?;
    }

    Ok(())
}

// The schema and the name of what a view may read, the tables then the views, a deleted one named by nothing
fn read_names(model: &Model) -> Vec<(String, String)> {
    let name = |deleted: bool, schema: &str, name: &str| match deleted {
        true => (String::new(), "\0".to_owned()),
        false => (schema.to_owned(), name.to_owned()),
    };

    model
        .tables
        .iter()
        .map(|one| name(one.deleted, &one.def.schema, &one.def.name))
        .chain(
            model
                .types
                .iter()
                .filter(|one| one.def.view().is_some())
                .map(|one| name(one.deleted, &one.def.schema, &one.def.name)),
        )
        .collect()
}

/// view_named, reads_of
///
/// Args:    model; name: as an agent wrote it; for reads_of, view: one of the model's blocks
/// Returns: the block of the view it names, none for no view; the blocks a view reads: a table, or a view
///          by its place among the types
pub fn view_named(model: &Model, name: &str) -> Option<usize> {
    let views: Vec<usize> = (0..model.types.len())
        .filter(|at| model.types[*at].def.view().is_some())
        .collect();
    let names: Vec<(&str, &str)> = views
        .iter()
        .map(|at| &model.types[*at])
        .map(|one| match one.deleted {
            true => ("", "\0"),
            false => (one.def.schema.as_str(), one.def.name.as_str()),
        })
        .collect();

    applied_contracts::database::named_at(name, &names).map(|at| views[at])
}

pub(super) fn reads_of(model: &Model, view: &View) -> Vec<super::place::At> {
    let names = read_names(model);
    let names = lent(&names);
    let views: Vec<usize> = (0..model.types.len())
        .filter(|at| model.types[*at].def.view().is_some())
        .collect();

    view.reads
        .iter()
        .filter_map(|word| applied_contracts::database::named_at(word, &names))
        .map(|at| match at.checked_sub(model.tables.len()) {
            None => super::place::At::Table(at),
            Some(at) => super::place::At::Type(views[at]),
        })
        .collect()
}

/// rename_read
///
/// Args:    model; rename: calls a table or a view otherwise
/// Purpose: the views that read it follow its name
pub fn rename_read(model: &mut Model, rename: impl FnOnce(&mut Model)) {
    let before = read_names(model);
    rename(model);
    let after = read_names(model);
    let Some(at) = before.iter().zip(&after).position(|(a, b)| a != b) else {
        return;
    };
    let (before, after) = (lent(&before), lent(&after));

    for view in model.types.iter_mut().filter_map(|one| one.def.view_mut()) {
        for word in &mut view.reads {
            if let Some(now) = renamed_word(word, at, &before, &after) {
                *word = now;
            }
        }

        view.reads = once(std::mem::take(&mut view.reads));
    }
}

/// table_more
///
/// Args:    table; value: as the agents read it so far
/// Purpose: what it does and who may touch it added, in the words set_behaviour takes
pub fn table_more(table: &Table, value: &mut Map<String, Value>) {
    if !table.key_order.is_empty() {
        let name = |id: &u32| super::plain_name(table, *id);
        value.insert(
            "keyOrder".into(),
            table.key_order.iter().map(name).collect(),
        );
    }

    if !table.triggers.is_empty() {
        value.insert(
            "triggers".into(),
            table
                .triggers
                .iter()
                .map(|one| {
                    let mut value = told(
                        &[
                            ("name", &one.name),
                            ("when", if one.after { "after" } else { "before" }),
                            ("condition", &one.condition),
                            ("function", &one.function),
                            ("purpose", &one.purpose),
                        ],
                        one.state,
                    );
                    let on = one.events.iter().map(|event| {
                        let columns = match *event {
                            "update" => one.columns.as_slice(),
                            _ => &[],
                        };
                        (*event, columns)
                    });
                    value.insert("on".into(), actions_view(on, &table.columns));
                    flag(&mut value, "statement", one.statement);
                    Value::Object(value)
                })
                .collect(),
        );
    }

    flag(value, "filtered", table.filtered);
    flag(value, "forced", table.forced);

    if !table.policies.is_empty() {
        value.insert(
            "policies".into(),
            table
                .policies
                .iter()
                .map(|one| {
                    let mut value = told(
                        &[
                            ("name", &one.name),
                            ("using", &one.using),
                            ("check", &one.check),
                            ("purpose", &one.purpose),
                        ],
                        one.state,
                    );

                    if !one.roles.is_empty() {
                        value.insert("roles".into(), json!(one.roles));
                    }

                    if !one.actions.is_empty() {
                        value.insert("actions".into(), json!(one.actions));
                    }

                    flag(&mut value, "restrictive", one.restrictive);
                    Value::Object(value)
                })
                .collect(),
        );
    }

    rights_more(&table.rights, &table.columns, value);
}

fn flag(value: &mut Map<String, Value>, name: &str, set: bool) {
    if set {
        value.insert(name.into(), json!(true));
    }
}

fn rights_more(rights: &[Right], columns: &[Column], value: &mut Map<String, Value>) {
    if rights.is_empty() {
        return;
    }

    let list = rights.iter().map(|right| {
        let mut value = told(
            &[("role", &right.role), ("purpose", &right.purpose)],
            State::InPlace,
        );
        let mut can: Vec<(&str, &[u32])> = right
            .given
            .iter()
            .map(|action| (*action, &[][..]))
            .chain(
                right
                    .partly
                    .iter()
                    .map(|(action, columns)| (*action, columns.as_slice())),
            )
            .collect();
        can.sort_by_key(|(action, _)| TABLE_ACTIONS.iter().position(|known| known == action));

        if !can.is_empty() {
            value.insert("can".into(), actions_view(can.into_iter(), columns));
        }

        if !right.taken.is_empty() {
            value.insert("revoked".into(), json!(right.taken));
        }

        Value::Object(value)
    });
    value.insert("rights".into(), list.collect());
}

/// view_more
///
/// Args:    view; value: as the agents read it so far
/// Purpose: what it reads, its condition, its columns and its rights added, in the words set_view takes
pub fn view_more(view: &View, value: &mut Map<String, Value>) {
    value.insert("reads".into(), json!(view.reads));

    if !view.condition.is_empty() {
        value.insert("condition".into(), json!(view.condition));
    }

    flag(value, "caller", view.caller);

    if !view.columns.is_empty() {
        let columns = view.columns.iter().map(|column| {
            Value::Object(told(
                &[
                    ("name", &column.name),
                    ("type", &column.kind),
                    ("size", &column.size),
                    ("purpose", &column.purpose),
                ],
                column.state,
            ))
        });
        value.insert("columns".into(), columns.collect());
    }

    rights_more(&view.rights, &view.columns, value);
}

/// page_more
///
/// Args:    model; only: the tables asked for alone, none for the whole page; answer: read_database's
/// Purpose: what the page holds that is no block added, what is empty left out; of some tables alone, the
///          functions their triggers call
pub fn page_more(model: &Model, only: Option<&[usize]>, answer: &mut Value) {
    let page = &model.page;
    let called: Option<Vec<usize>> = only.map(|tables| {
        tables
            .iter()
            .flat_map(|at| &model.tables[*at].def.triggers)
            .filter_map(|trigger| function_at(&trigger.function, &page.functions))
            .collect()
    });
    let functions: Vec<Value> = page
        .functions
        .iter()
        .enumerate()
        .filter(|(at, _)| called.as_ref().is_none_or(|called| called.contains(at)))
        .map(|(_, one)| {
            let mut value = told(
                &[
                    ("schema", &one.schema),
                    ("name", &one.name),
                    ("takes", &one.takes),
                    ("gives", &one.gives),
                    ("purpose", &one.purpose),
                ],
                one.state,
            );
            flag(&mut value, "definer", one.definer);
            rights_more(&one.rights, &[], &mut value);
            Value::Object(value)
        })
        .collect();
    let mut lists = vec![("functions", functions)];

    if only.is_none() {
        let roles = page.roles.iter().map(|one| {
            Value::Object(told(
                &[("name", &one.name), ("purpose", &one.purpose)],
                one.state,
            ))
        });
        let schemas = page.schemas.iter().map(|one| {
            let mut value = told(&[("schema", &one.name)], State::InPlace);
            rights_more(&one.rights, &[], &mut value);
            Value::Object(value)
        });
        lists.push(("roles", roles.collect()));
        lists.push(("schemas", schemas.collect()));
        lists.push((
            "extensions",
            page.extensions.iter().map(|one| json!(one)).collect(),
        ));
    }

    for (name, list) in lists {
        if !list.is_empty() {
            answer[name] = json!(list);
        }
    }
}

/// page_text
///
/// Args:    page: what the page holds that is no block, as a call leaves it
/// Returns: its definition's text; refused when it is too long to be kept
pub fn page_text(page: &PageDef) -> Result<String, ToolError> {
    let text = write_page_def(page);

    if !applied_contracts::database::is_page_def(&text) {
        return refuse(format!(
            "the functions and the roles of a page take {MAX_DEFINITION_LENGTH} characters at most, their purposes included, in limited numbers"
        ));
    }

    Ok(text)
}

/// count_page
///
/// Args:    was, now: what the page held that is no block, and holds; the counts of an answer
/// Purpose: its roles and its functions counted one by one, its schemas and its extensions as one change
pub fn count_page(
    was: &PageDef,
    now: &PageDef,
    (added, changed, deleted): (&mut Counts, &mut Counts, &mut Counts),
) {
    fn count<T: PartialEq>(
        (was, now): (&[T], &[T]),
        id: impl Fn(&T) -> u32,
        what: &'static str,
        (added, changed, deleted): (&mut Counts, &mut Counts, &mut Counts),
    ) {
        for one in now {
            match was.iter().find(|other| id(other) == id(one)) {
                None => added.add(what),
                Some(other) if other != one => changed.add(what),
                _ => {}
            }
        }

        for one in was {
            if !now.iter().any(|other| id(other) == id(one)) {
                deleted.add(what);
            }
        }
    }

    count(
        (&was.roles, &now.roles),
        |one| one.id,
        "roles",
        (added, changed, deleted),
    );
    count(
        (&was.functions, &now.functions),
        |one| one.id,
        "functions",
        (added, changed, deleted),
    );

    for name in now.schemas.iter().map(|one| &one.name).chain(
        was.schemas
            .iter()
            .map(|one| &one.name)
            .filter(|name| !now.schemas.iter().any(|one| one.name == **name)),
    ) {
        let of = |page: &PageDef| page.schemas.iter().find(|one| one.name == *name).cloned();

        if of(was) != of(now) {
            changed.add("schemas");
        }
    }

    for name in &now.extensions {
        if !was.extensions.contains(name) {
            added.add("extensions");
        }
    }

    for name in &was.extensions {
        if !now.extensions.contains(name) {
            deleted.add("extensions");
        }
    }
}

/// new_view
///
/// Args:    schema, name: a view's
/// Returns: the view, that reads nothing yet
pub fn new_view(schema: String, name: String) -> TypeDef {
    TypeDef {
        schema,
        name,
        purpose: String::new(),
        state: State::InPlace,
        what: TypeWhat::View(View {
            next: 1,
            ..View::default()
        }),
    }
}

/// free_view
///
/// Args:    model; schema, name: those a view or a table is about to have; but: the block that has them
/// Purpose: refused when a view has them: a table and a view are named in one place
pub fn free_view(
    model: &Model,
    (schema, name): (&str, &str),
    but: Option<usize>,
) -> Result<(), ToolError> {
    let wanted = full_name(schema, name);
    let taken = |(at, one): (usize, &Item<TypeDef>)| {
        !one.deleted
            && one.def.view().is_some()
            && Some(at) != but
            && same(&full_name(&one.def.schema, &one.def.name), &wanted)
    };

    if model.types.iter().enumerate().any(taken) {
        return refuse(format!(
            "there is a view {wanted} already: change it with update_view"
        ));
    }

    Ok(())
}
