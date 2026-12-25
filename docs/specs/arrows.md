# Arrows and lines: elbow connectors anchored to the bricks

- **Status:** Approved (Erik Tellier, 2026-12-09: "les ancres peuvent etre n'importe ou sur un coté, avec un snap leger quand c'est centré. 2 … fait comme tu pense. 3 Oui"); deliveries (a) and (b) built (2026-12-09)
- **Depends on:** `brick.md`, `live-layer.md`, `selection.md`, `selection-frame.md`,
  `undo-redo.md`, `copy-paste.md`, `inspector.md`, `overlay-lines.md`, `interface-shell.md` (the
  inert Flèche coudée (A) and Ligne (L) buttons)
- **Design:** the canvas "Flèches et lignes coudées" (claude.ai artifact
  `675a4346-010c-454c-b56a-63019e39fce4`): the board with arrows and an arrow selected, and its
  six states.

## Objective

The second kind of object on the board: an **arrow**, an elbow (orthogonal) line from one point
to another, each end either anchored to the middle of a brick's side or free on the board. An
anchored end follows its brick: when the brick moves or is resized, the arrow is routed again.
The **Flèche coudée (A)** and **Ligne (L)** tools draw the same object, the line without a head.
Arrows must not cost the board its fluidity: 100 000 arrows among 1 000 000 bricks keep the
bench's frame figures.

## Use cases

- Link two bricks: with A, press on a brick's side (or anywhere on it), drag to another brick,
  release: an arrow from the nearest anchor of the first to the nearest anchor of the second.
- Draw a free line or arrow: press and release on the empty board, the ends free.
- Move a brick: the arrows anchored to it follow, routed again at every frame of the drag.
- Select an arrow by clicking its line; move one of its ends to another anchor or into the void;
  move one of its middle segments sideways; change its width, its dash, its heads; delete it,
  copy it, undo any of that.
- Select bricks and the arrows between them with a rectangle, move them together, copy and
  paste them (the arrows between the copied bricks anchored to the copies).

## Key functionality

