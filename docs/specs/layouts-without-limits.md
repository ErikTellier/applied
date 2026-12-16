# Layouts without limits: any size, real containers, clipping, every layout

- **Status:** Approved (2026-12-16), with the recommended answers to the open questions. Built in four steps (see As built).
- **Depends on:** frames (`frames.md`), container layout and frame sizing (`container-layout.md`,
  `frame-sizing.md`), auto layout (`auto-layout.md`), the stacking order (`stacking-order.md`), the
  agents' tools (`mcp.md`, `mcp-visual-settings.md`). All built.
- **Place in the plan:** asked on 2026-12-16, after the "Northline" mock-up (six screens and a
  components sheet, about 1 300 bricks and 240 lines, drawn through the MCP) met these limits.
- **Design:** step 2 to 4 add rows to the inspector. Their render proposal goes in a Design canvas,
  shown before each of those steps is built. Step 2's: https://claude.ai/artifact/AkJj1Wb9Hfm9FAgY4Ab5rr (the
  Absolute button, the floating bar, the gestures and the order), approved on 2026-12-16. Step 3's:
  https://claude.ai/artifact/QxitKKGfUYSzqiSo4qBDQH (the Clip content button, what a click meets, the
  drag), approved on 2026-12-16. Step 4's: https://claude.ai/artifact/1816LrhMQHcr9SPvkF2AQV (a frame's
  settings, a child's, and six examples), approved on 2026-12-16.

## Objective

An agent or a person can lay out any screen without the board refusing it, cutting it, or moving
something nobody asked to move. Today:

| What is met                                                                                           | Where it comes from                                                                                                                  |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| "The layout would make a frame 2168 × 202 units, past a frame's largest side (2047)"                  | A chunk stores a side in 16 bits, by 1/32 of a unit: 2 047 at most. The layouts, the diagrams and the page's gestures refuse past it |
| A frame is 40 a side at least, a box 8, a free text 16                                                | `MIN_BRICK_SIDE` and its kin, checked by the API and by the page                                                                     |
| A short text is cut to "M…" in a small box                                                            | A box keeps 12 units of padding on each side, whatever its size                                                                      |
| A bar laid over a layout frame is taken into it, and pushes the rest                                  | A frame's contents are never stored: whatever lies in its box is in it                                                               |
| That same case took about 3 s to answer, where an edit takes 10 to 110 ms                             | To be profiled first. Suspected: two frames each taken for the other's child, placed in turn up to the bound of 2 000 placements     |
| A floating panel cannot be a frame; a line crosses a label laid over it                               | Frames are drawn in a band under every other brick, arrows over all of them                                                          |
| A map's streets stop before the edge of their card; a list cannot go on under the fold                | A frame never clips                                                                                                                  |
| No wrap, no "space between", one padding for four sides, no least or largest size, 12 columns at most | Left out of `frame-sizing.md` until agents asked for them                                                                            |

It stays fluid at 1 000 000 bricks: what most bricks do not use costs them nothing or a few bytes.

## Use cases

1. **A long page:** an agent lays a landing page out in one column, 1 440 × 9 000. It is drawn as
   asked, in one call.
2. **A wide flow:** 60 steps in a row make a frame 12 000 wide. Nothing is refused.
3. **A floating bar:** over a table in a layout frame, a bar set to `absolute` sits where it is put.
   The table does not move. The bar moves with the screen.
4. **A phone's list:** twelve rows in a phone's frame that clips. The rows past its rounded bottom are
   not seen, and still belong to the phone.
5. **A map in a card:** streets run past the card on both sides and are cut at its corners.
6. **Small things:** a progress bar, a frame 120 × 6, holds its fill; an avatar 24 wide shows "MR".
7. **Tags:** fourteen chips in a row that wraps, 320 wide, go on three lines.
8. **A board made before** opens exactly as it was.

## Key functionality

### Step 1: any size

1. **The largest side goes from 2 047 to 32 000 units**, for every brick: about 22 desktop screens of
   1 440 side by side. This one bound stays because a brick must be smaller than a chunk (32 768), which
   is what lets the page find what is on screen without reading the whole board.
