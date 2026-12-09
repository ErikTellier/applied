# Free text, alignment and large sizes: titles and notes without a box

- **Status:** Built on 2026-12-09
- **Depends on:**
  - the brick and its text (`docs/specs/brick.md`, `docs/specs/note.md`, done): the text's
    layout, its fit to the box (`fitBox`), the bricks sized by hand;
  - diamond and colours (`docs/specs/diamond-and-colours.md`, done): the colour of a brick's text,
    the paint byte and its two free bits;
  - the inspector (`docs/specs/inspector.md`, done): its Text section.
- **Place in the plan:** the second of the diagram features in the order validated on 2026-12-09
  (diamond and colours; **free text**; frames; quick connect; heads and curves; routing around
  bricks; rich text; icons).
- **Design:** the render proposal, https://claude.ai/artifact/FCYYRz14ggZa8eaa1tNofw (three
  artboards: free text, sizes and alignment, a titled diagram with the inspector).

## Objective

A diagram has a title, section headings and notes written beside the boxes. Today every word on a
board sits in a box, the largest text is 24 units, and it is always centred: a title is a box
with a border, and a long text in a box reads badly. This step adds:

1. **Free text**, drawn with T: a brick with no fill and no border, only its text, left-aligned,
   its width following the text.
2. **Four large sizes** for titles: 32, 48, 64 and 96 units, after the four of today.
3. **Alignment**: left, centre or right, for the text of every brick.

All three stay fluid at 1 000 000 bricks: one byte more a brick in a chunk, none on the GPU.

## Use cases

1. **A person titles a diagram:** they press T, click above the boxes, type "Checkout", choose H1
   in the inspector; the text is 64 units high and reads from far out.
2. **A person writes a note beside a box:** they press T, click next to Payment, type "Retries 3
   times, then fails the order.", choose Red. No box, no border.
3. **A person writes a paragraph:** they drag a free text's side handle to 240 units; the text
   wraps at that width and its height follows.
4. **A person aligns a long text in a box:** they select the Pricing service box and choose Left;
   its lines start at the left padding.
5. **A person heads the sections:** "Front" and "Services" in XL, free text above each group.

## Key functionality

1. **The free text.** A brick of the shape Text (shape 4 in the API and the database):
   - **The tool:** Text (T), already in the tool bar, enabled. A click places a free text whose
     first line's top-left corner is at the point, opens the editor at once, and goes back to
     Select. A drag sets its width, as a resize by hand would (item 3).
   - **Its look:** no fill, no border; only the text, in the brick's colour, size M, aligned left.
     Its padding is 4 units rather than 12, so the text sits where it was clicked.
   - **Its size:** its width follows its longest line, with no wrap, until it is resized by hand
     (up to the largest side, 2 047 units, past which it wraps); its height always follows its
     lines. A free text resized by hand by a side handle keeps that width and wraps in it. The
     smallest side of a free text is one line's height, not the 40 units of a box.
   - **Empty:** a free text left empty when its editor closes is removed, in the same undo step as
     its creation (a click and Escape leave nothing).
   - **On the board:** nothing shows around it; the hover halo shows its box, the selection frame
     hugs the text, a press anywhere in its box finds it. Arrows start and end on its box, as on a
     rectangle.
   - **Double click** on the empty board stays as today; on a free text, it edits it.
   - **The preview tiles** paint nothing for it but its text's grey bar, as for a box's text.
2. **The sizes.** Eight, for every brick:

   | #   | Name    | Units | Line height |
   | --- | ------- | ----- | ----------- |
   | 0   | S       | 12    | 17          |
   | 1   | M       | 14    | 20          |
   | 2   | L       | 18    | 26          |
   | 3   | XL      | 24    | 34          |
   | 4   | H3      | 32    | 46          |
   | 5   | H2      | 48    | 69          |
   | 6   | H1      | 64    | 91          |
   | 7   | Display | 96    | 137         |

   One weight, as today (bold comes with rich text, the seventh feature). The text is drawn from
   the same distance-field atlas, sharp at every size. A text is drawn while it is 3 px high or
   more on screen, so a title stays readable far further out than a box's text. A box whose
   text follows it (not sized by hand) grows to fit a large size, up to its largest side. Arrow
   labels keep the four sizes S to XL.

3. **The alignment.** Left, centre or right, for every brick's text; the lines are placed in the
   text box (the box less its padding, the inscribed box for an ellipse or a diamond). Shapes
   start centred, free text starts left. The vertical place stays centred in a shape and at the
   top in a free text (it is as high as its lines).

