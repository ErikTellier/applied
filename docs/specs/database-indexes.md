# Database indexes, table checks and generated columns

## Status

Approved, 2026-12-13, with the open questions answered (see Open questions): `INCLUDE` columns
later, `IX` on every column of an index, the footer folded to one line until the table is hovered
or selected. Lot 1 (modelling) of the database market
survey; written alongside the other lots' specs (composite foreign keys, schemas and views, large
schemas, design checks), which it leaves out (see Out of scope) but gives a model to rely on (see
"The index model other specs rely on").

## Depends on

- `database-editor.md` (built, on `dev`): a table is one brick whose text is its definition
  (`database-model.ts`, `diagram_rules/model.rs`), its size computed by one function in both
  languages (`database-layout.ts`, `diagram_rules/layout.rs`), edited through the side panel
  (`ui/database-panel/`) and the ribbon (`ui/database-tab.tsx`), checked by the rules
  (`diagram_rules/database.rs`), and changed by agents with `edit_database`.
- `diagram-pages.md`: the Problems tab and its marks.
- `undo-redo.md`, `copy-paste.md`: every edit below is one change of the table's brick, undone,
  copied and pasted with it.

## Objective

A table on a Database page can hold what a real schema puts on a table besides its columns:

- its **indexes**: on one column or several in a given order, unique or not, each column
  ascending or descending, with an optional name, a method (btree, hash, gin, gist…), on
  expressions as well as columns, and partial (a `WHERE` condition);
- its **check constraints** at table level: named, an expression over several columns
  (`ends_at > starts_at`), next to the column's own check that exists already;
- its **generated (computed) columns**: a column whose value is an expression of the others,
  stored or virtual.

They are parts of the table's object, as its columns are: written in its definition, drawn on its
block, edited through fields in the side panel and icons in the ribbon, checked by the rules,
and read and written by agents. Nothing is typed as SQL text but the expressions themselves, and
nothing is imported or exported.

## Use cases

1. Someone selects `orders.customer_id` and `orders.created_at` (click, Shift+click), presses I:
   an index on the two columns is made, in that order, its automatic name
   `orders_customer_id_created_at_idx` shown in the table's footer; both rows show the `IX` pill.
   In the side panel they set `created_at` descending.
2. Someone opens `users` in the side panel, Indexes, "+ Add index", picks "Expression" and writes
   `lower(email)`, switches Unique on, names it `users_email_ci_key`: case-insensitive unique
   emails.
3. Someone adds a partial index on `sessions.user_id` with the condition `revoked_at IS NULL`;
   the footer reads `sessions_user_id_idx (user_id) WHERE revoked_at IS NULL`.
4. Someone sets a `documents.body_tsv` index's method to GIN; the footer shows the `GIN` pill.
5. Someone adds a check `ends_at > starts_at` named `bookings_dates_check` to `bookings`; it is
   listed in the footer, under the indexes.
6. Someone makes `order_lines.total` generated: `quantity * unit_price`, stored. Its row shows
   the `GEN` pill; its Default and Auto-increment are disabled.
7. Someone renames `orders.created_at` to `placed_at`: the index keeps the column, and the check
   and generated expressions that named `created_at` now name `placed_at`.
8. Someone deletes `orders.customer_id`: it leaves the index on `(customer_id, created_at)`,
   which is now on `(created_at)`; an index left with no part is deleted with it.
9. An agent adds the same index with `edit_database` (`add_index`), and reads every index, check
   and generated column back with `read_whiteboard`.
10. Someone makes the same index twice: the Problems tab warns "orders has two indexes alike:
    orders_customer_id_idx and idx_orders_customer"; nothing is refused.

## Key functionality

### The objects

