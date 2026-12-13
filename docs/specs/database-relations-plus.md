# Database relations: composite foreign keys, optional ends, colours and self relations

## Status

Approved, 2026-12-13 (open questions answered below). Lot 1
(modelling) of the survey's follow-ups, its relations' part; indexes, table checks, schemas and
views are other specs of the same lot. The render proposals (ends, composite keys, self
relations, colours, panel and ribbon) are drawn in the design canvas
https://claude.ai/artifact/Gve6oZAKSuU8Vr278Sr5Uf.

## Depends on

- `database-editor.md` (built, on `dev`): a relation is an arrow of role `relation` whose text is
  a `RelationDef`, its ends set on its columns' rows by the engine (`followRelations`), edited in
  the side panel and the Relation tab, checked by the rules, written by `edit_database`.
- `database-tables.md` items 9–10: the relations' look (thin grey line, rounded elbows, facing
  sides, lanes, the pills `1` / `N`).
- `arrow-heads-and-curves.md`: the crow's-foot heads (`HEAD_ONE`, `HEAD_ZERO_OR_ONE`,
  `HEAD_ONE_OR_MANY`, `HEAD_ZERO_OR_MANY`) the arrows already store and the shader already draws.
- `diamond-and-colours.md`: an arrow's colour, 3 bits of its style byte, an index in
  `BRICK_COLORS`.

## Objective

A relation says everything a foreign key says, and the diagram shows it:

- **Composite foreign keys**: a relation joins several columns of a table to several columns of
  another, in pairs and in order (`order_lines(order_id, line_no)` → `order_items(order_id,
line_no)`), as one relation, one line.
- **Optional and mandatory ends**: each end says its minimum and maximum, 0..1, 1, 0..N or 1..N,
  drawn as crow's-foot heads. The minimum at the referenced table comes from the foreign key's
  `not null`, never stored apart from it, so the diagram cannot lie about the schema.
- **Colours**: a relation can be given a colour, to pick out a path or a subject.
- **Self relations** (`employees.manager_id` → `employees.id`) are made, drawn and edited as well
  as the others.

## What the code does today (read before deciding)

- `RelationDef` is `{from, to, onDelete, onUpdate, name}`: one column at each end
  (`database-model.ts`, Rust `diagram_rules/model.rs`).
- **Cardinality is the heads.** The front writes only `HEAD_ONE` and `HEAD_ONE_OR_MANY`
  (`makeRelation`, `headsOf`, the Relation tool): a new relation is stored 1..N → 1. The server's
  `relate` writes `HEAD_ZERO_OR_MANY` or `HEAD_ZERO_OR_ONE` **on the foreign key's end** when its
  column may be null (`agents/database.rs`). The two sides therefore store different heads for
  the same relation, and the server puts the zero on the wrong end: a nullable foreign key says
  "a row of the start table may have no row of the end table", a zero at the **end**.
- **Drawing ignores the stored minimum.** On a Database page `emit` (`arrows.ts`) maps any head to
  a pill, `1` or `N` (`pillOf`), and dashes the pill at the key's end when the foreign key's
  column is nullable (`relationNullable`, read live from the table's text). So the drawn
  optionality is already derived, and right; the stored zeros are dead data.
- **Colour is ignored.** The arrow keeps its colour bits, but a relation's line is drawn grey
  whatever they hold (`RELATION_FLAG`, board-arrows.ts). Nothing lets the user set it.
- **Self relations work but are not checked.** `makeRelation` refuses only the very same column;
  `facingSides` puts both ends on the east side when the boxes are the same (the server's
  `ends_of` does the same); the elbow router then draws a C out of the east edge whose depth is
  the plain stub's. Nothing tests them, the gallery has none, two self relations of one table run
  on the same C, and a crow's foot (24 long) or a pill (16 out) is longer than that stub, so the
  heads fall on the C's turn.

## Use cases

1. Someone selects `order_id` and `line_no` in `shipments` (Shift+click), drags from the right
   handle of `order_id` onto `order_items`, whose primary key is `(order_id, line_no)`: one
   relation is made, its two pairs matched to the key in order. One line leaves a bracket joining
   the two rows.
2. Someone draws `orders.customer_id` → `customers`. The end at `customers` shows `1` (one
   bar, then one more: mandatory) because `customer_id` is `not null`; at `orders` it shows 0..N.
   They clear Not null on `customer_id`: the end at `customers` becomes 0..1 at once.
3. Someone selects the relation and, in the side panel, sets the `customers` end to 0..1: Not null
   is cleared on `customer_id` in the same step (one undo).
4. Someone sets "every customer has at least one address": the `addresses` end becomes 1..N.
5. Someone colours the three relations of the billing path orange.
6. Someone drags from `employees.manager_id`'s right handle onto `employees.id`: a self relation
   is made, drawn as a loop on the table's right, clear of its heads; a second one
   (`mentor_id`) loops outside the first.
7. An agent relates `shipments(order_id, line_no)` to `order_items` with `edit_database`, and
   reads it back with `read_whiteboard` in the same shape.

## Key functionality

### Composite foreign keys

1. **A relation holds an ordered list of column pairs**, one at least: each pair a column of the
   start's table (the foreign key's) and a column of the end's table. Today's relation is the list
   of one pair. The pairs' order is the constraint's (it matters to SQL); it is edited by dragging
   in the panel.
