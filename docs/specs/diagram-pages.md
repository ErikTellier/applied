# Diagram pages: pages locked to a type of diagram, with its tools and its checks (Database first)

## Status

Approved (2026-12-13). Database built in part: see As built.

## Depends on

- `notebook.md`, `notes.md`: sections and pages, a page's **kind** (`whiteboard`, `note`), Add
  page's split button, the page's own history.
- `ribbon-unified.md`, `selection-tab.md`: the ribbon (File, Home, View, the fixed bar of tools,
  the violet tab of the selection), its commands as a table (`ui/ribbon/commands.ts`).
- `container-layout.md`, `frames.md`: a frame that lays its children out in a column, a row or a
  grid and hugs them; its contents move with it.
- `arrows.md`, `arrow-heads-and-curves.md`, `free-anchors.md`, `routing-around-bricks.md`: the
  arrows' ends on a brick's side, the crow's feet (`HEAD_ONE` … `HEAD_ZERO_OR_MANY`), the elbows.
- `auto-layout.md`: tree, layers and radial layouts of a frame's linked children.
- `mcp.md`: the agents' tools and their journal.

## Objective

The whiteboard can draw almost any diagram, but nothing knows what is drawn: a table of a database
is a box of text, a relation is a line between two places, and a typo, a missing key or a relation
to a column that no longer exists goes unseen. Drawing one takes a dozen steps where it should take
one.

A **diagram page** is a page of the notebook created with a **type of diagram** (Database,
Sequence, Class, C4…) and locked to it. The type brings:

