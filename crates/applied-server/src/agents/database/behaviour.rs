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
    Counts, Item, Model, Wrong, called_arg, checked_name, flag_arg, lent, line_arg, list_arg,
    name_arg, names_arg, refuse, required_text, same, schema_arg, set_column, set_state, set_text,
    text_arg, told,
};
use crate::agents::ToolError;

/// set_behaviour
///
/// Args:    table; given: a change of it: its `keyOrder`, `triggers`, `filtered`, `forced`, `policies`
///          and `rights`, each left as it is when it is not said
/// Purpose: what a table does and who may touch it, its columns being there already; refused, all that is
///          wrong in it is told
pub fn set_behaviour(table: &mut Table, given: &Value) -> Result<(), ToolError> {
    let mut wrong = Wrong::default();
    wrong.take("", set_key_order(table, given));

    if said(given, "triggers") {
        let made = triggers_of(&table.triggers, given, &table.columns, &mut table.next);
        table.triggers = wrong.take("", made);
    }

    let forced = wrong.take("", flag_arg(given, "forced"));
    let filtered = wrong.take("", flag_arg(given, "filtered"));

    if forced == Some(true) && filtered == Some(false) {
        wrong.tell("forced: only rows that are filtered are, for their owner too");
    }

    if let Some(forced) = forced {
        table.forced = forced;
        table.filtered |= forced;
    }

    if let Some(filtered) = filtered {
        table.filtered = filtered;
        table.forced &= filtered;
    }

    if said(given, "policies") {
        let made = policies_of(&table.policies, given, &mut table.next);
        table.policies = wrong.take("", made);
    }

    if said(given, "rights") {
        let made = rights_of(
            &table.rights,
            given,
            &TABLE_ACTIONS,
            &table.columns,
            &mut table.next,
        );
        table.rights = wrong.take("", made);
    }

    wrong.done()
}

fn set_key_order(table: &mut Table, given: &Value) -> Result<(), ToolError> {
    let Some(names) = names_arg(given, "keyOrder")? else {
        return Ok(());
    };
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
        return refuse("keyOrder: all the columns of the primary key, each once, or [] for none");
    }

    table.key_order = if order.len() < 2 { Vec::new() } else { order };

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

// The place of one of a list and its name, checked: "trigger touch: ", or "triggers[2]: " without a name, which is
// told, as are two of one name
fn named_one(
    wrong: &mut Wrong,
    (one, at): (&Value, usize),
    (list, what, field): (&str, &str, &str),
    names: &mut Vec<String>,
) -> (String, String) {
    let name: String = wrong.take(&format!("{list}[{at}]: "), name_arg(one, field));

    if name.is_empty() {
        return (name, format!("{list}[{at}]: "));
    }

    if names.iter().any(|other| same(other, &name)) {
        wrong.tell(format!("{list}: {name} is there twice"));
    }

    names.push(name.clone());
    let place = format!("{what} {name}: ");
    (name, place)
}

// All the triggers of a table or a view, `columns` being its own
fn triggers_of(
    was: &[Trigger],
    given: &Value,
    columns: &[Column],
    next: &mut u32,
) -> Result<Vec<Trigger>, ToolError> {
    let mut wrong = Wrong::default();
    let mut names = Vec::new();
    let mut made: Vec<Trigger> = Vec::new();

    for (at, one) in list_arg(given, "triggers")?.iter().enumerate() {
        let (name, place) = named_one(
            &mut wrong,
            (one, at),
            ("triggers", "trigger", "name"),
            &mut names,
        );
        let when = wrong.take(&place, required_text(one, "when"));
        let (after, instead) = match when.trim().to_lowercase().as_str() {
            "before" => (false, false),
            "after" => (true, false),
            "instead of" | "instead" => (false, true),
            // Told already
            "" => (false, false),
            _ => {
                wrong.tell(format!("{place}when: before, after or instead of"));
                (false, false)
            }
        };
        let events = actions_arg(one, "on", &TRIGGER_EVENTS, &["update"], columns);
        let unread = events.is_err();
        let events = wrong.take(&place, events);

        if events.is_empty() && !unread {
            wrong.tell(format!(
                "{place}on: what sets it off, one at least of {}",
                TRIGGER_EVENTS.join(", ")
            ));
        }

        let known = was.iter().find(|was| same(&was.name, &name));
        let mut trigger = Trigger {
            id: number_of(known.map(|was| was.id), next),
            name,
            after,
            instead,
            events: events.iter().map(|event| event.name).collect(),
            columns: events.into_iter().flat_map(|event| event.columns).collect(),
            statement: wrong.take(&place, flag_arg(one, "statement")) == Some(true),
            function: wrong.take(&place, long_line(one, "function")),
            ..Trigger::default()
        };
        wrong.take(&place, set_text(&mut trigger.condition, one, "condition"));
        wrong.take(&place, set_text(&mut trigger.purpose, one, "purpose"));
        wrong.take(&place, set_state(&mut trigger.state, one));
        made.push(trigger);
    }

    wrong.done()?;
    Ok(made)
}

