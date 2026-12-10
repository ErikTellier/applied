# Images: pictures pasted or dropped on the board

- **Status:** Built (see As built)
- **Depends on:**
  - the brick, its chunks and the live layer (`docs/specs/brick.md`, `docs/specs/live-layer.md`,
    done): an image is a brick of a new shape;
  - copy and paste (`docs/specs/copy-paste.md`, done): the paste learns pictures;
  - the order, groups, rotation and lock (their specs): an image takes part in each.
- **Place in the plan:** the sixth of the seven engine features in the order asked on 2026-12-10.
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "6. Images".

## Objective

Screenshots, mock-ups, photos, logos: a whiteboard holds pictures. This step lets a person paste a
picture from the clipboard or drop picture files on the board. The server keeps each picture once,
in a few sizes; the board shows the size the zoom needs, only for the pictures in view, and their
average colour from far out.

It stays fluid at 1 000 000 bricks with 10 000 pictures: a picture is a brick whose fill is a
texture; the textures are loaded for the view, within a memory budget, and dropped when the view
leaves them.

## Use cases

1. **A person pastes a screenshot:** Ctrl+V after a capture; the picture lands at the view's centre
   at its own size (at most 800 units wide), selected, while it uploads.
2. **A person drops three photos** from the file manager: they land side by side where they are
   dropped.
3. **A person resizes a picture:** a corner keeps its proportions; Shift frees them; "Original
   proportions" in the inspector puts them back.
4. **A person zooms out** on a board of mock-ups: each picture becomes its average colour, as a box
   becomes its fill.

## Key functionality

1. **Adding.** Ctrl+V with a picture on the clipboard (a picture wins over text when both are
   there); files dropped on the board (an outline and "Drop n images" while they are dragged over
   it). PNG, JPEG, WebP, GIF (its first frame) and SVG (drawn into a picture), up to 20 MB each;
   another file is refused with a message ("Only images can be added").
2. **Placing.** At the picture's own size in pixels as board units, at most 800 units wide and
   2 047 on either side, its proportions kept; a paste at the view's centre, a drop at the point,
   several in a row 24 units apart. Placed at once, grey with a progress bar while it uploads, then
   filled. A failed upload says so on the picture, with Retry.
3. **As an object:** moved, resized (proportions kept unless Shift), copied, pasted, duplicated,
   deleted, ordered, grouped, turned, locked, undone; arrows anchor to it. The inspector shows its
   name and size in pixels, Border (None, Thin, Thick, in the colour row), "Original proportions",
   Download (the original file) and the actions.
4. **Drawing:** sharp at every zoom (the size of the picture kept nearest above the size on
   screen), its average colour while its texture loads and below the bricks' level, in the preview
   tiles.
5. **Kept once:** the same picture added twice, on any board of the server, is one stored picture.

## Technical requirements and design

### Data and API

- **`image`** table: `hash` TEXT PRIMARY KEY (SHA-256 of the original bytes), `mime`, `width`,
  `height` (pixels), `average` (0xRRGGBB), `original` BLOB, `name`; **`image_level`**: `hash`,
  `level` (0 = 64, 1 = 256, 2 = 1 024, 3 = 2 048 pixels on the long side, those under the
  original's size), `bytes` BLOB (PNG with transparency, else JPEG at quality 85).
- **`POST /v1/images`**: the file's bytes, its type and name; decoded and checked (`image`
  crate; SVG with `resvg` at 2 048 pixels), its levels made, stored if new; answers `{hash, width,
height, average}`. Its own body limit, 20 MiB. **`GET /v1/images/{hash}/{level}`** and
  `/{hash}/original`, cached forever (the hash is the content).
- **Shape 7, Image**, and **`brick.image`** (the hash, NULL for other shapes) in the brick and
  change tables; the brick rule: an image has a known hash, an empty text, fill 0; a brick never
  becomes or stops being an image. A change naming an unknown hash is refused.
- **The chunk** (format 14): a table of the chunk's distinct hashes and their averages, and a u16
  index into it per brick (0xFFFF for none).
- **Preview tiles:** a picture painted as its average colour.
- **The desktop app:** the same server; its SQLite file holds the pictures.

### Front

- **`images.ts`:** the paste (`ClipboardEvent.clipboardData.files` and `items`), the drop
  (`dragover`, `drop` on the board), the upload with progress (`XMLHttpRequest` or `fetch` with a
  stream), the placement and the bricks' `create` once the hash is known (one history step; the
  brick shown at once from the live layer with a local object URL).
- **`board-images.ts`:** per chunk, the image bricks drawn as textured quads at their depth, after
  the bricks' fills, turned by the brick's angle; a texture cache keyed by hash and level, at most
  256 MB of textures, least recently seen dropped first; decoding with `createImageBitmap` off the
  main thread; at most 6 downloads at once, the nearest to the view's centre first.
- **Inspector:** `images` in `InspectorState`; Download opens `/v1/images/{hash}/original`.
- **Clipboard:** a copied image brick carries its hash (format 6 of the clipboard document); a
  paste in a page of another server that lacks the hash re-uploads nothing and pastes a grey box
  with "Image unavailable" (out of scope to carry the bytes).

### Performance

- No texture work on a frame where no picture enters or leaves the view; uploads and decodes off
  the main thread.
- The bench gains a scenario: 10 000 pictures among 1 000 000 bricks (the seed gains
  `--images <n>`, from a few generated pictures), a pan and a zoom out held to the pan's and
  zoom's thresholds, and the texture memory under its budget.

