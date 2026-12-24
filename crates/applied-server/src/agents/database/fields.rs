// What a change of `edit_database` cannot use (docs/specs/database-behaviour.md, "What a real database asked for"):
// a field its `op` does not take, or one of a list in it (a trigger's, a right's, a view's column's). It was left
// aside without a word, and what was read afterwards then said something else than what was given. All of them are
// told at once, with what is taken there; the rest of the change is looked at as if they were not there.

use serde_json::Value;

const COLUMN: [&str; 17] = [
    "name",
    "type",
    "size",
    "key",
    "empty",
    "unique",
    "increment",
    "default",
    "check",
    "purpose",
    "state",
    "references",
    "referencesPurpose",
    "referencesName",
    "onDelete",
    "ends",
    "enforced",
];

/// What a column says of its relation, nothing without its `references`.
const OF_REFERENCE: [&str; 5] = [
    "referencesPurpose",
    "referencesName",
    "onDelete",
    "ends",
    "enforced",
];

/// What a view's column says: the rest is that of the table it is read from.
const VIEW_COLUMN: [&str; 6] = ["name", "type", "size", "empty", "purpose", "state"];

const TRIGGER: [&str; 8] = [
    "name",
    "when",
    "on",
    "statement",
    "condition",
    "function",
    "purpose",
    "state",
];

const POLICY: [&str; 8] = [
    "name",
    "roles",
    "actions",
    "restrictive",
    "using",
    "check",
    "purpose",
    "state",
];

const RIGHT: [&str; 4] = ["role", "can", "revoked", "purpose"];

const INDEX: [&str; 6] = [
    "name",
    "unique",
    "constraint",
    "columns",
    "condition",
    "purpose",
];

/// What `read_database` gives of a block and applied alone decides: it is given back without harm.
const DECIDED: [&str; 3] = ["id", "width", "height"];

/// What every block says.
const BLOCK: [&str; 8] = [
    "name", "schema", "purpose", "state", "color", "group", "x", "y",
];

// The fields a change takes beside its `op`, none for an `op` that is not one
fn fields_of(op: &str) -> Option<Vec<&'static str>> {
    let table = [
        "indexes", "rules", "keyOrder", "triggers", "filtered", "forced", "policies", "rights",
    ];
    let view = [
        "reads",
        "condition",
        "caller",
        "columns",
        "triggers",
        "rights",
    ];
    let named = ["base", "size", "check"];
    let group = [
        "name", "purpose", "state", "color", "tables", "types", "views",
    ];
    let relation = [
        "from", "to", "name", "pairs", "ends", "enforced", "onDelete", "purpose", "state",
    ];
    let function = [
        "name", "schema", "takes", "gives", "definer", "purpose", "state", "rights",
    ];
    let role = ["name", "purpose", "state"];
    let parts: [&[&'static str]; 3] = match op {
        "add_table" => [&BLOCK, &["columns"], &table],
        "update_table" => [&["table"], &BLOCK, &table],
        "delete_table" => [&["table"], &[], &[]],
        "add_column" => [&["table", "after"], &COLUMN, &[]],
        "update_column" => [&["table", "column", "after"], &COLUMN, &[]],
        "delete_column" => [&["table", "column"], &[], &[]],
        "add_enum" => [&BLOCK, &["values"], &[]],
        "update_enum" => [&["enum"], &BLOCK, &["values"]],
        "delete_enum" => [&["enum"], &[], &[]],
        "add_type" => [&BLOCK, &named, &[]],
        "update_type" => [&["type"], &BLOCK, &named],
        "delete_type" => [&["type"], &[], &[]],
        "add_view" => [&BLOCK, &view, &[]],
        "update_view" => [&["view"], &BLOCK, &view],
        "delete_view" => [&["view"], &[], &[]],
        "add_group" => [&group, &[], &[]],
        "update_group" => [&["group"], &group, &[]],
        "delete_group" => [&["group"], &[], &[]],
        "relate" | "update_relation" => [&relation, &[], &[]],
        "unrelate" => [&["from", "to"], &[], &[]],
        "add_function" => [&function, &[], &[]],
        "update_function" => [&["function"], &function, &[]],
        "delete_function" => [&["function"], &[], &[]],
        "add_role" => [&role, &[], &[]],
        "update_role" => [&["role"], &role, &[]],
        "delete_role" => [&["role"], &[], &[]],
        "set_schema" => [&["schema", "rights"], &[], &[]],
        "set_extensions" => [&["extensions"], &[], &[]],
        "arrange" => [&[], &[], &[]],
        _ => return None,
    };

    Some(parts.concat())
}

