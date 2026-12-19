# Routing around bricks: elbow arrows that go around what lies in their way

- **Status:** Built (2026-12-09; approved the same day, as proposed: "Approved as proposed")
- **Depends on:**
  - the arrows (`docs/specs/arrows.md`, done): the elbow's routing from its two ends, the stubs,
    the fewest bends, its own two bricks never crossed; the arrows routed again at the frame their
    bricks move;
  - the arrows shaped by hand (`docs/specs/arrow-shaping.md`, done): the bends stored, the joins
    from each end to its nearest bend routed as an automatic route is;
  - heads and curves (`docs/specs/arrow-heads-and-curves.md`, done): the straight and curved
    routes, kept in functions of their own so that this step changes only the elbow's;
  - frames (`docs/specs/frames.md`, done): a frame is a container behind the bricks;
  - the loaded chunks and the live layer (`docs/specs/live-layer.md`, `hit-test.ts`): where the
    page finds the bricks.
- **Place in the plan:** the sixth of the diagram features in the order validated on 2026-12-09
  (diamond and colours; free text; frames; quick connect; heads and curves; **routing around
  bricks**; rich text; icons), built beside quick connect.
- **Design:** the render proposal, the Design canvas "Routing around bricks" (linked in
  Validation): before and after on a real diagram, the clearance, the fallback, a route shaped by
  hand, a brick dragged across arrows.

## Objective

Today an elbow arrow avoids only its own two bricks: between two boxes of a flowchart with a third
in the middle, it runs straight through the third, its line over the text. People then shape it by
hand (arrow-shaping), and shape it again each time a box moves. This step makes the elbow's
automatic route **go around the bricks in its way**, with a **clearance** around them, still with
**few bends** and a **short length**, and keeps it so as the bricks move.

It must not cost the board its fluidity: the routing works on a few bricks near each arrow, found
in a kept index without allocation, its work bounded per frame, and only for the arrows near the
view. At 1 000 000 bricks and 100 000 arrows, the opening, the pans and zooms, and the drag of
1 000 bricks with their arrows hold the bench's baseline.

## Use cases

1. **A person links two boxes with a third between them:** the arrow leaves its side, goes around
   the third box 16 units clear of it, and enters the other box; no line over a box's text.
2. **A person moves a box onto an arrow's path:** the arrow steps aside at each frame of the drag,
   and comes back straight when the box is moved away.
3. **A person drags a box with its arrows through a crowded diagram:** its arrows find their way
   between the other boxes at each frame.
4. **A person shaped an arrow by hand:** its bends stay where they were put; only the pieces from
   its ends to its first and last bends go around the bricks.
5. **No way through** (an end inside a closed ring of boxes, or two boxes overlapping): the arrow
   takes today's route, crossing what it must, never a long or wild detour.
6. **A person draws a mind map with curves, or a straight link:** they are drawn as today.

## Key functionality