4. **The inspector.** Its Text section, for any selection holding bricks:
   - **Size:** two rows of four segments, S M L XL and H3 H2 H1 D, one selected when the
     selection shares it;
   - **Align:** three icon segments, Left, Centre, Right;
   - for a selection of free text alone, the section shows Size, Align and Colour, and no Fill,
     Border or Shape. The Shape row does not offer Text, and a free text cannot be turned into a
     shape (nor the reverse).

5. **Copy, paste, undo, redo, the other pages and a reload** keep the shape Text, the size and the
   alignment.

## Technical requirements and design

### Data and API

- **Database:** a migration lets `shape` take 4 (Text) and `text_size` 0 to 7, and adds
  `align INTEGER NOT NULL DEFAULT 1 CHECK (align BETWEEN 0 AND 2)` (0 left, 1 centre, 2 right).
  Existing bricks are centred, as today.
- **Changes:** `create` and `update` take `shape` up to 4, `textSize` up to 7 and an optional
  `align`; a free text's `width` and `height` go down to one line's height (17 units) rather than
  40, and its `fill` and `border` are refused when not 0. Both languages check them, with shared
  fixtures. A free text is never given another shape by an update, nor a shape made Text.
- **Chunks:** a new column `text` (uint8) after `style`: the text's size (bits 0–2), the alignment
  (bits 3–4) and free text (bit 5); bits 6–7 stay free. Style's bits 3–4 (the old size) are
  written 0 and stay free. A brick goes from 19 to **20 bytes**. `CHUNK_VERSION` goes from 6 to
  7; versions 3 to 6 are still read, their sizes from style, centred, no free text.
- **Preview raster:** a free text paints its text's bar alone, no box.
- **Seed:** the random seed draws a free text for a brick in twenty, a size above XL for one
  in fifty and a left or right alignment for one in ten, so the bench measures them. The
  gallery gets a title in H1 and section headings in XL as free text, and left-aligned long
  texts.

### Front

- **Bricks on the GPU:** the instance keeps its 20 bytes; its spare byte (after the fill's and the
  colour's indices) takes the text byte as the chunk holds it. A free text draws no quad: the
  shader discards its body, so no branch is added per pixel beyond the shape's.
- **Texts on the GPU:** the layout (`text-layout.ts`) takes the alignment and places each line's
  pen from the left, the middle or the right of the text box; the glyphs are written once, as
  today. `TEXT_SIZES` grows to eight; the line height stays 20/14 of the size.
- **HTML texts and the text editor:** `text-align` and the size from the same tables; the editor of
  a free text grows to the right as one types and has no box drawn around it.
- **Fit:** `fitBox` takes the free text's rule (width from the longest line, no wrap, unless sized
  by hand) beside the boxes' (up to 400 units, then wrap).
- **Tool:** Text (T) is enabled; a click or a drag makes a free text, the editor opens, an empty
  text is removed on close in the same history step.
- **Inspector:** the Size rows and the Align row (`inspector-state.ts`, `inspector-edits.ts`,
  `ui/inspector.tsx`); the sections hidden for free text.

### Performance

