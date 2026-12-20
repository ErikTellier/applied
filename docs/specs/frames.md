# Frames: a titled area that carries what is inside it

- **Status:** Built. Since 2026-12-16 frames and bricks share one order and a brick knows its frame:
  `layouts-without-limits.md`, step 2.
- **Depends on:**
  - the brick, its text and its shapes (`docs/specs/brick.md`, `docs/specs/free-text.md`, done):
    a frame is a brick of a new shape, its title the brick's text;
  - the drawing order in the depth buffer (`docs/specs/brick.md`, Front): a frame is drawn behind
    the other bricks by its depth, whatever its id;
  - the selection, its drag and the live layer (`docs/specs/selection.md`,
    `docs/specs/live-layer.md`, done): a frame moved takes what is inside it into the drag;
  - copy and paste, undo (`docs/specs/copy-paste.md`, `docs/specs/undo-redo.md`, done);
  - the inspector (`docs/specs/inspector.md`, done).
- **Place in the plan:** the third of the diagram features in the order validated on 2026-12-09
  (diamond and colours; free text; **frames**; quick connect; heads and curves; routing around
  bricks; rich text; icons).
- **Design:** the render proposal, https://claude.ai/artifact/DmxKNRjhcJLM9ef6Cnx5BC (three
  artboards: a frame and its states, the title above or inside, frames in use with the
  inspector).

## Objective

A diagram is made of groups: the services of a system, the columns of a sprint, the steps of a
journey. Today a group is a dashed box drawn under the others and a free text on it: moving the
group means selecting every box inside it by hand, and a box created later lands over it or under
it by chance of its id. This step adds the **frame**: a titled rectangle, always behind the bricks,
that takes what lies inside it along when it moves, is copied or is deleted.

It stays fluid at 1 000 000 bricks: a frame is a brick, so it is baked, loaded, drawn, selected,
saved and undone as one, with no new table, no new format but one bit, and no work on a frame
that is not touched.

## Use cases

1. **A person groups the services:** they press F and drag a rectangle around four boxes; a frame
   appears behind them, its title editor open; they type "Services".
2. **A person moves the group:** they grab the frame by its title and drag it; the four boxes, the
   arrows between them and a note inside move with it, at every frame. The arrows to boxes outside
   it are rerouted.
3. **A person adds a box to the group:** they draw a box inside the frame, or drag one into it;
   it is drawn over the frame and moves with it from then on. Dragged out, it no longer does.
4. **A person copies the group:** they select the frame, copy and paste: a second frame with
   copies of everything inside, the arrows between them included.
5. **A person selects inside a frame:** they press in the frame's empty area and drag: a marquee
   selects the boxes it encloses, not the frame.
6. **A person colours the lanes:** three frames side by side, filled Blue, Green and Amber, titled
   "To do", "Doing", "Done".

## Key functionality

1. **The frame.** A brick of the shape Frame (shape 5 in the API and the database):
   - **The tool:** Frame (F), already in the tool bar, enabled. A drag draws the frame; a click
     places a frame of 800 by 600 units whose top-left corner is the point. Either way its title
     editor opens at once and the tool goes back to Select.
   - **Its look:** a fill (White by default, any of the eight fills), a thin solid border in Grey
     by default (the border and its colour as for a box), square corners (free since
     `mcp-visual-settings.md`). No text inside: its text
     is its title (item 2).
   - **Its size:** sides from 40 to 2 047 units, as a box (see the open questions); resized by its
     eight handles. A resize does not move or resize what is inside.
2. **The title.** The brick's text, one line, never wrapped:
   - drawn **above the frame's top-left corner**, outside it, left-aligned, in the brick's text
     colour, at the brick's text size (M by default, any of the eight); cut with an ellipsis at the
     frame's width;
   - readable as any text (drawn from the zoom where its size is readable), so a frame titled in
     H1 can be read from far out;
   - edited by a double click on the title, or on the frame's border; an empty title draws
     nothing, and the frame stays.
3. **Behind the bricks.** A frame is drawn behind every brick that is not a frame, whatever their
   ids; among frames, the later is drawn over the earlier (a frame drawn inside another shows over
   it). Arrows stay above every brick, frames included.
4. **What is inside.** At the moment a frame is pressed, its **contents** are taken: the bricks
   whose box lies wholly inside the frame's box and that are drawn over it (every brick that is
   not a frame, and the frames inside it that are later than it, with their own contents), and the
   arrows whose ends are both on those bricks or free inside the frame. Nothing is stored: a brick
   is in a frame because of where it is.
5. **Moving.** A frame dragged moves its contents with it, at every frame, as a selection of all
   of them would (the live layer); the arrows anchored to bricks outside are rerouted. A frame
   moved with the arrow keys moves its contents too. A brick dragged into or out of a frame needs
   nothing else.
6. **Copying, cutting, duplicating, deleting.** A frame copied or cut takes its contents into the
   clipboard; pasted, they come back with it. A frame deleted deletes its contents with it (see the
   open questions), in one undo step.
