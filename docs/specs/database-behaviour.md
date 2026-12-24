# Database page: what the database does, and who may touch it

- **Status:** Approved by the user on 2026-12-24, with its complete design
- **Depends on:** `database-diagram.md` (built, DB1 to DB6)
- **What it adds, plainly:** the Database page shows tables; it will also show the **views**, the **triggers** and the
  **functions**, the **roles** and what each may do, and **which rows each may see**. It also stops getting two details
  wrong: the order of a key's columns, and the names of the foreign keys.
- **Drawing:** https://claude.ai/artifact/4mKBqk9REoM75gyUuKeAn9 , page "Behaviour and rights"

## Objective

The page is there so that a system built by agents does not drift without being seen. In the user's five databases, a good
part of what matters is not in the tables: a trail that can never be rewritten, a tenant that never sees another's rows,
a role that may change one column only. An agent that drew them had nowhere to put it. A page that shows these tables and
stays silent on it looks complete and is not.

What was counted there, and what the design is made for:

| What                  | How many | What was seen                                                                     |
| --------------------- | -------- | --------------------------------------------------------------------------------- |
| Views                 | 18       | nearly all one table's rows under a condition ("those not revoked")               |
| Triggers              | 45       | nearly all guards: refuse a deletion, a rewriting, a wrong order                  |
| Functions             | 41       | 36 only serve triggers, one of them seven tables; 5 are called by the application |
| Rules on rows         | 27       | on 15 tables, mostly the same "the tenant's own rows"                             |
| Rights given or taken | 18       | by role, sometimes on a few columns only                                          |

So: a trigger is above all **a sentence about its table**, a view **a table seen through a condition**, a right **a line
by role**. None of them needs its code shown.

Views, functions, triggers and row security were in the version removed on 2026-12-13, and left out of
`database-diagram.md` "unless missed". They were, on the first real databases.

## Use cases

1. The user selects `session` and reads: a new one closes the former; it is never deleted; two roles may read it.
2. They click the role `reporting`: all it may touch is lit, with what it may do there; the rest is dimmed.
3. They ask themselves whether every table with a `tenant_id` keeps tenants apart. The page lists the one that does not.
4. An agent draws an existing database with all of this through the MCP. Where nothing says why a guard exists, it says so
   rather than invent it.
5. Before a change, a trigger to come is marked Planned, as a table is.

## Key functionality

### On the board

1. **A table says no more than two things more**, by two small icons at the right of its name: a bolt when it has
   triggers, a shield when its rows are filtered. Their tooltip names them. Nothing more is written on the card.
2. **A view is a block**, with an icon of an eye: its name, the tables it reads, its condition, then its columns only when
   they are not simply those of its table. It is moved, grouped, searched and given a state like a table. It is made
   with the Table tool, whose bar above the dock offers Table or View.
3. **What a view reads is not an arrow.** The lines to its tables show only while it is pointed at or selected, so that a
   page keeps the relations of the data as its only lines.
4. **Functions, roles and extensions have no block.** They are lists in the page's panel.

### In the inspector

5. **Table, section Triggers:** a line each, its name and when it acts, by icons (row added, changed, deleted). Open, it
   has its description, before or after, the columns that set it off, its condition, and its function.
6. **Table, sections Access and Rows:** a line by role with four switches: read, add, change, delete. A right on some columns only
   is shown by a dot, and opens on the list of columns. Under them, Rows: "Filtered by role", which turns row security on, whether it holds for the table's owner too, then its rules: name, role, actions, condition, description.
7. **View:** its description, the tables it reads, its condition, its columns, whether it reads with the rights of who
   asks, and its Access.
8. **Page:** three more sections, folded when empty. **Roles**, with what each is for; a click lights what a role may
   touch. **Functions**, with what they take and give, what they are for, whether they run with their owner's rights, and
   which triggers use them. One opened lights the tables of these triggers. **Extensions**, a line of names.

### Two details put right

9. **A primary key on several columns has an order,** shown by a small number after each of its columns' names and changed in the table's
   panel. Until it is set, it is the order of the columns, as today.
10. **A relation has a name,** that of its foreign key, optional, in its panel and in the search. **A unique constraint** is
    told apart from a unique index by a switch of the index.

### Reading and following

11. **New marks**, listed and never blocking: a view, a trigger, a rule or a right naming something that is not on the
    page; a table with rules on its rows but the filter off, or the filter on without a rule, so that nobody reads it;
    a table left without the filter while the others holding the same column have it, when most of them do.
