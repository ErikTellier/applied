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

use super::layout_args;
use super::looks;
use super::text_looks::text_looks_schema;
use super::{
    AgentMode, ToolError, ToolResult, board, database, diagram, effects, formulas, page_style,
    pictures, prefab_tools, remarks, tools, variables, visual,
};
use crate::http::App;
use crate::trace::{reading, writing};
use applied_contracts::brick::{FONT_FAMILIES, FONT_WEIGHTS, MAX_NAME_LENGTH, MAX_TEXT_LENGTH};

/// The protocol's revisions applied answers, the latest first.
pub const PROTOCOL_VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// What agents are told when applied is not open.
pub const NOT_OPEN: &str = "applied is not open: ask the person to open it and turn agents on (the menu under the project's name, Agents).";

/// What agents are told when the person has not let them in.
pub const AGENTS_OFF: &str = "Agents are off in applied: ask the person to turn them on (the menu under the project's name, Agents).";

/// What agents are told when they may only read.
pub const READ_ONLY: &str = "applied lets agents read only: ask the person to choose Read and write to let you write (the menu under the project's name, Agents).";

/// The guidance sent at the start (the initialize answer's instructions).
pub const INSTRUCTIONS: &str = "applied is the person's whiteboard notebook, open on their computer: a project of sections, each \
holding pages, which nest. Each page is a whiteboard (bricks, which are boxes, sticky notes, free texts and frames, and arrows \
between them). A frame with a layout arranges what it holds: column, row and grid for lists and tables; tree, layers and radial \
for diagrams, from the arrows between its bricks. Everything you write appears live in the person's window and can be undone by \
them.\n\
Good practice: call outline first to see the project. Search before writing, and update what exists rather than duplicate it. \
Draw structure (architectures, flows, org charts, mind maps, data models) with draw_diagram, one diagram per idea, and let its \
layout place the boxes rather than giving coordinates. Keep box texts short (a few words; a brick holds 5 000 characters); put longer \
explanations in sticky notes or free texts beside the diagram. Prefer edit_whiteboard to redrawing a page whole. Coordinates are a \
page's own, in units (a box is about 120 × 56); a brick is 1 to 32 000 units a side.\n\
A visual proof of concept (a screen, a slide, a card) is drawn with edit_whiteboard as a designer would in Figma: set_page_style \
first (background, colours, text styles), then a frame for the screen and frames with a column or row layout nested in it, each \
brick added into its frame by the frame's key, sized fixed, hug or fill (one that only arranges takes stroke \"none\" and opacity 0), and given a name for what it is (Header, \
Search field, Save button), which the person reads in the layers. color is a brick's text and, \
unless stroke.color says another, its border: a button or an input field with a grey line and a dark text is one box with both. Then \
read_whiteboard to check the boxes it gave.\n\
Variables: call read_variables before drawing, and use what the project has. Before several screens, make a kit first: \
set_variables for the colours (with their dark values), the sizes, gaps, radii and text styles, then draw with them as \
\"$Name\" (\"fill\": \"$Brand/Main\", \"corners\": \"$Radius/Card\"), so that one change of a variable changes every screen.\n\
Formulas: what is calculated (a factory, a circuit, a part, a budget) is written as formulas, not as numbers you worked out: \
on a variables page with set_variables, or in the blocks themselves with \"name\" and \"formula\" or \"value\". Units are part of \
the values (\"180 /min\", \"0.5 s\"), and are divided with per in a formula (\"180 per min\"). Values in a function are separated by ; and numbers have a point: \
\"round(a / b; 2)\", \"sum(a; b; c)\", average, median, count, product, iferror, n!. A times sign may be \
left out (\"1/n A R_h^(2/3)\"). An equation that has no value (\"vec(q) = -K grad(h)\", \"partial\", \"int\", \"lim\") is a formula with \
\"written\": true. formulas gives each one back as it was read: check it, then read the errors answered and \
correct them. A calculation that repeats is written once, in a section named in calculations, then placed with \
\"calculation\" and its \"inputs\".\n\
Prefabs: read list_prefabs first. Before drawing several screens or diagrams that repeat a piece (a button, a card, a \
machine), make a kit: draw each piece once, make_prefab of it, then place copies with \"prefab\": its name in edit_whiteboard \
or draw_diagram, giving each copy its texts, hidden bricks and variant by the names of the original's bricks. Change the \
original to change every copy; read_whiteboard shows a copy as one object with what it changed, and opens it when asked.\n\
Databases: the tables of a system are drawn on a page of kind database, with edit_database, never with boxes nor \
draw_diagram: read_database first when the page exists, and change what is there. Say what each table is for in its \
\"purpose\", and each column whose name does not tell: why it is there, which rule it keeps, in a sentence the person would \
write. Take it from what you have read (the code, its comments, the person); when nothing says it, leave the purpose out and tell the \
person which ones you do not know: never invent one. Mark \"state\": \"planned\" what does not exist yet, and \"remove\" what is to go. \
A table's \"schema\" is a field of its own, never a prefix of its name. A check, a rule and any condition are copied as the \
database has them. What a trigger, a function, a view or a policy guarantees is said in one sentence, its \"purpose\" (\"A session is \
never deleted\"): never give its code. A page holds one database: make \
a page for each, and a group for each domain or schema of it. An id kept from another database is an ordinary column, whose purpose may say what it \
identifies, never a relation. Mark \"enforced\": false only a relation between two tables of the same database whose foreign key was left out on purpose, \
because the code or the person says so: never from the names alone without telling the person that it is a guess.\n\
Remarks: the person pins questions and wishes on what is drawn. When asked to look at them, list_remarks, do what each \
asks, answer_remark in a sentence saying what you did, and leave the settling to the person unless they asked for it.\n\
Before a large change (several screens or pages redrawn, a page replaced whole, many objects deleted), call save_version with a \
name saying what comes next, so the person can go back to the project as it was.";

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
pub const TOOLS: [Tool; 25] = [
    Tool {
        name: "outline",
        title: "Project outline",
        description: "The open project's sections and pages, nested as in applied's lists: each page's id and title, and its kind when it is not a whiteboard. Call it first.",
        writes: false,
        schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
    },
    Tool {
        name: "search",
        title: "Search the project",
        description: "Finds words in the project, case and accents ignored: the pages whose title holds them and the whiteboards' bricks that do, each with its page.",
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
        name: "read_whiteboard",
        title: "Read a whiteboard",
        description: "A whiteboard's bricks (kind, shape, name, text, box, fill, the frame holding it, a frame's layout, and each visual setting that is not its default, named as edit_whiteboard takes it) and the arrows on them, in the page's coordinates, with the page's own style (background, grid, colours, text styles). An arrow's path is the line applied draws for a straight arrow or an elbow with bends (a Layers lane, a route shaped by hand), its points from start to end, with crosses: the ids of the bricks read it passes through (empty when it crosses none); \"auto\" for a computed elbow or a curve, which applied routes itself around the bricks in its way as it draws it. 500 bricks at most per call: page with offset, or read one frame, or a box of the page.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "The whiteboard's page id." },
                    "frame": { "type": "integer", "description": "Read only what this frame holds, at any depth." },
                    "x": { "type": "number" }, "y": { "type": "number" },
                    "width": { "type": "number" }, "height": { "type": "number" },
                    "offset": { "type": "integer", "minimum": 0, "description": "Where to start, from nextOffset." },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 500 },
                    "open": { "type": ["boolean", "array"], "items": { "type": "integer" }, "description": "A prefab's copy is read as one object (copy: its prefab, variant, texts, hidden and other changes), its bricks left out: true opens every copy, or a list opens those copies' frames by id." },
                },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "read_variables",
        title: "Read the variables",
        description: "The project's variables: named colours (each with its dark value, if it has one), numbers and text styles, grouped by \"/\" in their names (\"Brand/Main\"), and how many bricks follow each number or style. Read them before drawing, and use them rather than raw values.",
        writes: false,
        schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
    },
    Tool {
        name: "read_database",
        title: "Read a database page",
        description: "A database page as it stands: its tables with their columns, indexes, rules, triggers, policies, rights, places and what each is for, its enums, its named types, its views, its functions, roles, rights on schemas and extensions, its groups, its relations (\"orders.customer_id\" to \"customers.id\"; between several columns, the two tables and the \"pairs\"), and its marks, what is surely a slip. What has its usual value is left out: a table without a state is in place, a column without empty may not be empty, a relation without enforced is a foreign key. edit_database takes all of it in the same words. Read it before changing it.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "A database page's id (outline gives their kind)." },
                    "tables": { "type": "array", "items": { "type": "string" }, "description": "Only these tables, by name, with their relations, their triggers' functions and the views that read them; all by default." },
                },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "find_value",
        title: "Find a value",
        description: "The values of one line that make another what is wanted: \"gain\" 0.7 by changing \"C\". Gives every value in the range searched, or none, and for a resistance, a capacitance or an inductance the nearest part sold with what it gives. Changes nothing: set_variables writes the one chosen.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "line": { "type": ["string", "integer"], "description": "The formula wanted, by its name (\"Filter.gain\") or its id." },
                    "goal": { "type": ["string", "number"], "description": "What it is to be: 0.7, \"12 V\"; in its own unit when none is given." },
                    "by": { "type": ["string", "integer"], "description": "The value changed, one the formula depends on." },
                    "from": { "type": "number", "description": "The least value tried, in that value's unit: a thousandth of it by default." },
                    "to": { "type": "number", "description": "The most: a thousand times it by default." },
                },
                "required": ["line", "goal", "by"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "calculate",
        title: "Calculate",
        description: "What a formula gives, as a line of a variables page would, without making the line: \"mean(Times)\", \"[k^2, k = 1..10]\", \"0..1 step 0.1\", \"f'(2)\". Names are the project's lines; a list gives its first values and its count, a plot3d the ends of its axes. Changes nothing: set_variables keeps one.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "formula": { "type": "string", "maxLength": 1000 },
                    "page": { "type": "string", "description": "The variables page whose lines are read by their short names; others by their whole names (\"Rotor.Times\")." },
                },
                "required": ["formula"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "list_prefabs",
        title: "List the prefabs",
        description: "The project's prefabs: each one's id, name, group, original frame and page, size, copies' count, and its variants' properties with each variant's values. Read it before placing copies.",
        writes: false,
        schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
    },
    Tool {
        name: "list_remarks",
        title: "List the remarks",
        description: "The remarks still open in the project: what the person, or an agent, pinned on an object or a place of a page, each with its page, what it is on (a brick's id and name, or x and y) and its thread, the oldest text first. The settled ones too with settled.",
        writes: false,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "Only this page's." },
                    "settled": { "type": "boolean", "description": "The settled ones too." },
                },
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "pin_remark",
        title: "Pin a remark",
        description: "A remark on a brick, or on a place of a page, for the person to answer: a question, something that is missing. It changes nothing of what is drawn.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "brick": { "type": "integer", "description": "The brick it is on, which it follows." },
                    "x": { "type": "number", "description": "Without a brick: its place on the page." },
                    "y": { "type": "number" },
                    "text": { "type": "string", "description": "@[page 12] or @[object 34] in it is a link there." },
                    "agent": { "type": "string", "description": "Your name, as the person knows you: it signs the text." },
                },
                "required": ["page", "text"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "answer_remark",
        title: "Answer a remark",
        description: "A text at the end of an open remark's thread. The person sees it at once.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "remark": { "type": "integer" },
                    "text": { "type": "string", "description": "@[page 12] or @[object 34] in it is a link there." },
                    "agent": { "type": "string", "description": "Your name, as the person knows you: it signs the text." },
                },
                "required": ["remark", "text"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "settle_remark",
        title: "Settle a remark",
        description: "Puts a remark away, its thread kept: only when what it asks is done, or the person said so.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": { "remark": { "type": "integer" } },
                "required": ["remark"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "create_section",
        title: "Make a section",
        description: "A new section at the end of the notebook, or a folder inside the section given as parent.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "name": { "type": "string", "maxLength": 100 },
                    "parent": { "type": "integer", "description": "The id of the section to make it in." },
                },
                "required": ["name"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "edit_database",
        title: "Change a database page",
        description: "Changes a database page, which holds one database, in one step the person can undo: tables with their triggers, policies and rights, columns, enums, named types, views, functions, roles, groups and relations, each by its name (\"schema.name\" when two schemas have it). applied sizes and places them, so give no place unless the person asks. Give a whole database in one call. Changes are made in order; a column's \"references\" may name a table added later in the call. A column may not be empty unless it says \"empty\": true. Example: [{\"op\": \"add_table\", \"name\": \"customers\", \"purpose\": \"Who buys, one row per account\", \"columns\": [{\"name\": \"id\", \"type\": \"bigint\", \"key\": true, \"increment\": true}, {\"name\": \"email\", \"type\": \"varchar(120)\", \"unique\": true, \"purpose\": \"Signs in with it\"}]}, {\"op\": \"add_table\", \"name\": \"orders\", \"columns\": [{\"name\": \"id\", \"type\": \"bigint\", \"key\": true}, {\"name\": \"customer_id\", \"references\": \"customers\", \"onDelete\": \"restrict\"}]}]. A relation is many to one unless you say its \"ends\", but one to one when the columns that point hold their values once: a primary key, a unique column, or a unique index over them without a condition, all its columns among them; the answer lists those under \"ends\", to correct with update_relation when it is not so. When something cannot be done nothing is, and all that cannot is told, a field with no use too: what has no field (an owner, a volatility) goes in a purpose. The answer gives the page's marks: put right those that are slips of yours.",
        writes: true,
        schema: edit_database_schema,
    },
    Tool {
        name: "create_page",
        title: "Make a page",
        description: "A new page, at the end of a section (the first one by default) or under another page (after its subpages): a whiteboard, a page of variables (lines of values, formulas and tests, for set_variables), or a database (the tables, columns and relations of one database, for edit_database: a page for each).",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string", "maxLength": 100 },
                    "section": { "type": "integer", "description": "The section's id." },
                    "parent": { "type": "integer", "description": "The page it goes under, as a subpage." },
                    "kind": { "type": "string", "enum": ["whiteboard", "variables", "database"], "description": "A whiteboard by default." },
                },
                "required": [],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "rename_page",
        title: "Rename a page",
        description: "A page's new title (its cards on whiteboards show it).",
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
                    "clip": clip_schema(),
                    "hidden": hidden_schema(),
                    "scroll": super::play_args::play_schema()["scroll"],
                    "nodes": {
                        "type": "array",
                        "maxItems": 500,
                        "items": {
                            "type": "object",
                            "properties": with_visual(json!({
                                "key": { "type": "string", "description": "Names the node for the edges." },
                                "text": words_schema(),
                                "kind": { "type": "string", "enum": ["box", "note", "text", "icon", "picture"], "default": "box" },
                                "shape": shape_schema(),
                                "fill": fill_schema(),
                                "color": color_schema(),
                                "width": { "type": "number" }, "height": { "type": "number" },
                                "x": { "type": "number", "description": "Only with layout none: within the diagram." },
                                "y": { "type": "number" },
                                "prefab": prefab_schema(),
                                "texts": texts_schema(),
                                "variant": variant_schema(),
                                "formula": { "type": "string", "maxLength": 4000, "description": "A block that calculates: \"Circuits * 3\", \"180 per min\", or that draws: \"plot(sin(x), x = 0..10)\", \"plot3d(sin(x) cos(y), x = -pi..pi, y = -pi..pi)\", a surface the person turns (give it 420 by 340 or so), also of places \"plot3d((x, y, z), u = 0..1, v = 0..1)\". Its name is what the others read it by. It shows its name, its formula and its result: give no text." },
                                "value": { "type": ["string", "number"], "description": "A block that shows a value the others read by its name: \"180 /min\". \"\" leaves it for the person to fill." },
                                "unit": { "type": ["string", "null"], "maxLength": 40, "description": "The unit a formula's result is shown in." },
                                "written": { "type": "boolean", "description": "true: the formula is only written, set as maths, with no result nor error: \"vec(q) = -K grad(h)\"." },
                                "calculation": { "type": ["string", "integer"], "description": "A copy of this calculation (its section's title), called by name; its results are read as \"Name.line\"." },
                                "inputs": { "type": "object", "description": "That copy's own inputs, by name: { \"time\": \"0.5 s\" }." },
                            }), &["sizing", "alignSelf", "scroll"]),
                            "required": ["key"],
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
                                "formula": { "type": "string", "maxLength": 4000, "description": "A label that shows a formula's result: \"Cables * 2\"." },
                                "inputs": { "type": "object", "description": "The inputs this arrow has for itself, by name, where a calculation gives it its value: { \"takes\": 3 }." },
                                "dashed": { "type": "boolean" },
                                "width": { "type": "number", "minimum": 0.5, "maximum": 12, "description": "The line's, in units: 1.5 by default." },
                                "style": line_style_schema(),
                                "name": name_schema(),
                                "hidden": hidden_schema(),
                                "textSize": text_size_schema(),
                                "startHead": head_schema(),
                                "endHead": head_schema(),
                                "color": color_schema(),
                            },
                            "required": ["from", "to"],
                        },
                    },
                    "fill": fill_schema(),
                    "stroke": stroke_schema(),
                    "corners": corners_schema(),
                    "shadow": shadow_schema(),
                    "fills": looks::looks_schema(&fill_schema())["fills"],
                    "layerOpacity": looks::looks_schema(&fill_schema())["layerOpacity"],
                    "effects": effects::effects_schema(color_schema()),
                    "x": { "type": "number", "description": "The diagram's top-left corner on the page." },
                    "y": { "type": "number" },
                },
                "required": ["page", "nodes"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "edit_whiteboard",
        title: "Edit a whiteboard",
        description: "Changes to a whiteboard, in one step: add, update or delete bricks (a brick added into a frame with a layout by naming the frame takes its place in it), and add, update or delete arrows. Bricks and arrows are named by id (read_whiteboard) or, when added in the same call, by the key given. A frame with a layout arranges itself again. Every setting of the app's inspector is a field, all optional: an update changes only what it gives. Locked bricks are left alone.",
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
                            "properties": with_visual(json!({
                                "op": { "type": "string", "enum": ["add", "update", "delete", "add_arrow", "update_arrow", "delete_arrow"] },
                                "id": { "type": "integer", "description": "update, delete, update_arrow, delete_arrow: what to change." },
                                "key": { "type": "string", "description": "add, add_arrow: names what is added for later changes of the call." },
                                "kind": { "type": "string", "enum": ["box", "note", "text", "table", "frame", "icon", "picture"], "description": "add: box by default." },
                                "shape": shape_schema(),
                                "text": words_schema(),
                                "x": { "type": "number" }, "y": { "type": "number" },
                                "width": { "type": ["number", "string"], "description": "A brick's; add_arrow, update_arrow: the line's, 0.5 to 12 (1.5 by default). A number variable as \"$Name\" too." },
                                "rows": super::grids::rows_schema(),
                                "columns": super::grids::columns_schema(),
                                "cells": super::grids::cells_schema(),
                                "height": { "type": ["number", "string"] },
                                "fill": fill_schema(),
                                "color": color_schema(),
                                "dashed": { "type": "boolean" },
                                "layout": layout_schema(),
                                "clip": clip_schema(),
                                "frame": { "type": ["integer", "string"], "description": "add, update: the frame it goes in (an id, or the key of a frame added before). In a frame with a layout it takes the last place; in another, x and y say where. Left out, a brick is in the innermost frame holding it wholly." },
                                "position": { "type": "string", "enum": ["auto", "absolute"], "description": "In a frame with a layout: absolute takes the brick out of the layout (a floating bar, a badge on a corner). It keeps its place, x and y counting from the frame's top-left corner, takes no room, and may go past the frame's edge. auto puts it back." },
                                "formula": { "type": "string", "maxLength": 4000, "description": "A block that calculates: \"Circuits * 3\", \"180 per min\", or that draws: \"plot(sin(x), x = 0..10)\", \"plot3d(sin(x) cos(y), x = -pi..pi, y = -pi..pi)\", a surface the person turns (give it 420 by 340 or so), also of places \"plot3d((x, y, z), u = 0..1, v = 0..1)\". Its name is what the others read it by. It shows its name, its formula and its result: give no text." },
                                "value": { "type": ["string", "number"], "description": "A block that shows a value the others read by its name: \"180 /min\". \"\" leaves it for the person to fill." },
                                "unit": { "type": ["string", "null"], "maxLength": 40, "description": "The unit a formula's result is shown in." },
                                "written": { "type": "boolean", "description": "true: the formula is only written, set as maths, with no result nor error: \"vec(q) = -K grad(h)\"." },
                                "calculation": { "type": ["string", "integer"], "description": "add, update: a copy of this calculation (its section's title), called by name; its results are read as \"Name.line\"." },
                                "inputs": { "type": "object", "description": "With a copy: its own inputs, by name, { \"time\": \"0.5 s\" }. On an arrow: those it has for itself." },
                                "from": { "description": "add_arrow: a brick's id, the key of a brick added before, or { x, y }." },
                                "to": { "description": "add_arrow: as from." },
                                "fromSide": { "type": "string", "enum": ["top", "right", "bottom", "left"] },
                                "toSide": { "type": "string", "enum": ["top", "right", "bottom", "left"] },
                                "route": { "type": "string", "enum": ["elbow", "straight", "curved"] },
                                "startHead": head_schema(),
                                "endHead": head_schema(),
                                "reverse": { "type": "boolean", "description": "update_arrow: swap its ends." },
                                "prefab": prefab_schema(),
                                "texts": texts_schema(),
                                "variant": variant_schema(),
                            }), &[]),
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
        name: "make_prefab",
        title: "Make a prefab",
        description: "Makes bricks a prefab: a piece drawn once (a button, a card, a machine) whose copies follow it. One frame becomes the original itself; several bricks are put in a frame first. Its copies are then placed with edit_whiteboard or draw_diagram (\"prefab\": its name), and change when the original changes, keeping what was changed in each.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "ids": { "type": "array", "items": { "type": "integer" }, "minItems": 1, "description": "The bricks, by id: one frame, or several bricks of one frame." },
                    "name": { "type": "string", "maxLength": 80, "description": "Its name, unique in the project: the frame's title by default." },
                    "group": { "type": "string", "maxLength": 80, "description": "Its group in the Insert panel's Prefabs tab." },
                },
                "required": ["page", "ids"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "set_page_style",
        title: "Set a page's style",
        description: "A page's own look: its background, its grid, whether bricks snap to it, the colours its pickers offer and its text styles, which a brick then takes by name (style). Its colours and styles are the project's variables, in a group of the page's title (set_variables changes any of them). Only what is given changes; a list replaces the page's.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer" },
                    "background": { "type": "string", "description": "#RRGGBB, or \"default\"." },
                    "grid": { "type": "string", "enum": page_style::GRID_NAMES },
                    "gridStep": { "type": ["integer", "string"], "description": "In units, 4 to 128, or \"auto\"." },
                    "snap": { "type": "boolean" },
                    "colours": {
                        "type": "array",
                        "maxItems": 24,
                        "items": {
                            "type": "object",
                            "properties": { "name": { "type": "string", "maxLength": 40 }, "color": color_schema() },
                            "required": ["name", "color"],
                            "additionalProperties": false,
                        },
                    },
                    "textStyles": {
                        "type": "array",
                        "maxItems": 12,
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": { "type": "string", "maxLength": 40 },
                                "font": font_schema(),
                                "textSize": text_size_schema(),
                                "lineHeight": line_height_schema(),
                            },
                            "required": ["name", "textSize"],
                            "additionalProperties": false,
                        },
                    },
                },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "set_variables",
        title: "Set variables",
        description: "Makes or changes the variables of one variables page, or deletes them by name. A colour (#RRGGBB, with an optional dark value for pages set to Dark), a number with its unit (\"10 nF\", 12), a formula that calculates one (\"(Vs - Vf) / If\", names of lines of any page), a test that ends in true or false (\"bend < L / 100\"), a list (\"[12.1; 11.8; 12.6] s\", \"1..10\", \"[k^2, k = 1..10]\"), a function (name \"f\", formula \"x -> x^3 - 2x\", then \"f(2)\", \"f'(2)\"), or a text style ({ font, textSize, lineHeight }). \"/\" puts a line in a section: \"Brand/Main\". Give one as \"$Name\" in edit_whiteboard and draw_diagram wherever a colour, a number or a style is taken: what uses it follows each change of it, on every page. Deleting one leaves its last value on what used it. read_variables lists the pages; create_page with kind variables makes one.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "page": { "type": "integer", "description": "The variables page the lines are in, by its id." },
                    "variables": {
                        "type": "array",
                        "maxItems": 200,
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": { "type": "string", "maxLength": 161, "description": "\"Section/Line\", or a line alone. A name the page holds changes that line." },
                                "kind": { "type": "string", "enum": ["colour", "number", "textStyle", "test"], "description": "Read from the value when left out." },
                                "value": { "description": "#RRGGBB[AA], a number, a number with its unit (\"10 nF\"), or { font, textSize, lineHeight }." },
                                "formula": { "type": ["string", "null"], "maxLength": 4000, "description": "Calculates the line: \"Rf * C\". A test ends in true or false: \"Vf < Vs\". null makes it a value again (give value)." },
                                "unit": { "type": ["string", "null"], "maxLength": 40, "description": "The unit a formula's result is shown in: \"ms\"." },
                                "written": { "type": "boolean", "description": "true: the formula is only written, set as maths, with no result nor error: \"vec(q) = -K grad(h)\"." },
                                "tolerance": { "type": ["string", "null"], "maxLength": 40, "description": "What a value may be off by, either way: \"2 %\", \"0.1 mm\". What reads it gives a range, and a test says whether it holds in every case." },
                                "part": { "type": ["string", "null"], "enum": ["input", "step", "result", null], "description": "In a calculation: an input is each copy's own, a result is shown in its block. Read from the line when left out." },
                                "given": { "type": ["string", "null"], "enum": ["arriving", "leaving", null], "description": "In a calculation: the value of each arrow that arrives at its blocks, or leaves them. Its formulas may read leaving and arriving, the totals of those arrows." },
                                "perArrow": { "type": "boolean", "description": "In a calculation: an input each arrow may have a value of its own for." },
                                "note": { "type": ["string", "null"], "maxLength": 200 },
                                "dark": { "type": ["string", "null"], "description": "A colour's value on a Dark page, #RRGGBB[AA]; null for the same." },
                                "rename": { "type": "string", "maxLength": 161 },
                            },
                            "required": ["name"],
                            "additionalProperties": false,
                        },
                    },
                    "calculations": { "type": "array", "items": { "type": "string" }, "description": "The page's sections, by title, that are calculations: written once, then placed as blocks with \"calculation\" in edit_whiteboard and draw_diagram." },
                    "delete": { "type": "array", "items": { "type": "string" } },
                },
                "required": ["page"],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "upload_image",
        title: "Keep a picture",
        description: "A picture (PNG, JPEG, WebP, GIF or SVG, 20 MB at most) kept in the project, from a file of this computer or its bytes. Returns its hash, for image in edit_whiteboard: a picture brick, or a box's fill. Nothing shows until a brick names it.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "The file's whole path on this computer." },
                    "data": { "type": "string", "description": "Instead of path: the file's bytes in base64." },
                    "name": { "type": "string", "maxLength": 200 },
                },
                "required": [],
                "additionalProperties": false,
            })
        },
    },
    Tool {
        name: "place_page_card",
        title: "Place a page card",
        description: "A card of another whiteboard placed on a whiteboard: a window onto that page, which opens it.",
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
    Tool {
        name: "save_version",
        title: "Save a version",
        description: "A version of the whole project as it is now (its pages, pictures and styles), saved under a name the person reads in the project's versions (\"Before the redesign of the screens\"). Save one before a large change. The person alone may go back to a version or delete one.",
        writes: true,
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "name": { "type": "string", "maxLength": 100, "description": "What the version is before, in a few words." },
                },
                "required": ["name"],
                "additionalProperties": false,
            })
        },
    },
];

