# HTML texts: the bricks' texts drawn by the browser when they can be read

- **Status:** Approved (Erik Tellier, 2026-12-08)
- **TODO.md item:** None.
- **Depends on:**
  - the bricks' texts (`docs/specs/brick.md`, done): their layout (`text-layout.ts`) and their
    distance-field glyphs drawn by the GPU (`board-texts.ts`, `board-glyphs.ts`), which stay for
    the views where texts are many or small;
  - the text editing (`docs/specs/text-editing.md`, done), whose field already shows a text in
    the browser's own rendering;
  - the hit test (`hit-test.ts`), which finds the bricks drawn over a text.
- **Place in the plan:** first step of the polish, before the shapes (C): **the texts made
  sharp**.

## Objective

A brick's text is drawn by the GPU from one distance-field atlas of Inter (32 px, mipmapped),
scaled by a shader. It looks soft at the sizes it is read at, 12 to 24 px on the screen: no
hinting, no pixel grid, no ClearType, and the mipmaps blend the field at small sizes. The same
text is sharp as soon as it is opened, because the `<textarea>` is drawn by the browser.

This step draws the texts **in HTML**, as the field does, **whenever they can be read**: at a
zoom where a text stands at least `HTML_TEXT_MIN_PX` high on the screen, and no more than
`MAX_HTML_TEXTS` of them on the screen. Further out, the GPU draws them as today: there, they
are small and many, and a million bricks stay smooth.

This is what tldraw does with every text (its shapes are HTML elements), and what Excalidraw
gets from the canvas's `fillText`: the browser's own text rendering. Neither holds a million
bricks; this board keeps the GPU for those views.

## Use cases

1. **A person reads a board at 100 %:** every text on the screen is as sharp as in any web page,
   and as sharp as the field that opens on it.
2. **A person zooms out:** past the threshold, the texts go back to the GPU at once, the same
   lines in the same place: the switch cannot be seen but for the rendering.
3. **A person pans, zooms or drags bricks at 100 %:** the texts follow at every frame, with no
   lag behind their bricks.
4. **Two bricks overlap:** the text of the brick below is hidden where the brick above covers it,
   as today.
5. **A person opens a text:** the field takes its place, as today; closed, the text is drawn
   again in HTML.

## Key functionality

1. **When the texts are HTML:** while the view's scale gives the smallest text on the screen
   (size S, 12 units) at least `HTML_TEXT_MIN_PX` (8 px, about zoom 67 %), and at most
   `MAX_HTML_TEXTS` (800) bricks with a text lie on the screen. Otherwise every text is drawn by
   the GPU, as today. The mode changes with a margin, so a view at the threshold does not
   flicker between the two: HTML from 8 px and up to 800 texts, back to the GPU below 7 px or
   above 1 000 texts.
2. **In HTML mode:**
   - the GPU draws no text (the text meshes are hidden, nothing rebuilt);
   - each brick with a text on the screen (its text box meeting the viewport) has one element,
     made when it comes on the screen and removed when it leaves or the mode ends;
   - the element shows the **same lines** as the GPU would: those of `layoutText` (wrapped, cut,
     ended in "…"), one block a line, `white-space: pre`, centred as the board centres them, in
     Inter at the brick's size, `font-kerning: none` so its widths are those the layout
     measured, in `BRICK_TEXT_COLOR`.
3. **Placed in board units:** every element sits in one layer over the canvas, positioned and
   sized in board units. At each frame the layer's transform is set to the view, so a pan or a
   zoom costs one style write, not one an element. The browser draws the texts again at the
   new scale, so they are sharp at every zoom.
4. **Covered texts:** a brick drawn after a text's brick and overlapping its text box covers
   it. The element is clipped to the text box minus those bricks (`clip-path`, the box cut into
   disjoint rectangles), in board units. A text wholly covered has no element. The bricks above
   are found by the hit test, from the bricks the page holds (loaded chunks and live layer).
5. **Kept current:** an element is laid out again only when its brick's text, size, place or
   width changes, or a brick over it moves; a drag of 1 000 bricks moves 1 000 elements a frame
   (a `transform` each), with no layout of their lines.
6. **What stays as it is:** the brick's fill, border, the selection's frame and handles, the
   hover, the dotted board and the GPU texts out of HTML mode. The layer lets the pointer
   through (`pointer-events: none`), so it changes no gesture. The brick whose text is open has
   no element; the field shows it.
7. **The stats** (`?stats`, section Rendu): the texts' mode (`html` or `gpu`) and the number of
   HTML texts (`data-stat="htmlTexts"`).