1. **An index** belongs to a table and has:
   - its **parts**, in order (at least one): each a **column** of the table or an
     **expression** (`lower(email)`), and a **direction**, ascending (the default) or
     descending;
   - **Unique** (a switch);
   - a **method**: the database's default (btree, written as none), or one of `btree`, `hash`,
     `gin`, `gist`, `brin`, `spgist` (PostgreSQL), `fulltext`, `spatial` (MySQL); one list for
     every page, as the types are;
   - a **condition** (`WHERE`, optional): a partial index;
   - a **name** (optional). With none, its **automatic name** is shown in grey: the table's name,
     its parts' columns (`expr` for an expression) joined by `_`, then `_key` for a unique index
     or `_idx` otherwise (PostgreSQL's convention: `orders_customer_id_created_at_idx`). It is
     computed, never stored, so it follows renames;
   - a **note**.
2. **A table check** belongs to a table and has an **expression** (required), a **name**
   (optional; automatic `<table>_check`, then `<table>_check1`, `_check2`… by its place, as
   PostgreSQL names them) and a note. A column keeps its own check (`database-editor.md` item 2);
   the table's checks are for conditions over several columns.
3. **A generated column** is a column with a **generation expression** and a **kind**, **stored**
   (the default: computed on write and kept) or **virtual** (computed on read). It has no default
   and no auto-increment: setting it clears both, as auto-increment clears the default today. It
   can still be a key, not null, unique, indexed and checked.
4. **Expressions** (an index part, a condition, a check, a generation) are SQL text, written as
   the database would take it, never parsed beyond what the rules need (item 20) and the renames
   (item 5). An empty expression is a problem, never a refusal.

### Following the columns

5. **A column renamed** keeps its indexes (an index part names its column by its id), and its
   name is replaced in the table's expressions: the checks, the generated columns, the indexes'
   expressions and conditions, and the columns' own checks. Only whole names outside quotes and
   string literals are replaced (`created_at`, not `created_at_utc` nor `'created_at'`); one edit,
   one undo step.
6. **A column deleted** is taken out of the indexes; an index left with no part is deleted in the
   same edit. Expressions that name it are left as they are and marked (item 20).
7. **Columns reordered** change nothing: an index's order is its own.
8. **A table renamed**: the automatic names follow (they are computed).
9. **A table copied, duplicated or pasted** takes its indexes and checks (they are in its text).
   An index name given by hand that is taken on the page gets `_2`, as the table's name does,
   because index names are page-wide (item 20).

### Drawing on the table's block

10. **A row's marker**: a column that is part of an index (as a column, not inside an
    expression) shows the pill **`IX`** among its flags, after `CK`; a generated column shows
    **`GEN`**, after `AI`. The flags' order becomes `AI GEN NN CK IX`. The pills are the existing
    flags' (`flagsOf`), so the row's width counts them in both languages.
11. **The footer, folded**: a table with indexes or checks has a footer under its rows, a thin
    line across the card then **one line** summing them up, `3 indexes · 1 check` (`1 index`,
    `2 checks`), its index glyph in the badge's column, in the type's grey. A table with neither
    has no footer, so the tables made so far keep their size.
