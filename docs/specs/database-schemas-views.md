# Database schemas and views: namespaces, views and materialized views as objects

## Status

Approved, 2026-12-13, with the proposed answers to the open questions. Part of lot 1 (modelling) of the Database
pages' follow-ups, written beside the specs on indexes and table checks, composite foreign keys,
and sequences, triggers and functions, each its own session.

## Depends on

- `database-editor.md` (built, on `dev`): a table, an enum and a group are one brick each whose
  text is a JSON definition (`apps/web/src/diagrams/database-model.ts`, its Rust mirror in
  `crates/applied-server/src/diagram_rules/model.rs`), sized by `database-layout.ts` /
  `layout.rs`, drawn by `board-blocks.ts` / `table-blocks.ts`, edited through the side panel
  (`apps/web/src/ui/database-panel/`) and the ribbon (`database-tab.tsx`); relations are arrows
  of role 4; the rules are `diagram_rules/database.rs`; agents use `edit_database`.
- `diagram-pages.md`: the Database page type, its Problems, `read_whiteboard`.
- The indexes and table checks spec (another session, lot 1): a materialized view's indexes take
  its form once it is built (item 14).

## Objective

Two things every real database has and a Database page cannot say yet:

- **Schemas.** A table, an enum or a view belongs to a schema (`billing`, `auth`); its name is
  unique within its schema, not on the whole page. Two `billing.invoices` and `archive.invoices`
  can live side by side, as they do in the database being modelled.
- **Views and materialized views.** A view is an object of its own: a name, the SQL query that
  makes it (text, kept as written), the columns it gives (typed by hand or taken from the
  columns it reads) and the tables and views it reads, shown as light links. A materialized view
  is the same object, flagged as kept as data.

Both stay objects with a structured editor, as tables are: nothing is a brick dressed up, and no
SQL is parsed beyond matching the names the query mentions (item 17).

## Use cases

1. Someone sets the schema of `invoices` to `billing` in the side panel (Schema, "New schema…",
   `billing`): its header reads `billing.invoices`, the prefix in a lighter tone. They make a
   second table and write `billing.payments` as its name in the header: it goes into `billing`
   as `payments`.
2. Someone selects the group `Billing` and runs "Move its tables to a schema…", `billing`: its
   six tables move into it in one undo step.
3. Someone has `public.invoices` and `archive.invoices`: no problem. Two `billing.invoices` are
   an error, "Two objects are named billing.invoices".
4. Someone places a view (W, then a click), writes `unpaid_invoices`, pastes its query in the
   side panel, then in Reads picks `billing.invoices` and `customers`: two light dashed links go
   from the view to them. "Add columns from…" `invoices`: they tick `id`, `customer_id`, `total`;
   the three columns come with their types. They add `days_late integer` by hand.
5. Later, `invoices.total` becomes `numeric(12,2)`: the view's `total` follows, in the same undo
   step.
6. Someone flips Materialized on: the view's border turns solid and its icon changes; the
   ribbon's tab says Materialized view.
7. Someone deletes `customers`: the view's link to it goes, its Reads list shows `customers`
   missing, and the Problems say "unpaid_invoices reads customers, which does not exist". Undo
   brings both back; or "Point to…" picks another table and the view's columns sourced from it
   follow their column ids there when they exist.
8. The query names `payments`, which the view does not list in Reads: a warning, "unpaid_invoices'
   query names billing.payments, which it does not read", with the fix Add to Reads.
9. An agent writes `add_view` with a query, its reads `["billing.invoices", "customers"]` and its
   columns as `{"name": "total", "from": "billing.invoices.total"}`; `read_whiteboard` gives it
   back with its schema, reads and columns' sources.

## Key functionality

### Schemas

1. **A schema is a name a table, an enum or a view carries**, in its definition (`schema`). An
   object with no schema is in the page's **default schema**, written `public` wherever a name is
   written whole; setting `public` by hand stores no schema (one form for one meaning). A schema
   is not an object: the page's schemas are the names its objects use. Nothing is made or deleted
   for a schema; the pickers list the schemas in use and "New schema…".