7. **Pointing at a frame.**
   - **Hover:** the halo shows on the frame when the pointer is on its title or within 8 pixels of
     its border; nowhere else, so its inside stays the board's.
   - **Press:** on its title or border, it selects the frame (then a drag moves it); in its empty
     area, it starts a marquee, as on the empty board; on a brick inside, it finds the brick.
   - **Marquee:** selects a frame only when it encloses the whole frame.
   - **Snap guides** align a frame on the bricks and frames around it, as a box.
8. **The inspector.** For a frame: Fill, Border (width, dash) and Colour as for a box, and the
   title's Size; no Shape row and no Align (the title is always left). A frame with other bricks:
   the rows they share.
9. **The preview tiles.** A frame is painted as its fill, under the bricks; its title as a grey bar,
   as a text.
10. **The gallery.** The architecture diagram's four groups become frames; the sprint board's
    columns become frames filled in Grey.

## Technical requirements and design

### Data and API

- **Shape 5:** the brick table's `shape` CHECK widens to 0–5 (a migration rebuilding the table, as
  the free text's did). `brick_rule` / `brickRule`: a frame's text has no newline; its fill and
  border are any; a frame may not become another shape, nor another shape a frame.
- **The chunk:** no new byte. The lettering byte's bit 6 marks a frame (bit 5 marks a free text),
  and the style's shape bits hold 0. The format's version becomes 8; a chunk of version 7 has no
  frame and reads as before.
- **Changes, the log, the API:** unchanged but for the shape's range.

### Front

- **Depth:** `depth.ts` gives a frame a depth in a band behind every other brick: rank `r` of a
  frame writes the depth of rank `r` in a band placed after the farthest rank of the other bricks
  (`brickDepth` given a flag). The texts' half-rank step is kept, so a frame's title still shows
  in front of its own frame and behind the bricks over it. One draw call as today; no sort.
- **The shader:** a frame is drawn as a rectangle with square corners; its title is laid out by
  `text-layout.ts` above its box (`layoutText` given the shape: one line, left, at the box's
  top-left, ellipsis at its width) and drawn by the glyphs as any text. The HTML texts and the
  editor place it the same way.
- **Hit test** (`hit-test.ts`): a frame is found only on its title's box or its border's band
  (8 pixels at the current zoom); `bricksWithin` keeps a frame only when it lies wholly inside.
- **Contents** (`frame-contents.ts`, pure, unit tested): given a frame and the bricks loaded
  (`bricksMeeting` over its box) and the arrows, returns the keys of its contents (item 4). Called
  once, at the press; its result joins the drag's selection for that drag only, so the live layer,
  the history step and the change batch are those of a selection of all of them.
- **Copy, cut, delete:** the clipboard and the delete take the selection plus the contents of each
  frame in it.
- **Creation:** `FrameCreation` (`creation.ts`): a drag or a click as item 1, then the title editor.
- **Inspector:** `inspector-state.ts` gains `frames: boolean` (every brick is a frame), which hides
  the Shape row and Align; the Size row applies to the title.

### Performance

- A frame costs what a brick costs: nothing more per frame drawn, nothing uploaded when nothing
  changed.
- The contents are found once at the press, over the bricks of the frame's box only (at most the
  chunks that box meets); a frame with 1 000 bricks inside drags as a selection of 1 000.
- The bench gains a scenario: a frame with 1 000 bricks and their arrows inside, dragged on
  1 000 000 bricks, held to the selection drag's thresholds.

## Tests and benchmark

- **Unit (contracts):** a frame's bit round-trips in a chunk; version 7 reads with no frame.
- **Unit (web):** the depth band (a frame behind a brick of a lower rank; frames among themselves
  by rank); `frame-contents.ts` (wholly inside only, frames nested, arrows with both ends inside,
  free ends); the hit test (title, border band, inside missed); `FrameCreation`; the title's
  layout (above, one line, ellipsis); the inspector's rows.
- **Integration (server):** shape 5 stored and baked, the brick rule.
- **E2E:** F and a drag make a frame behind the boxes it surrounds (pixels); dragging it by its title
  moves them (saved positions, reload); a marquee inside selects the boxes, not the frame; copy and
  paste duplicates the contents; delete and undo.
- **Bench:** the scenario above.

## Acceptance criteria

1. F makes a frame by a drag or a click, behind every brick, its title editor open.
2. A frame is drawn behind the bricks that are not frames whatever their ids; frames inside frames
   show over them.
3. Dragging a frame moves what lies wholly inside it, arrows included, at every frame; resizing it
   moves nothing.
4. Copy, cut, paste, delete and undo treat a frame with its contents.
5. A press inside a frame's empty area starts a marquee; the frame is grabbed by its title or
   border.
6. The title reads above the frame, one line, at any of the eight sizes, from the zoom where its
   size is readable.
7. Boards baked before draw as before.
8. The gallery's architecture and sprint board use frames.
9. `pnpm check:full` passes, and the bench passes against its baseline with the new scenario.