12. **Search** finds views, triggers, functions and roles, and what is written about them.
13. **Agents:** `read_database` and `edit_database` carry all of it. They are told to write what a trigger or a rule
    guarantees in one sentence, never its code.

### No code

14. Conditions stay short expressions kept as written, as checks are. **The body of a function or of a view is neither
    shown, asked for nor kept.** Whether a body has changed since is a matter for the next spec, the gap with the real
    database, which can compare a fingerprint without showing the code.

## Technical requirements and design

- **Triggers, rights and rules** are part of the table's definition, with identities never given again, as its columns
  are. A view is a third kind of definition of the blocks that hold enums and named types.
- **Functions, roles and extensions** are the page's: one definition by page, checked by the server and in the same undo.
  A trigger and a right name them by word, as a column does its type; renaming one rewrites who names it.
- Both twins (TypeScript and Rust) read and write them, held by shared fixtures. **All is left out when empty:** a page
  saved before is written back the same, byte for byte.
- **Hot paths:** the two icons are painted with the block. A role's light uses what lights a table's neighbours.
- The first script has 0.2 KB left of its 442: everything new is in the page's own code, fetched when it opens.

| Step | What is there at its end                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------- |
| BE1  | Definitions, storage, undo, search, marks, the two tools; key order, relation names, unique constraints |
| BE2  | The board: the view's block, the two icons, the lines of a view, the light of a role                    |
| BE3  | The panels: Triggers, Access, View, and the page's Roles, Functions and Extensions                      |
| BE4  | The example's page, and the five real databases drawn again and compared                                |

BE1 first, then BE2 and BE3 side by side where their files allow it.

## Acceptance criteria

1. An agent draws the user's five databases again: every view, trigger, function, rule on rows and right of the
   migrations is on its page, counted by a script that does not come from the agent.
2. `PRIMARY KEY (user_id, tenant_id)` is read back in that order, and each foreign key with its name.
3. Clicking a role lights exactly the tables it has a right on.
4. A tenant's table without the filter, among others that have it, is listed under To check.
5. No body of a function or of a view is shown, asked for or kept.
6. Pages made before open unchanged; 200 tables open and move as fast as before; the first script stays under 442 KB.
7. `pnpm check:full` and `pnpm bench:merge` pass.

## Out of scope

- The gap with the real database, and any connection to it (next spec).
- Working out whether a rule or a right is right: the page says what is written, and does not run it.
- Partitions, sequences, rules (`CREATE RULE`), event triggers, tablespaces, statistics.
- Owners, who is a member of which role, `search_path`, volatility, default privileges, and what a view joins its tables
  on. Left out on purpose: the text of a purpose is their place, and an agent sending one as a field is told so.

## Open questions

1. **A page's panel or blocks for the functions?** Recommended: the panel. 36 of the 41 only serve triggers, and as blocks
   they would double what a page holds without a line to follow.
2. **Are the bodies kept, hidden, for the comparison to come?** Recommended: no. A fingerprint is enough, and the code
   already lives in the repository.
3. **Is the mark "left without the filter" wanted?** Recommended: yes. It is a guess, so it is listed without being
   underlined, but it is the slip that costs the most.

## Validation

- Unit tests of the definitions and marks, on fixtures read by both sides.
- End to end: a trigger and a right made by hand, a role lit, a view and its lines, undo of each.
- Looked at in the app, on the example and on the user's five databases.

## As built

### BE1: the definitions, saving, undo, copies, the search, the marks and the MCP

- **Where each thing is.** A table's definition holds `triggers`, `filtered`, `forced`, `policies`, `rights` and `keyOrder`;
  an index says `constraint`; a relation has a `name`. A view is a third kind of definition of the bricks of shape 11.
  Functions, roles, schemas and extensions are one text of the page, its column `database` (migration
  `20270301000000_database_behaviour.sql`), checked by the server. Twins as before, `fixtures/database.json`; all is left
  out when empty, so what was saved before is the same text.
- **What the spec had not placed:** a right on a **schema** is in the page's `schemas`, a schema being there only for the
  rights on it. A **revoke** is an action in a right's `taken`: an action is given, given on some columns, taken, or not
  said, and may be taken on the whole while given on some columns (see "The gaps" below). The right to **execute** is the function's. `public` is a role's name everyone answers to: it needs no role on the
  page. A rule that is **restrictive** is said, as it changes what the others mean.