2. **A layout is never refused.** Past 32 000, the frame stops there and its children go on past its
   edge. The tool does the edit and says so in its answer. This last case needs step 2, or those
   children would be lost to their frame: until then, only a layout past 32 000 is refused. `LayoutOverflow` and the refusals of
   `agents/layout.rs` and `agents/diagram.rs` go, in the page as in the tools.
3. **The smallest side is 1 unit** for every box, frame, picture and icon, typed or given by an agent.
   Resizing by hand stops at 8, so a brick can still be caught again.
4. **A text takes the room there is:** a box's padding shrinks from 12 to as little as 2 units before a
   text is cut. A text that fits today is drawn exactly as today.
5. **Two other bounds** are raised where a screen meets them: a brick's text from 500 to 5 000
   characters, a font size from 128 to 512. (A gap and a padding, 255 at most, are step 4's.)

### Step 2: real containers

6. **A brick knows its frame.** The frame holding it is stored (`parent`), no longer guessed from where
   it lies. A brick may then overflow its frame, or lie over another, and stay where it belongs.
7. **The gestures feel the same.** Dropping a brick in a frame, drawing a frame around bricks, pasting,
   dragging out: each sets the parent by today's rules, at the end of the gesture. Moving, copying and
   deleting a frame take its children along.
8. **Absolute:** a child of a layout frame may be out of the layout. It keeps its place from the frame's
   top-left corner, takes no slot, and does not make the frame grow. For an agent
   `position: "absolute"`; in the inspector, a button beside X and Y, as in Figma.
9. **Frames and bricks share one stacking order.** A frame can be brought over a brick. A child is
   always over its frame. A frame drawn around bricks goes just under them, so grouping on a
   whiteboard is as today.
10. **An arrow may take a place in the order** too, when it is sent backward. Until then it stays over
    every brick, as today.
11. **One pass:** the frames are placed from the innermost out, each a bounded number of times, as a
    tree has no loop. The 3 s case must answer like any other.

### Step 3: clipping

12. **Clip content**, a setting of a frame: what it holds, at any depth, is drawn only within its
    outline, its rounded corners included. Off by default.
13. It applies to all a frame holds: bricks, texts, pictures, icons, pencil strokes, shadows and arrows
    (an arrow whose both ends are in the frame). A frame's own shadow and title are not cut by it.
14. **What is cut is not met** by the pointer nor by a marquee. The tools still read it: their `read_whiteboard` says `clipped: true`.
15. The previews, the thumbnails and the page cards clip as well.

### Step 4: every layout

16. **Padding by side:** top, right, bottom, left; one value still sets the four. A padding and a gap go
    up to 2 000 units.
17. **Two gaps:** between the children and between the lines.
18. **Wrap:** a Row goes to the next line when it is full, a Column to the next column.
19. **Justify:** start, middle, end, **space between**, along the direction.
20. **Align one child** apart from the others (start, middle, end, fill).
21. **Least and largest** width and height, for a frame and for a child.
22. **Grid:** 1 to 100 columns, columns of a fixed, hugging or shared width, a child over several
    columns or rows.
23. **For the agents,** each is a field of `layout` or of the brick in `edit_whiteboard` and
    `draw_diagram`; `read_whiteboard` gives back what it takes.

## Technical requirements and design

### Step 1

- **Chunk version 23:** a side past 2 047 is listed in a sparse section (count, indexes, width and
  height in f32), so the others do not grow. Version 22 is still read. Written in both languages, with
  shared fixtures.
- A font size past 255 no longer fits its byte. It stays one byte everywhere, a code: up to 128 it is
  the size, past it each step is 4 units (129 is 132, 224 is 512).
- **SQLite:** the CHECKs on `width`, `height`, `text` and `text_px` are widened by a rebuild of `brick`, as
  `20270114000000_pocs_storage.sql` did.
- **Culling:** `MAX_REACH` and `TURNED_OVERHANG` are constants today, so raising them would make every
  view draw its neighbours' chunks. Each chunk instead keeps **its own reach**, worked out when it is
  loaded, and each text cell too. A board with no large brick draws what it draws today. A large brick
  turned may reach two chunks away: `levels.ts`, `hit-test.ts`, `text-cells.ts` and
  `arrow-obstacles.ts` read the reach rather than assume one chunk.
- **The server** finds the bricks over a preview tile within two cells (`rebake.rs`). The large ones
  are found apart, by an index on those past 2 047.
- **Insides:** a frame's inside must still fit its region, so its smallest scale depends on its size.
- `titleTurn` packs a frame's width in a float32: 32 000 × 256 stays exact.

### Step 2

- **`brick.parent`** (a frame's id, null for none) and **`brick.placing`** (bit 0 absolute, bit 1 the
  frame clips, used by step 3), in `brick`, `brick_change`, the changes, the history, the clipboard and
  the chunk's sparse section. `arrow.parent` and `arrow.ord`, null for "over everything".
- **Checks:** the parent is a frame of the same page, and no frame is in itself. A frame's delete
  deletes its children, as today.
- **Migration:** every board's parents are worked out once by today's rule (`frame-contents.ts`,
  `Holding`), and the frames are renumbered under the other bricks, so each board looks and behaves the
  same. The chunks are baked again once. A copy of the file is kept beside it first.
- **`depth.ts`** loses its frames' band: a brick's depth is its order. Arrows with an order are tested
  against the depths, as texts are.
- `frame-contents.ts`, `layouts.ts` and `agents/layout.rs` read the parent. Their rule by place stays
  for the gestures of item 7 only.

### Step 3

- A table of the clips in view (box, radius, the clip around it) in a small texture, and a clip's index
  in each instance: **32 to 36 bytes a brick**, 4 MB at 1 000 000. The fragment stage tests it only
  where the index is not 0. Every layer reads it: bricks, shadows, texts, pictures, icons, strokes,
  arrows. Four nested clips at most are drawn rounded; past them, the innermost four count.
- Still one draw call a chunk: no stencil, no scissor.
- The HTML texts take the same outline as a `clip-path`. `raster.rs` and `thumbs.rs` clip their fills.

### Step 4

- A layout past today's 32 bits goes in a second column, `layout_more`, null for every frame of today,
  so their placement does not change. `place_sized` / `placeChildren` take it in both languages, over
  shared fixtures (`layouts.json`).

### Performance

- Each step is measured by `pnpm bench:quick` before and after, and adds its scenario: 10 000 bricks of
  5 000 to 32 000 units among 1 000 000; a frame of 1 000 children dragged; 10 000 clipped bricks on
  screen; 1 000 chips that wrap, resized at every frame.
- An agent's edit of 300 objects answers in under 150 ms, floating bars included.

## Order

Four steps, each on its own branch, checked and merged before the next: **1**, then **2**, then **3**
and **4**, which both need 2 and may be swapped. Step 1 alone removes the refusals the user met.

## Acceptance criteria

1. The eight use cases are drawn by the tools and look as written, at 25 %, 100 % and 400 %.
2. No layout is refused for its size, in the page or by the tools, whatever the number of children.
3. A board made before gives the same pixels at three zooms, and the same contents for each frame. The
   only difference allowed: a text that was cut and now fits.
4. Northline is drawn again without its workarounds: the bar is a frame in `absolute`, the streets run
   past their card, the phones clip, no panel is doubled by a transparent frame.
5. The bench stays within the baseline's tolerance on the boards it has today.

## Out of scope

- Constraints when a frame is resized (pin to the right, stretch), sticky and scrolling children,
  components and instances: a step of their own.
- A clip by another outline than a frame's (a mask).
- Arrows with an end outside the frame are not clipped.

## Open questions

1. **The size: 32 000, or none at all?** Recommended: 32 000. With no bound at all, the bricks larger
   than a chunk need a list of their own, read at every frame, for sizes no screen has.
2. **Does a frame made smaller let go of what falls outside?** Today a plain frame does. Recommended: no, it
   keeps it, as in Figma, and dragging a brick out is what takes it out. It is the one habit that
   changes on a whiteboard.
3. **Does a frame made larger take the free bricks it now covers?** Recommended: yes, as today.
4. **Do new frames clip?** Recommended: no for a person, as a whiteboard's frame hides nothing; an
   agent says `clip: true` for a screen.
5. **The smallest side by hand:** recommended 8, with 1 for a typed value or an agent.

## Validation

- `pnpm check` after each edit, `pnpm check:full` before each commit, `pnpm bench:quick` at each step.
- Unit tests in both languages on shared fixtures: the chunk's versions, the layouts, the parents.
- A copy of the gallery and of Northline opened by the version before and by the new one, compared.
- Northline drawn again, then looked at in the desktop app.

## As built

### Step 1

- **Where it lives.** The bounds are in `board.brick.ts` / `brick.rs`: `MAX_BRICK_SIDE` (32 000),
  `MAX_USUAL_SIDE` (2 047, what a chunk's u16 holds), `MIN_SIDE` (1), `MIN_HAND_SIDE` (8). The page's
  list of a chunk's large bricks is `large-bricks.ts`.
- **Font sizes past 128 go by 4**, held in the byte they had (see Step 1 above), so no section of the
  chunk and no layout of the GPU changed for them. A size asked for in between is rounded.
- **A large brick is found by its chunk's list**, not by a larger reach: the chunks that have one are
  looked at besides the usual ones, by the culling, the clicks, the rectangles, the texts and the
  routes. A chunk with none is read as before.
- **A text takes 8, 4, then 2 units of padding** where 12 would cut it, the widest that shows it whole.
  One that is cut at 2 keeps 12, and looks as it did. **In an ellipse or a diamond**, one line alone may
  also take the width the shape has at its letters, wider than the box inscribed in it: "MR" at size
  10 is 15 units wide, and a circle of 24 leaves it 13 otherwise.
- **What keeps 2 047:** the pieces a Pencil stroke is cut in (its points are steps of its box), and the
  size a picture lands at. Both can be resized past it. A new page card's and a wrapping frame's sides
  go to 32 000.
- **Only a layout past 32 000 is refused** (its message gives the new bound), until step 2.
- **Letters drawn large by the GPU are soft at their corners.** Under about 67 % of zoom, a text is
  drawn from an atlas made for small letters. A title of 512 shows it, seen from afar; from 67 % on the
  browser draws it sharp. Not new, only easier to see.
- **The migration** rebuilds `brick`, `arrow` and `page_text_style`, and adds the partial index
  `brick_large_idx`, which the preview's bake reads.
- **Criterion 3** was checked on copies of the gallery (26 pages) and of Northline, opened by the version
  before and by this one, at three zooms (the page fitted, 100 %, zoomed in): no pixel differs by
  more than 8 levels of 255.
- **The seed** takes `--large <n>`: frames of 5 000 to 32 000 units by a tenth of that, rows and columns in
  turn. The bench has a board and a scenario of its own for them (`BENCH_LARGE`, port 4329).
- **Figures** (2026-12-16, `pnpm bench:quick`): 10 000 frames of 5 000 to 32 000 units among 1 000 000
  bricks, median and p95 5.6 ms, no frame dropped, panning and zooming. 1 000 000 usual bricks, before
  and after: cold 325 and 328 ms, warm 256 and 262 ms, 27.6 MB transferred and 119.7 MB of GPU
  memory both times. Three figures fail the guard, as they did before this step: the bytes transferred,
  the first JavaScript (375 then 376 KB) and one chunk's bake (737 then 729 ms). The drag of a frame of
  1 000 bricks had a p95 of 11.2 ms in the whole run, and 5.6 to 5.7 ms in three runs of its own.

### Step 2

- **Where it lives.** The rules of item 7 are in `apps/web/src/board/containers.ts` for a person and in
  `agents/tree.rs` for an agent; `layouts.ts` and `agents/layout.rs` place the frames on the stored
  parents; `frame-children.ts` and `live-layer.ts` know a frame's children on the page. On the server,
  `containers.rs` gives a board of before its parents.
- **What is stored.** `brick.parent` and `brick.absolute`, a column of its own rather than a bit of
  `placing`. `arrow.ord`. No `arrow.parent`: an arrow is a frame's when both its ends are, as today, so
  it has nothing to say. Chunks are version 24 (a sparse list of parents), the arrows' snapshot version
  12 (a sparse list of orders). The versions before are still read.
- **When the frame is worked out.** Once, as the gesture's step closes, so it is undone with it. Moving
  what a layout places by the arrow keys puts it back in its slot; dragging it out with the pointer
  takes it out, even when it still touches its frame.
- **An absolute child stays in its frame as long as it lies in it**, over the frames that one holds:
  a floating bar dragged over a table's rows does not fall in a row. Past the edge it stays while it
  touches its frame.
- **A frame made larger leaves alone what a layout places** under it; only a frame drawn around rows
  takes them. An absolute one never takes what it floats over.
- **Forward and backward** pass a frame with those of its children the selection overlaps. Sent to the
  back, a child goes just over its own frame. An arrow never goes under the frame it lies in, and
  brought past the last brick it crosses it has no place any more: over everything.
- **The sizes in Absolute.** A side that filled becomes Fixed, as it was; Hug stays.
- **The frame that lights up** is worked out for 50 bricks dragged at most; past them none does.
- **The bound of item 2** is in the page too: `LayoutOverflow` and its messages are gone.
- **Fixed on the way:** an arrow's own width, text size, line height and round dots, once taken away,
  were not saved as gone; its place in the order would have had the same fault.
- **Criterion 3** was checked as for step 1, on copies of the gallery (26 pages) and of Northline: no
  pixel differs at three zooms, once migrated. The copy of the file is `<name>.before-containers.db`.
- **An agent's edit** of 260 objects with floating bars answers in 64 ms (the 3 s case).
- **The figures** (`pnpm bench:quick`, against this machine's baseline): a frame of 1 000 children, all
  its own, is dragged with no frame dropped; panning, zooming, dragging and undo are within it. The
  commands of the order first fell to 50 ms a press on 1 000 selected of a full screen: they now read
  the bricks from what met the selection, and only those on the side they go, back to 5.6 ms. Past
  their bounds before step 2 already: the bytes of 1 000 000 bricks (28.93 MB, +16 kB here), the first
  JavaScript (390 kB, +5 kB here) and a chunk's bake (699 ms).

### Step 3

- **Where it lives.** `apps/web/src/board/clips.ts` holds the table of the frames that hold something
  in view and the geometry of what is seen; `clips-glsl.ts` adds the cut to every layer's shaders. On
  the server, `clips.rs` gives a brick its clips, for `raster.rs` (the preview), `thumbs.rs` (the
  thumbnails) and the agents' `clipped`.
- **What is stored.** `brick.clip`. Chunks stay at version 24: their list of parents has a flag for a
  frame that clips, and a frame that clips without being in another is in it with the parent 0.
- **What it costs.** The table is a float texture, two texels a frame. A brick has one more number, its
  frame's line in it, in a buffer of its own that only a chunk with children has: a chunk with none reads
  one shared zero. So a board without containers takes no more memory, rather than the 4 MB planned.
- **A page card** is cut by a mask of its own, as its tile is no instance of a layer.
- **What is cut**, for a click, a marquee, a drop and the snapping guides, is worked out from the same
  boxes: a brick is met by what is seen of it, and a guide is drawn to the edge that is seen.
- **While it is dragged** a brick is seen whole over its frame, and cut at the drop. Dragged with its
  frame, it stays cut by it.
- **A child whose frame is in a chunk not loaded yet** is drawn whole until it is.
- **The content covers the frame's border**, which is drawn under what the frame holds, as before.
- **Fixed on the way, from step 2:**
  - A brick running past a frame without a layout left it at the least drag. It stays in it while it
    touches it, as item 7 says.
  - A frame an agent adds in a layout waits under it, as large as a new frame, until the layout is
    placed: what the same call put there by x and y fell in it. Such a frame now holds and takes nothing
    by its place in that call. Northline drawn again had shown it.
- **Criterion 3** was checked as for the steps before, on 27 pages: no pixel differs at three zooms.
- **Criterion 4:** Northline was drawn again through the MCP with the streets running past the map, the
  list of the first phone past its fold, the selection's bar a frame in `absolute`, and the shipment's
  card and the phone's sheet one frame each.
- **The figures** (`pnpm bench:quick`, against this machine's baseline): 10 000 clipped bricks in 100
  frames on screen among 1 000 000, median and p95 5.6 ms, no frame dropped, panning and zooming (a
  scenario of its own). Panning, dragging, editing and undo are within the baseline; 1 000 000 usual
  bricks open in 329 ms cold and 273 ms warm, with 119.7 MB of GPU memory, as before. The three
  figures past their bounds before are still: the first JavaScript (395 kB, +5 kB here), the bytes of
  1 000 000 bricks (29.17 MB, of which 5 kB are this step's: the rest is the preview of a board baked
  again since it was seeded, 222 kB larger, as it was before this step) and a chunk's bake (719 to
  782 ms, 699 to 737 before).

### Step 4

- **Where it lives.** The placing is in `board.layout.ts` and `layout.rs`, the same arithmetic in the
  same order, checked over `layouts.json`. The settings are read and written by `board.layout-more.ts`
  and `layout_more.rs`. On the page, `layouts.ts` works out the frames and `layout-edits.ts` what the
  inspector changes; for the agents, `agents/layout_args.rs`.
- **What is stored.** The packed `layout` is as before, and one text more, `brick.layout_more`, for what
  it cannot hold: `wrap:1 tracks:240,s,h minw:120`. It is empty on every board of before. A setting that
  fits in the packed layout stays there, so a layout has one way to be written. Chunks stay at version
  24: the text follows their list of parents, for the bricks that have one.
- **Padding:** typing in Padding puts the four sides back together.
- **The lines' gap** follows the children's until it is set to another value.
- **A row that wraps** keeps its width and takes the height of its lines; one that filled its frame goes
  on filling it. A frame that hugged gets a Fixed length when its children are put at the middle, the
  end or apart, as there would be nothing to share out otherwise. Space between takes the gap as the
  least there is.
- **The order of the children** is read from where they were before the change, not after: on several
  lines, one made taller or a frame made narrower would otherwise mix them up. One that is moved is
  read where it is put.
- **Align one child:** Fill is also its size's Fill across its frame. Choosing another size in its W or H
  menu ends it.
- **The least and the largest** are in the W and H menus, and have a field in the panel once set. The
  first value is the side's own. A frame's largest wins over its contents, which
  then run past its edge (Clip content cuts them).
- **Grid:** the columns' widths are one by one behind a button, at most 100. A column without a width of
  its own is shared, as before. A child over more columns than there are takes them all.
- **Graphs** (Tree, Layered, Mind map) take the paddings by side and the bounds; the rest
  says nothing to them.
- **For the agents:** `padding` by side, `lineGap`, `wrap`, `justify`, `columns` as a list of widths in
  `layout`; `minWidth` to `maxHeight`, `alignSelf`, `columnSpan` and `rowSpan` on a brick. A layout
  changed in part keeps the rest.
- **Criterion 3** was checked as for the steps before, on 27 pages: no pixel differs at three zooms.
- **The figures** (`pnpm bench` and `pnpm bench:quick`, against this machine's baseline): a row of 1 000
  chips that wraps, resized by its side at every frame among 1 000 000 bricks, median 5.6 ms, p95 5.7 ms,
  none of 1 770 frames dropped (a scenario of its own). Dragging a cell across a grid of 500, panning
  and zooming are within the baseline. An undo every frame on 1 000 bricks had a p95 of 11.1 ms in
  the whole run, and 5.6 to 5.7 ms in three runs of its own, as it has done before. 1 000 000 usual
  bricks open in 374 ms cold and 303 ms warm, with 119.7 MB of GPU memory. Past their bounds, as
  before this step: the first JavaScript (401 kB, +6 kB here), the bytes of 1 000 000 bricks
  (29.19 MB) and a chunk's bake (775 ms).
- **Seen on the way, not changed:** the preview shown when zoomed far out is not drawn again on a board
  wider or taller than 262 144 units (its picture would be past 4 096 px). It was so before this spec.
  Built since: `wide-preview.md`.
