# Undo and redo: a page's own changes, step by step

- **Status:** Approved (Erik Tellier, 2026-12-08)
- **TODO.md item:** None.
- **Depends on:**
  - the live layer (`docs/specs/live-layer.md`, done), whose editing API makes every change,
    the undone ones included;
  - the selection, the text editing, the shell and the inspector (`selection.md`,
    `text-editing.md`, `interface-shell.md`, `inspector.md`, done), whose gestures make the
    steps.
- **Place in the plan:** third step of the interface (B): B1, the shell; B2, the inspector;
  **B3, undo and redo**.

## Objective

Every change made on the board is saved at once and seen by every page. A mistake, such as a
brick dragged too far, a fill pressed on the wrong selection or a deletion, can only be put
right by hand.

This step adds **undo** (Ctrl+Z) and **redo** (Ctrl+Maj+Z, or Ctrl+Y). Each page keeps the
history of its own changes, one **step** per action: a drag, a resize, a press in the
inspector, a duplicate, a deletion, a brick drawn, a text written. Undo puts back what the step
changed, and redo makes it again. Each is an ordinary change, saved and seen by every page
within 3 s.

P1 has no place for buttons: B3 adds the shortcuts only. The buttons come later, with a menu.

## Use cases

1. **A person undoes a mistake:** they drag a brick too far and press Ctrl+Z. The brick goes
   back where it was, at the next frame, on every page within 3 s, and it is selected.
2. **A person redoes:** after an undo, Ctrl+Maj+Z (or Ctrl+Y) makes the step again.
3. **A person undoes several steps:** each Ctrl+Z undoes the step before, back to the first of
   the visit, up to 100 steps.
4. **A person undoes a deletion:** the bricks come back with their fields, as new bricks, and are
   selected. A redo deletes them again.
5. **Two people work on the same brick:** A fills a brick in blue, then B moves it. A's undo
   puts the fill back and leaves the brick where B put it.
6. **A person writes a text:** while the text is open, Ctrl+Z is the field's own. Once it is
   closed, one Ctrl+Z puts back the whole text as it was before it was opened.

## Key functionality

1. **The steps.** Each action the page makes is one step, recorded once it ends:
   - **a drag** of the selection, from the press to the release (one step, however many
     frames moved it);
   - **a resize** by a handle, from the press to the release;
   - **an arrow key** pressed with a selection (one step a press);
   - **a deletion** (Delete, Backspace, or the inspector's Supprimer);
   - **a press in the inspector** (a fill, a border, a style, a size);
   - **a duplicate** (Ctrl+D or Dupliquer);
   - **a brick drawn** with Rectangle (a click or a drag);
   - **a text written**, from its opening to its closing (the text and the height it grew to).

   An action that changes nothing is not recorded: for example a click without a move, or a text
   opened and closed unchanged. A brick drawn and its first text are two steps.

2. **What a step keeps:** for each brick it touched, its fields before the step and after it
   (`null` where the brick did not exist, or no longer did). A brick is read once before its
   first change in the step and once at the step's end. A drag of 1 000 bricks keeps 2 000
   states, not one per frame.
3. **Undo** applies, in one `editor.apply`, for each brick of the step:
   - **a brick it changed:** an `update` setting the fields the step changed back to their
     values before it. Fields the step did not change are left alone. A field the step changed
     is put back even if another page changed it since (use case 5);
   - **a brick it created:** a `delete`;
   - **a brick it deleted:** a `create` with its fields before, under a new reference of the
     page; the brick comes back with a new id;
   - **a brick gone since** (deleted by another page): nothing.

   **Redo** does the same towards the states after the step.

4. **The bricks' keys follow them.** A brick deleted then brought back has a new reference,
   then a new id once baked. The history keeps, for each key it holds, the key the brick is known
   by now: the reference given at the re-creation, then the `#id` the editor gives for it
   (`BoardEditor.renamed`). The older steps then reach the brick brought back: undo a move,
   undo the deletion, undo the move before it.
5. **The stacks.**
   - An undo moves the step to the redo stack, and a redo moves it back.
   - A new step empties the redo stack.
   - The history holds the last 100 steps. Older ones are dropped.
   - It lives for the visit only: a reload starts with an empty history.
   - Only this page's own changes are recorded: the changes of the description (other pages,
     the bake) are not steps.
6. **The selection after:** the bricks of the step that exist after the undo or redo are
   selected, alone, and the inspector shows them. A text open closes first.
7. **The keyboard.**
   - **Ctrl+Z** undoes; **Ctrl+Maj+Z** and **Ctrl+Y** redo. They work with any tool, while the
     board has the keyboard (as Ctrl+D), and the browser's own action is prevented.
   - With a text open, they are the field's own: they undo the typing within the text, and
     nothing of the board.
   - During a gesture (a drag, a resize, a rectangle, a brick being drawn), they do nothing.
   - With nothing to undo or redo, they do nothing.