fn layout_schema() -> Value {
    let spacing = json!({ "type": "number", "minimum": 0, "maximum": 2000 });

    json!({
        "description": "A mode's name (none, column, row, grid, tree, layers, radial), or { mode, direction: down|right (tree, layers), gap, padding (units, 0 to 2000; padding may be { top, right, bottom, left }), align (the children across a column, row or grid), wrap (a row goes to the next line when it is full, a column to the next column; chips, tags, cards), lineGap (between these lines or a grid's rows; the gap by default), justify (where a row's or a column's children are when there is room left: between spreads them, the gap then the least), columns (a grid's: 1 to 100, or each one's width: \"share\" of the room left, \"hug\" its widest child, or units) }. A frame made to wrap or to justify keeps its length (fixed, or fill in a frame that stretches it) unless sizing says otherwise. An update may leave mode out to change the rest alone. Layers by default in draw_diagram.",
        "anyOf": [
            { "type": "string", "enum": board::LAYOUT_NAMES },
            {
                "type": "object",
                "properties": {
                    "mode": { "type": "string", "enum": board::LAYOUT_NAMES },
                    "direction": { "type": "string", "enum": ["down", "right"] },
                    "gap": spacing,
                    "lineGap": spacing,
                    "padding": { "anyOf": [
                        spacing,
                        {
                            "type": "object",
                            "properties": { "top": spacing, "right": spacing, "bottom": spacing, "left": spacing },
                            "additionalProperties": false,
                        },
                    ] },
                    "wrap": { "type": "boolean" },
                    "justify": { "type": "string", "enum": layout_args::JUSTIFY_NAMES },
                    "columns": { "anyOf": [
                        { "type": "integer", "minimum": 1, "maximum": 100 },
                        {
                            "type": "array",
                            "minItems": 1,
                            "maxItems": 100,
                            "items": { "anyOf": [
                                { "type": "string", "enum": ["share", "hug"] },
                                { "type": "number", "minimum": 1, "maximum": 32000 },
                            ] },
                        },
                    ] },
                    "align": { "type": "string", "enum": layout_args::CHILDREN_NAMES },
                },
            },
        ],
    })
}

