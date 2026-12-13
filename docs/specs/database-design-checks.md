# Database design checks: what a reviewer would point out, in the Problems tab

## Status

Approved, 2026-12-13, with the answers below to its open questions. Lot 3 of the database survey (lot 1:
modelling, lot 2: large schemas).

## Depends on

- `database-editor.md` (built, on `dev`): the objects (a table, an enum, a group as one brick whose
  text is its JSON definition; a relation as an arrow of role 4 whose text is its definition), the
  side panel and its Problems tab, the rules of item 20, `edit_database`, `read_whiteboard`,
  `check_page`.
- `diagram-pages.md`: a page's `settings` (a JSON object per page, `page.settings`, empty today),
  the problems' marks (red, amber), "marks never block".
- **`database-indexes.md`** (being specified by another session, branch `claude/db-indexes-c7447c`):
  the index model. Item 6's check needs it to know which columns are indexed. Until it lands, the
  check counts a column as indexed when it is a primary key's **first** column, or unique; its
  quick fix (Add an index) arrives with the indexes.
- Lot 1's other specs, when they land (composite foreign keys and optional ends, schemas and
  views): the checks below are written for one-column relations and one namespace; Coordination
  says how each extends.

## Objective

The Problems tab today says when a diagram is **broken** (two tables of one name, a relation
between different types). Tools such as Azimutt's analysis, DbSchema's and pgModeler's
validators and SqlDBM's naming standards also say when a schema is **badly designed**: a foreign
key no index serves, names that do not follow the page's convention, a reserved word as a name,
foreign keys that form a cycle. This spec adds those **design checks** to the same tab, with:

- a third, quieter severity, the **hint**, for advice that is not a slip;
- a **quick fix** on a problem when one edit obviously fixes it (Rename to `order_items`, Make
  unique), one undo step;
- a way to say **"this one is on purpose"**: a check ignored on one object, or turned off for the
  page;
- the same problems, fixes and ignores for **agents** (`check_page`, `edit_database`,
  `read_whiteboard`).

As every rule, a design check marks and never refuses: the user draws on and fixes when they like.

## Use cases

1. Someone relates `payments.order_id` to `orders.id`. The Problems tab's Hints say
   "payments.order_id has no index: a join or a delete on orders scans payments".
2. Someone names a table `order`. A warning: "order is a reserved word in SQL: it must be quoted
   in every query". They rename it `orders`; the warning goes.
3. A page has thirty snake_case names and one `OrderItems`. A hint: "OrderItems is not
   snake_case, as most names on this page", with the fix **Rename to order_items**; a click
   renames it, Ctrl+Z puts it back.
4. A team writes its tables in PascalCase and its columns in camelCase: in the Problems tab's
   Checks they choose PascalCase for tables, camelCase for columns, plural table names and an
   `Id` suffix on foreign keys; the names that differ are hinted, each with its rename.
5. `employees.manager_id` refers to `employees.id`: a table referring to itself is no cycle and
   is not marked. `orders.invoice_id → invoices` and `invoices.order_id → orders`, both not null:
   a warning, "orders → invoices → orders: every key in this cycle is not null, so no row can be
   inserted first".
6. A legacy schema is modelled as it is: `users.user` is a reserved word on purpose. The user
   picks **Ignore for users.user** on the warning: it leaves the list (counted under Ignored), and
   comes back from there with Stop ignoring.
7. Someone who does not want naming advice turns **Naming** off in the Checks: no naming hint on
   the page.
8. An agent builds a schema with `edit_database`; the answer gives the problems with their rules
   and fixes; it applies the fixes it agrees with (as `edit_database` operations) and ignores one
   with `ignore`.

## Key functionality

### Severities and where they show

1. A problem is an **error** (red: the diagram's meaning is broken), a **warning** (amber: very
   likely a mistake) or, new, a **hint** (grey: advice; a schema may be right without it).
