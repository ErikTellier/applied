# Quick connect: a connected brick from a brick's side, in one click

- **Status:** Built (2026-12-09; approved the same day: "Approve as proposed", the five open
  questions answered as proposed); see "As built"
- **Depends on:**
  - the arrows (`docs/specs/arrows.md`, done): the object, its anchors on a side (`at` 0.5 is the
    middle), the A tool's drawing (`ArrowCreation`), an arrow and its bricks created in one batch
    (an end naming a brick by its reference);
  - the arrow heads and routes (`docs/specs/arrow-heads-and-curves.md`, done): the route last
    chosen in the inspector, used by the A tool;
  - the selection, its hover and its frame (`docs/specs/selection.md`,
    `docs/specs/selection-frame.md`, done): the halo, the frame 4 CSS px out, its corner handles
    and its sides grabbed within 4 CSS px, the size label 20 CSS px under the brick;
  - free text and frames (`docs/specs/free-text.md`, `docs/specs/frames.md`, done): a free text
    left empty is removed; a frame holds what lies inside it;
  - undo (`docs/specs/undo-redo.md`, done): a step opened and closed around a gesture.
- **Place in the plan:** the fourth of the diagram features in the order validated on 2026-12-09
  (diamond and colours; free text; frames; **quick connect**; heads and curves; routing around
  bricks; rich text; icons), built beside routing around bricks.
