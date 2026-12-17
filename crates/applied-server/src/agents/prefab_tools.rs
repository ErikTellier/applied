// The agents' share of prefabs (docs/specs/variables-and-prefabs.md, items 48 and 49): make_prefab,
// list_prefabs, a copy placed by edit_whiteboard and draw_diagram with `"prefab": "Button"` (its
// texts, its hidden bricks and its variant), and read_whiteboard giving a copy as one object.
//
// A copy an agent places is its original's bricks made again in the call's own plan, each linked
// to the brick it follows by the plan's `parts`, so that a later change of the same call names it
// by its key, and it is undone with the rest of the call. Kept apart from board.rs so that the
// whiteboard's tools read prefabs through a few calls only.

use std::collections::{HashMap, HashSet};

use applied_contracts::change::{BrickFields, BrickRef};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::board::{Plan, name_arg};
use super::{Region, ToolError, ToolResult, refuse, required_integer, text_arg, whiteboard_of};
use crate::changes::read_brick;
use crate::prefabs::{
    self, copy_bricks, key_name, list_json, original_for, prefab_named, read_copy_json, tree_of,
};

/// CopyTree
///
/// Usage:  a copy to place: its original's bricks in order (its frame first, each frame before
/// what it holds), with the texts and hidden flags the agent gave already set, the frame named
/// as the agent named it.
pub struct CopyTree {
    pub bricks: Vec<(i64, BrickFields)>,
}

impl CopyTree {
    /// The copy's frame, as it is before it is placed: its size is the original's.
    pub fn root(&self) -> &BrickFields {
        &self.bricks[0].1
    }
}

// The names an agent's hidden argument gives: `{ "Badge": true }` or `["Badge"]`
fn hidden_names(value: Option<&Value>) -> Result<Map<String, Value>, ToolError> {
    match value {
        None | Some(Value::Null) => Ok(Map::new()),
        Some(Value::Object(names)) => Ok(names.clone()),
        Some(Value::Array(names)) => Ok(names
            .iter()
            .filter_map(Value::as_str)
            .map(|name| (name.to_owned(), json!(true)))
            .collect()),
        Some(_) => refuse(
            "hidden: for a copy, the names of its bricks to hide, as a list or { name: true }",
        ),
    }
}

/// copy_tree
///
/// Args:    connection; change: an add or a node, `{ prefab, variant?, texts?, hidden?, name? }`
/// Returns: the copy to place when the change names a prefab, None when it names none; a refusal
///          for a prefab unknown
pub fn copy_tree(connection: &Connection, change: &Value) -> Result<Option<CopyTree>, ToolError> {
    let prefab = match change.get("prefab") {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::Number(id)) => id.as_i64(),
        Some(Value::String(name)) => prefab_named(connection, name)?,
        Some(_) => return refuse("prefab: a prefab's name or id"),
    };
    let Some(prefab) = prefab else {
        return refuse(format!(
            "prefab: no prefab is named {} (list_prefabs gives them)",
            change.get("prefab").unwrap_or(&Value::Null)
        ));
    };
    let variant = match change.get("variant") {
        None | Some(Value::Null) => None,
        Some(Value::Object(values)) => Some(values),
        Some(_) => return refuse("variant: { property: value }, as list_prefabs names them"),
    };
    let Some(original) = original_for(connection, prefab, variant)? else {
        return refuse(format!("prefab: there is no prefab {prefab}"));
    };
    let empty = Map::new();
    let texts = change
        .get("texts")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let hidden = hidden_names(change.get("hidden"))?;
    let mut bricks = tree_of(connection, original)?;

    if bricks.is_empty() {
        return refuse(format!("prefab: its original {original} is gone"));
    }

    for (_, brick) in &mut bricks {
        let key = key_name(brick);

        if key.is_empty() {
            continue;
        }

        if let Some(text) = texts.get(&key).and_then(Value::as_str) {
            brick.text = text.chars().take(5000).collect();
            brick.rich = None;
        }

        if let Some(hide) = hidden.get(&key).and_then(Value::as_bool) {
            brick.hidden = hide;
        }
    }

    // Its frame's title is its name, as any frame's (docs/specs/layers-and-modes.md, item 21)
    if let Some(name) = name_arg(change)? {
        bricks[0].1.text = name;
    }

    Ok(Some(CopyTree { bricks }))
}