- **its tools**, where every page has them: in Home (Table, Relation…) and in the selection's
  tab (a table's, a column's, a relation's commands), icons only, each undoable in one step;
- **roles** for the bricks and arrows it makes (a table, a column, a relation), so the page knows
  what each one is;
- **rules**, checked as the page changes. A broken rule is **marked, never blocks**: the brick is
  outlined, the problem is listed in a panel, and the user goes on drawing;
- **its agents' tools**: an agent builds a database by saying "a table with these columns", reads
  the problems, and fixes them.

The engine stays the same: a type is a description (its roles, its commands, its rules), not a new
editor. Everything else on the page is still a whiteboard: notes, texts, shapes and free arrows
stay allowed as **annotations**, which the rules ignore.

This spec builds the foundation, and **Database** as the first type, to prove it. The other types
follow, a spec each, family by family (open question 6): Flowchart, Mind map, Sequence, Use case,
Class, Activity, Component, State, Object, Deployment, Timing, Network, Syntax (EBNF), Infrastructure,
Architecture, C4.

## Use cases

1. **Start a database.** In "Shop", the user clicks Add page ▾. The **New page** window shows every
   type of page in families: Pages (Whiteboard, Note), Data (Database, Class, Object), Behaviour,
   Systems, Text; only the built ones can be picked, the others show "Soon". They pick Database;
   the page "Untitled database" opens with its title selected, an empty board and a hint in its
   middle: "Table (T) or describe it to an agent". Home shows the Database tools where a
   whiteboard has its shapes: Table, Relation, Enum, Table group.
2. **Make a table.** They click the Table icon in Home (or press T) and click the board: a table
   "table_1" appears, its header coloured, with one column `id` `uuid` and its key icon, its name
   selected. They type "customers", Enter: the cursor goes to a new column line. They type
   `email text unique`, Enter, `name text`, Enter twice to leave. Each line becomes a row: the
   name at the left, the type at the right in grey, the flags as small icons. The table grows as
   its frame hugs its rows.
3. **Relate two tables.** They make "orders" with `customer_id uuid`. They pick the Relation icon
   (R) and drag from the row `customer_id` to the row `id` of "customers": an elbow arrow with a
   crow's foot at orders and a bar at customers joins the two rows, and `customer_id` shows a link
   icon. Hovering or selecting the relation highlights it and its two rows, as in the DBML tools.
   Moving either table keeps the arrow on its rows.
4. **See a problem.** They delete the row `id` of "customers". The relation now ends on nothing
   it can join: its arrow turns red, the table "customers" gets a red
   corner mark, and the status bar of the page says "2 problems". A click opens the **Problems**
   panel: "customers has no primary key", "orders.customer_id refers to no column". A click on a
   problem flies to it and selects it. Undo puts the row back; the marks go.
5. **Change a cardinality.** They select the relation: the selection's tab, named "Relation",
   shows each end's cardinality (one, many, zero or one, zero or many), Swap, Optional and Make a
   join table. One click sets a head.
6. **Arrange.** Arrange every table (Home) lays the tables out by their relations (layers, left to right),
   in one undoable step.
7. **Group and enumerate.** They select "payments" and "refunds" and click the Table group icon:
   a tinted area titled "Billing" holds them and moves with them. The Enum icon makes an enum
   "order_status" with its values (`new`, `paid`, `shipped`); typing `status order_status` in
   "orders" shows the type in the enum's colour, and the warning "order_status is not a PostgreSQL
   type" never comes.
8. **Annotate.** They add a note "Archived orders move to cold storage" beside "orders" and a free
   arrow to it. Neither is checked or counted.
9. **Ask an agent.** In Claude: "Add a table of payments to the Shop database, each payment for an
   order". The agent calls `edit_database` with a table and a relation; the page shows them, laid
   beside "orders", and its journal line can be undone from the Agents panel. It then calls
   `check_page` and reads "0 problems".
10. **Open an old project.** Its pages are whiteboards and notes, as before. A diagram page opened by
    an older version of applied is refused with "Made by a newer version of applied" (open question
    7).

## Key functionality

### The foundation (every type)

1. **The kind `diagram` and its type.** `page.kind` takes `diagram` besides `whiteboard` and `note`;
   a diagram page carries `diagram`, its type's id (`database`), set at its creation and never
   changed, and `settings`, its type's options (Database: the dialect). A type unknown to this
   version (a project from a newer one) opens read-only, with a bar: "This page's type needs a newer
   applied".
2. **Creating a page: one chooser for every type.** Add page ▾, the Pages list's header menu, and
   the section's and the page's menus' "New page…" and "New subpage…" open the **New page**
   chooser (it replaces today's small Whiteboard / Note menus). It is two things (the canvas's boards D and E, chosen
   on 2026-12-13):
   - **A menu** (D), opened where the hand is, no window: Whiteboard and Note; under "Used lately", the last two types created in the project; then one line per
     family (Data, Behaviour, Systems, Text) with its count, each opening its submenu of types;
     last, "Every type, with pictures…".
   - **A window** (E), opened by that last line: the families in a rail at the left (All first,
     with their counts) and a search field above them; at the right, a card per type of the family
     chosen, with a picture of such a page, its name and its line; under them, the chosen type's
     description (what Home gets, what the page checks); Cancel and Create page.

   Both list **every type of page** in families: Pages (Whiteboard, Note), Data (Database, Class, Object), Behaviour (Flowchart, Activity, State,
   Sequence, Use case, Timing, Mind map), Systems (Component, Deployment, Architecture,
   Infrastructure, Network, C4), Text (Syntax). Each has its icon, its name and one line; the built
   ones can be picked, the others say "Soon". The arrows move the choice, Enter or a click creates
   the page, titled "Untitled <type>", in the section shown, and opens it; the choice starts on the
   type of the page shown. "+ Add page" and Ctrl+Alt+N still add a page of the shown page's
   type at once, without the window.

3. **The page.** It is a whiteboard (the board, its tools, its zoom, its history) whose ribbon has
   **no tab of its own**: the tabs stay File, Home, View and the selection's, as on every page. The
   lists show the type's small
   icon before the page's title. The empty page shows the type's hint in its middle.
4. **Roles.** A brick and an arrow carry a `role`: 0 for none (an annotation), or one of the type's
   roles (Database: table, table name, column, relation, group, enum, enum value). Roles are set by the type's tools, kept through copy,
   paste, duplicate, undo and redo, and lost when pasted onto a page of another type (the brick
   stays, as an annotation). The inspector shows the role in the selection tab's title ("Table",
   "Column", "Relation") instead of "Frame" or "Shape".