- **Kept to what a database can hold:** `forced` only with `filtered`, a constraint only on a unique index without a
  condition nor a descending column, a trigger's columns only with "update", a key's order only of two columns or more.
- **Names.** A trigger names its function by a word: `schema.name`, or `schema.name(what it takes)` where two have the name.
  Renaming a role, a function, a table or a view rewrites who names it, on both sides. Two are told apart by schema and
  name, functions by what they take too; a table and a view share one set of names. A name that leads nowhere is a mark.
- **A column deleted** leaves the key's order, the triggers and the rights; a trigger it alone set off goes with it, as
  one left without columns would be set off by any.
- **The page's text and two who write it.** `GET /v1/pages/{id}/database` gives it with `pageRev`; `PATCH /v1/pages/{id}`
  takes `database` with the `databaseRev` it was changed from and answers 409 when another wrote since. The window then
  puts its change on what is there, thing by thing and field by field, and sends again (`page-merge.ts`,
  `page-definition.ts`). Undo goes the same way, so it never takes away what an agent added meanwhile. The notebook's
  `databaseRev` tells an open page that an agent, or an undo of its own, wrote.
- **One step.** `draft.setPage()` in `engine.database.edit()` is one step with the blocks changed in the same call; an
  agent's call is one step of the journal with both.
- **A view's block:** its name above the card, a row for what it reads, a row for its condition when it has one, then its
  own columns; at the levels "keys" and "names", its name alone, as an enum. It is drawn plainly, with the table's icon,
  is placed beside what it reads by an agent's call and by Arrange, and is in groups, copies, the layers and the search.
  A view copied with its table reads the copy.
- **Marks:** `notThere` (once for a role or a function that is not there, on the first that names it), `filterOff`,
  `noRule`, `notFiltered`. The last: a column held by **3 tables or more, of which more than half are filtered**, marks each
  of the others that has no filter. A column counts when a rule of its table names it in its condition; when no rule of
  the page does, those the relations leave by. It is listed by itself but not underlined. What is
  not described, folded, now counts views, triggers, rules, roles and functions too.
- **Search:** also triggers, rules on rows and names of relations. A role, a function and an extension have no place: a hit says
  their `kind` and opens their page. A relation is found by the tree's search alone, as before.
- **The two tools** take what they give: what `read_database` says of a table may be given back to `edit_database`. Eleven
  more `op`. Their texts: `read_database` 1 028 to 1 220 characters, `edit_database` 11 502 to 16 032, the guidance 4 930 to
  5 073; all the tools together 78 076 to 82 798, 6 % more.
- **Proved on** `fixtures/database-behaviour.json`, invented and of a real one's size: 25 tables, 18 views, 45 triggers of which
  one function serves 7, 41 functions, 27 rules on 15 tables, rights on tables, views, functions, schemas and columns,
  some taken back. Given in one call, read back field by field, and given again from what was read.
- **The first script:** 441.8 KB of 442, as before.

### BE2: the board

- **A view** has an eye before its name, in its colour, then what it reads and its condition, pale, after a funnel; its own
  columns are drawn as a table's, those of a type of the page in violet. Planned and to be removed look as a table's do.
  Just made, its row says "Reads". From afar it keeps its eye before its name while its card is 64 pixels wide or
  more: nothing else tells it from a table there.
- **Its lines** (`view-lines.ts`) leave the row of what it reads, lit, and end in a dot on the side of each table: between two
  rows, so that none looks like a relation, which goes to a column. They go round by the left when one block is over the
  other, else across. They are no arrow of the board: nothing is saved, and they are one SVG element over the canvas, written
  again only when a block they join moves, placed again only when the view does.
- **The bolt and the shield** are painted with the block, in the boxes of BE1's layout, pale; not from afar, where a card is a
  name alone. Pointed at, each has a card that names its triggers, or its rules, with what each guarantees; the table's own
  card says the sentences alone, four of each at the most. A filter without a rule says that nobody reads the rows.
- **A key's order:** the small number after each of its columns' names, only once an order is set.
- **`BoardDatabase.light(focus | undefined)`**, on the desk too: `{ kind: 'role', role }` or `{ kind: 'function', id }`. A role
  lights the tables and the views it may do something on, by a line of its own: what was only taken back from it lights
  nothing, and what everyone may do is lit by "public". In the place of the bolt and the shield, in blue: read, add,
  change, delete, a dot on what holds for some columns only. Emptying a table at once is shown as deleting. Relations are
  dimmed. A function lights the tables whose triggers call it; one that no trigger calls lights nothing, and dims
  nothing.
