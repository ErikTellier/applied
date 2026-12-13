// The Model Context Protocol as applied speaks it (docs/specs/mcp.md): JSON-RPC 2.0 messages
// (initialize, ping, tools/list, tools/call; notifications acknowledged), the tools' list with
// their schemas written by hand, the guidance an agent gets at the start, and each call run on
// the right connection: a read on the reader, a write on the writer in one transaction, its
// journal step included, the baker told when the board changed.
//
// The answers the relay can give alone (initialize, ping, tools/list) are built here without the
// app, so `applied.exe mcp` answers them even while applied is closed, and an agent connected
// then still knows its tools.

use rusqlite::Connection;
use serde_json::{Value, json};

use super::{AgentMode, ToolError, ToolResult, board, database, diagram, notes, tools};
use crate::http::{App, lock};

/// The protocol's revisions applied answers, the latest first.
pub const PROTOCOL_VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// What agents are told when applied is not open.
pub const NOT_OPEN: &str =
    "applied is not open: ask the person to open it and turn agents on (File › Agents).";

/// What agents are told when the person has not let them in.
pub const AGENTS_OFF: &str =
    "Agents are off in applied: ask the person to turn them on (File › Agents).";

/// What agents are told when they may only read.
pub const READ_ONLY: &str = "applied lets agents read only: ask the person to choose Read and write in File › Agents to let you write.";

/// The guidance sent at the start (the initialize answer's instructions).
pub const INSTRUCTIONS: &str = "applied is the person's notebook, open on their computer: a project of sections, each holding pages, \
which nest. A page is either a note (Markdown, with links to other pages written [title](page:<id>), and ink the person drew over \
its lines) or a whiteboard (bricks, which are boxes, sticky notes, free texts and frames, and arrows between them). A frame with a \
layout arranges what it holds: column, row and grid for lists and tables; tree, layers and radial for diagrams, from the arrows \
between its bricks. Everything you write appears live in the person's window and can be undone by them.\n\
Good practice: call outline first to see the project. Search before writing, and update what exists rather than duplicate it. \
Write prose, lists and tables in notes; draw structure (architectures, flows, org charts, mind maps, data models) with \
draw_diagram, one diagram per idea, and let its layout place the boxes rather than giving coordinates. Keep box texts short \
(a few words; 500 characters at most) and put the detail in a note that the diagram's page sits next to. A page shows its title above \
its note: do not repeat it as the note's first heading. Show a whiteboard in a note with ![title](page:<id>) on a line of its \
own. Prefer edit_note and edit_whiteboard to rewriting a page whole. Read a note before writing it, and give back the revision you read. Coordinates are a \
page's own, in units (a box is about 120 × 56); a frame is at most 2 047 units a side, so split a large diagram into several.";

/// Tool
///
/// Usage:  one of the tools: its name, title, description and arguments' schema, and whether it
/// writes.
pub struct Tool {
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub writes: bool,
    pub schema: fn() -> Value,
}