8. **Saved as every change:** an undo or a redo is one `editor.apply`, drawn at the next frame
   through the live layer, saved in batches of `MAX_BATCH`, and seen by every page within 3 s. A
   batch the API refuses is rolled back as any other (`live-layer.md`). Its step then stays
   where the undo or redo moved it.

## Technical requirements and design

### Front

- **History** (`apps/web/src/board/history.ts`): a class with no dependency on the renderer,
  unit tested.
  - `begin()` opens a step; `touch(key, before)` records a brick's state before its first
    change in the open step; `end(read)` closes it, reading each touched brick's state after
    (`fieldsOf`) and dropping the bricks unchanged. It records the step unless it is empty.
  - `undo(read)` and `redo(read)` give the changes to apply (`EditChange[]`) and the keys to
    select, and move the step between the stacks.
  - `alias(key, now)` and a `resolve(key)` through the editor's `renamed` keep the keys current
    (Key functionality 4).
  - `canUndo` and `canRedo`; at most 100 steps.
- **Recording** is done where the changes are applied, not in the editor. The editor also applies
  the description, and its API stays as it is:
  - `Selection`: a step from the press to the release of a drag or a resize, a step a key
    (arrows, Delete), and a step from the opening of a text to its closing;
  - the engine: a step for each inspector press, a duplicate and a brick drawn.

  Each calls `touch` before its `editor.apply`, with the state it already reads (`fieldsOf`).

- **The engine** (`board-engine.ts`): `undo()` and `redo()`, applying the history's changes
  through `editor.apply` (the re-created bricks' references from the page's own prefix), then
  `selection.selectOnly(keys)`. Ctrl+Z, Ctrl+Maj+Z and Ctrl+Y are added to its keys, handled
  before the selection's.
- **The stats** (`?stats`, section Édition et réseau): the steps that can be undone and redone
  (`data-stat="history"`, `data-undo`, `data-redo`).

### API and contracts

- None. An undo is an `update`, `create` or `delete` the API already takes.

## Tests and benchmark

- **Unit (web):**
  - the history: a step's states before and after, read once each; an empty step dropped; the
    changes of an undo and a redo, for an update, a creation and a deletion; only the fields
    the step changed; a brick gone since skipped; the keys followed through a re-creation and a
    bake; the redo stack emptied by a new step; 100 steps at most;
  - the selection's steps: one for a drag of several frames, one for a resize, one for an arrow
    key, none for a click; one for a text, from its opening to its closing;
  - the engine's keys: Ctrl+Z, Ctrl+Maj+Z and Ctrl+Y, none during a gesture or with a text open.
- **End-to-end:**
  - a brick drawn, moved, filled and deleted, then undone four times and redone four times,
    each drawn at the next frame, kept after a reload, and seen on a second page within 3 s;
  - use case 5: a second page moves the brick after the first page filled it, and the first
    page's undo puts back the fill and leaves the brick where the second page put it;
  - a text written then undone in one step, and Ctrl+Z inside an open text leaving the board
    alone.
- **Benchmark:** 1 000 bricks selected on 1 000 000, a fill pressed, then undo and redo
  alternated every frame for 10 s. The existing scenarios run with the history recording.

## Acceptance criteria

1. **Given** a history, **when** a step records the changes of several bricks over several
   applies, **then** it keeps each brick's state before its first change and after the last,
   and drops a step that changed nothing. — _unit (web)_
2. **Given** a step that updated, created and deleted bricks, **when** it is undone then redone,
   **then**:
   - the changes are an `update` of only the fields it changed, a `delete` of the bricks it
     created and a `create` of those it deleted;
   - a brick deleted since by another page is skipped;
   - the keys to select are those of the bricks that exist after.

   — _unit (web)_

3. **Given** a brick deleted, brought back by an undo, then baked, **when** an older step on it
   is undone, **then** it applies to the brick brought back, by its new `#id`. — _unit (web)_
4. **Given** 101 steps, or an undo then a new step, **when** the history is read, **then** it
   holds 100 steps, and the redo stack is empty after the new step. — _unit (web)_
5. **Given** the selection, **when** a drag of 30 frames, a resize, an arrow key, a click without
   a move, and a text typed then closed are made, **then** four steps are recorded, the drag as
   one. — _unit (web)_
6. **Given** a board of 1 000 bricks, **when** a brick is drawn, moved, filled and deleted, then
   Ctrl+Z pressed four times and Ctrl+Maj+Z four times, **then**:
   - after each press the board is drawn as it was at that step, at the next frame;
   - the bricks of the step are selected;
   - after a reload the board is as left;
   - a second page shows each step within 3 s.

   — _end-to-end_

7. **Given** two pages, **when** the first fills a brick, the second moves it, and the first
   presses Ctrl+Z, **then** the brick has its old fill at the second page's place, on both pages
   within 3 s. — _end-to-end_