impl Plan {
    /// add_copy
    ///
    /// Args:    key: the agent's for the copy, if any; root: the copy's frame placed (its corner,
    ///          its parent); copy: its original's bricks
    /// Returns: the reference the copy's frame is created under; each of its bricks created with
    ///          it, moved as its frame is, and linked to the brick of the original it follows
    pub fn add_copy(
        &mut self,
        key: Option<&str>,
        root: BrickFields,
        copy: CopyTree,
    ) -> Result<String, ToolError> {
        let Some((first, original)) = copy.bricks.first() else {
            return refuse("prefab: its original holds nothing");
        };
        let (dx, dy) = (root.x - original.x, root.y - original.y);
        let mut refs: HashMap<i64, String> = HashMap::new();
        let first = *first;
        let reference = self.add_brick(key, root)?;
        self.parts.sources.insert(reference.clone(), first);
        refs.insert(first, reference.clone());

        for (id, brick) in copy.bricks.into_iter().skip(1) {
            let mut made = brick;
            made.x += dx;
            made.y += dy;
            made.order = None;
            made.groups = Vec::new();
            made.locked = false;
            made.parent = made
                .parent_id()
                .and_then(|parent| refs.get(&(parent as i64)))
                .map_or(BrickRef::None, |parent| BrickRef::Ref(parent.clone()));
            let made_ref = self.add_brick(None, made)?;
            self.parts.sources.insert(made_ref.clone(), id);
            refs.insert(id, made_ref);
        }

        Ok(reference)
    }
}

/// placed_root
///
/// Args:    copy: the copy to place
/// Returns: its frame as an agent's brick starts: the original's, out of any frame, unlocked,
///          with no order nor group, its place to be set by the caller
pub fn placed_root(copy: &CopyTree) -> BrickFields {
    let mut root = copy.root().clone();
    root.parent = BrickRef::None;
    root.order = None;
    root.groups = Vec::new();
    root.locked = false;
    root.absolute = false;
    root
}

/// make_prefab_tool
///
/// Args:    connection: in the call's transaction; args: `{ page, ids, name?, group? }`
/// Returns: `{ prefab, original }`: the bricks made a prefab, a frame made around them when they
///          are not one frame
pub fn make_prefab_tool(connection: &Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let Some(ids) = args.get("ids").and_then(Value::as_array) else {
        return refuse("ids: the bricks to make a prefab of, by id");
    };
    let ids: Vec<i64> = ids.iter().filter_map(Value::as_i64).collect();

    if ids.is_empty() {
        return refuse("ids: empty");
    }

    for &id in &ids {
        if !read_brick(connection, id)?.is_some_and(|brick| region.holds(brick.x, brick.y)) {
            return refuse(format!("ids: there is no brick {id} on page {}", page.id));
        }
    }

    let name = text_arg(args, "name")?;
    let group = text_arg(args, "group")?.unwrap_or_default();
    let made = prefabs::make_prefab(connection, &ids, name.as_deref(), &group)?;

    Ok(json!({
        "page": page.id,
        "prefab": prefabs::prefab_json(connection, made.prefab)?,
        "original": made.original,
        "note": "Place copies with edit_whiteboard (op add, \"prefab\": its name). Change the original to change every copy.",
    }))
}

/// list_prefabs_tool
///
/// Args:    connection
/// Returns: every prefab: its id, name, group, original, page, size, copies' count, and its
///          variants' properties with each original's values
pub fn list_prefabs_tool(connection: &Connection) -> ToolResult {
    let mut list = list_json(connection)?;

    if let Some(record) = list.as_object_mut() {
        record.remove("rev");
    }

    Ok(list)
}

/// ReadCopies
///
/// Usage:  what read_whiteboard does with the copies among the bricks it read: the bricks within
/// copies not opened, left out, and each copy's frame's account (its prefab, variant, changes).
pub struct ReadCopies {
    pub inside: HashSet<i64>,
    pub roots: HashMap<i64, Value>,
}

/// read_copies
///
/// Args:    connection; ids: the bricks read; open: read_whiteboard's `open`, true for every copy
///          opened, or the ids of the copies to open
/// Returns: the copies' accounts and the bricks they hide; empty when the board has no prefab
pub fn read_copies(
    connection: &Connection,
    ids: &[i64],
    open: Option<&Value>,
) -> Result<ReadCopies, ToolError> {
    let mut read = ReadCopies {
        inside: HashSet::new(),
        roots: HashMap::new(),
    };

    if !prefabs::any_prefab(connection)? {
        return Ok(read);
    }

    let opened: HashSet<i64> = match open {
        Some(Value::Array(list)) => list.iter().filter_map(Value::as_i64).collect(),
        _ => HashSet::new(),
    };
    let all_open = open.and_then(Value::as_bool) == Some(true);
    let mut statement =
        connection.prepare_cached("SELECT root FROM prefab_part WHERE brick = ?1")?;

    for &id in ids {
        let root: Option<i64> = statement.query_row([id], |row| row.get(0)).ok();

        if root != Some(id) {
            continue;
        }

        if let Some(mut account) = read_copy_json(connection, id)? {
            if let Some(record) = account.as_object_mut() {
                record.insert("opened".into(), json!(all_open || opened.contains(&id)));
            }

            read.roots.insert(id, account);
        }

        if !all_open && !opened.contains(&id) {
            read.inside.extend(copy_bricks(connection, id)?);
        }
    }

    Ok(read)
}