/// TOOLS
///
/// Usage:  every tool, in the order the list gives them: those that read, then those that write.
pub const TOOLS: [Tool; 15] = [
    Tool {
        name: "outline",
        title: "Project outline",
        description: "The open project's sections and pages, nested as in applied's lists: each page's id, title and kind (note or whiteboard). Call it first.",
        writes: false,
        schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
    },
    Tool {
        name: "search",
        title: "Search the project",
        description: "Finds words in the project, case and accents ignored: the pages whose title holds them, the notes' lines and the whiteboards' bricks that do, each with its page.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": { "query": { "type": "string", "description": "The words to find." } },
                "required": ["query"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "read_note",
        title: "Read a note",
        description: "A note's Markdown, its revision (give it back to write_note or edit_note) and how many ink strokes are drawn on it.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": { "page": { "type": "integer", "description": "The note's page id." } },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "read_whiteboard",
        title: "Read a whiteboard",
        description: "A whiteboard's bricks (kind, shape, text, box, fill, the frame holding it, a frame's layout) and the arrows on them, in the page's coordinates. An arrow's path is the line applied draws for a straight arrow or an elbow with bends (a Layers lane, a route shaped by hand), its points from start to end, with crosses: the ids of the bricks read it passes through (empty when it crosses none); \"auto\" for a computed elbow or a curve, which applied routes itself around the bricks in its way as it draws it. 500 bricks at most per call: page with offset, or read one frame, or a box of the page. On a Database page, `database` gives its tables (with their columns, and their triggers, partitioning, row_security and policies when they have some), enums, sequences, functions, groups and relations as objects, in edit_database's words.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "The whiteboard's page id." },
                    "frame": { "type": "integer", "description": "Read only what this frame holds." },
                    "x": { "type": "number" }, "y": { "type": "number" },
                    "width": { "type": "number" }, "height": { "type": "number" },
                    "offset": { "type": "integer", "minimum": 0, "description": "Where to start, from nextOffset." },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 500 },
                },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "check_page",
        title: "Check a diagram page",
        description: "A diagram page's problems, as applied marks them: each with its severity (error or warning), its message and the bricks and arrows it is about. Errors first. A whiteboard or a note has none. Marks never block: fix them when it makes sense.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": { "page": { "type": "integer" } },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "create_section",
        title: "Make a section",
        description: "A new section at the end of the notebook.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": { "name": { "type": "string", "maxLength": 100 } },
                "required": ["name"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "create_page",
        title: "Make a page",
        description: "A new note, whiteboard or diagram page, at the end of a section (the first one by default) or under another page (after its subpages). A diagram page is locked to its type (\"database\"): its tools are its type's (edit_database), and check_page gives its problems.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string", "maxLength": 100 },
                    "kind": { "type": "string", "enum": ["note", "whiteboard", "diagram"], "default": "note" },
                    "type": { "type": "string", "enum": ["database"], "description": "A diagram page's type." },
                    "section": { "type": "integer", "description": "The section's id." },
                    "parent": { "type": "integer", "description": "The page it goes under, as a subpage." },
                },
                "required": ["title"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "rename_page",
        title: "Rename a page",
        description: "A page's new title (its cards on whiteboards and the links in notes show it).",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "title": { "type": "string", "maxLength": 100 },
                },
                "required": ["page", "title"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "move_page",
        title: "Move a page",
        description: "A page moved with its subpages: into another section, under another page (parent 0: the top level), or after another page. With none, to the end of its section.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "section": { "type": "integer" },
                    "parent": { "type": "integer" },
                    "after": { "type": "integer" },
                },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "write_note",
        title: "Write a note",
        description: "A note's whole Markdown, written from the revision read_note gave; refused when the note changed since (read it again). Its ink follows its lines. Prefer edit_note for a change to part of it.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "text": { "type": "string", "description": "Markdown. Link a page with [title](page:<id>); show a whiteboard's card with ![title](page:<id>) on a line of its own." },
                    "revision": { "type": "integer" },
                },
                "required": ["page", "text", "revision"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "edit_note",
        title: "Edit a note",
        description: "Replaces one passage of a note, found exactly once, by another (give enough of the text around it). Its ink follows its lines.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "old_text": { "type": "string", "description": "The exact passage, as read_note gives it." },
                    "new_text": { "type": "string" },
                    "revision": { "type": "integer", "description": "The revision read, to be refused if the note changed since." },
                },
                "required": ["page", "old_text", "new_text"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "draw_diagram",
        title: "Draw a diagram",
        description: "A diagram drawn on a whiteboard from nodes and edges: each node a box fitted to its text, the edges arrows, all in a frame laid out by applied (tree for hierarchies and org charts, layers for flows and dependencies, radial for mind maps, column/row/grid for lists and tables, none to place the nodes yourself). Placed after the page's content unless x and y are given. Returns the ids made.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "The whiteboard's page id." },
                    "title": { "type": "string", "description": "The frame's title." },
                    "layout": layout_schema(),
                    "nodes": {
                        "type": "array",
                        "maxItems": 500,
                        "items": {
                            "type": "object",
                            "properties": {
                                "key": { "type": "string", "description": "Names the node for the edges." },
                                "text": { "type": "string", "maxLength": 500 },
                                "kind": { "type": "string", "enum": ["box", "note", "text"], "default": "box" },
                                "shape": shape_schema(),
                                "fill": fill_schema(),
                                "color": color_schema(),
                                "textSize": { "type": "number", "description": "In units: 12, 14 (default), 18, 24, 32, 48, 64 or 96." },
                                "x": { "type": "number", "description": "Only with layout none: within the diagram." },
                                "y": { "type": "number" },
                            },
                            "required": ["key", "text"],
                        },
                    },
                    "edges": {
                        "type": "array",
                        "maxItems": 1000,
                        "items": {
                            "type": "object",
                            "properties": {
                                "from": { "type": "string", "description": "A node's key." },
                                "to": { "type": "string", "description": "A node's key." },
                                "text": { "type": "string", "description": "The edge's label, on the arrow." },
                                "dashed": { "type": "boolean" },
                                "startHead": head_schema(),
                                "endHead": head_schema(),
                                "color": color_schema(),
                            },
                            "required": ["from", "to"],
                        },
                    },
                    "fill": fill_schema(),
                    "x": { "type": "number", "description": "The diagram's top-left corner on the page." },
                    "y": { "type": "number" },
                },
                "required": ["page", "nodes"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "edit_database",
        title: "Edit a database",
        description: "Changes to a Database page, in one step, tables and columns named rather than placed: applied sizes and places them. A table is one object with its columns; a column is an object { name, type, pk, not_null, unique, increment, default, check, note }, as { \"name\": \"email\", \"type\": \"text\", \"unique\": true, \"not_null\": true }: a column may be null unless it says not_null or is a key (pk), so set not_null wherever the column needs a value. A table given no columns starts with an id key, an integer with identity. A table may take an icon of the icon library (table by default): user, shopping-cart, box, tag, map-pin, shield, link, credit-card, chart-column, list. relate joins two columns, \"table.column\" each, from the foreign key (many to one by default) to the key it refers to; a foreign key with no type takes its key's. Many to many is allowed but warned: a join table is usual. Example: [{\"op\": \"add_table\", \"name\": \"users\", \"icon\": \"user\"}, {\"op\": \"add_table\", \"name\": \"orders\", \"columns\": [{\"name\": \"id\", \"type\": \"uuid\", \"pk\": true}, {\"name\": \"user_id\", \"not_null\": true}, {\"name\": \"total\", \"type\": \"numeric(10,2)\", \"check\": \"total >= 0\"}]}, {\"op\": \"relate\", \"from\": \"orders.user_id\", \"to\": \"users.id\", \"on_delete\": \"cascade\"}]. Less common objects, all optional: a sequence (add_sequence: start, increment, min, max, cache, cycle, owned_by \"table.column\"; a column calls it with the default nextval('name')) and a function or procedure (add_function: kind, args [{ name, type, mode? in|out|inout|variadic, default? }], returns, language (plpgsql by default), volatility, security_definer, body as text) are blocks of their own; a table's triggers (add_trigger: table, name, timing before|after, events [insert, update, delete, truncate], update_of, level row|statement, function: a function returning trigger, condition), partitioning (partition: table, method range|list|hash, key: column names or expression, partitions [{ name, from, to } | { name, values } | { name, modulus, remainder } | { name, default: true }]; add_partition) and row-level security (row_security: table, mode off|enabled|forced; add_policy: table, name, command all|select|insert|update|delete, restrictive, roles, using, check) are parts of the table. update_sequence, update_function (signature, as touch(integer), when the name is overloaded), update_trigger and update_policy change the fields given; rename and remove take kind (sequence, function, trigger, partition, policy) with name (and table for a table's part). Renaming a function, a sequence, a table or a column updates what refers to it; removing a table removes the sequences it owns. Example: [{\"op\": \"add_function\", \"name\": \"set_updated_at\", \"returns\": \"trigger\", \"body\": \"BEGIN NEW.updated_at := now(); RETURN NEW; END;\"}, {\"op\": \"add_trigger\", \"table\": \"orders\", \"name\": \"orders_touch\", \"timing\": \"before\", \"events\": [\"update\"], \"function\": \"set_updated_at\"}]. read_whiteboard gives the page's tables (with their parts), enums, sequences, functions, groups and relations as objects. The answer gives the ids by name, the columns' ids by \"table.column\", and the page's problems once saved; a problem never refuses an edit.",
        writes: true,
        schema: || {
            let column = json!({
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "type": { "type": "string", "description": "An SQL type (PostgreSQL's, MySQL's or SQLite's) with its parameters (varchar(80), numeric(10,2)), an array (text[]), or an enum's name." },
                    "pk": { "type": "boolean", "description": "Part of the primary key (always not null)." },
                    "not_null": { "type": "boolean" },
                    "unique": { "type": "boolean" },
                    "increment": { "type": ["string", "null"], "enum": ["identity", "serial", null], "description": "An integer column whose values the database makes." },
                    "default": { "type": ["string", "null"], "description": "Its default value as SQL writes it ('placed', now()); none while auto-incremented." },
                    "check": { "type": ["string", "null"], "description": "A check, as total >= 0." },
                    "note": { "type": ["string", "null"] },
                },
                "required": ["name"],
            });

            // The routines' properties (docs/specs/database-routines.md), apart so that one json!
            // stays under the macro's recursion limit.
            let routines = json!({
                "kind": { "type": "string", "enum": ["function", "procedure", "sequence", "trigger", "partition", "policy"], "description": "add_function, update_function: function or procedure; rename, remove: what is named (sequence, function, trigger, partition, policy)." },
                "start": { "type": ["integer", "string", "null"] },
                "min": { "type": ["integer", "string", "null"] }, "max": { "type": ["integer", "string", "null"] }, "cache": { "type": ["integer", "string", "null"] },
                "cycle": { "type": "boolean" },
                "owned_by": { "type": ["string", "null"], "description": "add_sequence, update_sequence: \"table.column\" owning it." },
                "args": { "type": "array", "items": { "type": "object" }, "description": "add_function, update_function: { name, type, mode?, default? } each." },
                "returns": { "type": "string", "description": "add_function: its return type (void by default; trigger for a trigger function)." },
                "language": { "type": "string" },
                "volatility": { "type": ["string", "null"], "enum": ["volatile", "stable", "immutable", null] },
                "security_definer": { "type": "boolean" },
                "body": { "type": "string", "description": "add_function, update_function: its body, as text." },
                "signature": { "type": "string", "description": "update_function, rename, remove: an overloaded function's, as touch(integer)." },
                "timing": { "type": "string", "enum": ["before", "after", "instead of"] },
                "events": { "type": "array", "items": { "type": "string", "enum": ["insert", "update", "delete", "truncate"] } },
                "update_of": { "type": "array", "items": { "type": "string" } },
                "level": { "type": "string", "enum": ["row", "statement"] },
                "function": { "type": "string", "description": "add_trigger, update_trigger: the function it runs." },
                "condition": { "type": ["string", "null"], "description": "add_trigger: its WHEN condition." },
                "method": { "type": ["string", "null"], "enum": ["range", "list", "hash", null], "description": "partition: its method; null removes the partitioning." },
                "key": { "type": "array", "items": { "type": "string" }, "description": "partition: the key's columns." },
                "expression": { "type": ["string", "null"], "description": "partition: a key's expression instead of columns." },
                "partitions": { "type": "array", "items": { "type": "object" } },
                "modulus": { "type": ["integer", "string"] }, "remainder": { "type": ["integer", "string"] },
                "mode": { "type": "string", "enum": ["off", "enabled", "forced"], "description": "row_security." },
                "command": { "type": "string", "enum": ["all", "select", "insert", "update", "delete"] },
                "restrictive": { "type": "boolean" },
                "roles": { "type": "array", "items": { "type": "string" } },
                "using": { "type": ["string", "null"] },
            });

            let mut schema = json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "operations": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 200,
                        "items": {
                            "type": "object",
                            "properties": {
                                "op": { "type": "string", "enum": ["add_table", "add_column", "update_column", "rename", "remove", "relate", "add_enum", "group", "add_sequence", "update_sequence", "add_function", "update_function", "add_trigger", "update_trigger", "partition", "add_partition", "row_security", "add_policy", "update_policy"] },
                                "name": { "type": "string", "description": "add_table, add_enum, group, add_column: its name; update_column: the column's new name; relate: the constraint's name." },
                                "columns": { "type": "array", "items": column, "description": "add_table: its columns, in order; none gives an id key." },
                                "icon": { "type": "string", "description": "add_table: its icon, a name of the icon library (user, shopping-cart, box, tag, map-pin, shield, link, credit-card, chart-column, list); table when none." },
                                "note": { "type": "string", "description": "add_table: the table's note; add_column, update_column: the column's." },
                                "values": { "type": "array", "items": { "type": ["string", "object", "number"] }, "description": "add_enum: its values, names or { name, note }; add_partition: a list partition's values." },
                                "table": { "type": "string", "description": "add_column, update_column, rename, remove: the table's (or, for rename and remove, the enum's) name." },
                                "column": { "type": "string", "description": "update_column, rename, remove: a column's name; none for the table itself." },
                                "after": { "type": "string", "description": "add_column: the column it follows; at the end when none." },
                                "type": { "type": "string", "description": "add_column, update_column: the column's type." },
                                "pk": { "type": "boolean" }, "not_null": { "type": "boolean" }, "unique": { "type": "boolean" },
                                "increment": { "type": ["string", "integer", "null"], "description": "add_column, update_column: identity or serial; a sequence's step." },
                                "default": { "type": ["string", "null", "boolean"], "description": "A column's default; add_partition: true for the Default partition." }, "check": { "type": ["string", "null"], "description": "A column's check; a policy's WITH CHECK." },
                                "to": { "type": ["string", "number"], "description": "rename: the new name; relate: \"table.column\" referred to; add_partition: a range's upper bound." },
                                "from": { "type": ["string", "number"], "description": "relate: \"table.column\" of the foreign key; add_partition: a range's lower bound." },
                                "cardinality": { "type": "string", "enum": ["many_to_one", "one_to_one", "one_to_many", "many_to_many"], "default": "many_to_one", "description": "relate: from the foreign key's side to the key's." },
                                "on_delete": { "type": "string", "enum": ["cascade", "restrict", "set null", "set default", "no action"] },
                                "on_update": { "type": "string", "enum": ["cascade", "restrict", "set null", "set default", "no action"] },
                                "tables": { "type": "array", "items": { "type": "string" }, "description": "group: the tables it holds." },
                                "color": { "type": "string" },
                                "x": { "type": "number" }, "y": { "type": "number" },
                            },
                            "required": ["op"],
                        },
                    },
                },
                "required": ["page", "operations"],
                "additionalProperties": false,
            });
            if let (Some(into), Some(from)) = (
                schema["properties"]["operations"]["items"]["properties"].as_object_mut(),
                routines.as_object(),
            ) {
                into.extend(from.clone());
            }
            schema
        },
    },
    Tool {
        name: "edit_whiteboard",
        title: "Edit a whiteboard",
        description: "Changes to a whiteboard, in one step: add, update or delete bricks (a brick added into a frame with a layout by naming the frame takes its place in it), and add, update or delete arrows. Bricks and arrows are named by id (read_whiteboard) or, when added in the same call, by the key given. A frame with a layout arranges itself again. Locked bricks are left alone.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "changes": {
                        "type": "array",
                        "maxItems": 2000,
                        "items": {
                            "type": "object",
                            "properties": {
                                "op": { "type": "string", "enum": ["add", "update", "delete", "add_arrow", "update_arrow", "delete_arrow"] },
                                "id": { "type": "integer", "description": "update, delete, update_arrow, delete_arrow: what to change." },
                                "key": { "type": "string", "description": "add, add_arrow: names what is added for later changes of the call." },
                                "kind": { "type": "string", "enum": ["box", "note", "text", "frame"], "description": "add: box by default." },
                                "shape": shape_schema(),
                                "text": { "type": "string", "maxLength": 500 },
                                "x": { "type": "number" }, "y": { "type": "number" },
                                "width": { "type": "number" }, "height": { "type": "number" },
                                "fill": fill_schema(),
                                "color": color_schema(),
                                "textSize": { "type": "number" },
                                "dashed": { "type": "boolean" },
                                "layout": layout_schema(),
                                "frame": { "type": ["integer", "string"], "description": "add: the frame with a layout it joins (an id, or the key of a frame added before)." },
                                "from": { "description": "add_arrow: a brick's id, the key of a brick added before, or { x, y }." },
                                "to": { "description": "add_arrow: as from." },
                                "fromSide": { "type": "string", "enum": ["top", "right", "bottom", "left"] },
                                "toSide": { "type": "string", "enum": ["top", "right", "bottom", "left"] },
                                "route": { "type": "string", "enum": ["elbow", "straight", "curved"] },
                                "startHead": head_schema(),
                                "endHead": head_schema(),
                                "reverse": { "type": "boolean", "description": "update_arrow: swap its ends." },
                            },
                            "required": ["op"],
                        },
                    },
                },
                "required": ["page", "changes"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "place_page_card",
        title: "Place a page card",
        description: "A card of another whiteboard placed on a whiteboard: a window onto that page, which opens it. To link a note, write [title](page:<id>) in a note instead.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "The whiteboard the card goes on." },
                    "card": { "type": "integer", "description": "The whiteboard it shows." },
                    "x": { "type": "number" }, "y": { "type": "number" },
                },
                "required": ["page", "card"],
                "additionalProperties": false,
            })
        },
    },
];

