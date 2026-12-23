# Database diagram: a page where a database's tables are drawn, explained and followed

- **Status:** Approved by the user on 2026-12-23, with look A (a coloured header) of the drawings:
  https://claude.ai/artifact/Fp1Z8qXBbBLJMgSEH4U2Yk
- **Extended by the user's word on 2026-12-23**, after a reading of real databases of theirs: relations on several
  columns, schemas, rules of a table, the condition of an index, named types, and links the database does not guarantee.
- **New look approved by the user on 2026-12-23** (step DB6), in place of look A: https://claude.ai/artifact/4mKBqk9REoM75gyUuKeAn9
- **What it adds, plainly:** a third kind of page beside Whiteboard and Variables, named **Database**. It shows
  tables, their columns and the relations between them, as dbdiagram does, but everything is made with the mouse and the
  keyboard: there is no code to write, read or copy, anywhere.
- **Not to be confused with** `database.md` (Tables: a spreadsheet-like page), set aside for later.
- **Depends on:** `variables-pages.md` (a page has a kind), `whiteboard-shell.md` (tree, dock, inspector), `arrows.md`,
  `mcp.md`.
- **Taken up from:** the database editor built then removed on 2026-12-13 with the version 1.0 of the whiteboard
  (`24c1ddd3`, `a930f048`, `33be6d65`; its ten specs are in git). What the user had decided then still holds. The editor itself was good; its base was not:
  it dressed up the whiteboard's blocks instead of having its own (said by the user, 2026-12-23).

## Objective

The user wants one document that holds what they know of a project, followed while agents build it. The database is where
a drift costs the most, so its page comes first. It must answer at a glance: which tables exist, what each is **for**,
how they hold together, and what was decided about them.

A diagram that only repeats names and types is not enough: a table and a column each carry a sentence that says why they
are there, and that sentence is as easy to write and to read as the name.

## Use cases

1. The user designs the orders of a shop from nothing: three tables, their columns and two relations in two minutes,
   hardly leaving the keyboard.
2. They ask an agent to draw the existing database of a system at work. The agent reads it with its own means and fills
   the page through the MCP; the user arranges it, and writes what each table is for.
3. Six months later they open the page, search `customer_id`, see every table that has it, and read why `orders` keeps a
   copy of the address.
4. Before a change, they add the table to come, marked **Planned**, and give the page to the agent as the reference.
5. On 80 tables, they show the keys only, then light up one table and what it is tied to.

## Key functionality

### The page

1. **New page offers "Database"**, with its own icon in the tree. A project may have several.
2. **It is a board:** same moves, zoom, undo, copy, notes, texts, pencil and page cards as a whiteboard. Free objects are
   allowed beside the tables and are never counted as part of the database.
3. **The dock's tools** become Table (T), Relation (R), Enum (E) and Group (G), in place of the shapes. Icons only.

### Tables and columns

4. **A table is a brick of the whiteboard, of a type of its own**, that answers to the hand. Pointing at it lights up the
   row under the pointer, shows the grip that moves it, the two handles that start a relation and a button that adds a
   column. It is dragged, copied and deleted whole. It shows its name above its card and a row per column: an icon,
   the name, the type, and marks for "may be empty" and "unique". What it is for is said in the inspector and in the card
   shown on hover, never in the table. Its size follows its content.
5. **Every text is written where it is read:** a double click on the table's name, a column or a type. In a
   column, the name, Tab, the type picked from a list as it is typed, Enter: the
   next column. Never a line of text to be parsed.
6. **The type list** is one list of SQL types, then the page's own, with no choice of database brand. Any other
   word is accepted.
7. **The switches** of a selected column are keys and buttons: primary key (K), may be empty (N), unique (U).
   Alt and the arrows, or a drag of the row, change the order.
8. **The inspector** has the rest: the description (what it is for), default value, length or precision, auto-increment, check, indexes of
   the table, colour, group, state.