- **How long it holds:** it wins over the pointer and over the state shown alone. It follows a role called otherwise, and
  ends when something is selected on the board (the panel that asked for it is then gone), when the role or the function is
  deleted, or when another page is opened. `view.lighting`, and `lighting` in the desk's state, say what is lit.
- **Names alone, a role lit:** where a card has no room for the icons, the name and its schema, the schema is left out.
- **The Table tool's bar:** Table or View. It is Table again each time the tool is taken up, so that T always makes one. The
  view to come follows the pointer; a table to come does not, as before.
- **The table left without the filter** is not marked on the board, as the spec says: it is in To check alone. A filter
  off with rules, or without any, underlines the table's name, as every slip does.
- **Icons** past the five named: `filter`, `pen`, `trash`, `before`, `after`, `extension`, from the same drawings.
- **Other than drawn:** the relations and the groups' colours are those the application gives; a view's column of a type of
  the page is violet, where the drawing has it grey; the dot of a partial right is drawn on the board too.
- **Left as it is:** a view's line may pass over a block that stands between, as a relation may.
- **A relation given another target** keeps its name, with the rest of what it says.
- **Figures:** the first script is 441.8 KB, as before. A page of 200 tables of 15 columns opens in 1440 and 1371 ms, against 1346
  and 1480 ms before this branch (medians of 9, in turns, on the development server of a busy PC): no difference seen.
- **After Arrange,** `?stats` says 0 bricks drawn for up to a second: it counts those of the chunks, which the tables just moved
  join later. They are on the screen all along; the test that read the figure once now waits for it.

### For BE2 and BE3

Both read `engine.database.model`: `tables`, `types`, **`views`** and **`page`** (`PageDef`), a new model at each change
(`onChange`). They edit by `engine.database.edit((draft) => …)`, or `desk.setTable`, `desk.setView`, `desk.setPage`.

| Module                                                                                              | What it gives                                                                                                                                                                        | Whose                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `access.ts`                                                                                         | `touchedBy` (a role: blocks, functions, schemas), `accessOf` (one action), `triggersUsing`, `functionOf`, `readsOf`, `readersOf`, `signsOf`                                          | settled, both read                             |
| `@applied/contracts/database-layout`                                                                | `TableLayout.triggers`, `.filtered` (the boxes of the bolt and of the shield, null without), `RowLayout.rank` with `keyRank` (a key's number), `typeRows` (a view's rows, `of` each) | settled, both read                             |
| `behaviour-edits.ts`, `table-edits.ts` (`keyOf`, `moveKey`)                                         | pure edits: triggers, rules, `grant`, views, roles, functions, schemas, extensions, the key's order                                                                                  | BE3                                            |
| `view.ts`, `table-paint.ts`, `block-picture.ts`, `hover.ts`, `hover-picture.ts`, `purpose-card.ts`  | the two icons, the key's number, a view's rows, its lines, the tooltips                                                                                                              | BE2                                            |
| `focus.ts`, `states.ts`                                                                             | what is lit: a view already lights what it reads. The light of a role or of a function goes here, from `access.ts`                                                                   | BE2                                            |
| `icons.ts`                                                                                          | BE2 adds `view`, `bolt`, `shield`, `role`, `function` **first, in a commit of its own**; BE3 only reads them                                                                         | BE2                                            |
| `ui/database/`, `editing/`, the dock's Table or View                                                | the tool that makes a view (`newView`, `draft.addView`)                                                                                                                              | BE2                                            |
| `ui/inspector/database/`                                                                            | the panels: see BE3 below                                                                                                                                                            | BE3                                            |
| `ui/shell/tree-search.tsx`, `palette-match.ts`                                                      | a role or a function found opens its line in the page's panel                                                                                                                        | BE3                                            |
| `draft.ts`, `board-database.ts`, `model.ts`, `database-store.ts`, `page-definition.ts`, `copies.ts` | the page's model and its saving                                                                                                                                                      | neither needs to, but for the one method below |

- **The light of a role** is asked by the panel and drawn by the board: BE2 adds `BoardDatabase.light(focus | undefined)`
  beside `showOnly` and says so; BE3 calls it with a role's name or a function's number, which it finds in `model.page`.
- **Numbers and names:** the panels hold on to a trigger, a rule, a role or a function by its `id`; everything else names them by
  word. An `id` given here may change once, when an agent took the same at the same moment: look it up again after
  `onChange`, and drop what is not found.
