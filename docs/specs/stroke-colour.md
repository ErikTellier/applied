# A border's own colour

- **Status:** Built (2026-12-16) with the recommended answers to the open questions (see As built).
- **Depends on:** free values (`docs/specs/free-values.md`), the Figma-like POCs' Storage
  (`docs/specs/figma-like-pocs.md`), the Figma-like inspector (`docs/specs/inspector-figma.md`) and
  the agents' visual settings (`docs/specs/mcp-visual-settings.md`, on its branch, not yet in `dev`).
- **Place in the plan:** what wave 3 left as the main limit of a realistic screen.
- **Design:** the Box panel of https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW already shows Stroke with a colour, a width
  and a style. Only the colour row was left out, as a border had no colour of its own.

## Objective

A brick's border has a colour of its own, apart from its text's. Today both are the brick's one
`color`, so a button with a grey line and dark text is impossible, and a frame's title turns as pale
as its line.

## Use cases

1. **A secondary button:** a person sets a box's Stroke to `#E5E7EB` and its Text to `#111827`. The
   line is pale, the text dark.
2. **A card with a title:** a frame's line is set to `#E5E7EB`. Its title keeps its colour.
3. **An agent's input field, in one brick:** `{ kind: "box", text: "Email", color: "#6B7280",
stroke: { color: "#D1D5DB", width: 1 } }`, where today it takes a frame holding a free text.
4. **A board of today:** it opens exactly as it was, every border in its text's colour.

## Key functionality

1. **One new value, `strokeColor`**, on a brick: a paint (the theme's 0 to 7 or the board's own 8 to
   254), or none. With none, the border **follows** `color`, as every border does today.
2. **Which bricks:** those with both a border and a text: rectangles (and every figure), ellipses,
   diamonds, notes and frames. The others have one colour to set, and keep it in `color`: free
   texts, icons, pencil strokes, page cards, and pictures (whose `color` is their border's).
3. **The inspector:**
   - **Stroke** shows a colour row (swatch, hex, −) above its width and style, as a picture's does
     today. It shows the colour drawn, whether followed or the border's own, and Mixed for several
     bricks that differ. − removes the border, so it leaves the section's title.
   - **Stroke colour** sets the border alone. On a picture selected with boxes, it sets `color`.
   - **Text colour** (Title for a frame) sets the text alone. If the border shows and follows, the
     same change gives it the colour it had, so it does not move. A picture selected with boxes is
     left as it is.
   - Neither control says "follows": a person sees two independent colours.
   - The **Colour** commands of the command menu (Red, Blue…) recolour the whole brick as today:
     they set `color` and give the border back to it.
4. **A frame's title** is drawn in `color`, its line in `strokeColor`. A new frame stays Grey for both.
5. **A border removed keeps its colour** for when it is given back, as it does its style.
6. **Undo, duplicate, copy and paste** carry the value as any other field. A text colour that also
   fixed the border's is one step to undo.
7. **Agents:**
   - `stroke.color` sets the border alone, and may differ from `color`.
   - `color` sets the text, and the border too while it follows, so a call giving `color` alone draws
     what it draws today.
   - `read_whiteboard` gives `stroke.color` when the border has its own, beside its width and style,
     and the answer can be sent back as read.
   - An arrow, a picture and a page card still have one colour: two different ones are refused, the
     message naming the kind.

## Technical requirements and design

### Storage and migration

- `ALTER TABLE brick ADD COLUMN stroke_color INTEGER CHECK (stroke_color BETWEEN 0 AND 254)`, null
  for none, and the same column without its CHECK on `brick_change`. No table is rebuilt and no row
  rewritten: every brick and every change logged before reads null, so its border follows.
- Null rather than 0, as 0 is Ink, and rather than 255, which is the paint kept for a preview.
- No bake is forced: a chunk baked before holds no own colour, which is what its bricks have.
- `changes.rs`, `store.rs` and `rebake.rs` read and write it. `colours.rs` numbers a hex given for it
  and checks its id, beside `fill` and `color` (`names_colours`, `resolve_colours_in`), with the
  lines' theme colours.

### Changes (`board.change.ts`, `change.rs`)

- `strokeColor?: number | null` in a brick's fields, left out when null, as today's bricks are sent.
  In an update, null gives the border back to `color` and a field left out changes nothing.
- `brickRule` / `brick_rule` refuse one on a brick that takes none (Key functionality 2), through one
  function written in each language, `hasStrokeColor` / `has_stroke_color`.

### The chunk, version 22

- After the extras, one more sparse section, laid out as those before it: its count (uint32), the
  index of each brick with a border colour of its own (uint32), then that colour (uint8), then zero
  to three bytes so the chunk ends on a multiple of 4.
- A chunk without any costs 4 bytes; a brick with one costs 5. Version 21 is still read, its
  borders following. The paint byte and the paints' section keep `color`, unchanged.
- The shared fixtures (`chunks.json`, `changes.json`) gain bricks with one, checked by both suites.

### The GPU instance: 32 bytes, unchanged

- **No byte is free:** the look's and the shadow's words are full, as is the border's byte (5 bits of
  width, 3 marks). A byte more means 36 bytes an instance, for alignment.
- **None is needed.** The bricks' shader reads the colour's byte for the border alone (`vInk`); the
  texts are drawn by other programs, whose glyphs are built on the CPU. So that byte becomes **the
  line's colour, the one drawn**: `strokeColor`, or `color` when there is none. The shaders of the
  bricks, the picture fills, the pictures and the shadows do not change.
- **The text's colour** of the few bricks that differ is kept on the CPU: `toGpuLayout` writes the
  line's, and the loaded chunk keeps a sparse list of those bricks' `color`, searched by halves as
  the extras are (`extraIndexAt`). `colorAt` splits into `lineColorAt(bytes, i)` and
  `textColorAt(bytes, i, own)`.
- **Who reads which:** the text's, `board-texts.ts` and `html-texts.ts` (and the live texts and the
  text editor, from the fields); the line's, the shaders, `board-images.ts`, `board-icons.ts` and
  `stroke-shape.ts`, whose bricks never have two. `live-layer.ts` writes the line's in
  `writeLiveInstance`, and `bakedFields` gives both back.

### Cost at 1 000 000 bricks

| What                       | No border colour of its own | All with one               | With 36 bytes instead |
| -------------------------- | --------------------------- | -------------------------- | --------------------- |
| GPU memory (119.7 MB)      | unchanged                   | unchanged                  | + 4 MB, always        |
| Work per frame, per pixel  | unchanged                   | unchanged                  | a wider vertex read   |
| Chunks, before compression | + 4 bytes a chunk           | + 5 MB                     | the same              |
| Page's memory (CPU)        | nothing                     | + 5 MB for the lists       | nothing               |
| Building a text            | one test                    | one search in a short list | nothing               |

These are worked out from the formats, not measured.

### The front

- `inspector-state.ts` gains `strokeColor` (the colour drawn). `inspector-edits.ts` gains two
  properties, `strokeColor` and `textColor`; `color` stays the commands' and the one-colour bricks'.
- `StrokeSection` loses its `colour` option: the row is always there with a border.
- `history.ts`: `strokeColor` in `FIELDS`, null in `ABSENT`. The clipboard takes it through
  `parseFields`; a document copied before has none and pastes as today.

### Preview tiles and thumbnails

- **Tiles** (`raster.rs`) draw no border: nothing changes.
- **Thumbnails** (`thumbs.rs`) outline every box in one fixed grey, whatever its border, and paint
  texts and titles in `color`. Nothing changes there either, and a frame's title is no longer pale
  when only its line is. `PAINT_VERSION` stays, so no thumbnail is painted again.

### The agents' tools (`crates/applied-server/src/agents/`)

- `visual.rs`: `stroke_given` drops its refusal for a brick that takes a border colour and keeps it
  for an arrow; `apply_stroke` writes `stroke_color`, or `color` on a picture or a card;
  `stroke_view` gives it back. `journal.rs` (`brick_json`) carries it, so a brick undone or created
  again keeps it.
- `mcp.rs`: the guidance no longer says a brick has one colour, nor sends an agent to a frame holding
  free texts for it; the descriptions of `color` and `stroke` say what each sets.
- **One change for a call of today:** `stroke.color` without `color` recoloured the text too. It now
  leaves the text as it is, which is the point of this spec. `mcp_visual.rs` has a test that holds
  the old reading; it changes with it.

## Acceptance criteria

1. A board made before opens with every brick, title, tile and thumbnail drawn as before, pixel for
   pixel, its chunks read without a new bake.
2. The use cases draw as written at 25 %, 100 % and 400 %, on a brick just changed, after its bake
   and after a reload, its text drawn by the GPU and by the browser.
3. Changing the text's colour never moves the border's, and the reverse: on a box, an ellipse, a
   diamond, a note and a frame, from a brick that followed and from one that did not.
4. One undo gives back both colours; a copy, a duplicate and a paste keep both.
5. `strokeColor` is stored, baked and read back the same in both languages, 0 (Ink) and null told
   apart, and refused on the bricks that take none.
6. An agent sets, reads and sends back both colours; a call giving `color` alone draws as today.
7. `INSTANCE_BYTES` is 32. With 1 000 000 bricks of which 100 000 have a border colour of their own,
   rendering, loading and selection stay within the baseline's tolerance.

## Out of scope

- A label's colour apart from its arrow's line, and a picture's or a card's second colour.
- A border colour among the Shape tool's settings, for the bricks drawn next.
- Thumbnails that paint borders in their own colour and width (question 5).
- Gradients, several borders, a border on one side only.

## Open questions

All settled on 2026-12-16: the user took the recommended answer to each, as written above.

1. **Does a border with no colour of its own follow the text's, or is every border given one?**
   Recommended: it follows. Boards of today need no rewriting, a chunk pays only for the borders that
   differ, and today's agent calls keep their meaning. Filling every border in would make each chunk
   of the board carry what it already knows.
2. **When a person changes the text's colour of a box whose border follows, does the border change
   too, as today?** Recommended: no. The inspector shows two rows, so each sets what it names, as in
   Figma. The cost: recolouring a box whole takes two choices, or one Colour command.
3. **And when an agent gives `color` alone?** Recommended: both change while the border follows, so
   the calls written for today draw the same. The agent has `stroke.color` to part them.
4. **Should a new frame have a dark title over its grey line?** Recommended: no, both stay Grey. A
   frame is also a plain area on a whiteboard, and changing its look is another decision. An agent or
   a person sets the title's colour when a screen needs it.
5. **Should thumbnails paint each border in its colour?** Recommended: not here. They draw one grey
   outline for all today, so it would change the thumbnail of every board made before.
6. **The GPU: reuse the colour's byte, or grow to 36 bytes?** Recommended: reuse it, for the reasons
   above. The only cost is that the text's colour is looked up apart for the bricks that differ.

## Validation

- `pnpm check` after each edit, `pnpm check:full` before the commit.
- Unit tests, each language: the chunk's versions 21 and 22, the rule per shape, the history, the
  two properties on every kind of brick. An e2e test for use cases 1 and 2, one for an old board.
- `pnpm bench:quick` before and after, then a scenario with 100 000 border colours of their own (a
  `seed` option to add), its figures in the commit.
- The gallery's "Visual POC" page looked at in the running app, with a button and an input field
  drawn as single bricks by the tools.

## As built

- **Where it lives.** The rule per shape is `hasStrokeColor` / `has_stroke_color`. The page's two
  readings are `lineColorAt` (`gpu-layout.ts`) and `textColorAt` (`chunk-load.ts`, beside the lists
  it searches); the inspector's two changes are `colourChange` (`inspector-edits.ts`).
- **In the page's columns** none is 255 (`NO_STROKE_COLOR`), as a typed array holds no null; a
  brick's fields, the changes, SQLite and Rust keep null.
- **The inspector's state has a `textColor` too**, which the design did not list: the texts' and the
  arrows' colour, pictures left out. Without it, a picture selected with boxes would show Mixed in
  the Text row, whatever was chosen there.
- **A border not drawn gets no colour** when the text's changes: it follows still, and is given back
  in the text's new colour. One it already had is kept (Key functionality 5).
- **The seed** takes `--border-colours <n>`, and the bench a board and a scenario of its own
  (`BENCH_BORDERS`, port 4338).
- **The gallery's Visual POC** has an input field and an outlined button, each a single brick.
- **Criterion 1** was checked by hand, not by an e2e test: the gallery seeded by the version before,
  opened by it and by this one, at three zooms, asks for the same 26 chunks and gives the same
  pixels (twice; a first run had one pixel apart, not seen again). `tests/stroke_colour.rs` migrates
  an older board, and the contracts' tests read a version 21 chunk.
- **Criterion 2** is tested at 100 % and 400 %, on a brick just changed, reloaded, then baked. 25 %
  was not tested: at 58 %, in the gallery, it was looked at.
- **Figures** (2026-12-16, `pnpm bench:quick`): 100 000 borders of their own colour among 1 000 000
  bricks, median 5.6 ms and no frame dropped, panning and zooming. GPU memory is unchanged
  (119.7 MB), as are the bytes transferred (27.6 MB) and the first JavaScript (375 KB, 374 before).
  Undo, stacking and a frame dragged were slower in one run; played three times in turn with the
  version before, both give the same.
- **Over the baseline, before this change as after it:** the bytes transferred, the first JavaScript
  and one chunk's bake (770 ms for 500). The baseline dates from 2026-12-13, before wave 2.
