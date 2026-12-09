# Ellipse: a brick drawn as an ellipse

- **Status:** Built on 2026-12-09 (see "As built")
- **Depends on:**
  - the brick (`docs/specs/brick.md`, done): its columns, its chunk format, its GPU drawing, its
    text;
  - the interface shell (`docs/specs/interface-shell.md`, done): the tool bar, where Ellipse (O)
    waits, disabled;
  - the selection, the inspector, copy and paste, undo and redo (done): they handle bricks, and an
    ellipse is one;
  - the arrows (`docs/specs/arrows.md`, done): their anchors on a brick's sides.
- **Place in the plan:** the second shape, after the rectangle. It opens the way to the others
  (diamond, note) through the same field.

## Objective

A board only has rectangles. The tool bar shows Ellipse (O), but it is disabled. This step makes
the ellipse a brick like the others: drawn with O, filled, bordered and labelled as a rectangle
is, selected, moved, resized, copied, undone and joined by arrows. It stays fluid at 1 000 000
bricks, some of them ellipses.

An ellipse is a brick with a **shape**. It is not a new kind of object. Everything that handles
bricks handles it, and only what depends on the outline changes: the drawing, the hit test, the
text's box, the hover halo and the arrows' anchors.

## Use cases

1. **A person draws an ellipse:** they press O (or the button), then drag on the board; the
   ellipse follows the pointer and is created at the release. A click alone makes one of the
   default size.
2. **A person labels it:** a double click opens its text, centred inside the ellipse.
3. **A person styles it:** the inspector sets its fill, border and text size, as for a
   rectangle. Its head says "Ellipse".
4. **A person joins it:** an elbow arrow starts or ends on the ellipse, touching its outline.
5. **A person works with many:** they select, move, resize, copy, paste, delete and undo
   ellipses and rectangles together.

## Key functionality

1. **The shape.** A brick has a shape: rectangle (0, every brick so far) or ellipse (1). The
   ellipse is the one inscribed in the brick's box: its centre is the box's centre, and its radii
   are half the width and half the height. The box stays what the board works with: the place, the
   size (40 to 2 047 units a side), the chunks, the selection frame, the snap guides and the
   marquee.
2. **The tool.** Ellipse (O), key `o`, is enabled. It works as Rectangle does (`creation.ts`):
   - a drag beyond 3 px draws the box from the press to the pointer, in any direction;
   - a click makes an ellipse of **160 × 100 units** centred on the point;
   - the shape is shown while dragging as it will be, then created at the release;
   - it is white, with a thin solid border and an empty text of size M;
   - after a drawing, the tool goes back to Select.
