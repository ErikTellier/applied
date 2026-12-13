# Database editor: tables, columns, relations, enums and groups as objects of their own

## Status

Approved, 2026-12-13. Built in parallel parts (see Built in parallel). It replaces the Database part of
`diagram-pages.md` (items 10 to 19) and the data side of `database-tables.md`: a table is no
longer a frame holding a brick per row, nor a column a line of text.

## Depends on

- `diagram-pages.md`: a page locked to a type (Database), its dialect, its problems, its ribbon
  and `edit_database` for agents. Its foundation stays; its Database items are replaced here.
- `database-tables.md` (built, on `dev`): the look of the blocks (card, header, badges, pills,
  timestamps) and of the relations (pills `1` / `N`, rounded elbows, sides that face, lanes). That
  drawing is kept and fed from the objects below.
- `arrows.md`, `free-anchors.md`: a relation is an arrow; its ends are anchored to a table and a
  column.
- `undo-redo.md`, `copy-paste.md`, `selection.md`: every edit below is one change of the board,
  undone and copied as any other.

## Objective

A Database page is a **database diagram editor**, the one built in workbench (`apps/front/src/
dbml`), made part of applied: tables, columns, relations, enums and groups are the things the
user handles, never the bricks that draw them.

- **A table is one object.** It is selected, dragged, copied and deleted whole; nothing pulls it
  apart. Its columns are its data, shown as its rows.
- **A column is edited through fields**, not typed as a line: its name, its type picked from the
  dialect's types and the page's enums, its modifiers as switches (primary key, not null, unique,
  auto-increment), its default, check and note.
- **Making a schema is fast with the keyboard**: T places a table and its name is being written;
  Enter adds a column, its name being written; Tab goes to its type, picked from a list as it is
  typed; Enter adds the next column.