8. **Given** a brick whose text is open, **when** text is typed and Ctrl+Z pressed, **then** the
   field undoes the typing and the board is unchanged. Once the text is closed, one Ctrl+Z puts
   back the text before it was opened. — _end-to-end_
9. **Given** 1 000 000 bricks loaded and 1 000 of them selected and filled, **when** undo and
   redo are alternated every frame for 10 s, **then**:
   - the median frame interval is at most 17 ms;
   - at most 1 % of the frames are dropped;
   - every undo and redo is drawn at the next frame;
   - the existing criteria hold with the history recording.

   — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 9 and the existing criteria, in Edge, on mains power, the
  display at 60 Hz.
- Live check: run `pnpm dev`, then open `http://localhost:4311/` in two windows. Then:
  - draw, move, resize, colour, duplicate, write and delete bricks;
  - undo and redo each step, and check that the other window follows within 3 s;
  - change a brick in the second window between two steps of the first, then undo in the first.

## Out of scope

- **Undo and redo buttons:** P1 has no place for them; they come with a menu.
- **Another person's changes:** a page undoes only its own.
- **A history kept across a reload**, or shared between pages.
- **Undo of the board's title** (the title card has its own field), of the view, of the
  selection alone, or of the tool chosen.
- **Merging steps,** such as several arrow presses into one.

## As built

Where the build departs from the design above, the departures in short:

- **The history wraps the editor:** `History implements SelectionEditor`. The Selection takes it
  as its editor, and the engine applies its inspector presses, duplicates and bricks drawn
  through `history.apply`. Every change of the page is thus recorded with no `touch` call at
  each place: a brick's state before is read by `apply` the first time it meets the brick in the
  open step. `begin()` and `end()` are optional members of `SelectionEditor`, called by the
  Selection at the press and release of a drag or a resize, and at the opening and closing of a
  text. An `apply` outside an open step is a step on its own (an arrow, a deletion, a press, a
  duplicate, a brick drawn). An undo or a redo goes straight to `BoardEditor.apply`, so it is
  not recorded.
- **`undoCount` and `redoCount`**, not `canUndo` and `canRedo`: the stats show the counts.
- **The keys followed** (`resolve`) go through the re-creations and the bakes in any order, as
  many times as they happened: a brick drawn here (a reference), baked to an id, deleted, brought
  back by an undo (a new reference), baked again. Found by the end-to-end test: following the
  re-creations, then the bake once, lost the brick at the redo of its text.
- **An inspector press while a text is open** joins the text's step: undone with it in one
  Ctrl+Z. **A duplicate closes the text first**, so the copy is its own step.
- **The engine's keys** (Ctrl+Z, Ctrl+Maj+Z, Ctrl+Y, none during a gesture or with a text open)
  are not unit tested: the engine needs WebGL. The end-to-end tests cover them.
- **The end-to-end test of criterion 6** also writes a text (five steps undone and redone, not
  four), and has a timeout of 120 s: each state is awaited in the database and on the second
  page.
- **Bench, 2026-12-08 (Edge):** undo-redo 9, a fill undone and redone every frame on 1 000
  selected: 546 undos and redos, every one drawn at the next frame, 0.2 % dropped, median
  17.5 ms. That run every scenario (B1 and B2 included) had a steady median of 17.5 to 17.7 ms
  and a p95 of 18 ms, with 0 to 1.5 % dropped: the display then refreshed at about 57 Hz
  (566 frames in 10 s), where the same scenarios gave 16.7 ms at 10:44. The median of 17 ms is
  to be checked again at 60 Hz.

- **What an undo or a redo takes away comes back as it was when it went**, not as its step recorded it: the size and the
  text the server gives a formula, or another page's change, are in no step. A plot undone then redone came back 80
  wide instead of 320. What the server answers once the brick is gone (undone or deleted while it wrote it) is kept
  for the turn that makes it again.

- **What an undo of 1 000 bricks reads, 2026-12-23.** The fields a step changed are looked for once, at its first
  undo, and kept with it (its two states never change where the brick is there in both). The inspector is read once
  an undo, after its bricks are selected, not also after its change. An update's own fields alone are checked, not
  the 45 a brick has. On a busy PC, in turn: 9.6 to 12.9 ms of the page's work a frame before, 6.9 to 7.8 ms after
  (median frame 11.1 ms, then 5.6 ms). The code of 0.4.0 measured the same day was as slow as that of the day: the
  figures of 2026-12-20 were of a calmer PC.

## Open questions

1. **Where the buttons go.** Decided: shortcuts only for B3; P1 stays as it is.
2. **Another page's change in between.** Decided: an undo puts back the fields the step changed,
   even if another page changed them since; the other fields are left; a brick deleted since is
   skipped.
3. **The selection after an undo or a redo.** Decided: the bricks of the step that exist after,
   selected alone.
4. **A brick drawn and its first text.** Decided: two steps (the drawing, then the text), so
   that one Ctrl+Z after typing takes away the text and keeps the brick.
5. **The history's depth.** Decided: 100 steps, for the visit.
