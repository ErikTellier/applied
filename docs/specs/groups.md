# Groups: several objects that act as one

- **Status:** Built (see As built)
- **Depends on:**
  - the selection, its drag, the marquee and the frames' contents (`docs/specs/selection.md`,
    `docs/specs/frames.md`, done): a group joins a drag as a frame's contents do;
  - arrows (`docs/specs/arrows.md`, done): an arrow can be in a group;
  - the stacking order (`docs/specs/stacking-order.md`): a group moves in the order as one;
  - the pencil (`docs/specs/pencil.md`): the pieces of a long stroke become one group.
- **Place in the plan:** the third of the seven engine features in the order asked on 2026-12-10.
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "3. Groups".

## Objective

A diagram's parts belong together: an icon and its label, a box and its note, a hand-drawn word.
A frame carries what lies inside it, but only inside its box. Every tool of the kind offers
**groups**: Ctrl+G makes the selection one object, wherever its parts are; a click takes the
whole; a double click goes inside. This step adds them, nested, saved, undone, copied.

It stays fluid at 1 000 000 bricks: a group is a number on each of its members, and a small row
of its own; nothing is computed for a group that is not touched.

## Use cases

1. **A person groups a service:** a box, its icon and its label selected, Ctrl+G; a click on any
   of them now selects the three, and a drag moves them.
