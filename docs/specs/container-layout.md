# Container layout: a frame that arranges what it holds

- **Status:** Built (see As built)
- **Depends on:**
  - frames and their contents (`docs/specs/frames.md`, done): a layout is a setting of a frame, and
    its children are the frame's contents;
  - the selection, its drag and the live layer (`docs/specs/selection.md`,
    `docs/specs/live-layer.md`, done): a child dragged inside a layout moves its siblings live;
  - quick connect (`docs/specs/quick-connect.md`, done): its Ctrl+Arrow adds a sibling in a layout;
  - arrows (`docs/specs/arrows.md`, done): an arrow anchored to a child follows it as it does today;
  - undo, copy and paste, the inspector (done).
- **Place in the plan:** the first of the five diagram mechanisms validated on 2026-12-11
  (**container layout**; free anchors; automatic layout; shape settings; rich text), chosen after
  their POCs: https://claude.ai/artifact/H8qiTnJL9sEHYCSnjW9Agk, artboard "1 · Mise en page des
  conteneurs".
- **Design:** the render proposal, https://claude.ai/artifact/H8qiTnJL9sEHYCSnjW9Agk, artboard
  "Spec 1 · Le rendu proposé" (a table selected, a reorder drag, a kanban of nested layouts, the
  inspector's rows).

## Objective

Half of the diagram types are things in rows and columns: a table, an entity and its fields, a
UML class, a kanban column, swimlanes, a SWOT matrix, a legend, a list. Today they are drawn brick
by brick and kept aligned by hand: the gallery's data model writes an entity's fields on one line
("id · name · email") because a row per field could not be kept in place, and no arrow can reach a
field.

This step adds **layout** to the frame, the one mechanism behind all of them, with no new block:
a frame set to Column, Row or Grid places its children one after another, with a gap and a
padding, and fits itself around them. A child added, removed, resized or dragged to another place
makes the others move up, down or aside at once. Since every child stays a brick, an arrow can
point at a row, a row can be coloured, and a layout frame can sit inside another (a kanban is a
row of column frames).

It stays fluid at 1 000 000 bricks: a layout is a small number on the frame. It is applied when
the frame's children change, as ordinary moves in the same change, so the server, the chunks and
the renderer draw what they draw today, and nothing is spent on a layout that nobody touches.

## Use cases

1. **A person draws a table:** they make a frame titled "Customer", set its layout to Column, gap 0,
   and draw four boxes in it. The boxes line up under each other, as wide as the frame, their
   borders merged into single lines: a table of four rows.
2. **A person adds a field:** with the row "email" selected, Ctrl+Down adds an empty row under it,
   its text editor open. The rows below it move down and the frame grows.
3. **A person reorders:** they drag the row "plan" above "name". While they drag, the rows make room
   where it would land. On drop it takes its place, and the arrow from "id" to `Order.customer_id`
   keeps its anchors.
4. **A person draws a kanban:** a frame set to Row holds three frames set to Column ("To do",
   "Doing", "Done"). A card dragged from one column to another leaves a gap that closes and opens a
   slot in the other column.
5. **A person draws a SWOT:** a frame set to Grid with 2 columns and gap 16 holds four notes. Each
   cell is half the frame's width.
6. **A person wraps what exists:** they select five boxes roughly in a column and press Shift+A. A
   frame set to Column appears around them, in the order they were in.
7. **A person takes a row out:** they drag a row out of the table onto the board. It becomes a
   free brick, and the table closes the gap.

## Key functionality

1. **The layout settings.** A frame has a layout: **None** (as today), **Column**, **Row** or
   **Grid**. With a layout it also has:
   - **Gap:** 0, 8, 16, 24 or 32 units between children. At 0 the children overlap by their border
     width, so neighbours share one line and a column of boxes reads as a table.
   - **Padding:** 0, 8, 16 or 24 units between the frame's border and its children, the same on
     every side.
   - **Columns** (Grid only): 2 to 12.
   - **Children's width** across the layout: **Fill** (as wide as the frame's inside in a Column,
     as tall in a Row, the cell's width in a Grid) or **Own** (their own size, aligned to the start,
     the middle or the end).
2. **The children.** A layout frame's children are its contents (`docs/specs/frames.md`, item 4)
   that are not inside a smaller frame among them. Their **order** is read from where they are: top
   to bottom in a Column, left to right in a Row, row by row in a Grid. Nothing else is stored. A
   frame inside a layout frame is a child like any brick, and its own layout applies inside it.
3. **Placing.** Children are placed one after another from the frame's inside top-left corner,
   along the layout's direction, each at its own length along that direction (its height in a
   Column, its width in a Row, the tallest of its row in a Grid) and at the width item 1 says
   across it.
