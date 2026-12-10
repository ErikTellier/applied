# Pencil: freehand strokes, smoothed and tapered

- **Status:** Built (see As built)
- **Depends on:**
  - the brick, its chunks and its changes (`docs/specs/brick.md`, done): a stroke is a brick of a
    new shape, its points a new column;
  - the selection, the live layer, undo, copy and paste, the inspector (done).
- **Place in the plan:** the first of the seven engine features in the order asked on 2026-12-10
  (**pencil**; stacking order; groups; rotation; lock; images; icon library), then the diagram
  gallery.
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "1. Pencil".

## Objective

Every whiteboard of the kind (Excalidraw, tldraw, Miro) lets a person draw by hand: circle a box,
underline a word, sketch what has no shape yet. The tool bar shows Pencil (P) as "Coming soon".
This step makes it work: a stroke follows the pointer at every frame, is smoothed and tapered like
ink, and then is an object of the board like a box: selected, moved, resized, coloured, copied,
undone, saved.

It stays fluid at 1 000 000 bricks with 100 000 strokes among them: a stroke is a brick, so it is
baked into the chunks, loaded with them and drawn with them; its points are drawn by one mesh per
chunk, built off the main thread.

## Use cases

1. **A person circles a box:** P, a loop drawn around "Checkout"; the red ring stays over it.
2. **A person writes a word:** the Pencil stays on, so the five strokes of "hello" follow one
   another without pressing P again; V or Escape ends it.
3. **A person draws with a pen:** on a tablet, the line is thinner where the pen presses lightly.
4. **A person highlights:** Highlighter in the settings; a broad yellow see-through mark under a
   line of text.
5. **A person changes a stroke:** selects it, Thick and Blue; drags it; resizes it by a corner.

## Key functionality

1. **The tool.** Pencil (P) in the tool bar, enabled. A press and drag draws a stroke; a click alone
   draws a dot. The tool stays on after a stroke; V, Escape or another tool ends it.
2. **Its settings.** While the Pencil is on, the inspector card shows "Pencil" with three rows:
   Colour (the eight colours, Ink by default), Width (Thin 2, Medium 4, Thick 8 board units at
   full pressure; Medium by default) and Kind (Pen, Highlighter). The last values chosen are kept
   for the next strokes, for the page's life.
3. **Drawing.** The stroke is drawn live at every frame from the pointer's coalesced events;
   behind the pointer it is smoothed (a spline through the points, with the jitter under half a
   screen pixel removed). Its width follows the pen's pressure when there is one, else the
   pointer's speed (faster is thinner), and tapers at both ends. A Highlighter stroke is three
   times as wide, Amber by default, drawn at 40 % opacity, square-ended and with no taper.
4. **The stroke as an object.** A stroke is selected by a click within 4 pixels of its line, by a
   marquee that encloses it; it shows the selection frame and its four handles. It moves, resizes
   (its points scale with its box; the width does not), copies, pastes, duplicates, deletes and
   undoes like a box. The inspector of strokes selected shows Colour, Width and Kind.
5. **Long strokes.** A stroke whose box would pass 2 047 units, or that holds more than 1 024
   points after smoothing, is cut where it passes them: the pieces are strokes of their own, drawn
   as one line. Once groups exist (`docs/specs/groups.md`), the pieces are one group.
6. **Order.** A stroke is drawn in the bricks' order: over the bricks before it, under the ones
   after it; frames stay behind it and arrows over it.
7. **The preview tiles.** A stroke is painted as its line, one pixel at least, in its colour.
8. **What a stroke is not:** no text, no fill, no border; arrows do not anchor to it.

## Technical requirements and design

### Data and API

- **Shape 6, Stroke.** The brick table's `shape` CHECK widens to 0–6 (a migration rebuilding the
  table, as before). A new column `points BLOB` holds a stroke's points, NULL for any other shape;
  `brick_change` gains the same column.