fn layout_schema() -> Value {
    json!({
        "description": "A mode's name (none, column, row, grid, tree, layers, radial), or { mode, direction: down|right (tree, layers), gap, padding (units), columns (grid) }. Layers by default.",
        "anyOf": [
            { "type": "string", "enum": board::LAYOUT_NAMES },
            {
                "type": "object",
                "properties": {
                    "mode": { "type": "string", "enum": board::LAYOUT_NAMES },
                    "direction": { "type": "string", "enum": ["down", "right"] },
                    "gap": { "type": "number" },
                    "padding": { "type": "number" },
                    "columns": { "type": "integer", "minimum": 2, "maximum": 12 },
                },
                "required": ["mode"],
            },
        ],
    })
}

fn shape_schema() -> Value {
    json!({ "type": "string", "enum": board::BOX_SHAPES, "description": "A box's shape: rectangle by default." })
}

fn fill_schema() -> Value {
    json!({ "type": "string", "enum": board::FILL_NAMES })
}

fn color_schema() -> Value {
    json!({ "type": "string", "enum": board::COLOR_NAMES, "description": "The line's and text's colour." })
}

fn head_schema() -> Value {
    json!({ "type": "string", "enum": board::HEAD_NAMES })
}

/// tool_named
///
/// Args:    name: a tool's
/// Returns: the tool, None for none of applied's
pub fn tool_named(name: &str) -> Option<&'static Tool> {
    TOOLS.iter().find(|tool| tool.name == name)
}