## Out of scope

- Clipping the contents to the frame (a brick half out of it is drawn whole, and is not inside).
- A frame that grows to fit its contents, or wraps a selection in one key (a later step).
- A list of the frames to navigate, presenting frame by frame, exporting a frame.
- Frames over 2 047 units (see the open questions).
- Locking a frame, or its contents.

## Open questions

1. **A frame as a brick of shape 5** is proposed rather than an object of its own as the arrows
   are: it inherits the chunks, the selection, the history, the clipboard, the inspector and the
   log. The cost is its size: a brick's side stops at 2 047 units, the bound the chunks rely on to
   find what overhangs a cell.
2. **Larger frames:** 2 047 units hold the gallery's groups (the architecture's are at most 380 by 1 060). Raising
   the bound to 4 095 for every brick would let a frame hold a large board's section, at the cost
   of looking two cells around a view rather than one. Proposed: keep 2 047 now, decide with the
   first real board that needs more.
3. **What is inside, found at the press** (where a brick lies) is proposed rather than stored (a
   brick's frame, set when it is dropped in): nothing to keep in step, and a brick moved in or out
   needs no change. A brick half out of the frame is then not inside, which a stored link would
   allow.
4. **Deleting a frame deletes its contents**, as copying takes them, so a frame acts as one
   thing; the other way keeps the contents and deletes the frame alone. Undo restores either.
5. **The title above the frame**, outside, is proposed rather than inside its top-left corner:
   the inside stays free for the bricks, and the title reads on the board's background whatever the
   fill. The canvas shows both.

## Validation

Approved by the user on 2026-12-09, with the five choices of the open questions as proposed.

## As built

- **No `FrameCreation` class:** the Frame tool (F) goes through the existing `Creation`
  (`creation.ts`), which gives a frame the Grey colour, the left alignment and, for a click, a box
  of 800 by 600 from its top-left corner at the point (`FRAME_CLICK_WIDTH`,
  `FRAME_CLICK_HEIGHT`). Its title editor opens as for any brick made; Enter closes it.
- **The depth band** is `FRAME_BAND` = half the ranks (2^21), in `depth.ts` (`depthRank`, and its
  GLSL twin): a frame keeps its rank, every other brick and every glyph is moved past the band.
  The bricks' shader reads the frame from the lettering byte's bit 6 and draws it with square
  corners.
- **The title's layout** carries a vertical offset (`TextLayout.offsetY`): a frame's line lies
  `FRAME_TITLE_GAP` (6 units, in both contracts) above its box; a newline typed is read as a
  space. The cells, `bricksMeeting` and the hit test reach `TITLE_REACH` above a chunk or a cell,
  so a title over a chunk's edge is drawn and found.
- **The hit test** scans the chunks below the point as well when the point lies near a chunk's
  bottom, for the titles reaching up into it. A title is found over its measured width once the
  font is loaded, over the frame's width before.
- **Contents** are computed at the press (drag and the arrow keys), at delete, copy, cut and
  duplicate (`Selection.contentsOf`, `BoardEngine.carried`). The arrows are those within the
  frame's box and those anchored to the frame or to a brick inside, kept when both ends are inside.
  A paste selects every copy, the contents included.
- **The preview tiles** (`raster.rs`) paint the frames first, then the other bricks, and a frame's
  title as a grey bar above it, its width estimated at 0.55 of the text's size per character,
  capped at the frame's width: the tiles draw no glyph. The preview's rows carry a frame's text
  only.
- **The gallery:** the architecture's four groups and the sprint board's three columns are frames
  titled by their names. Every panel's grey ground became an untitled frame as well (`panel()`):
  as a plain brick drawn over every frame, it would have hidden them. A press on a panel's ground
  now starts a marquee, and the ground is taken by its border.
- **Bench:** added on `main` after the merge (`frames.md: a frame with 1 000 bricks dragged by its
title on 1 000 000`, key `frame-drag`): 1 000 bricks moved into a 2 000-unit frame placed where
  no brick covers its title, the frame dragged by its title for the play, then deleted alone and
  the bricks put back. First run, at 0.3 of zoom: median 5.6 ms, p95 11.1 ms, no frame dropped,
  every move drawn at the next frame, 1 000 bricks carried. Every other scenario held its baseline.
- **E2E:** `board-frames.spec.ts` covers F and a drag (saved as shape 5, drawn behind the boxes in
  its pixels), a drag by the title (the boxes wholly inside moved, one half out left, read again
  after a reload), a marquee inside (the boxes, not the frame), copy and paste (the contents
  shifted as the frame) and a delete by the border band with its undo.

### Dragged from inside (2026-12-17)

A selected frame is moved by a drag that starts anywhere inside it: on what it holds, at any depth, or on
an empty place. Before, the press selected the brick under the pointer and moved it alone, so a frame
picked in the layers could only be moved by its border or its title. A click still selects what is under
the pointer; Shift and a drag draws a marquee inside; a frame that is not selected changes nothing.