- **The points' encoding** (the same in both contracts, with shared fixtures): a 4-byte header
  (format 1, width index 0–2, kind 0 pen / 1 highlighter, flags: bit 0 pressure present), then per
  point `x`, `y` as u16 in 1/65 535 of the box's width and height, and, with pressure, a u8. At
  most 1 024 points. Normalised to the box, the points follow a resize with no rewrite.
- **The brick rule** (`brickRule` / `brick_rule`): a stroke has a valid `points`, an empty text,
  fill 0, border 0; its sides may be as small as 1 unit (a dot, a straight stroke); a stroke never
  becomes another shape, nor another shape a stroke. Any other shape has no points.
- **Changes:** `points` is a field of `create` and `update`, base64 in the JSON. `BODY_LIMIT`
  grows from 1 MiB to 8 MiB, so a batch of 500 long strokes passes.
- **The chunk** (format 9): the per-brick u8 `shape` column holds the whole shape (0–255), in place
  of the style's two bits and the lettering's flags, which become free; a points block follows the
  text block, with a u32 offset per brick (count + 1 offsets, an empty run for a brick that is not
  a stroke). Chunks of format 3–8 read as before.

### Front

- **`stroke-shape.ts`** (pure, unit tested): smoothing (a Catmull-Rom spline, then
  Ramer-Douglas-Peucker at half a pixel of the drawing zoom), the width along the line (pressure or
  speed, taper over the first and last 10 % of the length, at most 8 points), and the outline: a
  triangle strip with round caps for a pen, square for a highlighter.
- **`board-strokes.ts`:** one mesh per chunk of the strokes it holds, built by the chunk worker from
  the points block (outline, then the vertices in a typed array), drawn after the chunk's bricks in
  the same depth range, so the depth test keeps the order; the highlighters drawn with blending,
  writing no depth. The live layer draws changed and new strokes the same way, from a live mesh
  rebuilt only when a stroke changes.
- **`PencilTool`** (`pencil.ts`): press, move (coalesced events, the live stroke drawn by a dynamic
  mesh that grows by a chunk of vertices at a time, no per-frame allocation), release (points
  smoothed, cut if needed, one `create` per piece in one history step). The tool joins `Tool`,
  `TOOL_KEYS` and the press dispatch; the tool bar's Pencil gets its tool.
- **Hit test:** a stroke's box first, then the distance to its smoothed polyline (the points
  decoded once per chunk and kept); marquee: wholly inside, as any brick.
- **Inspector:** `InspectorState` gains `strokes` (every brick is a stroke) and the width and kind,
  common or mixed; the Pencil's settings use the same card when nothing is selected and the tool is
  on.

### Server

- `raster.rs` paints a stroke as a polyline at the tile's scale, its width at least one pixel.
- The seed gains `--strokes <n>` (default n / 10 with `--count`), random walks of 20 to 400
  points, a tenth of them highlighters; the gallery gains strokes in its next panel (the gallery
  step).

### Performance

- Drawing a stroke allocates nothing per frame; its mesh grows by blocks.
- A chunk's stroke mesh is built once, in the worker, with the chunk; nothing is uploaded when
  nothing changed.