/// tool_list
///
/// Returns: the tools/list answer: each tool's name, title, description, schema and hints
pub fn tool_list() -> Value {
    let tools: Vec<Value> = TOOLS
        .iter()
        .map(|tool| {
            json!({
                "name": tool.name,
                "title": tool.title,
                "description": tool.description,
                "inputSchema": (tool.schema)(),
                "annotations": {
                    "title": tool.title,
                    "readOnlyHint": !tool.writes,
                    "destructiveHint": matches!(tool.name, "edit_whiteboard" | "edit_database" | "write_note"),
                    "idempotentHint": !tool.writes,
                    "openWorldHint": false,
                },
            })
        })
        .collect();

    json!({ "tools": tools })
}

/// initialize_result
///
/// Args:    asked: the protocol revision the client asked for
/// Returns: the initialize answer: the revision (the one asked when applied knows it, its latest
///          otherwise), the tools' capability, applied's name and version, and the guidance
pub fn initialize_result(asked: Option<&str>) -> Value {
    let version = asked
        .filter(|asked| PROTOCOL_VERSIONS.contains(asked))
        .unwrap_or(PROTOCOL_VERSIONS[0]);

    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": {
            "name": "applied",
            "title": "applied",
            "version": env!("CARGO_PKG_VERSION"),
        },
        "instructions": INSTRUCTIONS,
    })
}