2. **Errors and warnings** mark the board as today (the table, the column's row, the relation)
   and are counted in the Problems pill and the tab's count. **Hints do not mark the board** and
   are not counted in the pill: they are listed in the Problems tab under a **Hints** heading
   (folded when there are more than 20), with their own count. A large schema never turns grey
   with advice; picking a hint still flies to it and selects it.
3. Each problem has a **rule**, a stable id (`fk-index`, `naming`…, list below), given to the
   front and to agents: ignores and page settings name rules.

### The checks

4. **The existing rules** (item 20 of `database-editor.md`) are kept as they are, and get rule
   ids too. Of them, the foreign-key type check already exists ("… do not have the same type",
   an error, on base types) and the key check ("… which is not a key", a warning); items 12 to 14
   complete them.
5. **The design checks** are items 6 to 19: each can be turned off for the page (item 21) and,
   being a warning or a hint, ignored on one object (item 22).

| #   | Rule             | Severity        | Message (example)                                                                                                                                           | Marks                            | Quick fix                                               |
| --- | ---------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------- |
| 6   | `fk-index`       | hint            | payments.order_id has no index: a join or a delete on orders scans payments                                                                                 | the FK column                    | Add an index on payments.order_id (once indexes exist)  |
| 7   | `naming`         | hint            | OrderItems is not snake_case, as most names on this page · customer is not plural · orders.customer refers to a key: customer_id is usual                   | the table or the column          | Rename to order_items / customers / customer_id         |
| 8   | `reserved-word`  | warning         | order is a reserved word in SQL: it must be quoted in every query                                                                                           | the table, column or enum        | none                                                    |
| 9   | `quoted-name`    | warning         | unit price must be quoted in SQL (a space)                                                                                                                  | the table, column or enum        | Rename to unit_price (in the page's case)               |
| 10  | `name-length`    | warning         | (name) is longer than 63 characters: PostgreSQL cuts it, MySQL refuses it                                                                                   | the table, column or enum        | none                                                    |
| 11  | `fk-cycle`       | warning or hint | orders → invoices → orders: every key in this cycle is not null, so no row can be inserted first (warning) · orders → invoices → orders form a cycle (hint) | the cycle's relations and tables | none                                                    |
| 12  | `type-size`      | hint            | orders.code is varchar(20) but refers to customers.code, varchar(80)                                                                                        | both columns, the relation       | Set orders.code to varchar(80)                          |
| 13  | `one-to-one-key` | warning         | profiles.user_id is one to one but not unique                                                                                                               | the FK column, the relation      | Make profiles.user_id unique                            |
| 14  | `unique-many`    | hint            | profiles.user_id is unique: the relation is one to one                                                                                                      | the FK column, the relation      | Make it one to one                                      |
| 15  | `same-relation`  | warning         | Two relations join orders.customer_id to customers.id                                                                                                       | both relations                   | Delete the copy (the later one)                         |
| 16  | `set-null`       | warning         | orders.customer_id is not null: On delete set null cannot apply                                                                                             | the FK column, the relation      | Allow null on orders.customer_id · On delete: no action |
| 17  | `set-default`    | warning         | orders.status has no default: On delete set default cannot apply                                                                                            | the FK column, the relation      | On delete: no action                                    |
| 18  | `lone-table`     | hint            | audit_log is joined to no other table                                                                                                                       | the table                        | none                                                    |
| 19  | `unused-enum`    | hint            | order_status is the type of no column                                                                                                                       | the enum                         | none                                                    |

Details:

6. **A foreign key without an index.** A relation's `from` column is indexed when an index's
   first column is it (with `database-indexes.md`), or when it is unique, or the first column of
   its table's primary key. A key of several columns indexes its first only: `order_lines (order_id,
line)` serves `order_id`, not `line`. A hint, not a warning: MySQL makes that index by itself,
   and a small table needs none; on PostgreSQL it matters for deletes and joins.
7. **Naming conventions**, a page setting (item 21), each part a hint on the name that differs:
   - **Case**, for tables (and enums) and for columns apart: **Consistent** (the default),
     snake_case, camelCase, PascalCase, or Off. _Consistent_ imposes no style: it takes the page's
     own, the style of most names, and hints the others. A one-word lower-case name (`email`)
     fits both snake_case and camelCase and is never hinted under them. The page's style is set
     only when at least 5 names show a style and 3 in 4 of those share it, so a small or mixed
     page gets no naming hint at all.
   - **Table names**: Any (the default), Singular, or Plural. English rules (`-ies`, `-ses`,
     `-s`, a short list of irregular and uncountable words: `people`, `data`, `status`, `news`,
     `series`…), on the name's last word.
   - **Foreign-key suffix**: Off (the default) or On: a column that refers to a primary key ends
     with `_id` (snake_case) or `Id` (camelCase, PascalCase).
   - The rename's target is computed by the check (`OrderItems` → `order_items`, `customer` →
     `customers`, `customer` → `customer_id`); renaming keeps every relation (they hold column
     ids). A rename whose target is taken in the table or the page has no fix.
8. **SQL reserved words**: the words reserved in PostgreSQL, MySQL or SQLite (one list for every
   page, as the types are: no dialects), about 185 words, compared without case: `order`, `user`,
   `group`, `table`, `select`, `key`, `index`, `desc`, `check`, `default`, `references`, `limit`…
   Words that are only keywords, not reserved (`name`, `status`, `date`, `text`, `value`), are
   not in it: they are common column names that need no quotes.
9. **A name to be quoted**: a table's, column's or enum's name that is not a plain identifier
   (`[A-Za-z_][A-Za-z0-9_]*`: a space, a dash, an accent, a first digit).
10. **Too long**: more than 63 characters (PostgreSQL's limit, MySQL's is 64).
11. **Foreign-key cycles**: the tables and the relations from a foreign key's table to its key's
    form a graph; a cycle is a strongly connected set of at least two tables (Tarjan's algorithm,
    linear). A table referring to itself is not a cycle (a tree: `manager_id`). One problem per
    cycle, naming it from its first table in page order along one loop. A **warning** when every
    foreign key of some loop is not null (no row can be inserted first without deferred
    constraints); a **hint** otherwise (rows are inserted in two steps). The message lists at most
    6 tables, then "and n more".
12. **Different sizes**: the two ends of a relation have the same base type (the existing check
    passes) but different parameters: `varchar(20)` and `varchar(80)`, `numeric(10,2)` and
    `numeric(12,2)`. The fix gives the foreign key its key's type.
13. **A one-to-one relation** whose foreign key is neither unique nor a primary key (nothing
    keeps it one to one). The fix makes the column unique.
14. **A many-to-one relation** whose foreign key is unique (the data can only be one to one). The
    fix sets the relation's cardinality to 1:1.
15. **Two relations** between the same two columns, in either direction: the second is a slip
    (a drag made twice). The fix deletes the later one (the higher id).
16. **On delete or On update set null** on a not-null foreign key; two fixes: allow null on the
    column, or set the action to no action.
17. **On delete or On update set default** on a foreign key with no default; the fix sets the
    action to no action.
18. **A table alone**: joined to no other table, on a page with at least two tables and one
    relation (so a page being started, with no relation yet, is never hinted).
19. **An enum no column uses.**
20. **Groups** are not SQL objects: their names are never checked.

### Turning checks off

21. **For the page**: the Problems tab's header has a **Checks** button (an icon, "Checks" in its
    tooltip) that opens the page's checks over the list: the naming settings (item 7) and a
    switch per design check (items 6–19), all on by default but item 7's parts as item 7 says.
    They are kept in the page's `settings` as `{"checks":{"off":["lone-table"],"naming":{"tables":
"consistent","columns":"consistent","number":"any","fkSuffix":false}}}` (a missing key is its
    default). A change is saved at once and the problems are asked again; it is not an undo step
    (as a page's title is not). The existing rules (item 20 of `database-editor.md`) are always
    on.
22. **For one object**: a warning's or a hint's row has a menu (⋯): **Ignore for <object>**
    (the table, `table.column`, the relation `orders.customer_id → customers.id`, or the enum),
    **Turn <check> off for this page**, and its fixes. An ignored rule is kept **in the object's
    definition**, as `"ignore":["reserved-word"]` on the table, the column, the relation or the
    enum: it is undone, copied, pasted and duplicated with the object, and travels to agents with
    it. Errors cannot be ignored: they break the diagram; existing warnings can (many to many, a
    type outside the list, a key that is not one).
23. A problem's **owner**, where its ignore is kept: the column for a column's check, the FK
    column for items 6, 12, 13, 14, the relation for items 15 (the later one), 16, 17 and the
    existing relation warnings, any relation of the cycle for item 11 (one ignored relation
    silences its cycle), the table or the enum otherwise.
24. Ignored problems are counted at the foot of the tab, **"n ignored"**, which unfolds them,
    each with **Stop ignoring**.

### Quick fixes

25. A problem with a fix shows it as a button on its row (its label: "Rename to order_items");
    a second fix is in the row's menu. A fix is **one edit through `DatabaseEditing`**, one undo
    step, as if made in the side panel; the problems are asked again once it is saved. The kinds
    of fix: `rename` (a table, a column or an enum, to a name), `set_column` (a column's type,
    unique, not null), `set_relation` (cardinality, On delete, On update), `delete_relation`, and
    with the indexes `add_index`.

### Agents

26. **`check_page`** and the answer of **`edit_database`** give each problem its `rule`, its
    severity (`error`, `warning`, `hint`), its message, its marks, its `fixes` (each a label and
    the `edit_database` operation that applies it, as `{"op":"rename","table":"OrderItems",
"to":"order_items"}`), and the page's ignored problems apart (`ignored`, counted).
27. **`edit_database`** takes two new operations: `ignore` (`{"op":"ignore","on":"users.user",
"rule":"reserved-word"}`, `"ignored": false` to stop; `on` is a table, `table.column`, an enum
    or a relation `table.column->table.column`) and `checks` (the page's settings of item 21,
    the keys given replaced). A table's and a column's objects in `add_table`, `add_column` and
    `update_column` accept `ignore` too. `set_relation`, if `edit_database` has no operation to
    change a relation's cardinality and actions yet, is added for the fixes.
28. **`read_whiteboard`** on a Database page gives, beside its tables, enums, groups and
    relations, the page's `checks` settings, each object's `ignore`, and its problems' counts by
    severity (the list itself is `check_page`'s, so a read stays short on a large page).
29. The tools' descriptions say what a hint is and that agents may leave hints, as people may.

## Technical requirements and design

### Where the checks run: on the server only

The rules run in Rust only today (`crates/applied-server/src/diagram_rules/database.rs`); the
front asks `GET /v1/pages/{id}/problems` once what it shows is saved, and marks the board with
the answer. There is no front mirror of the rules (the side panel's many-to-many note is a
sentence, not a rule). The design checks stay there, for these reasons:

- **One implementation, one answer**: people and agents see the same problems, words and fixes;
  two copies would drift (the reserved words, the plural rules, the cycle's order).
- **The whole page**: the server reads every table of the page; the front only holds the chunks
  it has loaded, so a large page's cycle or "used by no column" is not computable there.
- **Off the frame**: the checks run after a save, on the server's reader, never in a frame.
- The cost is a delay (the save, then the request): acceptable, since a mark never blocks.

The front gets, in each problem, what it needs and nothing to compute: the rule, the marks, the
owner (for Ignore), the fixes with their exact edit. What the front gains is drawing (the hint
severity, the rows' buttons and menu, the Checks), reading and writing `ignore` in the
definitions, and applying a fix through `DatabaseEditing`.

### Data

- **Definitions** (`apps/web/src/diagrams/database-model.ts`, `crates/applied-server/src/
diagram_rules/model.rs`): an optional `ignore`, a list of rule ids sorted, at the end of a
  table, a column, an enum and a relation definition; left out when empty, so every definition
  written today keeps its exact text. The canonical form and the shared fixtures
  (`packages/contracts/fixtures/database-definitions.json`) gain cases with it. An unknown rule id
  in it is kept and ignored (a later rule, a rule removed).
- **Page settings**: `settings.checks` on a Database page, checked by the server's
  `settings_rule` (today it refuses every setting), which keeps only known keys and values.
- **Problem** (`diagram_rules/mod.rs`): `Severity::Hint`; `rule: &'static str`; `owner` (a
  brick, a brick and a column, or an arrow); `fixes: Vec<Fix>`. The JSON adds `rule`, `owner`,
  `fixes`; the API's answer becomes `{ problems, ignored, counts: { error, warning, hint,