5. **The type's commands, where every page has them, icons only.** They are rows of the commands'
   table, shown only on pages of that type (`pages` and a new `diagram` field), each an **icon
   button with no words**: its name and its key in its tooltip and its `aria-label`; groups
   separated by a thin line, with no caption. They go where a whiteboard's go:
   - **Home**: the type's tools first, where a whiteboard has its shapes and links; then the
     annotations' tools (Note, Text, Pencil); then the media (Icon library, Image); then what acts
     on the whole page; a setting with several values (the dialect) is an icon with a short badge
     ("PG") opening a small menu; the Problems icon with its count, at the line's right.
   - **The selection's tab**, named after the role selected ("Table", "Column", "Relation"),
     laid out as `selection-tab.md` has it: the role's own commands, its look, its text, More,
     then Arrange pinned at the right.
   - The tool button of the fixed bar lists the type's tools first, then the annotations'.
     Each command is one step of the page's history.
6. **Rules and marks.** A type's rules read the page's bricks and arrows with their roles and give
   **problems**: a severity (error or warning), a message, and the bricks and arrows it is about.
   They are checked by the server after each saved change of the page (a few milliseconds for a
   page of a thousand tables), and given with the page's description. A brick or arrow with a
   problem is outlined in red (an error) or amber (a warning), and a table gets a small mark at its
   top right; the marks are drawn by the overlay, not baked into the chunks. Nothing is ever
   refused for a rule.
7. **The Problems panel.** The status bar of a diagram page shows "No problems" or "n problems"
   (red if an error); a click opens a panel at the right listing them by brick, each line a click
   that flies to it and selects it. The panel closes with Escape or its ×.
8. **Agents.** `create_page` takes `kind: "diagram"` and `type`. `outline` gives a page's type.
   `read_whiteboard` gives each brick's and arrow's role. A new tool `check_page` returns the
   page's problems. Each type adds one tool of its own to edit it at its level (Database:
   `edit_database`), which agents are told to prefer to `edit_whiteboard` on its pages.
9. **The look.** Problems' red is
   the board's red (`#E5484D`), the warning's amber `#F5A524`; the outline is 2 px outside the
   brick, the mark a 12 px disc with "!".

### Database, the first type

The look follows the DBML tools (dbdiagram and its kind), which read best at a glance; applied
draws it, the user never writes DBML.

10. **A table** is a frame with the role `table`, laid out in a **column** (gap 0, padding 0,
    children full width), and hugging its rows. Its first child is its **header**, a brick with the
    role `table name`: the table's name in white, bold, on the table's **colour** (a band of the
    palette, Blue by default, set from the Colour icon). The others are its **columns**: a brick
    each, the role `column`, white, 30 high, a thin line between them. A table is moved, coloured
    and deleted as a frame; its rows follow. Its corners are rounded and it casts the board's soft
    shadow.
11. **A column's line** is written as text, so it is typed fast and read by people and agents
    alike: `name type [flags] [-- note]`, separated by spaces; the flags are `pk`, `unique`,
    `null` (a column is not null unless it says `null`), `default <value>`, `increment`. It is
    shown as a row of the DBML tools: before the name, a **key** icon (`pk`) or a **link** icon
    (the start of a relation, its foreign key, set by the relation, never written); the **name**
    at the left; the **type** at the right, in grey, followed by `?` when the column may be null;
    small icons after it for `unique` (a ◇ mark), `default` and `increment`, and a **note** icon
    when the line has a note, which shows in a tooltip. The plain line comes back when the row is
    edited (double click, or Enter on a selected row).
