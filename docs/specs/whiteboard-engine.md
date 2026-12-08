# Whiteboard engine

- **Status:** Approved (Erik Tellier, 2026-12-07)
- **Superseded in part by:** `docs/specs/engine-optimisation.md` (loading by chunks, instancing,
  levels of detail): key functionality 1 (drawing order) and 2, criteria 6, 11, 13 and 14, and
  the levels of detail of Out of scope are replaced there.
- **TODO.md item:** None (first spec of the project).
- **Depends on:** the connection of the API to PostgreSQL (done).

## Objective

A whiteboard must stay fluid when it holds hundreds of thousands of objects, where common
whiteboards slow down after a few thousand. This first version builds and proves the engine
alone: one board of plain squares, stored in PostgreSQL, that a person can explore smoothly at
any zoom in Edge. Editing, other shapes and collaboration come later, on
this engine.

## Use cases

1. **A person explores the board:** they open the app, see the whole board, then move around
   and zoom from the full view down to a single square, without the image ever stuttering.
2. **A developer fills the board:** they replace the board with a given number of squares
   (1 000 to 1 000 000), the same every time for the same seed, to test the engine.
3. **A developer measures the engine:** they run the benchmark, which plays a scripted
   exploration in Edge and says whether the performance targets hold.

## Key functionality

1. **One board, one page.** The app's only page (`/`) shows the board filling the window. A
   square has a position, a size and a colour; squares may overlap, drawn in the order they were
   created.
2. **Opening.** While the board loads, a progress indicator shows the share received. Once
   loaded, the view fits the whole board. _Amended 2026-12-08: never beyond 100 %, so a board
   smaller than the window opens at 100 %, centred on it; the smallest zoom is half that opening
   zoom ("Tout voir" still fills the window)._
3. **Moving.** Dragging with the left or middle mouse button moves the view, the board following
   the pointer exactly. _Replaced by `docs/specs/selection.md` (functionality 8): the middle
   button, or Space and the left one, drag the view; the wheel scrolls it._
4. **Zooming.** The mouse wheel, and a trackpad pinch, zoom toward the pointer: the point under it
   stays under it. _Since `selection.md`: Ctrl and the wheel, or a pinch._ Zoom stops at half the full view (zoomed out) and at 100 screen pixels per
   board unit (zoomed in).
5. **Resizing.** When the window is resized, the board fills it again and the centre of the view
   stays put.
6. **Stats.** With `?stats` in the address, an overlay shows the frame rate, the frame time, the
   squares on screen and on the board, and the view (centre and zoom).
7. **States.** Loading (progress indicator), empty ("Le tableau est vide", with the command that
   fills it), the API unreachable or failing ("Le tableau n'a pas pu être chargé", with a retry
   button), and a browser without WebGL 2 ("Ce navigateur ne peut pas afficher le tableau").

## Technical requirements and design

- **API:** `GET /v1/board/squares` answers `200` with the whole board as
  `application/octet-stream`, compressed (gzip), in the binary format of the contracts; `500` with
  a JSON error when the database fails. The rows are streamed into the body's arrays, never held
  as objects, so 1 000 000 squares stay within a few tens of megabytes of memory. A `board` domain
  (`apps/api/src/board/`): its controller, its operation, its store.
- **Contracts:** a new `packages/contracts` package, as in traitement, with the board's binary
  format and its codec (`board.codec.ts`): a header (magic `SQRS`, version 1, square count as
  uint32), then four little-endian columns of the same length, `x`, `y`, `size` (float32,
  board units) and `color` (uint32, 0xRRGGBB), that is 16 bytes a square. `decode` refuses a
  wrong magic, an unknown version or a length that does not match the count.
