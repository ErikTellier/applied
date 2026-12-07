# Board tiles: instant opening, 100 million squares

- **Status:** Withdrawn (2026-12-07): replaced by `docs/specs/engine-optimisation.md`; a real
  board holds about 10 000 bricks, a million is the stress target. Kept: the cells migration,
  the seed by `COPY`, the raster painter and the PNG encoder.
- **TODO.md item:** None.
- **Depends on:** the whiteboard engine (`docs/specs/whiteboard-engine.md`, done). This spec
  replaces its loading of the whole board: `GET /v1/board/squares`, the progress indicator, and
  criteria 6, 11, 13 and 14 (see "What changes in the engine").

## Objective

The engine draws a million squares at 60 fps, but opening the page takes 5.4 s for a million,
because the whole board is read, sent and uploaded before the first frame. The board must open
almost at once (within 500 ms) whatever its size, and hold 100 million squares (1.6 GB of
data, more than a browser can load). The page therefore receives only what is on screen, like
a road map: images of the board ("tiles") when zoomed out, the real squares when zoomed in.

## Use cases

1. **A person opens the board:** the whole board appears within half a second, whatever it
   holds, then they move and zoom from the full view down to a single square without the image
   stuttering. Zoomed out, a square smaller than a pixel shows as the colour of its pixel.
2. **A developer fills the board:** they replace it with 1 to 100 000 000 squares; the seed also
   builds the tiles. The same count and seed give the same board and the same tiles.
3. **A developer measures the engine:** the benchmark plays the opening and an exploration across
   every zoom level on a board of 10 000 000 squares (100 000 000 once, to validate the design).

## Key functionality

1. **Two ways of drawing, chosen by the zoom.** At 1/8 screen pixel per board unit or more (a
   square is then 1.25 to 5 px or larger), the real squares are drawn, as today. Below, the board
   is drawn from **raster tiles**: images where each pixel has the colour of the squares under it.
   Switching from one to the other is seamless: at the switch scale a tile and the squares it
   shows look the same.
2. **Opening.** No progress bar: the page asks for the board's description (its size and
   bounds), fits the view, and draws the tiles of the full view. The whole board is drawn within
   500 ms of the request.
3. **Moving and zooming.** As today (drag, wheel, pinch, zoom toward the pointer, the same
   limits). A tile or a cell not yet received is drawn from the coarser tile above it, stretched,
   so the screen never shows a hole; it sharpens when its own data arrives.
4. **Stats** (`?stats`): adds the drawing mode (tiles or squares), the tile level, the tiles and
   cells on screen, those still loading, and the textures and cells held in memory.
5. **States.** Empty, failed (with retry) and no WebGL 2 stay as today; loading becomes a blank
   board until the first tiles arrive (within 500 ms), with no indicator.

## Technical requirements and design

### Geometry

- **Cells** (unchanged size, 2 048 board units): the squares are grouped by the cell holding their
  origin (`floor(x / 2048)`, `floor(y / 2048)`). At the switch scale (1/8), a cell is 256 px.
  With the seed's density (one square per 60 × 60 units), a cell holds about 1 165 squares.
- **Raster tiles**, a pyramid of levels: a tile of level `z` covers `2048 × 2^z` units square at
  256 × 256 px, so its native scale is `1 / (8 × 2^z)` px per unit. Level 0 is drawn from the
  squares of one cell; level `z + 1` from 4 tiles of level `z`, each pixel the mean of 4 (colour
  and transparency). The top level is the first whose tile side covers the board's wider side, so
  the whole board lies on one to four of its tiles, whatever the window (amended at the seed,
  2026-12-07: the zoom-out limit depends on the window); for 100 000 000 squares (a board
  600 000 units wide) that is level 9, about 115 000 tiles in all; for 10 000 000, level 7,
  about 11 500.
- **Level drawn at a scale** `s` below 1/8: the coarsest level whose native scale is still at or
  above `s` (`z = floor(log2(1 / (8 s)))`), so a tile is shrunk at most 2 ×, never enlarged:
  sharp, at most about 90 tiles on a 1280 × 800 screen.
- **Painting level 0:** each square is filled on whole pixels (its edges rounded, at least one
  pixel), in `id` order so overlaps look as they do in squares mode; the empty background stays
  transparent.

### Database

- A migration adds to `square` two integer columns `cell_x`, `cell_y` (generated from `x` and
  `y`, stored), and an index on `(cell_y, cell_x, id)`, so the squares of a cell are one index
  range, in drawing order.
