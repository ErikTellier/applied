# Database model pages: one model shown on several pages

## Status

Approved, 2026-12-13, with the answers recorded in Open questions. Lot 2 (large schemas) of the database survey;
detail levels, focus, paths and search are another session's spec.

## Depends on

- `database-editor.md` (built, on `dev`): a table, an enum or a group is one brick whose text is
  its definition; a relation is an arrow of role 4 whose text is its definition; the side panel,
  its Problems tab, the ribbon, `edit_database`.
- `notebook.md`: a page is a region of the plane; a deleted page keeps its bricks in its region
  and is given back whole by undo; one history per page.
- `diagram-pages.md`: a page's type and `settings`, its problems (`problems_of_page`).
- `undo-redo.md`, `live-layer.md`, `copy-paste.md`: every edit is a batch of creates, updates and
  deletes of bricks and arrows, logged, polled by the other windows, undone by the page's history.

## Objective

A real schema has 50 to 500 tables; nobody reads it on one page. The tools people use show **one
model on several diagrams**: dbdiagram's Diagram Views, DbSchema's per-subsystem layouts, erwin's
and Redgate's subject areas. Each diagram has its own subset and its own layout, and a table is
the same table everywhere: renamed, retyped or given a column once.

- A Database page can have **views**: other Database pages of the same model, each holding the
  tables and enums it was given, laid out as the user likes.
- A table is **edited once**: an edit on any page shows on every page that holds it.
- A relation is drawn on every page that holds both its tables, and **hinted** where only one is.
- The **Problems** are the model's, wherever they are looked at.

The page the model started on is its **main page**: it holds every table, enum and relation of the
model (erwin's "Main Subject Area", dbdiagram's "All tables"). A view holds a subset.

## Use cases

1. Someone has a `Shop` Database page of 120 tables. From the page's menu they make **New view**:
   a page `Shop – view` opens, empty, below `Shop` in the list, and the **table picker** is open.
   They rename it `Billing`, type `inv` in the picker, tick `invoices`, `invoice_lines`,
   `payments`, press Add: the three tables are placed in the middle of the view, arranged by
   their relations, which are drawn.
2. On `Billing`, they select `invoices` and press **Add related tables**: `customers` and
   `orders`, which `invoices` refers to, are added beside it.
3. On `Billing`, they add `due_date date` to `invoices`. On `Shop`, `invoices` has the column too,
   and is taller; its relations follow their rows.
4. On `Billing`, `orders.customer_id` refers to `customers`, which is not on the view: the row
   shows a small **→ customers** at its side. A click on it offers "Add customers to this page" and
   "Show customers on Shop".
5. On `Billing`, they press Delete on `payments`: it leaves the view (**Remove from page**); it is
   still on `Shop` and on every other view. Ctrl+Z puts it back where it was.
6. On `Billing`, they choose **Delete from model** on `payments`: after a confirmation naming the
   pages it is on, it is deleted everywhere, with its relations. One Ctrl+Z gives it back
   everywhere.
7. On `Billing`, the Table tool makes `refunds`: it is on the view, and on `Shop`, placed to the
   right of its tables.
8. Two tables on two different views are both named `notes`: the Problems tab of every page of
   the model says "Two tables are named notes", the one on another page with that page's name.
9. An agent asked for "a diagram of the billing tables" calls `create_page` with `view_of`, then
   `edit_database` with `place`, and `arrange`.

## Key functionality

### The model and its pages

1. **A model** is a main page and its views. Every Database page that exists today is the main
   page of a model of its own, with no view: nothing about it changes.
2. **New view** (the page list's menu on a Database page, and the Database ribbon's Home) makes a
   Database page titled `<main page's title> – view`, indented under the main page in the
   notebook's list, after its last subpage (beside it when the main page is already at the
   deepest level), opened with the picker open. A view of a view is a view of its main
   page. A view may be moved to any section, like any page; it stays in its model.
3. The **page list** marks a view with the view icon beside the Database icon; its tooltip says
   "View of <main page>". The side panel of a table lists the pages it is on, each a link
   (use case 4's "Show … on …" goes there and selects it).
4. **Tables and enums** of a model are each on the main page and on any number of views, at most
   once on a page. Each page's copy has its own place, size following its content, group on that
   page; the definition (name, columns, note, icon) and the colour are the model's, the same on
   every page.
5. **Relations** are the model's: a relation is drawn on every page holding both its tables, with
   its ends' sides chosen on that page's layout. Its definition, cardinality and actions are the
   same everywhere.
6. **Groups** stay a page's own: a group on a view is an area of that view (a subject area within
   a subject area). A table may be in a group on one page and in none on another.
7. **Notes, texts, drawings** stay a page's own.

### Putting tables on a view

