# Database tables: tables, columns, enums and relations drawn as blocks of their own

## Status

Approved, 2026-12-13. Being built in three parts at once (see Built in parallel).

## Depends on

- `diagram-pages.md` (built in part): the Database type, its roles (table, table name, column,
  relation, group, enum, enum value), its rules, its tools and `edit_database`.
- `container-layout.md`: a table is a frame laid out in a column that hugs its rows.
- `free-anchors.md`: a relation's ends are anchored to its rows.

## Objective

A Database page today looks like rectangles stacked on each other: a frame, a pastel band, white
boxes with a line between them, arrows with crow's feet. It reads as a whiteboard drawn by hand,
not as a database. The look to reach is workbench's database diagram (its `dbml/canvas`), which
the user built and knows reads well; it is the reference, to be reworked where it is weak, not
copied.

So a table, a column, an enum, a table group and a relation each become **a block of their own**:
a kind of brick the engine draws whole, with its own geometry, rather than a rectangle with a
text. The data stays as it is (a table is a frame, its rows are bricks with their roles, a
relation is an arrow), so every tool already built keeps working: selection, undo, copy, the
rules, `edit_database`, the marks.

## Use cases

1. Someone opens the gallery's Data model and reads at once which tables there are, their keys,
   which columns refer to which table, and which columns may be null.
2. Someone places a table (T), types `id uuid pk`, Enter, `email text unique`: the rows show a key
   badge, a U badge, the type at the right, as the line is closed.
3. Someone draws a relation from `orders.customer_id` to `customers.id`: the line leaves the row's
   side, turns in rounded elbows, and carries `N` near orders and `1` near customers; the
   customer_id row gets its link badge.
4. An agent builds a schema with `edit_database`: it looks the same as one drawn by hand.
5. Someone zooms out to see the whole schema: the tables stay legible as coloured cards with their
   names until the rows are too small, then as cards with their header alone.

## Key functionality

The sizes are in board units at 100 %, taken from workbench (`layout.ts`).

1. **The table block** (role `table`): a white card, a 1 px border `#E4E4E7`, corners of 12, the
   board's soft shadow, 280 wide at least. Its frame's own border and fill are no longer drawn: the
   block replaces them. Selected, it is outlined as any brick.
