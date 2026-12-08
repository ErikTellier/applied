# Copy, cut and paste: bricks through the clipboard

- **Status:** Approved (Erik Tellier, 2026-12-08)
- **TODO.md item:** None.
- **Depends on:**
  - the selection and the inspector's duplicate (`docs/specs/selection.md`, `inspector.md`,
    done): the bricks copied are the selection's, and a paste makes bricks as a duplicate does;
  - the history (`docs/specs/undo-redo.md`, done): a paste and a cut are one step each;
  - the text editing (`docs/specs/text-editing.md`, done), whose field keeps its own clipboard.
- **Place in the plan:** second step of the polish, after the HTML texts (`html-texts.md`).

## Objective

Ctrl+D duplicates the selection in place, but nothing else moves bricks from one place to
another: no copy, no cut, no paste. On a whiteboard these are the first keys a person tries, to
reuse a group of bricks elsewhere on the board, or in another tab.

This step adds **Ctrl+C**, **Ctrl+X** and **Ctrl+V** for bricks, through the system clipboard.
A paste puts the bricks under the pointer, keeping their layout. A text copied from elsewhere
(a document, an email) is pasted as a new brick holding that text.

## Use cases

1. **A person copies a group of bricks:** they select it, press Ctrl+C, move the pointer
   elsewhere and press Ctrl+V. The copies appear under the pointer, laid out as the originals,
   selected, on every page within 3 s.
2. **A person moves bricks far away:** Ctrl+X takes them away, Ctrl+V puts them under the
   pointer, after a zoom or a pan if needed.
3. **A person pastes several times:** each Ctrl+V makes a new set of copies under the pointer.
4. **A person copies in one tab and pastes in another:** the clipboard is the system's, so it
   works across tabs and windows of the board.
5. **A person pastes a text from elsewhere:** a brick appears under the pointer with that text,
   sized to it, selected.
6. **A person changes their mind:** one Ctrl+Z takes away a paste, or puts back what a cut
   took.

## Key functionality

1. **Copy (Ctrl+C):** with the Selection tool and bricks selected, their fields (place, size,
   fill, border, style, text, text size) go to the system clipboard, in their drawing order. At
   most `MAX_SELECTED` (1 000), as the selection holds. Nothing changes on the board. With
   nothing selected, Ctrl+C does nothing.
2. **Cut (Ctrl+X):** a copy, then the bricks deleted, as the Delete key does. The deletion is
   one step of the history.
3. **Paste (Ctrl+V):**
   - **bricks** copied from the board: the copies are created with new references of the page,
     their layout kept, the centre of their bounding box under the pointer when it is over the
     board, at the view's centre otherwise. They are drawn over every brick (created last),
     selected alone, and make one step of the history;
   - **a text** from elsewhere (the clipboard holding no bricks): one brick of the size a click
     with Rectangle draws (176 × 72), its text the clipboard's (cut at 500 code points, as a
     text written), its height grown to show it (`textHeight`, as when writing), centred under
     the pointer, selected alone. A text of spaces alone pastes nothing;
   - a paste that would put a brick outside the board's extent is shifted to fit within it,
     the layout kept.
4. **The format:** the clipboard's `text/plain` holds a JSON document marked as bricks:
   `{"type": "applied/bricks", "version": 1, "bricks": [...]}`, each brick its fields. A paste
   reads it back through the contracts' `parseFields`: a document not marked, or a brick it
   refuses, is not bricks (a refused brick is left out; a document with none left is pasted as
   text). Pasted into another application, the bricks are this JSON text.
5. **The keyboard:**
   - the browser's own `copy`, `cut` and `paste` events, received while the board has the
     keyboard (the canvas focused). They give the clipboard without a permission prompt. Ctrl+C,
     Ctrl+X and Ctrl+V are never prevented by the board's keys, so the events fire;
   - with a text open, they are the field's own: they copy, cut and paste within the text, and
     nothing of the board;
   - during a gesture (a drag, a resize, a rectangle, a brick being drawn), they do nothing;
   - with the Rectangle tool, a paste works as with Selection and switches back to Selection.
6. **Saved as every change:** a paste is one `editor.apply` of creations, a cut one of deletions:
   drawn at the next frame, saved in batches of `MAX_BATCH`, seen by every page within 3 s.

## Technical requirements and design

### Front

- **`clipboard.ts`** (new), pure, unit tested:
  - `toClipboard(bricks)`: the JSON document of the bricks, in their drawing order;
  - `fromClipboard(text)`: the bricks of a document, or `undefined` when it holds none;
  - `pasted(bricks, at, ref)`: the creations placing them, the centre of their bounding box at
    `at`, shifted within the board's extent;
  - `pastedText(text, at, ref, measure)`: the creation of a brick holding a text, or none for a
    text of spaces.
- **The engine** (`board-engine.ts`): `copy()`, `cut()` and `paste(text)`, through
  `history.apply` for the creations and `Selection.deleteSelected()` for the cut. The bricks
  pasted are selected alone (`selectOnly`).
- **The controls** (`board-controls.ts`): `copy`, `cut` and `paste` listeners on the canvas,
  calling the engine and preventing the browser's default when the engine handled the event.
- **No change** to the contracts, the API or the editor.

### API and contracts

- None. A paste is a `create`, a cut a `delete`, which the API already takes.

## Tests and benchmark

- **Unit (web):**
  - `toClipboard` then `fromClipboard` give the same bricks; a text not marked, a wrong version,
    a brick refused by `parseFields`, broken JSON;
  - `pasted`: the layout kept, the centre under the point, shifted within the extent near its
    edge, the drawing order kept;
  - `pastedText`: the size and the grown height, a long text cut at 500, spaces alone giving
    nothing.
