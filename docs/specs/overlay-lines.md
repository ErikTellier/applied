# Sharp work lines: the selection, its handles and the guides drawn clean at every zoom

- **Status:** Done (approved by Erik Tellier, 2026-12-08: "Oui, 2 px")
- **TODO.md item:** None.
- **Depends on:**
  - the selection (`docs/specs/selection.md`, done): the halo, the frames, the handles, the size
    label, the selection rectangle and what they look like;
  - the alignment guides (`docs/specs/snap-guides.md`, done): the guides and their crosses;
  - the bricks' shader (`board-bricks.ts`), whose way of drawing a shape is reused.
- **Place in the plan:** a step of the polish, after the zoom menu (`zoom-menu.md`).

## Objective

The lines drawn over the board to work on it (the selection's frame, its handles, the hover's
halo, the selection rectangle, the alignment guides) do not look clean, and they change with the
zoom. Seen pixel by pixel (Chromium, 1024 × 768, device pixel ratio 1 and 1.5, zoom 63, 100,
137 and 250 %):

1. **Nothing is smoothed.** The renderer runs without antialiasing (`antialias: false`, for the
   bricks' sake, which smooth their own edges in their shader). The overlay is drawn by PixiJS
   `Graphics`, which relies on that antialiasing: its rounded corners are staircases, while the
   brick's corners next to them are smooth.
2. **The corners are polygons.** To keep a drag of 1 000 frames fast, the frames' corners were
   made "a tenth as round" (`selection.md`, As built): a few segments, which show.
3. **The line's width varies.** The frame's line is 1.5 px and falls wherever the brick is: on
   the same frame, a side is 1 pixel and another 2, and that changes as the view moves or zooms.
   The guides' 1 px is set on half a CSS pixel, which is no device pixel at a ratio of 1.5:
   blurred over 2.
4. **The frame does not follow the brick's corners.** The brick's corner is 8 units, so 8 px
   at 100 %, 20 px at 250 %, 5 px at 63 %. The frame's corner is 10 px at 100 % and over, and
   shrinks with the zoom below. The gap between the brick and its frame is wider at the corners
   than along the sides at 250 %, and the frame turns square under 100 %.
5. **The handles are drawn the same way:** their 8 px squares show uneven sides, and are not
   exactly centred on the frame's line at every zoom.

This step draws all of them with a shader, as the bricks are: each edge smoothed over one device
pixel, the lines a whole number of device pixels on the device's pixel grid, the corners
following the brick's. They look the same at every zoom and on every screen.

## Use cases

1. **A person selects a brick at any zoom:** its frame runs at the same distance all around it,
   corners included, its line the same width on its four sides, its corners smooth.
2. **A person zooms with a brick selected:** the frame, the handles and the size label keep
   their look: only their place and size along the brick change.
3. **A person drags or resizes a brick:** the frame and the guides stay sharp while they move.
4. **A person works on a high-density screen** (ratio 1.25, 1.5, 2): the lines are as sharp as
   at 1, as thick in CSS pixels.

## Key functionality

1. **What is drawn**, as today (`selection.md`, `snap-guides.md`, `interface-shell.md`): the
   hover's halo, each selected brick's frame, the common frame of several, the eight handles
   and the size label of a brick selected alone, the selection rectangle, the open text's
   border, the brick being drawn with the Rectangle tool, and the alignment guides with their
   crosses. The colours, the distances and the sizes in CSS pixels are kept.
2. **Smoothed edges.** Every edge is smoothed over one device pixel, from its distance to the
   shape, as the bricks' edges are: corners round and smooth at any size.
3. **Whole device pixels.**
   - A line of L CSS pixels is drawn `max(1, round(L × ratio))` device pixels wide. For the frame,
     L = 1.5: 2 device pixels at a ratio of 1, 1.25 and 1.5, and 3 at 2. For the guides and the
     selection rectangle, L = 1: 1, 1, 2 and 2.
   - Its straight edges lie on the device's pixel grid, so a straight line is fully coloured,
     never spread over two half-coloured pixels.
   - Its width does not change with the zoom, nor with where the brick is.
4. **The frame follows the brick.** Its corner radius is the brick's on the screen (8 units ×
   the zoom, at most half its smaller side) plus the frame's distance (4 px and half its line).
   The gap between the brick and its frame is the same all around, at every zoom. The halo (3 px)
   and the open text's border follow the same corners. The common frame of several bricks takes
   a brick's corners at the zoom.
5. **The handles.** 8 × 8 px squares (on whole device pixels), white, with the frame's line as
   their border, their corners rounded by 2 px, centred exactly on the frame's line at its corners
   and the middles of its sides, drawn over it. They are left out under the bricks' level, as
   today.
6. **The guides.** A line along the shared edge or centre, from end to end of the bricks on it,
   on the device's pixel grid; a 5 px cross at each brick's end, its two strokes smoothed.
7. **Moving.** A pan or a drag moves every shape at once; the edges are put on the pixel grid
   where they are drawn, so they stay sharp at every frame of the move.
8. **The size label** stays a text drawn by PixiJS, placed on whole device pixels.

## Technical requirements and design

- **Front only.** No API, no contract changes.
- `overlay-shapes.ts`: one instanced `Mesh` for the overlay, one quad per shape, as the bricks'
  are: each instance a rectangle in CSS pixels, a corner radius, a line width in device pixels,
  a line colour and a fill colour (with their alpha), and a kind (a rounded rectangle, or a
  segment for the guides and their crosses). The fragment shader draws the shape from its
  distance to the edge, smoothed over one device pixel; the vertex shader puts its edges on the
  device's pixel grid, from the ratio given as a uniform.