- The bench gains two scenarios: a stroke of 600 points drawn at 1 000 000 bricks and 100 000
  strokes (every move drawn at the next frame, the spec's frame thresholds), and a pan over
  100 000 strokes held to the pan's thresholds.

## Tests and benchmark

- **Unit (contracts):** the points' encoding round-trips, its limits; a chunk of format 9 with
  strokes round-trips; format 8 reads with no stroke.
- **Unit (web):** smoothing, width along the line, taper, the outline's triangles; the hit test on
  a stroke; `PencilTool` (one stroke, a dot, the cut of a long stroke, the tool kept on); the
  inspector's rows.
- **Integration (server):** shape 6 stored, baked and logged, the brick rule, the body limit.
- **E2E:** P and a drag draw a stroke (pixels on its path, saved as shape 6, read again after a
  reload); a stroke selected, moved and resized; Highlighter; undo.
- **Bench:** the two scenarios above.

## Acceptance criteria

1. P draws strokes, one after another, until V or Escape.
2. A stroke is smoothed, tapered, thinner with less pressure, and drawn at every frame as it is
   drawn.
3. A stroke is selected, moved, resized, recoloured, re-widthed, copied, deleted and undone as an
   object.
4. Highlighter draws a broad see-through mark.
5. Boards baked before draw as before.
6. `pnpm check:full` passes, and the bench passes against its baseline with the new scenarios.

## Out of scope

- An eraser that cuts strokes (a later tool); erasing is selecting and deleting.
- Turning a drawn shape into a box or an arrow (shape recognition).
- Arrows anchored to a stroke; a stroke filled when closed.
- Editing a stroke's points one by one.

## Open questions

1. **A stroke as a brick of shape 6** is proposed rather than an object of its own as the arrows
   are: it inherits the chunks, the order, the selection, the history and the clipboard, which
   100 000 strokes need. The cost is the 2 047-unit side, hence the cut into pieces (item 5).
2. **Pressure or speed:** the width follows the pen's pressure, and the pointer's speed for a
   mouse, as in tldraw and Excalidraw. The other choice is a constant width for a mouse.
3. **Highlighter as a kind of stroke** rather than a tool of its own: one tool, one more row.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed, to be built one after another in the order above.

## As built

- **No u8 `shape` column in the chunk:** format 9 keeps the instance at 20 bytes. Bit 7 of the
  lettering byte marks a brick "apart" (a stroke), and the style's two shape bits then hold its
  shape less `SHAPE_STROKE` (0 a stroke; 1 and 2 kept for the images and the icons). The points
  block follows the texts, padded to 4 bytes: a u32 offset per brick (count + 1), then the bytes.
- **`points` is `BLOB NOT NULL DEFAULT x''`,** empty for any other shape, at most 5 124 bytes;
  `brick_change.points` is nullable. Every brick's sides may now be as small as 1 unit in the
  schema; `brickRule` keeps a side under 16 for a stroke alone ("a side under 16 is for a stroke
  alone"), and the front's editor now holds every update to `brickRule` (it held the fields alone).
- **The header's flags are 0:** every point carries its pressure (5 bytes a point).
- **The outline:** one triangle strip per chunk for its pens and one for its highlighters (20
  bytes a vertex: centre, normal × miter, colour, kind, half width, side, rank), joined by
  degenerate vertices, miters at most twice the half width; no round caps. A pen tapers over 2.5
  widths at each end (to a fifth at least) and thins to 35 % at no pressure; a point is kept where
  each taper ends, so a straight line is not thin all along. A highlighter is three times as wide,
  even, see-through (0.35), writing no depth. Simplification is at a quarter of a pixel.
- **A baked stroke hidden** while it is live has its vertices' kind set to 255 in its chunk's
  strip, which pushes them out of the clip space; the strip is uploaded again.
- **The live strokes and the line under way** share one strip per kind, written again whole when
  a live stroke or the line changes (`StrokeStrip`, its buffer doubling when short and kept). The
  line under way is smoothed again at each move, which allocates per move, not per frame.
- **Hit test:** a stroke is met within 4 units (or the frame band, if wider) of its ink, by its
  points decoded where it is tested; its box alone never meets.
- **Arrows:** a stroke shows no quick-connect handles, is no arrow's end, and is not in an arrow's
  way when routing.
- **The seed's `--strokes`** defaults to 0 and draws 20 to 200 points a stroke, in boxes of 40 to
  400 units, a tenth of them highlighters. `raster.rs` stamps the line in squares along it.
- **`window.__pencil`** (with `?stats`) gives the bench the line's version and the one drawn.
- **Bench:** the bench stand `bench-strokes` (port 4333) holds 1 000 000 bricks and 100 000
  strokes. On 2026-12-10 the machine ran on its 60 Hz screen, not the 180 Hz one the baseline was
  taken on, and opened boards about three times slower than the day before: every frame scenario
  sat at the screen's 17.6 ms, failing the 17 ms median, and the baseline could not be compared.
  The two new scenarios dropped 0 frames and drew every move at the next frame. The baseline was
  left as it was, to be taken again on the 180 Hz screen.