/// tool_answer
///
/// Args:    result: a tool's
/// Returns: the tools/call answer: its value as JSON text, or its refusal as an error result
pub fn tool_answer(result: ToolResult) -> Value {
    match result {
        Ok(value) => json!({
            "content": [{ "type": "text", "text": value.to_string() }],
            "isError": false,
        }),
        Err(ToolError(message)) => json!({
            "content": [{ "type": "text", "text": message }],
            "isError": true,
        }),
    }
}

/// Local
///
/// Usage:  what a message needs: an answer given without the app (None for a notification), or
/// the app itself (a tool's call).
pub enum Local {
    Answer(Option<Value>),
    NeedsApp,
}

/// local_answer
///
/// Args:    message: a JSON-RPC message
/// Returns: its answer when one needs no app (initialize, ping, tools/list), none for a
///          notification or a response, or NeedsApp for a call the app must answer
pub fn local_answer(message: &Value) -> Local {
    let id = message.get("id").cloned();
    let method = message.get("method").and_then(Value::as_str);

    let Some(method) = method else {
        // A response to a request of ours: none are made
        return Local::Answer(None);
    };

    let Some(id) = id else {
        // A notification (initialized, cancelled): nothing to answer
        return Local::Answer(None);
    };

    let result = match method {
        "initialize" => initialize_result(
            message
                .pointer("/params/protocolVersion")
                .and_then(Value::as_str),
        ),
        "ping" => json!({}),
        "tools/list" => tool_list(),
        "tools/call" => return Local::NeedsApp,
        _ => {
            return Local::Answer(Some(json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32601, "message": format!("Method not found: {method}") },
            })));
        }
    };

    Local::Answer(Some(
        json!({ "jsonrpc": "2.0", "id": id, "result": result }),
    ))
}

