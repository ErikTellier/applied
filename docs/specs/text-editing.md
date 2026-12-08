# Editing a brick's text

- **Status:** Approved (Erik Tellier, 2026-12-08)
- **TODO.md item:** None.
- **Depends on:** the selection (`docs/specs/selection.md`, done), which picks the brick, and the
  live layer (`docs/specs/live-layer.md`, done), through whose editing API every change goes.
  Fourth step of the V0 (a board close to eraser.io): A1, the brick's model; A2, the live layer;
  A3, the selection; **A4, the text**.

## Objective

A person can select, move, resize and delete bricks, but not write in them: a brick's text comes
from the seed or the console. This step lets a person **write a brick's text on the board**: a
double click on a brick, or Enter on a brick selected alone, opens its text for editing, with the
caret, the selection of characters, copy and paste, accents and input methods the browser gives
any text field; the text is drawn live on the page, saved as typed, seen by the other pages. A
line break starts a new line. A text that no longer fits makes the brick taller.

## Use cases

1. **A person writes in a brick:** a double click on it, or Enter while it is selected alone,
   opens its text, all of it selected; typing replaces it, the caret and the selection behave as
   in any text field; Escape, Ctrl+Enter or a click elsewhere closes it.
2. **A person writes several lines:** Enter starts a new line, drawn so once the text is closed.
3. **A person writes more than the brick holds:** the brick grows downward line by line as the
   text needs, its width kept.
4. **Another person watches:** the text changes on their page as it is typed, within 3 s.

## Key functionality

1. **Opening the text.** A double click on a brick selects it alone and opens its text; Enter
   does it for a brick selected alone (nothing for several, or none). The whole text is selected,
   so typing replaces it; an empty brick shows the caret alone, centred. Below the bricks' level
   (1/64 px per unit) nothing opens.
2. **Drawn while edited** (the design's "Texte en édition", `.design/project/Brique.dc.html`):
   the brick keeps its fill and corners, its border drawn 1.5 px `#2563EB` in place of its own;
   no frame, handles or size label; the text in Inter, `#1D2128`, at its size and the view's
   zoom, centred as at rest; the characters selected on `#CFDDFB`; the caret `#2563EB`. The
   brick's own drawn text is hidden while the field shows it.
3. **Typing.** The browser's own text field does the editing (caret, arrows, Home and End,
   selection with the mouse and Shift, double click on a word, Ctrl+A, copy, cut, paste as plain
   text, its own undo within the editing, accents and input methods). The text holds at most
   500 characters (code points): what goes beyond is cut, as the contract cuts nothing but
   refuses it.
4. **Lines.** Enter inserts a line break. At rest, a brick's text keeps its line breaks: each
   line is wrapped at word boundaries in the brick's width as now, an empty line kept as a gap
   (`docs/specs/brick.md`, Key functionality 1, changes so). A text without a line break lays
   out as today.
5. **Growing.** While editing, when the text needs more lines than the brick holds, the brick's
   height grows to hold them (its lines times the line height, plus the padding), its top edge
   in place, up to 2 047 units; past that, the text is cut with "…" at rest as now. It never
   shrinks below the height it had when the text opened, and does not shrink back while the text
   is open (a line deleted leaves the room). The height needed is the one the board's own
   layout gives, so the text at rest shows every line the field showed.
6. **Saving.** Each change of the text (and of the height) is one `apply` of the editing API,
   drawn at the next frame and saved as any change is (ten times a second, the last state of
   each brick): the other pages show it within 3 s. Closing saves nothing more.
7. **Closing.** Escape, Ctrl+Enter, a press outside the brick on the board or the page, or the
   window losing focus close the text; the brick stays selected alone (Escape again empties the
   selection). An empty text is kept empty.
8. **Moving the view while editing.** The wheel scrolls, Ctrl and the wheel zoom, Space is a
   space (it does not drag the view while editing); the middle button drags the view. The field
   follows the brick at every frame, its font scaled with the zoom.
