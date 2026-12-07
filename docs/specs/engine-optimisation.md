# Engine optimisation: a million squares, as light and fast as a game

- **Status:** Done (2026-12-07); approved by Erik Tellier, 2026-12-07
- **Amended:** 2026-12-07, during the render: one GPU buffer a chunk, positions from its origin,
  sub-pixel squares by coverage; then preview tiles in a 256-colour palette on the background,
  laid in one atlas, and chunks uploaded within 4 ms a frame rather than one a frame; then, on
  the way to the preview and the squares, the description, the chunks and the atlas kept in the
  API's memory, the atlas decoded by the page's bootstrap, no WebGL 2 probe of the page's own,
  and the shaders compiled on start-up.
- **TODO.md item:** None.
- **Depends on:** the whiteboard engine (`docs/specs/whiteboard-engine.md`, done). Replaces
  `docs/specs/board-tiles.md` (100 000 000 squares, withdrawn on 2026-12-07: a real board will
  hold at most about 10 000 bricks; a million is the stress target). Kept from it: the cells
  migration, the seed by `COPY`, the raster painter and the PNG encoder.

## Objective

The engine draws a million squares at 60 fps once loaded, but opening takes 5.4 s (the API reads
every row, 11.5 MB travel, JavaScript builds four vertices a square), and at the full view 6 % of
the frames are dropped. A million squares is the ceiling; within it, the engine must be as light
and fast as it can be, using what games do: assets baked ahead of time, data streamed by chunks
nearest the camera first, a preview image until the real objects arrive, GPU instancing, levels
of detail, and work kept off the main thread. A real board (about 10 000 bricks) must then open
at once. The bricks will later carry text and images, so the choices must leave room for them.

## Use cases

1. **A person opens the board:** an image of the whole board appears at once; the real squares
   replace it chunk by chunk, those at the centre of the screen first, without the person
   noticing; they move and zoom at 60 fps all along, even while it loads.
2. **A person reopens it:** the browser has kept the board; it shows complete almost at once.
3. **A developer fills the board** with 0 to 1 000 000 squares (`pnpm seed`), which also bakes
   what the page loads.
4. **A developer measures the engine:** `pnpm bench` measures the opening (cold and warm), the
   frames, the memory and the bundle, on 10 000 and 1 000 000 squares.

## Key functionality

