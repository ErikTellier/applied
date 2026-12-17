# Lock: an object that stays put

- **Status:** Built (see As built)
- **Depends on:**
  - the selection, the marquee and the inspector (`docs/specs/selection.md`,
    `docs/specs/inspector.md`, done);
  - groups and rotation (`docs/specs/groups.md`, `docs/specs/rotation.md`): a group locks whole,
    a locked object does not turn.
- **Place in the plan:** the fifth of the seven engine features in the order asked on 2026-12-10.
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "5. Lock".

## Objective

A board has things that must not move while the rest is worked on: a template's lanes, a
background picture, a legend. Every tool of the kind lets a person **lock** them. This step adds a
lock on bricks, arrows and groups: a locked object cannot be moved, resized, turned, edited or
deleted, a marquee passes over it, and a click shows it with one action, Unlock.

It costs one bit per brick in the chunk.

## Use cases

1. **A person locks a template:** the three lanes selected, Ctrl+Shift+L; a marquee over the lanes
   now selects only the notes on them.
2. **A person clicks a locked lane:** it shows a grey frame, no handles, and a small card "Locked ·
   Unlock"; a drag from it draws a marquee.
3. **A person unlocks:** Unlock on that card, or Ctrl+Shift+L, or the padlock in the inspector.

## Key functionality

1. **Locking.** Ctrl+Shift+L, or the padlock button in the inspector's actions, toggles the lock of
   the selection (all locked if any is not). One history step.
2. **A locked object:**
   - is not moved by a drag, the arrow keys, a resize or a turn; is not changed by the inspector
     (its look rows are hidden); its text is not opened by a double click; Delete and Cut skip it;
   - is not taken by a marquee; a press on it that drags starts a marquee, as on the empty board;
   - is selected by a click alone: a grey frame, no handles, the card "Locked · Unlock" below it;
     the inspector shows its name, "locked", Unlock, Duplicate (Delete greyed);
   - shows a small padlock at its top-right corner while the pointer is over it;
   - can still be copied (the copy is not locked), have arrows drawn to it, and take an order.
3. **Groups and frames:** a locked group is locked whole; a locked frame is locked with all it holds,
   at any depth (changed on 2026-12-17: what lay inside could be worked on before).
4. **Arrows** can be locked as bricks are: a locked arrow keeps its ends and bends.

## Technical requirements and design

### Data and API

- **`brick.locked`**, **`arrow.locked`** and **`board_group.locked`**, 0 or 1, NOT NULL DEFAULT 0,
  in their change tables; `locked` is a field of their changes.
- **The server** refuses (400) a change to a locked object other than one that unlocks it, so a
  second page cannot move what the first locked; an update that unlocks may change nothing else.
- **The chunk** (format 13): the paint byte's bit 6 marks a locked brick (bits 6–7 are free); the
  arrows' snapshot (format 7) gains a flag. Earlier formats read unlocked.

### Front

- **`selection.ts`:** a locked member found by `brickAt` is selected alone and starts no drag;
  `bricksWithin` and `arrowsWithin` skip locked objects; the drag, resize, turn, delete, cut and the
  inspector's edits filter them out.
- **Overlay:** the grey frame, the corner padlock on hover, the "Locked · Unlock" card (a small
  React card placed under the frame, as the size label is).
- **History:** a step that would change a locked object (an undo of a move made before the lock)
  is applied up to that object and stops there, so the board and the server agree; the lock is an
  ordinary field otherwise.

### Performance

- One bit per brick, one per arrow; one test per object in the marquee and the press.

## Tests and benchmark

- **Unit (contracts):** the bit round-trips, earlier formats unlocked.
- **Unit (web):** selection with locked objects (click, drag, marquee, delete); the inspector's
  state; history across a lock.
- **Integration (server):** a change to a locked object refused; unlocking accepted.
- **E2E:** lock by keys and by the inspector; a drag does not move it (positions after a reload);
  a marquee skips it; Unlock on the card.
- **Bench:** no new scenario; the marquee scenario against its baseline.