fn shape_schema() -> Value {
    json!({ "type": "string", "enum": board::BOX_SHAPES, "description": "A box's shape: rectangle by default." })
}

// A colour: one of the theme's by name, or any by its hex, which the board then holds
// (docs/specs/free-values.md)
fn fill_schema() -> Value {
    json!({
        "anyOf": [
            { "type": "string", "enum": board::FILL_NAMES },
            { "type": "string", "pattern": HEX_PATTERN },
        ],
        "description": "The fill: a name, or any colour as #RRGGBB or #RRGGBBAA (AA its opacity).",
    })
}

fn color_schema() -> Value {
    json!({
        "anyOf": [
            { "type": "string", "enum": board::COLOR_NAMES },
            { "type": "string", "pattern": HEX_PATTERN },
            { "type": "string", "pattern": "^\\$.+" },
        ],
        "description": "A colour: a name, any as #RRGGBB or #RRGGBBAA, or a colour variable as \"$Name\", which it then follows. A brick's color is its text's, and its border's until stroke.color gives that one its own.",
    })
}

// A brick's fields with the inspector's values after them (docs/specs/mcp-visual-settings.md), but
// those of `without`
fn with_visual(mut fields: Value, without: &[&str]) -> Value {
    let visual = json!({
        "name": name_schema(),
        "hidden": hidden_schema(),
        "textSize": text_size_schema(),
        "font": font_schema(),
        "lineHeight": line_height_schema(),
        "align": { "type": "string", "enum": visual::ALIGN_NAMES, "description": "The text's." },
        "style": { "type": "string", "description": "A text style of the page, by name (set_page_style); for an arrow, its line: solid, dashed or dotted." },
        "corners": corners_schema(),
        "slant": { "type": "number", "minimum": -40, "maximum": 40, "description": "A rectangle's, in percent of its height." },
        "points": { "type": "number", "minimum": 0, "maximum": 50, "description": "A rectangle's pointed ends, in percent of its height." },
        "opacity": { "type": "number", "minimum": 0, "maximum": 100, "description": "The fill's, in percent." },
        "stroke": stroke_schema(),
        "shadow": shadow_schema(),
        "effects": effects::effects_schema(color_schema()),
        "angle": { "type": "number", "minimum": -360, "maximum": 360, "description": "Degrees, clockwise." },
        "image": { "type": "string", "description": "A picture's hash (upload_image): a picture brick's, or a box's fill. \"none\" removes a fill's." },
        "imageFit": { "type": "string", "enum": visual::IMAGE_FIT_NAMES },
        "icon": { "type": "string", "description": "kind icon: a Lucide name (\"database\"), or one of a pack: \"aws/lambda\", \"azure/...\", \"gcp/...\", \"k8s/pod\", \"logo/...\"." },
        "sizing": {
            "type": "object",
            "properties": {
                "width": { "type": "string", "enum": visual::SIZING_NAMES },
                "height": { "type": "string", "enum": visual::SIZING_NAMES },
            },
            "additionalProperties": false,
            "description": "For a frame with a layout or a brick in one: fixed, hug its content, or fill its frame.",
        },
        "minWidth": side_schema("The least width of a frame with a layout or of a brick in one (a column that fills but never under 200), 0 for none."),
        "maxWidth": side_schema("The largest, 0 for none: past it a frame's children go on past its edge, and one that wraps goes to the next line."),
        "minHeight": side_schema("As minWidth."),
        "maxHeight": side_schema("As maxWidth."),
        "alignSelf": { "type": "string", "enum": layout_args::ALIGN_SELF_NAMES, "description": "A brick's in a column, row or grid: where it lies across its frame, apart from the others; auto as the frame says." },
        "columnSpan": { "type": "integer", "minimum": 1, "maximum": 100, "description": "In a grid: how many columns it takes." },
        "rowSpan": { "type": "integer", "minimum": 1, "maximum": 100, "description": "In a grid: how many rows it takes." },
    });

    if let (Some(fields), Value::Object(visual)) = (fields.as_object_mut(), visual) {
        fields.extend(
            visual
                .into_iter()
                .chain(looks::looks_schema(&fill_schema()))
                .filter(|(name, _)| !without.contains(&name.as_str())),
        );

        if let Value::Object(looks) = text_looks_schema() {
            fields.extend(looks);
        }

        if let Value::Object(play) = super::play_args::play_schema() {
            fields.extend(
                play.into_iter()
                    .filter(|(name, _)| !without.contains(&name.as_str())),
            );
        }
    }

    fields
}

