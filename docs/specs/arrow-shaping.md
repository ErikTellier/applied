# Arrow shaping: a pill on every segment, the route shaped freely

**Status:** built (2026-12-09)

**Depends on:** arrows.md (deliveries (a) and (b))

## Objective

Let the user shape an elbow arrow as they want, as whiteboards such as eraser.io do: a pill on every
segment, the ends' segments included, each pill moving its segment across its axis, new bends
added where needed, and the shape kept as the bricks move. Today only the route's middle segments
(at most three) have a pill, and a route the router chose cannot get a bend it did not have.

## Use cases

- An arrow goes around a group of bricks the router crosses: the user drags its segments out of the
  way, adding the bends it needs.
- Two arrows run on the same line: the user moves one aside.
- A brick moves: the shaped arrow keeps its shape, only its segments at the ends follow the brick.
- The user wants the router's route back: one command resets the shape.

## Key functionality

1. **A pill on every segment** of a selected arrow longer than 2 × the pill (28 CSS px on screen),
   at its middle: the segments at the ends as well as the middle ones. A shorter segment shows none.
2. **Dragging a middle segment's pill** moves the segment across its axis; its neighbours stretch.
   Drawn live as it will be (arrows.md, functionality 5).
3. **Dragging the pill of an end's segment** (the one touching a brick or a free end) cannot move
   the end: the segment splits. The end keeps a stub of 16 units along its side's normal, a new bend
   is made, and the rest of the segment moves with the pointer. Two bends are added, as eraser.io
   does.
4. **Bends merge:** at the drop, two segments in line (collinear, or one shorter than 4 units) are
   merged into one, so the route never keeps useless bends. The pills follow.
5. **A shaped arrow keeps its shape:** its inner bends are stored as board places. When a brick at
   one end moves, only the segments from that end to the first stored bend change: they are routed
   again to reach it at right angles (at most two more bends). The stored bends do not move. Moving
   both ends' bricks (or the arrow with the selection) moves the bends with them, as offsets do
   today.
