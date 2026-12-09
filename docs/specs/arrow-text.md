# A text on an arrow

- **Status:** Done on 2026-12-09 (approved the same day: look A, 200 units, size M, moved by
  hand); see "As built"
- **Depends on:**
  - the arrows (`docs/specs/arrows.md`, done): the object, its snapshot, its route, its selection;
  - the arrows shaped by hand (`docs/specs/arrow-shaping.md`, done): the bends, which the label
    follows;
  - text editing (`docs/specs/text-editing.md`, done): the open text field, reused for a label;
  - the HTML texts (`docs/specs/html-texts.md`, done): the texts drawn by the browser from 67 %;
  - the inspector (`docs/specs/inspector.md`, done): the arrow's section, which gains the text
    size.
- **Place in the plan:** the first of four diagram features, before the heads and the straight
  or curved arrows, the colours of the line and the text with the diamond, and the quick
  connection.
- **Renders:** the proposed looks are drawn in the Design canvas "Texte sur les flèches —
  propositions de rendu" (https://claude.ai/artifact/NGTu6JYgzo9D9GFhrNi4Jq): three looks (A, the
  line cut; B, the board's colour behind; C, a white chip) and three states (writing, moved along
  the route, a long text).

## Objective

A link in a diagram often needs a word: "yes" and "no" out of a decision, "HTTPS" between two
services, "1..n" between two tables. Today an arrow carries no text, so people put a free brick
next to it, which does not follow it when the bricks move. From now on, **an arrow has a text**,
its **label**: written on it by a double-click, drawn on its route, moved along it by hand, and
following it wherever its ends go. Labels must not cost the board its fluidity: 100 000 arrows
among 1 000 000 bricks, a tenth of them labelled, keep the bench's frame figures.

## Use cases

1. **A person names a link:** they double-click an arrow; a field opens at the middle of its
   route; they type "HTTPS" and press Escape. The text stays on the arrow, the line cut around it.
2. **A person labels a decision's two ways** "Yes" and "No": each arrow selected, Enter opens its
   text, as for a brick.
3. **A person moves a brick:** the arrows anchored to it are routed again and their labels follow,
   at the same place along the route.
4. **A person moves the label** closer to one end, where the route has room: they drag it; it
   slides along the route, never off it.
5. **A person writes a long label:** it wraps at 200 units, centred on the route.
6. **A person copies, undoes, deletes:** the label goes with its arrow; Ctrl+Z restores a text
   changed or a label moved.

## Key functionality