// A least or a largest side
fn side_schema(description: &str) -> Value {
    json!({ "type": "number", "minimum": 0, "maximum": 32000, "description": description })
}

fn clip_schema() -> Value {
    json!({ "type": "boolean", "description": "A frame's: true shows what it holds, at any depth, within its outline alone, rounded corners included (a screen, a card, a map). Off by default. read_whiteboard says clipped: true of a brick with a part hidden." })
}

// What a brick's text takes beside its words (docs/specs/one-simple-app.md, items 23 to 25)
fn words_schema() -> Value {
    json!({ "type": "string", "maxLength": MAX_TEXT_LENGTH, "description": "Lines of words. A line starting with \"- [ ] \" is a checkbox, \"- [x] \" a ticked one. A link is written \"@[page 12: The plan]\", \"@[object 34: Judge]\", \"@[value 5: Mass]\" (the id counts: the words are what it is called now, rewritten when that changes), \"[the shop](https://...)\" or a web address. read_whiteboard gives them back so; with one of them, \"- \" is a bullet and \"# \" a title." })
}

fn name_schema() -> Value {
    json!({ "type": "string", "maxLength": MAX_NAME_LENGTH, "description": "What the person reads in the layers: \"Header\", \"Sign-in button\". \"\" takes it away, the text then names it. A frame's is its title (text)." })
}

