# Database detail levels: compact tables, focus, path and search for large schemas

## Status

Approved, 2026-12-13 (open questions answered below). Lot 2 of the database survey (large schemas),
except "one model on several pages", which is another spec.

## Depends on

- `database-editor.md` (built, on `dev`): a table, an enum and a group are each one brick whose
  text is a JSON definition (`database-model.ts`, `diagram_rules/model.rs`); a block's size comes
  from its definition (`database-layout.ts`, `diagram_rules/layout.rs`); relations are arrows of
  role 4 whose ends the engine places on their columns' rows (`database-relations.ts`,
  `followRelations`); the side panel and the ribbon's tabs (`ui/database-panel/`,
  `ui/database-tab.tsx`).
- `database-tables.md` item 11: the blocks' zoom bands (rows' texts as bars under 50 %, a table
  its header alone under 20 %, relations joining the headers), the first step of the continuous
  semantic zoom on a Database page.
- `insides.md` and the user's choice of 2026-12-10: the semantic zoom is a **continuous fractal**
  (a block shows a summary from afar and its content as one comes closer), never a tool per type.
- `notebook.md` use case 8, `selection-tab.md` revision 3 item 5: the project's search (Ctrl+F),
  `GET /v1/search`, a picked brick's page opened, the view flown to it, the brick selected.
- `mcp.md`, `diagram-pages.md`: `edit_database` and `read_whiteboard` for agents.

## Objective

A Database page stays readable and workable with **hundreds of tables**, as dbdiagram, Azimutt
and MySQL Workbench allow:

- **Detail levels.** A table is drawn **Full** (every column), **Keys** (its keys and the columns
  its relations use) or **Header** (its name alone), set per table or for the whole page. A
  compact table takes less room, so a large schema fits and its relations stay readable.
- **Focus.** One key dims everything that is not within N relations of the selected tables: the
  neighbourhood of a table stands out without changing anything.
- **Path.** Two tables selected, the same key shows the shortest chain of relations between them.
- **Search.** Ctrl+F finds tables, columns, enums, values and groups by their names, and jumps to
  the one picked: a column picked opens in the side panel.

## Use cases

1. A schema of 300 tables is too tall to read. Home ▸ Detail ▸ Keys: every table shrinks to its
   keys and its foreign keys, each showing "+7" for its hidden columns; the relations still land
   on their columns. One Ctrl+Z puts every table back.
2. The same schema, zoomed out to 15 %: each table is its header, the relations join the headers.
   Zooming in, the rows come back as the table's level allows (a table at Keys shows its keys
   only, however close).
3. Someone working on `orders` sets the five tables around it to Full and leaves the rest at
   Header (the selection's tab ▸ Detail).
4. Someone selects `orders` and presses F: `orders`, its relations and the tables they join stay
   as they are, everything else fades. F again widens to two relations away. Escape ends it.
5. Someone selects `invoice_lines` and `warehouses`, presses F: the chain `invoice_lines →
products → stock → warehouses` is drawn in the accent, the rest faded; the side panel lists the
   chain, each step a link to its table.
6. Someone presses Ctrl+F, types `cust_id`: the results list `orders.cust_id` and
   `payments.cust_id` (columns, with their types) above any page or brick; Enter flies to
   `orders`, selects it and opens `cust_id` in the side panel.
7. An agent sets a page's tables to Keys with `edit_database` before reading them back.

## Key functionality

### Detail levels

1. **Three levels**, a table's own setting, saved with it:
   - **Full** (the default): every column, as today;
   - **Keys**: the columns that are a primary key, unique, or an end of a relation of the page
     (its `from` in the start's table, its `to` in the end's), in their order; the others hidden;
   - **Header**: the header alone, no row.
     An **enum** has Full and Header (Keys acts as Header for it: an enum has no key). A **group** has
     no level: it fits its tables, which grow or shrink.
2. **Hidden columns are counted**: a table at Keys or Header that hides columns shows a pill
   `+n` at the right of its header (the flags' pill, white on the header's colour, 70 %), n the
   columns hidden. Its tooltip on hover: "7 columns hidden". A table at Keys that hides nothing
   looks as Full.
3. **The block's size follows its level**: its height from the rows shown, its width from the
   widest row shown and the header (with its pill), 280 at least, as `tableSize` does today. The
   brick's width and height are set with the level, so the server, the chunks, the preview,
   Arrange and the groups know the true box; a group refits around tables that change size.
4. **Relations re-anchor**: a relation's end is placed on its column's row when that row is
   shown, and on the **header's middle** when the table is at Header. (At Keys every relation's
   column is shown, by item 1; a relation whose column is not chosen yet, `0`, goes to the header
   too.) The ends are placed by the engine as today (`followRelations`), so changing a level moves
   them in the same undo step.
