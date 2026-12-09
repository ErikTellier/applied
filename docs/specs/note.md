# Note, and the box that fits its text

- **Status:** Approved on 2026-12-09 (look B, 400 units, cut with "…"); built on 2026-12-09 (see
  "As built")
- **Depends on:**
  - the brick (`docs/specs/brick.md`, done): its columns, chunk format, GPU drawing and text;
  - the ellipse (`docs/specs/ellipse.md`, done): the `shape` field, which the note extends;
  - text editing (`docs/specs/text-editing.md`, done): the open text, which grows a brick's height
    today;
  - the interface shell (`docs/specs/interface-shell.md`, done): the tool bar, where Note (N)
    waits, disabled.
- **Place in the plan:** the third shape, and a change to how every shape holds its text.
- **Renders:** the proposed looks are drawn in the Design canvas "Note et ajustement du texte —
  propositions de rendu" (https://claude.ai/artifact/HCEWSQe8rCw24gjijEW22K).

## Objective

Two things, built together because the note is where the second one shows most:

1. **The note.** Note (N) is enabled. A note is a brick with a third shape: a square paper slip,
   yellow, borderless, its text larger, lying on the board with a soft shadow. Everything that
   handles bricks handles it.
2. **The box fits its text.** Today, typing past a brick's height grows it downward, but a long
   word or a long line is wrapped in a narrow box, and pasted or resized text is cut. From now on,
   while a brick **follows its text**, the text never overflows: the box widens to the text's
   longest line, up to a limit, then wraps and grows downward. Once a person resizes the brick
   with a handle, it is **sized by hand**: it keeps the size they chose, and a text that does not
   fit is cut with "…" at rest, as now.

## Use cases

1. **A person drops a note:** they press N and click; a yellow note of 200 × 200 appears, its text
   open. A drag draws one of any size.
2. **A person writes a long label in a rectangle:** "Payment gateway for the EU shops" widens the
   box as they type, its top-left corner in place; past 400 units the text wraps and the box grows
   down.
3. **A person shapes the box themselves:** they drag a handle to make it narrow; from then on, the
   text they add never moves the box; at rest the text ends in "…", and the open text scrolls.
4. **A person pastes a long text** on the board: the brick created fits it.
5. **A person raises the text size** in the inspector: a following brick fits the larger text; a
   brick sized by hand keeps its size and cuts.

## Key functionality

1. **The note shape.** `shape` 2 is the note. Its box is the brick's box; it has square corners
   (radius 2 units), no border by default, and a shadow drawn below it (look B of the canvas,
   "Lifted"): two soft layers, 1 and 6 units down, about 10 % of the text colour. The shadow is
   paint only: the hit test, the frame, the snap guides, the anchors and the marquee use the box.
2. **The note tool.** Note (N), key `n`, is enabled and works as Rectangle does: a drag beyond
   3 px draws the box; a click makes a **200 × 200** note centred on the point, its text opened at
   once. It is filled yellow (`BRICK_FILLS[4]`, `#FFF1C2`), with border none and text size L. The
   tool goes back to Select after.
3. **A note can be styled as any brick:** its fill, border and text size come from the inspector,
   whose head says "Note". Its text box is the box less the padding, as for a rectangle. Arrows
   anchor on its sides as on a rectangle's.
4. **Following its text.** Every brick has a flag, **sized by hand**, false when created (drawn,
   pasted, duplicated or seeded). While it is false, each change of the text or of the text size
   fits the box:
   - the width becomes the longest line's width plus the padding, if that is more than the width;
     at most **400 units** (`FIT_MAX_WIDTH`), or the width the brick already has if that is more;
   - then the height becomes the wrapped lines' height plus the padding, if that is more;
   - the box never shrinks while it follows (a deleted word leaves the room, as today);
   - the top-left corner stays put; MAX_BRICK_SIDE still bounds both sides;
   - an ellipse fits by its inscribed box: the needs are multiplied by √2;
   - a note keeps its width and only grows down (a slip grows longer, not wider), unless it is
     narrower than its longest word.

   A change made by fitting is part of the same edit as the text, so one undo takes back both.