9. **An enum** is a small block of its values; a column typed with it shows its name in violet, the page's own types' colour. **A named type** is a
   block like it: the type it is made of, its length, the rule its values keep, what it is for, its state. A column typed
   with its name shows it as it does an enum's, and the type list offers it.
   **A schema**, optional, is a field of a table, an enum and a named type, never a prefix of the name: it is shown small
   before the name, and two that differ by the schema alone are two.
   **The rules of a table** are named conditions over the whole table, each with what it is for, beside a column's own
   check; **an index may have a condition**, the rows it holds. The inspector shows both. Defaults, checks, rules and
   conditions are short expressions kept as they are written: they are never parsed, and nothing is generated from them.
10. **A group** is a tinted area with a name that holds tables and moves them.

### Relations

11. **Drawn by a drag** from a column to a table or to another column. Onto a table, it goes to its primary key. Dropped
    from a table's edge onto another table, it makes the linking column itself (`customer_id`, of the right type).
12. **Its ends stay on their columns** when tables move or columns change place, are renamed or folded. Its two ends say
    "one" or "many"; the inspector sets them, and what a deletion does.
    **It may join several columns**, as a foreign key on several does: an ordered list of pairs, and still one line, that
    ends on the rows of the last pair.
    **It may be "not enforced":** two columns of the database whose foreign key was left out on purpose. It is drawn
    dotted, and has no "what a deletion does".
    **A page holds one database** (decided by the user, 2026-12-23), and databases have no relations between them: an id
    that comes from another database is opaque there, an ordinary column whose "what it is for" may say what it
    identifies. A group is then a domain, or a schema, of the page's database.
13. **Hovering or selecting** a table, a column or a relation lights up what it is tied to and dims the rest.

### Reading a large one

14. **Three levels for the page:** everything, keys and links only, names only; one table may differ from the page.
    They are chosen in the page's panel, as are Arrange, the state shown and the marks.
15. **Arrange** places the tables by their relations, in one undo step.
16. **The project's search** finds tables, columns, enums and what is written about them, and goes there.

### Following the project

17. **A table or a column has a state:** In place (nothing shown), Planned (dashed outline), or To remove (faded, name
    struck). The page can show only one of them.
18. **The marks:** what is surely a slip is underlined and listed, and never blocks: two tables of the same name, a table
    without a key, a column without a type, a relation between two different types, a table nothing says the purpose of
    (this last one, listed but not underlined).
19. **Agents** have `read_database` and `edit_database`: the same objects, checks and undo as the user. They are told to
    fill "what it is for", and to say so when they do not know rather than invent it.

### Next, in a spec of its own: the gap with the real database

An agent gives the page what truly exists; the page shows what was added, changed or lacks, and the user accepts each
gap or refuses it, with the reason kept. This first spec prepares it (stable identities, states) and does not build it.

## Technical requirements and design

- **Page kind:** `page.kind` takes a third value by a migration. A database page has its region of the board, as a
  whiteboard does.
- **One brick per table and per enum**, of a kind of its own that draws itself, tells which of its parts is under the
  pointer and opens its own fields. It uses the engine for what every brick has (place, layers, selection, undo, saving,
  zoom), and never shapes, frames or texts of the whiteboard put together. Its structure in a definition of its own, never one brick per row. A column has
  an identity that is never given again, so relations, undo and the later comparison survive a renaming.
- **A relation is an arrow** with a definition naming its columns, two by two; the engine places its ends on their rows.
- **The definition is not the brick's text:** text has gained formulas and rich text since. It is a field of its own,
  checked by the server, written the same way on both sides, held by shared fixtures.
- **Take up, do not rewrite:** the definitions, sizes, drawing of the blocks, relation lanes and rules are read again
  from `24c1ddd3~1` and carried over where the engine still allows. The ribbon and side panel are not: the dock and the
  inspector replace them.
- **Loading:** the first script has 1 KB left under its 442 KB limit. All that is the page's own is loaded only when a
  database page opens, and its programs and texts follow the rules of the late frames work.