3. **Drawn as it is.** On the GPU, an ellipse is drawn by the same instanced quads as a rectangle,
   its outline found by a signed distance to the ellipse, sharp at every zoom:
   - its fill and border come from the same palette and widths;
   - a dashed border has dashes of the rectangle's length and gap along the perimeter, evenly
     spaced (the perimeter by Ramanujan's approximation);
   - no rounded corners.

   The preview tiles (the far zoom, baked by the server) paint ellipses as ellipses. Where a level
   draws a brick as a box of a few pixels, an ellipse is drawn as its box too, as no outline is
   visible there.

4. **Its text.** The text is laid out, centred, in the rectangle inscribed in the ellipse
   (width / √2 × height / √2), with the rectangle's padding. The same box is used for the text drawn
   by the GPU, the text in HTML, and the field open while editing. A text too long is cut with "…"
   as a rectangle's is.
5. **Hit test.** A press, a hover and a double click find an ellipse only inside its outline (its
   border's width included). In the box's corners, outside the ellipse, they find what lies
   beneath. The marquee still selects by the box, as for rectangles.
6. **Hover and selection.** The hover halo follows the ellipse's outline. The selection frame and
   its handles stay on the box, as in other tools. Resizing an ellipse resizes its box.
7. **Arrows.** An anchor stays a side (`n`, `e`, `s`, `w`) and a place along it (`at`, 0 to 1).
   On an ellipse, it is the point of the outline found from the side:
   - for `n`, the point at `x = left + at × width` on the upper half of the ellipse; `e`, `s` and
     `w` likewise;
   - the middles of the sides (at 0.5) are the ellipse's top, right, bottom and left points;
   - the arrow leaves it perpendicular to the side, as from a rectangle;
   - while drawing an arrow, the anchors shown, the snap to the middles and the end's search
     follow those points.

   The routing still avoids the bricks' boxes. Nothing stored changes for arrows.

8. **The inspector.**
   - **Head:** the kind reads "Ellipse" for ellipses, "Rectangle" for rectangles, and "Shapes"
     when both are selected.
   - **Sections:** the same as for a rectangle: Fill, Border, Text.
9. **Everything else, unchanged.** These handle the shape as one more field, with no new code
   path: copy and paste (in one page and between pages), duplicate, delete, undo and redo, the
   live layer seen by other pages, and the saving.

## Technical requirements and design

### Data and API

- **Database:** a migration adds `shape INTEGER NOT NULL DEFAULT 0 CHECK (shape IN (0, 1))` to
  the brick table. Every brick so far is a rectangle.
- **Changes:** `create` and `update` take an optional `shape` field (0 or 1). Both sides check it
  (`packages/contracts/src/board.change.ts` and `crates/applied-contracts`), with shared fixtures
  added for it.
- **Chunks:** the shape takes bits 5 and 6 of the `style` byte, which are free (border bits 0–1,
  dashed bit 2, text size bits 3–4). Two bits leave room for two more shapes. A brick stays 19
  bytes, and an instance on the GPU stays 20 bytes. `CHUNK_VERSION` goes from 3 to 4: the bits now
  mean something, and the stored chunks are baked again.
- **Seed:** one brick in five is an ellipse, so the dev board and the bench boards have them. The
  bench boards are seeded again by themselves, because their chunk version changes.
- **Preview raster** (`crates/applied-server/src/raster.rs`): an ellipse is painted with its fill
  and border clipped to its outline.

### Front

- `Bricks` gains a `shape` column (`Uint8Array`), read from the style byte and written by the
  editor and the clipboard.
- The brick shader branches on the shape bits it already receives: one distance function for
  each shape, with no new attribute.
- `hit-test.ts`, the text layout, `html-texts.ts`, the text editor's box, the hover halo, and the
  arrows' anchor points (`arrow-route.ts`, `arrow-creation.ts`) take the shape into account.
- The tool bar's Ellipse button becomes a tool (`'ellipse'`), its creation sharing
  `creation.ts` with Rectangle.

### Performance

- No per-frame allocation, and no new GPU attribute or buffer.
- The shader's branch is uniform for a brick's fragments, and cheap next to the existing rounded
  rectangle.
- The bench's scenarios at 1 000 000 bricks, now 20 % ellipses, must stay within the spec
  thresholds and the baseline (16.7 ms median, under about 1 % dropped).

## Tests and benchmark

- **Unit:**
  - the style bits, both languages, with fixtures;
  - the ellipse's hit test (centre, edge, corner of the box);
  - its text box;
  - its anchor points for each side and place;
  - the inspector's head (Ellipse, Shapes).
- **Server:** a change creating and updating an ellipse; a chunk and a preview baked with ellipses.
- **E2E (`board-ellipse.spec.ts`):**
  - an ellipse drawn with O, kept after a reload, and seen by a second page;
  - its pixels: filled inside, the board's colour in the box's corner;
  - a click in that corner selecting what lies beneath;
  - its text edited and drawn inside;
  - an arrow anchored to its top point, kept as the ellipse moves;
  - copy and paste, and undo.
- **Bench:** the existing scenarios, on boards with 20 % ellipses.

## Acceptance criteria

1. O draws an ellipse by a drag or a click, as R draws a rectangle, and the tool goes back to
   Select.
2. The ellipse is drawn sharp at every zoom, with every fill, both border widths and a dashed
   border, and as an ellipse in the preview tiles.
3. A press in the box's corner, outside the ellipse, does not select it.
4. Its text is laid out inside the ellipse, by the GPU, in HTML and while editing.
5. An arrow anchors to its outline, at the middles of its sides and anywhere along them, and
   follows it when it moves.
6. Copy, paste, duplicate, delete, undo and redo, and the other pages, keep its shape.
7. The inspector names it "Ellipse", and "Shapes" for a mix.
8. `pnpm check:full` passes, and the bench passes against its baseline at 1 000 000 bricks.

## Out of scope

- Shift to draw a circle (or a square with Rectangle): later, for both tools at once.
- Turning a rectangle into an ellipse and back after it is drawn (a Shape choice in the
  inspector). The field allows it; see the open questions.
- Other shapes (diamond, note, frame), and arrows that leave an ellipse along its normal rather
  than perpendicular to a side.
- A marquee that selects by the outline rather than the box.

## Open questions

1. **The default size of a click:** 160 × 100 units is proposed. The rectangle's 176 × 72 makes a
   flat ellipse, whose inscribed text box holds a single short line.
2. **A Shape choice in the inspector** (Rectangle | Ellipse) to change a drawn brick: it costs
   little, since `update` already takes the field. Should it be in this step?
3. **The seed's share of ellipses:** one in five is proposed, so the bench measures them without
   changing the board's look much.

## Validation

Approved by the user on 2026-12-09, with the proposals of the open questions: a click makes 160 ×
100 units, the Shape choice in the inspector stays out of scope, one brick in five of the seed is
an ellipse.

## As built

Built as specified: the `shape` field (0 rectangle, 1 ellipse) in the contracts, the change
checks, the SQLite columns (migration `20261212000000_brick_shape.sql`), the chunks, the preview,
the GPU drawing, the hit test, the text, the halo, the arrows' anchors, the inspector, the O tool
and the seed (one brick in five). The differences and choices made on the way:

- **Chunks of version 3 still read.** The style byte carries the shape in bits 5–6 and the chunk
  version is 4; both decoders also accept version 3, read as rectangles, so a board baked before
  is drawn until its chunks are baked again.
- **Logged creates before the column.** A create logged before the migration has no shape; the
  live read takes it as a rectangle (`coalesce(shape, 0)`).
- **Dashes by arc length.** A dashed ellipse is cut along its perimeter, its length from the right
  point computed in the shader by Simpson's rule per quarter, as many whole periods as the
  perimeter holds. Spacing by angle alone, tried first, stretched the dashes at the flat ends.
  Dashes are computed only on the border's pixels.
- **Arrows leave the outline, not the box.** An end anchored to an ellipse keeps its side and its
  place along it, as on a rectangle; the route starts at the outline point straight out from it
  and its stub is lengthened by the gap between that point and the box's edge (`RouteEnd.inset`),
  so the bend still lies clear of the box. An end's own first segment is not counted as crossing
  its own box. The insets are kept with the route, so the bends shaped by hand stay in place.
- **The side under the pointer, by quarters.** On an ellipse, the side an end takes is the one of
  the quarter the pointer lies in, with the box squashed to a square, rather than the nearest edge
  of the box.
- **The preview's tolerance.** A patch of the preview and a whole bake may differ by a few levels
  where the 256-colour palette is full; the server test compares them within 16 levels.
- **Tests.** `apps/e2e/tests/board-ellipse.spec.ts` covers criteria 1, 3 to 6 in the browser. As
  the seed now holds ellipses, the tests that pick a brick from it pick rectangles; the ones that
  read a brick's edges measure from where it falls on the screen (a fraction of a pixel); the test
  of a brick hiding another's text makes its own two bricks.
- **The bench.** The seed now ends with a checkpoint of SQLite's log: it wrote the board in one
  transaction and left a log as large as the board, which slowed the cold opens measured just
  after a reseed (1 000 000 bricks: 367 ms, 308 ms once checkpointed). The drag among 100 000
  arrows starts its selection rectangle on the next empty point when the first lies on an arrow,
  which a click there selects instead of bricks.
- **Figures** (`pnpm bench`, 2026-12-09, accepted by the user as the new baseline): every frame
  scenario at its former figures, 5.6 ms median and 5.7 ms p95 at 1 000 000 bricks and with
  100 000 arrows, 0 to 0.1 % dropped. The load times were measured with a game running on the
  machine and are about a third slower across the board, those the ellipses cannot touch
  included: 10 000 cold 89 ms (64 before), the 1 000 000 preview 144 ms (104), 1 000 000 cold
  331 ms (244), warm 274 ms (208), a chunk baked 373 ms (270), 1 000 000 with 100 000 arrows cold
  765 ms (512; 695 on a board reseeded with no ellipse, so not the shape's cost). Transferred
  22.5 MB, GPU 19.1 MB for the bricks, unchanged. The desktop scenario did not run (the installer
  predates the migration: `pnpm desktop:build`); its baseline is the former one.