5. **Setting it.**
   - **For tables and enums selected**: the selection's tab (Table, Enum, several) has a Detail
     button, a menu of the three levels with the current one checked; the side panel's table and
     enum sections show the level as three icon segments under the name.
   - **For the whole page**: Home has the same Detail button; a level picked there is set on
     every table and enum of the page, **one undo step**. There is no separate page default: the
     page's level is its tables' levels (the menu checks a level when every table has it).
   - A new table or enum is made at Full (it is being written).
   - Keys: **Alt+1, Alt+2, Alt+3** set Full, Keys, Header on the selected tables and enums, or on
     the page's when nothing is selected (Alt+digit is free on a Database page; text editing's
     Alt+1 is only inside a text being edited).
6. **Editing a compact table.** The side panel always lists every column; a hidden one is shown
   in grey with an eye-off icon and can be opened and edited. Adding a column to a table at Keys
   or Header from the board (Enter, "+", Tab from a name) sets the table to Full in the same undo
   step, so the new column is seen being written. Alt+↑ / Alt+↓ and the drag move a column among
   the rows shown (it passes over hidden ones). Row hit testing, the hover band, the selected
   columns' band, the row handles for drawing a relation and the problems' row outlines use the
   rows shown; a problem on a hidden column marks the `+n` pill in the problem's colour.

### With the semantic zoom

7. **The drawn level is the more compact** of the table's level and the zoom's band (the bands
   of `database-tables.md` item 11, kept: under 50 % the rows shown are bars, under 20 % every
   table is its header alone). Zooming in never shows more than the table's level; zooming out
   never shows more than the band. That is one continuous rule: the level caps what the fractal
   reveals.
8. **The zoom changes nothing saved and no box.** Under 20 % a table at Full or Keys keeps its
   box (its brick is not resized by zooming), but its card is drawn hugging its header as today;
   its relations **join the headers** (item 11's rule, which the current build does not do yet: it
   leaves the ends on the rows, under an empty space). The ends are re-placed for drawing only,
   once when the view crosses the 20 % band (routes computed again for the page's relations, once,
   kept per band), never per frame.

### Focus on a table's neighbours

9. **F**, with tables or enums selected on a Database page, turns the **focus** on: the selected
   ones are its centre, and everything within **1 relation** of them stays as it is: those tables
   and enums, the relations between them, the groups holding them. Everything else of the schema
   (tables, enums, relations, groups) is drawn **faded** (blocks and their texts at 25 %,
   relations at 15 %). Notes, texts and drawings on the page are not faded.
   - **F again** widens by one relation (2, then 3, then every table reachable); the Focus
     button's menu also picks 1, 2, 3 or All.
   - An enum counts as joined to the tables with columns of its type.
   - **Escape** (before it clears the selection), F with nothing selected, or the Focus button
     again turns it off. Turning to another page turns it off.
   - The focus is **kept on its centre**: selecting, editing or dragging other tables does not
     move it; a faded table can be clicked, selected and edited as any (it stays faded until F on
     a new selection re-centres the focus). A table added to the schema while focused is faded
     unless it is within reach.
   - **Nothing is saved**: it is a view state, never in the undo history, never seen by agents.
   - The view does not move, unless some of the focused tables are out of it: it then flies to
     show them all, as Shift+2 does, never zooming in.
10. Home and the Table tab have the **Focus** button (an icon, "Focus on neighbours (F)" in its
    tooltip, pressed while the focus is on, its menu the depth).

### Path between two tables

11. **F with exactly two tables (or enums) selected** shows the **path** between them instead: the
    shortest chain of relations joining them, whatever the relations' directions; with several of
    the same length, the one whose tables' names come first in alphabetical order. The tables and
    relations of the path are drawn as they are, its relations in the accent and 1 wider;
    everything else is faded as by the focus. Escape ends it, as the focus.