## Technical requirements and design

### Front

- **`html-texts.ts`** (new), unit tested without the DOM where it can be:
  - `htmlMode(scale, onScreen, was)`: the mode, with its margin (Key functionality 1);
  - `visibleParts(box, covers)`: the text box minus the rectangles above it, as disjoint
    rectangles;
  - `HtmlTexts`: the layer, its elements by brick key, `update(view, viewport, bricks)` once a
    frame after the live layer's changes, `destroy()`.
- **The bricks on the screen:** read from the loaded chunks' instances and texts (as
  `board-texts.ts` reads them for its cells), and the live layer's bricks, limited to the
  viewport. Counting them stops at `MAX_HTML_TEXTS + 1`.
- **The bricks above a text:** a `bricksOver(source, rect, rank)` in `hit-test.ts`, beside
  `brickAt` and `bricksWithin`: the bricks drawn after `rank` that meet `rect`, from the four
  chunks around it at most.
- **The renderer:** hides the GPU texts' container in HTML mode; calls `HtmlTexts.update` each
  frame; the layer is a sibling of the canvas, under the cards (title, tools, zoom, inspector,
  stats) and the text field.
- **No change** to the contracts, the API or the GPU text code beyond its container hidden.

### API and contracts

- None.

## Tests and benchmark

- **Unit (web):**
  - `htmlMode`: the thresholds and the margin both ways;
  - `visibleParts`: a box not covered, covered on one side, in a corner, through the middle,
    by two overlapping bricks, wholly;
  - `bricksOver`: the bricks after a rank meeting a rectangle, across a chunk's edge, the live
    bricks included, a hidden baked copy left out;
  - `HtmlTexts` (jsdom): an element for each text on the screen with the layout's lines; none
    for the brick being edited; removed off the screen and out of HTML mode; the layer's
    transform following the view.
- **End-to-end:**
  - at 100 %, a brick's text is an HTML element with the lines of the layout, at the brick's
    place on the screen within 1 px, and no GPU text is drawn (the stats);
  - zoomed out past the threshold, no HTML text, the GPU texts drawn;
  - a brick partly covered by a later brick: its element clipped, the brick above showing no
    text of the one below;
  - a brick dragged: its text follows it at every frame;
  - the text opened: its element gone while the field is open, back once closed.
- **Benchmark (Edge):**
  - 1 000 000 bricks, at 100 % on the busiest part of the board, the view panned every frame
    for 10 s, then zoomed in and out by the wheel every frame for 10 s;
  - 1 000 bricks selected at 100 % and dragged every frame;
  - the existing scenarios.

## Acceptance criteria

1. **Given** a scale and the number of texts on the screen, **when** the mode is chosen,
   **then** it is HTML from 8 px and up to 800 texts, GPU below 7 px or above 1 000, and kept
   in between. — _unit (web)_
2. **Given** a text box and bricks above it, **when** its visible parts are computed, **then**
   they are disjoint rectangles covering the box minus the bricks, none when it is wholly
   covered. — _unit (web)_
3. **Given** a rank and a rectangle, **when** the bricks over it are asked, **then** they are
   those drawn after the rank that meet it, from the chunks and the live layer. — _unit (web)_
4. **Given** the HTML texts and a view, **when** they are updated, **then** each text on the
   screen has an element with the layout's lines, the edited brick none, and the layer's
   transform is the view's. — _unit (web)_
5. **Given** a board at 100 %, **when** it is drawn, **then** each text on the screen is an
   HTML element at its brick's place within 1 px, with the lines the GPU would draw, and the GPU
   draws no text; zoomed out past the threshold, there are no HTML texts and the GPU draws them.
   — _end-to-end_
6. **Given** a brick partly covered by a later brick, **when** it is drawn at 100 %, **then** its
   text shows only outside the brick above. — _end-to-end_
7. **Given** a brick at 100 %, **when** it is dragged or its text is opened and closed, **then**
   its text follows it at every frame, and gives way to the field while it is open. —
   _end-to-end_
8. **Given** 1 000 000 bricks at 100 % on their busiest part, **when** the view is panned every
   frame, zoomed every frame, or 1 000 selected bricks are dragged every frame, for 10 s each,
   **then** the median frame interval is at most 17 ms and at most 1 % of the frames are
   dropped; the existing criteria hold. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 8 and the existing criteria, in Edge, on mains power, the
  display at 60 Hz.
