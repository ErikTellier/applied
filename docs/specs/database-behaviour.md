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