12. **The footer, unfolded**: while the table is **hovered or selected** (and the zoom is 50 % or
    more), its footer unfolds downward, over what lies under the table, as a sheet joined to the
    card (the card's white, border and bottom corners), one line per index then one per check, in
    their order:
    - an index's line: its glyph in the badge's column (the index glyph; the key glyph for a
      unique index), its name (the automatic one in grey), its pills (`UQ` when unique, the method
      in capitals when it is not the default: `GIN`, `HASH`), then its parts in the type's font,
      `(customer_id, created_at DESC)`, an expression as written, and a condition after them:
      `WHERE revoked_at IS NULL`;
    - a check's line: the check glyph, its name (the automatic one in grey), then its expression.
      A line is cut with "…" at the card's width; its whole text is in the side panel. The sheet
      is drawn by the overlay, so it costs nothing to the board's chunks and is never saved: the
      block's box stays the folded one. The "+" of a table (`database-editor.md` item 14) moves to
      the sheet's bottom while it is unfolded, and the pointer on the sheet keeps the table
      hovered.
13. **Size**: the folded footer adds its line of 1, `FOOTER_PADDING_Y` (6) above and below its
    summary and `FOOTER_ROW` (26) for it; the summary's width counts in the block's width as the
    rows' do. `tableSize` and `table_size` compute it alike; `database-sizes.json` gains cases with
    footers. The unfolded sheet's lines are `FOOTER_ROW` each, `FOOTER_PADDING_Y` above and below.
14. **Zoom**: the folded line follows the rows' levels (`database-editor.md`): a bar under 50 %,
    gone under 20 % with the rows; the sheet unfolds only from 50 %. Lot 2's detail levels may hide
    the footer (their spec decides).
15. **Marks**: a problem on an index or a check outlines the folded line (the problem's text names
    the index or check), and its line in the sheet when unfolded.

### Selecting and editing

16. **Selecting**: with a table selected, a click on a footer line **selects that index or that
    check** (its line tinted in the accent) and opens it in the side panel; Escape goes back to the
    table; Delete deletes it; Enter opens it in the side panel (its first field focused). A footer
    line is not dragged: a drag from it moves the table, as from a row.
17. **The side panel**, a table selected (`database-editor.md` item 12), gains two lists after its
    Columns, folded as the columns are and opened in place by a click:
    - **Indexes**: a row each (glyph, name or automatic name, its parts in short, `UQ`), "+ Add
      index" at the end (an index on the column open, or on the first column that is not the key,
      its parts open). An index open shows:
      - **Name** (its placeholder the automatic name);
      - **Columns**: its parts in order, each dragged by its handle to reorder, each a **column
        picker** (the table's columns, then "Expression…", which turns the part into an
        expression field), an **Asc / Desc** segmented switch, and × to remove it; "+ Add column"
        and "+ Add expression" under them;
      - **Unique** (a switch), **Method** (a list: Default, then the methods of item 1);
      - **Condition** (a field, its placeholder "Partial index: a condition, e.g. deleted_at IS
        NULL");
      - **Note**, **Delete index**.
    - **Checks**: a row each (glyph, name or automatic name, its expression), "+ Add check". A
      check open shows **Name**, **Expression** (focused when it is new), **Note**, **Delete
      check**.
    - **A column open** gains, after Auto-increment, **Generated**: a switch, then when on an
      **Expression** field and **Stored / Virtual** (a segmented switch, Stored by default);
      while it is on, Default and Auto-increment are disabled with "Generated column". Under the
      column's fields, "In indexes:" lists the indexes it is part of, each a link that opens it.
      Every field is saved as it is changed, one undo step per field, as the columns' are.
      Expression fields are monospace, one line that grows to three.
18. **Keys** on selected columns (beside K, N, U): **I** makes an index on them, in the table's
    order, opened in the side panel; **Shift+I** makes it unique. On a Database page with columns
    selected, I is the index's; elsewhere it stays the icon library's, as N is not null on
    columns and Note elsewhere.

### The ribbon (icons only, names and keys in tooltips)

19. Its tabs (`database-editor.md` item 19) gain:
    - **Table**: Add index, Add check (after Add column);
    - **Column**: Index (I), Unique index (Shift+I), Generated (a toggle: on, the column becomes
      generated with an empty expression and the side panel opens on it);
    - **Index** (a selected index, a new tab): Unique (a toggle), Method ▾ (the list, the current
      one checked), Descending (a toggle on every part at once, mixed shown as such), Edit (Enter:
      the side panel), Delete;
    - **Check** (a selected check, a new tab): Edit (Enter), Delete.
      New glyphs: index, unique index, check, generated (`fx`), drawn as the ribbon's others are.

### Rules (Problems tab)

20. Added to `diagram_rules/database.rs`, each marking its table and the index's or check's footer
    line, or the column's row; nothing is refused:
    - **Errors**
      - an index with no part: "<index> has no columns";
      - an index part on a column the table does not have: "<index> refers to no column" (a hand
        or agent-made definition; the editor never leaves one);
      - an index part, a check or a generation with an empty expression: "<index> has an empty
        expression", "<check> is empty", "<table>.<column> is generated from nothing";
      - the same column twice in an index: "<index> has <column> twice";
      - two indexes with the same name on the page, or an index named as a table: "Two indexes
        are named <name>", "A table and an index are named <name>" (PostgreSQL keeps tables and
        indexes in one namespace);
      - two checks of a table with the same name: "<table> has two checks named <name>";
      - a generated column that names itself: "<table>.<column> is generated from itself".
    - **Warnings**
      - **two indexes alike**: the same parts (columns or expressions, compared as written with
        spaces and case ignored) in the same order with the same directions, the same condition
        and method: "<table> has two indexes alike: <a> and <b>". An index alike to the primary
        key (unique or not, no condition, its parts the key's columns in order), or a one-column
        unique index on a column marked Unique, is alike too: "<index> repeats the primary key",
        "<index> repeats <column>'s unique";
      - a unique index whose method cannot be unique (anything but the default and btree):
        "A <method> index cannot be unique";
      - an expression (an index's, a condition, a check, a generation) naming a word that is
        neither a column of the table, nor a function called (a name followed by `(`), nor an SQL
        keyword or literal (a fixed list: `and`, `or`, `not`, `null`, `true`, `false`, `is`, `in`,
        `between`, `like`, `case`, `when`, `then`, `else`, `end`, `current_date`…), nor a type after
        `::`: "<check> names <word>, not a column of <table>". It catches the expression left
        behind by a deleted column;
      - a generated column whose expression names another generated column: "<table>.<column> is
        generated from <other>, itself generated" (refused by PostgreSQL, allowed by MySQL).
21. **The names of an expression** are found by one small tokenizer, written in both languages
    (`expressionNames`, `renameInExpression`), skipping quoted identifiers' quotes, string
    literals, numbers and operators; shared fixtures hold its cases. It is what items 5 and 20
    use, and nothing else parses an expression.

### Agents

22. **`edit_database`** gains:
    - `add_index`: `table`, `columns` (a list, each a column's name, `{ "column": name, "desc":
true }` or `{ "expr": "lower(email)", "desc": false }`), `unique`, `method`, `where`,
      `name`, `note`;
    - `update_index`: `table`, `index` (its name or automatic name), and any field of
      `add_index` (`columns` replaces the parts);
    - `add_check`: `table`, `expr`, `name`, `note`; `update_check`: `table`, `check` (its name or
      automatic name), `expr`, `name`, `note`;
    - `remove` and `rename` take `index` or `check` beside `table`, as they take `column`;
    - `add_table` takes `indexes` and `checks` lists in those forms; a column's object (in
      `add_table`, `add_column`, `update_column`) takes `generated`: `{ "expr": …, "stored":
true }`, a string (stored), or null to make it a plain column again;
    - `rename` of a column rewrites the expressions as item 5 says.
      An index or a check is refused only when it cannot be made: an unknown table, an unknown
      column named in `columns`, a name not found for `update_*`. Its answer's `ids` give each
      index and check made, by name, with its id.
23. **`read_whiteboard`** gives, for each table, `indexes`: `[{ id, name, auto_name, unique,
method, columns: [{ column, desc } | { expr, desc }], where, note }]` (columns by name),
    `checks`: `[{ id, name, auto_name, expr, note }]`, and for each column `generated`: `{ expr,
stored }` or null.

## Technical requirements and design

### The definition (still version 1, keys added)

The table's text keeps its canonical form (`database-editor.md`, "Data") and its version `v` 1:
the new keys are written **only when set**, so a table without them keeps its text to the byte (no
fixture, size or saved board changes), and the other sessions changing the same definition at the
same time merge with it easily:

```json
{"v":1,"name":"orders","icon":null,"note":null,"next":9,
 "columns":[{"id":1,"name":"id","type":"uuid","pk":true,"notNull":true,"unique":false,
   "increment":null,"default":null,"check":null,"note":null},
   {"id":4,"name":"total","type":"numeric(10,2)",…,"default":null,
   "generated":{"expr":"quantity * unit_price","stored":true},"check":null,"note":null}],
 "indexes":[{"id":7,"name":null,"unique":false,"method":null,
   "parts":[{"column":2,"expr":null,"desc":false},{"column":3,"expr":null,"desc":true}],
   "where":null,"note":null}],
 "checks":[{"id":8,"name":"orders_dates_check","expr":"shipped_at >= placed_at","note":null}]}
```

- **Keys in a fixed order**: the table's `v, name, icon, note, next, columns, indexes, checks`; a
  column's adds `generated` after `default`, written only when set; an index's `id, name, unique, method, parts, where,
note`; a part's `column, expr, desc` (exactly one of `column` and `expr` set); a check's `id,
name, expr, note`. `indexes` and `checks` are written only when not empty.
- **One counter for every part of a table**: `next` gives the ids of columns, indexes and checks
  alike, so an id is unique in its table whatever it names. Ids are stable (never reused), so the
  panel, the selection and the problems' marks hold an index or a check through edits and
  reorders, and the problems' existing `columns: [{ brick, id }]` mark a footer line with no new
  field. `readTable` keeps `next` above every id.
- **Reading is lenient, as today**: a table without `indexes`, `checks` or `generated` reads with
  them empty; an index or a check with no id or an id seen before is left out; a part with
  neither a column id nor an expression string is left out; an unknown method reads as null; an
  index whose parts all went is kept with none (the rules mark it). No migration.
- `TableDef` gains `indexes: IndexDef[]` and `checks: CheckDef[]`, `ColumnDef` gains `generated:
{ expr: string; stored: boolean } | null`; the Rust mirror (`model.rs`) the same.
  `updateColumn` clears `default` and `increment` when `generated` is set.
- **Pure edits** in `database-model.ts` (and their mirrors where `edit_database` needs them):
  `addIndex(table, parts, unique?)`, `updateIndex`, `removeIndex`, `moveIndexPart`, `addCheck`,
  `updateCheck`, `removeCheck`, `autoIndexName`, `autoCheckName`, `renameColumn` (the name and the
  expressions, item 5), and `removeColumns` taking the columns out of the indexes (item 6).
- A table with many indexes stays well under the definitions' 20 000 characters
  (`MAX_DEFINITION_LENGTH`): an index is about 150.
- **Shared fixtures**: `database-definitions.json` gains a table with indexes (column, expression,
  descending, partial, unique, method), checks and a generated column, and broken parts dropped (the
  existing cases are unchanged); `database-sizes.json` gains tables with footers; a new
  `database-expressions.json` holds the tokenizer's cases (an expression → its names; a rename →
  the expression rewritten), checked by both suites.

### The index model other specs rely on

Lot 3's design checks (for example "a foreign key without an index") and lot 1's composite foreign
keys read indexes through this model and nothing else:

- `TableDef.indexes` (`model.rs`: `TableDef::indexes`) as above: parts in order, a part a column id
  or an expression.
- **`coveringIndex(table, columnIds)`** / `covering_index`, in both languages: the first index
  that serves a lookup on those columns, or none. An index serves them when its **leading parts**
  are exactly those columns, in any order, as columns (not expressions), and it has **no
  condition**. The **primary key** (its columns in the table's order) and a column marked
  **Unique** count as indexes here, as the database makes one for each. It answers which one
  (`{ kind: 'index', id } | { kind: 'primary' } | { kind: 'unique', column }`) so a rule can name
  it.
- The automatic names (`autoIndexName`) are the ones the rules print.

### Front

- **Model and sizes**: `database-model.ts`, `database-layout.ts` (`flagsOf` with `GEN` and `IX`,
  the footer's lines and their widths, `footerAt(y, table)` for hit testing beside `rowAt`).
- **Drawing**: `table-blocks.ts` lays out the footer's lines (glyph, name, pills, parts) as it
  lays out rows, cached by text and width; `board-blocks.ts` draws the separator and the glyphs;
  the texts' layers draw the lines' texts. No new per-frame work: a footer is laid out once per
  table version, as rows are.
- **Selection**: `DatabaseSelection` gains `{ kind: 'index'; table; id }` and `{ kind: 'check';
table; id }`; the engine's click on a selected table's footer line selects it; the overlay tints
  its line.
- **Panel**: `ui/database-panel/` gains `index-fields.tsx` and `check-fields.tsx`, the Indexes and
  Checks lists in `table-section.tsx`, Generated in `column-fields.tsx`; all through
  `DatabaseEditing.setTable`, as the columns' fields.
- **Ribbon**: `database-tab.tsx` gains the buttons and the Index and Check tabs of item 19.
- **Rules on the front**: none; the Problems tab shows the server's.

### Server

- `diagram_rules/model.rs`: the definition's new keys, the reading rules above, `covering_index`,
  the automatic names, the tokenizer (`expression.rs`, a new module beside `columns.rs`).
- `diagram_rules/layout.rs`: the footer and the new flags.
- `diagram_rules/database.rs`: the rules of item 20, with unit tests as the existing ones.
- `agents/database.rs`: the operations of item 22, the view of item 23; the tool's description in
  `tools.rs`.
- The gallery's Data model gains a few indexes (a composite, a partial, an expression), a table
  check and a generated column, made with `edit_database`, with no problem.

### Performance

The footer is laid out and measured once per table version, as the rows are; the bench's Database
scenario (200 tables of 10 columns) gets an index and a check on every table and must keep its
figures (16.7 ms median frame). The 1 000 000-brick scenarios are untouched (no format changes:
it is all inside a text).

## Acceptance criteria

1. Use cases 1 to 8 work in the app, each edit undone by one Ctrl+Z.
2. An index's parts follow column renames and deletions; expressions follow renames.
3. A table with indexes and checks has a footer; one with none has the size it had before.
4. The block's size is the same, within the fixtures' tolerance, on the front and the server.
5. The rules of item 20 find their cases; the gallery's Data model has none.
6. `edit_database` makes, changes and removes indexes, checks and generated columns;
   `read_whiteboard` gives them back as item 23 says.
7. A table made before reads with no index, check or generated column, and keeps its text when
   edited without adding one.
8. `pnpm check:full` passes; `pnpm bench -- -g database` passes.

## Out of scope

- Composite foreign keys, optional relation ends (another lot 1 spec), schemas and views,
  sequences, triggers, functions, partitions, row level security (another).
- Detail levels, focus, path, search, one model on several pages (lot 2); the footer's showing or
  hiding at a detail level is theirs.
- Design checks beyond the integrity rules of item 20, such as "a foreign key without an index",
  "too many indexes", naming conventions (lot 3, through `coveringIndex`).
- An index's `INCLUDE` columns (later, the user's answer), `NULLS FIRST / LAST`, operator classes, collations, prefix lengths
  (MySQL's `name(10)`), storage parameters, tablespaces; exclusion constraints.
- Checking an expression's SQL (its syntax, its types): an expression is text, checked only for
  emptiness and the names it uses.
- SQL or DBML import and export (rejected).

## Open questions

Answered by the user on 2026-12-13:

1. **`INCLUDE` columns** (PostgreSQL's covering indexes): later, out of scope here.
2. **The row's marker**: `IX` on every column that is part of an index (item 10).
3. **The footer**: folded to one line (`3 indexes · 1 check`) until the table is hovered or
   selected (items 11 and 12).

## Validation

- Unit tests (both languages, on the shared fixtures): reading and writing the new keys, the
  tables made before unchanged, broken parts dropped; the sizes with footers; the tokenizer and the renames;
  `coveringIndex`; every pure edit (add, change, reorder parts, delete; a column deleted or
  renamed); the rules of item 20.
- E2E (`board-database.spec.ts`): use case 1 by keys (I) and the panel (descending); a partial
  expression index from the panel; a check; a generated column disabling Default; a rename
  rewriting an expression; a column deleted leaving its index; the Problems tab finding two
  indexes alike; undo of each.
- Server integration: `edit_database` with every new operation and its refusals; `read_whiteboard`
  giving them back.
- Look at the gallery's Data model in the app, as the user opens it (no `?stats`).
- `pnpm bench -- -g database`, then the whole bench; `pnpm bench:baseline` if accepted.

## As built

- **The unfolded footer** hangs under the card (its folded line stays, as the list's title) rather than
  over the folded line: the board's texts are drawn over the overlay, so a sheet over the folded
  line showed its summary through it. It is the overlay's (`selection-overlay.ts`, `drawSheet`), from
  `DatabaseDecor.sheet` that `database-interaction.ts` sends: the lines are those `table-blocks.ts`
  lays out with the folded footer (`BlockFooter.lines`), so nothing new is laid out per frame. Its
  texts are a small pool of Pixi texts rasterized at a power of two of their size, so a zoom
  draws them again only when it crosses one. A line's name takes up to two thirds of the row (half
  cut the automatic names too often). The glyphs are drawn as strokes: three bars for an index (on
  the ink's badge when it is unique, instead of a key), a tick for a check.
- **A press on a footer line** selects its index or check and does not drag the table: the sheet
  reaches below the card, where the selection does not know the table (item 16's "a drag from it
  moves the table" is not built).
- **Marks** (item 15): a problem on an index or a check outlines its table, as before; the line
  itself is not outlined yet.
- **Expression fields** are one-line monospace inputs; they do not grow to three lines.
- **Keys**: I and Shift+I are the interaction's while columns are selected (the engine gives the
  Database page's keys first); the ribbon's Column tab offers the same, and Table gains Add index
  and Add check. The Method menu lists the methods in capitals.
- **E2E** is in its own file, `apps/e2e/tests/board-database-indexes.spec.ts`, to keep
  `board-database.spec.ts` free for the sessions building beside this one. A column renamed and a
  column deleted are covered by the unit tests of both languages and the server's `mcp` test.