4. **The frame fits its children.**
   - Along the layout's direction, the frame's length is always its children's length plus the
     padding. It grows and shrinks with them, and its handles on that axis are hidden.
   - Across it, the frame keeps its own size, which the person sets by resizing it: the children
     follow when they Fill.
   - A frame with no child keeps its size.
5. **When the layout applies.** On any change to a layout frame or to what it holds, in the same
   change and the same undo step:
   - setting or changing the layout;
   - a child added (drawn, pasted, dropped in, Ctrl+Arrow), deleted or cut;
   - a child resized, or grown by its text;
   - the frame resized across its direction.
     A nested frame that grows makes its parent apply its layout in turn, up to the outermost layout
     frame.
6. **Dragging inside a layout.**
   - A child dragged within its frame leaves its slot. The siblings close the gap and open one where
     it would land, the slot nearest the pointer, at every frame of the drag. An accent line marks
     the slot.
   - On drop the child takes the slot. A child dropped outside every layout frame becomes a free
     brick where it was dropped, and its old frame closes the gap.
   - A brick dragged over a layout frame, the pointer inside the frame, is placed in the slot nearest
     the pointer on drop, whether or not it lies wholly inside. This holds for a brick from the
     board or from another layout frame. Several bricks dragged together take consecutive slots, in
     their reading order.
   - Dragging the frame itself moves it and its children as today.
7. **Adding a sibling.** With one child of a layout frame selected:
   - Ctrl+Arrow along the layout's direction adds a copy of the child (same size, fill, colour and
     border, empty text) right after it or before it, with no arrow, its text editor open.
   - Across the direction it does what quick connect does today.
8. **Wrapping a selection: Shift+A.** On two or more bricks not in a layout frame, Shift+A makes a
   frame set to Column or Row around them, padding 16, gap 8 (whichever direction their centres
   spread the most along). They keep their reading order, and the frame's title editor opens. On a
   frame with no layout, Shift+A sets Column. One undo step.
9. **The inspector.** For a frame, a Layout row offers None, Column, Row and Grid. With a layout set,
   it adds Gap, Padding, Columns (Grid) and Children (Fill, Start, Middle, End). For a child, its
   handles across the direction are hidden when it fills.
10. **The overlay.**
    - A layout frame under the pointer or selected shows a small accent badge on its top-right
      corner that names its layout ("Column · 0").
    - While dragging over a layout frame, the badge shows on it and the slot line is drawn.
11. **Copy, paste, delete, undo.** A layout frame copied takes its children as any frame. Pasted
    into a layout frame, a selection takes the slots after the selected child, or the last slots.
    Every step undoes as one.
12. **The gallery.**
    - The data model's entities become tables: a frame titled by the entity, one row per field, and
      the arrows anchored to the fields they join.
    - The sprint board's columns become Column layouts, and the legend's rows a Column.
    - The "Later" comments go.

## Technical requirements and design

### Data and API

- **`brick.layout`**, an INTEGER, 0 for none, packed as:
  - bits 0–1: the mode (None, Column, Row, Grid);
  - bits 2–4: the gap's index;
  - bits 5–6: the padding's index;
  - bits 7–10: the columns, minus 2;
  - bits 11–12: the children's width (Fill, Start, Middle, End).

  It is in `brick` and `brick_change` (migration `20261228000000_layouts.sql`). `brick_rule` /
  `brickRule`: only a frame has a layout other than 0, and every field is in its range.

- **Changes:** `layout` is a field of a brick's create and update. The layout's moves are ordinary
  updates of `x`, `y`, `width` and `height` in the same batch, so the log, the baker and the
  description need nothing new.
- **The chunk** (format 16): after the other columns, the count of frames with a layout, then for
  each its index in the chunk (u32) and its layout (u32), as the groups are carried. Format 15 reads
  with no layout. Only layout frames cost bytes.
- **`layout.ts` / `layout.rs`** in the contracts: `placeChildren(frame, children) → { frame box,
child boxes }`, pure and written once per language. The shared fixtures
  (`packages/contracts/fixtures/layouts.json`) hold frames and children with their expected boxes,
  checked by both test suites. The server's copy places the gallery's tables, and later any client
  of the API.

### Front

- **`layout.ts`** (contracts) as above, plus `readingOrder(mode, columns, boxes)` and
  `slotAt(frame, children, point)`.
- **`layouts.ts`** (board, pure, unit tested): given a change batch about to be sent, finds the
  layout frames it touches (a frame changed, or a brick changed that is or was inside one). It
  applies `placeChildren` to each, innermost first, and appends the moves and the frames' new
  sizes to the batch. The history records the batch as one step. It reads only the chunks the
  frames' boxes meet.