5. **Sized by hand.** A resize with a handle sets the flag, in the same edit as the size. From then
   on nothing fits the box: the text is cut with "…" at rest as today, and the open text keeps the
   box's size and scrolls to the caret. Moving, restyling or copying a brick keeps its flag. Undo of
   the resize clears it again.
6. **No fitting of existing text on its own.** A brick fits only when its text or text size changes
   on this page; loading the board, another page's edit or a reload fit nothing.

## Technical requirements and design

- **Contracts.** `SHAPE_NOTE = 2`, `MAX_SHAPE = SHAPE_NOTE`; `BrickFields` gains
  `handSized: boolean`. The chunk's style byte has its last free bit: bit 7 is `handSized`. The
  chunk version goes to 5; v4 chunks read with the bit at 0 (following). The fixtures gain a note
  and a hand-sized brick, checked by both suites.
- **Server.** A migration widens `shape` to `IN (0, 1, 2)` (SQLite cannot change a CHECK: the
  table is rebuilt in the migration, its indexes recreated) and adds `hand_sized INTEGER NOT NULL
DEFAULT 0` to `brick` and `hand_sized INTEGER` to `brick_change`. The checks of a change accept
  both. The preview tiles paint a note as a rectangle of its fill, square-cornered, no shadow.
- **Front, drawing.** The brick shader takes shape 2: the rectangle's distance with a 2-unit radius,
  and a shadow term outside the box. The note's quad is widened by 12 units for the shadow only
  when shape is 2, so rectangles and ellipses keep their quads.
- **Front, fitting.** `text-layout.ts` gains `fitBox(text, textSize, width, height, shape,
measure)` → `{ width, height }`, used by `Selection.write`, the inspector's text size and the
  clipboard's pasted text, in place of today's `textHeight` calls. It measures each line unwrapped
  once (the font's widths are cached), then wraps at the chosen width. No allocation per frame:
  it runs on a text change only.
- **Front, resize.** `resizeFrom` adds `handSized: true` to the bricks it resizes, once, on the
  first move, so undo restores the old flag.
- **Open text.** The field takes the brick's box; when hand-sized it scrolls (its scroll hidden as
  now), and is not grown.

## Acceptance criteria

1. **Given** the tool bar, **when** N is pressed and the board clicked, **then** a 200 × 200
   yellow, borderless note with text size L is created centred there and its text opened.
2. **Given** a note, **when** it is drawn at 100 %, **then** its corners are square, it has no
   border, and a shadow shows below its bottom edge, outside its box; a click on the shadow does
   not select it.
3. **Given** a new rectangle of 176 × 72, **when** "Payment gateway for the EU shops" is typed,
   **then** its width grows to fit the line (within 1 unit), its height and top-left corner stay.
4. **Given** a following rectangle, **when** a text wider than 400 units is typed, **then** its
   width is 400 and its height holds every wrapped line.
5. **Given** a rectangle resized by hand, **when** a long text is typed, **then** its size does
   not change, and at rest its last line shown ends in "…".
6. **Given** a resize by hand, **when** Ctrl+Z is pressed, **then** the size and the flag come
   back, and a text typed afterwards fits the box again.
7. **Given** a following ellipse, **when** a long word is typed, **then** the word fits within the
   ellipse's inscribed box.
8. **Given** a following note of 200 × 200, **when** a long sentence is typed, **then** its width
   stays 200 and it grows down.
9. **Given** a following brick, **when** its text size is raised in the inspector, **then** it
   fits the larger text; a hand-sized one does not change size.
10. **Given** a note and a hand-sized brick, **when** the page is reloaded, **then** both come
    back as they were (shape, flag, size), on a second page too.