fn hidden_schema() -> Value {
    json!({ "type": ["boolean", "object", "array"], "description": "true: drawn nowhere, with all a frame holds and the arrows on it, its place in a layout given up until it is shown again. For a prefab's copy: its bricks to hide, by name, as a list or { name: true }." })
}

fn prefab_schema() -> Value {
    json!({ "type": ["string", "integer"], "description": "add, a node: a copy of this prefab (list_prefabs), by name or id, placed as a brick is; only x, y, frame, position, key, name, texts, hidden and variant apply to it." })
}

fn texts_schema() -> Value {
    json!({ "type": "object", "additionalProperties": { "type": "string" }, "description": "With prefab: the copy's texts, by the name of the original's brick (its name, or its text)." })
}

fn variant_schema() -> Value {
    json!({ "type": "object", "additionalProperties": { "type": "string" }, "description": "With prefab: its variant, { property: value }, as list_prefabs names them." })
}

fn text_size_schema() -> Value {
    json!({ "type": ["number", "string"], "description": "In units, 8 to 512: 14 by default; past 128, rounded to 4. Or a number variable, \"$Name\"." })
}

fn line_height_schema() -> Value {
    json!({
        "type": ["number", "string"],
        "description": "In percent of the size, 100 to 200, or \"auto\".",
    })
}

