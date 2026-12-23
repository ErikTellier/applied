# Database diagram: a page where a database's tables are drawn, explained and followed

- **Status:** Approved by the user on 2026-12-23, with look A (a coloured header) of the drawings:
  https://claude.ai/artifact/Fp1Z8qXBbBLJMgSEH4U2Yk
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
   column. It is dragged, copied and deleted whole. It shows its name on its colour, the sentence that says
   what it is for, and a row per column: key or link icon, name, type, and marks for "may be empty" and "unique". Its
   size follows its content.
5. **Every text is written where it is read:** a double click on the table's name, the sentence, a column or a type. In a
   column, the name, Tab, the type picked from a list as it is typed, Enter: the
   next column. Never a line of text to be parsed.
6. **The type list** is one list of SQL types with the page's enums first, with no choice of database brand. Any other
   word is accepted.
7. **The switches** of a selected column are keys and buttons: primary key (K), may be empty (N), unique (U).
   Alt and the arrows, or a drag of the row, change the order.
8. **The inspector** has the rest: what it is for, default value, length or precision, auto-increment, check, indexes of
   the table, colour, group, state.
9. **An enum** is a small block of its values; a column typed with it shows its name in its colour.
10. **A group** is a tinted area with a name that holds tables and moves them.

### Relations

11. **Drawn by a drag** from a column to a table or to another column. Onto a table, it goes to its primary key. Dropped
    from a table's edge onto another table, it makes the linking column itself (`customer_id`, of the right type).
12. **Its ends stay on their columns** when tables move or columns change place, are renamed or folded. Its two ends say
    "one" or "many"; the inspector sets them, and what a deletion does.
13. **Hovering or selecting** a table, a column or a relation lights up what it is tied to and dims the rest.

### Reading a large one

14. **Three levels for the page:** everything, keys and links only, names only; one table may differ from the page.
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
- **A relation is an arrow** with a definition naming its two columns; the engine places its ends on their rows.
- **The definition is not the brick's text:** text has gained formulas and rich text since. It is a field of its own,
  checked by the server, written the same way on both sides, held by shared fixtures.
- **Take up, do not rewrite:** the definitions, sizes, drawing of the blocks, relation lanes and rules are read again
  from `24c1ddd3~1` and carried over where the engine still allows. The ribbon and side panel are not: the dock and the
  inspector replace them.
- **Loading:** the first script has 1 KB left under its 442 KB limit. All that is the page's own is loaded only when a
  database page opens, and its programs and texts follow the rules of the late frames work.
- **The example's page "Its data"** becomes a database page.

| Step | What is there at its end                                                     |
| ---- | ---------------------------------------------------------------------------- |
| DB1  | The kind, the definitions, their storage, undo and copy, the two MCP tools   |
| DB2  | Tables, enums and relations drawn; moved, selected, lit up; the three levels |
| DB3  | Everything edited: in place, by keys, by drags, in the inspector             |
| DB4  | Groups, arrange, search, states, marks; the example's page                   |

DB1 goes first; then DB2 and DB3 side by side where their files allow it; then DB4.

## Acceptance criteria

1. Use case 1 is done from an empty page with the keyboard and one drag a relation, in under two minutes.
2. No part of a table can be pulled away from it; a relation never leaves its column.
3. No SQL, DBML or other code is shown, asked for or produced by the page.
4. An agent draws a database of 40 tables through the MCP; the user undoes it in one step.
5. 200 tables of 15 columns: opening, moving and dragging a table stay at the screen's rate, by the bench.
6. A search finds a column by its name and by what is written about it.
7. A project of the version 0.4.0 opens and is unchanged; the first script stays under its limit.
8. `pnpm check:full` and `pnpm bench:merge` pass.

## Out of scope

- Any code: SQL, DBML, migrations, import or export of files.
- A connection from the app to a database: agents do the reading.
- Views, functions, triggers, partitions, row security, schemas: built once, then removed. Taken up only if missed.
- The same table shown on several pages.
- Naming advice and other design hints.

## Open questions

Answered on 2026-12-23 by the approval: the recommended answers are kept.

1. **Is "what it is for" shown under each table's name?** Recommended: yes, one line, with the columns' in the inspector
   and on hover. It makes the page a documentation rather than a drawing.
2. **States: are Planned and To remove enough?** Recommended: yes; "changed" comes with the gap.
3. **One relation dropped from table to table makes the column by itself?** Recommended: yes, it is the quickest way.

## Validation

- Unit tests of the definitions, sizes and rules, the same fixtures read by both sides.
- End-to-end: use case 1 by the keyboard, a relation that follows its column, undo of each edit, the levels.
- The page looked at in the app, on the example and on a real database of the user's.
