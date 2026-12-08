# The brick: rectangles with a style and a text

- **Status:** Approved (Erik Tellier, 2026-12-07)
- **TODO.md item:** None.
- **Depends on:** the engine optimisation (`docs/specs/engine-optimisation.md`, done), whose
  chunks, preview and instancing it keeps. First step of the V0 (a board close to eraser.io):
  A1, the brick's model; then A2, the live layer, and A3, the selection.

## Objective

The board holds plain squares: a position, a size, a colour. A board of the V0 holds
**bricks**: rectangles that carry a fill, a border and a text, as drawn on the "La brique" board
of the design (`.design/project/Brique.dc.html`). This step replaces the squares by rectangle
bricks, from the database to the screen, without editing yet, and keeps the engine's
performance: a board of 10 000 bricks opens at once, one of a million stays fluid.

## Use cases

1. **A person opens a board:** they see its rectangles, each with its fill, its border and its
   text, centred; zoomed out, the texts give way to the shapes alone, and the board stays fluid.
2. **A developer fills the board** with 0 to 1 000 000 bricks (`pnpm seed`), with varied sizes,
   fills, borders and texts, the same for the same seed.
3. **A developer measures the engine** (`pnpm bench`) on 10 000 and 1 000 000 bricks.

## Key functionality

1. **The brick.** A rectangle with:
   - a **position** (its top-left corner) and a **size** (width, height), in board units; at
     zoom 100 %, one unit is one pixel; at least 40 × 40;
   - a **fill**, one of the palette's 8 colours (white, grey, blue, green, yellow, orange, pink,
     violet; `BRICK_FILLS` in the contracts);
   - a **border**: none, thin (1.5 units) or thick (3 units), solid or dashed, always
     `#3B4250`;
   - **corners** rounded by 8 units;
   - a **text** of 0 to 500 characters, in Inter, `#1D2128`, of size S, M, L or XL (12, 14, 18,
     24 units, line height 20/14 of the size), centred both ways within 12 units of padding,
     wrapped at word boundaries; lines that do not fit are cut, the last one ending in "…". A
     line break starts a line, an empty line kept as a gap (`docs/specs/text-editing.md`).
2. **Drawing order** stays that of the engine (chunk after chunk, `id` order within one); the
   order a person chooses comes with editing.
3. **Levels of detail.** As now, below 1/64 px per unit the preview is drawn, above the bricks'
   shapes (fill, border, corners). **Texts** are drawn only where they can be read: when the
   brick's text is at least 3 px high on the screen (from zoom 25 % for size S), for the visible
   chunks.
4. **Opening, moving, zooming, resizing, stats, states** stay as they are. The stats overlay adds
   the texts drawn.

## Technical requirements and design

### Database

- The `square` table becomes `brick`: `id`, `x`, `y`, `width`, `height` (real, `width` and
  `height` from 40 to 2 047), `fill` (smallint, the index in `BRICK_FILLS`), `border` (smallint:
  0 none, 1 thin, 2 thick), `dashed` (boolean), `text` (text, at most 500 characters),
  `text_size` (smallint: 0 S, 1 M, 2 L, 3 XL); the cells and their index stay. A brick belongs
  to the chunk of its top-left corner, as a square did.
- The migration drops the squares and the baked assets (they were generated): the board reads as
  empty until the next seed.

### Baked assets

- **Chunk format** `BRK1` (`board.chunk.ts`), in columns as now: `x`, `y`, `width`, `height`
  (uint16, 1/32 unit), the texts' offsets (uint32), `cell`, `fill`, `style` (uint8: border 2
  bits, dashed 1 bit, text size 2 bits): **15 bytes a brick**; then the texts, one UTF-8 block.
  Values exact to 1/64 unit, as now. The brick's columns and limits are `board.brick.ts`
  (`@applied/contracts/brick`), which replaces the squares' whole-board format. Since the live
  layer (`docs/specs/live-layer.md`), format version 3 puts the bricks' ids first, as uint32
  deltas: **19 bytes a brick**.
- **Chunks of 16 × 16 cells** (32 768 units a side, format version 2), rather than 8 × 8: the
  bricks being far sparser than the squares, a million fill 64 chunks rather than 225, four
  times fewer requests to open the board (bench, 2026-12-07: 225 chunks opened in 2.1 s cold,
  1.2 s warm). `cell` (uint8) holds the 256 cells. The front decodes them on **4 workers**, each chunk to the
  least busy, 8 in flight (bench: 1.1 s cold on one worker, 0.68 s on four).
- **Preview:** each brick painted as its fill rectangle (borders and texts are below one pixel at
  1/64 px per unit); a chunk's tile is **512 px** a side (`PREVIEW_TILE_PX`, 64 units a pixel, the
  switch to the bricks unchanged), its level-0 tiles reduced to 2 × 2 and joined; the atlas
  holds the chunks the bricks' rectangles meet.
- **Seed:** rectangles of 80 to 240 by 40 to 120 units, a fill, a border and a text size drawn
  at random, a text of 1 to 4 words from a fixed list of 200; the density keeps about one brick
  every 240 × 240 units (a million spread over 240 000 units a side, 64 chunks; the atlas
  4 096 px a side).

### API

Unchanged: the description (its `count` counts bricks), the chunks and the preview, by version.