11. **Given** 1 000 000 bricks, some of them notes, **when** the bench runs, **then** its figures
    stay within the baseline's tolerances.

## Out of scope

- Shrinking a box back when text is deleted; a "fit to text" command to clear the flag (could be a
  later inspector button).
- Other note colours by default, a note's own palette, a folded corner (look C), handwriting fonts.
- Text alignment (left, top) in notes; lists, bold, links.
- Fitting on another page's edit.

## Open questions

Answered on 2026-12-09, as proposed:

1. A brick sized by hand cuts its text with "…" at rest.
2. The note's look is B, "Lifted" (a shadow).
3. A brick that follows its text widens up to 400 units.
4. A note keeps its width and grows downward.

## Validation

- Unit (web): `fitBox` for one line, a long line wrapped at 400, a long word, an ellipse, a note,
  a hand-sized box; the style byte with bit 7 and the v4 reading; the resize setting the flag once.
- Unit (Rust): the migration on a board with shapes 0 and 1; the checks accepting 2 and the flag;
  the fixtures.
- E2E: a new `board-note.spec.ts` (criteria 1, 2, 8, 10) and `board-fit.spec.ts` (3 to 7, 9).
- Look at it in the running app as a person does: draw notes and rectangles, type, resize, undo.
- Bench: `pnpm bench:quick` (drawing and text scenarios), figures in the commit.

## As built

- **Contracts.** `SHAPE_NOTE = 2` and `handSized` in both languages; chunks are version 5, the
  flag in bit 7 of the style byte; versions 4 and 3 are still read, their bricks following their
  text. A create without `handSized` follows its text. The fixtures hold notes and hand-sized
  bricks, and the refusals of shape 3 and of a flag that is not a boolean.
- **Server.** The migration `20261213000000_note_hand_sized.sql` rebuilds the brick table in SQL
  (the wider CHECK, the new column), keeping its rows, its index and its id sequence: a test
  migrates a board whose last brick was deleted and checks that its id is not given again. The
  change log and the live description carry the flag (0 for a change logged before). The preview
  paints a note as a rectangle, as planned. The seed draws a tenth of the bricks as notes, from the
  same draw as before, so a seed gives the same board with some rectangles made notes.
- **Drawing.** The shader reads the shape from the style (bits 5–6), so a note is no longer taken
  for an ellipse; it widens a note's quad by 20 units a side (`SHADOW_REACH`) for the shadow, two
  blurred copies of the box, 1 and 6 units down, 10 % each. The shadow writes the note's depth: a
  text of a brick under it that the GPU draws (below zoom 67 %) is hidden under the shadow as under
  the note. HTML texts (from 67 %) are clipped by boxes, so not by the shadow. The selection's
  outline, the hover halo and the brick being drawn use the note's 2-unit corners.
- **Fitting.** `fitBox` in `text-layout.ts`, used when a text is written, when the inspector
  raises the text size and when a text is pasted (the brick centred on the pointer at its fitted
  size). The width is rounded up to a whole unit, a hundredth over, so the line measured again
  fits. The open text field already scrolled to the caret within the box; a hand-sized brick uses
  it as is.
- **Undo.** The history's fields gained `shape` and `handSized`: an undo of a resize clears the
  flag (it restored the size alone before).
- **Tests.** Unit: `fitBox` (one line, past 400, a wider box kept, the ellipse, the note, the
  limit), the selection widening and the hand-sized brick, the inspector, the creation of a note,
  the style byte, the tool bar. Rust: the chunk with both, the changes, the controller (a note and a
  hand-sized brick live and baked), the schema's limits and the migration. E2E:
  `board-note.spec.ts` (criteria 1, 2, 8, 10) and `board-fit.spec.ts` (3 to 7, 9); the shadow is
  checked against the board's own colour, as it darkens it by a few levels only. The ellipse test's
  clicked ellipse has a shorter text, as a long one now widens it.