1. **The label.** An arrow has a `text` (empty by default: no label), a `textSize` (S to XL, the
   bricks' sizes, M by default) and a `labelAt`: the label's place along the route, from 0 at the
   start to 1 at the end, by length, **0.5** by default. Its centre is that point of the route;
   it is drawn level (never turned with the line), centred, in Inter, in the line's ink
   `#3B4250`, its lines wrapped at **200 units** (`LABEL_MAX_WIDTH`) and broken by Enter.
2. **The look** (A of the canvas, proposed; open question 1): **the line is cut** around the
   text, 4 units beyond its box on each side, and nothing is painted behind it: a brick under the
   label shows through. A head is never cut: a label that would reach a head is drawn over the
   line instead.
3. **Writing.** A double-click on an arrow, or on its label, or Enter with one arrow selected,
   opens the label's field where it will sit, its text selected. The field is the bricks' text
   field (`text-editor.ts`), its box the label's box, growing as the text does up to 200 units
   then downward. Escape or a click outside closes it and saves the text. A text emptied removes
   the label. While open, the line is cut around the field as it will be around the text.
4. **Moving it along.** The arrow selected, a press on its label and a drag slides it along the
   route: `labelAt` becomes the place of the route nearest the pointer, kept between the two
   points where the label would reach a head or an end. It is not snapped. A click on a label
   selects its arrow (the label is part of the arrow's hit area).
5. **Following the arrow.** The label is computed from the route, never stored as a place: when
   the route changes (an end, a bend, a brick moved, undo, another page), the label is drawn at
   the same `labelAt` of the new route, at the frame the route is.
6. **Selection.** A rectangle selects an arrow when it holds its route and its label. The label
   of a selected arrow is drawn in the selection's blue, with a thin blue box around it (state 1).
7. **Inspector.** An arrow selected shows a Text section with the four sizes (S, M, L, XL), as
   bricks do; several arrows show "mixed" as today.
8. **Copy, duplicate, delete, undo, saving, other pages.** The text, its size and its place are
   fields of the arrow: they are copied with it, part of its history steps (a text typed is one
   step, a label dragged is one step), saved, kept after a reload and shown on a second page within
   3 s, as the bricks' texts are.
9. **Zoom levels.** A label is drawn as the bricks' texts are: by the GPU while its size is
   readable (`readable` in `text-layout.ts`), by the browser in HTML from 67 % (`html-texts.ts`),
   not at all below. The line is cut around a label only while the label is drawn.

## Technical requirements and design

### Data and API

- **Table `arrow`** (migration `20261214000000_arrow_text.sql`): `text TEXT NOT NULL DEFAULT ''`
  (at most 500 characters, as a brick's), `text_size INTEGER NOT NULL DEFAULT 1 CHECK (text_size
BETWEEN 0 AND 3)`, `label_at REAL NOT NULL DEFAULT 0.5 CHECK (label_at BETWEEN 0 AND 1)`. SQLite
  adds columns with defaults in place: no rebuild. `arrow_change` gains the same three columns.
- **Changes** (`board.change.ts`, `change.rs`): `ArrowFields` gains `text`, `textSize`, `labelAt`;
  a create without them takes the defaults; the checks refuse a size outside 0–3, a place outside
  0–1 and a text past 500 characters.
- **Snapshot**, version 3 (`board.arrow.ts`, `arrow.rs`): after the flags, a column of `labelAt`
  (float32), one of the text sizes (uint8), the texts' offsets (uint32, count + 1) and the texts
  as one block of UTF-8, as the chunks hold the bricks' texts. 5 bytes an arrow and its text
  besides. Versions 2 and 1 are still read, their arrows without a label.
- **Live description:** the live arrows carry the three fields.
- **Seed:** a tenth of the arrows get a short label ("HTTPS", "yes", "1..n"…), from the same draw,
  for the bench.

### Front

- `arrows.ts`: three columns (`labelAt` Float32Array, `textSize` Uint8Array, the texts in an
  array of strings, as the live layer keeps the bricks'), and for each labelled arrow its label's
  box, computed with its route (`labelBox`, pure, unit tested): the point at `labelAt` of the
  route's length, the text's lines laid out by `layoutText` at the label's width.
- **The cut:** when the arrow's pieces are written (`writeInstances`), a straight piece crossing
  the label's box padded by 4 units is written as the two pieces outside it, a corner inside it is
  left out. The shader is unchanged; the cut costs the instances of labelled arrows only.
- **GPU labels:** one glyph mesh for all labels (`board-glyphs.ts`, as the live layer's texts),
  drawn after the arrows, without the depth test (arrows are over every brick), built again only
  for the arrows whose route or text changed in the frame.
- **HTML labels:** `html-texts.ts` shows the labels on the screen in the same layer as the
  bricks' texts, after them, never clipped by bricks.
- **Hit test:** the label's box is part of the arrow's hit area, before the line (`hit-test.ts`).
- **Editing:** `text-editor.ts` opens on a label as on a brick, with the label's box and no
  brick's padding; the board engine maps a double-click and Enter on an arrow to it.

## Acceptance criteria

1. A double-click on an arrow opens its field at the middle of the route; "HTTPS" typed then
   Escape leaves the text on the arrow, the line cut around it, after a reload and on a second
   page.
2. Enter on a selected arrow opens its field; an emptied text removes the label.
3. A brick moved: the label follows the route at the same place along it, at every frame.
4. The label dragged slides along the route and stays where released; the route never moves.
5. A label longer than 200 units wraps, centred on the route.
6. The inspector's text size changes the label's size; undo restores it.
7. Copy-paste and duplicate copy the label; undo restores a text and a place.
8. A brick under a label shows through the cut (look A).
9. At 1 000 000 bricks and 100 000 arrows, a tenth labelled, the bench's frame figures hold
   (16.7 ms median, under about 1 % dropped).

## Out of scope

- A label turned along its segment; several labels on one arrow; a label off the route.
- A label's own colour or font (the colours come with the third feature).
- Arrows routed around the labels of others.
- A text on a free line drawn without bricks is included (it is an arrow); a text on the board
  alone is the Text tool (T), later.

## Open questions

1. **The look:** A (the line cut, nothing behind: proposed), B (the board's colour behind) or C (a
   white chip with a thin border)?
2. **The wrap width:** 200 units (proposed)?
3. **The default size:** M (proposed), smaller than a brick's L, so a label reads under the bricks
   it links?
4. **Moving along the route by hand** (proposed), or always at the middle?

## Validation

- Unit (web): `labelBox` on a straight route, an elbow, at a corner, near a head; the pieces cut
  around a box; the snapshot v3 and the v2 reading; the hit test on a label; the inspector's size;
  the editor opening on an arrow.
- Unit (Rust): the migration on a board with arrows; the checks; the fixtures; the live JSON.
- E2E: `board-arrow-text.spec.ts` (criteria 1 to 8).
- Look at it in the running app as a person does: label arrows, move bricks, drag a label, zoom
  through 67 %, undo.
- Bench: the arrows' scenarios with labels (`pnpm bench:quick -g arrows`), figures in the commit.

## As built

- **Snapshot v3:** 47 bytes an arrow (38 in v2): `labelAt` as float32, the text size as uint8 and
  the texts' offsets as uint32 (`count + 1` of them), then the texts as one UTF-8 block; 9 bytes
  an arrow and its text besides, not 5 as written above.
- **Store (`arrows.ts`):** the text sizes and places are columns (`Uint8Array`, `Float64Array`);
  the texts and the labels laid out are maps by slot, as most arrows have none. A label is laid
  out (`layoutLabel`, `text-layout.ts`) when its text or size changes, placed at each routing
  (`placeLabel`): the point at `labelAt` of the route's length, kept between `low` and `high`,
  where its box (and its gap) clears the ends and the heads. A route too short for that leaves
  the label over the line, uncut. `labelPlace` gives a drag's place, kept within the same range.
- **The cut** is written in `emit`: a straight piece crossing the label's box (with its gap,
  `LABEL_GAP` = 4) is written as its parts outside it, a part under a hundredth of a unit left
  out; a corner whose arc meets the box is left out. The line is cut only while the label's size
  is drawn at the zoom (`setDrawnSizes`, from the renderer): crossing that zoom writes the
  labelled arrows again without routing them.
- **GPU labels (`arrow-labels.ts`):** two glyph meshes (the ink's and the selection's blue), of
  the program the bricks' texts use with a colour of their own (`withColour`), not depth-tested
  (`createGlyphMesh`'s new `depthTest` argument). They are built again, all of them, when a label
  changes (`labelEdits`), the view leaves the rectangle they were built for (the view and half of
  it around), the sizes readable change or a label opens for writing (the field draws it). A
  label being written is left out, as a brick's text is.
- **HTML labels:** elements `.brick-text.arrow-label` (`data-arrow`: the arrow's key) after the
  bricks' texts, never clipped, the frame's signature holding `labelEdits`.
- **Hit test:** in `ArrowStore.arrowAt` and `arrowsWithin` (not `hit-test.ts`, which holds the
  bricks): a point on a label is on its arrow; a rectangle holds an arrow when it holds its label
  too.
- **Editing:** the selection opens an arrow's text by a double click on its line or label, or
  Enter with it alone, without holding it in the live layer (arrows are all drawn from the
  page); a press on the label or the line being written keeps the text open. The text field is
  placed on the label (`placeLabel`, `text-editor.ts`): centred on its place, as wide as its
  lines and two pixels (a character at least, for an empty one), in the line's ink.
- **Dragging:** a press on the label of an arrow selected starts a `label` gesture, one step of
  the history. The segment's pill (`docs/specs/arrow-shaping.md`) would sit on a label at the
  middle: it slides along its segment past the label (`gripClearOf`), drawn and hit there, and is
  left out when the segment has no room beside it.
- **Selection:** a selected arrow's label is drawn in blue (GPU and HTML), with a thin blue box
  on the gap around it (`selection-overlay.ts`).
- **Inspector:** the arrows' card has a Text section with the four sizes (`arrowTextSize`).
- **Tests:** `apps/web/test/board/arrow-text.spec.ts` (layout, placement, cut, hits, grips, the
  selection's opening, writing and drag, the inspector); `apps/e2e/tests/board-arrow-text.spec.ts`
  (criteria 1 to 7: written by a double click and seen after a reload and on a second page; Enter
  and an emptied text; a brick dragged; a label dragged and undone; XL and undone; duplicated).
  Criterion 8 is the cut checked in the first e2e test: the board's pixels, not the line's, in
  the gap.
- **The arrows' buffer sent by ranges:** the bench's board seeded again (its tenth labelled
  drawn after the heads) left the 154 arrows a drag reroutes spread over the whole buffer, and the
  one range from the first written to the last sent about 11 MB a frame (7.8 ms): the drag of
  1 000 bricks with their arrows fell to 11.1 ms a frame. The store now keeps the ranges written
  apart (`dirtyRanges`, up to 256, a range past them joining the nearest), and
  `setArrowInstances` sends each: 184 KB a frame, 5.6 ms again.
- **Figures** (`pnpm bench:quick`, 180 Hz display, 1 000 000 bricks and 100 000 arrows, a tenth
  labelled): every frame scenario at a 5.6 ms median (the display's rate), the arrows' drag
  5.6 ms (p95 5.7 ms) with 154 arrows rerouted, the arrows' cold opening 618 ms (baseline 765 ms),
  a paste 9.5 ms (baseline 13.5 ms), the desktop window 5.6 ms once `applied.exe` was built
  again (the one of 12:15 did not know the bench board's later migrations).
- **Fixed on the way:** the 1 000 000 board's "swapped back" is no longer compared with the
  baseline: it waits for the page's next description, asked every 2 s, so it swung between
  about 1.9 and 3.4 s from run to run; it is still held to the spec's 5 s, and the bakes it
  follows to their baseline. The server's tests of a live ellipse and of a note hold the writer
  while they read the live changes, as their neighbour does: under load the baker, a second
  after the batch, could bake them first.