ignored } }`. The order: errors, warnings, hints, each in the rules' order.

### Server

- `database.rs` is split as it grows: `database.rs` (the existing rules), `database_design.rs`
  (items 6–19), `naming.rs` (cases, words, plurals, conversions) and `reserved.rs` (the words), each
  pure functions of the page's tables, enums and relations, tested without a server.
- The rules are computed once per request from `page_contents`; the ignores and the page's
  `off` list filter the result (a rule off for the page is not computed at all).
- `edit_database`: `ignore`, `checks`, `set_relation` if missing; `fixes` are produced as those
  same operations, so an agent and the front apply the same thing.

### Front

- `PageProblem` gains `rule`, `owner`, `fixes`, the severity `hint`; `pageProblems` returns the
  lists and counts. The pill counts errors and warnings; `setProblems` marks nothing for a hint.
- `problems-panel.tsx`'s list: a row's fix button and ⋯ menu, the Hints heading, the Ignored
  foot; the Checks view in the Problems tab (`database-panel/checks-section.tsx`).
- A fix maps its operation to one `DatabaseEditing` call (rename, update a column, update a
  relation, delete a relation); Ignore and Stop ignoring update the owner's definition (one
  undo step); the Checks update the page through `updatePage(settings)` and ask the problems
  again.

### Performance

- The checks are linear in the page's columns and relations (sets of names, one graph walk),
  and the reserved words a hash set. A Database page of **2 000 tables of 20 columns and 3 000
  relations** is checked in **under 25 ms** on the server, reading included (a Rust test builds
  that page and measures `problems` in release; the bench's database scenario records the
  problems request's time).
- The answer carries at most **1 000 problems** (errors first) with the true counts; the list
  says "and n more" past it. The Hints list is drawn as rows in view only when it is long (lot 2,
  large schemas, may provide the list's virtualisation; until then the cap holds).
- No per-frame cost: hints draw nothing on the board; the marks are today's.
- The 1 000 000-brick scenarios are unchanged.

### Coordination with the other lots

- **Indexes** (`database-indexes.md`): item 6 reads the indexes when they land; `add_index` is
  then a fix. If the index spec defines its own index checks (a duplicate index, an index made
  useless by a longer one), they join this list as rules of their own.
- **Composite foreign keys and optional ends**: items 6, 12–17 read a relation's column pairs; a
  composite key is indexed when an index's first columns are its columns, in any order; item 13
  asks a unique set over all its columns. If ends gain an explicit optionality, item 16 compares
  it with the columns' not null.
- **Schemas and views**: names are compared within a schema; a view is never `lone-table` nor
  `fk-index`; reserved words and naming apply to every named object.
- All lots edit `model.rs` and `database-model.ts`: `ignore` is added at the end of each
  definition, so merges touch one line per definition.

## Acceptance criteria

1. Each check of items 6–19 marks what its row says, with its severity and message, on the
   cases of the use cases; a schema built as the gallery's Data model has no warning (hints
   allowed, listed).
2. Hints are listed under Hints, counted apart, and draw nothing on the board.
3. Each quick fix makes its one edit, undone by one Ctrl+Z, and its problem goes once saved.
4. Ignore for an object hides that problem only; it survives a reload, an undo of something else,
   a copy and paste; Stop ignoring brings it back. An error has no Ignore.
5. A check turned off in Checks disappears from the page and stays off after a reload; Naming
   set to snake_case hints a camelCase name, Consistent hints nothing on a page of fewer than 5
   styled names.
6. `check_page` and `edit_database` give rules, fixes and ignored problems; an agent applies a
   fix with the operation it was given, and ignores a problem with `ignore`.
7. The 2 000-table page is checked in under 25 ms; `pnpm check:full` passes; the bench passes.

## Out of scope

- New modelling objects (indexes, table checks, schemas, views, sequences, triggers, functions,
  partitions, policies): lot 1. Their own checks come with them.
- Detail levels and large-schema navigation: lot 2.
- Dialects: one list of reserved words and of limits for every page.
- Data checks (rows, statistics: Azimutt's checks on a live database): applied models a schema,
  it does not connect to a database. No import or export.
- Checks written by the user (a rule language), and checks of other diagram types.

## Open questions

Answered by the user on 2026-12-13 (the answers proposed here, all kept):

1. **Naming defaults to Consistent** (a hint, only once the page shows a clear style), table
   number Any, FK suffix Off: gentle by default, strict when chosen. The alternative, Off by
   default, would hide the most common advice until someone looks for it.
2. **A foreign key without an index is a hint**, not a warning: without dialects we cannot know
   that the database does not make it itself (MySQL does).
3. **Hints are not drawn on the board and not counted in the pill**: only errors and warnings
   are.
4. **A cycle is a warning only when it cannot be filled** (every key not null); otherwise a hint.
5. **Errors cannot be ignored**; warnings and hints can, per object and (design checks only) per
   page.

## Validation

- Rust unit tests per check (each message, severity, marks, owner, fixes), the naming conversions
  and plurals, the reserved list, Tarjan on cycles (self references, two cycles, a cycle with a
  nullable key), the ignores and the page's `off`, the 2 000-table timing.
- Shared fixtures: definitions with `ignore`, read and written the same in both languages.
- Front unit tests: a fix mapped to its `DatabaseEditing` call; Ignore writing the owner's
  definition.
- E2E (`board-database.spec.ts` or a new `board-database-checks.spec.ts`): a reserved word marked
  then renamed; a naming hint fixed and undone; a problem ignored and brought back; a check
  turned off for the page.
- Look at it in the app on the gallery's Data model and on a page built with mistakes.
- `pnpm bench -- -g database`.

## As built

2026-12-13, on `claude/db-design-checks-661dbf`.

- **Server** (`crates/applied-server/src/diagram_rules/`): `database_design.rs` (items 6 to 19, the
  page's `Checks`, `is_indexed`, Tarjan without recursion), `naming.rs` (words, cases, the page's
  own case, singular and plural), `reserved.rs` (185 words: PostgreSQL's and MySQL's reserved
  words with SQLite's that need quotes). `mod.rs`: `Severity::Hint`, a problem's `rule`, `owner`
  and `fixes`, `Checked` (the problems, those ignored, the counts, each list cut at 1 000) and
  `checked_page`; the existing rules got ids (`duplicate-name`, `no-columns`, `no-primary-key`,
  `column-name`, `duplicate-column`, `no-type`, `unknown-type`, `enum-values`, `relation-ends`,
  `relation-type`, `relation-key`, `many-to-many`). `GET /v1/pages/{id}/problems` answers
  `{ problems, ignored, counts }`. The page's settings accept `checks`, written whole with every
  key.
- **The foreign key's index** (item 6) asks `is_indexed(table, columns)`, which asks the indexes'
  `covering_index` (`database-indexes.md`, merged with it): an index without a condition leading
  with the columns, the primary key leading with them, or the one column marked unique.
- **Agents**: `edit_database` gained `set_relation` and `unrelate` (the later of two relations
  alike) for the fixes, `ignore` and `checks`; `ignore` on `add_table`, the columns and `relate`.
  `check_page` and `edit_database` answer `problems`, `ignored`, `counts`; `read_whiteboard`
  gives `checks`, each object's `ignore`, and the counts under `problems`.
- **Front**: the definitions read and write `ignore` (`database-model.ts`, fixtures `ignores`);
  `DatabaseEditing` gained the optional `keyOfId` and `deleteRelation`, which the fixes use; the
  Problems tab is `database-panel/database-problems.tsx` and its edits `problem-fixes.ts`; the
  page's checks are read by `diagrams/database-checks.ts` (outside the panel, which loads on
  demand) and saved by the engine's `notebook.setPageSettings`. The board marks no hint; the pill
  and the tab count errors and warnings.
- **Measured**: the 2 000-table page (20 columns each, 3 000 relations) is checked in about 12 ms
  in release (the best of 5 runs, `a_large_page_is_checked_quickly`).