- **The drag** (`selection.ts`, the live layer): at the press on a child of a layout frame, the
  siblings join the live layer, unselected. Each pointer move computes `slotAt` and places the
  siblings in the live layer, with no change sent until the drop. Over another layout frame, its
  children join the live layer the same way.
- **Quick connect** (`quick-connect.ts`): Ctrl+Arrow along a layout's direction on a child makes the
  sibling rather than a connected brick.
- **Shift+A** (`board-controls.ts`), the inspector's rows (`inspector-state.ts`, `inspector.tsx`),
  the badge and the slot line (`selection-overlay.ts`).

### Performance

- No work per frame drawn. A layout is applied once per change that touches it, over its children
  only: placing 1 000 children takes well under a millisecond.
- A reorder drag in a layout of n children moves at most n bricks in the live layer per pointer
  move, as a selection drag of n does.
- The bench gains two scenarios, held to the selection drag's thresholds:
  - a row dragged across a Column of 500 rows, on 1 000 000 bricks;
  - Ctrl+Down on the last row of that Column, timed from the key to the frame drawn.

## Tests and benchmark

- **Unit (contracts, both languages):**
  - `placeChildren` over the shared fixtures: each mode, gap 0's merged borders, padding, Fill and
    the three alignments, Grid's rows at their tallest, an empty frame;
  - the layout's packing and its range checks;
  - the chunk's layouts, and format 15 read with none.
- **Unit (web):**
  - `layouts.ts`: a batch touching a child, a nested frame growing its parent, a child leaving;
  - `slotAt` and the reading order;
  - Ctrl+Arrow in a layout and across it;
  - Shift+A's direction and order;
  - the inspector's rows.
- **Integration (server):** `layout` stored, checked and baked; a frame's layout refused on another
  shape; the gallery's tables placed by `layout.rs`.
- **E2E** (`board-layout.spec.ts`):
  - a frame set to Column places the boxes drawn in it (saved positions, reload);
  - Ctrl+Down adds a row and the frame grows;
  - a row dragged to another slot, its arrow kept;
  - a row dragged out onto the board;
  - a card dragged between two columns of a kanban;
  - Shift+A on five boxes;
  - undo of each.
- **Bench:** the two scenarios above.

## Acceptance criteria

1. A frame can be set to Column, Row or Grid, with a gap, a padding, a number of columns and the
   children's width, from the inspector. Shift+A wraps a selection in a Column or a Row.
2. Its children are placed in their reading order and the frame fits them along its direction, at
   every change: added, removed, resized, grown by their text, or reordered.
3. At gap 0, neighbouring children share their border: a column of boxes reads as a table.
4. Dragging a child inside its frame moves its siblings live and drops it in the slot shown. Dropped
   outside, it leaves; dragged onto another layout frame, it joins it at the slot shown.
5. Ctrl+Arrow along the direction adds a sibling, its text open.
6. Layout frames nest: a kanban of columns, a table inside a frame, each fitting its children.
7. An arrow anchored to a child follows it through every move above.
8. Each of these changes is one undo step, saved, and read back after a reload. Boards baked before
   read as before.
9. The gallery's data model is drawn with tables, its sprint board and legend with layouts.
10. `pnpm check:full` passes, and the bench passes against its baseline with the two new scenarios.

## Out of scope

- Wrapping children onto a new line when a Row is full (a Grid does it with a fixed count).
- Space between children spread evenly, a gap or padding per side, sizes in percentages, minimum
  and maximum sizes.
- A child that ignores its frame's layout (placed freely over it).
- Layouts on groups: a group has no box of its own. A frame is the container.
- Cells that span several columns or rows.
- Automatic layout of linked bricks (mechanism 3, its own spec).

## Open questions

1. **The order is read from where the children are**, rather than kept as a list on the frame.
   Nothing to keep in step, and a brick dropped in or out needs no other change, as with the frames'
   contents. The cost: two children at the same place have no defined order (the lower id goes
   first).
2. **The layout is applied when a change is made, and its moves are stored**, rather than computed
   when the board is drawn. The server, the chunks, the baker and the renderer stay as they are, and
   a board read by an older page or another client looks the same. The cost: a client that writes
   through the API without `layout.rs` can leave a layout frame out of place until its next change.