12. **A table group** is a frame with the role `group`, holding tables: a rounded area tinted with
    its colour (light), its name at its top left in the colour. Tables dropped into it join it,
    dragged out leave it; it moves with them. Made from the Table group icon around the tables
    selected.
13. **An enum** is a frame with the role `enum`, drawn as a small table: its header with an enum
    icon and its name, then its values, a brick each (the role `enum value`), one word per line.
    A column whose type is an enum's name shows its type in the enum's colour, and hovering it
    highlights the enum.
14. **Highlight.** Hovering or selecting a relation draws it thicker in the accent and tints its two
    rows; hovering a row tints every relation of that row and the rows at their other ends;
    selecting a table dims the tables it is not related to (to 40 %), until the selection is
    cleared. These are overlays: nothing is saved.
15. **Typing.** In a table's header, Enter goes to its first column; in a column, Enter adds a new
    column under it and goes to it, Enter on an empty column leaves it (and deletes it), Tab and
    Shift+Tab go to the next and previous column, Alt+↑ and Alt+↓ move a column up and down, and
    Backspace on an empty column deletes it and goes to the one above. The type after a name is
    completed from the dialect's types (a list under the line).
16. **A relation** is an arrow with the role `relation`, from a column to a column (usually the
    `pk` of another table), each end on the side of its row nearer the other table (west or east),
    an elbow routed around the tables. Its heads say its cardinality, set from the Relation group:
    one to one (`ONE` → `ONE`), one to many (`ZERO_OR_MANY` or `ONE_OR_MANY` at the many side →
    `ONE`), many to many (refused as a relation: "Make a join table" offers to make one). Optional
    or required sets the zero. Moving a table or reordering its columns keeps the ends on their
    rows' sides (they are anchored to the rows).
17. **Database's commands** (the canvas's second row draws every line; each is an icon, its
    tooltip given here):
    - **Home**: Select (V), Hand (H) · Table (T), Relation (R), Enum (E), Table group (G) · Note
      (N), Text (X), Pencil (P) ▾, the annotations · Icon library (I), Image · Arrange every table
      (Shift+A: layers by the relations, left to right), Fit every table to its columns · Dialect
      (an icon with its badge: Generic, PG, MySQL, SQLite; it sets the types offered and checked)
      · Problems (its count in a red badge, opening the panel), at the right.
    - **Table** (a table selected): Add column (C), Keys first, Fit to its columns · its header's
      colour (five swatches and the palette) · its name's size · More: its note · Arrange.
    - **Column** (one or more columns): Primary key (K), Unique (U), May be null, Auto increment,
      Default value (a small field), Move up (Alt+↑), Move down (Alt+↓) · More: its note ·
      Arrange.
    - **Relation**: Start ▾ and End ▾ (one, many, zero or one, zero or many), Swap ends, Optional,
      Make a join table, Route ▾ (elbow, straight) · its colour, Thin, Thick · its label · More ·
      Arrange.
    - **Enum**: Add value (Enter), Sort the values · its colour · Arrange.
    - **Table group**: Ungroup the tables, Arrange its tables · its tint · Arrange.
    - Several roles selected: what they share, as for a whiteboard's several kinds.
18. **The rules** (each a message as written here):
    - error: "Two tables are named <name>"; "<table> has two columns named <name>";
    - error: "<table> has no primary key";
    - error: "<table>.<column> has no type"; warning: "<type> is not a <dialect> type" (an enum's
      name counts as a type);
    - error: "Two enums are named <name>"; warning: "<enum> has no values";
    - error: "<table>.<column> refers to no column" (a relation with an end on nothing: its row was
      deleted, or the end was dragged off);
    - error: "<a> and <b> do not have the same type" (a relation between columns of other types);
    - warning: "<table>.<column> refers to <other>.<column>, which is not a key" (neither `pk` nor
      `unique`);
    - warning: "<table> has no columns";
    - error: "A relation must join two columns" (a relation whose end is not on a column).