2. **Drawing.** At each end, when the relation has more than one pair, a **bracket** runs on the
   table's edge from the middle of the first of its rows to the middle of the last (rows between
   that are not in the relation are spanned, not marked), a small dot on each row of the
   relation; the line leaves from the bracket's middle. The bracket and the dots are in the
   relation's colour, 1.5 wide as its line. With one pair nothing changes (no bracket, the line at
   the row's middle). Hovering or selecting the relation bands every row of both ends.
3. **Made by dragging.**
   - With several columns of one table selected, a drag from the handle of one of them makes one
     relation from all of them, in the table's order. Dropped on a table, they pair with its
     primary key's columns in order when the counts match; dropped on a row, with that row and the
     rows after it; any pair left without a column stays unchosen (a problem, item 13).
   - From one column onto a table whose primary key has several columns: the relation is made with
     the first key column, then completed with the start table's columns that have the same names
     as the other key columns (or `<table>_<name>`), when it has them. What cannot be paired stays
     a problem, and the side panel opens on the relation.
   - A foreign key column with no type yet takes its pair's type, for every pair (as today).
   - A selected composite relation's end dragged onto another table moves that end there, its
     columns re-paired with that table's primary key in order. Dragged within its own table it
     does nothing (the panel edits the pairs).
4. **Edited in the side panel** (item 10): the pairs, added, removed, re-picked and reordered.

### Optional and mandatory ends

5. **Each end has a minimum (0 or 1) and a maximum (1 or many)**: 0..1, 1, 0..N, 1..N, drawn as
   the crow's-foot heads Zero or one, One, Zero or many, One or many. The maximums are the
   cardinality (1:1, 1:N, N:1, N:N), as today.