fn font_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "family": { "type": "string", "enum": FONT_FAMILIES },
            "weight": { "type": "integer", "enum": FONT_WEIGHTS },
        },
        "additionalProperties": false,
    })
}

fn corners_schema() -> Value {
    json!({
        "type": ["number", "string", "array"],
        "items": { "type": "number", "minimum": 0, "maximum": 2000 },
        "description": "A rectangle's or a frame's radius: 0 to 64 units, \"pill\", or four radii one by one: top left, top right, bottom right, bottom left (a sheet: [24, 24, 0, 0]).",
    })
}

fn line_style_schema() -> Value {
    json!({ "type": "string", "enum": visual::LINE_STYLES })
}

fn stroke_schema() -> Value {
    json!({
        "type": ["object", "string"],
        "properties": {
            "color": color_schema(),
            "width": { "type": "number", "minimum": 0, "maximum": 12 },
            "style": line_style_schema(),
            "sides": {
                "type": ["array", "string"],
                "items": { "type": "string", "enum": looks::SIDE_NAMES },
                "description": "A rectangle's or a frame's: the sides drawn ([\"bottom\"] under a header), or \"all\".",
            },
        },
        "additionalProperties": false,
        "description": "The border, or an arrow's line; \"none\" removes a border. Its color is a border's alone, the text keeping the brick's; an arrow, a picture and a page card have one colour for all.",
    })
}

fn shadow_schema() -> Value {
    json!({
        "type": ["object", "string"],
        "properties": {
            "x": { "type": "number", "minimum": -64, "maximum": 63 },
            "y": { "type": "number", "minimum": -64, "maximum": 63 },
            "blur": { "type": "number", "minimum": 0, "maximum": 64 },
            "color": color_schema(),
        },
        "additionalProperties": false,
        "description": "\"small\", \"medium\", \"large\", \"none\", or its values in units.",
    })
}

const HEX_PATTERN: &str = "^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$";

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
                    "destructiveHint": matches!(tool.name, "edit_whiteboard"),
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