19. **The agents' tool `edit_database`** takes a page and a list of operations: `add_table` (name,
    columns as lines, colour, x and y or placed beside the others), `add_column`, `rename`,
    `remove`, `relate` (from `table.column` to `table.column`, cardinality), `add_enum` (name,
    values), `group` (a name and its tables). Tables and columns are named, not
    numbered: agents never compute geometry. It returns the ids made and the page's problems.

## Technical requirements and design

### Data (server and contracts)

- **Migration**: rebuild `page` (SQLite cannot widen a CHECK) with `kind IN ('whiteboard','note',
'diagram')`, and add `diagram TEXT` (the type's id, NULL on other kinds) and `settings TEXT`
  (JSON, `{}` by default). `PAGE_COLUMNS`, the page's JSON, `create_page`, `restore_page` and
  `NotebookPage` carry them; `update_page` accepts `settings`, never `kind` nor `diagram`.
- **Roles**: a `role` column (u8, 0 by default) on `brick` and on `arrow`; `role` in `BrickFields`
  and `ArrowFields`, in the bricks' columns (`Bricks.role: Uint8Array`), in the chunk (version 18)
  and in the arrows' snapshot. The contracts check only its range; a role's meaning is its type's.
  Shared fixtures for both languages, as for every field.
- **Types as data**: a type is a description in both languages, written once each:
  `packages/contracts/src/diagram-types/<type>.ts` (its id, name, family, roles' ids and names,
  hint) and `crates/applied-contracts/src/diagram_types/<type>.rs` (the same ids). The front adds
  its commands; the server adds its rules. A fixture lists every type's ids, checked by both
  suites, so the two never drift.
- **Rules run on the server**, once, in Rust (`crates/applied-server/src/diagram_rules/`): after a
  batch touching a diagram page, its rules run on that page's region (the bricks and arrows of the
  region, read through the existing partial indexes) and their problems are kept in memory by page
  revision; `GET /v1/pages/{id}/problems` gives them with an ETag, and the board's description gives
  each diagram page's count. The front asks for them when the page's revision changes. Rules are
  pure functions of the page's bricks and arrows, unit tested without a server.