1. **Opening.** The page reads the board's description, fits the view and draws the **preview**
   (the board's image, one tile a chunk) at once, then streams the **chunks** of squares, the
   nearest to the centre of the view first. A chunk's tile is hidden when its squares are drawn.
   No progress bar.
2. **Levels of detail.** Zoomed out until a square is a fraction of a pixel (below 1/64 px per
   unit), the board is drawn from the preview tiles even once loaded: the same image, at a
   fraction of the cost. Above, the squares are drawn.
3. **Moving, zooming, resizing, stats, states** stay as today. The stats overlay adds the chunks
   loaded, the draw calls of the frame, and the GPU memory used.
4. **Drawing order.** Squares are drawn chunk after chunk (row by row), in `id` order within a
   chunk; where two squares of different chunks overlap (within 40 units of a chunk's edge), the
   later chunk is on top. The order a person chooses ("bring to front") comes with editing.

## Technical requirements and design

### Baked assets (at the seed)

- **Chunks:** 8 × 8 cells, that is 16 384 units a side (a board of 1 000 000 squares, 60 000
  units a side, has 16; a board of 10 000 has one). A square belongs to the chunk of its origin.
- **Chunk format** (`@applied/contracts`, `board.chunk.ts`, magic `SQC1`): a header (magic,
  version, count, the chunk's `cx`, `cy`), then columns: `cell` (uint8, the square's cell in
  the chunk, 3 bits a side), `x`, `y` (uint16, from the cell's origin, in 1/32 unit: 0 to
  2 047.97), `size` (uint16, in 1/32 unit: up to 2 047.97), `red`, `green`, `blue` (uint8):
  **10 bytes a square** instead of 16. Values are exact to 1/64 unit: at the 100 px per unit
  zoom limit, an edge moves by 1.6 px at most. Columns rather than rows: each one compresses on
  its own.
- **Baking:** the seed (still `COPY`, back to at most 1 000 000 squares) keeps the generated
  squares in memory (16 MB at most), sorts them into chunks, encodes each chunk, compresses it
  with gzip (level 9) and stores it; it paints the chunk's preview tile (a level-3 tile of the
  pyramid: 256 × 256 px for 16 384 units, 1/64 px per unit, from the level-0 tiles reduced three
  times); every tile is laid at its place in one **preview atlas** (a game's sprite sheet: one
  request for the whole preview; 4 096 px a side at most), stored as one PNG, painted on the
  board's background (`BOARD_BACKGROUND`, in the contracts) and reduced to a palette of 256
  colours: one byte a pixel, about four times lighter than RGBA. All in the seed's transaction,
  the `board` row last.
- **Database:** `board_chunk` (`cx`, `cy`, `count`, `bytes` bytea already gzipped); `board_preview`
  keeps the atlas (one row: its top-left chunk, its columns and rows, its PNG). The `square` table stays the source of truth, one row a
  square; its cells and their index serve editing later (re-baking a chunk reads its 64 cells).

### API

- `GET /v1/board`: `{ version, count, bounds, chunks: [{ cx, cy, count }], preview: { cx, cy,
columns, rows } }`, no cache; the chunks' counts tell the page what each will cost, the
  preview where the atlas lies. The API keeps the description it last read, and checks only the
  board's version at each request (one query): it reads the rest again after a seed.
- `GET /v1/board/:version/chunks/:cx/:cy`: the chunk's stored bytes as they are, with
  `Content-Encoding: gzip` (no work per request: the current version's chunks kept in the API's
  memory once read, about 8 MB for a million squares; each request checks the version only).
- `GET /v1/board/:version/preview.png`: the preview atlas, kept in the API's memory as the chunks
  are.
- Chunks and the preview are immutable for a version (`Cache-Control: public, max-age=31536000,
immutable`); an old version answers `404`, and the page reloads the description.
- `GET /v1/board/squares` and its store's `readSquares` are removed.

### Front

- **PixiJS stays**, because the bricks will carry text and images (its MSDF text, sprites and
  texture atlases); what changes is how the mass of squares is drawn.
- **Instanced squares** (`board-squares.ts`): one quad, drawn once per square by the GPU. One GPU
  buffer a chunk (16 bytes a square: `x`, `y` relative to the chunk's origin, `size`, as
  float32, colour as 4 normalised bytes, 16 MB for a million), uploaded once when the chunk
  arrives, and drawn by one instanced `Mesh`: one draw call a visible chunk. Positions relative
  to the chunk keep float32 precise at the largest zoom (a game's floating origin); the mesh's
  transform, worked out in JavaScript's doubles, carries the view. The vertex shader places and
  sizes the quad: no JavaScript a square, ever. A square under one pixel is drawn on one pixel,
  as transparent as the share of it it covers, so the squares keep the look of the tiles when
  the zoom crosses 1/64.
- **A worker** (`chunk.worker.ts`) fetches the chunks (the browser ungzips them), decodes the
  10-byte format into the 16-byte GPU layout, and hands the result over without copying
  (transferable `ArrayBuffer`); the main thread only hands it to the GPU. At most 4
  chunks in flight, nearest to the view's centre first, re-sorted when the view moves.
- **Preview tiles:** the atlas, fetched and decoded (`createImageBitmap`, off the main thread) by
  the bootstrap of `index.html` as soon as the description names its version, while the page's
  JavaScript loads and WebGL starts; one texture with mipmaps (a game's texture filtering, so
  zooming out never shimmers), cut into a sprite a chunk that all draw in one batch.
- **Start-up:** no WebGL 2 probe before the engine (a context costs some 10 ms): the engine
  refuses the WebGL 1 context PixiJS falls back on, and the page says so. Right after PixiJS
  starts, a frame drawn off the screen compiles the sprites' and the squares' shaders, while the
  atlas and the chunks are on their way (a game warming its shaders on loading).
- **Frames:** drawn only when the view or the data change (as today); a chunk arriving is
  uploaded in the next frame, as many as 4 ms of the frame allow (one at least), so loading never
  drops a frame.
- **Garbage:** no allocation per frame in the draw loop (views reused), so the garbage collector
  never pauses a frame.
- The ParticleContainer per cell, `grid.ts`, `square-store.ts` and the whole-board client go.

### Tests and benchmark

- The bench runs on the built front (`vite preview`), headed, in Edge, with the HTTP cache emptied
  for cold runs. Its boards (10 000 and 1 000 000 squares) are seeded once and kept.
- **Performance:** criteria 11 to 16. A frame is dropped when the interval between two animation
  frames exceeds 33 ms.

### What changes in the engine's spec

Its key functionality 1 (drawing order) and 2 (progress indicator), criteria 6, 11, 13 and 14,
and the "levels of detail" line of its Out of scope are replaced here; `whiteboard-engine.md` and
`board-tiles.md` get a line under their status pointing here.

## Acceptance criteria

1. **Given** squares in a chunk, **when** they are encoded then decoded, **then** each value comes
   back within half its step (1/32 unit; the colour exact); **when** the magic, version or length
   is wrong, decoding throws. — _unit (contracts)_
2. **Given** a decoded chunk, **when** it is turned into the GPU layout, **then** each square's
   position from the chunk's origin, size and colour are those encoded, in the chunk's order. — _unit (web)_
3. **Given** a board, **when** it is sorted into chunks, **then** each square is in the chunk of
   its origin, in `id` order, and every chunk's preview tile is the level-0 tiles reduced three
   times, laid at its place in the atlas. — _unit (api)_
4. **Given** a view and loaded chunks, **when** the frame's work is asked, **then** below 1/64 px
   per unit only tiles, above only the visible chunks' squares and the tiles of the visible
   chunks not loaded yet. — _unit (web, levels)_
5. **Given** chunks to load and a view that moves, **when** the queue is updated, **then** at most
   4 are in flight, the visible ones nearest the centre first. — _unit (web, queue)_
6. **Given** a seeded board of 100 000 squares, **when** the description, a chunk and the preview
   are asked, **then** they come back as stored, gzip and immutable for the current version,
   `404` for an old one. — _integration on PostgreSQL_
7. **Given** any board, **when** `seed` runs twice with the same arguments, **then** the squares,
   chunks and preview are identical, the `board` row written last. — _integration on PostgreSQL_
8. **Given** the description, a chunk or the preview failing, an empty board, or no WebGL 2, **when**
   the page opens, **then** the error with retry, the empty state or the WebGL message. — _front
   (Vitest, faked)_
9. **Given** a board of 1 000 squares, the engine's criterion 10 still holds. — _end-to-end_
10. **Given** a board of 100 000 squares, **when** zooming across 1/64 px per unit, **then** the
    pixels around the centre are the same, within a small tolerance, on both sides. — _end-to-end_
11. **Given** 10 000 squares, cache empty, **when** the page opens, **then** every square is drawn
    within 200 ms of the request. — _benchmark_
12. **Given** 1 000 000 squares, cache empty, **when** the page opens, **then** the whole preview
    is drawn within 200 ms and every square within 1 s; cache warm, every square within 500 ms. —
    _benchmark_
13. **Given** 1 000 000 squares, **when** the page opens and the benchmark plays moves and zooms
    from the first frame, **then** while the chunks arrive, the median frame interval is at most
    17 ms and at most 1 % of the frames are dropped. — _benchmark_
14. **Given** 1 000 000 squares loaded, **when** the benchmark plays 10 s at the full view, and
    10 s around a zoom showing about 10 000 squares, **then** in each the same thresholds hold. —
    _benchmark_
15. **Given** 1 000 000 squares loaded, **then** the bytes transferred and the GPU
    memory of the squares (16 MB) are recorded, and the JavaScript heap stays under 64 MB. —
    _benchmark_
16. **Given** the build, **then** the size of the JavaScript the page loads first (gzipped) is
    recorded, as a figure to follow. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criteria 11 to 15 in Edge and writes its figures to `docs/bench/<date>.md`.
- Live check: `pnpm seed --count 1000000`, `pnpm dev`, open `http://localhost:4311/?stats`: the
  board shows at once, sharpens chunk by chunk, and stays fluid while it loads.

## Results

Closed on 2026-12-07 with every criterion met: format, typecheck, lint, the unit, integration
and end-to-end tests and the build pass; `pnpm bench` passes criteria 11 to 15 in Edge, on mains
power (`docs/bench/2026-12-07.md`, the run of 18:02); the live check holds (60 frames a second
at the full view and among the squares).

| Criterion                         | Threshold        | Measured (median of 5)   |
| --------------------------------- | ---------------- | ------------------------ |
| 11. 10 000, cold: every square    | 200 ms           | 151 ms                   |
| 12. 1 000 000, cold: preview      | 200 ms           | 95 ms                    |
| 12. 1 000 000, cold: every square | 1 s              | 281 ms                   |
| 12. 1 000 000, warm: every square | 500 ms           | 192 ms                   |
| 13, 14. Frames                    | 17 ms, 1 % lost  | 16.7 ms, none lost       |
| 15. Memory                        | heap under 64 MB | 4.3 MB heap, 23.6 MB GPU |
| 16. JavaScript loaded first       | recorded         | 159 KB gzipped           |

On battery the same machine is about twice as slow: the preview and the 10 000 squares then
went over 200 ms before the last steps (the description and the assets in memory, the atlas
decoded by the bootstrap). Tried and withdrawn: the worker inlined in the page's script (no
gain measured, and its URLs would have to be absolute).

## Follow-ups

Not needed for the criteria; worth taking up when their cost shows.

- The preview atlas cropped to its useful cells (734 KB for 5 × 5 cells, a row and a column
  nearly empty).
- PixiJS imported by what the board uses only (550 KB of JavaScript, 159 KB gzipped, some
  17 ms to run).
- A faster seed: 13 to 14 s for a million squares, the atlas's colour reduction most of it.
- The benchmark measuring the display's real refresh rate, so the 17 ms threshold does not
  depend on the machine.
- PixiJS's own start-up: its WebGL 1 test context (some 9 ms) and 27 extensions asked (some 16
  ms), on the way to the preview.

## Out of scope

- Text, images and other bricks: their spec will add them as a level of detail (drawn only when
  near enough to read), on PixiJS, over these instanced backgrounds.
- Editing, and so re-baking a chunk and its tile after a change.
- More than 1 000 000 squares, other compressions (Brotli, compressed GPU textures), a service
  worker, rendering in a worker (`OffscreenCanvas`).

## Open questions

None.