- Live check: run `pnpm dev`, open `http://localhost:4311/`, and at 100 %:
  - compare a text with the field opened on it: the same sharpness, the same lines, no jump;
  - zoom out slowly past 67 % and back: the switch is not seen but for the rendering;
  - drag bricks over others: the texts below hidden where they are covered.

## Out of scope

- **Better GPU texts** (no mipmaps, a larger atlas, a multi-channel field): the GPU keeps the
  small texts, where the difference does not show. A later step if it is wanted.
- **Rich text,** another font, or the text's alignment: they come with the inspector's controls.
- **Texts selectable or searchable** in the page: the layer lets the pointer through.

## As built

Where the build departs from the design above, the departures in short:

- **The bricks on the screen** come from one `bricksMeeting(source, rect)` in `hit-test.ts`, not a
  `bricksOver(source, rect, rank)` asked for each text: every brick meeting the view (the chunks
  it meets and those left of and above them, then the live bricks), once a frame. The bricks over
  a text are then found among them, sorted into buckets of 512 units: a few hundred texts cost
  one pass over the screen's bricks, not four chunks scanned each.
- **A text is clipped to its brick's box** minus the bricks over it, not to its text box: the
  lines stand within the box, and a line taller than a small brick overflows it as on the GPU.
- **Nothing is done in a frame where nothing changed:** `HtmlTexts.update` compares the view, the
  viewport, the text open, the font and a version (the live layer's edits and a count of the
  chunks loaded, dropped or sent again) with the last frame's. A pan or a zoom reads the screen's
  bricks again; a still frame costs nothing.
- **The layer's origin** is the corner of the view's centre's chunk, as the live layer's: the
  positions written stay small on a large board. Crossing a chunk rewrites the elements' places.
- **Each element** carries its brick's key (`data-key`), for the tests. Its lines are one block
  each, an empty line a no-break space (so it keeps its height); `font-kerning: none`,
  ligatures and contextual alternates off, so its widths are those of the layout.
- **The GPU's texts are neither built nor shown in HTML mode** (`BoardTexts.update` and
  `updateLive` skipped, their container hidden), not kept built: found by the bench, the live
  layer's texts laid out again at every frame of a drag of 1 000 bricks cost 13.9 % of the
  frames. Back to the GPU, the cells are built again within the frame's budget, as when a view
  first shows them.
- **The stats:** the row "Textes (navigateur)" (`data-stat="htmlTexts"`, `data-mode`,
  `data-value`), "GPU" when the GPU draws them; "Textes dessinés" counts the GPU's texts only. The
  end-to-end views at 100 % (`viewAt`) wait for texts drawn either way.
- **Bench, 2026-12-08 (Edge, 60 Hz):**
  - at 100 % on 1 000 000, panned every frame, then panned and zoomed every frame: median
    16.7 ms, 0 frames dropped, 24 texts in HTML;
  - 1 000 selected and dragged at 100 %: median 16.7 ms, 0.5 to 7.9 % dropped from run to run
    (1.2 % and 0.5 % the last two), every move drawn at the next frame. Criterion 8 is not met
    there. The cost is the WebGL render of that drag at 100 % (`gl.render`, 11 to 13 ms a frame),
    not the HTML texts (1.3 ms a frame). With the texts on the GPU, as before this step, the same
    drag drops 10.7 to 37.4 %. This drag at 100 % was not measured before (selection.md 10 drags
    at a tenth of the zoom, 0.2 % dropped): a step of its own.
  - Found and fixed the same day (docs/specs/selection.md, As built): the render's cost was
    PixiJS laying out again the thousand selection frames' strokes at each frame. Their Graphics
    is now moved during a drag: 0.2 to 0.3 % dropped over four runs, `draw()` 1.6 to 1.9 ms a
    frame. Criterion 8 is met.
  - The existing scenarios pass, but criterion 13 (moving while loading): 2 of its 25 frames
    dropped, as it does from run to run since the morning (0 to 4.5 % before this step).
  - brick.md 9 counts the texts drawn either way: 30 at the end, in HTML.

## Open questions

1. **The thresholds.** Decided: HTML from 8 px on the screen for size S (about zoom 67 %) and up
   to 800 texts on the screen; back to the GPU below 7 px or above 1 000 texts.
2. **Covered texts.** Decided: clipped to what the bricks above leave (Key functionality 4), not
   left on the GPU.
3. **The rendering at a zoom in progress.** Decided: the layer's transform scaled at each frame,
   the browser drawing the texts again; scaled as an image during the zoom only if the bench
   shows the first costs too much.
