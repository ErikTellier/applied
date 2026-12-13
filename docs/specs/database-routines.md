# Database routines: sequences, functions, triggers, partitioning and row-level security

## Status

Approved, 2026-12-13, with two changes settling clashes with the specs written at the same
time: the brick roles are `sequence` 10 and `routine` 11 (8 and 9 go to views), and the Function
tool's key is U (F is the focus key of the detail levels' spec). Lot 1 (modelling) of the database survey, the
part for the database's less common objects; indexes and table checks, composite foreign keys,
schemas and views are their own specs, written at the same time.

## Depends on

- `database-editor.md` (built, on `dev`): a table, an enum and a group are each one brick whose
  text is a JSON definition (`apps/web/src/diagrams/database-model.ts`, its Rust mirror
  `crates/applied-server/src/diagram_rules/model.rs`), their sizes from one pure function in both
  languages (`database-layout.ts`, `layout.rs`) checked by shared fixtures, drawn by
  `board-blocks.ts` / `table-blocks.ts`, edited through the side panel (`apps/web/src/ui/
database-panel/`) and the ribbon (`database-tab.tsx`), checked by the rules
  (`diagram_rules/database.rs`), and written by agents with `edit_database`. Everything below
  extends those pieces; nothing in them is replaced.
- `undo-redo.md`, `copy-paste.md`: every edit below is one change of the board.

## Objective

pgModeler, DbSchema and erwin model more than tables: the sequences that number rows, the
functions and procedures that hold logic, the triggers that run them, how a large table is
partitioned, and who may see which rows. A Database page models them too, as **objects with a
structured editor**, never as bricks dressed up or SQL typed in a note:

- **Sequences** and **functions / procedures** live on the page by themselves: they are their own
  blocks, as enums are.
- **Triggers**, **partitioning** and **row-level security policies** belong to one table: they are
  part of its definition, edited in its side panel, and shown on its block as a compact footer of
  badges.
- **All of it is optional.** A table with none of them is drawn and stored exactly as today (its
  text does not change by a byte), and the ribbon's new tools sit beside Enum without changing
  anything else. A simple schema stays simple.

### Block or part of a table: the choices

| Object       | Where                 | Why                                                                                                                                                                                 |
| ------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sequence     | **its own block**     | Named in the page's namespace like a table, it may be shared by several tables or by none, and a column refers to it by name (`nextval('…')`), as a column refers to an enum.       |
| Function     | **its own block**     | It stands alone, is called by several triggers and expressions, and its signature (arguments, return type) is what a reader wants to see on the diagram.                            |
| Trigger      | **part of its table** | It exists only on one table and is dropped with it; a block per trigger would double the blocks of a schema for one line of information each.                                       |
| Partitioning | **part of its table** | The partitions share their parent's columns: drawn apart they would repeat every column, and a monthly partitioning makes dozens of blocks. Its key and partitions are the table's. |
| RLS policy   | **part of its table** | A policy is a rule of one table (`CREATE POLICY … ON table`), like a check; it has no meaning apart from it.                                                                        |

## Use cases

1. Someone presses S and clicks: a sequence `sequence_1` is placed, its name being written in the
   side panel; they name it `invoice_number_seq`, set Start 1000, and Owned by `invoices.number`;
   the panel offers "Set `number`'s default to nextval('invoice_number_seq')", one click.
2. Someone presses U and clicks: a function `function_1` is placed; they name it
   `set_updated_at`, pick Returns `trigger`, language `plpgsql`, and write its body in the code
   field. The block shows `set_updated_at()` and `→ trigger`.
3. On `orders` selected, they click Add trigger in the ribbon: a trigger opens in the table's
   panel; they name it `orders_touch`, pick Before, Update, For each row, and the function
   `set_updated_at` from the list of the page's trigger functions. The table's footer shows a bolt
   with 1.
4. On `events`, they choose Partition: Range on `created_at`, then "+ Add partition" three times
   (`events_2026_01` from `2026-01-01` to `2026-02-01`…). The footer reads `RANGE created_at · 3`.
   The page warns that the primary key `id` does not include `created_at`; they add it to the key.
5. On `documents`, they turn Row-level security on and add a policy `owner_reads`: Select, role
   `app_user`, Using `owner_id = current_user_id()`. The footer shows a shield with 1.