9. **The others' changes.** A brick being edited keeps the text typed here: the others' changes
   to its text are overwritten by the next save (the last saved wins, as the live layer says);
   their move or resize of it is followed. A brick another page deletes closes its text.
10. **Keys.** While the text is open, the board's keys (Delete, Backspace, the arrows, Escape as
    "empty the selection", Space as "drag the view") go to the text, not to the selection.

## Technical requirements and design

### Front

- **The field** (`text-editor.ts`): one `<textarea>` over the canvas, positioned at the brick's
  text box on the screen (the brick's rectangle less the padding, `TEXT_PADDING` × zoom), its
  height that of its lines, centred vertically in the box as the board centres a text; Inter at
  `TEXT_SIZES[textSize] × zoom` px, `line-height` as `LINE_HEIGHT_RATIO`, `text-align: center`,
  `white-space: pre-wrap`, no border, padding, resize handle, outline nor background;
  `caret-color: #2563EB`; `::selection` `#CFDDFB`; `spellcheck` off. It is moved, and its font
  size set, only when the view or the brick changed. It takes the keyboard while open; the
  canvas takes it back once closed.
- **Wrapping alike:** the field wraps with the browser's measures, the board with the font's
  (`text-layout.ts`); they may differ by a fraction of a word. The board's layout decides: the
  height grown, and the lines at rest, are the layout's. The field's own scroll is hidden.
- **The brick held live while edited:** opening the text puts the brick in the live layer (its
  baked copy hidden) without a change to save (`BoardEditor.hold(key)`), so its drawn text can be
  hidden (`BoardTexts.updateLive` leaves out the brick being edited) and its border drawn by the
  selection's overlay (the editing state of `selection-overlay.ts`). Closing releases it: it
  leaves the live layer as any live brick does once baked, or at once when nothing changed.
- **Layout with line breaks** (`text-layout.ts`): the text split into paragraphs at `\n`, each
  wrapped as a text is now, the lines that do not fit cut, the last ending in "…";
  `textHeight(text, textSize, width, measure)` gives the height a text needs. The chunk format,
  the API and the bake keep the text as it is (a line break is one character).
- **Selection** (`selection.ts`): an `editing` state beside the gestures; a double click (two
  presses within 400 ms and 4 px, on the same brick) and Enter open it; while it is open the
  pointer's press outside the brick closes it before doing what it does.
- **Controls** (`board-controls.ts`): the wheel over the field goes to the board; the keys typed
  in the field stay the field's, but for Escape and Ctrl+Enter, which close it.

### API

No change: a text with line breaks already passes the contract (`parseChanges`), the database
keeps it, the bake writes it.

### Tests and benchmark

- Unit (web): the layout with line breaks and empty lines, the height needed; the selection's
  opening and closing (a double click, Enter, Escape, Ctrl+Enter, a press outside); the text cut
  at 500 code points; the brick held and released.
- End-to-end: the field drawn at the brick's place, its border and colours; a text typed with a
  line break and a brick grown, drawn so after closing, after a reload, and on a second page
  within 3 s; the board's keys not acting while typing.
- Benchmark: on a million bricks loaded, a character typed every frame for 10 s into a brick
  zoomed at 100 %, the text growing the brick.

## As built

Where the build departs from the design above, the departures in short:

- The double click is the browser's own `dblclick` (its system delay and distance), not a rule
  of 400 ms and 4 px of the selection's: `BoardControls` hands it over, the left button alone,
  Space up. A double click selects the brick alone and opens it.
- `Selection.write(text, measure)` cuts the text and applies it, with the height when
  `textHeight` passes the brick's; it returns the text kept, which the field takes back when it
  was cut. A press on the edited brick leaves the field the caret's; a press elsewhere closes
  the text, then does what it does.
- The brick held live is put in the live layer at `seq` 0 (`BoardEditor.hold`), the drawn text
  hidden by `LiveLayer.edited`; `release` takes it out at once when nothing was sent, else it
  leaves once baked, as any live brick.
- The edited brick's border is drawn by the overlay at `max(1.5 px, its own border × zoom)`,
  inside its edge, over its own.
- The wheel over the field is sent on to the canvas as a new `WheelEvent`; the field's keydown
  closes on Escape and Ctrl+Enter (Meta+Enter too).
- The end-to-end helpers creating and reading the tests' bricks moved to
  `apps/e2e/support/test-bricks.ts`, shared by the selection's tests and the text's.
- The bench types by setting the field's value and sending an `input` event every frame (as the
  browser does for a key), cut back from 480 to 400 characters to stay under 500.