// The arguments of edit_database: a change is one object whose fields its `op` says
fn edit_database_schema() -> Value {
    let state = json!({ "type": "string", "enum": ["inPlace", "planned", "remove"], "description": "inPlace by default; planned: does not exist yet; remove: is to go." });
    let purpose = json!({ "type": "string", "maxLength": 5000, "description": "What it is for, in a sentence. Left out when you do not know: never invented." });
    // What a trigger, a policy, a right says beside its own fields, in few words: each is a list in a list
    let guarantee = json!({ "type": "string", "description": "What it guarantees, in a sentence. Never its code." });
    let stands = json!({ "type": "string", "enum": ["inPlace", "planned", "remove"] });
    let names = |description: &str| json!({ "type": "array", "items": { "type": "string" }, "description": description });
    let on_delete = json!({ "type": "string", "enum": ["", "restrict", "cascade", "setNull", "setDefault"], "description": "What the deletion of the row pointed at does." });
    let column = json!({
        "name": { "type": "string", "maxLength": 200 },
        "type": { "type": "string", "description": "A SQL type, with its length or precision if it has one (\"varchar(80)\", \"numeric(12,2)\"), an enum's or a named type's name (\"schema.name\" when two schemas have it), or any other word. update_type, delete_type: the named type changed." },
        "size": { "type": "string", "description": "Its length or precision, when not given in type." },
        "key": { "type": "boolean", "description": "Of the primary key." },
        "empty": { "type": "boolean", "description": "May be empty (null). False by default; a view's, said only when you know." },
        "unique": { "type": "boolean" },
        "increment": { "type": "boolean", "description": "Counts by itself." },
        "default": { "type": "string" },
        "check": { "type": "string", "description": "What the column alone keeps, as written. A check whose name matters goes in the table's \"rules\", with its name." },
        "purpose": purpose.clone(),
        "state": state,
        "references": { "type": "string", "description": "The table it points at, or its column: \"customers\" (its primary key), \"customers.id\". It takes that column's type when it has none." },
        "referencesPurpose": { "type": "string", "maxLength": 5000, "description": "With references: what the relation itself is for, when it says more than the column's purpose. With relate and update_relation, that is \"purpose\"." },
        "referencesName": { "type": "string", "maxLength": 200, "description": "With references: the foreign key's name." },
        "onDelete": on_delete,
        "ends": { "type": "string", "enum": ["many to one", "one to one", "one to many", "many to many"], "description": "With references, or a relation's: from the column that points. Left out, many to one, or one to one when the columns that point hold their values once; the answer then tells it." },
        "enforced": { "type": "boolean", "description": "With references, or a relation's. false: the foreign key between these two tables of the database was left out on purpose, and nothing guarantees it; it then has no onDelete. An id of another database is no relation: an ordinary column, whose purpose says what it identifies. True by default. Never false on a guess without telling the person." },
    });
    let mut change = json!({
        "op": { "type": "string", "enum": [
            "add_table", "update_table", "delete_table", "add_column", "update_column", "delete_column",
            "add_enum", "update_enum", "delete_enum", "add_type", "update_type", "delete_type", "add_group", "update_group", "delete_group",
            "relate", "update_relation", "unrelate", "arrange",
            "add_view", "update_view", "delete_view", "add_function", "update_function", "delete_function",
            "add_role", "update_role", "delete_role", "set_schema", "set_extensions",
        ], "description": "arrange, alone or with the others: places all the tables again by their relations, each group's together. After a database drawn in several calls, or when the person asks; it undoes the places they gave, so never without a reason." },
        "table": { "type": ["string", "integer"], "description": "The table changed, or whose column is: its name, or its id when two have the same." },
        "column": { "type": "string", "description": "update_column, delete_column: the column's name; \"name\" is its new one." },
        "after": { "type": "string", "description": "add_column, update_column: the column it goes after, \"\" for the first place." },
        "columns": { "type": "array", "description": "add_table: its columns, in order. A view: all its own (name, type, size, empty, purpose, state), only when they are not simply its table's; of several tables, spell out what \"t.*\" gives.", "items": {
            "type": "object", "properties": column.clone(), "required": ["name"], "additionalProperties": false,
        } },
        "indexes": { "type": "array", "description": "add_table, update_table: all its indexes, replacing those it has.", "items": {
            "type": "object",
            "properties": {
                "name": { "type": "string" },
                "unique": { "type": "boolean" },
                "constraint": { "type": "boolean", "description": "It is a UNIQUE constraint, not an index alone." },
                "columns": { "type": "array", "description": "In its order, each a name, or { \"name\": \"created_at\", \"descending\": true }.", "items": {
                    "type": ["string", "object"],
                    "properties": { "name": { "type": "string" }, "descending": { "type": "boolean" } },
                    "required": ["name"],
                    "additionalProperties": false,
                } },
                "condition": { "type": "string", "maxLength": 1000, "description": "Which rows it holds, when not all, as written: \"revoked_at is null\"." },
                "purpose": purpose.clone(),
            },
            "required": ["columns"],
            "additionalProperties": false,
        } },
        "rules": { "type": "array", "description": "add_table, update_table: all the rules over the whole table, replacing those it has: a CHECK of several columns, a CHECK of one column whose name is to be kept (the column's own check has none), an EXCLUDE.", "items": {
            "type": "object",
            "properties": {
                "name": { "type": "string", "description": "Left out when it has none." },
                "check": { "type": "string", "maxLength": 1000, "description": "What every row keeps, as written: \"ends_at > starts_at\"; an EXCLUDE whole: \"EXCLUDE USING gist (room WITH =, during WITH &&)\"." },
                "purpose": purpose.clone(),
            },
            "required": ["check"],
            "additionalProperties": false,
        } },
        "keyOrder": names("A table's: the columns of its primary key in the key's order, when that is not theirs in the table."),
        "triggers": { "type": "array", "description": "A table's or a view's: all its triggers, replacing those it has. One without a purpose is a mark.", "items": {
            "type": "object",
            "properties": {
                "name": { "type": "string" },
                "when": { "type": "string", "enum": ["before", "after", "instead of"] },
                "on": names("insert, update, delete, truncate; \"update(email, name)\" for these columns only."),
                "statement": { "type": "boolean", "description": "Once a statement, not for each row." },
                "condition": { "type": "string", "maxLength": 1000, "description": "Its WHEN, as written." },
                "function": { "type": "string", "description": "The function it calls, by name." },
                "purpose": guarantee.clone(),
                "state": stands.clone(),
            },
            "required": ["name", "when", "on"],
            "additionalProperties": false,
        } },
        "filtered": { "type": "boolean", "description": "A table's: its rows are filtered by role (row level security)." },
        "forced": { "type": "boolean", "description": "And for its owner too." },
        "policies": { "type": "array", "description": "add_table, update_table: all its policies, replacing those it has.", "items": {
            "type": "object",
            "properties": {
                "name": { "type": "string" },
                "roles": names("Left out for everyone."),
                "actions": names("select, insert, update, delete; left out for all."),
                "restrictive": { "type": "boolean" },
                "using": { "type": "string", "maxLength": 1000, "description": "As written, like check." },
                "check": { "type": "string", "maxLength": 1000 },
                "purpose": guarantee,
                "state": stands,
            },
            "required": ["name"],
            "additionalProperties": false,
        } },
        "rights": { "type": "array", "description": "Of a table, a view, a function, or set_schema: all the rights on it, a line a role, replacing those it has.", "items": {
            "type": "object",
            "properties": {
                "role": { "type": "string", "description": "\"public\" for everyone." },
                "can": names("select, insert, update, delete, truncate, references, trigger, \"update(email, name)\" for these columns only; execute on a function; usage, create on a schema; all."),
                "revoked": names("What was taken from it on purpose, on the whole: beside it, can may still give some columns."),
                "purpose": { "type": "string" },
            },
            "required": ["role"],
            "additionalProperties": false,
        } },
        "view": { "type": "string", "description": "update_view, delete_view: its name." },
        "reads": names("A view's: the tables and the views it reads."),
        "condition": { "type": "string", "maxLength": 1000, "description": "A view's: which rows it keeps, as written." },
        "caller": { "type": "boolean", "description": "A view's: it reads with the rights of who asks (security_invoker)." },
        "function": { "type": "string", "description": "update_function, delete_function: its name, \"name(tenant uuid)\" when several have it." },
        "takes": { "type": "string", "maxLength": 1000, "description": "A function's arguments: \"tenant uuid, since date\"." },
        "gives": { "type": "string", "maxLength": 1000, "description": "What it returns: \"bigint\", \"table(id uuid)\"; left out for a trigger's." },
        "definer": { "type": "boolean", "description": "A function's: it runs with its owner's rights (security definer)." },
        "role": { "type": "string", "description": "update_role, delete_role: its name. Renamed, what names it follows." },
        "extensions": names("set_extensions: all of them."),
        "name": { "type": "string", "maxLength": 200, "description": "Of what is added, or its new name; relate, update_relation: the foreign key's." },
        "schema": { "type": "string", "maxLength": 200, "description": "The schema of a table, an enum, a named type, a view or a function, \"\" for none; set_schema: the one the rights are on." },
        "base": { "type": "string", "description": "add_type, update_type: the type a named type is made of, with its length: \"varchar(120)\". Its rule is its check." },
        "color": { "type": "string", "description": "A table's or a type's header, or a group's tint: ink, grey, blue, green, amber, orange, red, violet, or a hex. Left out, a group takes a tint the others do not have, and what is added in a group takes its group's." },
        "group": { "type": "string", "description": "What adds or updates a table, a view, an enum or a named type: the group it is in, a domain or a schema of the database, \"\" for none; the group is there already or added before in the call. update_group, delete_group: the group." },
        "tables": { "type": "array", "items": { "type": "string" }, "description": "add_group, update_group: the tables it holds, all of them." },
        "types": names("add_group, update_group: the enums and the named types it holds, all of them."),
        "views": names("The same, its views."),
        "enum": { "type": "string", "description": "update_enum, delete_enum: its name. Renamed, the columns of its type follow." },
        "values": { "type": "array", "description": "add_enum, update_enum: all its values, each a name or { name, purpose }.", "items": {} },
        "from": { "type": "string", "description": "relate: the column that points, \"orders.customer_id\"; a table alone gets the column made (\"customer_id\"). update_relation, unrelate: the same." },
        "to": { "type": "string", "description": "The column pointed at, \"customers.id\", or a table for its primary key. update_relation and unrelate need it too." },
        "pairs": { "type": "array", "description": "relate, when the key pointed at is of several columns, from and to then the tables alone: each column that points with the one it points at, [[\"tenant_id\", \"tenant_id\"], [\"role_id\", \"id\"]]. The line is drawn at the last pair: put the most telling one there. update_relation: all its pairs, replacing those it has.", "items": { "type": "array", "items": { "type": "string" }, "minItems": 2, "maxItems": 2 } },
        "x": { "type": "number", "description": "Its place on the page, only when the person asks for one." },
        "y": { "type": "number" },
    });

    if let (Some(change), Some(column)) = (change.as_object_mut(), column.as_object()) {
        for (name, schema) in column {
            change.entry(name.clone()).or_insert_with(|| schema.clone());
        }
    }

    json!({
        "type": "object",
        "properties": {
            "page": { "type": "integer", "description": "A database page's id: make one with create_page, kind database." },
            "changes": { "type": "array", "minItems": 1, "maxItems": database::MAX_OPERATIONS, "items": {
                "type": "object", "properties": change, "required": ["op"], "additionalProperties": false,
            } },
        },
        "required": ["page", "changes"],
        "additionalProperties": false,
    })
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
    let mut value = if name == "upload_image" {
        // Decoded before the writer is taken, and kept in a transaction of its own
        pictures::upload_image(app, args)?
    } else if name == "save_version" {
        // A copy of the project's file, made without the writer (docs/specs/variables-and-prefabs.md,
        // item 42); no tool goes back to a version nor deletes one
        let name = super::required_text(args, "name")?;
        crate::versions::save(app, &name, crate::versions::SavedBy::Agent)
            .map(|version| json!({ "version": version }))
            .map_err(|error| match error.downcast::<crate::versions::Refused>() {
                Ok(refused) => ToolError(refused.message),
                Err(error) => ToolError::from(error),
            })?
    } else if tool.writes {
        let writer = writing(&app.writer)?;
        let transaction = writer.unchecked_transaction()?;
        let value = run(&transaction, name, args, &project)?;
        transaction.commit()?;

        if matches!(
            name,
            "draw_diagram"
                | "edit_whiteboard"
                | "edit_database"
                | "place_page_card"
                | "set_variables"
                | "make_prefab"
        ) {
            app.baker.changed();
        }

        if matches!(name, "set_page_style" | "set_variables") {
            // No chunk shows a page's background, but its thumbnail does
            app.baker.page_painted();
        }

        value
    } else {
        let reader = reading(&app.reader)?;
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
        "read_whiteboard" => {
            formulas::told_of_lines(connection, board::read_whiteboard(connection, args)?)
        }
        "create_section" => tools::create_section_tool(connection, args),
        "create_page" => tools::create_page_tool(connection, args),
        "rename_page" => tools::rename_page(connection, args),
        "move_page" => tools::move_page(connection, args),
        "read_variables" => variables::read_variables_tool(connection),
        "set_variables" => variables::set_variables_tool(connection, args),
        // A "$Name" of a number or a style written and linked (docs/specs/variables-and-prefabs.md)
        // and what calculates, set once they are drawn (docs/specs/formulas.md)
        "draw_diagram" => formulas::with_formulas(connection, name, args, |connection, args| {
            variables::with_variables(connection, name, args, diagram::draw_diagram)
        }),
        "edit_whiteboard" => formulas::with_formulas(connection, name, args, |connection, args| {
            variables::with_variables(connection, name, args, board::edit_whiteboard)
        }),
        "read_database" => database::read_database_tool(connection, args),
        "edit_database" => database::edit_database_tool(connection, args),
        "find_value" => formulas::find_value_tool(connection, args),
        "calculate" => formulas::calculate_tool(connection, args),
        "place_page_card" => board::place_page_card(connection, args),
        "set_page_style" => page_style::set_page_style(connection, args),
        "make_prefab" => prefab_tools::make_prefab_tool(connection, args),
        "list_prefabs" => prefab_tools::list_prefabs_tool(connection),
        "list_remarks" => remarks::list_remarks_tool(connection, args),
        "pin_remark" => remarks::pin_remark_tool(connection, args),
        "answer_remark" => remarks::answer_remark_tool(connection, args),
        "settle_remark" => remarks::settle_remark_tool(connection, args),
        _ => Err(ToolError(format!("Unknown tool: {name}"))),
    }
}