- One byte more a brick in a chunk (+5 % of a chunk's bytes before gzip); none on the GPU, in a
  glyph or in an arrow; no per-frame allocation.
- The alignment is applied when the text's cell is built, never per frame.
- The bench at 1 000 000 bricks (a twentieth free text, some large sizes) stays within the spec's
  thresholds. The chunks' bytes are expected to pass the baseline's +5 % tolerance by a hair or
  to exceed it; the new baseline is taken only once the user accepts the figures.

## Tests and benchmark

- **Unit:** the text byte in both languages, with fixtures; versions 3 to 6 read centred and at
  their size; the layout's three alignments and eight sizes; `fitBox` for free text (no wrap,
  wrap once sized by hand, one line's height); the inspector's Size and Align rows (state and
  edits) and its sections for free text; an empty free text removed in one history step.
- **Server:** a free text created, updated, baked and painted; `fill`, `border`, a too small box
  or a shape change refused on it; `align` and the sizes 4 to 7 accepted, 8 refused.
- **E2E (`board-free-text.spec.ts`):** T and a click write a free text, kept after a reload, with
  no box in its pixels; its width follows the text, then wraps once a side handle sets it; a click
  and Escape leave nothing; H1 makes it 64 units high and readable at a zoom where M is not drawn;
  a box's text aligned left, read back in its pixels; all of it on a second page and undone.
- **Bench:** the existing scenarios on boards reseeded with free text, sizes and alignments.

## Acceptance criteria

1. T makes a free text by a click or a drag; it has no fill or border, its width follows its
   text until resized by hand, its height follows its lines; empty, it is removed.
2. Eight sizes from 12 to 96 units are offered for bricks; large texts are sharp and drawn from
   far out.
3. Left, centre and right align the text of any brick; shapes start centred, free text left.
4. The inspector's Size and Align rows apply to the selected bricks; for free text alone it shows
   Size, Align and Colour only.
5. Arrows anchor to a free text; copy, paste, undo, redo, the other pages and a reload keep it.
6. Boards baked before are drawn as before, centred.
7. The gallery shows a titled diagram with headings and notes in free text.
8. `pnpm check:full` passes, and the bench passes against its baseline (or a new one the user
   accepts for the chunks' byte).

## Out of scope

- Bold, italic, lists or links in a text, and a text of several sizes (rich text, the seventh
  feature).
- Other fonts.
- Vertical alignment (top, bottom) in a shape.
- Large sizes for arrow labels.
- A free text's background or border (it is then a rectangle; see the open questions).

## Open questions

1. **Free text as shape 4**, with its own flag in the chunk, is proposed rather than a rectangle
   with no fill and no border: it keeps its own rules (fit without wrap, removed when empty, the
   inspector's sections) clear, and the shape's two bits in a chunk are full.
2. **The size names:** S, M, L, XL then H3, H2, H1 and Display (D in the inspector) are proposed;
   the other way is numbers (12 … 96).
3. **A new byte in the chunk** (20 bytes a brick) is proposed: the two free bits of the paint byte
   would hold the alignment but not the size's third bit nor the free text flag. It costs about
   1 MB more at a million bricks, before gzip.
4. **The large sizes' weight:** one weight is proposed, as today; a heavier title waits for rich
   text, which brings a second atlas.

## Validation

Approved by the user on 2026-12-09, with the four choices of the open questions as proposed.

## As built

- **Alignment values:** 0 is centred, 1 left, 2 right (`ALIGN_CENTER`, `ALIGN_LEFT`,
  `ALIGN_RIGHT`), not 0 left and 1 centre: a zero, the database's default, an update without
  `align` and the chunks of versions 3 to 6 then all read centred with no translation. The
  migration's default is 0.
- **The chunk's column** is named `lettering` (the text's size in bits 0–2, the alignment in bits
  3–4, free text in bit 5), as the spec's `text` would be confused with the texts' block.
- **Smallest side:** 16 units for a free text (one line of S with its padding is 26), checked at
  the field (`MIN_TEXT_SIDE`); a box is still held to 40 by the brick rule (`brickRule` /
  `brick_rule`), which also refuses a fill or border on a free text and a change of kind. The
  server checks the rule on the stored brick after an update and answers 400.
- **No body on the GPU:** the vertex shader puts a free text's quad out of the clip space, rather
  than the fragment shader discarding it: no fragment is run at all.
- **Vertical place:** the lines stay centred in the text box; a free text's box is as tall as its
  lines, so its text sits at its top.
- **The editor of a free text** shows the selection frame around the text, as for any brick
  edited; the field itself draws no box.
- **Texts built a size at a time:** a cell's texts were laid out all at once when the largest size
  became readable. With Display readable from about 3 % of zoom, a view far out would have laid out
  every small text in view. A chunk now keeps the largest size of its texts (no text is wanted,
  nor the font asked for, before the board's largest size is readable), groups its bricks into
  cells a size at a time (`textCells` given a size), and a cell lays out a size only when that
  size is readable (`board-texts.ts`): a view far out reads every brick of a chunk once, but keeps
  and lays out its titles alone, within the frame's budget.
- **A click below the bricks' level** creates nothing, as with the other tools.
- **A drag with T** starts the box at the press (no padding offset), its width the drag's, sized
  by hand, one line high until written.
- **E2E:** `board-free-text.spec.ts` covers T and a click (saved, no box in its pixels, a second
  page, a reload, an undo), a click and Escape, a side handle's width, H1 and a box aligned left
  read in its pixels. That H1 is drawn at a zoom where M is not is checked by the unit tests
  (`readable`), not in pixels.
- **E2E speed:** the new spec's load pushed `board-live.spec.ts` past its 30 s under a full run.
  Two causes, fixed: its search for a brick to move took 3.5 s a board (now 0.06 s, the place
  looked for around the first 8 candidates only), and every pixel read sent the pixels back as an
  array of numbers (now base64 bytes). Under a full run the test went from 31–37 s to 17 s.
- **Unit test:** `overlay-geometry.spec.ts` imports the selection's frame gap up front; loaded
  inside the test, it went past 5 s while Cargo compiled during `pnpm check:full`.
- **Bench:** not run clean. The runs made failed the arrows board's cold opening and frames'
  p95 against the baseline while a game ran on the machine; the same opening measured with the
  code before this feature, on a board seeded alike, gave the same times. The bench boards are
  seeded again in format 7, with this feature's titles, free texts and alignments. The baseline is
  kept; the next clean run sets it.