fn policies_of(was: &[Policy], given: &Value, next: &mut u32) -> Result<Vec<Policy>, ToolError> {
    let mut wrong = Wrong::default();
    let mut names = Vec::new();
    let mut made: Vec<Policy> = Vec::new();

    for (at, one) in list_arg(given, "policies")?.iter().enumerate() {
        let (name, place) = named_one(
            &mut wrong,
            (one, at),
            ("policies", "policy", "name"),
            &mut names,
        );
        let actions = actions_arg(one, "actions", &POLICY_ACTIONS, &[], &[]);
        let actions = wrong.take(&place, actions);
        let known = was.iter().find(|was| same(&was.name, &name));
        let mut policy = Policy {
            id: number_of(known.map(|was| was.id), next),
            name,
            roles: once(
                wrong
                    .take(&place, names_arg(one, "roles"))
                    .unwrap_or_default(),
            ),
            // All four are said by none
            actions: match actions.len() {
                4 => Vec::new(),
                _ => actions.into_iter().map(|action| action.name).collect(),
            },
            restrictive: wrong.take(&place, flag_arg(one, "restrictive")) == Some(true),
            ..Policy::default()
        };
        wrong.take(&place, set_text(&mut policy.using, one, "using"));
        wrong.take(&place, set_text(&mut policy.check, one, "check"));
        wrong.take(&place, set_text(&mut policy.purpose, one, "purpose"));
        wrong.take(&place, set_state(&mut policy.state, one));
        made.push(policy);
    }

    wrong.done()?;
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

// An action a list says, the columns it is on alone, and whether "all" says it rather than its own word
struct Action {
    name: &'static str,
    columns: Vec<u32>,
    by_all: bool,
}

// The actions a list says, in their one order: each a word ("select"), one of `partly` with some columns in
// brackets as SQL writes it ("update(email, name)"), or, for a column whose name would be taken for two, an
// object. "all", or "all privileges", is each of those known that the list does not say by itself; what sets a
// trigger off has no such word
fn actions_arg(
    given: &Value,
    field: &str,
    known: &[&'static str],
    partly: &[&str],
    columns: &[Column],
) -> Result<Vec<Action>, ToolError> {
    let mut wrong = Wrong::default();
    let mut found: Vec<Action> = Vec::new();
    let mut all: Option<Vec<u32>> = None;
    // One alone may be said without its list
    let list = match given.get(field) {
        Some(one @ Value::String(_)) => std::slice::from_ref(one),
        _ => list_arg(given, field)?,
    };

    for one in list {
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
                match list_arg(one, "columns") {
                    Ok(names) => names.iter().filter_map(Value::as_str).collect(),
                    Err(error) => {
                        wrong.tell(format!("{field}: {}", error.0));
                        Vec::new()
                    }
                },
            ),
        };
        let word = word.trim().to_lowercase();
        let every = known != TRIGGER_EVENTS && matches!(word.as_str(), "all" | "all privileges");
        let action = known.iter().find(|known| **known == word);

        if action.is_none() && !every {
            wrong.tell(format!(
                "{field}: \"{word}\" is none of {}",
                known.join(", ")
            ));
            continue;
        }

        if !names.is_empty() && !action.map_or(!partly.is_empty(), |one| partly.contains(one)) {
            wrong.tell(format!("{field}: {word} is never on some columns only"));
            continue;
        }

        if !names.is_empty() && columns.is_empty() {
            wrong.tell(format!(
                "{field}: {word} on some columns: say its columns first, it has none of its own"
            ));
            continue;
        }

        let mut ids: Vec<u32> = Vec::new();

        for name in names {
            match column_named(columns, name, field) {
                Ok(id) if ids.contains(&id) => {}
                Ok(id) => ids.push(id),
                Err(error) => wrong.tell(error.0),
            }
        }

        match action {
            None if all.is_none() => all = Some(ids),
            Some(name) if !found.iter().any(|other| other.name == *name) => found.push(Action {
                name,
                columns: ids,
                by_all: false,
            }),
            _ => wrong.tell(format!("{field}: {word} is there twice")),
        }
    }

    if let Some(ids) = all {
        let of: &[&str] = if ids.is_empty() { known } else { partly };

        for name in known.iter().filter(|name| of.contains(name)) {
            match found.iter().find(|other| other.name == *name) {
                None => found.push(Action {
                    name,
                    columns: ids.clone(),
                    by_all: true,
                }),
                Some(other) if ids.is_empty() && !other.columns.is_empty() => {
                    wrong.tell(format!(
                        "{field}: {name} is there on the whole, by all, and on some columns"
                    ));
                }
                Some(_) => {}
            }
        }
    }

    found.sort_by_key(|action| known.iter().position(|known| *known == action.name));
    wrong.done()?;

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

// All the rights on something, a line a role
fn rights_of(
    was: &[Right],
    given: &Value,
    actions: &[&'static str],
    columns: &[Column],
    next: &mut u32,
) -> Result<Vec<Right>, ToolError> {
    let mut wrong = Wrong::default();
    let mut names = Vec::new();
    let mut made: Vec<Right> = Vec::new();
    // On some columns, a table's or a view's alone
    let partly: &[&str] = if actions == TABLE_ACTIONS {
        &COLUMN_ACTIONS
    } else {
        &[]
    };

    for (at, one) in list_arg(given, "rights")?.iter().enumerate() {
        let (role, place) = named_one(
            &mut wrong,
            (one, at),
            ("rights", "rights of", "role"),
            &mut names,
        );
        let can = actions_arg(one, "can", actions, partly, columns);
        let taken = actions_arg(one, "revoked", actions, &[], &[]);
        let unread = can.is_err() || taken.is_err();
        let mut can = wrong.take(&place, can);
        let mut taken = wrong.take(&place, taken);

        if can.is_empty() && taken.is_empty() && !unread {
            wrong.tell(format!(
                "{place}say what it can, or what was revoked: {}",
                actions.join(", ")
            ));
        }

        // Said by its own word on one side, an action is left out of the "all" of the other: all revoked but what
        // is given, or the other way round. Given on some columns, it may be revoked on the whole: a database
        // holds the two apart
        let whole = |list: &[Action], by_all: bool| -> Vec<&'static str> {
            list.iter()
                .filter(|one| one.columns.is_empty() && one.by_all == by_all)
                .map(|one| one.name)
                .collect()
        };
        let (given_itself, taken_itself) = (whole(&can, false), whole(&taken, false));
        taken.retain(|one| !(one.by_all && given_itself.contains(&one.name)));
        can.retain(|one| {
            !(one.by_all && one.columns.is_empty() && taken_itself.contains(&one.name))
        });

        for twice in can
            .iter()
            .filter(|one| one.columns.is_empty())
            .filter(|one| taken.iter().any(|other| other.name == one.name))
        {
            wrong.tell(format!("{place}{} is both given and revoked", twice.name));
        }

        let known = was.iter().find(|was| same(&was.role, &role));
        let (whole, partly): (Vec<Action>, Vec<Action>) =
            can.into_iter().partition(|one| one.columns.is_empty());
        let mut right = Right {
            id: number_of(known.map(|was| was.id), next),
            role,
            given: whole.into_iter().map(|one| one.name).collect(),
            partly: partly
                .into_iter()
                .map(|one| (one.name, one.columns))
                .collect(),
            taken: taken.into_iter().map(|one| one.name).collect(),
            ..Right::default()
        };
        wrong.take(&place, set_text(&mut right.purpose, one, "purpose"));
        made.push(right);
    }

    wrong.done()?;
    Ok(made)
}

/// set_view
///
/// Args:    view; given: a change of it: what it `reads`, its `condition`, whether it reads as its
///          `caller`, its `columns`, its `triggers`, its `rights`, each left as it is when it is not said
/// Purpose: what a view is; refused, all that is wrong in it is told
pub fn set_view(view: &mut View, given: &Value) -> Result<(), ToolError> {
    let mut wrong = Wrong::default();

    if let Some(reads) = wrong.take("", names_arg(given, "reads")) {
        view.reads = once(reads);
    }

    wrong.take("", set_text(&mut view.condition, given, "condition"));

    if let Some(caller) = wrong.take("", flag_arg(given, "caller")) {
        view.caller = caller;
    }

    if said(given, "columns") {
        let mut names = Vec::new();
        let mut columns: Vec<Column> = Vec::new();

        for (at, one) in list_arg(given, "columns")?.iter().enumerate() {
            let list = ("columns", "column", "name");
            let (name, place) = named_one(&mut wrong, (one, at), list, &mut names);
            let known = view.columns.iter().find(|was| same(&was.name, &name));
            let mut column = Column {
                id: number_of(known.map(|was| was.id), &mut view.next),
                ..Column::default()
            };
            wrong.take(&place, set_column(&mut column, one));
            // What a view's column says: the rest is its table's, and told when it is given (fields.rs)
            columns.push(Column {
                id: column.id,
                name,
                kind: column.kind,
                size: column.size,
                empty: column.empty,
                purpose: column.purpose,
                state: column.state,
                ..Column::default()
            });
        }

        view.columns = columns;
        let left: Vec<u32> = view.columns.iter().map(|column| column.id).collect();
        keep_triggers(&mut view.triggers, &left);
        keep_rights(&mut view.rights, &left);
    }

    if said(given, "triggers") {
        let made = triggers_of(&view.triggers, given, &view.columns, &mut view.next);
        view.triggers = wrong.take("", made);
    }

    if said(given, "rights") {
        let made = rights_of(
            &view.rights,
            given,
            &TABLE_ACTIONS,
            &view.columns,
            &mut view.next,
        );
        view.rights = wrong.take("", made);
    }

    wrong.done()
}

// The triggers set off by some columns, of those left alone. One set off by none of them goes, as one left would
// be set off by any column
fn keep_triggers(triggers: &mut Vec<Trigger>, left: &[u32]) {
    triggers.retain(|trigger| {
        trigger.columns.is_empty() || trigger.columns.iter().any(|id| left.contains(id))
    });

    for trigger in triggers {
        trigger.columns.retain(|id| left.contains(id));
    }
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
/// Args:    table: one a column was taken from
/// Purpose: what named it no longer does. A trigger set off by it alone goes
pub fn column_gone(table: &mut Table) {
    let left: Vec<u32> = table.columns.iter().map(|column| column.id).collect();
    keep_triggers(&mut table.triggers, &left);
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
            let mut wrong = Wrong::default();
            let name: String = wrong.take("", name_arg(change, "name"));
            wrong.take("", free_role(&model.page, &name, None));
            let mut role = Role {
                id: number_of(None, &mut model.page.next),
                name,
                ..Role::default()
            };
            wrong.take("", set_text(&mut role.purpose, change, "purpose"));
            wrong.take("", set_state(&mut role.state, change));
            wrong.done()?;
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
            let mut wrong = Wrong::default();
            let mut function = Function {
                name: wrong.take("", name_arg(change, "name")),
                schema: wrong.take("", schema_arg(change)).unwrap_or_default(),
                takes: wrong.take("", long_line(change, "takes")),
                ..Function::default()
            };
            wrong.take("", free_function(&model.page, &function, None));
            function.id = number_of(None, &mut model.page.next);
            let set = set_function(&mut function, &mut model.page.next, change);
            wrong.take("", set);
            wrong.done()?;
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

            let tables = model.tables.iter_mut().map(|one| &mut one.def.triggers);
            let views = model.types.iter_mut().filter_map(|one| one.def.view_mut());

            for trigger in tables.chain(views.map(|view| &mut view.triggers)).flatten() {
                if let Some(now) =
                    renamed_function(&trigger.function, at, &before, &model.page.functions)
                {
                    trigger.function = now;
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
            let rights = rights_of(was, change, &SCHEMA_ACTIONS, &[], &mut model.page.next)?;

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
    into.given.extend(given);
    into.taken.extend(taken);
    into.partly.extend(partly);
    into.given.sort_by_key(|action| place_of(action));
    into.taken.sort_by_key(|action| place_of(action));
    into.partly.sort_by_key(|(action, _)| place_of(action));
}

// The place of an action in the one order of those of its kind
fn place_of(action: &str) -> Option<usize> {
    [&TABLE_ACTIONS[..], &SCHEMA_ACTIONS, &FUNCTION_ACTIONS]
        .iter()
        .find_map(|known| known.iter().position(|known| *known == action))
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
    let mut wrong = Wrong::default();

    if said(given, "gives") {
        function.gives = wrong.take("", long_line(given, "gives"));
    }

    if let Some(definer) = wrong.take("", flag_arg(given, "definer")) {
        function.definer = definer;
    }

    wrong.take("", set_text(&mut function.purpose, given, "purpose"));
    wrong.take("", set_state(&mut function.state, given));

    if said(given, "rights") {
        let made = rights_of(&function.rights, given, &FUNCTION_ACTIONS, &[], next);
        function.rights = wrong.take("", made);
    }

    wrong.done()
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

    triggers_more(&table.triggers, &table.columns, value);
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

fn triggers_more(triggers: &[Trigger], columns: &[Column], value: &mut Map<String, Value>) {
    if triggers.is_empty() {
        return;
    }

    let list = triggers.iter().map(|one| {
        let when = match (one.instead, one.after) {
            (true, _) => "instead of",
            (_, true) => "after",
            _ => "before",
        };
        let mut value = told(
            &[
                ("name", &one.name),
                ("when", when),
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
        value.insert("on".into(), actions_view(on, columns));
        flag(&mut value, "statement", one.statement);
        Value::Object(value)
    });
    value.insert("triggers".into(), list.collect());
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
        can.sort_by_key(|(action, _)| place_of(action));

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
/// Purpose: what it reads, its condition, its columns, its triggers and its rights added, in the words set_view takes
pub fn view_more(view: &View, value: &mut Map<String, Value>) {
    value.insert("reads".into(), json!(view.reads));

    if !view.condition.is_empty() {
        value.insert("condition".into(), json!(view.condition));
    }

    flag(value, "caller", view.caller);

    if !view.columns.is_empty() {
        let columns = view.columns.iter().map(|column| {
            let mut value = told(
                &[
                    ("name", &column.name),
                    ("type", &column.kind),
                    ("size", &column.size),
                    ("purpose", &column.purpose),
                ],
                column.state,
            );
            flag(&mut value, "empty", column.empty);
            Value::Object(value)
        });
        value.insert("columns".into(), columns.collect());
    }

    triggers_more(&view.triggers, &view.columns, value);

    rights_more(&view.rights, &view.columns, value);
}

/// page_more
///
/// Args:    model; only: the tables asked for alone, none for the whole page; answer: read_database's
/// Purpose: what the page holds that is no block added, what is empty left out; of some tables alone, the
///          functions their triggers call, and those of the views that read them
pub fn page_more(model: &Model, only: Option<&[usize]>, answer: &mut Value) {
    let page = &model.page;
    let called: Option<Vec<usize>> = only.map(|tables| {
        let views = model.types.iter().filter_map(|one| one.def.view());
        let reading = views.filter(|view| {
            reads_of(model, view)
                .iter()
                .any(|at| matches!(at, super::place::At::Table(at) if tables.contains(at)))
        });
        tables
            .iter()
            .map(|at| &model.tables[*at].def.triggers)
            .chain(reading.map(|view| &view.triggers))
            .flatten()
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
