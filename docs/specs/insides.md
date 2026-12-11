# Insides: a frame holds a diagram of its own, revealed by zooming

- **Status:** Replaced by the portals (`docs/specs/portals.md`, 2026-12-11): the storage of the
  insides stays, their drawing by zoom is gone
- **Depends on:**
  - frames (`docs/specs/frames.md`, done): the frame is the one object with an inside; every other
    brick stays as it is;
  - the camera and its levels (`camera.ts`, `levels.ts`: tiles far out, squares near): the view
    gains the space it looks at;
  - the chunks, their baking and the preview tiles (`docs/specs/board-tiles.md`, done): each inside
    has its own;
  - the selection, the history, the clipboard and groups (done): a frame is acted on with its
    inside.
- **Place in the plan:** asked on 2026-12-10, after the four prototypes of the semantic zoom
  (https://claude.ai/artifact/EWRPNb1UeVgcWcHNAPtrAv); the user chose the **continuous fractal**,
  and the frame as its only carrier. Diagrams are built from a few generic mechanisms, never from a
  tool per kind of diagram.
- **Design:** the prototype above, variant 1, is the look and the feel to reach.

## Objective

A real system is drawn at several depths: the context, its containers, their components, their
classes and tables. Today a frame groups what lies inside it, but everything stays at one size and
a frame holds at most 2 047 units. This step gives **every frame an inside**: its contents live in
a space of their own, drawn in the frame's box at the frame's own scale. A frame shrunk with its
contents becomes a compact block; from afar it shows its title, zooming in its contents fade in,
and zooming further goes on into the frames inside it, with no bottom. Zooming out comes back up.

Frames are the one container; boxes, notes, texts, arrows, icons and images stay the plain
building blocks they are. A table is a frame of row boxes, a service a frame of components.

This step builds the engine only. Kinds of diagram (a profile on an inside, with its rules and
checks) are a later step; nothing of them is stored or shown here.

It stays fluid at 1 000 000 bricks **per level**: an inside is loaded, baked and drawn only when
its frame is large enough on screen.

## Use cases

1. **A person frames a service:** they select the API's components and press Ctrl+Alt+F; a frame
   is drawn around them, its title editor open; they type "API". Nothing else changes on screen.
2. **A person makes it compact:** they Alt-drag a corner of the frame inwards: the frame and its
   contents shrink together, until the frame is the size of a box beside the others. From afar it
   shows "API" and "⊕ 5 inside".
3. **A person reads a system top-down:** they zoom on "API": its components fade in. Zooming on the
   frame "Auth", its classes appear; zooming on the frame "TokenService", its rows. The top bar
   shows `Board › API › Auth › TokenService`.
4. **A person edits deep:** at any depth the tools draw, select, connect and type in the inside the
   view is in, exactly as on the board; a frame drawn there has an inside too.
5. **A person goes back up:** they zoom out, or press a crumb, and the view flies back to that
   level.
6. **A person copies a service** with its whole depth: Ctrl+C, Ctrl+V copies the frame, its inside
   and the insides within.

## Key functionality

1. **The inside.** Every frame has an inside: a space with its own coordinates, holding bricks,
   arrows, strokes, images, groups and frames, as the board does. The board is the root space.
   Deleting a frame deletes its inside, as it deletes its contents today.
2. **Its scale.** A frame has a scale: one unit of its inside is `scale` units outside. A frame
   drawn or made around a selection has the scale 1: its contents keep their exact size and place,
   as today.
   - **Resizing by a handle** changes the window, as today: more or less room, the contents
     neither moved nor scaled; what falls outside the box is clipped (no longer half out).
   - **Alt and a corner handle** scales the frame with its inside, its ratio kept: the scale
     changes, the contents stay as they are in their own units. This is how a detailed frame
     becomes a compact block, or a block is blown up to work in it.
3. **Contents are stored, not found.** A brick is in a frame's inside because its space says so,
   not because of where it lies:
   - a brick dropped wholly inside a frame (by a drag, a paste or a creation) moves into its inside;
     dragged out of it, it moves back to the space around;
   - boards made before: each brick wholly inside a frame (the rule of `frame-contents.ts`) is
     moved into that frame's inside by the migration, at the scale 1, so they look the same.
4. **Drawn by zoom (the fractal).** A frame is drawn:
   - below `INSIDE_OPEN_LO` pixels wide on screen (proposed 230), as a block: its fill, its title
     centred and large, and "⊕ n inside" under it;
   - between `INSIDE_OPEN_LO` and `INSIDE_OPEN_HI` (proposed 420), the title moving to its place
     above the frame and the inside fading in;
   - above, as today: its title above, its inside drawn whole, the frames in it drawn the same way,
     level after level.
     At the scale 1 a frame is rarely under 420 pixels when its contents are readable, so the frames
     of today look as they do.
5. **The view enters and leaves.** The view is a space and a camera in it. When a frame covers the
   centre of the screen and is 1.5 times wider than the screen, the view enters its inside (the
   camera rewritten in the inside's units, nothing moves on screen); when the space's frame is
   less than 0.4 of the screen wide, the view leaves to the parent. The scale stays within today's
   bounds at every depth, the positions keep their precision, and there is no bottom. Around the
   space the view is in, the two levels above are drawn too, so its neighbours stay in sight.
6. **Navigation.** The top bar shows the path of the space the view is in; a crumb flies to that
   level. Escape, with nothing selected, flies to the parent level. A double click on a compact
   frame's title flies into it (the camera fits its inside).
7. **Making and unmaking.** Ctrl+Alt+F draws a frame around the selection (its box the selection's
   bounds and a margin), the selection moving into its inside, its title editor open. Deleting a
   frame with Shift (Shift+Delete) brings its contents out, in place, and deletes the frame alone.
   One history step each.
8. **Acting on a frame.** Select, move, copy, paste, duplicate, delete, lock and turn act on the
   frame with its inside, as on a frame with its contents today. The selection never spans two
   spaces: a marquee selects in the space the view is in.
9. **The gallery.** A new panel: a system on four levels of compact frames (context, containers,
   the API's components, Auth's classes), and tables made as frames of rows.

## Technical requirements and design

### Data and API

- **`space`** table: `id` INTEGER PRIMARY KEY (0, the board, made by the migration), `frame` (the
  frame's brick id, NULL for 0), `scale` REAL (1 by default). A
  frame and its space are made in the same change.
- **`brick.space`, `arrow.space`**: INTEGER NOT NULL DEFAULT 0, in their change tables. An arrow's
  two ends are in its space.
- **Changes:** a frame's `create` makes its space; `{op: 'update', kind: 'space', id, scale}`; a brick's or an arrow's `space` is a field of their changes. Deleting a frame deletes
  its space and what is in it in the same transaction (the log keeps each deletion, so undo
  restores them).
- **Migration:** spaces for the existing frames, and the bricks and arrows wholly inside each
  (innermost frame first) moved into it, their positions rewritten in its units.
- **Chunks and preview:** keyed by `(space, cx, cy)`; `GET /v1/board/chunks` and the preview take a
  `space` (0 by default, so today's requests are unchanged). Each space is baked as the board is.
- **The description** carries, for the frames it lists, their space, scale and count.

### Front

- **`spaces.ts`** (pure, unit tested): the tree of spaces from the description and the changes; a
  frame's inside rectangle from its box and scale; `toInside` / `toOutside` for a point or a
  rectangle.
- **The camera** (`camera.ts`) holds `space` with `x`, `y`, `scale`; `reanchor(view, layout)` (pure)
  enters or leaves a space as item 5 says, and the fly to a crumb interpolates as the prototype's
  (the aimed point in the frame's units, the width on a log scale).
- **The renderer** draws the current space as today, then, for each visible frame whose screen
  width is past `INSIDE_OPEN_LO`, its inside as a nested pass: the same bricks, texts and arrows
  pipelines with the inside's transform and a scissor to the frame, its alpha from the fade. The
  two levels above are drawn the same way, with the current space as their nested pass. Each space
  has its own chunk cache; a space no longer drawn is evicted as a far chunk is today.
- **Frames' contents:** `frame-contents.ts` becomes the inside's members, read from the space;
  the drop rule (item 3) is decided at the end of a drag, a paste or a creation.
- **Hit test, selection, tools** run in the view's space only.
- **Top bar:** the path of spaces as crumbs.

### Performance

- Nothing is loaded for an inside whose frame is below `INSIDE_OPEN_LO` on screen: its count comes
  with the frame.
- The nested passes are bounded: at most `MAX_INSIDES_DRAWN` (proposed 32) insides at a time, the
  largest first; past it, the smaller show as blocks.
- The bench's frame drag keeps its figures (a frame now moves alone, its inside following it for
  free). Two scenarios are added: a zoom diving through four levels with 1 000 000 bricks at the
  root and 100 000 in one inside, held to 16.7 ms median and 1 % dropped; and Ctrl+Alt+F on 1 000
  bricks.

## Tests and benchmark

- **Unit (contracts):** space changes' checks; chunks and the preview keyed by space.
- **Unit (web):** `spaces.ts` (the inside's rectangle, the mapping both ways, nested, scaled);
  `reanchor` (enter, leave, hysteresis, no bottom); the fade; the drop rule in and out; Alt-resize.
- **Integration (server):** spaces created, nested, deleted with their contents; the migration of
  a board with nested frames; chunks per space; undo of a frame's deletion restores its inside.
- **E2E:** Ctrl+Alt+F on three boxes, Alt-resize the frame small, zoom in until they show (pixels),
  edit one inside, reload; crumbs and Escape; drag a box into and out of a frame; copy and paste a
  frame with its inside; Shift+Delete.
- **Bench:** the scenarios above.

## Acceptance criteria

1. Every frame has an inside; boards made before look the same after the migration.
2. Ctrl+Alt+F frames the selection; Alt-resize scales a frame with its inside; Shift+Delete
   brings the contents out; one undo each.
3. Zooming on a compact frame fades its inside in, and zooming on goes through every level with no
   bottom and no visible jump.
4. Every tool works in an inside as on the board; the top bar shows the path and goes back up.
5. A frame moved, copied, deleted or undone carries its inside.
6. `pnpm check:full` passes, and the bench passes against its baseline with the new scenarios.

## Out of scope

- Kinds of diagram: a profile on an inside, its rules and its checks (marks, never blocks, when they
  come), Database first.
- An arrow from inside a frame to outside it.
- An inside for any brick but a frame.
- The same inside shown in two frames (a reference), and search across spaces.
- Presenting level by level.

## Open questions

1. **Every frame has an inside**, and its contents are stored, not found by position: this changes
   a choice of `frames.md` (question 3), so that a brick's level is certain and a frame can be
   shrunk with its contents. The cost: the migration, and a brick half out of a frame is now either
   in or out, clipped if in.
2. **Alt and a corner handle** to scale a frame with its inside, a plain resize changing the window
   as today. The other way (a plain resize scales, Alt changes the window) favours compact blocks
   over the frames of today.
3. **Arrows between an inside and the outside** are out of scope: such an arrow, when a brick is
   dropped into a frame, is deleted (undo gets it back). Rerouting it to the frame keeps the link
   at the cost of its precise end.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed. The
user asked for the engine only: no kind of diagram, no profile, in this step.

## As built

Differences from the design above, to be read with it:

- **Insides are far regions of the same plane, not a `space` column.** A frame's inside is a
  square of `INSIDE_SIDE` (2^20) units, from `INSIDE_ORIGIN` (2^30) on both axes, 1 024 a row,
  its frame's top-left corner mapped to `insideOrigin(id)`. Its bricks are ordinary bricks there:
  the chunks, the hit test, the selection, every tool and the history work in an inside unchanged,
  with no migration of the chunks' keys. A brick carries `inside` (0, none) and `insideScale`
  (from 1/256 to 16); only a frame may have one. The positions became f64 (the columns of the
  bricks, the arrows' snapshot, version bumped; the chunk, version 15, lists the frames with an
  inside). The board's bounds and its preview leave the regions out.
- **A frame at scale 1 keeps its contents by position**, as in `frames.md`: open question 1 is
  applied lazily. A frame gets an inside when it is made compact (Alt and a corner, or Ctrl+Alt+F
  around a selection larger than a brick may be); its contents are then moved into its region by a
  translation, in the same step. The inside's id is taken from the groups' reservation
  (`meta.group_seq`), so ids never meet.
- **No cascade on delete**: a frame deleted leaves its region's bricks where they are, unseen;
  undo brings the frame back and them with it. Shift+Delete (the frame removed, its contents kept)
  is not built yet.
- **The drawing** is one pass per level shown, in a frame: the two levels around the view's inside
  (the outermost first), the view's own, then up to 32 insides of compact frames at least 230 px
  wide, each cut to its frame's box by the GPU's scissor, the depth buffer cleared between passes.
  A pass in an inside draws its chunks at any zoom (an inside has no tiles), its texts by the GPU,
  and neither pictures, icons nor arrow labels. Under 420 px, a veil of the frame's fill fades the
  inside in; a frame too small shows "n inside", n from the description's chunk counts.
- **The camera** moves into an inside when its frame is wider than 1.5 screens and holds the
  view's centre, and out of it when the frame is narrower than 0.4 of a screen; in an inside the
  zoom has no floor of its own. Escape with nothing selected flies to the level above, a double
  click inside a compact frame flies into it, the crumbs under the title fly to any level.
- **Not built in this step**: the drop rule (a brick dropped wholly into a compact frame moves into
  its inside), Shift+Delete, and an arrow between an inside and the outside.