- **Database:** a migration runner applied at startup (as traitement's), and its first migration:
  a table `square` (`id` bigint identity, `x`, `y`, `size` real, `color` integer, ordered by `id`),
  one row a square so that editing can later save each change as it comes; this version only
  reads it.
  Filling it: `pnpm seed --count <n> [--seed <s>]` (apps/api) replaces every square in one
  transaction, by batches of 10 000 rows (`INSERT … SELECT unnest(…)`). It spreads them at random
  over a square area sized so the density stays the same whatever `n` is, sizes between 10 and 40
  units, colours from a fixed palette. The same `n` and `s` always give the same board.
- **MCP:** None.
- **Front:** `pixi.js` v8 on its WebGL 2 renderer in both browsers, so they are measured
  alike. The engine lives in `apps/web/src/board/`, its logic apart from PixiJS so it is tested
  without a GPU:
  - `square-store.ts`: the squares as columns (typed arrays), read straight from the decoded body;
  - `camera.ts`: screen to board and back, zoom toward a point, the limits, the fit of the whole
    board, as pure functions;
  - `grid.ts`: a uniform grid of cells (2 048 units) that sorts the squares into cells and gives
    the cells a view rectangle touches;
  - `board-renderer.ts`: the PixiJS side. One white 1×1 texture; per non-empty cell, one
    `ParticleContainer` whose particles are the cell's squares (position, scale, tint), all
    static: nothing is uploaded to the GPU after the first frame. The camera moves only the
    parent container's transform; on each change the cells outside the view are hidden. A frame
    is drawn only when the view changes;
  - `board-page.tsx`: the page and its states; the API reached through one client
    (`src/api/client.ts`).
- **Tests:** Vitest in `packages/contracts`, `apps/api` (unit and integration on PostgreSQL) and
  `apps/web`; Playwright in a new `apps/e2e` for the end-to-end paths and for the benchmark
  (`pnpm bench`), which runs headed in Edge on this machine, the only way to measure the real
  GPU (the end-to-end paths run in Playwright's headless Chromium).
- **Security and privacy:** None: one board, no account, no personal data, local use.
- **Performance:** the targets are the acceptance criteria 11 to 14. A frame is "dropped" when the
  interval between two animation frames exceeds 33 ms.

## Acceptance criteria

1. **Given** a view, **when** the view is zoomed at a screen point, **then** the board point under
   it is the same before and after, to 1e-6. — _unit (web, camera)_
2. **Given** a view at a zoom limit, **when** it is zoomed further, **then** the zoom stays at the
   limit (half the full view; 100 px per unit). — _unit (web, camera)_
3. **Given** a board's bounds and a window size, **when** the view is fitted, **then** every
   square is on screen and the board is centred. — _unit (web, camera)_
4. **Given** squares spread over the grid, **when** the cells of a view rectangle are asked,
   **then** exactly the cells it touches come back, edges included. — _unit (web, grid)_
5. **Given** squares, **when** they are encoded then decoded, **then** the same columns come back;
   **when** the magic, the version or the length is wrong, **then** decoding throws. — _unit
   (contracts)_
6. **Given** a board of 10 000 squares in the database, **when** `GET /v1/board/squares` is called,
   **then** it answers 200 with all of them, in `id` order, values equal to the rows. —
   _integration on PostgreSQL_
7. **Given** an empty board, **when** it is called, **then** it answers 200 with a count of 0. —
   _integration on PostgreSQL_
8. **Given** any board, **when** `seed` runs with a count and a seed, **then** the board holds
   exactly that many squares, sizes within 10–40, and a second run with the same arguments gives
   identical rows. — _integration on PostgreSQL_
9. **Given** the API answering slowly, failing, or an empty board, or a browser without WebGL 2,
   **when** the page opens, **then** it shows respectively the progress indicator, the error with
   its retry (which loads again), the empty state, the WebGL message. — _front (Vitest, API and
   renderer faked)_
10. **Given** a board of 1 000 squares, **when** the page opens with `?stats`, **then** it shows
    1 000 squares on the board, all on screen; **when** the view is dragged by 200 px, **then** its
    centre moves by 200 px worth of board units; **when** the wheel zooms over a point, **then**
    the zoom changes and the point stays under the pointer; **when** the window is resized,
    **then** the centre is unchanged. — _end-to-end (Playwright)_
11. **Given** a board of 100 000 squares, **when** the page opens, **then** the first frame of the
    whole board is drawn within 2 s of the request; with 1 000 000, within 8 s. — _benchmark_
12. **Given** a board of 100 000 squares all on screen (full view), **when** the benchmark plays
    10 s of moves and zooms, **then** in Edge the median frame
    interval is at most 17 ms and at most 1 % of the frames are dropped. — _benchmark_
13. **Given** a board of 1 000 000 squares, **when** the benchmark plays the same 10 s around a
    zoom showing about 10 000 of them, **then** the same thresholds hold in both browsers.
    — _benchmark_
14. **Given** the same board of 1 000 000 squares, **when** the benchmark plays 10 s at the full
    view, **then** it reports the median frame interval and the dropped frames, recorded, without
    a threshold (the worst case, to follow). — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criteria 11 to 13 in Edge on this machine, and writes
  its figures (criteria 11 to 14) to `docs/bench/<date>.md`.
- Live check: `pnpm infra`, `pnpm seed --count 100000`, `pnpm dev`, open
  `http://localhost:4311/?stats`. The whole board is visible, dragging and zooming keep about
  60 fps, and zooming in until one square fills the screen stays sharp.

## Out of scope

- Editing: creating, moving, resizing, colouring or deleting a square; selection; undo. The route
  that saves a batch of changes comes with editing, in its own spec.
- Any other object: shapes, sticky notes, text, drawing, connectors, images.
- Collaboration in real time, several boards, accounts.
- Touch devices and tablets, Safari, the WebGPU renderer.
- Firefox: measuring it needs Playwright's own Firefox, a download declined on 2026-12-07.
- Chrome and Chromium in the benchmark: Chrome is not installed and Playwright's headed Chromium
  does not start on this machine (Windows cannot load its side-by-side assembly); the benchmark
  covers Edge alone, the same Chromium engine (amended with the user's agreement, 2026-12-07).
- Levels of detail and a minimap: at the full view a square smaller than a pixel is drawn as is.

## Open questions

None.