### Front

- **Instanced shapes** (`board-squares.ts` becomes `board-bricks.ts`): one GPU buffer a chunk,
  **20 bytes a brick** (`x`, `y` from the chunk's origin, `width`, `height` as float32; fill and
  style as 4 bytes), one draw call a visible chunk. The fragment shader draws the rounded
  corners, the border and its dashes from the distance to the rectangle's edge, smoothed over
  one pixel; under one pixel a brick is drawn on one pixel, as transparent as its coverage, as
  now.
- **Texts:** an Inter **signed distance field** font generated in the page from the font file
  (`@fontsource/inter`, served with the front, OFL licence): each character the first time a
  text needs it, drawn at 32 px on a canvas, its distance field computed (Euclidean distance
  transform, 8 px reach, outline at 0.75) and laid on one 1 024 px page, mipmapped; the shader
  draws the outline smoothed over one screen pixel (`fwidth`), so a text stays sharp at any zoom
  and clean down to 3 px. The glyphs drawn by instancing, one quad a glyph, one draw a cell and a size, `#1D2128` in the
  shader. A chunk's texts are laid out (wrapped, cut) and built a **cell** at a time (2 048
  units, some seventy bricks), when the cell first comes into view near enough to read: 4 ms of
  building a frame at most, one cell at least; a built cell holds its texts in four layers, one
  a size, shown by the level of detail, so a zoom changes which layers show, not one text; the
  cells out of view are freed past 64 built. The worker decodes the texts with the shapes; the
  main thread decodes a text when its cell is built.
- **Texts in the drawing order (depth buffer):** each brick writes its rank in the board's
  drawing order (chunk after chunk, `id` order within one) to the depth buffer, the later the
  nearer; the texts, drawn after all the shapes, sit half a rank in front of their brick and are
  depth-tested (LEQUAL), so a text shows where its brick is on top and is hidden, to the pixel,
  where a later brick covers it. The parts of a brick's quad outside its shape write no depth.
  The chunks' meshes are drawn in the board's order. 2²² ranks, four depth steps each.
- No JavaScript a brick and a frame, and no allocation in the draw loop, as now.

### Tests and benchmark

- The engine's tests follow the change of format (squares to bricks); the bench seeds bricks.
- **Performance:** the engine optimisation's criteria 11 to 15 hold on bricks; the bench adds
  10 s around zoom 100 % (texts drawn).

## Acceptance criteria

1. **Given** bricks in a chunk, **when** they are encoded then decoded, **then** each value comes
   back within half its step, fill, style and text exact; a wrong magic, version or length
   throws. — _unit (contracts)_
2. **Given** a decoded chunk, **when** it is turned into the GPU layout, **then** each brick's
   position, size, fill and style are those encoded, in the chunk's order. — _unit (web)_
3. **Given** a text, a size and a brick's width and height, **when** it is laid out, **then** its
   lines wrap at words within the padding, are centred, and the lines that do not fit are cut,
   the last ending in "…"; a line break starts a line (criterion 1 of
   `docs/specs/text-editing.md`). — _unit (web)_
4. **Given** a view, **when** the frame's work is asked, **then** below 1/64 px per unit only
   tiles; above, the visible chunks' shapes, and their texts only where the text is at least
   3 px high. — _unit (web, levels)_
5. **Given** any board, **when** `seed` runs twice with the same arguments, **then** the bricks,
   chunks and preview are identical, each brick within the brick's limits. — _integration on
   PostgreSQL_
6. **Given** the migration on a board of squares, **then** the board reads as empty until the
   next seed. — _integration on PostgreSQL_
7. **Given** a board of 1 000 bricks, **when** the page opens at zoom 100 % on known bricks,
   **then** their fill, border, corners and text are drawn where expected (pixels checked
   around them); where a brick is drawn over another's text, no glyph of that text shows on it.
   — _end-to-end_
8. **Given** 10 000 and 1 000 000 bricks, the engine optimisation's criteria 11 to 15 hold, the
   whole preview of 1 000 000 bricks within **300 ms** rather than 200 ms (its atlas 4 096 px a
   side over 240 000 units, against 1 024 px for the squares: 225 to 256 ms to decode and
   upload over three runs). — _benchmark_
9. **Given** 1 000 000 bricks loaded, **when** the benchmark plays 10 s of moves around zoom
   100 %, **then** the median frame interval is at most 17 ms and at most 1 % of the frames
   are dropped. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criteria 8 and 9 in Edge, on mains power.
- Live check: `pnpm seed --count 10000`, `pnpm dev`, open `http://localhost:4311/?stats`, zoom in
  on a few bricks: they look like the "La brique" board (at rest).

## Out of scope

- Editing of any kind (creating, moving, resizing, styling, typing), the selection and hover
  states, the inspector: A2, A3 and the editing steps.
- Arrows (elbow, anchored to the bricks): their own spec, next.
- Other shapes (ellipse, diamond, note, frame, text alone), border colours, text alignment and
  rich text, the order chosen by a person.

## Open questions

1. ~~**Sharp text at large zoom.**~~ Settled: the font is a distance field generated in the
   page (Front, Texts), sharp at any zoom.
2. ~~**Texts over overlapping bricks.**~~ Settled: the texts are depth-tested against the bricks
   (Front, Texts in the drawing order).