6. **The end at the referenced table (`to`) is derived from the foreign key.** Its minimum is 1
   when every column of the foreign key (the start's columns of all the pairs) is `not null` or a
   primary key, else 0 (SQL checks a composite key only when all its columns are set). It is
   never stored as a choice of its own: the panel's and the ribbon's control for it **sets or
   clears Not null on the foreign key's columns**, in the same step (one undo). It is disabled
   with "customer_id is a primary key" when a column of the key cannot be null.
7. **The end at the foreign key's table (`from`) is set by hand**: whether every row of the
   referenced table has at least one row here (0..N or 1..N; 0..1 or 1 for a one-to-one). SQL
   cannot enforce it; it is the modeller's statement. A new relation is 0..N there.
8. **The heads stored are kept coherent with the schema.** The arrow's stored heads stay the four
   crow's-foot kinds (the board's format does not change): the start's head holds the hand-set
   minimum; the end's head is rewritten from the foreign key whenever the start's table or the
   relation changes (`followRelations`, the server's `edit_database`), in the same change. The
   drawing and `read_whiteboard` derive the end's minimum live from the table, as the dashed pill
   does today, so a relation saved before this spec draws right before it is touched.
   `HEAD_MANY` and `HEAD_NONE`, from a relation made by hand on another page, read as 0..N and 1.
9. **The heads are drawn as crow's feet on a Database page, replacing the pills.** The pills
   `1` / `N` (dashed when optional) cannot say 1..N; the crow's feet say the four ends at one
   glance and are the notation the survey's tools use. They are drawn at the relation's width
   (1.5), in its colour, the line running into them as today. The pills' kinds (14–17) are
   retired, on every Database page, with no option to keep them (the user's answer).

### The side panel and the ribbon

10. **A relation selected, in the side panel** (`relation-section.tsx`):
    - **Columns**: one row per pair, `[start column ▾] → [end column ▾]`, a drag handle to reorder,
      × to remove (when there are two pairs or more); "+ Add column pair" at the end, which adds
      the end table's next primary key column not yet used and, at the start, the column of the
      same name if there is one (else unchosen). The start picker also offers "New column", which
      adds to the start table a column named `<end table>_<column>` typed as the end's column.
    - **Cardinality**, Swap direction, On delete, On update, Constraint name, as today. Swap
      direction swaps every pair and the two ends' minimums (the derived one is derived again).
    - **Ends**: two rows, one per table, each a segmented control of two head glyphs (the
      cardinality fixes the maximum): at the start table 0..N | 1..N (or 0..1 | 1); at the end
      table 0..1 | 1, with the hint "Not null on customer_id" under it.
    - **Colour**: the palette's swatches, Ink first (drawn grey, as today).
11. **The Relation tab of the ribbon** (`database-tab.tsx`), icons only, name and key in the
    tooltip: after Cardinality, **Start end** ▾ and **End end** ▾ (each an icon showing the
    end's current head, its menu the two heads allowed; tooltips "Foreign key's end: zero or
    many", "Referenced end: one (sets Not null)"), **Add column pair** (a column-pair icon; opens
    the panel on the new pair), **Colour** ▾ (a swatch icon, the palette), then Swap, On delete,
    On update, Constraint name and Delete as today.
12. **Colour.** A relation's colour is its arrow's colour (`BRICK_COLORS`, 3 bits): Ink, the
    default, is drawn grey as today; any other colour draws its line, its heads and its bracket in
    that colour. The hover band and the selection stay in the accent. Copy, paste and undo keep it
    as any arrow's colour. The board's preview and thumbnails draw it in its colour.

### Self relations

13. **A table may refer to itself**, on two different columns (the very same column is refused,
    as today). Its two ends are on the same side of the table, east, unless another relation's
    table lies close to the east and none to the west (then west), so the loop goes where there is
    room. The loop is a C out of that side, **40 deep** at least, so each end's crow's foot (24)
    stands straight before the turn; two self relations of one table nest, the one with the
    farther rows outside, 12 apart. The derived and hand-set minimums work as for any relation
    (a `manager_id` that may be null: 0..1 at the referenced end).
14. A composite self relation (`(parent_order, parent_line)` → `(order_id, line_no)`) is drawn
    with a bracket at each end on the same side; the brackets cannot overlap since a column is in
    one end only (item 15's rule refuses the same column at both ends of one pair).

### Problems

15. The rules (`diagram_rules/database.rs`, the Problems tab) check, per relation, with its pairs:
    - a pair with a column not chosen or not found: "A relation must join two columns" (as today,
      now per pair, the row marked);
    - two pairs of one end on the same column: "order_id is twice in the relation";
    - a pair whose two columns are the same column of a self relation: refused when made, a
      problem when written by hand ("A column cannot refer to itself");
    - a pair whose types differ: "shipments.line_no (smallint) and order_items.line_no (integer)
      differ" (today's rule, per pair);
    - the end's columns are neither the end table's primary key (as a set, all its columns) nor,
      for one pair, a unique column: "(order_id) is part of order_items' primary key (order_id,
      line_no)" when it covers only some of the key, else today's message. When lot 1's unique
      indexes exist, a unique index on exactly those columns counts;
    - On delete or On update `set null` while a foreign key's column is `not null`: "On delete set
      null, but customer_id is not null".
      Every problem marks the relation and the rows concerned; none refuses an edit (as the editor's
      rules).

### Agents

16. **`edit_database`**:
    - `relate` keeps `from` and `to` as `"table.column"`, and also takes a composite end as
      `{"table": "shipments", "columns": ["order_id", "line_no"]}` (both ends composite, the same
      count; a composite end onto a table's name alone, `{"table": "order_items"}`, takes its
      primary key in order). New optional arguments: `from_min` (0 or 1, default 0: the foreign
      key's end) and `color` (a colour name, as tables'). The end's minimum is never an argument:
      it follows the columns' `not_null`.
    - a new `update_relation` (`relation`: its id from `read_whiteboard`), with any of `from`,
      `to` (the same shapes; changing the pairs), `cardinality`, `from_min`, `on_delete`,
      `on_update`, `name`, `color`.
    - `relate` stores the end's head from the foreign key (fixing today's zero on the start), and
      every call rewrites the end heads of the relations of the tables it changed.
17. **`read_whiteboard`** gives each relation as today plus `from_end` and `to_end` (`"0..N"`,
    `"1..N"`, `"0..1"`, `"1"`, the latter derived) and `color`; a composite end's `from` / `to`
    is the object shape `relate` takes, a single one stays `"table.column"`, so an agent can echo
    what it read.

## Technical requirements and design

### Data

- **`RelationDef` gains `more`**, the pairs after the first: `{"v":1,"from":3,"to":1,"more":
[[4,2]],"onDelete":null,"onUpdate":null,"name":null}`. `from` and `to` stay the first pair, so a
  one-pair relation's text is byte for byte today's (`more` is written only when not empty, after
  `to`, in the canonical order) and the fixtures already in `database-definitions.json` stay
  valid. In memory: `more: [number, number][]`, and a helper `pairsOf(def)` giving every pair in
  order. `readRelation` drops a malformed `more` entry (not two integers). Version stays 1.
- **No other format change.** The minimums are the stored heads (the four crow's-foot kinds); the
  colour is the arrow's colour bits; the end's `at` is the bracket's middle. Nothing new in the
  arrow's binary format, the chunks or the changes.
- **Rust mirror**: `RelationDef.more: Vec<(u32, u32)>` and `pairs()`, read and written in the same
  canonical form, checked by new cases in `packages/contracts/fixtures/database-definitions.json`
  (a composite relation, a malformed `more`, a one-pair relation unchanged).
- A helper `endMinimum(startTable, def)` (TS) / `end_minimum` (Rust): 1 when every start column
  of every pair is `notNull` or `pk`, else 0. Shared fixture cases.

### Front

- `database-relations.ts`: `makeRelation` takes the start's columns (one or more) and the end's
  (or the table for its key), returns the pairs, the heads (start 0..N, end from `endMinimum`) and
  the start table typed; `relationsOf` finds a relation by any of its pairs (a deleted column
  deletes the relations it is in); `relationNullable` becomes `endMinimum`; `placedEnds` sets each
  end's `at` at the middle of its rows' span; `followRelations` also rewrites the end's head when
  the start table changes.
- `arrows.ts`: `emit` draws the stored crow's-foot heads for a relation (no `pillOf`), the end's
  minimum taken from `DatabaseRows` (its `nullable` becomes `endMinimum`); colour 0 keeps
  `RELATION_FLAG` (grey), any other colour clears it. The bracket and its dots are a few more line
  and dot instances at a composite relation's ends, from a per-slot span (top and bottom `at` of
  each end, a `Float32Array` kept with the arrows' columns, written when the relation's text or a
  table changes): no allocation per frame, nothing uploaded when nothing changed.
- `arrow-route.ts`: two ends on the same brick and the same side get a C of depth `SELF_LOOP`
  (40) plus 12 per self relation nested inside it (the table's self relations ordered by their
  rows' span, kept by the store with the lanes).
- `relation-links.ts`: a drag from a handle of a selected column carries all the selected
  columns; the drop pairs them as item 3 says; the guide line is drawn from the span's middle.
- `selection-overlay.ts`: `drawRelationRows` bands every pair's rows.
- `DatabaseEditing` gains `setRelationEnds(key, startMin)` and `setEndMandatory(key, on)` (which
  writes Not null on the start table's columns and the end head in one change), and
  `setRelationColor(key, color)`; `relationEnds` returns the two minimums as well.
- Panel and ribbon as items 10 and 11; the head glyphs reuse `headShapes` (the inspector's icons).
- The arrows' inspector is not shown on a Database page (as today); the heads are edited only
  through the relation's controls, so a head the rules would contradict cannot be picked.

### Server

- `diagram_rules/model.rs`: `more`, `pairs()`, `end_minimum`. `diagram_rules/database.rs`: the
  rules of item 15, per pair.
- `agents/database.rs`: `relate` with composite ends, `from_min`, `color`; `update_relation`;
  `ends_of` places a composite end at its span's middle; the end head from `end_minimum`;
  `read_whiteboard` as item 17. The MCP tool's description (`agents/mcp.rs`) documents the new
  shapes.
- The gallery's Data model gains a self relation (`categories.parent_id` → `categories.id`,
  nullable: 0..1) and a composite one, so both are seen in the app and checked by its "no
  problem" test.

### Performance

No change to the 1 000 000-brick scenarios (no Database page in them, no format change). The
Database scenario (200 tables) gets some composite and self relations in its seed and must keep
its figures within the baseline's tolerances.

## Acceptance criteria

1. Use case 1 makes one relation with two pairs, drawn with a bracket at each end; renaming or
   reordering its columns keeps it on them; deleting one of its columns deletes it.
2. A relation's end at the referenced table shows 1 or 0..1 as the foreign key's `not null` says,
   at once, whatever was stored; setting it from the panel or the ribbon changes `not null`, one
   Ctrl+Z undoing both.
3. The end at the foreign key's table is set to 1..N and back, and stays through save and reload.
4. A coloured relation is drawn in its colour, Ink drawn grey; copy and undo keep it.
5. A self relation is made by dragging between two rows of one table; its loop clears its heads;
   two of them nest without overlapping.
6. Item 15's problems appear for a pair left unchosen, mismatched types, a partial key and
   `set null` on a not-null key.
7. `edit_database` makes and updates composite, coloured relations with `from_min`; what
   `read_whiteboard` gives back can be sent to `relate` unchanged; the shared fixtures pass in both
   languages.
8. `pnpm check:full` passes; the Database bench scenario stays within its baseline.

## Out of scope

- Indexes, unique constraints over several columns and table checks (lot 1's own spec; item 15
  counts a unique index once it exists), schemas and views.
- Other notations (IDEF1X, UML, Chen, Bachman): see Open questions.
- Detail levels, focus, path and search (lot 2); design checks and lint rules such as "a
  composite key whose columns mix null and not null", "cascade on a self relation" (lot 3).
- `MATCH FULL` / `MATCH PARTIAL` and deferrable constraints.
- Import and export of other formats (rejected).

## Open questions

Answered by the user on 2026-12-13:

1. **Pills or crow's feet**: the crow's feet replace the pills everywhere, with no page option.
2. **The minimum at the foreign key's end**: kept, set by hand as item 7 says.
3. **Other notations** (IDEF1X, UML, Chen, Bachman): later, each its own spec.
4. **A colour by default**: a new relation starts in Ink, drawn grey.

## Validation

- Unit tests (TS and Rust, shared fixtures): `more` read and written, a one-pair text unchanged,
  `pairsOf`, `endMinimum`; `makeRelation` with several columns and onto a composite key;
  `relationsOf` by any pair; `placedEnds` at the span's middle; `followRelations` rewriting the
  end head when `not null` changes; the self loop's depth and nesting in `arrow-route`; each rule
  of item 15; `relate` and `update_relation` with composite ends, `from_min` and `color`;
  `read_whiteboard`'s shapes.
- E2E (`board-database.spec.ts`): use case 1 by dragging from two selected columns; Not null
  toggled from the relation's end and undone; a colour; a self relation made by dragging.
- Look at the gallery's Data model in the app (composite and self relations, colours, the four
  heads) beside the design canvas of this spec.
- `pnpm bench -- -g database`; `pnpm bench:baseline` if accepted.

## As built

- **Pairs in the side panel** move up with a ↑ button on each pair after the first, not by a drag
  handle: a pair's order is rare to change, and a button needs no drag code in the panel.
- **The self loop's depth** comes from the number of rows its ends span (`SELF_LOOP` 40 plus
  `SELF_LOOP_STEP` 12 a row past the first), with no order stored: two self relations of one table
  nest because they span different rows, and the route needs no state shared between arrows. Its
  two ends are always on the table's east side.
- **"New column"** in a pair's start picker is two undo steps: the column added, then the pair.
- **The pills' shader code** is left in `board-arrows.ts`, unused; it goes with the next cleanup
  of that file.
- **Swap and join table** for a relation are still not offered: the engine has neither yet.
- **The gallery's Data model** gains `shipment_lines`, related to `order_lines` by its two-column
  key (blue), and `categories.parent_id`, a self relation on a nullable column.
- **`read_whiteboard`** gives a relation's colour by name; a new relation's is `ink`, drawn grey.
