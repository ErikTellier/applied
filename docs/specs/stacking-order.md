# Stacking order: forward, backward, to the front, to the back

- **Status:** Built. Since 2026-12-16 frames and bricks share one order and a brick knows its frame:
  `layouts-without-limits.md`, step 2.
- **Depends on:**
  - the depth buffer's ranks (`docs/specs/brick.md`, `apps/web/src/board/depth.ts`, done): the order
    becomes a stored value in place of the chunk and the id;
  - frames (`docs/specs/frames.md`, done): frames stay behind every other brick;
  - the inspector's Order button (`docs/specs/inspector.md`, shown as "Coming soon");
  - the pencil (`docs/specs/pencil.md`): strokes take part in the order.
- **Place in the plan:** the second of the seven engine features in the order asked on
  2026-12-10.
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "2. Stacking order".

## Objective

Today the board draws a later brick over an earlier one, and two bricks of different chunks in the
order of their chunks: nobody chose it, and nobody can change it. Every tool of the kind lets a
person put a box in front of another, or a background behind everything. This step stores an
**order** with every brick and gives the four commands: bring forward, send backward, bring to the
front, send to the back.

It stays fluid at 1 000 000 bricks: a change of order is one field of one brick; nothing else is
renumbered or rebaked, except, rarely, the whole board once its orders are used up (open question
1).

## Use cases

1. **A person puts a note over a box:** the note was drawn first and is hidden; Ctrl+Shift+] brings
   it to the front.
2. **A person sends a picture back:** a large rectangle used as a background is sent to the back
   with Ctrl+Shift+[, behind every brick but the frames.
3. **A person steps through a stack:** three overlapping cards; Ctrl+] on the lowest brings it over
   the middle one, a second press over the top one; a third press changes nothing and the menu
   greys "Bring forward".
4. **Undo of a delete:** a brick deleted and brought back by Ctrl+Z comes back at its place in the
   stack, no longer on top.

## Key functionality

1. **The commands.** Bring to front (Ctrl+Shift+]), Bring forward (Ctrl+]), Send backward (Ctrl+[),
   Send to back (Ctrl+Shift+[), on the selection; in the menu of the inspector's Order button, each
   with its keys; an entry that would change nothing is greyed.
2. **Forward and backward** move the selection past the next object it overlaps above (or below),
   not past the next object of the board, so every press shows a change.
3. **Several selected** keep their order among themselves; the set moves as one.
4. **What takes part:** every brick (boxes, ellipses, diamonds, notes, free texts, strokes, and
   later images and icons) shares one order. Frames keep their band behind every other brick and
   are ordered among themselves; arrows stay above every brick.
5. **New, pasted and duplicated** objects go on top, as today; a paste keeps the copied objects'
   order among themselves; an undo puts a brick back at its order.
6. **Saved with the board**, undone and redone step by step.

## Technical requirements and design

### Data and API

- **`brick.ord`**, an INTEGER from 0 to 2^22 - 1, NOT NULL, and in `brick_change`. The migration
  numbers every brick in today's drawing order (chunk after chunk, then id), every other integer
  (0, 2, 4…), so the board looks the same and a free order lies between any two. New bricks take
  the top + 2. `meta.top_ord` and `meta.bottom_ord` keep the ends.
- **Changes:** `order` is a field of `create` (the server gives the top + 2 when it is missing) and
  of `update`. The front sends the order it chose; the server checks the range only (two bricks may
  share an order: the id then decides).
- **Choosing an order:** to the front, the top + 2; to the back, the bottom - 2; forward, a free
  integer between the object overlapped above and the next order above it. When there is none, the
  bricks from there up to the first free integer are shifted by one, in the same batch and history
  step (usually one or two bricks, as orders are kept every other).
- **Renumbering:** when an order would leave the range, the server renumbers the board every other
  integer again and rebakes every chunk, once (the board's version changes, the page reloads its
  chunks).
- **The depth range:** `MAX_RANKS` doubles to 2^23 (two depth steps a rank, the 32-bit float depth
  buffer's 2^24 steps); the frame band is its upper half, so frames and the other bricks have 2^22
  orders each.
- **The chunk** (format 10): a u32 `order` column per brick; the bricks of a chunk are kept in
  order then id. Formats before 10 read with the order of their rank.

### Front

- **`depth.ts`:** a brick's depth comes from its stored order (and the frame band), not from a
  running count over the chunks; `orderBases` goes. The GPU instance of a baked brick gains the
  float `aRank` the live instance already has (20 to 24 bytes), so both read their rank the same
  way.
- **`stacking.ts`** (pure, unit tested): given the selection and the loaded bricks that meet its
  boxes, the orders of the four commands, with the shifts when there is no room.
- **Hit test, marquee, clipboard, text cells, HTML texts:** the topmost is the highest order, then
  the highest id, as the GPU draws them.
- **Inspector:** the Order button opens its menu (four entries, their keys, the greyed state from
  `stacking.ts`). The keys join the board's controls.
- **History:** an order is a field like any other; a re-created brick takes back its order.

### Performance

- A command writes the orders of the selection (and rarely of the objects shifted): no rebake, no
  upload but the live layer's.
- The baked instance grows by 4 bytes: 4 MB more for 1 000 000 bricks on the GPU; the bench's
  memory figures are checked against the baseline.
- The bench gains a scenario: bring to front and send to back on 1 000 bricks selected on
  1 000 000, each drawn at the next frame.

## Tests and benchmark

- **Unit (contracts):** the order round-trips in a chunk; format 9 reads with ranks as orders.
- **Unit (web):** `stacking.ts` (past the next overlapped, several selected, no room, nothing to
  do); the depth of an order; the hit test's topmost by order.
- **Integration (server):** the migration keeps today's order; `order` stored and logged;
  renumbering.
- **E2E:** three overlapping boxes, each command checked by the pixels where they overlap, after a
  reload; the Order menu; undo of a delete keeps the order.
- **The bricks a command reads** are those the page holds meeting the selection's box, kept to
  the orders it can pass (above the lowest selected, or below the highest): a chunk's bricks are
  sorted by order, so a binary search skips the others. The overlaps are found through a grid of
  512 units. A command on 1 000 selected among about 10 000 on screen takes 1 to 6 ms.
- **Bench:** the scenario "to the front and to the back every frame on 1 000 selected of
  1 000 000" alternates Ctrl+Shift+] and Ctrl+Shift+[ a frame each, and puts the orders back. On
  2026-12-10 the machine ran on its 55 Hz screen (the baseline was taken at 180 Hz, so it was not
  compared): a median frame of 17.8 ms, p95 18.3 ms, 2.4 % dropped; every frame scenario's median
  is 17.5 to 17.9 ms on this screen. 1 000 000 loaded holds 4 MB more on the GPU (the ranks).