6. **Back to automatic:** dragging an end to another brick, or the inspector's "Tracé automatique"
   command (in Extrémités' card section, shown only on a shaped arrow), forgets the shape. Undo and
   redo cover every drag and the reset.
7. **Limits:** at most 16 bends stored per arrow. A drag that would make more is refused (the pill
   stops), which no real use reaches.

## Technical requirements and design

### Data and API

- The arrow's `offsets real[3]` becomes `bends real[]`: x, y pairs, the route's inner points from
  start to end; empty means automatic. A migration turns the current offsets into bends by routing
  each arrow once (the API has the router's code through the contracts), or, simpler, drops the
  offsets (they are a day old and the boards are test ones). **To decide: question 1.**
- The snapshot format goes to version 3: per arrow, a count of bends (u8) and the bends (f32 pairs).
  An arrow without bends costs one byte more than today, 100 000 arrows about +100 kB before gzip.
- Change batches carry `bends` instead of `offsets`. The contracts' codecs and `parseArrowFields`
  follow.

### Front

- `arrow-route.ts`: `routeArrow` takes the bends. With none, as today. With bends, the route is the
  start's stub, a connector at right angles to the first bend, the bends, a connector to the end's
  stub. `MIDDLE_SEGMENTS`, `middleSegment` and `applyOffsets` go; `segmentGrip(route, count, k)`
  for any segment, and `dragSegment(route, count, k, place)` returning the new bends (split at an
  end, merged at the drop).
- The arrows' store keeps the bends only for shaped arrows, a `Float32Array` per shaped arrow in a
  map by slot: a column of 16 bends for every slot would cost 12.8 MB at 100 000 arrows that mostly
  have none. The instances are unchanged.
- `selection.ts`: the `'arrow-segment'` gesture works on any segment k, and works from the bends at
  the press. `selection-overlay.ts`: a pill on each segment long enough.
- The inspector's arrow card: "Tracé automatique", only on a shaped arrow.

### Performance

The route of an arrow is still computed only when an end or a bend changes, nothing per frame.
Memory grows only with the shaped arrows.

## Tests and benchmark

- **Unit:** routing through bends from every side; a middle segment dragged; an end segment split
  (stub kept, two bends added); bends merged at the drop; a brick moved keeping the bends; reset.
- **E2E:** select an arrow, drag an end segment's pill and a middle one, reload: the same shape,
  and a second page sees it; move a brick: the bends stay; "Tracé automatique": the router's route.
- **Bench:** the 100 000-arrow scenarios unchanged, within their baselines, a tenth of the seed's
  arrows shaped (two bends).

## Acceptance criteria

1. **Given** a selected elbow arrow, **then** each of its segments longer than 28 CSS px shows a
   pill at its middle, those at the ends included.
2. **When** an end segment's pill is dragged, **then** the end stays on its brick, a stub along the
   side remains, and the segment's middle follows the pointer, drawn live as it will be.
3. **When** the drag makes two segments in line, **then** they are one at the drop.
4. **When** a brick at one end of a shaped arrow moves, **then** the bends stay in place and only the
   segments from that end to the first bend change.
5. **When** "Tracé automatique" is chosen, **then** the router's route comes back; an undo restores
   the shape.
6. The shape is saved, survives a reload, and a second page sees it within 3 s.
7. The bench's 100 000-arrow figures stay within their baselines.

## Out of scope

- Curved arrows and straight diagonal lines.
- Dragging a bend (a corner) itself: only segments are dragged, as in eraser.io.
- Bends snapping to the other arrows or to the grid.

## Open questions

Answered by the user on 2026-12-09:

1. The current offsets are dropped: those arrows take their computed route.
2. When a brick moves under a shaped arrow, the bends stay; only the segments from that end to the
   first bend change.
3. "Tracé automatique" is a button of the inspector's arrow card, shown only on a shaped arrow.

## Validation

Approved by the user on 2026-12-09.

## As built

Differences from the design above:

- **Storage:** the migration drops `offsets` and adds `bends real[]` (pairs, 32 values at most) to
  `public.arrow` and `public.arrow_change`. The snapshot is version 2 (a header of 16 bytes, the
  bends after the arrows' places, then their counts and the flags); version 1 is still read, its
  arrows without bends, so the boards baked before keep opening until their next bake. The
  clipboard document is version 3; version 2's offsets are dropped.
- **The page's store** keeps the bends only for shaped arrows (a map by slot), and the routes of
  more than 8 points apart from the routes' column, so the 100 000 arrows cost what they did.
- **A route through bends** joins the start's stub to the first bend along the stub, and the last
  bend to the end's stub entering along it; a bend not in line with the one before gets one corner.
- **A brick moved past the bends:** the joins from an end to its nearest bend are routed as an
  automatic route is (out of the side, around the brick, the bend a free end), and a bend the
  end has gone past (the route would go out to it and back) is skipped in the drawing, not
  removed from the arrow: moved back, the brick finds the shape it had. Pieces that turn back
  along themselves are folded away.
- **The end segment's split** keeps a stub of 16 units (half the segment when shorter than 32).
- **The pill** shows on a segment 28 CSS px long on the screen or more; a drag starts from the
  route at the press, and the drop tidies it (`tidyRoute`) before storing its bends.
- **Bench:** the seed shapes a tenth of its arrows (two bends, a Z through the middle); the bench
  seeds its arrows' stand again when its snapshot is of an older version.
- **A flaky test fixed:** `board-levels.spec.ts` read the rendering mode as soon as the view's
  scale changed in the stats overlay, while the mode is written at the frame drawn after; it now
  polls the mode (1 failure in 10 before, 10 of 10 after).

Measured (2026-12-09): unit 13 in `arrow-grips.spec.ts` (web), contracts 28; e2e 55,
`board-arrows.spec.ts` 8 of them; `pnpm check:full` passes. `pnpm bench:quick -g arrows`, 100 000
arrows among 1 000 000 bricks, 9 922 of them shaped: opening 612 ms (805 before), every play at a
5.6 ms median frame, around 100 % 0.2 % dropped, heap 17.6 MB (16.5 before), the drag of 1 000
bricks with their arrows at 5.6 ms. Every figure within its baseline.