- **Columns parsed once**: `parse_column(text) -> Column { name, type, pk, unique, null, default, increment, note }`
  in Rust and TS (the front needs it for the line's look and the completion), with shared fixtures.

### Front

- `PageKind` gains `diagram`; `board-page.tsx` stops treating "not a note" as a whiteboard: a
  diagram page is a whiteboard plus its type (`diagramType(page)`), so the third kind cannot fall
  through by mistake.
- The tabs stay `File`, `Home`, `View` and the selection's. A command row gets `diagram?:
string`; `commandsOf(tab, kind, diagram)` filters on it, so Home on a Database page shows the
  type's tools in place of the shapes. The selection's tab takes its name and its line from the
  role selected (`selection-tab.md`'s kinds gain the roles). The type's
  actions are handled by the type's module (`board/diagrams/database.ts`) rather than the `switch`
  of `board-page.tsx`: each returns the changes of its step, applied by `history.apply`.
- The column's look (name, grey type, pills, icons) is drawn by the board's text: the line's parts
  are spans of rich text the column brick holds (`rich`), made from its parsed line when it is
  written. The text kept is the plain line.
- The New page chooser is a component of `ui/` a menu and its window
  (`new-page-menu.tsx`, `new-page-window.tsx`), its icons small SVGs, its list the page kinds and the diagram types' descriptions.
  It replaces the kinds' menus of `notebook-lists.tsx`.
- Database's icons are drawn in the ribbon's icon set (`ui/ribbon/icons`), 16 px strokes.
- Marks: a layer of the selection overlay (`selection-overlay.ts`), drawn only for the bricks on
  screen, rebuilt when the problems or the view change, never per frame.
- The Problems panel: `ui/problems-panel.tsx`, beside the inspector's place.

### Performance

- Nothing changes on a whiteboard or a note: roles are one byte a brick, 1 MB at 1 000 000 bricks
  (measured by the bench's memory scenario, `1m-memory`).
- Rules run on the changed page only, after the batch is saved, off the request (the answer does
  not wait for them). Target: under 10 ms for a page of 1 000 tables and 10 000 columns; a bench
  scenario measures it.
- The marks of a page of 10 000 problems draw at the board's 16.7 ms median frame.

## Acceptance criteria

1. Add page ▾, then Database in the chooser, creates "Untitled database" and opens it with the
   hint shown and Database's tools in Home; the lists show its icon. The chooser lists the 17
   types and Whiteboard and Note, which create the pages they create today.
2. Table (T), then typing a name, Enter and three column lines, makes a table of four rows hugging
   them, in one undo step for the table and one per line typed.
3. A relation dragged from a column to another table's `pk` column joins their rows' sides with an
   elbow, crow's foot at the many side; moving either table and reordering the columns keep it on
   its rows.
4. Deleting the target's `pk` row marks the relation and the table in red within a second, the
   status bar says "2 problems", the panel lists both, a click flies to each; undo clears them.
5. Each rule of item 18 has a server unit test (a page that breaks it, one that keeps it).
6. A note and a free arrow on a database page are never checked nor counted.
7. Copy and paste of a table onto the same page keeps its roles and its rows; onto a whiteboard,
   the bricks stay and lose their roles.
8. An agent through MCP makes three related tables with `edit_database`, reads `check_page` → 0
   problems, and the Agents panel undoes the whole step.
9. A project made by v0.2.2 opens unchanged; its pages are whiteboards and notes.
10. `pnpm check:full` passes; the bench passes at 1 000 000 bricks with the role column, within the
    baseline's tolerances.

## Out of scope

- The other types: a spec each, after this one (open question 6).
- SQL: generating `CREATE TABLE` from a page, or a page from SQL (applied is self-sufficient: no
  import or export, see the research's decision).
- Turning a whiteboard into a diagram page, or changing a page's type.
- Rules a user writes; turning a rule off.
- Indexes, views, check constraints, schemas, a table's note (Database's second step).
- Typed frames inside a whiteboard (a database drawn in a frame of a free board): typed pages only.

## Open questions

1. **Where the rules run.** Proposed: on the server only, in Rust, so agents and the window see the
   same problems from one implementation; the marks come a few milliseconds after a change. The
   other way (in TS, in the front, at each change) marks at once but needs the rules written twice.
2. **A column as text or as fields.** Proposed: a line of text (`email text unique`) parsed by both
   sides: fast to type, read as is by agents, no new fields. The other way (name, type, flags as
   separate cells) is stricter but slower to type and needs new brick fields.
3. **A table as a frame of rows, or one rich brick** (as the gallery's "Data model" draws them
   today). Proposed: a frame of rows, so a relation is anchored to its row and follows it when the
   columns are reordered; the gallery's panel is redrawn as a Database page.
4. **The status bar.** Diagram pages need a place for "n problems": proposed, a thin bar at the
   bottom of the board, left of the zoom pill, shown only on diagram pages.
5. **The whiteboard's shapes on a Database page** (Rectangle, Ellipse, Diamond, arrows): proposed
   no, in Home; Note, Text and Pencil stay as the annotations, and the tool button's menu still
   lists every tool for a free shape now and then.
6. **The order of the next types.** Proposed by family, each reusing what the one before built:
   Class and Object (tables of members, as Database); Flowchart, Activity, State, Use case (shapes
   and the layers layout); Sequence and Timing (lifelines, free anchors); Mind map (radial);
   Component, Deployment, Infrastructure, Architecture, Network, C4 (nested boxes and icons, C4's
   levels as portals); Syntax (EBNF railroads, its own layout).
7. **An older applied opening a project with diagram pages.** Proposed: the page list shows them,
   opening one says "Made by a newer version of applied"; nothing else of the project is touched.
8. **The New page chooser's form.** Decided: D, a menu with a submenu per family and the last
   types used, its last line opening E, a window with a family rail and a picture of each type.

## Validation

- `pnpm check:full`, with the new unit tests (rules, column parsing, the types' fixture) and e2e
  specs: `board-diagram-pages.spec.ts` (the New page chooser with every type, Home's tools, the hint), `board-database.spec.ts` (tables,
  columns, relations, problems, panel, copy and paste), the MCP's tests for `edit_database` and
  `check_page`.
- In the running app: the use cases above, by hand, and a trial with Claude building a shop's
  database through MCP.
- `pnpm bench` whole (the role column touches every chunk), then `pnpm bench:baseline` if accepted.

## As built

Differences from the design above, and what is not built yet:

- **Rules run on demand.** `GET /v1/pages/{id}/problems` checks the page when it is asked, rather
  than after each saved change; the page asks again each time its changes are saved. No bench
  scenario measures the rules yet.
- **The type catalogue is the front's** (`apps/web/src/diagrams/types.ts`): the 17 types and their
  families, Database alone ready. The server knows the types by id only.
- **The ribbon.** Home's Table group comes after Enum. Arrange every table (Shift+A) and Fit every
  table to its columns are Home's Arrange group. The dialect is four buttons, each a cylinder with
  its badge (SQL, PG, My, Lite), the page's one pressed, rather than one button and its menu.
  Shift+A arranges the tables on a Database page, in place of wrapping the selection in a layout.
- **The look.** A table's header is a pastel band of its colour with its name in the colour,
  rather than white on the colour; its name is always bold, by its role, whatever its text's
  markers. A column shows its name (bold for a key) and its type at the right in grey; the type is
  cut only when it overflows half the row. The key, link, unique, default, increment and note
  icons and the `?` of a nullable type are not drawn yet; the selection's tab shows the flags.
- **Marks.** A brick with a problem is outlined 2 px outside in red or amber; a frame with a role
  (a table, an enum, a group) gets its disc with "!" at its top right; an arrow with a problem is
  drawn over in the colour, 3 px at 70 %. The marks are a layer of the selection overlay, drawn
  again when the problems, the view or the bricks change.
- **Typing.** Enter at the end of a header, a column or an enum's value adds the next row after it,
  its text open. Tab, Shift+Tab, Enter or Backspace on an empty row, and the types' completion are
  not built.
- **Relations.** The Relation tool sets the two ends on the sides of their rows that face each
  other, at their middles; Arrange every table sets them again. Moving a table by hand keeps the
  ends on their rows but does not swap their sides. Many to many (Make a join table) and Optional
  are not built.
- **Arrange every table** lays the page's tables and enums in Layers, left to right, a table
  before those that refer to it (the auto layout's rule, `arrangeGraph`), the whole kept at their
  top left corner; tables in a table group are left where they are.
- **Fit** draws a table in to its widest row (its name and its type whole), 160 at least, on the
  grid of 8. **Keys first** moves the key columns under the header, the others in their order.
- **The gallery's Data model** (`pnpm seed --kind diagrams`) is a Database page in PostgreSQL:
  its eight tables, two enums, the Catalogue group and seven relations are made by
  `edit_database` once the gallery is seeded (`gallery.rs`), each table right of the one it refers
  to, with no problem; its note stays an annotation.
- **Not built yet:** the highlight of item 14, a column's type in its enum's colour, Default value,
  a row's note, Sort the values, a group's Arrange its tables, the name's size; the bench with the
  role column (acceptance criterion 10) has not been run.
