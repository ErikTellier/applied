# Alignment guides: bricks snapping to their neighbours while dragged

- **Status:** Approved (Erik Tellier, 2026-12-08)
- **TODO.md item:** None.
- **Depends on:**
  - the selection (`docs/specs/selection.md`, done): the move of the selection and the resize
    of a brick by its handles, the overlay that draws the frames;
  - the HTML texts (`docs/specs/html-texts.md`, done), whose `bricksMeeting` finds the bricks of
    the screen.
- **Place in the plan:** third step of the polish, after copy and paste (`copy-paste.md`).

## Objective

Today a brick dragged goes exactly where the pointer puts it. Lining up two bricks, or centring
one under another, takes a zoom and several tries, and the diagram stays a few units off. On
eraser, Excalidraw or tldraw, a brick dragged near a neighbour's edge or centre clicks onto it,
and a thin line shows what it is aligned with: clean diagrams come without effort.

This step adds that to the board: while the selection is moved, or a brick resized, its edges and
centre snap to those of the bricks around it on the screen, and guide lines show each alignment.

## Use cases

1. **A person lines up a row of bricks:** they drag a brick to the right of another; near the
   same top, it snaps to it, and a line along both tops shows it.
2. **A person centres a brick under another:** dragged below it, its centre snaps to the other's
   centre; a vertical line through both centres shows it.
3. **A person moves a group:** several bricks selected snap as one, by the edges and the centre of
   their common frame.
4. **A person resizes a brick to the width of its neighbour:** the side dragged snaps to the
   neighbour's side, a line shows it.
5. **A person wants a free place:** they hold Alt while dragging; nothing snaps, no line shows.

## Key functionality

1. **What snaps:** the moved box (a brick moved, or the common frame of several), by its left
   edge, its centre and its right edge in x, its top, its middle and its bottom in y; each to a
   neighbour's left edge, centre or right edge (top, middle or bottom in y). Any of the three
   lines of the box to any of the three lines of a neighbour: an edge may snap to a centre.
2. **When:** within **6 screen pixels** (`SNAP_PX`) of a neighbour's line, whatever the zoom: the
   reach in board units is `SNAP_PX / scale`. In x and in y apart: the nearest line of each axis
   wins, the box moved by the difference. A box can snap in x, in y, or both.
3. **The neighbours:** the bricks that meet the screen when the gesture starts, the selected ones
   left out, read once (`bricksMeeting`). At most **5 000** (`MAX_SNAP_NEIGHBOURS`): with more on
   the screen (a view zoomed out over a crowded board, where a unit is less than a pixel) the
   gesture snaps to nothing. A brick another page moves during the gesture keeps its place of
   the start, until the next gesture.
4. **The move:** the snap applies to where the pointer would put the box; the pointer moving
   further than the reach frees it. The arrows' moves (1 unit, 10 with Shift) never snap.
5. **The resize:** the sides a handle moves snap to the neighbours' lines (left and right edges
   and centres in x for an east or west side; in y for north or south; both for a corner), the
   opposite sides in place. With Shift on a corner (the ratio kept), nothing snaps.
6. **Alt held** at any moment of the gesture: no snap, no guide; released, snapping again.
7. **The guides:** for each axis snapped, one line, 1 pixel, in a pink red (`GUIDE_COLOR`,
   `#e5484d`), along the snapped line, from the farthest end of the moved box to the farthest
   end of every neighbour on that line (all neighbours aligned on it, not only the nearest),
   with a small cross (5 px) at the end of each brick on it. Drawn by the overlay, over the
   bricks, under the frames and the handles; gone once the gesture ends.
8. **Saved as every move:** snapping only changes the place the gesture gives; a move or a resize
   stays one step of the history, saved and seen by every page as before. Other pages see the
   bricks move, not the guides.

## Technical requirements and design

### Front

- **`snap.ts`** (new), pure, unit tested:
  - `snapLines(bricks)`: the neighbours' lines, sorted, in x and in y, each with the bricks on
    it (left, centre, right; top, middle, bottom);
  - `snapMove(box, lines, reach)`: the offset `{ dx, dy }` snapping a box, and its guides;
  - `snapResize(rect, handle, lines, reach)`: the rectangle with its moved sides snapped, and its
    guides;
  - a line found by binary search in its sorted axis: a frame costs O(log n), whatever the
    neighbours.
- **The selection** (`selection.ts`): the lines read at the gesture's first move (past the drag
  threshold), through `bricksMeeting` over the screen; `moveFrom` and `resizeFrom` take the
  snapped place; `guides` exposed for the overlay, emptied at the release. The pointer input
  gains `alt`.
- **The overlay** (`selection-overlay.ts`): the guides drawn in the `graphics` Graphics, before
  the frames.
- **The controls** (`board-controls.ts`): `altKey` read on the pointer's events; Alt pressed or
  released alone during a gesture moves the gesture again at the last pointer.
- **No change** to the contracts, the API or the editor.

### API and contracts

- None.

## Tests and benchmark

- **Unit (web):**
  - `snapLines`: three lines a brick in each axis, sorted, bricks sharing a line together;
  - `snapMove`: left to left, centre to centre, right to left, x and y apart, the nearest line
    winning, nothing past the reach, the guides' ends and crosses;
  - `snapResize`: an east side to a neighbour's right edge, a corner in both axes, the ratio kept
    giving none;
  - the selection: a drag snapping and its guides, Alt freeing it, a resize snapping, more than
    `MAX_SNAP_NEIGHBOURS` on the screen giving none, the guides gone at the release.
- **End-to-end:**
  - a brick dragged to 4 px off a neighbour's top: saved at the same top, a guide drawn while
    the button is down, none after;
  - the same with Alt held: saved where the pointer put it;
  - a brick resized by its east handle near a neighbour's right edge: saved at that width.