- **End-to-end:**
  - three bricks selected, Ctrl+C, the pointer moved, Ctrl+V: three copies under the pointer,
    the same layout and fields, selected, saved, seen by a second page within 3 s; Ctrl+V
    again: three more; one Ctrl+Z takes the last three away;
  - Ctrl+X: the bricks gone; Ctrl+V elsewhere: back, with new ids; Ctrl+Z twice puts them back
    where they were;
  - copied in one page, pasted in a second;
  - a text in the clipboard pasted as a brick with that text;
  - with a text open, Ctrl+V pastes into the field and creates no brick.
- **Benchmark:** 1 000 bricks selected on 1 000 000, copied, then pasted: the frames around the
  paste, every copy drawn at the next frame.

## Acceptance criteria

1. **Given** bricks, **when** they are written to the clipboard and read back, **then** the same
   bricks come back in the same order; a text not marked as bricks, of another version, or
   whose bricks are all refused gives none. — _unit (web)_
2. **Given** bricks and a point, **when** they are placed for a paste, **then** the layout is
   kept, the centre of their bounding box is at the point, and they lie within the board's
   extent. — _unit (web)_
3. **Given** a text from elsewhere, **when** it is placed for a paste, **then** one brick of
   176 units wide holds it, cut at 500 code points, its height that of its lines; spaces alone
   give none. — _unit (web)_
4. **Given** bricks selected, **when** Ctrl+C then Ctrl+V are pressed with the pointer elsewhere,
   **then** the copies lie under the pointer with the same fields and layout, are selected, are
   saved, and a second page shows them within 3 s; one Ctrl+Z takes them away. — _end-to-end_
5. **Given** bricks selected, **when** Ctrl+X then Ctrl+V are pressed, **then** they are gone,
   then back under the pointer; two Ctrl+Z put them back as they were. — _end-to-end_
6. **Given** two pages, **when** bricks are copied in the first and pasted in the second,
   **then** the second makes the copies. — _end-to-end_
7. **Given** a text in the clipboard, **when** Ctrl+V is pressed over the board, **then** a brick
   holding it is created under the pointer; with a text open, Ctrl+V pastes into the field and
   creates no brick. — _end-to-end_
8. **Given** 1 000 000 bricks loaded and 1 000 of them copied, **when** they are pasted, **then**
   the 1 000 copies are drawn at the next frame, at most 1 % of the frames around the paste are
   dropped, and the existing criteria hold. — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 8 and the existing criteria, in Edge, on mains power, the
  display at 60 Hz.
- Live check: run `pnpm dev`, open `http://localhost:4311/` in two windows. Then:
  - copy a group, paste it elsewhere, several times; undo each paste;
  - cut a group and paste it far away, after a zoom;
  - copy in one window, paste in the other;
  - paste a text copied from another application;
  - with a text open, copy and paste within it.

## Out of scope

- **A menu or buttons** for copy, cut and paste: P1 has no place for them; they come with a
  menu, as undo and redo.
- **Images and files** pasted on the board.
- **Rich text or HTML** pasted: only the plain text is read.
- **Bricks pasted into another application** in a richer form than their JSON (an image, a
  table).
- **Paste in place** (Ctrl+Maj+V at the bricks' own place): Ctrl+D covers that need.

## As built

- **`clipboard.ts`** as designed: `toClipboard`, `fromClipboard`, `pasted`, `pastedText`. `pasted`
  shifts the group so every brick's corner lies within `[-BOARD_EXTENT, BOARD_EXTENT -
MAX_BRICK_SIDE]`, the bound the contracts set on a place. `drawingOrder` is now exported by
  `inspector-edits.ts` for `toClipboard`.
- **The engine:** `copy()` and `cut()` give the clipboard's text, or `undefined` during a gesture
  or with nothing selected (the browser then copies as usual). `paste(text)` closes an open text
  first, pastes at most `MAX_SELECTED` bricks, applies them through `history.apply` (one step),
  switches Rectangle back to Selection, and selects the copies alone. The point is the board
  point under the last pointer move over the canvas, else the view's centre.
- **The keys:** the engine's Ctrl branch leaves `c`, `x` and `v` to the browser, so its `copy`,
  `cut` and `paste` events fire on the focused canvas; `board-controls.ts` writes or reads
  `text/plain` and prevents the default only when the engine handled them.
- **Tests:** `test/board/clipboard.spec.ts` (criteria 1 to 3), the clipboard events in
  `board-controls.spec.ts`; `apps/e2e/tests/board-copy-paste.spec.ts` (criteria 4 to 7, with the
  keyboard, the clipboard Chromium's own); `copy-paste.md 8` in `apps/e2e/bench/board.bench.ts`,
  the copy and the paste sent as the browser's events.
- **Bench (Edge, 2026-12-08):** 1 000 copied then pasted on 1 000 000: median 16.7 ms, p95
  16.8 ms, 1 of 598 frames dropped (0.2 %); the paste takes 16.6 ms in its event, the frame after
  it 16.7 ms, the 1 000 copies drawn at the next frame. The other criteria held, except the
  opening ones (11, 12 warm, 13), which failed the same way in the runs before this step that
  day.

## Open questions

1. **Where a paste goes.** Decided: centred under the pointer when it is over the board, at the
   view's centre otherwise.
2. **The clipboard's format.** Decided: JSON in `text/plain`, marked as bricks.
3. **A text from elsewhere.** Decided: pasted as one brick holding it.