- **The example's page "Its data"** becomes a database page.

| Step | What is there at its end                                                                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DB1  | The kind, the definitions, their storage, undo and copy, the two MCP tools; schemas, rules, conditions, named types and links not enforced in all of these |
| DB2  | Tables, enums, named types and relations drawn, the schema before the name, a link not enforced dotted; moved, selected, lit up; the three levels          |
| DB3  | Everything edited: in place, by keys, by drags, in the inspector (rules, indexes' conditions, "not enforced", schemas, named types)                        |
| DB4  | Groups, arrange, search, states, marks; the example's page                                                                                                 |
| DB6  | The new look of the board, of the tools and of the panels; what the page's corner held, in its panel; no dark version                                      |

DB1 goes first; then DB2 and DB3 side by side where their files allow it; then DB4. DB5 is what real databases showed
(As built); DB6 comes after it.

### DB6: the new look

What the page does stays; how it looks changes, to sit in the application as the rest does. The approved drawing is
https://claude.ai/artifact/4mKBqk9REoM75gyUuKeAn9 ; where it and a component of the application differ by a detail, the
component is used.

- **A table:** a white card, a 1 px line, corners of 8, no shadow, no coloured header, no description. Its name stands above
  the card, after a small icon in the table's colour, its schema pale before it, its state's word at the right (Planned,
  To remove). Rows of 26, an icon first: key, link, else the kind of the type; violet for a type of the page.
- **The name is part of the brick.** The brick's box runs from the top of the name to the bottom of the card, so what
  tells, moves, selects or lays out a brick needs no exception: the name is met, dragged and written where it is seen, and
  two tables laid without overlap keep their names clear. Only the ring of the selection and the handles are the card's.
  A table shown by its name alone is a card with the name inside.
- **Groups:** a ground of 5 % of their hue, a line of 24 %, corners of 8. **Relations:** 1.25 px, grey, corners of 6; blue,
  1.5 px when lit.
- **From afar** (under 45 %): the card with its name inside, at a steady size, broken at "_"; the group's name steady above.
- **The dock's Relation tool** has its settings in a bar above the dock: how many rows at each end, enforced or not.
- **The page's panel** takes what the board's corner held: a section Tables (Shows, Only, Arrange) and a section To check,
  each line going to its place.
- **The panels** use icons for levels, states, rows and a column's switches, each named in its tooltip. "What it is for" is
  called Description.
- **No dark version:** the page does not offer it, and its cards are light on any background.
- **Pages already saved** are given their new sizes once, when the server opens the project, and what would then overlap is
  moved clear.

## Acceptance criteria

1. Use case 1 is done from an empty page with the keyboard and one drag a relation, in under two minutes.
2. No part of a table can be pulled away from it; a relation never leaves its column.
3. No SQL, DBML or other code is shown, asked for or produced by the page.
4. An agent draws a database of 40 tables through the MCP; the user undoes it in one step.
5. 200 tables of 15 columns: opening, moving and dragging a table stay at the screen's rate, by the bench.
6. A search finds a column by its name and by what is written about it.
7. A project of the version 0.4.0 opens and is unchanged; the first script stays under its limit.
8. `pnpm check:full` and `pnpm bench:merge` pass.
9. An agent draws the user's five databases (38 tables created by their migrations) through the MCP, with nothing of
   these kinds lost or falsified. Tried after DB4.

## Out of scope

- Any code: SQL, DBML, migrations, import or export of files.
- A connection from the app to a database: agents do the reading.
- Views, functions, triggers, partitions, row security: built once, then removed. Taken up only if missed.
- The same table shown on several pages.
- Naming advice and other design hints.

## Open questions

Answered on 2026-12-23 by the approval: the recommended answers are kept.

1. **Is "what it is for" shown under each table's name?** No, by the user's word on 2026-12-23 after seeing it: it is in
   the inspector and on hover (DB6). The first answer had been yes.
2. **States: are Planned and To remove enough?** Recommended: yes; "changed" comes with the gap.
3. **One relation dropped from table to table makes the column by itself?** Recommended: yes, it is the quickest way.

## Validation

- Unit tests of the definitions, sizes and rules, the same fixtures read by both sides.
- End-to-end: use case 1 by the keyboard, a relation that follows its column, undo of each edit, the levels.
- The page looked at in the app, on the example and on a real database of the user's.

## As built

### DB1: the kind, the data, saving, undo, copies and the MCP

- **Storage.** The migration `20270227000000_database_pages.sql` adds the page kind and its level, and one `definition`
  column to the bricks and the arrows. A table is a brick of shape 10; an enum and a named type are of shape 11, told
  apart by the kind of their definition; a group is a frame with a definition; a relation is an arrow with one. In a
  chunk the definitions take room only where a flag says there are some: a chunk without tables is the same bytes as
  before, and a page without tables fetches none of the page's code.
- **A definition** is JSON written one way by both sides (keys in one order, usual values left out), read strictly:
  whatever is not written that way is refused. `packages/contracts/src/board.database.ts` and
  `crates/applied-contracts/src/database.rs` are twins, held by `fixtures/database.json`.
- **Sizes and boxes** are `tableLayout`, `typeLayout` and `partAt` (`board.database-layout.ts`; the server has the sizes
  alone, `table_size` and `type_size`). Widths are counted from a table of letter widths, not measured, so both sides
  agree: a drawing clips to the box, and never sizes a block by itself.
- **Relations.** Deleting one column of a relation on several columns deletes the whole relation, as a database drops the
  constraint: half a key would say something false. An end is "one" by itself when its columns are held once (a unique
  column, the whole key, a unique index). A relation needs both its tables: deleting one deletes it.
- **Types are named, not numbered:** a column's type is a word. `namedAt` says which enum or named type it is of: the name
  with its schema, else the bare name when a single schema has it. A bare name that two schemas have is of neither.
  Renaming a type, or changing its schema, rewrites the columns and the named types that said it.
- **Slips are marks, never refusals,** given by `GET /v1/pages/{id}/database`: `noKey`, `sameName` (schema and name),
  `noType`, `typesDiffer` (a named type and what it is made of do not differ), `noPurpose`. The MCP does refuse to add a
  second table of one full name: later names in the same call would mean either.
- **The level of a page** is a setting of the page; the server gives the tables their new size, and undo sets the level
  back.
- **The linking column** made by a relation is `<table>_id` with the table's name in the singular (`customers`:
  `customer_id`); onto a key of several columns, one for each, a column of the same name and type being taken first.
