# Selection frame: a square frame with handles at its corners only

- **Status:** Done (approved by Erik Tellier, 2026-12-08: "Oui, comme proposé")
- **Depends on:** `overlay-lines.md` (the overlay's shader and its device-pixel rules),
  `selection.md` (the frame, its handles, the resize)

## Objective

The frame of a selection is a square-cornered rectangle with four handles, at its corners only,
as on eraser.io. Today it is a rounded rectangle, concentric with the brick, with eight handles
(four corners, four sides' middles). The selection's colour (`#2563EB`), the lines' widths and
their sharpness (`overlay-lines.md`) stay.

## Use cases

- A brick selected: a plain rectangle around it, a handle at each corner, nothing on its sides.
- Resizing by a corner, as today.
- Resizing by a side: the side itself is grabbed anywhere between the two corners' handles, the
  pointer showing a two-way arrow (↔ on the left and right, ↕ on the top and bottom).
- Several bricks selected: each one's frame and the common frame, all square.

## Key functionality

1. **Square corners.** The frame (alone or common) has no corner radius, whatever the brick's
   own. It stays 4 CSS px outside the brick, its line 2 device px (1.5 CSS px rounded) on the
   pixel grid, `#2563EB`.
2. **Four handles**, centred on the frame's corners: a white disc, 8 CSS px across, with a
   `#2563EB` border as wide as the frame's line (eraser's look). _Open question 1._
3. **Sides as handles.** Within 4 CSS px of a side's line, between the two corner handles, the
   pointer resizes along that side's axis (the `n`, `e`, `s`, `w` resizes of `selection.md`, which
   only reached the sides' middles until now). The corners win where both are in reach.
4. **The rest is unchanged:** the hover halo (which follows the brick's own corners), the size
   label, the guides, the selection rectangle, the edited text's border.

## Technical requirements and design

- `overlay-geometry.ts`: `frameOutline` drops the concentric radius (radius 0); `handleBoxes`
  returns the four corners only, with a radius of half the side for a disc.
- `selection-overlay.ts`: the four handles written as rounded shapes of full radius; the shader
  already draws a disc from a rounded box.
- `selection.ts`, `handleAt`: the corners tested first (within `HANDLE_REACH_PX` on both axes),
  then each side (within `HANDLE_REACH_PX` of its line, between the corners); the cursors of the
  sides are the ones already used for `n`, `e`, `s`, `w`.
- No per-frame allocation; four handles instead of eight, so fewer instances.

## Tests and benchmark

- **Unit:** the frame's radius is 0; four handle boxes, centred on the corners, round;
  `handleAt` finds `e` anywhere along the right side between the corners, a corner at a corner,
  nothing 5 px off a side.
- **End-to-end:** `board-overlay-lines.spec.ts` adapted: the corner is square (the frame's line
  reaches the corner's diagonal point), no handle at a side's middle; a resize by the middle of
  a side (`board-selection` resize test) and by a point a quarter along it.
- **Bench:** selection, snap and html-texts scenarios hold their baseline.

## Acceptance criteria

1. **Given** a brick selected alone at 63, 100 and 137 %, **then** its frame has square corners,
   its line 2 device px of `#2563EB` on the pixel grid. — _e2e_
2. **Given** the same, **then** there are four round handles, one at each corner, none on the
   sides. — _e2e_
3. **Given** the same, **when** a side is dragged a quarter along it, **then** the brick is
   resized along that side's axis only. — _e2e_
4. **Given** 1 000 000 bricks, **then** the selection scenarios of the bench hold their
   baseline. — _benchmark_

## Out of scope

- The colour, the size label, the hover halo, the guides.
- Rotation handles.

## Open questions

1. **The handles' shape.** Decided: white discs. Recommended: white discs (as eraser); the alternative is the white
   squares of today, at the corners only.
2. **The sides resizable along their whole length.** Decided: yes. Recommended: yes (as eraser, since no handle
   shows where to grab); the alternative is to keep the reach at each side's middle only, which
   nothing would show.

## Validation

- `pnpm check`, `pnpm test:e2e`, `pnpm bench -- -g "selection|snap|html"`.
- Live: a brick selected, resized by its corners and its sides, at 63, 100 and 250 %.

## As built

- As designed. `handleAt` reads the pointer's distance to each of the frame's four lines: both
  of a corner's in reach give the corner, one alone gives that side if the pointer lies between
  the corners. The sides keep the `n`, `e`, `s`, `w` resizes and cursors of `selection.md`.
- The handles are drawn as rounded shapes of the overlay whose radius is half their side: a disc,
  no new kind in the shader.
- `HANDLE_RADIUS_PX` and the frame's concentric radius are gone; `frameOutline` no longer takes
  the brick's radius. The multi-selection's common frame is square too.
- **End-to-end:** `board-overlay-lines.spec.ts` checks the square corner (the top line on the
  same device rows next to the corner as a quarter along), the white disc at the corner and no
  handle at a side's middle; `board-selection.spec.ts` resizes a brick by its right side a
  quarter down, its height and place kept.
- **Bench** (Edge, 1 000 000 bricks, 180 Hz, 2026-12-08), within the baseline: selection hover
  and drag median 5.6 ms, dropped 0.0 % and 0.1 %; snap-guides 5.6 ms, 0.0 %; html-texts drag
  5.6 ms, 0.2 %.