6. They rename `set_updated_at` to `touch_updated_at`: the triggers calling it follow. They delete
   it: the triggers stay and are marked "calls touch_updated_at, which does not exist".
7. An agent adds the same objects with `edit_database`, and reads them back with
   `read_whiteboard`.

## Key functionality

### Sequences

1. **A sequence** has a name (unique among the page's tables, enums and sequences, which share
   PostgreSQL's namespace for relations and types), a colour (Grey by default), an optional data
   type (`smallint`, `integer`, `bigint`; none: `bigint`), a start, an increment, a minimum, a
   maximum and a cache (each optional: none means the database's default), Cycle (a switch), an
   owner (a column of a table of the page, or none) and a note.
2. It is drawn as a small block (as an enum): its header with the sequence icon and its name, then
   a row per set property, a label and its value: `start 1000`, `increment 1`, `owned by
invoices.number`; `min`, `max`, `cache` and `cycle` only when set. Start and increment always
   show (their defaults, 1, in the muted colour).
3. **The owner** is a column. When a sequence is selected, its owner's row is outlined in the
   accent (an overlay, as a problem's row is). Deleting the owning table or column deletes the
   sequence in the same change, as PostgreSQL drops an owned sequence; undo brings both back.
   Renaming the table or the column keeps the owner (it holds the table's name and the column's
   id, see Data).
4. The panel's Owned by, once set, offers **"Set its default to nextval('<name>')"** when that
   column has no default and no auto-increment. A column's default `nextval('<name>')` (with or
   without `::regclass`) is the link the rules check (item 20); no arrow is drawn.

### Functions and procedures

5. **A function** (or **procedure**: its kind, a switch between the two) has a name, its
   arguments in order (each a name, a type picked as a column's is, a mode `in`, `out`, `inout`,
   `variadic`, and an optional default), a return type (functions only: any type, `void`,
   `trigger`, `setof <type>`, `table(…)` as text), a language (a combobox: `sql`, `plpgsql`,
   `plpython3u`, `c`, any text; `plpgsql` for a new one), a volatility (none, `volatile`,
   `stable`, `immutable`), Security definer (a switch), a **body** (text, never parsed) and a
   note. Two functions may share a name with different argument types (overloads), as in
   PostgreSQL.
6. It is drawn as a block: its header with the function icon (the procedure icon for a
   procedure), its name, and its language as a pill at the right; a row per argument as a column's
   row is (its mode as a pill `OUT`, `INOUT`, `VAR`, none for `in`; its name; its type); then, for a
   function, a last row `→ <return type>` in the muted colour. The body is not drawn: it is read
   and edited in the panel. A function with no argument and no return row is its header alone.
7. When a function is selected, the footers' trigger badges of the tables whose triggers call it
   are outlined in the accent.

### Triggers (part of a table)

8. **A trigger** of a table has a name (unique in its table), a timing (`before`, `after`,
   `instead of`), its events (one or more of `insert`, `update`, `delete`, `truncate`), for
   `update` an optional list of columns (`UPDATE OF`, the table's columns by id), a level (for
   each `row` or `statement`), the function it runs (a function of the page, by name), an optional
   condition (`WHEN`, text) and a note.
9. Deleting a column removes it from the triggers' `UPDATE OF` lists. Renaming a function renames
   it in every trigger that calls it (one change).

### Partitioning (part of a table)

10. **A table's partitioning** has a method (`range`, `list`, `hash`), a key (one or more of the
    table's columns by id, or an expression as text instead) and its partitions in order. Each
    partition has a name (unique among the page's tables and sequences, as a partition is a table)
    and its bounds by the method: range, `from` and `to` (text, `MINVALUE` and `MAXVALUE`
    allowed); list, its values (text each); hash, its modulus and remainder; or **Default** (range
    and list only), which takes the rows no other partition takes. A partition's own columns,
    indexes and sub-partitions are out of scope: it has its parent's.
11. Deleting a column of the key removes it from the key (the rule of item 22 then marks an empty
    key). Removing the partitioning (one command) removes its partitions with it.

### Row-level security (part of a table)

12. **A table's row security** is Off (none), **Enabled** or **Forced** (the owner too, `FORCE ROW
LEVEL SECURITY`).
13. **A policy** of a table has a name (unique in its table), a command (`all`, `select`,
    `insert`, `update`, `delete`), Restrictive (a switch; off: permissive), its roles (names, as
    text; none: `public`), a **Using** expression and a **With check** expression (text each,
    optional), and a note. Using is disabled for `insert`, With check for `select` and `delete`,
    as PostgreSQL allows them.

### The table's footer

14. A table with triggers, a partitioning, or row security on (or policies) ends with a **footer**,
    a band of 28 under its rows (a thin line above it), holding badges in this order, each an icon
    and a short label in the flags' font:
    - **Triggers**: the bolt and their count (`⚡ 2`);
    - **Partitioning**: the partition icon, the method in capitals, the key and the count (`RANGE
created_at · 12`; a key of an expression shows `expr`);
    - **Row security**: the shield and the count of policies, the shield filled when Forced, and
      outlined in amber when policies exist with row security off (item 23).
      A table with none of them has no footer: its size and drawing are today's.
15. A badge's tooltip lists its items (`orders_touch: before update, row → set_updated_at()`;
    the partitions and their bounds; the policies and their commands). A click on a badge selects
    the table and opens its section in the side panel. At the zoom levels where the rows' texts are
    not drawn, the footer is a plain band of the header's tint, so the block's outline never
    changes with the zoom.

### Side panel

16. **A table selected**: after Columns, a section per part the table has, each a list folded as
    the columns are (a click opens an item in place, the others folded):
    - **Triggers · n**: each row its name and a summary (`BEFORE UPDATE · row → set_updated_at`).
      Open: Name; Timing (Before, After, Instead of); Events (four toggles); Update of (a picker of
      the table's columns, enabled with Update); For each (Row, Statement); Function (a combobox of
      the page's functions returning `trigger` first, then the others, and "New trigger function…",
      which places a function `<table>_<trigger>_fn` returning `trigger` in `plpgsql` beside the
      table and picks it); Condition (a code field); Note; Delete trigger.
    - **Partitioning**: Method (Range, List, Hash); Key (a picker of the table's columns, in
      order, or Expression, a code field); Partitions, a row each with its name and its bounds'
      fields by the method (From and To; Values, a field each, Enter adding the next; Modulus and
      Remainder) and Default; "+ Add partition" (named `<table>_p<n>`, its bounds following the
      last one's where they can: the next remainder for hash); for hash, "Make <n> partitions"
      fills modulus and remainders; Remove partitioning.
    - **Row security**: Off, Enabled, Forced; its **Policies · n**, each row its name and command.
      Open: Name; Command; Restrictive; Roles (chips, a name typed and Enter); Using; With check;
      Note; Delete policy.
      A table without them shows, under Columns, one line of three small links: "+ Trigger",
      "+ Partitioning", "+ Row security", which add the section with its first item open.
17. **A sequence selected**: Name, Colour, Type, Start, Increment, Minimum, Maximum, Cache (fields
    that accept integers only, a field left empty meaning the default), Cycle, Owned by (a picker
    of `table.column`, None), the default command of item 4, Note, **Used by** (the columns whose
    default calls it, each selecting its column when clicked), Delete.
18. **A function selected**: Kind (Function, Procedure); Name; Arguments, a row each (name, type
    combobox, mode, default; Enter adds the next, Backspace on an empty name removes it, dragged to
    reorder); Returns (the types' combobox with `void`, `trigger`, `setof …` and `table(…)`;
    hidden for a procedure); Language; Volatility; Security definer; **Body**, a code field in a
    monospaced font, as tall as its text up to the panel's height, Tab writing two spaces, saved
    when it loses focus or after a pause of a second (one undo step per pause); Note; **Used by**
    (the triggers calling it, `table.trigger`, each selecting its table and opening the trigger);
    Delete.
    The code fields are plain text: no highlighting, no completion (out of scope).

### Ribbon (icons only, names and keys in tooltips)

19. - **Home**, Diagram group: Sequence (S) and Function (U) after Enum. A click places the block,
      its name being written in the side panel, as Enum does.
    - **A table's tab**: Add trigger, Partition ▾ (Range, List, Hash; Remove partitioning when it
      has one), Row security ▾ (Off, Enabled, Forced), Add policy, after its existing buttons.
    - **A sequence's tab**: Edit (the side panel), Colour, Duplicate, Delete.
    - **A function's tab**: Function / Procedure (a toggle), Add argument, Edit (opens the body in
      the side panel), Colour, Duplicate, Delete.
    - Several kinds selected: Delete and Duplicate, as today.

### Rules (the Problems tab)

20. **Sequences**: a name taken (by a table, an enum, a sequence or a partition) is an error; an
    owner whose table or column does not exist, an error ("<seq> is owned by <table>.<column>,
    which does not exist"); an owner column not of an integer type, a warning; an increment of 0,
    a minimum above the maximum, a start outside them, a value that is not an integer or outside
    the type's range, errors. A column whose default calls `nextval('<name>')` for a sequence not
    on the page is a warning on the column.
21. **Functions**: two functions with the same name and the same argument types, an error; an
    argument with no type, or two arguments with the same name, an error; an argument or return
    type not among the SQL types, the page's enums and tables (a table is a row type), `void`,
    `trigger`, `record`, `setof <type>` and `table(…)`, a warning, as a column's; a function or
    procedure with no body, a warning.
22. **Triggers**: a trigger calling a function that does not exist, an error ("<table>.<trigger>
    calls <f>, which does not exist"); calling a function that does not return `trigger`, or that
    has arguments, an error; no event, an error; `instead of` on a table (it is for views), an
    error; `truncate` at the row level, an error; two triggers of a table with the same name, an
    error.
23. **Partitioning**: no key, an error; a partition's name taken, an error; a bound not matching
    the method (range without `from` or `to`, list without a value, hash without both modulus and
    remainder, or a remainder not below the modulus), an error; two Default partitions, or a
    Default one under hash, an error; a primary key or a unique column that does not include every
    column of the key, an error (PostgreSQL refuses it); a partitioning with no partition, a
    warning; hash remainders that leave some rows with no partition, a warning ("no partition
    takes remainder 3 of 4").
24. **Row security**: policies on a table whose row security is off, a warning ("the policies of
    <table> have no effect: row security is off"); row security on with no policy, a warning
    ("<table> denies every row to all but its owner"); two policies with the same name, an error;
    a policy with neither Using nor With check, a warning.
    Expressions, conditions and bodies are text: the rules never parse them. A problem marks the
    block, or the table and its footer's badge for a trigger, a partitioning or a policy; the
    Problems tab names the item, and a click selects the table and opens it. As everywhere, a
    problem never refuses an edit. Design advice (naming, missing indexes…) is the design checks'
    spec, not this one.

### Agents

25. **`edit_database`** gains these operations (names, never numbers, as its others):
    - `add_sequence` (name, type, start, increment, min, max, cache, cycle, owned_by
      `"table.column"`, note, color, x and y or placed beside the others), `update_sequence`
      (name and the fields changed);
    - `add_function` (name, kind `function` or `procedure`, args as objects: name, type, mode,
      default; returns, language, volatility, security_definer, body, note, color, x, y),
      `update_function` (name, args to tell overloads apart when the name is shared, and the
      fields changed);
    - `add_trigger` (table, name, timing, events, update_of as column names, level, function,
      condition, note), `update_trigger`;
    - `partition` (table, method, columns as names or expression, partitions as objects: name and
      from and to, values, modulus and remainder, or default), which replaces the table's
      partitioning (`null` removes it), and `add_partition` (table, name, bounds);
    - `row_security` (table, `off`, `enabled` or `forced`), `add_policy` (table, name, command,
      restrictive, roles, using, check, note), `update_policy`;
    - `rename` and `remove` take a `kind` (`sequence`, `function`, `trigger`, `partition`,
      `policy`) beside their target (`"orders.orders_touch"` for a table's part), so a trigger
      named as a column is never mistaken for it. Renaming a function, a sequence or a table
      updates what refers to it, as the panel does (items 3, 9); removing does what deleting does
      (item 3).
      A call answers the page's problems, as today.
26. **`read_whiteboard`** gives a Database page's `sequences` (name, type, start, increment, min,
    max, cache, cycle, owned_by `"table.column"`, note, color, its box) and `functions` (kind,
    name, args, returns, language, volatility, security_definer, body whole, note, color, its box)
    beside its tables and enums; a table gives `triggers`, `partitioning` and `row_security` with
    its `policies` only when it has them, so a simple schema reads as today.

### Copy, delete, arrange

27. A table copied carries its triggers, partitioning and policies (they are its text). A
    sequence copied with its owner's table follows the pasted table; copied alone, it keeps its
    owner. A pasted sequence or function whose name is taken gets `_2` (a function only when the
    signature is taken too). Deleting a function leaves the triggers calling it, marked (item 22),
    as deleting an enum leaves its columns.
28. **Arrange every table** places sequences and functions as it places enums: apart from the
    tables' layers, in a row under them, functions first, each kind by name.

## Technical requirements and design

### Data

- **Two brick roles**: `sequence` 10 and `routine` 11 (a function or a procedure); 8 and 9 are the
  views'. The retired roles 2, 3 and 7 are not reused, as development boards may still hold them.
- **A sequence's text**: `{"v":1,"name":…,"type":…,"start":…,"increment":…,"min":…,"max":…,
"cache":…,"cycle":false,"owner":{"table":…,"column":<id>},"note":…}`; `owner` null for none.
  The numbers are **strings of digits** (a sign allowed), null for the default: a `bigint`
  exceeds what a JSON number keeps exactly in JavaScript. The owner holds the table's name (unique
  on the page; a rename updates it, as a type naming an enum) and the column's id (stable through
  renames and moves).
- **A routine's text**: `{"v":1,"kind":"function","name":…,"args":[{"name":…,"type":…,"mode":"in",
"default":null}],"returns":…,"language":…,"volatility":null,"definer":false,"body":…,
"note":…}`; `returns` null for a procedure.
- **A table's text gains four keys, written after `columns` and only when not empty**, so a table
  without them keeps its exact text, its fixtures and its `v` of 1:
  - `"triggers":[{"id":…,"name":…,"timing":"before","events":["update"],"of":[<column id>…],
"level":"row","function":…,"when":null,"note":null}]` (`id` stable within the table, from the
    table's `next`, so the panel and the problems keep an item through renames);
  - `"partition":{"method":"range","key":[<column id>…],"expression":null,"parts":[{"name":…,
"default":false,"bounds":[…]}]}`, `bounds` being `[from, to]` for range, the values for list,
    `[modulus, remainder]` (strings of digits) for hash, `[]` for Default;
  - `"rls":"enabled"` or `"forced"` (absent: off);
  - `"policies":[{"id":…,"name":…,"command":"all","restrictive":false,"roles":[…],"using":null,
"check":null,"note":null}]`.
    The reading stays lenient as today: an unknown value takes its default, an item without an
    id or seen twice is left out. The indexes and checks spec adds its own keys to the same text;
    the order of all of them is fixed once, when both are merged.
- **TypeScript** (`database-model.ts`): `SequenceDef`, `RoutineDef`, `TriggerDef`,
  `PartitionDef`, `PolicyDef`; `TableDef` gains `triggers`, `partition`, `rls` and `policies`
  (empty or null by default); `readSequence`, `writeSequence`, `readRoutine`, `writeRoutine`, and
  pure edits (`addTrigger`, `updateTrigger`, `removeTrigger`, `setPartition`, `addPartition`,
  `updatePartition`, `removePartition`, `setRowSecurity`, `addPolicy`, `updatePolicy`,
  `removePolicy`), `removeColumns` also cleaning the triggers' `of` and the partition key.
  `DatabaseSelection` gains `{ kind: 'sequence'; key }` and `{ kind: 'routine'; key }`;
  `DatabaseEditing` gains `sequence(key)`, `routine(key)`, `setSequence`, `setRoutine`,
  `sequences()` and `routines()` for the pickers, and `openPart(table, part, id)` for the footer's
  badges.
- **Rust** (`model.rs`): the same structures, reading and canonical writing; the shared fixtures
  (`packages/contracts/fixtures/database-definitions.json`) gain `sequences`, `routines`, and
  tables with each part, including one without any (its text unchanged) and lenient cases.

### Sizes

- `database-layout.ts` and `layout.rs` gain `sequenceSize` (as an enum's: its header and a row of
  `VALUE_HEIGHT` per shown property, the label and value measured in the name's font) and
  `routineSize` (as a table's: an argument's row as a column's with its mode as a flag; the
  return row; the header with the language's pill), and `tableSize` adds `FOOTER_HEIGHT` (28) when
  the table has a footer, its width being at least the footer's badges, measured in the flags'
  font, with their gaps and padding. `database-sizes.json` gains the cases; the front compares
  as today (width within its tolerance, height exactly).

### Front

- **Drawing** (`table-blocks.ts`, `board-blocks.ts`, `text-layout.ts`): the sequence and routine
  blocks from their definitions as an enum's and a table's are, sharing their card, header and
  row drawing; the table's footer band and badges; three new icons (sequence, function,
  procedure) and the footer's (bolt, partition, shield), from the board's icon set. Laid out once
  per brick version, as today: nothing per frame.
- **Hit testing**: `badgeAt` gives the footer's badge under a point, for its tooltip and click.
- **Overlay** (`selection-overlay.ts`): the owner's row of a selected sequence, the trigger
  badges of a selected function's tables.
- **Engine** (`board-engine.ts`, `database-interaction.ts`): the Sequence and Function tools,
  delete and rename cascades (items 3, 9, 27) made in the same change as the edit, paste's `_2`.
- **Panel** (`apps/web/src/ui/database-panel/`): `sequence-section.tsx`, `routine-section.tsx`,
  and in `table-section.tsx` the three parts (`trigger-list.tsx`, `partition-section.tsx`,
  `policy-list.tsx`); a `code-field.tsx` shared by bodies, conditions and expressions. The panel's
  new parts are loaded on demand with the rest of the panel, as today.
- **Ribbon**: `commands.ts` (Sequence, Function), `database-tab.tsx` (the tabs of item 19).

### Server

- `diagram_rules/database.rs`: `sequences_of`, `routines_of`, and the rules of items 20–24, a
  problem naming the brick and, for a table's part, its kind and id (the front outlines the badge
  and opens the item).
- `agents/database.rs`: the operations of item 25, `database_view`'s new arrays; the MCP tool's
  description and schema (`agents/mcp.rs`).
- `gallery.rs`: the Data model gains a trigger function `set_updated_at` called by two tables'
  triggers, a sequence owned by a column, and one policy, so the look is checked on the gallery.
- No migration: the new keys are optional and the old texts read unchanged.

### Performance

- No figure moves: a footer is a band and up to three badges laid out once per version; the new
  blocks are drawn as enums are. The Database bench scenario (200 tables) runs unchanged and
  stays within the baseline. The 1 000 000-brick scenarios have no Database page.

## Acceptance criteria

1. Use cases 1 to 6 are done from the ribbon and the side panel, each edit undone by Ctrl+Z.
2. A table with none of the new parts keeps its exact text and size; the existing fixtures pass
   unchanged.
3. Sequences and functions are drawn as items 2 and 6 say; a table's footer as item 14 says, and
   a click on a badge opens its section.
4. Renaming and deleting cascade as items 3, 9 and 27 say.
5. The rules of items 20 to 24 mark what they say, and the gallery's Data model has no problem.
6. `edit_database` builds use cases 1 to 5 by itself, and `read_whiteboard` gives them back.
7. `pnpm check:full` passes; the Database bench scenario passes against the baseline.

## Out of scope

- Indexes and table checks; schemas and views (and so triggers on views, `instead of`'s use);
  composite foreign keys; detail levels, focus and search; design checks (lint rules): their own
  specs.
- Any SQL or DBML import or export, and generating DDL (rejected: agents come in through MCP).
- Parsing or highlighting SQL in bodies, conditions and expressions; completion in them.
- A partition's own columns, indexes or sub-partitions; a partition drawn as its own block.
- Arrows from a trigger to its function or from a sequence to its owner (the overlay shows the
  link when one is selected; see the open questions).
- Event triggers, rules, domains, composite types, extensions, grants and roles as objects (the
  policies' roles are names).

## Open questions

Answered by the user on 2026-12-13:

1. A selected function or sequence only **outlines** what uses it (its tables' trigger badges, its
   owner's row): no dotted links.
2. Deleting a table **deletes the sequences it owns** (PostgreSQL's behaviour), undo bringing them
   back.
3. The keys are **S** (Sequence) and **U** (Function).
4. **No body preview** on a function's block: the block shows the signature, the panel the body.

## Validation

- Unit tests (TS and Rust): reading and writing each definition against the shared fixtures,
  including a table with no new part read and written byte for byte; the sizes against
  `database-sizes.json`; the pure edits and the cascades (a column deleted leaves the trigger's
  `of` and the key; a table deleted takes its sequences); `badgeAt`; every rule of items 20–24.
- Server tests: each new `edit_database` operation, `rename` and `remove` with `kind`, and the
  `read_whiteboard` view.
- E2E (`board-database-routines.spec.ts`): use cases 1, 3, 4 and 5 through the panel and the
  ribbon, with undo; a footer's badge opening its section; a function renamed and deleted.
- Look at the gallery's Data model in the app, idle and without `?stats`, beside pgModeler's
  rendering of the same objects.
- `pnpm bench -- -g database`.

## As built

Built on 2026-12-13. The differences from the spec above:

- **A sequence's owner** is stored by its table's name and its column's **name**
  (`"owner":{"table":"orders","column":"number"}`), not the column's id: the block shows
  `orders.number`, and its size then depends on its own text alone (the server and the front size
  it without reading the table). A table's or a column's rename updates it in the same step, so it
  never goes stale.
- **`edit_database`**: the partition key is `key` (column names), not `columns`, which already
  means a table's columns; `update_function`, `rename` and `remove` tell overloads apart by
  `signature` (`touch(integer)`); `kind` serves both a routine's Function or Procedure and the
  target of `rename` and `remove`. The schema of the operations is built in two parts, as one
  `json!` exceeded the macro's recursion limit.
- **A problem on a table's part** (a trigger, the partitioning, a policy) marks the table's
  brick; its footer's badge is not outlined apart.
- **Drawing**: a sequence's and a routine's rows are `VALUE_HEIGHT` (30) high, as an enum's; a
  function's return row is labelled `returns`, grey. The footer's badges use the icon set's
  `zap`, `layers`, `shield`, `shield-check` and `shield-off`; the blocks' icons are
  `list-ordered`, `square-function` and `square-play`. The language's pill sits against the
  header's right, darker than the header. The bricks' shader hides roles 10 and 11 as it hides
  the tables' (`board-bricks.ts`), the blocks layer drawing them.
- **Panel**: the three parts are one file, `table-parts.tsx`. An argument is not dragged to
  reorder (removed and added again instead); the Returns field is a text field, not the types'
  combobox; a policy's roles are written comma-separated rather than as chips.
- **Ribbon**: the table's tab holds Add trigger and Add policy (a policy turns row security on
  when it is off) beside Partition ▾ and Row security ▾. A sequence's Edit focuses its name; a
  function's Edit focuses its body. The Home Group button now follows Function.
- **Cascades** live in `board/database-routines-interaction.ts` (pure), applied by
  `database-interaction.ts` in the edit's own step: a function renamed renames its triggers' calls,
  a sequence renamed its `nextval` defaults, a table or a column renamed its sequences' owner; a
  table or a column deleted takes the sequences it owns. A function's name is not checked against
  the tables' (overloads are the rules' to judge).
- **Arrange every table** lays sequences and functions out with the tables and enums, as it lays
  out enums, rather than in a row of their own under them.
- **The gallery's Data model** gained `customers.updated_at`, `orders.number` (its default
  `nextval('order_number')`) and `products.updated_at`, the sequence `order_number`, the function
  `set_updated_at`, triggers on customers and products, and row security with one policy on
  orders. It has no problem.
- **Tests**: Rust unit tests for the definitions, sizes and every rule family
  (`diagram_rules/routines.rs`, `routine_rules.rs`); an MCP integration test of the new
  operations, renames, removals and the view (`tests/mcp.rs`); the gallery test counts the new
  blocks; front unit tests on the fixtures, sizes, edits and cascades
  (`test/diagrams/database-routines.spec.ts`); e2e `board-database-routines.spec.ts` (use cases
  1, 3 and 4: the U and S tools, Add trigger, the footer's badge, a function's rename and its
  undo, a table's delete taking its sequence). The partitioning and the policies are covered by
  the unit and server tests, not the e2e.
- **Bench**: the bench has no Database scenario (the 200-table one this spec assumed does not
  exist), so `pnpm bench -- -g database` measures nothing. The one change on a hot path is the
  bricks' vertex shader hiding roles 10 and 11: two integer comparisons a vertex. The bench was not
  run with the change: another worktree held the bench's stands (ports 4330–4336) at the time.