- A table `board` (one row): `version` (bigint, a new value at each seed), `count`, the bounds
  (`min_x`, `min_y`, `max_x`, `max_y`, real, the squares' extents) and `top_level`. The page's
  first request reads this row and never counts 100 million rows.
- A table `board_tile` (`level`, `tx`, `ty` smallint/integer, primary key on the three; `png`
  bytea): only the non-empty tiles. Kept in PostgreSQL rather than on disk so that the board, its
  tiles and its version change in one place, and editing can later redraw a tile in the same
  transaction as its squares.
- Disk: about 11 GB of squares and indexes for 100 000 000 (1.1 GB measured for 10 000 000),
  plus the tiles (to be measured; a figure is recorded by the benchmark).

### Seed

`pnpm seed --count <n> [--seed <s>]`, `n` from 0 to 100 000 000, same generator as today (same
squares for the same `n` and `s`, density unchanged):

1. drops the index, `TRUNCATE`s `square` and `board_tile`, then writes the squares with `COPY …
FROM STDIN` (the `pg-copy-streams` package, a new API dependency: inserting 100 million rows by
   `INSERT` batches would take far too long), streamed in batches, never all held in memory;
2. rebuilds the index;
3. builds the tiles in one pass over the squares in `(cell_y, cell_x, id)` order: each cell paints
   its level-0 tile, which is encoded and stored, and its half-size copy is kept until its parent
   is complete. Working row by row, memory stays at about one row of tiles per level (tens of
   megabytes), whatever the board's size. PNG encoding uses Node's `zlib` with a small encoder
   written in the API (no image library);
4. writes the `board` row with a new `version`.

A failure part-way leaves the board empty (the `board` row is written last); the seed prints its
progress and the time of each step.

### API (`apps/api/src/board/`)

- `GET /v1/board`: `200` with `{ version, count, bounds, topLevel }` (JSON), or `{ count: 0 }`
  when empty; no cache.
- `GET /v1/board/:version/tiles/:level/:tx/:ty.png`: `200` with the tile (`image/png`), `204` when
  the tile is empty, `404` when the version is not the current one (the board was reseeded: the
  page reloads its description).
- `GET /v1/board/:version/cells/:cx/:cy`: `200` with the cell's squares in the existing binary
  format (`SQRS`, gzip as today), `id` order.
- Tiles and cells are immutable for a version: `Cache-Control: public, max-age=31536000,
immutable`, so moving back over a place costs nothing, and reopening the page reuses them.
- `GET /v1/board/squares` is removed.

### Front (`apps/web/src/board/`)

- `levels.ts` (pure): the mode and level for a scale, the tiles and cells a view rectangle
  touches at a level (a cell's squares may overhang it by up to 40 units: the rectangle is
  widened by that margin), the placeholder tile above a missing one.
- `tile-cache.ts` (pure logic, injected loading): what to request, cancel when it leaves the
  screen, and evict. Requests for the current view first, nearest the centre first, at most 6 at a
  time; those left off the screen are aborted. Memory is bounded: at most 256 tile textures
  (64 MB of GPU memory) and 128 cells (about 150 000 squares) kept, the least recently drawn
  evicted.
- `board-renderer.ts`: tiles as sprites in a container per level; cells as today (one static
  `ParticleContainer` each), built when their data arrives. Decoding PNGs uses
  `createImageBitmap`, off the main thread, so receiving tiles does not cost frames.
- `board-page.tsx` and the client: the description first, then the renderer; the progress
  indicator goes.

### Tests and benchmark

- The e2e tests keep a board of 1 000 squares (drawn in squares mode at the full view) and add a
  board of 100 000 (tiles at the full view).
- The benchmark runs on a separate database seeded with 10 000 000 squares, kept between runs and
  reseeded only when its count or seed changes (seeding takes minutes); `pnpm bench:100m` runs the
  same scenarios once on 100 000 000, for validation. Measured on the built front
  (`vite preview`), headed, in Edge.
- **Performance:** the targets are criteria 13 to 16. A frame is "dropped" when the interval
  between two animation frames exceeds 33 ms.

### What changes in the engine

- Its criteria 6 (`GET /v1/board/squares`), 11 (first frame in 2 s / 8 s), 13 and 14 (a million
  squares) are replaced by those below; its use case 2 goes up to 100 000 000; its key
  functionality 2 (progress indicator) is replaced by 2 above. The rest stands.
- `whiteboard-engine.md` gets a line under its status pointing here.

## Acceptance criteria

1. **Given** a scale, **when** the drawing mode and level are asked, **then** squares at 1/8 and
   above, otherwise the coarsest level whose native scale is at or above it, within 0 and the top
   level. — _unit (web, levels)_
2. **Given** a view rectangle and a level, **when** its tiles and cells are asked, **then** exactly
   those it touches come back, cells widened by 40 units. — _unit (web, levels)_
3. **Given** a missing tile, **when** its placeholder is asked, **then** the nearest loaded tile
   above it comes back with the part of it to stretch. — _unit (web, levels)_
4. **Given** requests in flight and a view that moves, **when** the cache is updated, **then** at
   most 6 are in flight, the visible ones nearest the centre first, those off screen aborted, and
   past 256 textures or 128 cells the least recently drawn are evicted. — _unit (web, tile cache)_
5. **Given** squares in a cell, **when** level 0 is painted, **then** each square covers its
   rounded pixels (at least one), later ids over earlier ones, the rest transparent; **when** four
   tiles are reduced, **then** each pixel is the mean of its four. — _unit (api, raster)_
6. **Given** an RGBA image, **when** it is encoded as PNG, **then** a standard decoder gives the
   same pixels back. — _unit (api, PNG)_
7. **Given** a seeded board of 100 000 squares, **when** `GET /v1/board` is called, **then** it
   answers its version, count, bounds and top level; **when** a cell is asked, **then** exactly
   its squares come back in `id` order; **when** a tile is asked, **then** its PNG, `204` if
   empty, `404` for an old version, with the immutable cache header. — _integration on
   PostgreSQL_
8. **Given** a board, **when** `seed` runs twice with the same count and seed, **then** the
   squares and the tiles are identical; the `board` row is written last. — _integration on
   PostgreSQL_
9. **Given** a board of 100 000 squares, **when** the tiles are built, **then** every non-empty
   cell has its level-0 tile, every level up to the top exists, and the top level fits in one to
   four tiles. — _integration on PostgreSQL_
10. **Given** a tile, a cell or the description failing or slow, an empty board, or no WebGL 2,
    **when** the page opens, **then** it shows the error with retry, the empty state or the WebGL
    message, and a missing tile is drawn from its placeholder. — _front (Vitest, API and renderer
    faked)_
11. **Given** a board of 1 000 squares, the engine's criterion 10 still holds (drag, zoom toward
    the pointer, resize). — _end-to-end (Playwright)_