12. **The side panel** shows the path above the selection's sections: "Path: 3 relations", then
    the chain, `invoice_lines.product_id → products.id`, `stock.product_id → products.id`, …,
    each table a link (a click selects it and flies to it; the path stays).
13. **No path**: the two tables stay selected, nothing is faded, and a toast says "No path between
    invoice_lines and audit_log".

### Search

14. **What Ctrl+F finds today on a Database page**: the bricks whose text holds the words, a table
    or enum being found by its **raw JSON**: "name" or "type" finds every table, and the result
    shows a line of JSON. This is replaced, for the bricks of role table (1) and enum (6), by a
    search of their **names**:
    - a table by its name, its columns by their names (and only them: not their types or notes);
    - an enum by its name, its values by their names;
    - a group by its name (its text is its name: unchanged).
      Accents and case are ignored, as everywhere in the search.
15. **The results**: each found name is one result, with its kind's icon (table, column, enum,
    value, group) and its label: `orders`, `orders.cust_id` with its type in grey, `order_status`,
    `order_status.shipped`, `Billing`; the words matched are marked. A column or value whose
    name matches shows one result even when its table's name matches too. Results on the **page
    open** come first, then by name starting with the words before name holding them, then the
    others; 20 of each kind of the search's lists (pages, bricks, notes) as today, the schema's
    results counted with the bricks.
16. **A result picked** opens its page, flies to its block and selects it, as for any brick; then:
    - a **column**: the column is selected (`selection()` = columns) and opened in the side panel,
      as a double click on its row does; a column hidden by its table's level is opened in the
      panel all the same (the board shows the table's `+n` pill pulsing once in the accent);
    - a **value**: the enum is selected and opened in the panel, the value's field focused;
    - a **group**: the group is selected.

### Agents

17. `edit_database` gains an operation **`detail`**: `{ op: "detail", tables: ["orders", …] |
"all", level: "full" | "keys" | "header" }`, which sets the levels and the sizes and re-places
    the relations' ends, as the board does. `read_whiteboard` gives each table's and enum's
    `detail` (omitted when full). Focus, path and search are the user's views: agents already
    read the whole schema.

## Technical requirements and design

### What is stored: the level is part of the table

A level is **saved in the table's definition**, not a view setting, because it changes the
block's box: the server bakes chunks and previews from the bricks' boxes, Arrange and the groups
lay out by them, the relations' ends are stored, and an agent reading the page must see the box
the user sees. A view setting would need every one of them to know the view.

- `TableDef` and `EnumDef` gain `detail: 'full' | 'keys' | 'header'`, written in the canonical
  form **after `columns`** (table) or **after `values`** (enum) as `"detail":"keys"` **only when
  it is not full**, and read as full when absent. Every definition saved today, the fixtures and
  the gallery stay as they are, byte for byte. The Rust model (`diagram_rules/model.rs`) mirrors
  it. The sessions adding keys to `TableDef` in parallel (lot 1) also add theirs after `columns`;
  `detail` stays last when they are merged.
- The **page's level** is not stored: Home's Detail sets every table's.
- **Focus and path are view state** in the engine (a `Set` of faded keys), like the hover; never
  in the history, the save or the live layer.

### Sizes kept in step in TypeScript and Rust

- One pure function in each language decides the rows shown: `shownColumns(table, related)` in
  `database-layout.ts` and `shown_columns` in `layout.rs`, `related` being the ids of the
  table's columns that are an end of a relation of the page. It returns the indexes shown, in
  order (all for Full, none for Header).
- `tableSize(table, measure, related)` and `table_size(table, related)` size the block from the
  rows shown and the header with its `+n` pill (measured in the flag's font). `rowTop`, `rowAt`,
  `columnAt`, `columnOfAt` and `rowUnder` take the shown rows (an index in the shown list), so hit
  testing, the hover and the relations' ends agree with the drawing.
- **Keys depends on the relations**, which live outside the table's text. So a table at Keys is
  sized again when a relation touching it is made, deleted or moved to another column:
  `followRelations` (front) adds the table's update to the same batch, and `edit_database`'s
  `relate` and `remove` (server) do the same. The definitions' cache keeps the shown rows by
  (definition, related) so nothing is parsed or computed per frame.
- The shared fixtures (`packages/contracts/fixtures/database-sizes.json`) gain cases at each
  level, with and without relations, checked by both test suites.

### Front

- **Drawing** (`board-blocks.ts`, `table-blocks.ts`, `board-texts.ts`, `text-layout.ts`):
  `blockLayout` lays out the rows shown and the `+n` pill; the zoom band and the level combine
  as item 7 says (`band = max(zoomBand, levelBand)`). The instances are written again only when
  the model, the band or the faded set change, as today.
- **Header anchoring under 20 %**: the arrow store gets the band from the renderer; on a change
  of band it re-places the relations' ends (header's middle under 20 %, the stored `at` above) and
  routes them again once; the routes of each band are kept until a relation or table changes.
- **Fading**: `BoardBlocks` gets a per-instance alpha (the instance's colour alpha, no new
  attribute), the block texts' layer a per-brick alpha through the tone, the arrow store a
  per-arrow alpha in its instances. The faded set is computed once per F, per widening, and when
  the schema's relations change while focused (a breadth-first walk over the page's relations:
  1 000 relations in well under 1 ms), never per frame.