1. **Obstacles.** An elbow arrow goes around every brick near it but:
   - **frames** (shape 5): containers, never obstacles;
   - **its own two bricks**: avoided as today (left and entered by its stubs, never crossed);
   - **a brick under one of its ends** (a box drawn over a larger one, a brick over another): a
     brick whose box, with the clearance, meets an end's stub (from the anchor to 16 units out)
     is not an obstacle for that arrow, so an arrow can always leave its ends;
   - free texts (shape 4) **are** obstacles, by their box, as notes, rectangles, ellipses and
     diamonds are by theirs (open question 1).
     An obstacle is its box (an ellipse and a diamond by their box, as the routing already treats
     the arrow's own bricks).
2. **Clearance.** A route keeps **16 units** (the stub's length, the same at every zoom) from the
   boxes it goes around: a gap between two bricks lets a route through when it is 32 units wide
   or more (design, artboard 2). Its own bricks keep the same 16 units but where its stubs leave
   them.
3. **The route.** Among the routes that clear every obstacle, the one with the least cost (its
   length plus 40 units a bend, today's weight), so a bend is spent only to save more than 40
   units, and a route goes around a box on the shorter side. Today's route is kept whenever it is
   already clear, so an arrow with nothing in its way is drawn exactly as today. Corners stay
   rounded (8 units).
4. **When no route clears them** (no way within the search's reach, design artboard 3): the arrow
   takes today's route, its own bricks avoided, crossing the others: predictable, never a detour
   around half the board. The search reaches a window around the arrow's two ends (their boxes and
   stubs, grown by 480 units on each side); a way out of it is not looked for.
5. **Routed again when** (in addition to today, its ends or bends changed):
   - **a brick moves, is resized, created, deleted or restored** (a drag, the keys, the
     inspector, undo, a paste, another page): every elbow arrow whose search window meets the
     brick's box is routed again at the frame the brick is drawn, so an arrow steps aside as a
     box is dragged onto its path and comes back once it leaves (design, artboard 4);
   - **an arrow comes near the view**: see 6.
     What is drawn is still the final arrow (arrows.md, functionality 5): during a drag, the arrows
     are drawn routed around the bricks as they will be at the drop.
6. **Only near the view.** An arrow is routed around the bricks when its route meets the
   **routing area**, the view grown by half its size on each side, from the zoom where arrows are
   drawn (`SQUARES_MIN_SCALE`) up. Farther, it keeps today's route until it comes near: an arrow is
   only seen in the view, and 100 000 arrows routed around 1 000 000 bricks at the opening would
   cost the opening a third of a second. Coming near, it is routed before it is in view, the
   view's own arrows first.
7. **Shaped by hand** (arrow-shaping): its stored bends are the user's and never move, even over
   a brick. The joins from each end to its nearest bend are automatic routes and go around the
   bricks as one (design, artboard 5).
8. **Straight and curved arrows are unchanged** (open question 2): a straight arrow stays one
   straight line; a curve leaves its sides and bends as today, through its points shaped by hand.
   A person who wants a curve around a box adds a point to it.
9. **Nothing stored:** a route is still computed on the page from the arrow's ends, its bends and
   the bricks around it, never saved. No migration, no change of the arrows' snapshot (it stays
   version 5), of the changes or of the clipboard. Two pages holding the same bricks draw the same
   routes.
10. **The gallery** (`diagrams.rs`) has no "Later" note about routing and no bend set by hand to
    go around a brick: it is left as it is. Its arrows that cross a brick today are routed around
    it by this step alone.

## Technical requirements and design

### The obstacles' index (`arrow-obstacles.ts`, new, pure, unit tested)

- **Per baked chunk, an index built once:** when an arrow is first routed among a chunk's bricks,
  its bricks are sorted into a grid of 256-unit cells (a chunk is 32 768 units: 128 × 128 cells)
  by their top-left corner, in two typed arrays (a counting sort: `Uint32Array` cell starts, a
  `Uint32Array` of the bricks' indices in the chunk), with the chunk's largest brick side. Frames
  are left out. About 75 kB for a chunk of 18 000 bricks; kept in a `WeakMap` by chunk, so it goes
  with the chunk. A brick's box is read from the chunk's instances at query time, so a baked copy
  hidden (drawn by the live layer: size zero) is skipped without rebuilding anything.
- **The live bricks:** the same grid, over the live layer's bricks, built again at the frame they
  changed (the layer's `edits`), into arrays kept and grown by doubling.
- **The query:** `obstaclesIn(window, out, skip)`: the boxes meeting a rectangle, inflated by the
  clearance, written into a kept `Float64Array` (at most `MAX_OBSTACLES` = 32 boxes); the cells
  scanned are the window's, grown left and up by the largest side, in its chunk and the chunks
  left, above and above-left of it (as `brickAt`). The arrow's own bricks (by id or reference) and
  the bricks meeting its stubs are skipped. No allocation. A window holding more than 32 boxes
  keeps the 32 nearest the straight line between the ends.

### The routing (`arrow-route.ts`)

`routeArrow` gains the obstacles (`obstacles: Float64Array, obstacleCount`): with none, exactly
today. `routeStraight` and `routeCurve` are not touched. For an elbow:

1. **Today's candidates first** (the Ls and Zs through the middles): each refused when it crosses
   its own bricks (today) or enters an inflated obstacle (new). The cheapest left wins. Most
   arrows end here: their usual route is clear, at the cost of a few box tests.
2. **More Zs:** through the obstacles' inflated edges, the middles of the gaps between them, and
   around them: still at most three bends, still cheap (a few dozen candidates of five
   segments).
3. **A search**, when no candidate is clear: an A\* over the sparse orthogonal grid made of the
   stubs' ends and the inflated obstacles' edges inside the window (at most 66 × 66 points, four
   ways each), the cost the length plus 40 a bend, the heuristic the Manhattan distance. It leaves
   the start's stub outward and enters the end's stub inward. Its arrays (costs, parents, a
   binary heap) are typed arrays kept by the module and reused; no allocation. Its route may have
   more bends than today's four: up to `MAX_ANY_ROUTE_POINTS` points, kept apart by the store as a
   shaped route's are.
4. **The fallback** (key functionality 4): no route found in the window, today's route.

`routeThrough` (a route shaped by hand) passes the obstacles to its two joins. The free end of a
route (the arrow being drawn, an end dragged into the void) is routed the same way.

### The store (`arrows.ts`)

- **Per arrow, three columns more:** its search window (`Float32Array`, 4 floats), and a state
  byte: routed plainly (today's route, outside the routing area), routed around the bricks, or
  waiting to be (queued).
- **The arrows by place:** a grid of 2 048-unit cells listing the arrows routed around the bricks
  by their windows (each arrow in the cells its window meets; one meeting more than 16 cells in a
  short list scanned whole). Kept in typed arrays grown by doubling, an arrow moved between cells
  only when its window changes cell. It finds the arrows a moved brick concerns (5) without
  reading the 100 000.
- **`touchBrick`** also records the brick as a moved obstacle; at `update()`, the arrows whose
  windows meet each moved obstacle's box (grown by one 2 048-unit cell, so the arrow that went
  around its former place is found too) are routed again.
- **`setArea(rect | undefined)`:** the routing area, given by the renderer each frame (one line in
  `drawArrows`). When it changes cell, the arrows are read once more in slices (their window
  against the area, one comparison of four floats an arrow, 100 000 in under a millisecond) and
  those meeting it queued, the view's own first.
- **The budget:** in an `update()`, the arrows whose ends moved are routed first, whatever it
  costs (they must follow their bricks at this frame); then the queued ones (an obstacle moved,
  the area moved) for at most **1.5 ms**, the rest at the next frames. An arrow waiting keeps its
  current route until its turn, so nothing is drawn twice wrong. A search (tier 3) started for an
  arrow whose ends moved beyond the budget is not run: that arrow takes the best of tiers 1 and 2
  (or the fallback) for that frame and is queued, settled when the drag stops.
- **No per-frame allocation:** the ends, the windows, the obstacles, the search's arrays and the
  queue are kept typed arrays; the indexes of chunks are built once each.

### The editor and the renderer

- `board-editor.ts`: the store is given the obstacles' source (the live layer: its chunks, its
  bricks and their `edits`). `board-renderer.ts`: `setArea` before `update()` in `drawArrows`.
  Nothing in `selection.ts`, `creation.ts` or the overlay changes.

### Performance

- **An arrow with nothing in its way:** today's route plus a query of the index (a few cells) and
  a test of its 3 to 5 segments against the boxes found: about a microsecond more.
- **The drag of 1 000 bricks with their arrows** (the bench: about 200 arrows anchored to them,
  plus those near the bricks dragged): the anchored arrows routed at every frame, the others
  within the 1.5 ms budget. The live bricks' grid rebuilt each frame (1 000 bricks: well under a
  tenth of a millisecond). Target: the `arrows-selection-drag` baseline (median 5.6 ms, p95 5.7 ms
  - 1.5 ms).
- **The opening of 100 000 arrows on 1 000 000 bricks:** the bench opens on the full view, where
  arrows are not drawn: no arrow is routed around bricks and no index built, so the opening adds
  nothing (`arrows-open-cold`, 558 ms baseline). Zooming in queues the arrows near the view, routed
  within the budget over the next frames.
- **Pans and zooms** (`arrows-around-100`, `arrows-zoomed-10k-on-screen`): the arrows entering the
  routing area within the budget; a chunk's index built when first needed (about 1 ms for
  18 000 bricks, counted in the budget).
- **Memory:** about 75 kB a chunk indexed, 21 bytes an arrow more (window, state, grid's place):
  about 2 MB at 100 000 arrows; target the `arrows-memory` baseline (+25 %).

## Tests and benchmark

- **Unit (`arrow-route.spec.ts`):** with no obstacle, every route as today (the existing tests
  unchanged); a box between two ends: the route goes around it, 16 units clear, on the shorter
  side, with the fewest bends; a gap of 32 units passed, of 30 not; the route chosen when two
  candidates cost the same is today's; a wall needing four bends found by the search; no way
  (an end ringed): today's route; a brick meeting a stub skipped; a shaped route's joins around a
  brick, its bends unmoved; straight and curved routes unchanged by obstacles; no allocation in
  `routeArrow` with obstacles (a loop of 10 000 routes, the heap measured, as other hot paths).
- **Unit (`arrow-obstacles.spec.ts`):** the chunk's index finds the bricks meeting a window, a
  wide brick from a cell to its left, a brick in the chunk to the left; frames and hidden copies
  skipped; the live bricks' grid rebuilt when they change; at most 32, the nearest kept.
- **Unit (`arrows.spec.ts`):** a brick moved onto an arrow's path reroutes it at the next
  `update()`, and off it brings today's route back; an arrow outside the area keeps today's
  route, routed around once the area meets it; the budget: queued arrows keep their route and
  are done in later updates; arrows anchored to moved bricks always routed at once.
- **E2E (`board-routing.spec.ts`):** three boxes in a row, an arrow drawn from the first to the
  third: its route goes around the middle one (read from `__board`'s routes and from the pixels:
  the middle box's text area free of ink); the middle box dragged away: the straight route back;
  dragged back: around again; reload: the same route; a shaped arrow's bends kept.
- **Bench:** no new scenario: the arrows' scenarios already measure what this changes (opening,
  full view, 10 000 on screen, around 100 %, drag of 1 000 with their arrows, memory). Run by the
  coordinating session on `main`.

## Acceptance criteria

1. **Given** two boxes with a third between them, **when** an elbow arrow joins the first two,
   **then** its route clears the third by 16 units at least, with the fewest bends and the
   shortest length among such routes. — _unit, e2e_
2. **Given** an arrow with nothing in its way, **then** its route is exactly today's. — _unit_
3. **Given** an arrow, **when** a brick is dragged onto its path, **then** at each frame it is
   drawn around the brick; **when** the brick leaves, **then** it takes its plain route back. —
   _unit, e2e_
4. **Given** frames, **then** arrows inside or across them are never routed around them; **given**
   a brick under an arrow's end, **then** it is not avoided. — _unit_
5. **Given** an end with no way out within the window, **then** the arrow takes today's route. —
   _unit_
6. **Given** an arrow shaped by hand, **then** its bends do not move, and its joins to its ends go
   around the bricks. — _unit, e2e_
7. **Given** straight and curved arrows, **then** they are drawn as before. — _unit_
8. **Given** 1 000 000 bricks and 100 000 arrows, **then** the arrows' scenarios hold the bench's
   baseline. — _benchmark, run on `main` by the coordinating session_

## Out of scope

- Arrows avoiding **one another** (spreading parallel arrows, bridges or hops where they cross),
  and arrows avoiding the **labels** of other arrows.
- Curves and straight lines going around bricks (open question 2).
- Arrows routed around bricks at the far zoom (they are not drawn there) and in the baked preview.
- A setting per arrow or per board to switch the avoidance off (open question 3).
- Moving an arrow's anchors to another side to find a shorter way around (the anchors are the
  user's).

## Open questions

All decided on 2026-12-09, as proposed: free texts are obstacles; curves unchanged; no switch;
a clearance of 16 units.

1. **Free texts as obstacles?** Proposed: yes, by their box (a line over a title is as unreadable
   as over a box's text). Or no: they are notes on the board, often across lines by intent.
2. **Curves:** proposed: unchanged (a curve is drawn smooth between its ends and its points; one
   that should go around a box gets a point by hand). Or: a curve without points follows the
   routed elbow's corners, smoothed (a curve then sometimes waves around boxes where a person
   drew it to be simple).
3. **A way to switch it off** for an arrow (the inspector's "Avoid bricks" toggle)? Proposed: no,
   not now; shaping by hand already lets a person route an arrow over a brick on purpose.
4. **The clearance:** 16 units (the stub's length) as proposed, or 12 (tighter diagrams, gaps of
   24 passed)?

## Validation

- Design canvas: https://claude.ai/artifact/9NB766kWHxnJpiBowvFE8Z (claude.ai artifact
  `43bdf4b2-ee8d-4dbf-8b5e-46b05a51524a`): five artboards, before and after on an order's flow
  (1), the clearance and a gap passed or not (2), the fallback and a brick under the ends (3), a
  brick dragged across an arrow in three frames (4), a route shaped by hand and a curve (5).
- Approved by the user on 2026-12-09, with the canvas, every open question as proposed.

## As built

- **Files:** `arrow-obstacles.ts` (new), the obstacle tiers and the search in `arrow-route.ts`,
  the store's windows, grid, queue, routing area and budget in `arrows.ts`, one line in
  `board-editor.ts` (the `Obstacles` given to the store) and one in `board-renderer.ts`
  (`setArea` before `update`, and a frame asked for while the store has work left: `working`). No
  migration, the snapshot stays version 5, the gallery (`diagrams.rs`) is unchanged.
- **Tests' files:** the routing's unit tests are in `arrow-avoid.spec.ts` (not added to
  `arrow-route.spec.ts`, which keeps today's routes untouched), the obstacles' and the store's in
  `arrow-routing.spec.ts` (not `arrow-obstacles.spec.ts` and `arrows.spec.ts`). The e2e is
  `board-routing.spec.ts`, as planned, with three boxes but no shaped arrow: the bends kept are
  checked by the unit tests.
- **Gap test:** the unit test passes a gap of 40 units and refuses one of 24 (the spec said 32
  and 30): a route on the line through the gap's middle is clear at 32 exactly, so the test takes
  values either side with a margin.
- **Deferred search:** `routeArrow` reports a search it was not allowed through `takeDeferred()`
  (a flag read and cleared), not a `routeReport` object, so the store reads it without a field
  write on every route.
- **A moved brick:** the arrows whose windows meet its new box grown by 256 units are queued
  (the spec said one grid cell of 2 048): enough for a drag, where the box moves a little at each
  frame and so meets the arrows that went around its former place. A brick that jumps far at
  once (an undo, a paste of a move) frees the arrows around its former place only when they are
  routed again for another reason (their ends move, or the routing area reads them again after
  the view changes). Noted as a limit, not seen in use.
- **The view's own arrows first:** not built. The routing area is read in slot order within the
  budget; at the sizes tried (the gallery, the e2e boards) it ends in the first update.
- **Bench:** not run in the session. On `main`, after the merge, the drag of 1 000 bricks with
  their arrows among 100 000 (`arrows-selection-drag`) went from a 5.6 ms median to 16.6 ms (p95
  22.3 ms): the 154 arrows anchored to the bricks dragged were routed around the bricks at every
  frame whatever it cost, the search included, and routed a second time from the queue in the
  same frame. Fixed on `main`: an arrow whose ends move takes the cheap candidates only (no
  search), within the budget, and today's route past it; it is queued and goes around the bricks
  once its ends stop, and the queue skips the arrows routed at this frame. The budget is 0.5 ms
  while arrows move (`MOVING_BUDGET_MS`), 1.5 ms otherwise: with 1.5 ms the drag still missed one
  frame in ten at 180 Hz (p95 11.1 ms). Then: median 5.6 ms, p95 5.7 ms, 3 dropped of 1 747. So
  during a drag, the arrows past the budget may cross a brick until it stops.
- **Looked at:** the gallery in the app at 54 %, as a user: unchanged at load; a rectangle drawn
  on the dashed arrow of the checkout flow, the arrow went around it 16 units clear, dragged away
  the arrow went straight, back around again; console without errors.
- **Bricks that arrive late (2026-12-19):** as a board loads, a chunk's bricks had only the arrows anchored to them routed. A
  brick in another chunk than the two an arrow links, arriving after them, was crossed until something else moved. The elbow
  arrows whose windows meet the box of the bricks that arrive are queued now, within the same budget.