1. **The object.** An arrow has two ends. Each end is either **anchored**, a brick and one of
   its four sides (`n`, `e`, `s`, `w`) and a place along that side (`at`, from 0 at its top or
   left end to 1, its middle 0.5), or **free**, a point on the board. It also has a width (thin 1.5 or thick 3 units, the bricks' border widths), a dash
   (solid or dashed, the bricks' dash), a head at its start and at its end (none or a filled
   triangle), and up to three **segment offsets** set by hand (key functionality 7). Its colour
   is the bricks' border ink, `#3B4250`.
2. **Tools.** A (Flèche coudée) and L (Ligne), keys `a` and `l`, as the tool bar shows them. They
   make the same object: A with a head at its end, L with none. The Ligne icon becomes an elbow
   without a head (the design). After a drawing the tool goes back to Sélection, as Rectangle
   does.
3. **Anchors** (design, state 1). An anchor may be anywhere along a side. With A or L, the brick
   under the pointer shows the middles of its four sides, small white discs ringed in `#2563EB`,
   and the anchor under the pointer: the point of the side nearest the pointer, a filled disc.
   Within 8 CSS px of a side's middle, it snaps to the middle (a light snap). A press on a brick
   starts from that anchor; on the empty board, from a free point.
4. **Drawing** (state 2). While dragging, the arrow is drawn routed from its start to the
   pointer. Within 24 CSS px of a brick (other than the start's), the brick shows the hover halo
   and the end is anchored to the point of its side nearest the pointer, snapped to the side's
   middle within 8 CSS px. Released, the arrow is created: anchored
   where it snapped, free elsewhere. A release within 3 px of the press on a brick makes nothing.
5. **What is drawn is the final arrow.** While an arrow is drawn, an end or a segment dragged, or
   a brick moved, the arrow is drawn exactly as it will be once released: the same route, the
   same mesh, width, dash and heads as a saved arrow, at every frame. Only the selection's blue
   and the anchors are added over it by the overlay. No straight or simplified preview.
6. **Routing.** An arrow is drawn as an orthogonal polyline, computed on the front from its ends
   (never stored): it leaves an anchored end perpendicular to its side for at least 16 units,
   then takes the route with the fewest bends (at most four) that does not cross its own two
   bricks; corners are rounded with a radius of 8 units (less on a short segment). A free end is
   reached straight along the last segment's axis. The route of an arrow depends only on its two
   ends' places and its offsets, so it is computed again only when they change.
7. **Selection** (state 3). A click within 6 CSS px of an arrow's line selects it (arrows are
   hit after bricks' frames' handles, before bricks). Selected: its route in `#2563EB` over it,
   a disc at each end (filled when anchored, white when free, state 4), and a small pill at the
   middle of each middle segment. Dragging an end moves it, with the anchors shown and snapping
   as in 4 and drawn as in 5. Dragging a pill moves its segment across its axis: that offset is stored and kept as
   long as the route has that segment.
8. **Following the bricks** (state 5). When bricks move or resize (drag, arrows keys, inspector,
   undo, another page's change), every arrow anchored to them is routed again, at the frame the
   bricks are drawn. A brick deleted frees the ends anchored to it at their last place.
9. **With the selection.** A rectangle selects the arrows it fully holds, with the bricks. A
   move of a selection moves its free arrows' free ends; its arrows anchored to moved bricks
   follow them. Delete deletes selected arrows. Copy-paste and duplicate copy the selected
   arrows; an end anchored to a copied brick is anchored to its copy, other ends become free.
10. **Inspector** (design, Main). An arrow selected alone (or several, with "mixed" values as
    today): Trait (Fin / Épais, Plein / Pointillé) and Extrémités (Début and Fin: none / head),
    Dupliquer and Supprimer. Bricks and arrows selected together show the bricks' inspector; the
    arrows keep their style.
11. **Undo, saving, other pages.** Every change to an arrow is a step of the history, merged
    with the bricks' changes of the same gesture (a brick moved and its arrows rerouted is one
    step, and rerouting stores nothing). Arrows are saved, kept after a reload and shown on a
    second page within 3 s, as bricks are.
12. **Zoom levels.** Arrows are drawn from `SQUARES_MIN_SCALE` up, as the bricks' geometry is.
    Below it (the baked preview), they are not drawn: the preview paints fills only.

## Technical requirements and design

### Data and API

- **Table `public.arrow`** (new migration): `id` bigint identity (drawing order among arrows),
  for each end `start_brick` / `end_brick` (bigint, nullable, no foreign key: a deleted brick
  frees the end on the front and the next save), `start_side` / `end_side` (smallint 0–3), `start_at` / `end_at` (real 0–1),
  `start_x`, `start_y`, `end_x`, `end_y` (real: a free end's place, an anchored end's last place),
  `width`, `dashed`, `heads` (bit 0 start, bit 1 end), `offsets` (real[3], nullable entries).
- **Log `public.arrow_change`**, as `brick_change`: `seq`, `arrow_id`, `op`, the arrow's columns
  after the change. Arrows are not baked into chunks (an arrow spans any distance, which breaks
  the chunks' overhang bound of 2 047 units): a **snapshot** of all arrows is baked into one
  binary asset, `GET /v1/board/:version/arrows/:rev`, immutable and cached as chunks are, and the
  log since it is served in the board's description (`arrowsRev`, `liveArrows`), as live bricks
  are. The baker rebakes the snapshot with the chunks.
- **Format** (`packages/contracts/src/board.arrow.ts`, magic `"ARW1"`, versioned): columns,
  about 40 bytes an arrow: id deltas, the ends' bricks (u32, 0 for free), sides and flags (u8), places along the sides (u16),
  places (f32), offsets (f32 ×3, NaN for none). 100 000 arrows: about 4 MB, under 2 MB gzipped.
- **Changes** (`board.change.ts`): `ArrowChange` = `{op: 'create', kind: 'arrow', ref, arrow}`,
  `{op: 'update', kind: 'arrow', id, fields}`, `{op: 'delete', kind: 'arrow', id}`, in the same
  batches as the bricks' (one transaction, last saved wins). An end may name a brick by the ref
  of a brick created in the same batch.
- **Seed:** `pnpm seed --count n --arrows m` adds `m` arrows between neighbouring bricks, for the
  bench.

### Front

- `arrows.ts` (pure, unit tested): the arrows as columns (typed arrays, grown by doubling), keyed
  `a#<id>` or by ref; for each brick key the arrows anchored to it (to reroute them); a grid of
  2 048-unit cells listing the arrows whose route crosses each, for the hit test and culling.
- `arrow-route.ts` (pure, unit tested): the routing of key functionality 6, writing the route's
  points into a given `Float32Array`, without allocation.
- `board-arrows.ts`: one instanced mesh of segments for all arrows (a segment, its width, dash
  phase, and the round join; heads as instances of their own kind), in board units like the
  bricks, depth-tested over the bricks (arrows above every brick, under the overlay). Only the
  instances of arrows rerouted are written again; a pan or zoom writes nothing.
- The live arrows (changed since the snapshot) are applied over the snapshot as the live layer
  does for bricks.
- `selection.ts`, `hit-test.ts`, `history.ts`, `clipboard.ts`, `inspector-state.ts`,
  `inspector-edits.ts`, `creation.ts`: the selection's keys may name arrows; a history entry
  holds an arrow's fields or a brick's; the clipboard gains `arrows` (its version becomes 2); the
  inspector's state reads arrows; a new `ArrowCreation` draws them.
- The arrow being drawn or moved is an arrow of the arrows' mesh (key functionality 5), its
  instances written at each frame; the overlay draws only the anchors, the selected arrow's
  route in blue, its end discs and segment pills, with its existing shapes (`overlay-shapes.ts`).

### Performance

- No allocation per frame; routes written into kept arrays; one draw call for all arrows.
- Rerouting at the frame of a drag: 1 000 bricks dragged with 1 000 arrows anchored to them stay
  within the selection drag's baseline.
- 100 000 arrows on 1 000 000 bricks: the pan and zoom scenarios keep their baseline; loading
  them adds at most 300 ms to the board's opening.

## Tests and benchmark

- **Unit:** routing (each pair of sides, bricks overlapping, ends free, offsets kept or
  dropped, never crossing its own bricks, at most four bends); the arrows' columns and anchor
  index; the format's encode and decode; changes parsed; hit test near a line; history,
  clipboard (anchors remapped to copies), inspector state.
- **Integration (API):** arrows saved, listed, logged, snapshot rebaked; a batch creating a brick
  and an arrow anchored to it by ref.
- **End-to-end:** draw an arrow between two bricks with A, a line with L; it follows a dragged
  brick; select it, move an end and a segment, change its heads; undo; reload; a second page
  sees it; copy-paste two bricks and their arrow; pixels: the line's width and the head.
- **Bench:** a 1 000 000-brick board with 100 000 arrows (a new stand): pan, zoom, opening;
  selection drag with arrows anchored to the dragged bricks.

## Acceptance criteria

1. **Given** two bricks, **when** A is pressed on the first and released on the second, **then**
   an elbow arrow joins their nearest anchors, a head at its end, saved. — _e2e_
2. **Given** the same with L, **then** the same line without a head. — _e2e_
3. **Given** an arrow anchored to a brick, **when** the brick is dragged, **then** the arrow is
   routed again at each frame and never crosses its two bricks. — _unit, e2e_
4. **Given** an arrow selected, **when** an end is dragged to the void, **then** that end is free
   (a white disc); **when** a middle segment's pill is dragged, **then** the segment moves and
   keeps its place after a reload. — _e2e_
5. **Given** an arrow, **when** its brick is deleted, **then** the arrow stays, that end free. —
   _unit, e2e_
6. **Given** two bricks and their arrow copied and pasted, **then** the copy's arrow is anchored
   to the copied bricks. — _unit, e2e_
7. **Given** any arrow change, **when** undone and redone, **then** the arrow is as before and
   after, and a second page shows it within 3 s. — _e2e_
8. **Given** 100 000 arrows among 1 000 000 bricks, **then** the pan, zoom and drag scenarios
   hold their baseline and the opening takes at most 300 ms more. — _benchmark_

## Out of scope

- A text on an arrow; arrows to other arrows; curved or straight (non-elbow) arrows; routing around other bricks than its own two.
- Arrows in the baked preview (far zoom); colours other than the ink.
- Arrows in the seed beyond what the bench needs.

## Open questions

All decided (2026-12-09):

1. **Line = an elbow without head**, one object; the Ligne icon redrawn as an elbow.
2. **Anchors anywhere along a side**, snapped to the side's middle within 8 CSS px.
3. **Scale target:** 100 000 arrows on the 1 000 000-brick board; all arrows of a board loaded at
   once (one snapshot).
4. **Arrows over every brick**, under the overlay (left to us; a link stays visible).
5. **Two deliveries:** (a) the object, its storage, saving, undo, drawing, routing, the A and L
   tools, following the bricks, deletion; (b) selection details (segment pills, end moves),
   inspector, copy-paste, the 100 000-arrow bench and seed.

## Validation

- `pnpm check`, `pnpm test:int`, `pnpm test:e2e`, `pnpm bench`.
- Live: draw arrows and lines between bricks at 63, 100 and 250 %, drag the bricks, select and
  edit the arrows, undo, reload, a second window.

## As built

### Delivery (a), 2026-12-09

Built: the object and its snapshot format, its storage, log and bake (API); its saving with the
bricks' batches, an end naming a brick created in the same batch by its reference; the routing;
the arrows' mesh; the A and L tools (keys `a`, `l`), their anchors and the arrow drawn live as it
will be; the arrows following their bricks at the frame of a drag, an undo or another page's
change; a brick deleted freeing its ends; an arrow selected by a click near its line or with a
rectangle, deleted; undo and redo of all of it, a brick deleted and the arrows it freed one step.
Left for delivery (b): segment pills and end moves, the moves of free ends with the selection,
the inspector's arrow section, copy-paste, the seed's `--arrows` and the 100 000-arrow bench.

Differences from the design above:

- **The arrows' store** (`apps/web/src/board/arrows.ts`) holds an object per arrow, its route in
  its own `Float64Array`, not columns; there is no 2 048-unit grid yet: the hit test and the
  rectangle selection read every arrow's route. Both are for delivery (b), measured with its
  100 000 arrows. The instances are typed arrays as designed: each arrow keeps a range of
  instances (its count and two more), written again in place when it is routed again, moved to
  the buffer's end when it grows; the buffer is packed once more than 1 024 instances and half
  of it are unused. The whole buffer is sent when an arrow changed (no partial upload yet).
- **Keys:** a saved arrow is `a#<id>`, one created here `a:<ref>`, kept for the page's life once
  saved (its id known through the store); the history and the selection use those keys.
- **The selection's colour:** an arrow selected is drawn in `#2563EB` by its own mesh (the same
  route, corners and head), not as a line of the overlay over it, which showed the ink at the
  rounded corners; the overlay draws its end discs.
- **A freed end** keeps its place but not its side: the route reaches it straight along its last
  piece, so an arrow whose brick is deleted may lose a bend (its end and head stay where they
  were).
- **A press with A or L** starts from a brick only when it is on the brick (its edges included);
  the end being drawn snaps to a brick within 24 CSS px, as designed.
- **The arrows' shader** is compiled when the page is idle after the opening (all chunks drawn),
  not with the bricks' at the start, so it costs the opening nothing.
- **Description:** an API without arrows (older) is read as a board without any.
- `.prettierignore` leaves out `.claude/worktrees` (the side sessions' checkouts); the e2e
  helpers `zoomTo` and `centreOn` moved to `apps/e2e/support/board-view.ts`.

Measured (2026-12-09): unit 305 (web), 26 (contracts), 64 (API); integration 52 (all pass alone;
under `check:full` three time out, the known contention of `board.store.int-spec.ts`); end-to-end
51, `board-arrows.spec.ts` 4 of them. `pnpm bench:quick`: every scenario within its baseline but
`open-1m-cold` (380 to 406 ms against 260); HEAD without the arrows, measured as a control on the
same machine the same hour, gives 388 ms, and the other openings drift the same way: the machine,
not the arrows. The baseline is left as it is.

### Delivery (b), 2026-12-09

Built: the seed's `--arrows` (`generateArrows`: each arrow between neighbouring bricks, from the
middle of the side facing the other brick; a fifth thick, a tenth dashed) and the 100 000-arrow
bench on its own stand (`BENCH_ARROWS`, ports 4334–4335); the selected arrow's end discs and
segment pills, both dragged; the free ends and the offsets moved with the selection; the
inspector's arrow card; copy, cut, paste and Dupliquer of arrows with their bricks (clipboard
version 2).