- **Benchmark:** 1 000 selected on 1 000 000, dragged at zoom 100 %, the neighbours on the screen
  read at the start, snapping and guides shown: the frames of the drag.

## Acceptance criteria

1. **Given** bricks, **when** their lines are read, **then** each axis holds the edges and centres
   of every brick, sorted, a line shared by several bricks naming them all. — _unit (web)_
2. **Given** a moved box and neighbours, **when** a line of the box lies within the reach of a
   neighbour's line, **then** the box moves onto the nearest in each axis apart, and the guides
   run from the box to every neighbour on that line; beyond the reach, nothing moves. —
   _unit (web)_
3. **Given** a brick resized by a side or a corner, **when** the moved sides come within the
   reach of a line, **then** they snap to it, the opposite sides in place; with the ratio kept,
   nothing snaps. — _unit (web)_
4. **Given** a drag of the selection, **when** Alt is held, or the screen holds more than 5 000
   bricks, **then** nothing snaps and no guide shows; the guides are gone at the release. —
   _unit (web)_
5. **Given** a brick and a neighbour, **when** the brick is dragged with its top 4 px from the
   neighbour's, **then** a guide is drawn during the drag and the brick is saved at the same top,
   seen by a second page within 3 s; with Alt held, saved where the pointer put it. —
   _end-to-end_
6. **Given** a brick selected alone, **when** its east handle is dragged near a neighbour's right
   edge, **then** its width is saved so the two right edges are the same. — _end-to-end_
7. **Given** 1 000 000 bricks loaded and 1 000 selected, **when** they are dragged at zoom 100 %
   with snapping on, **then** at most 1 % of the frames are dropped, every move drawn at the next
   frame, and the existing criteria hold. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 7 and the existing criteria, in Edge, on mains power, the display
  at 60 Hz.
- Live check: run `pnpm dev`, open `http://localhost:4311/`. Then:
  - line up a row of bricks by their tops, then by their centres;
  - centre a brick under another;
  - move a group of three onto a neighbour's edge;
  - resize a brick to its neighbour's width;
  - drag with Alt held: free.

## Out of scope

- **Equal spacing** (a brick snapping to the gap between two others, with its measure shown):
  Excalidraw's "gap" guides; a later step if wanted.
- **Snapping while drawing** a brick with Rectangle: the click or the drag places it; it may
  follow, using the same `snap.ts`.
- **The grid:** snapping to the dots of the board.
- **A setting** to turn snapping off for good: Alt covers the need; a setting comes with a menu.
- **Bricks off the screen:** only those seen at the gesture's start are neighbours.

## As built

- **`snap.ts`** as designed: `snapLines`, `snapMove`, `snapResize`, `NO_LINES`; `SNAP_PX` 6,
  `MAX_SNAP_NEIGHBOURS` 5 000, `GUIDE_COLOR` `#e5484d`. A guide holds its axis, its place, its
  ends and its marks. Lines closer than 1e-6 unit are one. A tie between two of the box's lines
  keeps the first (left before centre before right). `snapResize` leaves a side where the
  handle put it when snapping would take the brick below `MIN_BRICK_SIDE`, above
  `MAX_BRICK_SIDE` or past the board's extent.
- **The selection:** the lines are read at the first move past the drag threshold, through
  `bricksMeeting`, which gained a `limit`: the reading stops a chunk at a time past
  `MAX_SNAP_NEIGHBOURS + MAX_SELECTED`, so a crowded screen costs no full read. The move
  snaps the common frame of the bricks at the press, then keeps the selection within the
  board's extent. `guides` lives on the gesture and is empty once it ends. `PointerInput`
  gained `alt` and `view`, both optional: without `view`, nothing snaps.
- **The overlay:** the guides have their own Graphics, under the frames' (not in `graphics` as
  designed, which is drawn over the frames): one stroke of 1 pixel, on the middle of a pixel,
  crosses of 5 px.
- **The controls:** `move` gained `alt`; Alt pressed or released during a press moves the
  gesture again at the pointer's last place, its default prevented (the browser's menu).
- **Seen in passing, not changed:** a brick dragged while its creation is being saved stops
  following the pointer once it gets its id (the gesture holds its reference); this predates
  this step.
- **Tests:** `test/board/snap.spec.ts` (criteria 1 to 3), `test/board/selection-snap.spec.ts`
  (criterion 4), Alt in `board-controls.spec.ts`; `apps/e2e/tests/board-snap-guides.spec.ts`
  (criteria 5 and 6, the guide's colour read on the screen); `snap-guides 7` recorded by the
  bench's own scenario: the brick at the centre and 999 beyond the 200 nearest selected, the
  others on the screen left as neighbours.
- **Bench (Edge, 2026-12-08):** 1 000 selected dragged at 100 % on 1 000 000, snapping: median
  16.7 ms, p95 16.8 ms, 2 of 598 frames dropped (0.3 %), every move drawn at the next frame,
  guides shown on 448 frames. The existing drags held (0.2 to 0.3 %); the opening criteria (11,
  12, 13) and `live-layer 11`, timings of the load and of the bake, failed as in the runs before
  this step that day.

## Open questions

1. **The key that frees a drag.** Decided: Alt held (Excalidraw uses Ctrl or Cmd, which the board
   keeps for zooming with the wheel; Shift already keeps a resize's ratio).
2. **The reach.** Decided: 6 screen pixels.
3. **The resize.** Decided: its moved sides snap too in this step; the ratio kept left free.
4. **The guides' colour.** Decided: a pink red (`#e5484d`), distinct from the selection's blue.