3. **Along its direction the frame always fits its children; across it, its size is set by hand**
   (Figma's "hug" one way and "fixed" the other). The other way, fitting both ways, makes a table's
   width follow its widest row.
4. **A brick joins a layout frame when the pointer is inside it on drop**, rather than when it lies
   wholly inside as for a frame's contents. A dragged row hangs off the side of a narrow table more
   often than not.
5. **A layout's length stops at a brick's 2 047 units.** About 60 rows of a table. Past it, a child
   added is refused with a message, until a frame may be larger (`docs/specs/frames.md`, open
   question 2).
6. **The keys:** Shift+A to wrap a selection (as in Figma), and Ctrl+Arrow, quick connect's key,
   for a sibling.

## Validation

Approved by the user on 2026-12-11 ("Approuvé tel quel"), with the six choices of the open
questions as proposed.

## As built

Differences from the design above:

- **Where the layout is applied:** `layouts.ts` hooks into the editor's `expand`, which the history
  and the editor already call on every batch. So the layout's moves are recorded in the batch's step
  with no change to the history's steps. `expand` is idempotent: the history expands a batch, then
  the editor expands it again and gains nothing. The layout frames are listed from the chunks'
  short lists and the live bricks.
- **The drag** floats the bricks it carries rather than holding the siblings apart in the live
  layer. While it lasts they are no frame's children. Their old frame closes up at once, and the
  layout frame under the pointer opens their slot. The siblings' moves are ordinary changes of the
  drag's step, saved with it. On drop, `land()` moves the bricks into the slot, in the same step.
  Several bricks keep their places one to another at the slot's corner, then the layout reads them
  in order.
- **Item 6, "over another layout frame":** a frame dragged is never its own target, nor a layout it
  carries.
- **Item 7:** Ctrl+Up and Ctrl+Down make a sibling in a Column. Ctrl+Left and Ctrl+Right do so in a
  Row and in a Grid. The copy is put half a unit past the child, so the reading order puts it right
  after or before it. It is adopted by the frame even when it hangs past the frame's side until it
  is laid out.
- **Item 8:** Shift+A also wraps a single brick (a column of one, to grow by Ctrl+Arrow). The frame
  goes under the frames it wraps, so they stay its contents.
- **Items 4 and 9, the handles:** only the four corners are drawn, as for every brick. A corner
  pressed on an axis the layout sets resizes the other axis alone, and a side on that axis does
  nothing. A layout frame's length along its direction is set by its children. A child that fills
  its frame keeps the frame's width.
- **Item 10:** the badge shows on a layout frame selected alone, not on hover. During a drag, the
  slot line shows, and the badge does not.
- **Item 11:** a paste is laid out by where it lands, like any brick inside a layout frame. It does
  not take the slots after the selected child.
- **Question 5, the bound:** a change that would make a layout longer than 2 047 units is refused
  as a whole, and the page's notice shows "A layout holds 2047 units at most." A text that would
  grow a row past it keeps its last character out. A drag opens no slot in a full frame. Since
  2026-12-16 the bound is 32 000 units (`docs/specs/layouts-without-limits.md`, step 1).
- **Nested layouts:** a layout frame inside another keeps its own length along its own direction
  when its parent fills it across. A Column inside a Row keeps its height, and a Row inside a Column
  keeps its width. A layout pass is repeated, at most 8 times, until nothing moves: a nested frame
  that grows moves its parent, and a parent that fills a nested frame lays it out again.
- **Strokes and locked bricks** inside a layout frame are not its children: a line drawn over a
  table is not a row.
- **The gallery:**
  - The data model's eight tables are Column layouts (gap 0, padding 8, rows 40 high), placed by
    `layout.rs`. Their seven links join the key rows.
  - The sprint board's columns are Column layouts (gap 8, padding 16).
  - The legend is left as it was: its rows are spread over a grid and hold free-ended arrows.
  - The "Later" comments stay: neither is settled by this work.
  - The gallery's overlap test now lets two bricks overlap by the thinner of their borders, as
    table rows do at gap 0.
- **Bench:** a Column holds about 50 rows at most (2 047 units, 40 per row at least), so "a Column
  of 500 rows" cannot be built. Both scenarios use a Grid of 500 cells (12 columns of 160 × 40),
  the most a layout holds:
  - a cell dragged along a circle across it;
  - Ctrl+Right on its last cell, timed from the key to the sibling drawn with its text open.
  - Figures on 1 000 000 bricks (Edge, 180 Hz display): the drag at a median of 11 ms between
    frames, p95 16.6 ms, no frame dropped; Ctrl+Right at a median of 22 ms.
  - A board without layouts pays one test per batch: the live layer counts the layout frames of
    the chunks on the GPU and of its live bricks as they come, so a batch asks whether any layout
    can be touched in constant time. The frame and snapping drags of 1 000 bricks stay at their
    baselines.
  - The selection drag of 1 000 bricks (`selection.md` 10) misses its baseline's p95 (11.2 ms
    against 5.6) on HEAD as well as with this work, so the drift is the machine's, not this
    feature's.
- **E2E** (`board-layout.spec.ts`): one test runs through Shift+A, Ctrl+Down, a reorder, undo, a
  row dragged into a second column, and a row dragged out onto the board. Undo is checked on the
  reorder. Reload and arrows anchored to rows are left to the unit and integration tests.