// A field that says something: null, an empty text and false say what is so without it
fn says(value: &Value) -> bool {
    !matches!(value, Value::Null | Value::Bool(false)) && value.as_str() != Some("")
}

// The fields of an object that are none of those taken there, on one line, none without any
fn stray(of: &Value, taken: &[&str], tolerated: &[&str], place: &str) -> Option<String> {
    let strays: Vec<String> = of
        .as_object()?
        .iter()
        .filter(|(field, value)| {
            !taken.contains(&field.as_str())
                && !(tolerated.contains(&field.as_str()) || value.is_null())
        })
        .map(|(field, _)| format!("\"{field}\""))
        .collect();

    (!strays.is_empty()).then(|| {
        format!(
            "{place}: takes no {}, only {}; what has no field is said in a purpose",
            strays.join(", "),
            taken.join(", ")
        )
    })
}

/// not_taken
///
/// Args:    change: one of a call's
/// Returns: a line for each place of it that has fields nothing is done with, "columns[1]: takes no ..."; none
///          for an `op` that is no change, refused as such
pub fn not_taken(change: &Value) -> Vec<String> {
    let op = change["op"].as_str().unwrap_or_default().trim();
    let Some(taken) = fields_of(op) else {
        return Vec::new();
    };
    let block = taken.contains(&"group") && taken.contains(&"x");
    let tolerated: &[&str] = if block { &DECIDED } else { &[] };
    let mut lines = Vec::new();

    if op == "update_table" && change.get("columns").is_some_and(says) {
        lines.push(
            "update_table: changes no columns: add_column, update_column and delete_column do"
                .to_owned(),
        );
    }

    let mut own = change.clone();

    if let Some(own) = own.as_object_mut() {
        own.remove("op");

        if op == "update_table" {
            own.remove("columns");
        }
    }

    lines.extend(stray(&own, &taken, tolerated, op));

    let list = |field: &str| -> &[Value] {
        match taken.contains(&field) {
            true => change[field].as_array().map_or(&[], Vec::as_slice),
            false => &[],
        }
    };
    let view = op.ends_with("_view");

    if matches!(op, "add_column" | "update_column") {
        lines.extend(without_reference(change, op));
    }

    for (at, column) in list("columns").iter().enumerate() {
        let place = format!("columns[{at}]");

        if view {
            // One read from a table, with what it says there, is given back without harm when it is not so
            let usual: Vec<&str> = COLUMN
                .into_iter()
                .filter(|field| !column.get(*field).is_some_and(says))
                .collect();
            lines.extend(stray(
                column,
                &VIEW_COLUMN,
                &usual,
                &format!("{place} of a view"),
            ));
        } else {
            lines.extend(stray(column, &COLUMN, &[], &place));
            lines.extend(without_reference(column, &place));
        }
    }

    for (field, taken) in [
        ("triggers", &TRIGGER[..]),
        ("policies", &POLICY),
        ("rights", &RIGHT),
        ("indexes", &INDEX),
        ("rules", &["name", "check", "purpose"]),
        ("values", &["name", "purpose"]),
    ] {
        for (at, one) in list(field).iter().enumerate() {
            let place = format!("{field}[{at}]");
            lines.extend(stray(one, taken, &[], &place));

            if field == "indexes" {
                let columns = one["columns"].as_array().map_or(&[][..], Vec::as_slice);
                lines.extend(columns.iter().filter_map(|column| {
                    stray(
                        column,
                        &["name", "descending"],
                        &[],
                        &format!("{place}.columns"),
                    )
                }));
            }
        }
    }

    lines
}

// What is said of a relation by a column that points nowhere
fn without_reference(column: &Value, place: &str) -> Option<String> {
    let said: Vec<&str> = OF_REFERENCE
        .into_iter()
        .filter(|field| column.get(*field).is_some_and(|value| !value.is_null()))
        .collect();

    (!said.is_empty() && column.get("references").is_none_or(Value::is_null)).then(|| {
        format!(
            "{place}: {} said without \"references\": a relation that is there is changed with update_relation",
            said.join(", ")
        )
    })
}