- **The first script** had to give 1.4 KB back: Play's bar and the rulers are now fetched when first used.

### DB2: the drawing and the pointer

- **A block is painted once**, by the browser's 2D canvas at the very pixels it shows at, and drawn as one quad with its
  own texture (`table-paint.ts`, `block-picture.ts`). It is painted again only when its definition, its colour, its
  types, the theme or the fonts change, or once a zoom rests (90 ms, or past 2.2 times stretched), 4 ms a frame at the
  most. A page of 200 tables holds 4 MB of textures.
- **Three drawings by zoom** (two since DB6): every text from 45 %; from 20 %, the name written large and a bar a row; under it, the
  block filled with its colour and its name alone. Names grow as far as they have room when the board is reduced.
- **Dark** followed the page's background; there is no dark version since DB6.
- **Relations:** planned in dashes, not enforced in round dots, both in a dash and a dot. The pattern grows by steps as
  the board is reduced, so that the three never blend into a plain line. Drawn by the arrows' own shader.
- **What is lit:** a table lights its neighbours, their relations, the types of its columns and the rows that tie them; a
  column its own ties, or its whole table's when it has none, so that a pointer going down the rows does not make the
  board blink; a type the columns made of it; a relation its two tables and their rows. The pointer wins over the
  selection. It waits 120 ms before the rest is dimmed; the whiteboard's own objects are never dimmed.