## Acceptance criteria

1. **Given** a text with line breaks, empty lines and long lines, **when** it is laid out in a
   brick, **then** each line break starts a line, an empty line is a gap, each paragraph wraps
   at word boundaries within the padding, the last line shown ends in "…" when some do not fit,
   and a text without a line break lays out as before. — _unit (web)_
2. **Given** a text, a size and a width, **when** the height it needs is asked, **then** it is
   its lines times the line height plus twice the padding, at least the least side (40), at most
   2 047. — _unit (web)_
3. **Given** a brick selected alone, **when** it is double clicked, or Enter is pressed, **then**
   its text opens all selected, the brick is held live without a change sent; with several
   selected, Enter opens nothing; Escape, Ctrl+Enter or a press outside close it, the brick
   staying selected. — _unit (web)_
4. **Given** an open text, **when** characters are typed, **then** each change is one `apply`
   of the text (and of the height when it grows, never below the height at the opening), and a
   text past 500 code points is cut there. — _unit (web)_
5. **Given** a board of 1 000 bricks at zoom 100 %, **when** a brick is double clicked, **then**
   the field shows its text at its place, centred, its border `#2563EB`, its text selected on
   `#CFDDFB`, no frame nor handles, its drawn text hidden. — _end-to-end_
6. **Given** that board, **when** a text of two lines and more lines than the brick holds is
   typed, then the text closed, **then** the brick is drawn grown with every line at the next
   frame, still so after a reload, and a second page shows it within 3 s. — _end-to-end_
7. **Given** an open text, **when** Delete, Backspace, the arrows and Space are pressed, **then**
   they edit the text, the brick is neither deleted nor moved, the view not dragged. —
   _end-to-end_
8. **Given** 1 000 000 bricks loaded, **when** a character is typed every frame for 10 s, the
   brick growing, **then** the median frame interval is at most 17 ms, at most 1 % of the frames
   are dropped, each change drawn at the frame after it. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 8, and the selection's, the live layer's and the brick's
  criteria, in Edge, on mains power.
- Live check: `pnpm seed --count 10000`, `pnpm dev`, open `http://localhost:4311/`: double click a
  brick, type, Enter, type past its height, accents, paste, Escape; Enter on a selected brick;
  scroll and zoom while typing; a second window shows the text within 3 s.

## Out of scope

- Typing on a selected brick without opening it first (a key replacing its text); creating a
  brick by a double click on the empty board: the creation step.
- Rich text (bold, links, lists), text alignment, text size and colour: the inspector.
- Undo and redo across editions (the field's own undo works while it is open).
- Shrinking a brick to its text, growing its width; text on the other shapes; touch screens.

## Open questions

1. **What the double click selects.** The design shows a word selected. Options: the whole text
   (typing replaces it; Figma, Miro); the caret where the click is (Excalidraw, eraser.io); the
   word clicked. Decided at approval: the whole text, the same for Enter and the double click.
2. **Shrinking back.** Decided at approval: the brick never shrinks while edited nor at closing
   (the room stays, the person resizes it).
3. **The caret's width.** The design draws a 1.5 px caret; a text field's caret is the browser's
   (1 px), only its colour can be set. Decided at approval: the browser's caret, in `#2563EB`.