/// handle
///
/// Args:    app: the project's; message: a JSON-RPC message
/// Returns: its answer, None for a notification; a tool's call run as `call` says
pub fn handle(app: &App, message: &Value) -> Option<Value> {
    if message.get("jsonrpc").and_then(Value::as_str) != Some("2.0") {
        return Some(json!({
            "jsonrpc": "2.0",
            "id": message.get("id").cloned().unwrap_or(Value::Null),
            "error": { "code": -32600, "message": "Not a JSON-RPC 2.0 message." },
        }));
    }

    match local_answer(message) {
        Local::Answer(answer) => answer,
        Local::NeedsApp => {
            let id = message.get("id").cloned().unwrap_or(Value::Null);
            let name = message
                .pointer("/params/name")
                .and_then(Value::as_str)
                .unwrap_or("");
            let args = message
                .pointer("/params/arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));

            if tool_named(name).is_none() {
                return Some(json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32602, "message": format!("Unknown tool: {name}") },
                }));
            }

            Some(
                json!({ "jsonrpc": "2.0", "id": id, "result": tool_answer(call(app, name, &args)) }),
            )
        }
    }
}

/// call
///
/// Args:    app; name: a tool's; args: its arguments
/// Returns: what the tool read or did, with the project's name; refused when agents are off, or
///          for a write when they may only read
pub fn call(app: &App, name: &str, args: &Value) -> ToolResult {
    let Some(tool) = tool_named(name) else {
        return Err(ToolError(format!("Unknown tool: {name}")));
    };

    match app.agents.mode() {
        AgentMode::Off => return Err(ToolError(AGENTS_OFF.into())),
        AgentMode::Read if tool.writes => return Err(ToolError(READ_ONLY.into())),
        _ => {}
    }

    let project = app.agents.project().to_owned();
    let mut value = if tool.writes {
        let writer = lock(&app.writer)?;
        let transaction = writer.unchecked_transaction()?;
        let value = run(&transaction, name, args, &project)?;
        transaction.commit()?;

        if matches!(
            name,
            "draw_diagram" | "edit_whiteboard" | "edit_database" | "place_page_card"
        ) {
            app.baker.changed();
        }

        value
    } else {
        let reader = lock(&app.reader)?;
        run(&reader, name, args, &project)?
    };

    if let Some(record) = value.as_object_mut() {
        record.insert("project".into(), json!(project));
    }

    Ok(value)
}

// A tool run on its connection
fn run(connection: &Connection, name: &str, args: &Value, project: &str) -> ToolResult {
    match name {
        "outline" => tools::outline(connection, project),
        "search" => tools::search(connection, args),
        "read_note" => notes::read_note(connection, args),
        "read_whiteboard" => board::read_whiteboard(connection, args),
        "create_section" => tools::create_section_tool(connection, args),
        "create_page" => tools::create_page_tool(connection, args),
        "rename_page" => tools::rename_page(connection, args),
        "move_page" => tools::move_page(connection, args),
        "write_note" => notes::write_note_tool(connection, args),
        "edit_note" => notes::edit_note(connection, args),
        "draw_diagram" => diagram::draw_diagram(connection, args),
        "edit_whiteboard" => board::edit_whiteboard(connection, args),
        "check_page" => database::check_page(connection, args),
        "edit_database" => database::edit_database(connection, args),
        "place_page_card" => board::place_page_card(connection, args),
        _ => Err(ToolError(format!("Unknown tool: {name}"))),
    }
}