Differences from the design above:

- **The arrows' store is columns** (`apps/web/src/board/arrows.ts`): slots in typed arrays grown
  by doubling, a free list, the routes in one `Float64Array`; the anchors by brick id and by
  reference. An arrow is not drawn until the page holds its bricks (live, or in a chunk loaded):
  a chunk's arrival routes only the arrows anchored to its bricks, and the boxes of the baked
  bricks the arrows use are kept by the store (a search of every chunk once per brick, not per
  frame). Only the range of instances written since the last frame is sent (`bufferSubData`).
- **The instances do not depend on the view:** each holds its chunk's cell (`aCell`), its places
  from that chunk's corner, and the shader adds the chunks between it and the mesh's
  (`uOriginCell`): a pan across a chunk's edge writes nothing. Before, it wrote all 100 000
  arrows again (7.5 % of the frames dropped at the full view).
- **No 2 048-unit grid:** at 100 000 arrows, the hit test of a press reads every route in 4 ms and
  a rectangle selection in 0.8 ms (Node), once per gesture, not per frame.
- **Offsets are board places** (a vertical middle segment's x, a horizontal one's y), applied to
  the route's middle segments in order (`applyOffsets`) as long as the route has them. Dragging
  an end drops them; moving both ends with the selection moves them.
- **An end dragged** is dropped as the A tool's end is: anchored to the brick within 24 CSS px
  (not the other end's brick), its anchors shown, or free.
- **Copy-paste and Dupliquer:** an end on a brick copied goes to its copy; every other end
  becomes free where it was, moved with the copies (as the design says; the arrow is never left
  on a brick not copied). Version 1 of the clipboard is still read.
- **The inspector:** the card shows the arrows' sections only when no brick is selected; Début
  and Fin are named before their rows (the design left them to the group's title).
- **An arrow created on a brick only its chunk holds** keeps its anchor: the editor searches the
  chunks when the store does not keep that brick yet (a regression of the columns, caught under
  load by the e2e suite, now a unit test).
- **The arrows' shader is warmed off screen**, into a texture of one pixel: drawn on the screen,
  it cleared the board, and an idle page draws no frame until the view moves. Every e2e test
  opens the page with `?stats`, which draws each frame, so one test opens it without.
- **Tests:** the arrows' e2e wait for the page's arrows (`board:arrows`) and for the bricks to
  be held before drawing between them; the integration tests may take 30 s (test and hook):
  `check:full` runs them beside the e2e workers, where a seed takes several times its 1.5 s.

Measured (2026-12-09): unit 325 (web), 26 (contracts), 68 (API); integration 53; end-to-end 54,
`board-arrows.spec.ts` 7 of them (36 of 36 with `--repeat-each 6`); `pnpm check:full` passes.
`pnpm bench:quick`, the 100 000 arrows among 1 000 000 bricks: opening 805 ms (the squares' mark
and the arrows' together), every play at a 5.6 ms median frame (full view, 10 000 on screen,
around 100 % with p95 11.2 ms and 0.25 % dropped, a drag of 1 000 bricks with their arrows), heap
16.5 MB. Before the columns: 4 995 ms, 328 ms a frame around 100 %, 74 MB. The other scenarios
are within their baselines but `open-1m-cold` (388 ms against 260: the machine's drift measured
at delivery (a)) and `first-js` (241.8 kB gzipped against 226.8 kB, +6.6 %: the arrows' code of
both deliveries, beyond the guard's 5 %).

### The opening made shorter (2026-12-25)

The cold opening of the 100 000 arrows among 1 000 000 bricks had grown past the bench's 1 300 ms.
A profile of the page showed two costs that gave nothing: each end of each arrow wrote the text of
its brick's key to look in a live layer that was empty, and each of the million bricks arriving was
looked up in the map of those with an arrow.

- The live layer is not asked while it holds no brick (`BoardEditor.liveBoxOf`).
- A bit an id (`ArrowStore.anchoredBits`, 128 KB, ids folded over 2^20) is read before the map. A
  bit shared by two ids only costs the lookup.

Measured, 30 cold openings of each build taken in turn: 1 113 ms [1 077 to 1 141], at most 1 221,
against 1 278 [1 211 to 1 344] just before and 1 237 [1 195 to 1 298] on `dev`. The first gain is
only had while nothing changed since the last bake.