2. **The header** (role `table name`): 44 high, filled with the table's colour (solid, not
   pastel), its top corners rounded with the card's. At its left, 16 from the edge, a white
   **icon** of 16 (a table by default; the table's icon can be changed from the Table tab, from the
   icon library's database set: user, cart, box, tag, pin, shield, link, card, chart…), then the
   name in white, 14, medium (500). The schema, when the name has one (`auth.users`), is part of
   the name.
3. **The body**: 10 of padding above and below the rows, 8 on the sides. Rows are 34 high, 2 apart,
   with **no lines between them**: the rows are read by their alignment, not by boxes.
4. **The column block** (role `column`), from left to right, 10 inside the body:
   - a **badge** of 18 (corners of 5): the table's colour with a white key for a primary key; dark
     grey `#52525B` with a white link for a foreign key (the start of a relation, set by the
     relation, never written); grey `#A1A1AA` with a white `U` for a unique column; nothing
     otherwise, its place kept so the names align;
   - the **name**, 13, regular, ink `#18181B`, 10 after the badge's column (22);
   - at the right, 10 from the body's edge: the **type**, 12.5, grey `#71717A`, in the table's
     colour when it is an enum's name;
   - before the type, 10 from it: the **flags**, small pills 17 high, `#71717A`, white text 10.5
     semi-bold: `NN` (not null, for a column that is not a key), `AI` (auto increment), `CK`
     (a check), 4 apart.
     Hovered, a row gets a light band `#F4F4F5` (corners of 6). The note of a column shows in a
     tooltip on hover.
5. **Not null by default changes.** To show `NN` as workbench does, a column is nullable unless it
   says `not null` (or is a key); `null` is still accepted and means the default. The rules and
   `edit_database` follow. The gallery's tables say `not null` where they mean it.
6. **Timestamps apart.** Columns named `created_at`, `updated_at` and `deleted_at`, when they are
   the last rows, are drawn grey (name in `#71717A`) on a faint band of the table's colour (4 %),
   a line `#E4E4E7` above the first of them: the bookkeeping is seen as such.
7. **The enum block** (role `enum`): the same card, its header with an enum icon (a list) and its
   name; its values (role `enum value`) as rows with no badge and no type, 30 high.
8. **The table group block** (role `group`): a rounded area (corners of 16) tinted with its colour
   at 6 %, a border of its colour at 30 %, and its name in a **tab** at its top left, 12, medium,
   in the colour, on the colour at 12 %. Tables keep 24 from its edges.
9. **The relation** (role `relation`): a line `#A1A1AA` of 1.5, leaving its row from the side
   facing the other table, at the row's middle, in elbows whose corners are rounded (radius 10),
   routed around the tables. No crow's feet: at each end, 16 out of the table, a **pill** of 16
   (`#E4E4E7`, text `#52525B` 10.5 semi-bold) says the cardinality: `1` or `N` (one to one: `1`
   and `1`; one to many: `N` at the foreign key, `1` at the key). Optional (the foreign key may be
   null) draws the pill's border dashed. Hovered or selected, the line and its pills take the
   accent, and its two rows get the hover band.
10. **Routing.** A relation's end moves to the other side of its row when its table moves past the
    other table (as Arrange does today), and the route is computed again; two relations leaving
    the same side of the same table share their first segment's lane, side by side 8 apart, rather
    than overlapping.
11. **Zoom.** Under 50 %, the rows' texts are drawn as the board's preview draws texts (grey
    bars); under 20 %, a table is its header alone, its name in white, as large as the header
    allows, and the relations join the headers. Nothing of this is saved.
12. **Problems** keep their marks (`diagram-pages.md`): the red or amber outline around the block,
    the disc at the card's top right, the line drawn over.

## Technical requirements and design

- **No change to the data.** The blocks are drawn by role on a Database page: the renderer and the
  overlay ask the role of a brick (already in `Bricks.role`) and draw its block instead of its
  rectangle. A brick with a role on a page that is not a Database page (copied elsewhere) is drawn
  as before. The flags read from the row's text (`pk`, `unique`, `not null`, `increment`, `check`)
  by a pure parser shared by the renderer, the inspector and the rules (`diagrams/database.ts`).
- **The engine draws the blocks** in its batches, with no per-frame allocation:
  - the card, the header band, the badges, the pills and the hover band are rounded rectangles of
    the existing GPU instance (a corner radius per instance, already used by notes and frames);
  - the badges' icons (key, link) and the header's icon are glyphs from the icon atlas
    (`icon-library.md`), tinted white;
  - the texts (name, type, flags, header) are laid out by `text-layout.ts` (`layoutColumn` grows
    the badge's column and the flags), and drawn by the glyph path and the HTML texts alike.
- **The relation** keeps its arrow: its heads become `pill-1` and `pill-n` (new head kinds of the
  arrow, drawn by the arrow's batch), its route the elbow with rounded corners
  (`arrow-shaping.md`), its colour `#A1A1AA` by default on a Database page.
- **Sizes** become the block's: the Table tool, `edit_database` and Fit make tables 280 wide at
  least, rows 34, the header 44; Fit measures the badge, the flags and the type.
- **The server** (`edit_database`, the gallery, the rules) reads `not null`; nothing else changes
  there. The gallery's Data model is drawn again with the new sizes and its tables' icons.
- **Performance:** a page of 200 tables of 10 rows draws at the bench's frame (16.7 ms median),
  and the 1 000 000-brick scenarios are unchanged (no Database page in them).

### Built in parallel

Three parts touch different files and can be built at the same time, each on its own branch from
`feature/diagram-pages`, then merged:

1. **Blocks**: the table, header, column, enum and group blocks (renderer, GPU instances, icons,
   `text-layout.ts`, the hover band, the zoom levels).
2. **Relations**: the pills, the rounded elbows, the sides and the lanes (arrow heads, routing,
   overlay highlight).
3. **Data and sizes**: `not null` and the flags parser, the rules, `edit_database`, Fit and the
   sizes, the icons' setting in the Table tab, and the gallery.

## Acceptance criteria

1. The gallery's Data model, opened at 100 %, looks like workbench's sample: solid headers with
   icons, badges, flags, types at the right, no lines between rows, pills `1` and `N`, rounded
   elbows.
2. Typing a table with the keyboard (T, then lines and Enter) shows each row's badge and flags as
   soon as its line is closed.
3. A relation drawn with the Relation tool gives its foreign key the link badge and carries its
   pills; moving one table to the other side swaps its sides.
4. At 30 % and at 10 % the page reads as described in item 11.
5. The rules, Arrange, Fit, Keys first, the dialect and `edit_database` work as before; their
   tests pass with the new sizes.
6. `pnpm check:full` passes; the bench passes, with a Database scenario of 200 tables.

## Out of scope

- Workbench's other features: views, partials, detail levels, stubs for tables of other schemas,
  version history, DBML import or export (the user rejected import/export).
- Editing a table in a side panel: a table is still edited in place, row by row.
- Indexes and composite keys.

## Open questions

Settled when the spec was approved, as drafted:

1. A column may be null unless it says `not null` (or is a key); `NN` is drawn, no `?`. The
   parser reads `not null` and `check <expression>` on both sides (`columns.ts`, `columns.rs`, the
   shared fixtures); a key that stops being one stays `not null`.
2. A table's icon is chosen by hand (the Table tab) or by `edit_database` (`icon`); a new table
   gets the table icon. Guessing it from the name is left for later.
3. The pills `1` / `N` replace the crow's feet; no setting keeps them.

## Validation

- Unit tests: the flags parser, `layoutColumn` with the badge and the flags, the pills' places, the
  lanes.
- E2E: `board-database.spec.ts` updated (sizes, badges read through the page's API), and a
  screenshot of the gallery's Data model compared by eye with workbench's sample.
- `pnpm bench -- -g database` (new scenario), then `pnpm bench:baseline` if accepted.

## As built

### Part 3, Data and sizes

- **Sizes through the layout.** A layout has one padding for all four sides and no gap of 2, so
  the frame's layout is padded 8 (the body's sides) and the bricks carry the rest: the header brick,
  inside that padding, is 46 high (the band of 44 drawn over the card's top, plus the body's 10,
  less 8), and a row brick is 36 high (a row of 34 drawn in its middle, so rows are 2 apart). A card
  of n rows is 8 + 46 + 36n + 8, the same as workbench's 44 + 10 + 34n + 2(n − 1) + 10; the body
  is padded 11 above the first row and 9 under the last. Enum values are 32-high bricks (rows of
  30). Tables are 280 wide at least, enums 200. The front's `database.ts` and the server's
  `agents/database.rs` share these sizes. Tables made before keep their padding of 0, and Fit reads
  each frame's own padding.
- **Fit** measures each row as the block lays it out (`rowWidth` in `database-edits.ts`): the
  card's borders, the body's and the row's paddings, the badge's column (22), the name, the pills
  (`AI`, `NN`, `CK`, from `columnFlagsShown`, each `measure + 10`, 4 apart) and the type, 10
  between each; a header is measured with its icon and paddings. Names are measured in the regular
  face and headers and pills in bold, since only 400 and 700 are loaded. `text-layout.ts`'s
  `columnWidth` is no longer used by Fit.
- **The icon is the table frame's text.** A table's frame had no title of its own (its name is
  its header's), so the icon needs no new field and no change to the contracts. An empty text reads
  as `table`, or `list` for an enum (`tableIconOf`). The Table tab offers table, user, cart
  (`shopping-cart`), box, tag, pin (`map-pin`), shield, link, card (`credit-card`), chart
  (`chart-column`) and list, and loads the icon library when it first shows. `edit_database` takes
  `icon` on `add_table`: the name must have an icon name's form, and an enum takes none.
- **Not null.** The Column tab's "May be null" became "Not null" (flag `notNull`), pressed for a
  key. Letting a key be null makes it no longer a key, and a key that stops being one stays
  `not null`, written so in its line. The page's rules already read the shared parser, so they
  needed no change.
- **Gallery.** The Data model's tables say `not null` where a value is needed and
  `quantity … check (quantity > 0)`. They are 120 apart across and each has its icon (both
  products and shipments use the box). Its note moved under the Catalogue group.
- **Rows carry the table's colour.** The blocks draw an enum's name, as a column's type, in the
  row brick's own colour (the text path cannot see the table), so rows take the header's colour.
  This covers `newTable`, `newRow` (from the row above), `edit_database`'s `add_table` and
  `add_column`, and the Table tab's colour command, which now sets the rows too. Rows made before
  keep ink.