12. **Given** a board of 100 000 squares, **when** the page opens with `?stats`, **then** it draws
    tiles; **when** zoomed in past 1/8, **then** it draws squares, and the pixels around the
    centre are the same, within a small tolerance, just before and just after the switch. —
    _end-to-end (Playwright)_
13. **Given** a board of 10 000 000 squares, **when** the page opens (HTTP cache empty), **then**
    every tile of the full view is drawn within 500 ms of the request. — _benchmark_
14. **Given** the same board, **when** the benchmark plays 10 s of moves and zooms from the full
    view down to squares and back, **then** the median frame interval is at most 17 ms and at
    most 1 % of the frames are dropped. — _benchmark_
15. **Given** the same exploration, **when** the movement stops, **then** every tile and cell of
    the view is drawn at its own level within 500 ms. — _benchmark_
16. **Given** a board of 100 000 000 squares, **when** `pnpm bench:100m` runs, **then** criteria
    13 to 15 hold, and the seed's time and the database's size are recorded. — _benchmark, once_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criteria 13 to 15 in Edge on 10 000 000 squares and writes its figures to
  `docs/bench/<date>.md`; `pnpm bench:100m` passes once and its figures are recorded there.
- Live check: `pnpm seed --count 10000000`, `pnpm dev`, open `http://localhost:4311/?stats`: the
  board appears at once, zooming from the full view down to one square never shows a hole for
  long nor stutters.

## Out of scope

- Editing, and so redrawing the tiles of a change: the seed builds them all; editing's spec will
  redraw the tiles above a changed square.
- A minimap, labels, a level of detail between tiles and squares (squares are drawn as soon as
  they reach 1.25 px).
- Other image formats (WebP, compressed GPU textures), a service worker or offline cache.
- Several boards, collaboration, accounts, other shapes, as in the engine's spec.

## Open questions

None.