- **Path**: a breadth-first search over the same adjacency, from one table to the other, its
  neighbours visited in name order so the path is the same each time.
- **Keys** on a Database page: `f` goes to the focus in `DATABASE_SELECTION_KEYS` (it is free on
  a Database page: `DATABASE_KEYS.f` is undefined), Alt+1..3 to the levels.
- **Ribbon** (`database-tab.tsx`, Home): the icons Detail (a menu: Full, Keys, Header, each an
  icon), Focus (a toggle with its depth menu). New icons in `ui/icons.tsx`: rows full, rows keys,
  header only, focus. No words in the ribbon: names and keys in the tooltips.
- **Side panel**: the table's and enum's level as three icon segments; hidden columns in grey
  with an eye-off icon; the path's section (item 12).
- **Search** (`ui/search-box.tsx`, `api/project.ts`): `Found.bricks` entries gain `kind`
  (`table`, `column`, `enum`, `value`, `group`), `label`, `column` (a column's id) and `value` (a
  value's index), and the request sends the page open (`&page=<id>`) to rank its results first.
  The pick calls the engine with the column or value to open (`openColumn` in `board-page.tsx`,
  as the ribbon's Edit does).

### Server

- `project::search`: the SQL prefilter on the folded text is kept (a definition holding the
  words somewhere); a brick whose text starts with `{"v":` and whose role is table or enum is then
  read (`diagram_rules/model.rs`) and matched on its names only, giving one result per name
  matched with its kind, label and column; one with no name matched is dropped (a match on a JSON
  key). The page given ranks first.
- `edit_database`: the `detail` operation; `relate` and `remove` resize the tables at Keys they
  touch; `read_whiteboard` gives `detail`.
- No migration: the level lives in the definitions' text.

### Performance

- **Bench** (`apps/e2e/bench/board.bench.ts`): a new Database scenario, the one the editor's spec
  asked for and that is not built yet, on a seeded page of **500 tables of 12 columns, 700
  relations, 30 enums, 20 groups**, measuring:
  1. opening the page (time to the first frame drawn whole);
  2. panning and zooming across the 50 % and 20 % bands at Full, then at Keys, then at Header
     (median frame, dropped share);
  3. Home ▸ Detail ▸ Keys, then Header, then Full: the batch's time (one undo step over 500
     tables and 700 relations) and the frame after it; then Ctrl+Z;
  4. dragging a table with 6 relations at Keys (median frame);
  5. F on a table, F three times (time to the faded frame), then a path between the two tables
     farthest apart;
  6. `GET /v1/search` for a column name present in 40 tables (server time).
     Targets: 16.7 ms median frame and under 1 % dropped in 2 and 4; under 100 ms for a level
     change of the whole page (3); under one frame for focus and path (5); under 50 ms for the
     search (6).
- The 1 000 000-brick scenarios are unchanged: no Database page in them, no format changed. A
  board with no Database page pays nothing (no faded set, the band test already made).

## Acceptance criteria

1. A table at Keys shows its keys and its relations' columns, with `+n`; at Header its header
   with `+n`; its box fits what it shows, in the front and in Rust alike (the shared fixtures).
2. Relations stay on their columns at Full and Keys and join the header at Header and under 20 %
   zoom; a relation made to a hidden column of a table at Keys shows that column.
3. Home ▸ Detail sets every table of the page in one undo step; the selection's tab and the side
   panel set the selected ones; a new table is Full.
4. F fades what is beyond 1 relation of the selection, F again widens, Escape ends it; nothing is
   saved or undone by it.
5. F with two tables selected draws the shortest path and lists it in the side panel, or says
   there is none.
6. Ctrl+F finds tables, columns, enums, values and groups by name (never by a JSON key), the page
   open first; a column picked is selected and opened in the side panel, even hidden.
7. `edit_database`'s `detail` works and `read_whiteboard` gives the levels.
8. `pnpm check:full` passes; the bench passes, with the new Database scenario.

## Out of scope

- One model drawn on several pages (another spec, lot 2).
- New modelling objects (indexes, checks, schemas, views…: lot 1) and design checks (lot 3).
- Hiding chosen columns one by one (a per-column "hidden" flag): the levels are the only rule.
- A minimap, saved views or named layouts of a schema.
- Fading the page's notes, texts and drawings in a focus.
- Importing or exporting a schema in another format (rejected).

## Open questions

Answered by the user on 2026-12-13:

1. **Under 20 % zoom the relations join the headers** (item 8), as `database-tables.md` item 11
   said; the card hugs its header.
2. **Keys does not show the not-null columns**: keys, unique columns and relations' columns only.
3. **A hidden column found by the search opens in the side panel only**: the table's level is not
   changed by a search.
4. **F is the one key** for the focus (one table) and the path (two tables).

## Validation

- Unit tests (front): `shownColumns`, `tableSize` at each level against the fixtures; `rowAt`,
  `columnAt` on shown rows; `followRelations` resizing a table at Keys when a relation is made
  or removed; the faded set at depths 1 to 3 and All; the path (shortest, stable, none).
- Unit tests (Rust): `shown_columns`, `table_size` against the same fixtures; the search on
  names (a JSON key never found; kinds, labels, the page first); `edit_database` `detail`.
- E2E (`board-database.spec.ts`): use case 1 (page to Keys, one undo); a relation kept on its
  column at Keys and on the header at Header; F, F, Escape; a path between two tables of the
  gallery's Data model; Ctrl+F `id` picks a column and opens it in the panel.
- Look at it in the running app (the `run` skill) on the gallery's Data model and on a seeded
  page of 500 tables: zoom from 10 % to 150 % at each level, as the user would, without `?stats`.
- `pnpm bench -- -g database`, then the whole bench; `pnpm bench:baseline` if accepted.

## As built

- **A table's width is that of Full at every level**, computed from all its columns plus room
  for the `+n` pill. Only the height changes, so a level change never moves a relation's side.
- **`linked` is stored in the definition** (`"detail":"keys","linked":[ids]`, after `columns`),
  rather than computed from the page's relations at draw time. This keeps the rows shown a pure
  function of the text: in both languages, for the fixtures, for undo and for the chunks the
  server bakes. It is kept up to date by the engine when relations change (`followRelations`)
  and by `edit_database` (`keep_linked`). A table resized this way does not refit its group:
  only `setDetail` does.
- **An enum has two levels**: Keys is written and drawn as Name only.
- **Ribbon**: Home's Detail is three icon buttons (Full, Keys, Name only) and a Focus toggle,
  not a menu. The level is applied to the selection, or to the whole page when nothing is
  selected, as with Alt+1/2/3.
- **Fading**: blocks are veiled by a white mesh drawn at their text's depth. Faded relations
  are drawn at 15 % opacity (arrow flag 64), and a path's relations in the accent colour. The
  veil does not yet cover a group's tab.
- **Panel**: the focus and path section sits above what is selected. The path lists its steps
  as `table.column → table.column` links; a link selects its table alone and flies to it.
- **Search**: the server's `search_from` reads the tables and enums whose text holds the words
  and matches each name on its own (a column on its name, not on its table's). The schema's
  results come first: the open page's, then names starting with the words, then by label.
  A group is labelled as such. A picked value selects its enum; it does not focus the value's
  field.
- **E2E** is in its own file, `board-database-detail.spec.ts`, on a schema drawn by an agent,
  so as not to add to a file other features share.
- **Bench**: one scenario on the 10k stand. An agent draws the schema on a page made for the
  run and deleted after it. It measures panning and zooming at each level, the level keys, F
  twice, and the server's search for a column name held by every table.