- The instances are written into one `Float32Array`, kept and grown by doubling, and uploaded
  only when they change. A drag or a pan that moves every frame by the same offset sets an
  offset uniform, as `framesMoved` moves the frames' `Graphics` today: nothing is rewritten.
- `overlay-geometry.ts`, pure and unit tested: the shapes of a selection on the screen (the
  frame's rectangle and radius, the handles' squares, the halo, the guides' segments), the line
  widths for a ratio, the snapping to the pixel grid.
- `selection-overlay.ts` writes the shapes and keeps the size label; its `Graphics` go.
- **Performance:** no allocation per frame; one or two draw calls for the whole overlay, whatever
  the selection; 1 000 frames are 1 000 instances (about 48 KB) written again only when the
  selection, the bricks or the zoom change. The bench's selection, drag and snap scenarios should
  hold their baseline or do better, since PixiJS no longer lays strokes out into triangles.

## Tests and benchmark

- **Unit (Vitest):** `overlay-geometry.ts`: the line widths at ratios 1, 1.25, 1.5 and 2; the
  frame's radius at zoom 0.5, 1 and 2.5 (concentric with the brick); the handles centred on the
  frame's line; the edges on the pixel grid; the guides' segments and crosses.
- **End-to-end** (`board-overlay-lines.spec.ts`), on the screen's pixels, at ratios 1 and 1.5 and
  zoom 63, 100 and 137 %:
  - a brick selected alone: along each side of its frame, the line is exactly the expected
    number of device pixels of `#2563EB`, with the board's colour on either side;
  - the gap between the brick and its frame on its diagonal, at a corner, is the gap along a
    side, within a device pixel;
  - a handle's square has the same border on its four sides;
  - a guide shown during a drag is one full line of `#E5484D`, its width the expected one.
- **Bench:** `selection-hover`, `selection-drag`, `snap-drag`, `html-drag` and `text-typing`
  hold their baseline.

## Acceptance criteria

1. **Given** a brick selected alone, at zoom 63, 100 and 137 % and a ratio of 1 and 1.5, **when**
   its frame is drawn, **then** each side's line is 2 device pixels of `#2563EB` (the widths of
   functionality 3), on the pixel grid. — _e2e_
2. **Given** the same, **then** the gap between the brick and its frame at a corner equals the gap
   along a side, within a device pixel. — _e2e_
3. **Given** the same, **then** each handle is a white square whose border is the frame's line
   width on its four sides, centred on the frame's line. — _e2e_
4. **Given** a brick dragged near a neighbour's edge, **when** a guide is shown, **then** it is a
   full line of `#E5484D`, 1 device pixel wide at a ratio of 1. — _e2e_
5. **Given** 1 000 000 bricks, **when** the selection, drag and snap scenarios of the bench run,
   **then** they hold their baseline. — _benchmark_

## Validation

- `pnpm check`, `pnpm test:e2e`, `pnpm bench -- -g "selection|snap|html|text"`.
- Live: `pnpm dev`, a brick selected at 25, 63, 100, 137, 250 and 800 %, dragged, resized, a
  group selected; Edge at the screen's own ratio and at 150 % (Ctrl and +).

## Out of scope

- The look itself (colours, distances, sizes in CSS pixels, the handles' shape): unchanged.
- Many frames overlapping when a large selection is seen from far away.
- The bricks' own borders and texts, which are already drawn by their shader.

## Open questions

1. **The frame's width at a ratio of 1.** Decided: 2 device pixels (rounded to the nearest), the
   closest to the design's 1.5 px; 1 (rounded down, as Figma) was the alternative.
2. **Your screen's ratio.** The bench machine's display runs at 180 Hz; if its ratio is 1.25 or
   1.5 (Windows' scale at 125 % or 150 %), that is the one to look at first. Recommended: test
   both, as the end-to-end tests above do.

## As built

- **Snapping in the geometry, not the vertex shader.** `overlay-geometry.ts` gives every shape
  in device pixels, already on the grid (`snappedBox`), or exact where it must follow a brick
  (`exactBox` for the edited text's border and the brick being drawn, the halo). The vertex
  shader only divides by `uRatio`. The rules stay unit tested without a GPU.
- **No offset uniform for drags.** A drag writes the frames' instances again each frame instead
  of moving them by a uniform: 1 000 frames are 16 floats each, written into the kept
  `Float32Array`, without allocation. The bench holds its baseline with it, so the uniform was
  not worth a second path. `framesMoved` and its unit test are gone.
- **The size label's back is a shader shape** (a rounded rectangle), its text placed on the
  device grid; the label's `Container` and `Graphics` are gone.
- **Three meshes, not one**, sharing one program: guides, then frames, then handles and
  labels, so the handles are always above the frames whatever the order they are written in.
- **End-to-end:** the tests bring the page to 100 % through the zoom menu's field and a drag of
  the view, because a wheel turned with Ctrl does not zoom a page emulated at a ratio of 1.5.
  The diagonal of a corner is checked at the line's distance (blue) and in the gap (the board).
- **Bench** (Edge, 1 000 000 bricks, display at 180 Hz, 2026-12-08), all within the baseline:
  selection hover and drag median 5.6 ms, dropped 0.0 % and 0.1 %; snap-guides 5.6 ms, 0.0 %;
  text-typing 5.6 ms, 0.0 %; html-texts drag 5.6 ms, 0.1 % (draw 1.1 ms a frame,
  0.8 ms in the runs before this change); inspector, undo-redo, copy-paste 5.6 ms, 0.0 %.