- **An edit that cannot be** gives back the same definition (a name taken): the panel shows the old value again.

### BE3: the panels

- **A line, then what it holds.** Every trigger, right, rule on rows, role, function and schema is one line; pressed, it
  opens in place, one at a time in the whole panel (`open-line.ts`). A list of more than 12 shows its first 10, the rest
  under "N more". The functions of the page put those that are called first, and say their arguments only where two have
  the same name.
- **Beside the drawings:** an open line also has its name, its state and its deletion; a trigger, "Once for the whole
  change" and "When the table is emptied"; a right, "Taken back" and the way to its role. A right taken back is struck in
  orange. What a function gives is a text rather than a menu, as any type may be written. The page has a Schemas section,
  for the rights on them: its schemas are those of its blocks and functions.
- **Made where it is needed:** "New role" in a table's Access and "New function" in a trigger make both in one step.
- **The primary key** of two columns or more has its order; an index that is unique, without a condition, may be a
  constraint; a relation has a name.
- **There and back:** a function lists its triggers, each leads to its table with the trigger open, which leads back to
  the function. A role or a function opened is lit on the board through `desk.light`.
- **The search**, of the tree and of Ctrl+K, opens the line of a role or function found, letting go of what is selected and
  showing the inspector if it was hidden. A trigger or a rule found opens its table, not its line.
- **Two small things outside the panels:** `desk.pageId` and `desk.showPage()` in `editing/desk.ts`, and a line picked shows
  the inspector in `board-page.tsx`.
- **To know:** the undo of a role renamed selects the tables that named it, as any undo of blocks does, so the panel is
  then theirs.
- **The first script:** 441.8 KB of 442; the panels are still loaded on demand.

### BE4: the example's page

- **The workshop's data** (`gallery/workshop.json`) now shows what a page holds, on its five tables: three views (one
  filtered, one with its own columns, one planned), triggers of which one function serves three tables, two called
  functions, three roles, a right on one column, one taken back, rules on the rows of two tables, two extensions, the key
  of `order_parts` in an order of its own and its foreign key to `spares` named.
- **For the rules**, `machines`, `orders` and `spares` gained a `site`: two workshops. `suppliers.name` is `citext`.
- **One mark on purpose:** `machines` holds the `site` two others filter by and is not filtered. It is the one thing under
  To check; the example's test expects it alone.
- **Looked at** in the app at 100 % and at 50 %, the farthest a database page goes: nothing overlaps, the console is clean.

### The gaps a trial found

An agent recorded five real databases with the two tools. What was true and refused, or taken and lost, is put right:

- **A view's column may be empty** (`empty`), with the "?" and the switch a table's column has.
- **A view has triggers, and a trigger may act `instead of`** the change: both could not be said. The view has the bolt, its
  card, the section Triggers, the marks and the search a table has; "Acts" has a third icon. `after` and `instead` together
  are refused.
- **Taken on the whole, given on some columns** is recorded and shown: the action's icon is lit, has the dot, and is struck. The
  board, a role lit, shows what is given. Given on the whole and taken as well stays refused: one of the two is wrong.
- **`references` and `trigger`** are rights on a table or a view, `references` on columns too. Their icons (a link, a bolt) are
  in a line only when one of its table's rights says them. On the board, a role that has none but these keeps their icon.
- **`all`** is taken, given or revoked, and kept as the actions it stands for; one named on the other side is left out of it.
  PostgreSQL 17's `maintain` is not kept, and is refused by name.
- **All that is wrong is told at once,** each part of a change being read to its end. **A field with no use is told** with
  those its place takes (`agents/database/fields.rs`), in every change and in what it holds: it was dropped without a
  word. A change that relied on that silence is now refused.
- **A group that grows** no longer goes below the rest at once. The new block goes under the group's own when that covers
  nothing; else beside or among them, where the frame grows least and covers nothing. Only without such a place is the group
  moved whole, as before, and told.
- **The page's "Holds"** counts its views, between the tables and the types.
- **Saved pages** are the same text: each new word is written only when it is there. The fixtures made before are unchanged but
  for a view's `triggers`, empty, in what is read.
- **The tools' texts** say that `to` is needed to change a relation, that a view takes a `group`, what a view of several
  tables names, and that a trigger without a purpose raises a mark. `edit_database` 16 032 to 16 446 characters,
  `read_database` 1 220 as before; all the tools 82 798 to 83 198.
- **The first script:** 441.9 KB of 442, as before.