8. **The table picker** (Home: Add from model, M; and opened by New view) is a popover listing the
   model's tables and enums that are not on this page, by name, with their colour, icon and column
   count, filtered as a name is typed, ↑ ↓ to move, Space to tick, Enter to add. **Add** places the
   ticked ones in the middle of the view, laid out among themselves by Arrange (layers by their
   relations), selected so they can be dragged as one; their relations to the tables already on
   the page are drawn. On a main page the picker has nothing to list and is disabled.
9. **Add related tables** (the table's tab, and the → hint's menu) adds the tables the selected
   tables refer to and those referring to them (one hop), placed beside them, laid out by Arrange.
10. **The hint**: on a page where one table of a relation is and the other is not, the column's row
    of the present table shows a small pill `→ customers` (or `← invoices` on the referenced
    side, its count when several: `← 3`), muted, at the side the relation would leave from. A
    click on it opens its menu: Add <table> to this page, Show <table> on <page> (the main page,
    or the first view holding it). It is drawn at the levels of detail where the relations' pills
    are.

### Removing, deleting, editing

11. **On a view, Delete removes from the page**: the selected tables and enums leave the view, with
    their relations' arrows on the view; they stay in the model. The ribbon's tab names it Remove
    from page; the panel adds **Delete from model** (Shift+Delete), which asks "Delete
    payments from the model? It is on Shop, Billing and Ledger." and deletes every copy and its
    relations on every page. On the main page, Delete is Delete from model (it asks only when the
    table is on a view too).
12. **A relation** deleted on any page is deleted from the model (a view never hides a relation
    whose two tables it holds).
13. **Every edit of a definition** (name, columns, note, icon, colour; a relation's columns,
    cardinality, actions, name) made on any page, by the user or an agent, is on every page that
    holds the object at the same time. Moving, grouping, arranging are the page's own.
14. **A new table or enum** made on a view (Table, Enum, Make a join table, paste, duplicate) is
    also put on the main page, to the right of its tables, at the top. A new relation made on any
    page is drawn on every page that holds both its tables.
15. **Names** are unique in the model: "A table named <name> exists" also when it is on another
    page; the Type list offers the model's enums, wherever they are.
16. **Copy, cut and paste** make new objects, as today (`database-editor.md` item 10): a table
    pasted on a page of the same model is a new table named `_2`, put on the main page too (item
    14). A table already in the model is put on a page with the picker, not with paste. Cut on a
    view is Remove from page (the clipboard keeps the definitions, so a paste makes new tables).
17. **Undo** is the page's, as today: every step above is one step, and undoing it undoes it on
    every page it touched (the main page's copy of a new table, the copies deleted from the model,
    the relation drawn on three pages). An edit of a definition undone is undone everywhere.

### Problems

18. **The Problems are computed on the whole model** (the main page holds every object). Every
    page of the model shows them all: those about objects on this page mark them and fly to them;
    the others say on which page they are ("on Shop") and a click opens that page on them. The
    status bar's count is the model's.
19. A stray copy (an object on a view and not on its main page, which items 11 and 14 never make
    but an old app or an interrupted batch could) is a problem: "invoices is on this view but not
    in the model", with the command Put it back in the model.

### Deleting pages

20. **Deleting a view** deletes the page only: the model loses nothing. Undo gives it back with its
    layout.
21. **Deleting a main page that has views** asks "Delete Shop and its 2 views?" and deletes them all;
    one undo gives them all back. A main page without views is deleted as today.

### Agents

22. `create_page` takes `view_of: <page id>` (a Database page): a view of its model.
23. `edit_database` on a view: `add_table`, `add_enum`, `relate` work on the model (item 14);
    `place` (`tables: [names]`, optional `related: true`) puts existing tables on the view, laid
    out beside the others; `unplace` removes from the view; `remove` deletes from the model.
    `read_whiteboard` on a page of a model gives its objects as today, plus `model: { main, views:
[{ id, title }] }` and, for each relation with an end elsewhere, `elsewhere: "<table>"`.
    `check_page` gives the model's problems with their page.

## Technical requirements and design

### Options

A. **Copies kept equal (chosen).** Every page that shows a table holds a full copy of it: one brick
with its definition text, as today. Copies of one object carry the same **key** in their
definition. The server keeps every copy's definition, size and colour equal to the last one
written. Each page stays self-contained: the renderer, the hit test, the side panel, the chunks,
the thumbnails, the cards, `read_whiteboard` and the rules read a page's bricks exactly as they do
now. The main page holding everything gives every relation a home.

B. **Definitions in a model table, bricks as placements.** A `db_object` table holds the
definitions; a page's brick only places one (`{"ref":…}`). One source of truth, but every reader
of a brick's text (drawing, sizes, chunks, thumbnails, cards, rules, MCP, copy, undo, the live
layer) must resolve references, the definitions need their own change log, undo and polling, and
each placement brick still needs its size rewritten whenever its definition changes. Most of what
`database-editor.md` built would be redone.