- **The card** beside the pointer says in full what a table, a column, a value or a relation is for, with its state, its
  default and its check. It is not shown when the board already says it all.
- **The levels** were a switch at the board's corner, in the page's panel since DB6: three icons for the page, and under them, while
  tables are selected, a second line for these. The server resizes the tables and the page shows them once it hears of it: the
  relations are drawn on the rows at once meanwhile (`expect`, board/arrows.ts), nothing being saved from here.
- **No resize, turn nor connect handle** on a table, an enum or a named type, nor a turn handle on a selection with one.

**For DB3**, all in `engine.database.view` (`view.ts`): `pointed`, what is under the pointer (a block's `key`, its `part`,
the point from its corner; or a relation); `onPoint(listener)`; `partAtPoint(x, y)` for a press or a drag under way;
`placed(key)`, a block's box and its parts' as drawn; `selectColumn(key, column)`, to light a column's own ties;
`light(target)` from a list. The parts are `partAt`'s, with `grip` (a row's, left of it) and `value` (an enum's). Under
40 % the handles are neither shown nor given. A press on them is DB3's.

### DB3: everything edited, by the hand and the keyboard

All of it goes through `DatabaseDesk` (`database/editing/desk.ts`): the engine offers it each press, move, key and double
click first, and goes on with its own when it answers false. What it decides is pure and tested without a board: where a
text is and which comes next (`fields.ts`), the types offered (`types-offered.ts`), where a drag leads (`gestures.ts`).
What it shows is HTML over the canvas (`ui/database/database-layer.tsx`), in the boxes the text is drawn in
(`database-layout`), so a field is on its text at any zoom. The inspector's panels are in `ui/inspector/database/`.

- **Tools:** T, R, E, Y (named type) and G; the Text tool's key is X on this page. A click places the block, or Enter does
  in the nearest free place, so a table is made without the mouse. The block and the name it is given are one step.
- **Columns:** a first click selects the table, a second the row under it; Escape goes back up. In a field, Enter goes to
  the next column, and makes one after the last: name and type are one step, and an empty name ends the writing. A type
  typed `varchar(80)` has its length kept apart, as an agent's is.
- **Relations:** the foreign key is put where it has to be, whichever end the drag began at: dragged from a table's key
  onto a table, the column is made in the table it is dropped on. Dropped on a row whose type could not be joined, the
  table is what is meant. The column to come shows before the release.
- **Moving a row:** by its grip, or by the row itself once it is selected; any other drag moves the table.
- **Inspector:** a column has its own panel, without the board's order and lock. A rule, or an enum's value, is made once
  it says something.
- **Layers:** a rename goes to the definition; an empty name is refused.
- **The first script:** the zoom menu's card is fetched once the board is shown, as the project's menu is; 441.4 KB of 442.
- **With the drawing (DB2):** a press is asked of `view.partAtPoint`, so what is pressed is what is shown. While a text is
  written or something dragged, `view.quiet(true)` keeps the card, the handles and the dimming away. A field takes the
  size the letters are painted at on a reduced board (`headGrown`, `rowsGrown`, table-paint.ts). Under 45 %, where the
  tables show bars, opening a text brings the board to 100 % on it.

### DB4: the page as a whole

- **Groups** are frames with a definition, so moving them, their copies and their undo are the frames'. Three things
  differ (`isTableGroup`, board/containers.ts): a table is of the group its **middle** is in, where a frame keeps what it
  touches; a click on the tinted ground selects the group, and a drag there still draws a marquee, or moves the group
  once it is selected; its panel says its name, what it is for, its colour, its state and its tables. A group planned is
  outlined in dashes; one to be removed shows it in its panel and in the filter only.
- **Arrange** is worked out by the server (`agents/database/arrange.rs`), once, for the window and for the agents: the
  window asks `GET /v1/pages/:id/arrangement`, which writes nothing, and makes one step of its own history of the
  answer. `edit_database` has it as the operation `arrange`, and places what it adds the same way, under what is there.
  In each group the tables are put in columns, then the groups are packed into a block about 1.55 times as wide as high.
  Both are looked for by simulated annealing, from a fixed seed, so that the same page is always arranged the same: the
  cost is the length of the relations, what they cross and pass under, and the height. A free object of the page is
  never covered nor moved, but with the group it is in; a locked table, and a group holding one, stay where they are.
- **Lanes** (`lanes.ts`): two relations that would run on each other in a channel are drawn 10 apart. This is of the
  drawing alone, nothing of it is saved: it is worked out again as a relation is routed. A relation shaped by hand keeps
  its shape.
- **Search:** what the definitions say is read as it reads, never as JSON (`database_search.rs`), through the small index
  of the definitions. A result says what it is of ("auth.session", "auth.session.seen_at") and its group or its page;
  a column found is selected. Ctrl+K and the agents' `search` find the same. A table is shown at 100 % at most.
- **Layers:** `schema.name`. What is written before a dot there is the schema; without a dot, the name alone changes.
- **The corner**, beside the levels, in the page's panel since DB6: the marks, the two states, Arrange. What there is nothing of has no
  button. The marks are asked of the server 350 ms after the last edit, once it is saved: a slip is underlined in the
  table, its name included when the board is reduced; a purpose not said is listed only, in grey.
- **One state alone** lights the tables, the columns and the relations of it, a planned group's tables with them, and
  leaves the rest at 12 %. The pointer lights nothing else meanwhile.
- **The level's change** waited for the board's poll, every 2 s, not for the bake: the window now asks what changed as
  soon as the level is saved. 40 tables: 0.15 s (1.2 to 2.0 before); 200 tables: 0.24 s (1.2 to 2.2 before).
- **Measured** on the development server: arranging, from the press to the page shown again, 0.12 s for 40 tables in 5
  groups, 0.18 s for 40 without groups, 0.23 s for 200 in 25 groups. A whole database made by `edit_database`, arranging
  included: 55, 77 and 273 ms (28, 27 and 93 before). 40 tables in 5 groups are seen whole at 48 % (29 % before),
  40 without groups at 60 % (25 %, in one column).
- **Left as it is:**
  - on a page with a dark background a group's ground stays pastel, as every fill of a whiteboard does; a group given a
    colour out of the eight has a white ground. The user wants no dark version of this page (2026-12-23);
  - relations that leave the same column share their first steps, so a table tied to many has one thick line at its side;
  - Arrange frames the tables, not a free note that stands apart.

### DB5: what a real database showed to be falsified or lost

An agent drew five real databases (38 tables, 274 columns, 56 relations) through the MCP. Tables and columns were exact;
these were not, and are now.

- **One page, one database** (see item 12): the tools say so, and that an id from another database is an ordinary
  column. A full name stays unique on a page. The example has two databases on two pages, without a tie between them.
- **Ends:** a unique index with a condition holds nothing once, since it says nothing of the other rows; one on several
  columns does only for a relation that has them all. When `edit_database` leaves "ends" out, they are decided once
  the whole call is made, its indexes known, and the answer lists under "ends" each relation set to one to one.
- **Indexes** have an order (`descending`, the columns read from the last to the first; ascending is not said) and what
  they are for, in the definition, the inspector, the tools and the search. Both are left out when empty: a page saved
  before is written back the same, byte for byte.
- **Enums and named types may be in a group,** by dragging them in or by the tools (`group`, or a group's `types`).
  Arrange and what the tools add put them in the group's frame with its tables; those of no group are as before. A
  type's name is still looked for over the whole page. The group's panel lists them; a group planned lights them.
- **Refusals:** a call refused tells every change that cannot be made, 20 at the most and how many more, and not those
  that only follow from another: a change naming what a refused one would have made is counted, not explained.
- **Tool texts:** a relation made by "references" can say what it is for (`referencesPurpose`); a table's rule takes an
  EXCLUDE as it is written, and a CHECK of one column whose name matters.
- **Colours:** a group made without one takes the tint the fewest groups of the page have, by the tools and by G; a table
  or a type made in a group without one takes its group's. What was there keeps its own.

**What still has no place** on the page: views, functions, triggers, rights, row security, the names of the foreign keys,
the order of a primary key's columns, and an index's method, its expressions and where it puts the empty values. An agent
can only write them in "what it is for".

### DB6: the new look

- **Geometry** (`database-layout`, both sides, the same fixtures): the name 22, the card's edge 5 over and under, rows of 26,
  232 wide at least; a table without a row to show is a card of 30, its name inside. The purpose no longer has a height.
  A relation's end is still the middle of its row. Groups keep 20 around what they hold; Arrange leaves 32 between two
  tables and 72 between columns of them. A group's title is a frame's, at a frame's size.
- **Pages saved before:** the migration only marks the file; the server, right after it, gives every database page the
  sizes of its definitions, with its relations' ends, in one transaction (`fit_old_pages`). Tables are smaller than they
  were and stay in place; an enum or a named type may be wider: it then grows to its left if that is free, else goes down.
  A page is not arranged again for it, so it keeps the wider gaps it had.
- **Painting** is as before: a block painted once on a canvas, one textured rectangle. The card's shadow and the dark
  painting are gone. What the pointer lights is laid over it (`hover-picture.ts`), as is the row selected; the handles,
  the + and the links in blue come from one small picture painted by the browser, as the renderer smooths no edge.
- **From afar,** the size of a name depends on its card's width alone, so a page reads evenly; what does not fit is cut.
  Under a quarter, where the board leaves out texts of its smallest size, the groups' names are written by the
  page (`far-titles.ts`), written again only when their words change. Relations pale as the board is reduced.
- **In the shared engine,** four small things: a group and a relation known by a flag each in the board's shaders, two
  small ends, the selection asking the page for a block's ring (`ringOf`), and no Play handle on what is of a database.
- **The page's panel:** Only is shown when something is planned or to remove; what is just not described is folded under
  one line of To check, counted apart, as a real page has hundreds. The marks' sentence is in the tooltip.
- **Other than drawn:** a column is moved by its two arrows in the panel, by Alt and the arrows or by a drag on the board, the
  panel's list having no drag; the lists of indexes and rules open in place; an enum and a named type have no colour to
  choose, being violet; a relation from one row to many, which only an agent makes, has a fourth icon when it is so.
- **A page's own background** may still be dark: its cards and groups stay light. Only a name that stands on that
  background, its schema and its state's word, takes a light ink; in a group it stays dark.
- **The first script** weighs what it did, 441.8 KB of 442: what the shaders say of the relations and of the groups is told
  above them, as a comment written inside a shader is sent with it.

### For DB2 and DB3

Everything of the page is in `apps/web/src/database/`, fetched in one piece (`databaseCode`, board/plot-code.ts). The
engine holds one `BoardDatabase`, given as `engine.database`, undefined until the code is there.

| Module                                         | What it gives                                                                                                                                                                                              | Whose                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `@applied/contracts/database`                  | `TableDef`, `ColumnDef`, `IndexDef`, `RuleDef`, `EnumDef`, `NamedTypeDef`, `GroupDef`, `RelationDef`, `readDefinition`, `writeDefinition`, `fullName`, `namedAt`, `drawnPair`, `holdsOnce`                 | settled, both read                      |
| `@applied/contracts/database-layout`           | `tableLayout`, `typeLayout`, `typeRows`, `partAt`, `relationEnds`, `typeLabel`, `schemaLabel`                                                                                                              | settled, both read                      |
| `view.ts`                                      | `DatabaseView`: the drawing, the pointer, what is lit, the card, the selection's ring (see DB2)                                                                                                            | DB2                                     |
| `block-picture.ts`, `table-paint.ts`           | `BlockLayer`: `begin(frame, origin)`, `show(block, key, level, linked)`, `end()`, `placedAt`, `lit`; how a block is painted                                                                                | DB2                                     |
| `hover.ts`, `hover-picture.ts`, `focus.ts`     | the part under the pointer, its marks, what it is tied to                                                                                                                                                  | DB2                                     |
| `purpose-card.ts`, `icons.ts`, `far-titles.ts` | the card; the icons' paths, one list for the board and the interface; the groups' names from very far                                                                                                      | DB2                                     |
| `blocks.ts`                                    | `eachBlock`: the blocks in view, live and baked                                                                                                                                                            | DB2                                     |
| `relations.ts`                                 | `relationLook` (dashes, dots, heads), `relationArrow` (its ends)                                                                                                                                           | DB2                                     |
| `table-edits.ts`                               | pure edits of one definition: `newTable`, `newEnum`, `newNamedType`, `addColumn`, `changeColumn`, `moveColumn`, `deleteColumn`, `setIndex`, `setRule`, `setValues`, `changeValue`, `moveValue`, `freeName` | DB3                                     |
| `draft.ts`                                     | `DatabaseDraft`: `addTable`, `addType`, `setTable`, `setType`, `setGroup`, `place`, `remove`, `relate`, `setRelation`, `unrelate`, `settle`                                                                | DB3                                     |
| `board-database.ts`                            | `BoardDatabase`: `model`, `onChange`, `edit`, `land`, `readMarks`, `keyOf`                                                                                                                                 | neither alone: agree before changing it |
| `model.ts`, `database-store.ts`, `copies.ts`   | the page's model, how it follows the board, copies                                                                                                                                                         | neither needs to change them            |

- **DB2** adds the pointer's part (`partAt` on the block under it) and what is lit up in files of its own
  (`hover.ts`, for one), and is the only one to touch `board-renderer.ts`. **DB3** adds the fields, the type list and the
  inspector's sections in files of its own (`editing/`, `ui/inspector/`), and is the only one to touch the dock, the keys
  and the inspector. `board-engine.ts` is touched by both: a few lines each, beside the lines that name `tables`.
- **An edit** is `engine.database.edit((draft) => { draft.setTable(key, changeColumn(table, 3, { name })) })`: whatever
  the draft is told in one call is one step to undo. It is made before `edit()` returns when the blocks are held.
- **Asking which part is under the pointer:** `partAt(layoutOf(def, level, linked), x, y, handles)`, the point taken from the
  block's corner, `handles` for a table that shows them, `linked` from `linkedColumns(model.relations.values())`.

Traps met:

- A block's key changes when it is saved, then baked. `BoardDatabase.keyOf` gives the one the model knows; the `draft`
  takes the model's keys.
- What an agent or another page makes may be baked before this page hears of it, and never be live here. The model reads
  the page again when its description says so (`described`): wait for `onChange`, never keep a definition aside.
- The model is whole, the bricks held are those near the view: `edit()` waits for the far ones.
- A table that grows (a column, a level) may cover its neighbour; nothing moves it away by itself: Arrange does,
  and a group's frame grows with a table that was wholly in it.
- An arrow or a brick deleted and given back by an undo has another key. In the agents' journal this means that a step
  older than an undone deletion of the same block can no longer be undone (true of every brick, before this).
- A plain move of a table keeps the side its relations leave by; `draft.settle(key)` chooses again.
- A definition is stored without what is as in a new one: one that says more is refused by the server ("not a
  definition"). Write it with `writeDefinition`.
- React spaces out what `React.lazy` reveals: one more lazy piece shown with the board held back the inspector, moved
  the board's middle under the hand, and failed tests that have nothing to do with it. Fetch what comes with the board
  by `loadedOnce` (`ui/loaded.ts`), as Play's bar is.
- Under a hidden pane, or a pane driven by an agent, Ctrl+V may reach no paste event: check a paste end to end.