- **Design:** the render proposal, the Design canvas "Quick connect"
  (https://claude.ai/artifact/BedznGyr47TK9Z41U3FFkC): the handles on a hovered and on a selected brick, a click's
  result, a drag to the empty board and to a brick, stacking.

## Objective

Today a flowchart of ten boxes takes forty gestures: draw a box, type, draw the next one, take the
A tool, drag an arrow between them, and again. Good whiteboards build a diagram from the brick
itself: a handle on each side, a click, and the next box is there, the same as this one, linked to
it, its text open.

This step adds **quick connect**: four handles around the brick hovered or selected alone; a
**click** on one creates a copy of the brick on that side at a regular gap, an arrow from the brick
to it, and opens its text; a **drag** draws an arrow from that side, dropped on a brick to link it,
or on the empty board to create the copy there; **Ctrl+Arrow** does the click from the keyboard.
New bricks on the same side stack beside each other instead of overlapping.

It stays fluid at 1 000 000 bricks: the handles are four shapes of the overlay for one brick,
written only when the hover changes; a creation is one batch, as a paste is.

## Use cases

1. **A person writes a process:** they draw "Order placed", press Escape, click the right handle:
   "Payment" appears 80 units to the right, linked, its text open; they type, press Escape, click
   its right handle, type "Shipping". Three boxes, two arrows, no tool changed.
2. **A person branches a decision:** on the diamond "In stock?", they click the right handle
   twice: two copies, the second stacked under the first, each with its arrow; they type "Yes"
   and "No" on the arrows afterwards.
3. **A person draws a mind map:** from "Launch", they click the right handle three times and the
   left handle twice: the topics fan out on both sides, centred on "Launch", none overlapping.
4. **A person links to an existing box:** they drag from "Refund"'s bottom handle to "Payment":
   an arrow from Refund's bottom to Payment's nearest anchor, as the A tool draws it.
5. **A person places the next step by hand:** they drag from a handle to an empty spot and
   release: the copy appears there, the arrow ending where they released, its text open.
6. **A person works from the keyboard:** a box selected, Ctrl+→ creates the next one to the
   right and opens its text; Escape, Ctrl+↓ creates one under it.
7. **A person undoes a quick connect:** Ctrl+Z once removes the new box, its arrow and its text.

## Key functionality

1. **The handles.** Four handles, one off the middle of each side of a brick:
   - **Where:** centred 24 CSS px outside the side's middle (on a diamond and an ellipse, outside
     their bounding box's side, facing the anchor at 0.5). The frame is 4 CSS px out and a side
     is grabbed within 4 CSS px of it, so a handle never meets a resize.
   - **Look** (design): a white disc 16 CSS px across, ringed in `#2563EB` as the frame's line,
     a small blue chevron inside it pointing away from the brick. Under the pointer: the disc
     filled `#2563EB`, the chevron white, and the **ghost** of the brick a click would create (its
     outline in the halo's colour `#BFD3FB`, 1.5 CSS px, at the place key functionality 3 finds).
   - **When:** with the Select tool, on the brick hovered (with its halo) and on the brick
     selected alone (with its frame); never on several selected, a frame (`SHAPE_FRAME`), an
     arrow, below the bricks' level (`SQUARES_MIN_SCALE`), during a gesture, with a text open,
     or on a brick whose smaller side is under 24 CSS px on the screen.
   - **Reaching them:** the handles of a hovered brick stay while the pointer is within 40 CSS
     px of the brick's box (so the pointer can travel from the brick to its handle), unless it
     meets another brick first.
   - The pointer over a handle shows the `pointer` cursor; a handle is pressed within 10 CSS px
     of its centre, before the frame's handles, the arrows and the bricks.
   - **The size label** of a brick selected alone moves down to stay clear of the bottom handle:
     its top 44 CSS px under the brick instead of 20 (design, open question 3).
2. **A click** on a handle (a press and a release within the drag threshold, 3 CSS px):
   - creates the **copy**: a brick of the same shape, size and style (fill, border, its colour,
     dash, text colour, text size, alignment, sized by hand or not) with no text, at the place key
     functionality 3 finds;
   - creates an **arrow** from the brick's side (anchored, `at` 0.5) to the copy's opposite side
     (anchored, `at` 0.5), styled as the A tool draws: thin, solid, ink, a head at its end, the
     route last chosen in the inspector on this page (elbow by default);
   - selects the copy alone and opens its text, the tool staying Select.
3. **Where the copy goes (stacking).** On side _s_ of a brick _B_, the copy _C_ has _B_'s size:
   - **First place:** _C_'s near side `GAP` = 80 units beyond _B_'s side _s_, centred on _B_'s
     axis across _s_ (for the right side: same middle height, 80 units to the right).
   - **Free?** A place is free when _C_'s box grown by `STACK_GAP / 2` = 20 units meets no brick
     on the board but frames (a frame under it is not in the way; free texts and notes are).
   - **Stacking:** while the place is taken, the next is tried across _s_, one step of _C_'s size
     across plus `STACK_GAP` = 40 units at a time, alternating: below then above (right and left
     sides), right then left (top and bottom sides): 0, +1, −1, +2, −2, … up to ±6. Repeated
     clicks on one side so fan out around _B_'s axis (use case 3).
   - **Next column:** if those 13 places are all taken, the same search one column further
     (another `GAP` and _C_'s size along _s_), up to 3 columns; failing that, the first place,
     overlapping.
   - Only the bricks the page holds count (live and in the loaded chunks): the search reads at
     most 39 boxes' worth of the chunks around _B_, once per click, never per frame.
4. **A drag** from a handle (past the drag threshold) draws an arrow from that side's middle, as
   the A tool draws from an anchor (the arrow drawn as it will be, `arrows.md` key functionality
   5):
   - **over a brick** within 24 CSS px (not _B_): its halo and anchors shown and the end anchored
     to its nearest anchor, snapped to a side's middle within 8 CSS px, as with the A tool;
     released, the arrow is created and selected alone (no brick created);
   - **over the empty board:** the copy is drawn where it will be, as the Rectangle tool draws
     the brick being drawn: its side facing back to _B_ centred on the pointer. That side is the
     one opposite the drag's main direction from the handle (dragged mostly right: its left
     side). Released, the copy and the arrow to that side's middle are created, as a click's
     (key functionality 2): the copy selected, its text open. No stacking: it goes where it was
     dropped.
   - **over _B_ itself, or back within the drag threshold of the handle:** released, nothing is
     created;
   - **Escape** during the drag: nothing created.
5. **The keyboard.** With the Select tool, a brick selected alone (not a frame) and no text open,
   **Ctrl+Arrow** (⌘+Arrow on a Mac) does a click on the handle of that side: Ctrl+→ the right,
   Ctrl+↓ the bottom. It replaces the 1-unit move Ctrl+Arrow did by chance (the plain arrow keys
   still move by 1, Shift by 10). The flow is: type, Escape (the copy stays selected), Ctrl+→
   again.
6. **A free text** quick-connects as any brick (a mind map of free texts): its copy is a free text
   as wide as an empty one, which grows as it is typed. Left empty when its text closes, it is
   removed **with its arrow**, and the gesture leaves no step.
7. **Undo.** A click, a drag or a Ctrl+Arrow is **one step**, with the text typed until it
   closes: one Ctrl+Z removes the copy, its arrow and its text; Ctrl+Y brings them back. A drag
   to a brick is one step, as the A tool's arrow.
8. **Everything else is as for bricks and arrows made by hand:** saved in one batch (the arrow
   naming the copy by its reference), kept after a reload, seen by a second page within 3 s,
   copied, moved, deleted. A copy created inside a frame's box is in that frame.

## Technical requirements and design

### Data and API

Nothing new: a brick and an arrow created in one batch, as a paste with arrows does. No
migration, no format change, no change to the server or the contracts.

### Front

- **`quick-connect.ts`** (new, pure, unit tested, no PixiJS):
  - `connectHandles(box, view, viewport, out)`: the four handles' centres on the screen, written
    into a kept `Float64Array(8)`; `connectHandleAt(...)`: the side whose handle is within
    `HANDLE_HIT_PX` (10) of a screen point, or -1;
  - `quickPlace(box, side, taken, out)`: key functionality 3, writing the copy's corner into
    `out`; `taken(rect)` says whether a rectangle meets a brick (the editor's `bricksMeeting`
    over the loaded chunks and the live layer, frames left out, with a limit of 1);
  - `droppedPlace(box, handle, pointer, out)`: key functionality 4's place and facing side;
  - `quickConnectChanges(source, side, place, endSide, nextRef, route)`: the batch, a brick
    create and an arrow create naming it by its reference.
- **`selection.ts`:** a new gesture `connect` (its brick, its side, its press), started by a press
  on a handle before `gripAt` and `handleAt`; the hover keeps `connecting` (the brick whose
  handles are shown, and the handle under the pointer) as key functionality 1 says. Its drag moves
  the arrows' store draft through the A tool's `ArrowCreation` (a new `pressFrom(brick, side)`
  that starts from the side's middle), so the drag's arrow is the A tool's arrow.
- **`board-engine.ts`:** the release (and Ctrl+Arrow) turns the gesture into the batch, applied
  between `history.begin()` and the text's close (as a free text's creation and writing are one
  step), then `selection.openNew(ref)`; a drop on a brick creates the arrow as `createArrow` does.
- **`selection-overlay.ts`:** the four handles, the one under the pointer filled, and its ghost,
  with the overlay's existing shapes (a disc is a rounded box; the chevron two segments); the copy
  dropped on the empty board drawn as the brick being drawn already is. The overlay's state key
  gains the brick connecting, its handle and the ghost's place; nothing is written while they do
  not change.

### Performance

- The hover reads the handles of one brick: no search of the board while the pointer moves; the
  ghost's place (at most 39 `bricksMeeting` tests of one box with a limit of 1) is found when the
  handle under the pointer changes, not per frame.
- No allocation per frame: the handles' centres and the places in kept typed arrays.
- A quick connect is a batch of two creations: the same cost as a paste of one brick and one
  arrow.

## Tests and benchmark

- **Unit** (`apps/web/test/board/quick-connect.spec.ts`): handles' centres for each side at 50 %,
  100 % and 250 %, and for an ellipse and a diamond; a handle found within 10 px, none at 11 px,
  none where the frame's side is grabbed; `quickPlace` with an empty board, then with one, two,
  three copies already there (0, +1, −1), on all four sides; a frame under the place not in the
  way; the next column; `droppedPlace`'s facing side for each direction; the batch (the copy's
  fields, the arrow's ends and style).
- **Selection** (`selection.spec.ts`): the handles shown on a hovered brick and kept while the
  pointer travels to them; none on two selected, a frame, a tiny brick, with a text open; a
  click on a handle and a drag start the `connect` gesture, not a resize or a move.
- **End-to-end** (`apps/e2e/tests/board-quick-connect.spec.ts`): a click on the right handle
  creates a copy 80 units to the right and an arrow between their facing middles, the copy's text
  open, then typed; three clicks stack without overlap (0, below, above); a drag to the empty
  board creates the copy with its facing side at the drop; a drag to a brick creates only the
  arrow; Ctrl+→ creates; one Ctrl+Z removes copy, arrow and text, Ctrl+Y brings them back; a
  reload keeps them; a free text's empty copy is removed with its arrow; pixels: the handles'
  discs at 100 %.
- **Bench** (added, not run here: the coordinator runs it on `main`): `quick-connect-hover` on
  the 1 000 000-brick board at 100 %: the pointer swept across bricks and onto their handles for
  the play's length (the halo, the handles and the ghost redrawn at each change), held to the
  selection hover's thresholds (16.7 ms median frame, under 1 % dropped).

## Acceptance criteria

1. **Given** a brick hovered at 100 %, **then** four handles show 24 CSS px off its sides'
   middles, and stay while the pointer moves onto one; under the pointer, a handle is filled and
   the ghost of the copy shows. — _unit, e2e_
2. **Given** a brick selected alone, **when** its right handle is clicked, **then** a copy (same
   shape, size, style, no text) sits 80 units to its right, centred on its middle, an arrow joins
   their facing middles, the copy is selected alone with its text open. — _e2e_
3. **Given** that, **when** the brick's right handle is clicked twice more, **then** the copies
   sit at 0, below and above, 40 units apart, none overlapping. — _unit, e2e_
4. **Given** a handle dragged to the empty board, **then** the copy is created with its facing
   side centred where the pointer was released, linked; **dragged to a brick**, only the arrow is
   created, anchored to that brick. — _e2e_
5. **Given** a brick selected alone, **when** Ctrl+→ is pressed, **then** the same as criterion 2.
   — _e2e_
6. **Given** a quick connect and its text typed, **when** Ctrl+Z is pressed once, **then** the
   copy and the arrow are gone; Ctrl+Y brings them back with the text. — _e2e_
7. **Given** a free text quick-connected and its text left empty, **when** its text closes,
   **then** the copy and the arrow are removed and no step is left. — _unit, e2e_
8. **Given** two bricks selected, a frame, a text open or a zoom below the bricks' level, **then**
   no handle shows. — _unit_
9. **Given** the 1 000 000-brick board, **then** sweeping the pointer over bricks and their
   handles holds the hover's frame thresholds. — _benchmark, run by the coordinator_

## Out of scope

- Quick connect from a frame or an arrow; handles on several bricks selected.
- Tab or Ctrl+Enter from an open text to create the next brick (the flow is Escape, Ctrl+Arrow).
- A menu of shapes on the handle (create another shape than the brick's own).
- Copying the style of the brick's last arrow (the A tool's style is used).
- Moving existing bricks to make room (the copies only look for a free place).
- Routing the arrow around other bricks (the routing session's work).
- Keyboard navigation between linked bricks (Alt+Arrow to the next brick).

## Open questions

All decided on 2026-12-09, as proposed:

1. **Stacking order:** alternating around the brick's axis (0, below, above, …: a fan).
2. **Distances:** `GAP` 80 units along the side, `STACK_GAP` 40 units across, fixed board units
   whatever the brick's size.
3. **The size label** of a brick selected alone moves down: its top 44 CSS px under the brick.
4. **Ctrl+Arrow** (⌘+Arrow) for the keyboard, in place of its 1-unit move.
5. **After a drag to an existing brick:** the arrow selected alone, as the A tool does.

## Validation

- `pnpm check`, `pnpm check:full` in this worktree; the bench scenario added for the coordinator.
- Live, as a user (no `?stats`, the page idle, the console clean): on the diagram gallery and an
  empty board at 63, 100 and 250 %, a process of five boxes by clicks, a decision fanned out, a
  mind map of free texts, drags to the empty board and to bricks, Ctrl+Arrow, undo and redo, a
  reload.

## As built

Built (2026-12-09) as specified: `quick-connect.ts` (the handles' places and reach, the stacking
search, the place of a copy dropped, the batch), the `connect` gesture and the handles' hover in
`selection.ts`, the handles, their ghost and the size label moved down in `selection-overlay.ts`,
the search of the bricks around (`quickPlaceOf`) and the ghost found once per handle in
`board-renderer.ts`, the click, the drag and Ctrl+Arrow in `board-engine.ts`, and
`ArrowCreation.pressFrom` for the drag's arrow. No server, contracts, migration or
`arrow-route.ts` change.

Differences from the design above:

- **The free text's copy** keeps the free text's width and height, rather than an empty free
  text's, until it is typed (it then hugs its text, as any free text does).
- **The drag's arrow over the empty board** ends free at the pointer while dragged; once dropped,
  it is anchored to the copy's facing side. Its last piece may enter the copy differently from the
  drag's (an elbow perpendicular to the side), as no brick exists yet to anchor it to.
- **A drag ends on a brick, never on a frame:** dropped inside a frame's area, it makes the copy
  there (found while looking at the app: the A tool's end anchors to a frame under the pointer,
  which would have linked the frame rather than made a copy).
- **Ctrl+Arrow** works on a brick selected alone whatever its size on the screen (only frames are
  left out); with no brick selected alone it keeps moving the selection by 1 unit, as before.
- **Escape during a drag** is the selection's; the copy dropped is drawn by the overlay as the
  Rectangle tool's brick is.

Measured (2026-12-09): unit 17 new (`quick-connect.spec.ts`), end-to-end 3 new
(`board-quick-connect.spec.ts`), and `board-selection.spec.ts` reads the size label 44 px under
the brick; `pnpm check:full` passes (web unit 453, end-to-end 91). The bench scenario
`quick-connect-hover` (`apps/e2e/bench/board.bench.ts`) is added but not run here: the coordinator
runs the bench on `main`.

Seen in passing, not this feature's: the arrows' snapshot is served as immutable at
`/v1/board/<version>/arrows/<rev>`, and a board file made again (a new worktree's `boards/dev.db`)
starts again at version 1, so a browser that saw another board on the same port shows that
board's stale snapshot (here 81 arrows of 99) until its cache is emptied.