What was built as frames holding rows (roles `table name`, `column`, `enum value`, a column's text
line, Enter adding a row brick, the rows' colours) is removed. Nothing has been released with it:
the old Database pages are not converted.

## Use cases

1. Someone places a table (T, then a click), writes `customers`, Enter: the table has its `id
uuid` primary key and a new column is being named; `email`, Tab, `te` → `text`, Enter; Not null
   and Unique are set from the side panel (or N and U). Three columns later the table is done
   without touching the mouse.
2. Someone drags `orders` by any point of it: the whole table moves, its relations follow their
   columns.
3. Someone drags from the right edge of `orders.customer_id` to `customers`: a relation many to
   one is made to `customers.id`; `customer_id`'s type, not set yet, becomes `uuid`.
4. Someone double-clicks a column: it opens in the side panel, its name selected; they
   change the type to `numeric`, set precision 10 and scale 2, add a check `price > 0`.
5. Someone selects a relation and sets it one to one, then On delete: cascade.
6. Someone makes an enum `order_status` with four values, then picks it as the type of
   `orders.status`; the type is drawn in the enum's colour.
7. Someone selects three tables and makes a group `Billing`; dragging the group moves them;
   dragging one table out leaves it.
8. An agent builds a schema with `edit_database`; it is the same objects, edited the same way.

## Key functionality

### The objects

1. **A table** has a name (unique on the page), a colour, an icon, a note, and its columns in
   order. It is drawn as one block (`database-tables.md` items 1–4, 6): its header (icon, name),
   its rows. Its **size follows its content**: its height from its columns, its width from its
   widest row (280 at least); it is never resized by hand.
2. **A column** has a name (unique in its table), a type (a dialect type with its parameters,
   `varchar(80)`, `numeric(10,2)`, an array `text[]`, or an enum of the page), and its modifiers:
   primary key, not null (always on for a key), unique, auto-increment (none, identity or serial;
   integer types only), a default value (none when auto-incremented), a check, a note. A primary
   key may span several columns (each marked key; drawn with the key badge each).
3. **A relation** joins a column of a table (the foreign key, its "many" side) to a column of
   another or the same table (usually its key). It has a cardinality (many to one, one to one,
   one to many, many to many, as workbench's `1:1`, `1:N`, `N:1`, `N:N`), On delete and On update
   actions (no action, cascade, restrict, set null, set default), and a constraint name (empty:
   automatic). It is drawn as `database-tables.md` items 9–10 draw it; its ends follow their
   columns when the columns move, are reordered or the table moves.
4. **An enum** has a name (unique among the page's enums and tables), a colour, and its values in
   order, each with a note. It is drawn as a small block (header with the enum icon, a row per
   value). A column typed with it shows the type in its colour.
5. **A group** has a name and a colour, and holds tables: drawn as the tinted area with its tab
   (`database-tables.md` item 8), around its tables with a margin of 24, following them. A table
   belongs to one group at most.
6. **Notes** stay the board's sticky notes, texts and drawings: annotations, outside the schema.

### Selecting and moving

7. A click anywhere on a table **selects the table**; a drag from anywhere on it moves it whole,
   snapping as bricks do. Shift or a marquee adds tables, enums, groups and relations to the
   selection, as on a whiteboard.
8. With a table selected, a click on one of its rows **selects that column** (the row tinted in
   the accent); Shift+click adds the next ones of the same table. Escape goes back to the table.
9. Deleting a table deletes its relations; deleting a column deletes the relations of that
   column; deleting an enum leaves the columns of its type typed `text` and marked as a problem;
   ungrouping a group leaves its tables where they are.
10. Copy, cut, paste and duplicate (Ctrl+D) take tables with their columns, and the relations
    between the tables taken; a pasted table whose name is taken gets `_2`.

### Editing

11. **The table's name** is edited in place in its header: by a double click on it, F2 or Enter
    on a selected table, or by typing a letter on a selected table (the name replaced by it).
    Enter keeps it and opens the first column's name if the table has none other than `id`, or
    goes back to the table; Escape cancels. A name taken is refused with "A table named <name>
    exists" under the field.
12. **The side panel** is docked at the board's right, 320 wide, the diagram's own place for
    editing: it never covers the diagram, and the view keeps its zoom when it opens. It shows what
    is selected, and its second tab lists the page's **Problems** (the problems' panel moves into
    it). It opens when a table, an enum, a group or a relation is selected (and stays open, unless
    closed with its × or Ctrl+.); it shows "Select a table, a relation, an enum or a group" when
    nothing is.
    - **A table selected**: its **name** (a field), its **colour** (the palette's swatches), its
      **icon** (a grid of the database icons), its **group** (a list: none, the page's groups, New
      group…), its **note**; then its **Columns**, a list of rows (badge, name, type, flags), each
      dragged by its handle to reorder, "+ Add column" at the end. A click on a column in the list
      (or on its row in the diagram) **opens it in place** in the list, the others staying folded.
    - **A column open** shows its fields, each saved as it is changed (one undo step per field):
      - **Name**, selected when it opens;
      - **Type**: a combobox of the dialect's types and the page's enums, filtered as it is
        typed, ↑ ↓ and Enter to pick; any text is accepted (a type outside the dialect is a
        warning); under it, the type's **parameters** when it takes some (Length for `varchar` and
        `char`, Precision and Scale for `numeric` and `decimal`), and the enum's values when it is
        an enum;
      - **Array** (a switch, for the dialects that have arrays: PostgreSQL);
      - **Primary key**, **Not null** (on and disabled for a key), **Unique** (switches);
      - **Auto-increment**: None, Identity, Serial (enabled for integer types only, "Integer
        types only" otherwise);
      - **Default** (disabled while auto-incremented), **Check**, **Note** (fields);
      - **Delete column**.
        Enter in the last field, or Escape, folds it; the column stays selected.
    - **A relation selected**: its two ends (`orders.customer_id` → `customers.id`, each a
      picker of the table's columns), its **cardinality** (1:1, 1:N, N:1, N:N), Swap direction,
      **On delete** and **On update**, its **constraint name**, Delete.
    - **An enum selected**: its name, colour, values (a field each, Enter adds the next, Backspace
      on an empty one removes it, dragged to reorder, a note each), the columns typed with it,
      Delete.
    - **A group selected**: its name, colour, its tables (a list, each removable), Ungroup.
    - **Several selected**: their count and what they share (colour, Delete).
13. **Keys on a selected table or column** (fields aside):
    - Enter: a new column after the selected one (or at the end), named `column_<n>`, open in the
      side panel with its name selected; Tab from its name goes to its type;
    - Delete or Backspace: deletes what is selected;
    - Alt+↑ / Alt+↓: moves the selected columns up or down;
    - K, N, U: primary key, not null, unique on the selected columns;
    - Tab (a table selected, focus on the board): a new table to its right, its name being
      written;
    - arrows: select the table in that direction (as workbench).
      The board's own keys (T, Ctrl+Z, Ctrl+C…) work as everywhere.
14. **Adding a column with the mouse**: a "+" at the bottom of a selected or hovered table adds
    one at the end, open in the side panel. **Reordering**: a column is dragged by its row, up or down
    within its table (a line shows where it goes); dragged out of the table it does nothing.
15. **An enum** is made from Home's Enum tool (E): a click places `enum_<n>` with one value
    `value_1`, its name being written in the side panel; its values are edited there (item 12).
16. **A group** is made from the Group command (G) around the tables selected, its name being
    written; its name is edited in its tab (double click). A table dragged onto a group joins it,
    dragged out leaves it.
17. **Relations** are made by dragging from a column's side (a handle of 10 on each side of a
    hovered row) to a column of another table, or onto a table (then to its primary key). A
    relation is refused onto the same column, and its two columns' types are compared: when the
    foreign key has no type yet it takes the key's, else a difference is a problem. The Relation
    tool (R) does the same by two clicks. A selected relation's ends can be dragged to another
    column.

### The ribbon (icons only, names and keys in tooltips)

18. **Home**: Select (V), Hand (H) · Table (T), Relation (R), Enum (E), Group (G) · Note, Text,
    Pencil, Icon library, Image · Arrange every table (Shift+A) · the dialect (Generic, PG,
    MySQL, SQLite) · Problems (its count), at the right.
19. **The selection's tab**, by what is selected:
    - **Table**: Add column (Enter), Name (F2), Colour (the palette), Icon (the database icons:
      table, user, cart, box, tag, pin, shield, link, card, chart, list), Note, Group ▾ (join a
      group, or a new one), Duplicate, Delete;
    - **Column** (one or more): Primary key (K), Not null (N), Unique (U), Edit (Enter: the
      side panel), Move up and down (Alt+↑ ↓), Delete;
    - **Relation**: Cardinality (1:1, 1:N, N:1, N:N), Swap direction, On delete ▾, On update ▾,
      Constraint name, Delete;
    - **Enum**: Add value, Edit (the side panel), Colour, Delete;
    - **Group**: Name, Colour, Ungroup, Arrange its tables;
    - several kinds: Delete, Duplicate, Group (tables only), Align.

### Checks, agents, arranging

20. **The rules** are those of `diagram-pages.md` item 18, now on the objects: two tables or two
    enums with the same name, two columns with the same name, a table with no primary key or no
    column, a column with no type, a type not of the dialect (an enum counts), an enum with no
    value, a relation between columns of different types, a relation to a column that is neither
    key nor unique. A **many-to-many** relation is allowed, with a warning ("<a> and <b> are many to
    many: a join table is usual") and the command Make a join table, which makes the table and its
    two relations when asked: an existing database is modelled as it is, however it is built. A
    problem marks the table, the column's row (outlined inside the block), the enum or the
    relation.
21. **`edit_database`** keeps its operations, on the objects: `add_table` (name, columns as
    objects: name, type, pk, not_null, unique, increment, default, check, note; colour, icon, x and
    y or placed beside the others), `add_column`, `update_column`, `rename`, `remove`, `relate`
    (from `table.column` to `table.column`, cardinality, on_delete, on_update), `add_enum`,
    `group`. `read_whiteboard` gives a Database page's tables, enums, groups and relations as
    objects.
22. **Arrange every table** (Shift+A) lays the tables out in layers by their relations, left to
    right, as today; a group's tables are arranged inside it.

## Technical requirements and design

### Data: one brick per object, its structure in its text

- A table, an enum and a group are each **one brick** with its role (`table` 1, `enum` 6, `group`
  5). The roles `table name` (2), `column` (3) and `enum value` (7) are retired.
- A table's or an enum's **definition** is its brick's `text`, a JSON object written in one
  canonical form (keys in a fixed order, no spaces), so it saves, undoes, copies and travels as
  any text, with no change to the board's formats:
  - table: `{"v":1,"name":…,"icon":…,"note":…,"next":<next column id>,"columns":[{"id":1,
"name":…,"type":…,"pk":true,"notNull":true,"unique":false,"increment":null,"default":null,
"check":null,"note":null},…]}`;
  - enum: `{"v":1,"name":…,"values":[{"name":…,"note":…},…]}`;
  - a group's text is its name; its tables are its children (a container, as frames are).
    The colour is the brick's colour. A column's `id` is stable within its table (never reused), so
    a relation keeps its column through renames and reordering.
- **A relation** is an arrow with the role `relation`, its two ends anchored to their tables'
  bricks (a side, west or east, and `at`). Its **text** is its definition, a JSON object as the
  tables' are: `{"v":1,"from":<column id>,"to":<column id>,"onDelete":…,"onUpdate":…,
"name":…}` (`from` in the start's table, `to` in the end's), never drawn as a label. The engine
  sets each end's side and `at` from its column's row whenever a table or its columns change, so
  the board's formats do not change. Its cardinality is its heads (as today).
- **The size of a block** is computed from its definition by one pure function written in both
  languages (`apps/web/src/diagrams/database-layout.ts`, `crates/applied-server/src/diagram_rules/
layout.rs`), checked by shared fixtures; the editor sets the brick's width and height with each
  change, so the server, the chunks and the preview know the block's true box.
- A definition is read once per brick version and kept (a small cache by key and version): no
  parsing per frame.

### Front

- **Drawing**: `board-blocks.ts` and `table-blocks.ts` (built) draw a table, an enum and a group
  from their definitions; the badges, flags, types, timestamps, zoom levels stay. The texts of the
  rows are laid out from the definition (one layout per row, cached), not from row bricks.
- **Hit testing**: a point in a table block gives the table and, from its y, the column's row
  (`rowAt`), and the side handles of a row; used for the column selection, the panel, the drag to
  reorder and the relation handles.
- **Editing**: every edit is one `update` of the brick (its text, width and height), through the
  editor's `apply`, so undo, redo, saving and the live layer work as for any brick. The side
  panel is a React component (`apps/web/src/ui/database-panel/`), docked at the board's right
  beside the canvas (the canvas gets narrower; the view's centre is kept), with its Problems tab
  (`problems-panel.tsx` moves into it).
- **The ribbon's tabs** (`database-tab.tsx`) are rewritten for the commands of item 19.
- The relation's drawing and routing (`arrow-lanes.ts`, the sides, the pills) take the end's
  column, from the relation's definition, to find the row's middle.

### Server

- The rules (`diagram_rules/database.rs`) read the definitions; the problems name the brick and,
  for a column, its id.
- `edit_database` writes definitions and sizes; the gallery's Data model is rebuilt with it.
- No migration: the old Database pages (frames with row bricks) exist only on development boards.

### What changes in what is built

- Kept: the blocks' drawing, the relations' drawing and routing, the dialects and their types,
  the problems' marks and panel, Arrange, the page type, the gallery's page.
- Removed: the row bricks and their roles, the column line (`columns.ts`'s line syntax, kept only
  as the types' helpers), Enter adding a row brick, Keys first and Fit (a table always fits its
  content), the rows' colours.

### Built in parallel

The shared base is built first, on `feature/database-editor`: this spec, the definitions and
their pure edits (`apps/web/src/diagrams/database-model.ts`: `readTable`, `writeTable`,
`readEnum`, `readRelation`, `addColumn`, `updateColumn`, `moveColumns`, `newTableDef`…, the
`DatabaseSelection` and `DatabaseEditing` interfaces) and their fixtures
(`packages/contracts/fixtures/database-definitions.json`). Five parts then run at once, each on its
own branch from it:

1. **Server**: the definitions in Rust, the blocks' sizes, the rules, `edit_database`,
   `read_whiteboard`, the gallery (`crates/applied-server`).
2. **Drawing**: tables, enums and groups drawn from their definitions, their sizes, the rows'
   texts, the zoom levels (`board-blocks.ts`, `table-blocks.ts`, `text-layout.ts`, the texts'
   layers, the renderer).
3. **Interaction**: one brick per object, the tools (Table, Enum, Group), the column selection
   and `rowAt`, the keys, the header's name edited in place, "+", the drag to reorder, delete,
   copy and paste, groups joined and left, and `DatabaseEditing` built by the engine
   (`board-engine.ts`, the editor, the overlay).
4. **Relations**: their definitions, their ends following their columns, made by dragging from a
   row's handles or with the Relation tool, their ends dragged, the routing and the pills on the
   columns' rows (`arrow-lanes.ts`, the arrows' code).
5. **Side panel and ribbon**: the side panel and its Problems tab, the selection's tabs and Home
   (`apps/web/src/ui/`, `board-page.tsx`), through `DatabaseEditing` only.

### Performance

- A Database page of 200 tables of 10 columns opens, drags a table and edits a column at the
  bench's frame (16.7 ms median); a new bench scenario measures it. The 1 000 000-brick scenarios
  are unchanged (no Database page in them, no format changed).

## Acceptance criteria

1. A table is selected and dragged whole by any of its points; no part of it can be selected or
   moved apart from it.
2. Use case 1 is done with the keyboard alone, in under 30 seconds for three columns.
3. A column's type is picked from the dialect's list and the page's enums; its parameters, its
   modifiers, default, check and note are set from the side panel, each undone by Ctrl+Z.
4. A relation made by dragging from a row joins the two columns; it stays on them when they are
   renamed or reordered and when the tables move.
5. Enums and groups behave as items 15 and 16 say.
6. The rules and `edit_database` work on the objects; the gallery's Data model is made by
   `edit_database` and has no problem.
7. `pnpm check:full` passes; the bench passes, with the Database scenario.

## Out of scope

- Workbench's indexes, table checks, schemas, aliases, partials, views, history, exploration and
  stubs: later, each its own spec.
- DBML or SQL import and export (rejected).
- Editing a column inline in its row (the panel is the editor; the name of a table is the only
  text edited in place).

## Open questions

Answered by the user on 2026-12-13:

1. The columns are edited in the board's **side panel**, docked at the right (item 12), not in a
   panel beside the table.
2. A new table starts with an **`id`** primary key of the dialect's usual type: `uuid` for
   PostgreSQL, `integer` with identity for MySQL and the generic dialect, `integer` for SQLite.
3. **Many to many is allowed, with a warning** (item 20): an existing database, however badly
   built, must be modelled as it is. The same holds for every rule: a problem never refuses an
   edit.

## Validation

- Unit tests: the definitions (read, write, canonical form), the layout in both languages against
  the fixtures, `rowAt`, every edit (add, rename, retype, modifiers, reorder, delete), relations
  following their columns, the rules.
- E2E (`board-database.spec.ts` rewritten): use case 1 by keyboard; a table dragged whole; a
  column in the side panel (type picked, parameters, switches, undo); a relation drawn by dragging and kept
  through a reorder; an enum and a group; the problems.
- Look at the gallery's Data model in the app, next to workbench's sample.
- `pnpm bench -- -g database`, then the whole bench; `pnpm bench:baseline`
  if accepted.