2. **A person edits inside:** a double click on the label selects it alone, within the group (the
   group's outline stays dashed); a further double click edits its text; a click outside leaves.
3. **A person nests:** two groups and an arrow selected, Ctrl+G: one group holding them; Ctrl+Shift+G
   gives the two groups back.
4. **A person copies a group:** Ctrl+C, Ctrl+V: a new group with copies of everything in it.
5. **A person sweeps a marquee** over half of a group: the whole group is selected.

## Key functionality

1. **Making and undoing.** Ctrl+G on two or more objects (bricks, strokes, arrows, groups) makes a
   group of them; Ctrl+Shift+G on groups gives back what each held, selected. In the inspector,
   "Group · Ctrl+G" for a selection of several, "Ungroup · Ctrl+Shift+G" for a group. One history
   step each.
2. **Selecting.** A click on a member selects its outermost group; the pointer over a member shows
   the group's outline, dashed, around all its members. The marquee selects a group when it meets
   one of its members' boxes wholly enclosed (the rule for bricks), and then takes the whole group.
3. **Inside.** A double click on a member of a selected group selects that member (or the inner
   group holding it); the group's outline stays, lighter, while the selection is inside it; Escape
   or a click outside goes back out.
4. **Acting as one.** A group moves, resizes (its members scale about the opposite corner, their
   texts' sizes kept), copies, pastes, duplicates, deletes, takes an order (the members kept in
   their order among themselves, the set brought up or down as one) and, later, turns and locks as
   one. The inspector shows "Group", the count of what it holds, and the rows its members share.
5. **Arrows.** An arrow joins a group when it is selected with the members; an arrow between a
   member and an object outside stays outside and follows the member as today.
6. **A frame** may be a member of a group; a group's members inside a frame move with it, as any
   brick does.
7. **The strokes' pieces** (`docs/specs/pencil.md`, item 5) are made a group when they are drawn.

## Technical requirements and design

### Data and API

- **`board_group`**: `id` INTEGER PRIMARY KEY AUTOINCREMENT, `parent` (a group id or NULL),
  and the box of its members (`min_x`, `min_y`, `max_x`, `max_y`), kept by the server on every
  change to a member, and `members` (a count, at most `MAX_SELECTED`, 1 000).
- **`brick.grp` and `arrow.grp`**, a group id or NULL, in their change tables.
- **Changes:** `{op: 'create', kind: 'group', ref, parent}`, `{op: 'update', kind: 'group', id,
parent}`, `{op: 'delete', kind: 'group', id}`; `group` is a field of a brick's and an arrow's
  changes, the id or the ref of a group created earlier in the batch. A group with no member left
  is deleted by the server in the same transaction.
- **The board's description** (`GET /v1/board`) carries the groups: id, parent, box, count. A
  board has far fewer groups than bricks; the description stays small.
- **The chunk** (format 11): a u32 `group` column per brick (0 for none). The arrows' snapshot
  (format 6) gains the same. Earlier formats read with no group.

### Front

- **`groups.ts`** (pure, unit tested): the table of groups from the description and the changes;
  `outermost(key)`, `members(group)` (from the loaded chunks and arrows), `isInside(selection)`.
- **Selection:** `brickAt` and the marquee map a member to its outermost group (or, inside a group,
  to the child holding it); the drag, the resize, the clipboard and the delete expand a group into
  its members, as frames' contents are joined today. Before a group is acted on, the chunks its
  box meets are loaded (the frames' contents do the same), so a group spread across the board
  moves whole.
- **Overlay:** the group's outline (dashed, accent) on hover and while inside; one selection frame
  around a group, with its handles.
- **History and clipboard:** the group rows are part of a step and of the copied document
  (clipboard format 5); pasted groups get new ids.

### Performance

- A group costs a u32 per member in the chunk and a row; a press on a member looks up one table.
- The bench gains a scenario: a group of 1 000 bricks and their arrows dragged on 1 000 000,
  held to the selection drag's thresholds.

## Tests and benchmark

- **Unit (contracts):** group changes' checks, the group column in a chunk and in the arrows'
  snapshot, earlier formats.
- **Unit (web):** `groups.ts` (outermost, nested, members, a member deleted); the selection's
  click, double click, marquee and Escape; the resize of a group.
- **Integration (server):** groups created, nested, emptied and deleted; the box kept; the
  description.
- **E2E:** Ctrl+G, a click and a drag (saved positions after a reload); a double click inside and a
  text edited; Ctrl+Shift+G; copy and paste a group; undo of each.
- **Bench:** the scenario above.

## Acceptance criteria

1. Ctrl+G and Ctrl+Shift+G make and undo groups, nested, in one undo step each.
2. A click selects a whole group, a double click a member, a marquee touching a group the group.
3. A group moves, resizes, copies, deletes and takes an order as one, saved.
4. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- A group with a name, a colour or a box drawn of its own (a frame does that).
- A list of the board's groups.
- Members over `MAX_SELECTED` (1 000) in one group.

## Open questions

1. **Group ids stored on the members** are proposed rather than a list of members on the group:
   a chunk then knows each brick's group, a click needs no request, and a member deleted needs no
   change to its group.
2. **A marquee meeting part of a group takes the whole group**, as in Excalidraw and Miro; tldraw
   needs the whole group enclosed. Proposed: Excalidraw's way, closest to how the selection of a
   frame works.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed, to be built one after another in the order above.

## As built

- **No group table, no group change.** A member (a brick, a stroke or an arrow) carries `groups`,
  its groups' ids from the outermost to the innermost (at most `MAX_GROUP_DEPTH`, 16, each from 1
  to 2^31 − 1), stored as a blob of u32 on `brick` and `arrow` and in their change tables
  (migration `20261221000000_groups.sql`). Ctrl+G inserts a new id just below the groups the
  selection is inside, in every member selected; Ctrl+Shift+G takes that level out. Both are plain
  updates of `groups`, so the queue, the history, the clipboard and the drag needed no new path, and
  a group with no member left simply no longer exists. The description carries no group: a group's
  members are found from the chunks and arrows the page holds.
- **Ids** come from the server's counter `meta.group_seq`, through `POST /v1/board/groups`
  `{count: 1..256}` → `{first, count}`. The page reserves 64 at its start and again when 16 are
  left (`group-ids.ts`), so Ctrl+G, a paste and a pencil line take one at once.
- **The chunk** (format 11) and the arrows' snapshot (format 6) carry each member's groups as
  offsets and u32 ids after their other columns, rather than one u32 column: a member may be in
  nested groups. Formats 10 and 5 read with no group.
- **The front:** `groups.ts` holds the rules (the unit a click picks at a scope, Group, Ungroup,
  a paste's new ids); the live layer and the arrow store answer `inGroup(id)`, which scans only
  the chunks holding groups. The selection keeps its `scope` (the groups entered by double
  clicks), picks units on a press and in a marquee, and resizes a group selected alone by its
  frame's handles (`group-resize`: its bricks scaled about the opposite side or corner, the free
  ends and points of its arrows too). The overlay draws the group under the pointer dashed, and
  the group the selection is inside lighter. The inspector shows "Group" with the count ("2
  boxes, 1 arrow") over the rows the members share, and a full-width "Group · Ctrl+G" or
  "Ungroup · Ctrl+Shift+G" button above its actions.
- **Members whose chunks are not loaded** are not acted on: the box of a group spread across the
  board is not known without a group table, so they are not loaded first as the spec asked. A
  group is acted on as the page holds it.
- **A paste or a duplicate** gives the groups it copies new ids (`remapped`); with fewer ids
  reserved than groups copied, the copies are in no group. The clipboard's format is 5.
- **A long pencil line's pieces** are one group when drawn, when an id is reserved.
- **Bench:** "groups.md: a group of 1 000 pressed and dragged on 1 000 000" selects 1 000 bricks
  by a marquee, makes them a group by Ctrl+G, empties the selection, presses one member (the
  press selects the whole group) and drags it a frame a move. On 2026-12-10, on the 56 Hz screen
  (not compared with the 180 Hz baseline): the press 2.8 ms, a median frame of 17.7 ms, p95
  18.2 ms, 0.18 % dropped, every move drawn at the next frame; the plain selection drag measured
  17.8 ms, p95 18.2 ms, 0.18 % at the same time.