## Tests and benchmark

- **Unit (contracts):** the chunk's hash table and indexes; earlier formats.
- **Unit (web):** placement (size, proportions, rows), the texture cache's budget and order, the
  level for a zoom.
- **Integration (server):** upload of each type, a refused file, the levels, the same picture
  twice, the body limit, the routes' caching headers, an unknown hash refused.
- **E2E:** a picture pasted (from a generated PNG on the clipboard) and dropped; it shows (pixels),
  is resized with its proportions, saved and read after a reload; Download.
- **Bench:** the scenario above.

## Acceptance criteria

1. A picture pasted or dropped lands, uploads and shows, sharp at every zoom.
2. It acts as any object: moved, resized in proportion, copied, ordered, grouped, turned, locked,
   undone, anchored to.
3. The same picture is stored once; pictures out of view hold no texture beyond the budget.
4. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- Cropping, filters, animated GIFs, video.
- Pictures from a URL (a pasted link stays text).
- Copying a picture out to another application (Copy puts the board's own document).
- Removing stored pictures that no brick uses any more (a later clean-up).

## Open questions

1. **Pictures kept by the server**, content-addressed, rather than inside the board's changes:
   the changes stay small, a picture is uploaded once, and the front loads only the sizes it needs.
2. **SVG drawn into a picture** at upload rather than kept as vector: one path for every picture;
   an SVG then has a largest sharp size (2 048 pixels).
3. **800 units wide at most** on arrival, so a 4K screenshot does not cover the view.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed, to be built one after another in the order above.

## As built

- **The data:** the `image` and `image_level` tables, `brick.image` and `brick_change.image`
  (migration `20261224000000_images.sql`, which rebuilds the brick table so its shape may be 7,
  keeping its rows, ids and indexes). The chunk is format 14: after the angles, the count of the
  chunk's pictures, their hashes (32 bytes each) and averages, then a u16 index per brick; format
  13 reads as no pictures. An image is drawn apart by the bricks' shader (the lettering's "apart"
  bit), as a stroke is.
- **Levels:** made at upload, `min(sides under the long side + 1, 4)` of them, the last the
  picture itself capped at 2 048; a level asked past the last gives the largest. The original
  downloads under its name (`Content-Disposition: attachment; filename*=UTF-8''…`). A route the
  spec did not name, `GET /v1/images/{hash}`, gives the name, size in pixels and average colour
  for the inspector and for a paste.
- **Adding:** a picture is not shown as a live brick before its hash is known (the server refuses
  a brick without one). The grey box with its progress bar is HTML over the canvas, in board units
  (`uploads-layer.ts`), at the picture's final place and size (read in the page by
  `createImageBitmap`, an SVG at 2 048 on its long side); once the upload ends, the brick is
  created (one history step) and the pictures of the paste or drop are selected as they arrive. A
  failed upload says "Upload failed" on the box, the server's words as its tooltip, with Retry and
  Remove. A file over 20 MB is refused in the page ("An image can be 20 MB at most"). A tiny
  picture is grown to 40 units on its short side, the bricks' least.
- **Drop:** the outline counts the pictures among the files dragged ("Drop 1 image"); the others
  are refused with the message on drop.
- **Paste:** a hash the page does not know is asked of the server first; one it lacks lands as a
  grey box saying "Image unavailable". The clipboard document stays format 6: its bricks carry
  their `image`.
- **Drawing:** `board-images.ts` draws the pictures in their average colour in one instanced mesh,
  and each picture with its texture by a mesh of a pool (400 at most, from 12 device pixels on the
  screen), at its depth, turned. Far out (below the squares' zoom) the preview tiles paint them in
  their colour. The texture cache (`image-cache.ts`) starts no download while six run, and forgets
  a picture no longer wanted once one ends. The stats overlay shows the textures held and the
  pictures drawn with theirs.
- **Inspector:** a picture shows its file's name and size in pixels, Border (None, Thin, Thick),
  the colour row once it has a border, the angle, Original proportions (its width kept), and
  Download beside Duplicate. A selection mixing pictures and boxes shows the boxes' card; a fill,
  a shape or a text size set there leaves the pictures as they are.
- **Resize:** a corner keeps a picture's proportions and Shift frees them, the reverse of a box.
  Resizing several selected at once keeps each one's proportions only when Shift is held, as for
  boxes.
- **The seed** takes `--images n`: eight generated pictures, kept as an upload keeps them, shown
  by `n` of the boxes spread over the board, 4:3 at their width. The bench's stand `bench-images`
  (port 4334) holds 10 000 among 1 000 000.

- **The bench's scenario** pans at a zoom where about 3 000 bricks are on screen, some thirty of
  them pictures about 24 pixels wide, so they are drawn with their textures; then it plays the
  zoom out and in over them. The number drawn with their textures is read after the pan, since
  the zoom's play ends farther out, where every picture is painted in its colour. Measured on the
  laptop's 60 Hz screen (`bench:quick`): panning, median 16.7 ms, p95 16.9 ms, 0.6 % dropped;
  zooming, median 16.7 ms, p95 16.9 ms, 0 % dropped, 15 pictures textured, 0.1 MB of textures.
  The baseline was measured at 180 Hz, so it was not compared: it must be taken again on that
  screen (`pnpm bench:baseline`).