## Acceptance criteria

1. A locked object cannot be moved, resized, turned, edited or deleted, by any gesture or key.
2. A marquee passes over it; a click selects it with Unlock.
3. The lock is saved, undone, and enforced by the server.
4. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- Locks per person (with collaboration).
- Locking the whole board (read-only mode).

## Open questions

1. **Locked objects take no marquee and no drag**, as in Miro and Excalidraw; a click still
   selects them, to unlock and copy them.
2. **The server enforces the lock**, so a later collaborative step needs nothing more.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed, to be built one after another in the order above.

## As built

- **The data:** `brick.locked` and `arrow.locked`, and the same in their change logs (migration
  `20261223000000_lock.sql`). There is no `board_group` table (groups are their members' ids,
  `groups.md`), so a group is locked when its members are: locking a group locks each of them, and
  a press on a member of a group with one locked member treats the whole group as locked. The chunk
  is format 13 (the paint byte's bit 6), the arrows' snapshot format 7 (the style byte's bit 5);
  formats 12 and 6 read unlocked. The GPU instance keeps the bit in its fill byte, which the shader
  masks.
- **The server** compares values rather than the fields named: a page sends a brick's or an arrow's
  fields whole, so the update is written, read back, and refused (400, "Brick 4 is locked.") when
  anything other than the lock changed. A locked brick also takes a new **order**, as the spec lets
  a locked object be brought forward or back; an arrow has no order.
- **Deleting a brick a locked arrow is anchored to** frees that arrow's end, as for any arrow: the
  editor sends it as unlock, the ends freed, lock again, in the same batch and step, so the server
  takes it and the arrow stays locked.
- **The "Locked · Unlock" card** is the inspector's: its head shows the name and "Locked", a row
  with the padlock, "Locked" and Unlock replaces the look rows, and the actions row has a padlock
  button (Lock or Unlock, Ctrl+Shift+L) beside Duplicate and Order; Delete is greyed, its title
  saying why. No card floats under the frame: the inspector already sits beside every selection.
  The size label under a locked brick is not shown, nor the handles, the rotation handle, a group's
  handles or an arrow's grips; the frame is grey (#9CA3AF).
- **The padlock on hover** is drawn on bricks (at the top-right corner of the box holding the brick
  turned), not on arrows.
- **The selection:** a press on a locked object starts a marquee; released without a drag, it
  selects that object alone. The marquee and the arrows' `arrowsWithin` pass over locked objects.
  A selection holding locked and free objects (made before part of it was locked) moves, nudges
  and deletes the free ones only; Delete keeps the locked ones selected. Ctrl+G and Ctrl+Shift+G
  do nothing on a selection holding a locked object, and the inspector shows no Group button then.
  Copies (Duplicate, paste) are never locked.
- **History:** an undo or a redo skips the changes that would touch a locked object other than its
  lock or its order, and applies the rest, rather than stopping at that object: the board and the
  server still agree. The lock itself is undone and redone as any field.

### A frame locks what it holds (2026-12-17)

Asked by the user, who locked a layer and could still move what was in it.

- **The lock is read, not written:** only the frame's own `locked` is set. A brick is locked when it or a
  frame around it is (`BoardEditor.locks`), so unlocking the frame gives back the locks its children had.
  An arrow is locked too when both its ends are on bricks that locked frames hold.
- **Unlock on an object inside** (its card, Ctrl+Shift+L) unlocks the frames that keep it locked as well.
- **The layers:** the padlock of a row locked by its frame stays shown, fainter. A press on it locks that
  object on its own.
- **A locked frame takes nothing in:** a brick dropped over it, or its row on the frame's, stays where its
  parent was. What it holds keeps its place when a frame around it moves or is laid out again.
- **The agents** are held to the same rule: a change to what a locked frame holds is left undone and said
  so, and adding to it is refused.
- **The server** still refuses a page's changes by the object's own lock alone. The page checks the
  frames: a batch may unlock a frame and change what it holds in any order.