2. **Names are unique per schema**: two tables, a table and a view, or a table and an enum, of
   the same schema and name are an error (tables, views and enums share one namespace, as types
   and relations do in PostgreSQL). Columns stay unique per table or view. A name holding a dot is
   refused where it is typed (the dot is the schema's separator, item 3).
3. **How it is shown: a prefix in the header, not a group.** A block in a schema other than the
   default shows `billing.` before its name, in the header's text at 60 % of its tone; the
   default schema shows no prefix, so a page with one schema looks as today. The header's width
   counts the prefix. Writing `billing.payments` as a name in place (in the header or the panel's
   Name) sets the schema to `billing` and the name to `payments`.

   **Why not tie schemas to groups.** A group is a visual arrangement: a table is in at most one
   group, can be in none, and is moved in or out by dragging, while a schema is part of the
   table's identity (its full name, which relations, views and agents use). Real databases
   cross the two: an `auth` schema shared by several domains, a domain spanning `billing` and
   `public`. Tying them would make dragging a table out of a frame rename it, and would leave an
   ungrouped table without a schema. They are kept apart, with one bridge: a group's panel and tab
   have **Move its tables to a schema…** (one change), and a group's panel shows the schemas of
   its tables.

4. **Qualified references.** Wherever a name is written for a reader (the panel's pickers and
   relation ends, the Problems, `read_whiteboard`, `edit_database`'s answer) it is written
   `schema.name` when the schema is not the default, `name` otherwise; a column `schema.table.
column` or `table.column`. Read back (in `edit_database`, Point to…, the type combobox), a
   name without schema means the only object of that name if there is one, else the default
   schema's; a name matching several objects is refused, listing them ("invoices is in billing
   and archive: write billing.invoices or archive.invoices").
5. **Enum types across schemas.** A column's type naming an enum resolves to the enum of that
   name in the column's own schema, else in the default schema; `billing.status` names the enum in
   `billing`. The type combobox lists the page's enums by the shortest name that resolves from
   the column's table and writes that. Moving an enum to another schema, like renaming it
   (`database-editor.md`), does not retype its columns: a column whose type no longer resolves
   is marked by the rule on types.
6. **Relations** keep their ends on bricks and column ids: a schema changes nothing in them, only
   how their ends are written.

### Views

7. **A view is one brick** of the role `view` (8), its text its definition, as a table's:
   - its **schema** and **name** (item 2), a **colour**, a **note**;
   - **materialized**: a switch (item 13);
   - its **query**: the SQL that makes it, as written (8 000 characters at most), never parsed;
   - its **reads**: the tables and views it reads, each a read with an id and the full name it
     last had (item 9);
   - its **columns** in order, each a **name** (unique in the view), a **type** (the same types
     as a table's column, an enum included), a **source** (none, or a column of one of its reads)
     and a **note**. A column has no key, null, unique, increment, default or check: a view's
     columns have none of these.
8. **Drawing**: a view is a card as a table's (header, rows of 34, the same width rule, 280 at
   least), made distinct by its outline and header:
   - its border is **dashed** (1.5, dash 6 gap 4) in its colour, its header band a **light tint**
     of its colour (14 %) with the name in its colour, where a table's band is filled and its name
     white;
   - its header icon is the view's (`eye`), or the materialized view's (`layers`);
   - its rows show the name and the type; the badge column shows a small link glyph on a column
     with a source, nothing otherwise; no flag pills;
   - zoom levels as a table's (bars under 50 %, the header alone under 20 %).
9. **Reads are drawn as light links**: an arrow of the role `view read` (9) from the view to each
   table or view it reads, anchored to the two bricks on their facing sides at their headers'
   middle (`at` = 22 / height), 1 wide, dashed, in the ink at 35 %, no head but a dot of 3 at the
   read object. A link darkens to the view's colour while the view or the object is hovered or
   selected. Its text is `{"v":1,"read":<the read's id>}`. It is selected by a click, shows
   "unpaid_invoices reads billing.invoices" in the panel, and Delete removes the read (the
   columns sourced from it keep their name and type, their source cleared).
10. **Hovering a view's column with a source** bands its source column's row in the read table
    (as a relation's end is banded), so lineage is seen without a line per column.
11. **A read whose object is gone** (deleted, or a link removed by an undo elsewhere) stays in the
    view's reads with its last name: the Reads list shows it struck through in red with **Point
    to…**, which links it to another table or view (the read keeps its id, so its sourced columns
    follow, by column id when it exists there, by name otherwise). A read's last name is written
    again each time the view is saved.
12. **Sourced columns follow their source's type.** When a table's or view's column changes type,
    every view column sourced from it takes that type in the same change (one undo step), as
    relations follow their columns (`followRelations`); the view's size is computed again. A
    sourced column's name is its own (an alias); renaming the source does not rename it.
13. **A materialized view** is the same object with `materialized` on: drawn with a solid border
    and the `layers` icon, named "Materialized view" in its tab and panel. Turning it on or off is
    one edit; nothing else changes.
14. **A materialized view's indexes** come with the indexes spec (another session): they will be
    stored in the view's definition in the same form as a table's indexes, edited in the same
    panel section, and only a materialized view will show the section. Until then a view has no
    indexes. This spec leaves the key `indexes` free in a view's definition for it.

### Editing

15. **The View tool (W)** places a view `view_<n>` with no column, its name being written in place
    in its header, the side panel open on it. Enter keeps the name and opens the Query field.
    Keys on a selected view as on a table: Enter adds a column (`column_<n>`, no type, open in the
    panel), letters rename it, F2, Delete, Alt+↑ ↓ on its columns, arrows to the next block; K, N
    and U do nothing on a view's columns.
16. **The side panel, a view selected**: its **Name**; its **Schema** (a combobox of the page's
    schemas, "New schema…"); **Materialized** (a switch); its **Colour**; its **Note**; its
    **Query**, a monospace text area as tall as its text (12 lines at most, then scrolled),
    saved when it loses focus or on Ctrl+Enter (one undo step per edit, not per key); its
    **Reads**, a list (full names, × to remove, missing ones as item 11) with "+ Read…" (a picker
    of the page's tables and views); its **Columns**, as a table's list (drag to reorder, "+ Add
    column"), each opened in place with **Name**, **Type** (the type combobox, disabled while it
    follows a source: "From its source"), **Source** (none, or a column of a read, grouped by
    read), **Note** and Delete; **Add columns from…** (a menu of its reads, then their columns as
    a checklist, those not yet in the view ticked; Add makes them sourced columns, in one step);
    Delete.
17. **Matching the query's names, the only reading of the SQL.** The query is split into words
    (letters, digits, `_`, `.`, `"`-quoted words unquoted), case ignored; a word equal to the full
    or bare name of a table or view of the page is a name the query mentions. That is all: no
    grammar, no columns. It feeds two warnings (item 21) and their fixes, Add to Reads and Remove
    from Reads.
18. **The side panel, a table or an enum selected**, gains **Schema** under Name (as a view's). A
    **group** gains "Move its tables to a schema…" (a combobox and Move) and, under its tables,
    the schemas they are in.
19. **Copy, paste, duplicate** take views with their reads' links when both ends are taken; a
    pasted view whose read's object was not taken links it to the page's object of the read's
    last name when there is one, else the read is missing (item 11). A pasted name taken in its
    schema gets `_2`. Deleting a table or a view deletes the links to it (its readers keep the
    read, missing).
20. **Arrange every table** (Shift+A) counts a view's reads as it counts relations: a view goes
    in a layer right of what it reads.

### The ribbon (icons only, names and keys in tooltips)

- **Home**: View (W, `eye`) after Enum.
- **The selection's tab, a view**: Add column (Enter), Name (F2), Materialized (a toggle,
  `layers`), Schema ▾ (`folder-tree`: the page's schemas, New schema…), Colour, Note, Query
  (opens the panel on it, `code`), Read… (`link`), Add columns from… (`list-plus`), Duplicate,
  Delete. Its tooltip title says View or Materialized view.
- **A view's column**: Edit (Enter), Move up and down (Alt+↑ ↓), Delete.
- **A read link**: Delete.
- **A table, an enum**: Schema ▾ added after Name. **A group**: Move its tables to a schema…
  (`folder-tree`) added.

### Checks

21. **The rules** (`diagram_rules/database.rs`), each a problem marking the view, its column's row
    or the link, never refusing an edit:
    - two objects of the same schema and name: error, "Two objects are named <schema.name>" (it
      replaces "Two tables are named" and "A table and an enum are named", now per schema);
    - a name or a schema holding a dot or empty: error, "<name> has a dot in its name";
    - a view with no columns: error, "<view> has no columns";
    - a view's column with no name, two with the same name, with no type: errors, as a table's;
      a type not in the SQL types nor an enum that resolves: warning, as a table's;
    - **a read whose object does not exist**: error, "<view> reads <last name>, which does not
      exist";
    - a link from a view to an enum or a group, or from something that is not a view: error,
      "<view> reads <name>, which is not a table or a view";
    - a column whose source is not a column of its read (gone, or the read missing): error,
      "<view>.<column>'s source <table.column> does not exist";
    - a sourced column whose type differs from its source's (written by an agent, or a stale
      copy): warning, "<view>.<column> is <type>, its source <table.column> is <type>";
    - views that read each other in a circle: error, "<a> and <b> read each other" (the circle's
      views named, up to 4);
    - a view with an empty query: warning, "<view> has no query";
    - the query names a table or view not in its reads: warning, "<view>'s query names <name>,
      which it does not read" (fix: Add to Reads); a read the query never names: warning,
      "<view> reads <name>, which its query does not name" (fix: Remove from Reads);
    - a view with no reads: warning, "<view> reads no table".
22. A materialized view follows the same rules; no rule is about indexes here.

### Agents

23. **`edit_database`**:
    - `add_table`, `add_enum` take `schema?`; every `table` argument and `relate`'s ends accept
      qualified names (item 4);
    - **`add_view`** (name, schema?, materialized?, query?, reads?: names, columns?: objects
      `{name, type?, from?: "table.column", note?}` — a column with `from` and no type takes its
      source's —, note?, color?, x?, y?: placed beside the others when not given);
    - **`update_view`** (view, query?, materialized?, note?, read?: names added, unread?: names
      removed);
    - `add_column`, `update_column` (fields `name`, `type`, `from`, `note`), `rename`
      (`to`, and now `schema`), `remove` work on views and their columns; `update_column` on a
      table's column updates the views sourced from it (item 12);
    - a name, schema or reference refused as the panel refuses it, with its message; the answer's
      `ids` and `columns` are by qualified names.
24. **`read_whiteboard`** on a Database page: tables and enums carry `schema` (null for the
    default); `database.views` lists `{ id, schema, name, materialized, note, query, reads:
[{ name, exists }], columns: [{ id, name, type, from: "schema.table.column" | null, note }] }`;
    relations' ends are written qualified (item 4). The MCP tool descriptions (`mcp.rs`) say so.

## Technical requirements and design

### Data

- **Definitions**, canonical as today (keys in a fixed order, no spaces, nulls written), `v`
  stays 1: a key missing in an older text reads as its default, so every table and enum made
  before reads unchanged, and is written with `schema` from its next edit.
  - table: `{"v":1,"name":…,"icon":…,"note":…,"next":…,"columns":[…],"schema":null}`
    (`schema` after `columns`, where the lot's sessions add the tables' new keys; null for the
    default);
  - enum: `{"v":1,"name":…,"values":[…],"schema":null}`;
  - view: `{"v":1,"name":…,"schema":null,"materialized":false,"note":null,"query":"",
"next":<next id>,"reads":[{"id":1,"name":"billing.invoices"}],"columns":[{"id":2,"name":…,
"type":…,"source":{"read":1,"column":3},"note":null},…]}`; reads and columns take their ids from
    one counter `next`, never reused; `source` null for none; `name` in a read is its object's
    full name when last saved.
  - read link (arrow, role 9): `{"v":1,"read":<id>}`.
  - Reading is lenient as today: an invalid schema reads as null, a read with no id or a source
    to an unknown read is kept and marked by the rules.
- **Roles**: `view` 8 (a brick, `SHAPE_RECTANGLE`, hand-sized, no layout, as a table), `view
read` 9 (an arrow). Written in `database-interaction.ts`, `diagrams/database.ts` and
  `diagram_rules/database.rs`. The sessions of lot 1 share the numbers: this spec takes 8 and 9
  (noted in the sessions' shared notes).
- **The model** (`database-model.ts`, Rust `model.rs`): `ViewDef`, `ViewColumn`, `ViewRead`,
  `readView` / `writeView`, `readViewLink` / `writeViewLink`, `schema` on `TableDef` and
  `EnumDef`; pure edits `newViewDef`, `addViewColumn`, `updateViewColumn`, `addRead`,
  `removeRead` (clears its sources), `pointRead`, `columnsFrom` (the sourced columns of a
  checklist); `fullName(schema, name)`, `splitName(text)` (`billing.payments` → schema and
  name), `resolveName(objects, text)` (item 4), `resolveEnum(enums, schema, type)` (item 5),
  `queryNames(query, objects)` (item 17). `DatabaseSelection` gains `{ kind: 'view'; key }`,
  `{ kind: 'viewColumns'; view; ids }` and `{ kind: 'read'; key }`; `DatabaseEditing` gains
  `view(key)`, `setView(key, view)`, `views()`, `schemas()`, `objectsByName()` and
  `setSchema(keys, schema)` (one change for several objects).
- **Sizes** (`database-layout.ts`, `layout.rs`): `viewSize(view, measure)`, a table's rule with
  the view's rows (badge column, name, type, no flags); the header measured as `schema.name` when
  the schema is not the default (prefix and name in the header's font).
- **Shared fixtures**: `database-definitions.json` gains views (read, canonical, an old text
  without `schema`, a lenient case), schema'd tables and enums, and the read links;
  `database-sizes.json` gains views and schema'd headers; a new `database-names.json` holds the
  name cases (split, full name, resolution with one, several or no match, enum resolution, the
  query's words), checked by both suites.

### Front

- **Drawing** (`board-blocks.ts`, `table-blocks.ts`, `text-layout.ts`): role 8 drawn from its
  definition (dashed or solid border, tinted band, its icon, its rows); the header's prefix in a
  lighter tone for tables, enums and views; role 9 arrows drawn thin, dashed, with the dot, never
  labelled, routed by the facing sides at the headers (no lanes, as they never cross rows).
- **Interaction** (`database-interaction.ts`, `board-engine.ts`): the View tool and its key W
  (free on a Database page), a view handled as a table (one block, selected and dragged whole,
  rows selected, reordered, Enter, delete, copy and paste with item 19), the name in place with
  `splitName`, `followViews(changes, world)` beside `followRelations` in `BoardEditor.expand()`
  (item 12 and the links' anchors), the read links made by "+ Read…" and Point to… and deleted with
  their objects, the hover band of item 10.
- **Side panel** (`ui/database-panel/view-section.tsx`, `schema-field.tsx`; the table, enum and
  group sections gain the schema) and **ribbon** (`database-tab.tsx`), loaded on demand as the
  panel and tab are today.
- **Problems**: the new rules' marks, and the fixes Add to Reads / Remove from Reads.

### Server

- `model.rs`, `layout.rs` mirror the front; `database.rs` gets the rules of item 21; `agents/
database.rs` the operations of item 23 and the type following of item 12; `agents/board.rs` the
  output of item 24; `mcp.rs` the tools' descriptions. The gallery's Data model gains a `billing`
  schema and two views (one materialized), made with `edit_database`, with no problem.
- No migration: definitions already hold 20 000 characters (`20270107000000_definition_texts.sql`).

### Built in one session

The work is smaller than the editor's and its parts share the model, so it is built here, in
order: the model, names and fixtures (both languages) → the server (rules, agents, gallery) →
the drawing → the interaction → the panel and ribbon → e2e and bench.

### Performance

- Nothing per frame: definitions and the query's names are read once per brick version (the
  existing cache); the read links are a few arrows. The Database bench scenario's page (200
  tables) gains 3 schemas and 20 views reading 2 to 4 tables each, and stays at the bench's frame
  (16.7 ms median) to open, drag and edit. The 1 000 000-brick scenarios are unchanged.

## Acceptance criteria

1. A table, an enum or a view has a schema, set from the panel, the ribbon, or a dotted name in
   place; its header shows the prefix unless the schema is the default; names are unique per
   schema.
2. A group's tables move to a schema in one undo step; a group is never a schema.
3. A view is placed with W, named, given a query, reads and columns (by hand and from its
   reads), each edit one undo step; it is drawn distinct from a table; its reads are light links.
4. A sourced column follows its source's type; a deleted read object leaves the read missing,
   marked, and Point to… relinks it.
5. A materialized view is a view with its flag, drawn as item 13 says.
6. The rules of item 21 mark what they say, and none refuses an edit.
7. `edit_database` makes and changes schemas and views as items 23 says; `read_whiteboard` gives
   them back; the gallery's Data model has schemas and views and no problem.
8. `pnpm check:full` passes; the bench passes, with the Database scenario's views.

## Out of scope

- Indexes and table checks (their own spec), a materialized view's indexes included (item 14).
- Composite foreign keys, optional ends, sequences, triggers, functions, partitions, row-level
  security.
- Detail levels, focus, paths and search on large schemas; showing or hiding a schema; one model
  on several pages (lot 2).
- Design lint rules beyond item 21 (lot 3).
- Parsing SQL: the query is never read for columns, types or joins; only its words are matched
  to names (item 17). Generating a query from the columns.
- Import or export of SQL, DBML or any other format (rejected).
- Schemas as objects of their own (owner, note, colour), and a page's default schema other than
  `public`.
- Recursive views, view options (`security_barrier`, `check option`), refreshing a materialized
  view.

## Open questions

Answered by the user on 2026-12-13 (the proposed answers):

1. Schemas are shown as a header prefix and are **not tied to groups**; the bridge "Move its
   tables to a schema…" is enough.
2. **A view's columns keep a link to their source** (by read and column id), their type following
   it.
3. **Reads are stored arrows** (role 9) set by the user; the query's words only warn.
4. The View tool's key is **W**.
5. Tables, views and enums share **one set of names per schema**.

Roles shared by the lot's sessions: view 8 and view read 9 (here), sequence 10 and function 11
(the routines' spec). New keys of a table's definition go after `columns`.

## Validation

- Unit tests, in both languages against the fixtures: definitions (read, canonical, old texts),
  names (split, full name, resolution, enum resolution, query words), view sizes and schema'd
  headers; the pure edits (reads, Point to…, sourced columns); `followViews`; the rules.
- Server tests: `edit_database`'s new operations and qualified names, `read_whiteboard`'s
  output, the gallery without problem.
- E2E (`board-database-views.spec.ts`): use cases 1, 4, 5, 6 and 7 through the keys, panel and
  ribbon; undo of each; a dotted name in place.
- Look at the gallery's Data model in the app (memory: the real app, no `?stats`, idle,
  console), its schemas and views.
- `pnpm bench -- -g database`, then the whole bench; `pnpm bench:baseline` if accepted.

## As built

Built on 2026-12-13 in one session, as specified, with these differences:

- **`schema` is written only when set, as the definition's last key** (after `columns` or
  `values`), not as a null key: a table or an enum in the default schema keeps the text it had
  before schemas, so no saved definition changes. The schema key is read leniently: `public` in
  any case, an empty one or a dotted one read as none.
- **A view's header band is filled in its colour**, as a table's, not a light tint: the header's
  icons are drawn white only. The view is told apart by its outline, 1.5 and dashed in its colour
  (solid and 2 wide for a materialized view), and by its icon (`eye`, `layers`). Its default colour
  is Orange.
- **Read links are grey (colour 1), thin and dashed**, with a dot at the object read, by the
  arrow's own fields; they do not darken while the view or its object is hovered or selected.
- **The schema pickers are a text field with the schemas listed** (a datalist): a new schema is
  typed there; the ribbon's Schema ▾ has the schemas in use and New schema…, which opens that
  field.
- **The selection kinds**: a view selected is `view`, a read link `read`; a view's columns use the
  table's `columns` kind (the panel and the ribbon tell a view's by its key), not a kind of their
  own.
- **A view's ribbon tab is named "SQL view"** ("Materialized view" for one), not "View": the
  ribbon already has a fixed View tab. The side panel's tab keeps "View".
- **Read links found by any of a brick's keys**: a link drawn in the page holds the live keys of
  its view and its object, while a batch names them by their saved ids, so views follow what they
  read through every key of a brick (`followViews`).
- **The Problems' fixes Add to Reads and Remove from Reads** are not built: the two warnings are
  there, fixed by hand in the Reads list. A source column gone is worded "<view>.<column>'s source
  in <read> does not exist" (the column gone has no name left to give), and a link not starting
  on a view "A read link starts on no view".
- **Hovering a sourced column does not band its source's row** (item 10): not built.
- **`edit_database`**: a column's `from` on `add_view`, `add_column` and `update_column` adds the
  table read when the view does not read it yet. `group` takes views as well as tables. A bare
  name found in several schemas is refused as "invoices is in archive and billing: write
  archive.invoices or billing.invoices". `rename` takes `schema` alone to move an object.
- **The front's unit-tested fake page** (`fake-database.ts`) holds no views; the view panel is
  tested end to end.
- **The gallery's Data model** has its payments and their enum in `billing`, and two views:
  `billing.unpaid_orders` and the materialized `sales_by_product`, below the tables, with no
  problem.