C. **A hidden model region with placement bricks.** The definitions as bricks in a region of the
model that no page shows, pages holding references. It reuses the change log, but has B's
reference resolution everywhere, plus references to brick ids, which change when a deleted brick
is given back by undo.

A writes one brick per page that holds the object on each definition edit (a handful), which B and
C pay anyway for the sizes, and it changes no format: a page can be opened, drawn, baked and
thumbnailed with no knowledge of models.

### Data

- **The model of a page**: a view's `page.settings` is `{"model": <main page id>}`; a main page has
  no `model` (its model's id is its own id). Page ids are never reused and a deleted page is given
  back with its id, so the link holds. **No migration of pages.**
- **The key**: a table's and an enum's definition gains `"key": <n>`, a relation's too, written in
  the canonical form right after `"v"`; `n` is a random integer below 2^48 (made by whoever creates
  the object: the front, `edit_database`, the gallery). A definition without a key (every one made
  before this spec) is on one page only; the first time it is put on a view, the same batch gives
  its main copy a key. `readTable` / `readEnum` / `readRelation` and their Rust mirrors accept both;
  the shared fixtures gain keyed cases. The copies of one object on the pages of a model have the
  same key; nothing else has it.
- **The index** (a migration, `model_copy`): `(model, key, kind, region, item)`, `kind` 0 for a
  brick (table or enum), 1 for an arrow (relation), `item` its id; primary key `(kind, item)`, index
  `(model, key)`. It is written by `apply_changes` in the batch's transaction, for every keyed
  definition created, updated or deleted on a Database page (the model found from the brick's or
  the arrow start's region, through the page). It starts empty: no existing definition has a key.
  A model's row in `model (id, rev)` is bumped by every change to its copies.
- **The copies kept equal** (`changes.rs`, after a batch is applied): for every keyed table or
  enum whose text or colour the batch wrote, every other copy of its key in the model gets the same
  `text`, `width`, `height` and `color`; for a keyed relation, the same `text`, `start_head` and
  `end_head`. The copy is generic: whatever the role (tables, enums, and the views, sequences and
  functions other specs add) and whatever the definition holds, a brick or an arrow whose text is a
  definition (`{"v":`) with a key is kept equal, its whole text copied. These updates are logged in the change log like any (so every window, the chunks and
  the thumbnails get them) and returned with the batch's answer. The copies in a deleted page's
  region are kept equal too, so a page given back by undo is up to date.
- **Structural steps are written by their maker, in one batch**: putting copies on pages (the
  picker, item 14's main copy, a relation's arrows on every page holding both ends, its ends'
  sides and `at` computed from each page's boxes as `edit_database` does), and deleting them
  (Remove from page, Delete from model). The server keeps definitions equal; it never creates or
  deletes a copy by itself, so the page's history holds everything its step did and undo is exact.

### API

- `GET /v1/models/<id>` (ETag the model's `rev`): the main page and views (`id, title, region`),
  and for each object its key, kind, definition (once), colour, and its copies (`page, id` and
  their fields but the text: what undo needs to give a deleted copy back); for each relation, its
  key, its two tables' keys, its definition and heads, and its arrows' copies. The front reads it
  when a page of a model opens and again when the board's description gives the model a new `rev`
  (the description gains `models: { <id>: rev }` for the models changed since the page's last
  poll).
- `GET /v1/pages/<id>/problems` on a page of a model runs the rules on the main page and gives each
  problem its `page`; the bricks and arrows of a problem on this page are given as this page's
  copies (by key).
- `POST /v1/pages` takes `view_of`; deleting a main page with views takes `with_views: true` (409
  otherwise), and the answer holds them all, so one `POST` per page gives them back.

### Front

- `apps/web/src/diagrams/database-model.ts`: the key in the definitions; `newTableDef` and the
  paste give a fresh key.
- A new `apps/web/src/diagrams/database-model-pages.ts` (pure, unit tested; named so beside the SQL views' `database-views.ts`): from the model's index and
  the page's bricks, the steps' batches: place (with the relations' arrows to draw), add related,
  remove from page, delete from model, a new object's main copy and its place, a new relation's
  arrows on every page; and the hints (relations with one end on the page).
- The picker (`apps/web/src/ui/database-panel/table-picker.tsx`), the hint's pill and menu
  (drawn with the relations' pills in `table-blocks.ts`), the panel's Pages line and Delete from
  model, the Problems tab's "on <page>" entries, the page list's view icon and New view.
- The history takes copies on other pages' regions as any brick: their states before come from
  the index, so an undo of Delete from model gives every copy back.

### Gallery

- The Data model page gets a view, **Billing**: `customers`, `orders`, `order_lines`, `payments`,
  laid out by Arrange, made with `create_page` `view_of` and `edit_database` `place`; its
  `products` relation hinted.

### Performance

- Nothing changes for whiteboards nor for the 1 000 000-brick scenarios (no format changed; the
  index is touched only for keyed definitions).
- A definition edit writes one update per page holding the object; the server's fan-out of one
  table on 5 pages takes under 5 ms. Drags, arranges and groups write nothing elsewhere.
- The model's index of 200 tables on 4 pages is read in under 50 ms and kept until its `rev`
  changes; the hints are computed once per change of the page or the index, not per frame.
- The bench's Database scenario gains a view of 60 of its 200 tables: opening it, dragging a table
  and editing a column hold the 16.7 ms median frame.

## Acceptance criteria

1. Use cases 1 to 7 work in the app; each step is one Ctrl+Z, undone on every page it touched.
2. An edit made on a view is on the main page and on every other view holding the table, in the
   same window at once and in another window within the poll's delay.
3. A relation is drawn on every page holding both its tables and hinted on pages holding one.
4. The Problems of every page of a model are the model's.
5. Every Database page made before this spec opens, edits and checks unchanged; its first view
   gives its tables keys without changing anything else.
6. `edit_database` and `create_page` make the gallery's Billing view; it has no problem.
7. `pnpm check:full` passes; the bench passes, with the view scenario.

## Out of scope

- Detail levels, focus, path finding and search (another session's spec).
- New modelling objects, lint rules.
- Hiding a relation on a view, a table's look differing per view (colour, columns shown).
- Making a view the main page, or moving a page from one model to another.
- Several models on one page; a view showing tables of two models.
- Import and export of other formats (rejected).

## Open questions

Answered by the user on 2026-12-13:

1. **Delete on a view** removes the table from that page only; Delete from model deletes it
   everywhere (item 11, as proposed).
2. **Deleting a main page** deletes its views too, after a confirmation (item 21, as proposed).
3. **Groups** are each page's own (item 6, as proposed).
4. **A view** is indented under its main page in the notebook's list (item 2), not placed after
   the model's pages.

## Validation

- Unit tests: the key in the definitions (both languages, the fixtures), the copies kept equal
  (`changes.rs`, the index, a deleted page's copies), the problems mapped to a view, the batches
  of `database-model-pages.ts` (place, related, remove, delete from model and its undo, a new table's
  main copy, a relation on every page), the hints.
- E2E (`board-database-model-pages.spec.ts`): use cases 1, 3, 4, 5, 6 and 7, each with its undo; a view
  deleted and given back; a main page deleted with its views and given back.
- Look at the gallery's Billing view in the app.
- `pnpm bench -- -g database`, then the whole bench; `pnpm bench:baseline` if accepted.

## As built

Built on 2026-12-13, on branch `claude/db-model-pages-14f509`. The differences from the design:

- **Companions for fresh objects only.** The server puts a table or an enum on the main page
  (item 14) only when it was created without a key, or with a key its page already used (a
  paste, a duplicate, a table made on the view). A copy created with a free key (an undo, a
  restore, the picker) never gets one, so undo and redo never duplicate a table.
- **Delete from model** is local deletes on the page plus `POST /v1/models/{id}/remove`
  (`keys` or `bricks`, and `except`: the page deleting its own copies in its own step), which
  answers the `restore` changes; the step's undo sends them to `/v1/models/{id}/restore`. A new
  table made on a view takes its main page's copy off through the same route on undo.
- **Problems** carry `page` only when they are about another page of the model; the page's list
  says it as "(on Shop)" after the message, and a click opens that page on the first object.
  The stray copy's warning is there; its command "Put it back in the model" is not built.
- **The hints** are DOM pills over the canvas, shown from 35 % of zoom: `→ table` at the right
  of the referring column's row, `← table` (or `← n`) at the left of the referenced one. Their
  menu has Add and Show for each table named. A pill that would fall outside the canvas (over
  the lists or the side panel) is hidden. The board keeps the focus through the menu, so Ctrl+Z
  undoes its Add. Placing them reads no definition while the view moves: each row's offset is
  kept until its table's text changes, and the pills' widths are measured once.
- **A view made over HTTP** (`POST /v1/pages` with `view_of` and no `section`) takes its main
  page's section.
- **The picker** adds the active line when nothing is ticked. New view is also in Home (beside
  Add from model); made from a view, it is a view of its main page.
- **The Type list** offers the model's enums that are not on the page, by name.
- **The table tab** on a view shows Remove from page (Delete), Delete from model (Shift+Delete)
  and Add related tables; the side panel's Pages line links each page holding the object.
