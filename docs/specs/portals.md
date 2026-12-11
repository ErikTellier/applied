# Portals: a frame opens onto a board of its own

- **Status:** Approved
- **Depends on:**
  - insides (`docs/specs/insides.md`, built): a compact frame's contents already live in a region
    of their own, far out on the same plane, with its chunks, hit test, tools and history. This
    step keeps that storage and replaces how an inside is shown and reached;
  - frames (`docs/specs/frames.md`, done): a plain frame stays as it is;
  - the preview tiles and their raster (`docs/specs/board-tiles.md`, done): a portal's thumbnail
    is drawn by the same raster;
  - the crumbs and the fly of the camera (built with the insides).
- **Place in the plan:** asked on 2026-12-11, after trying the insides in the gallery. The
  continuous fractal (an inside faded in as the zoom crosses its frame, several levels drawn at
  once, the view moved in and out by the zoom alone) is found tiresome to use and fragile. The
  user asks instead that opening a frame made into a diagram shows another infinite board, and
  that the overall view still shows everything quickly.

## Objective

A diagram on several levels stays a diagram on several levels, but each level is seen alone. A
frame made into a diagram, a **portal**, shows on its board a **thumbnail** of what it holds, its
title and the count of its objects. A double click opens it: the view flies into the frame and
becomes its inside, a board of its own with nothing around it, where every tool works as on the
root board. The crumbs, Escape and the browser's Back button go back up, the camera put back where
it was.

The overall view comes from the thumbnails: a portal's thumbnail shows the portals inside it with
their own thumbnails, so the root board shows every level at a glance, for the cost of one image a
portal.

Only one level is drawn at a time. The nested passes, the fades and the automatic moves between
levels go away, and with them most of what can go wrong.

## Use cases

1. **A person makes a diagram of a service:** they select the API's components and press
   Ctrl+Alt+F. A portal is drawn around them, its title editor open; they type "API". The
   components move into its inside; the portal shows them as a thumbnail, in the same place, at
   the same size.
2. **A person makes an existing frame a diagram:** they select the plain frame "Billing" and press
   Ctrl+Alt+F. Its contents move into its inside, and the frame becomes a portal.
3. **A person opens it:** they double-click "API". The camera flies into the frame, and the
   thumbnail gives way to the inside itself, sharp and editable, with no jump. The top bar shows
   `Board › API`, and the URL ends in `?in=<id>`.
4. **A person works in it** as on the root board: draw, select, connect, type, paste, undo, with
   room to spread out in every direction. A portal drawn there opens in turn.
5. **A person goes back up:** Escape with nothing selected, a crumb, or the browser's Back button.
   The view flies out of the frame and lands where it was on the level above. The thumbnail shows
   the changes made inside within a second.
6. **A person reads the whole system:** on the root board, zoomed out, each portal shows its
   thumbnail, and each thumbnail shows the portals inside it. They see what is where, and open the
   one they want.
7. **A person reloads or shares the link** while in an inside: the page opens in that inside.

## Key functionality

1. **Two kinds of frame.** A plain frame is unchanged (`frames.md`): its contents stay on its
   board, found by position. A portal is a frame with an inside (`inside` ≠ 0); its contents live
   in its region and are never drawn on its board.
2. **Making a portal.** Ctrl+Alt+F:
   - on a selection that is a single plain frame, makes that frame a portal: its contents move
     into its region by a translation;
   - on any other selection, draws a portal around it (its box the selection's bounds and a
     margin), the selection moving into its region, its title editor open.
     One history step each. Undo brings the contents back out.
3. **How a portal is drawn on its board.**
   - its fill and border as a frame's, and its title above it, as a plain frame's;
   - its **thumbnail**, fitted inside the box with a margin, its ratio kept, centred;
   - a badge in its bottom-right corner, "⊕ n", n the count of objects inside, all levels below
     included;
   - an empty portal shows its fill and "Double-click to open";
   - below `THUMB_MIN_PX` on the screen (proposed 24 px wide), its fill alone.
4. **Resizing a portal** changes its box only: the thumbnail fits itself again. Alt and a corner
   (scaling a frame with what it holds) is removed: a portal's box and its inside no longer depend
   on each other.
5. **Opening.** A double click on a portal's box, or a click on its badge, opens it. A double click
   on its title edits the title, as on a plain frame.
   - The camera flies to fit the portal's box to the screen (the fly of the crumbs, 250 ms).
   - At the end of the fly, the view swaps to the inside, its camera placed so that the contents
     cover exactly the box the thumbnail covered on screen: nothing moves at the swap, the
     thumbnail is just replaced by the real bricks.
   - A portal opened a second time in the session opens on the last view the person had in it.
6. **Inside a portal.** The view shows the portal's region alone, as a board:
   - only its chunks are loaded and drawn, in one pass, as the root board today;
   - the pan and the zoom are bounded by the region (2^20 units a side, about 540 screens at
     zoom 1): in practice the board is infinite;
   - every tool, the selection, the clipboard and the history work as on the root board;
   - the canvas's background shows the portal's fill, faintly, so that one knows one is inside.
7. **Going back up.** Escape with nothing selected, a crumb, or Back. The inverse of opening: the
   view swaps to the level above with the frame covering the screen as the contents did, then flies
   out to the view the person had there before opening. Going up several levels by a crumb flies
   once, from the current level to the chosen one.
8. **The address.** The level the view is in is in the URL (`?in=<inside id>`, nothing at the
   root). Opening pushes an entry in the browser's history, going up pops it, so Back and Forward
   go through levels. A link or a reload with `?in=` opens in that inside, fitted to its contents;
   an `in` that no longer exists opens the root board.
9. **The thumbnail.**
   - Baked by the server for each inside, from its bricks, arrows, texts, pictures and icons, by
     the raster of the preview tiles, `THUMB_SIDE` pixels on its long side (proposed 384).
   - Recursive: the portals inside it are drawn with their own thumbnails, so it is baked from the
     innermost level outwards, and a change deep down bakes its ancestors again.
   - Fresh: an inside changed is baked again after the chunk bake that follows the change, without
     the preview's ten-second gap (a thumbnail is small). Its revision is in the description, so a
     page sees a new one at its next poll.
10. **The gallery.** The panels built with compact frames (the services and their tables, the
    system from its context down to its code) show as portals, reviewed by hand.

## Technical requirements and design

### Data and API

- **Storage unchanged:** the regions from `INSIDE_ORIGIN`, a brick's `inside`, positions in f64,
  the ids taken from `meta.group_seq`. `insideScale` is no longer read nor written: it stays in the
  formats, at 1, and is dropped by a later migration with the formats' next version (open
  question 3).
- **`inside_thumb`** table: `inside` INTEGER PRIMARY KEY, `rev` INTEGER, `png` BLOB, `w`, `h`
  INTEGER, `bounds` (the contents' bounds in the region's units, 4 REAL), `count` INTEGER.
- **The baker** (`baker.rs`, `rebake.rs`): after a chunk bake, the insides whose chunks changed,
  and their ancestors, innermost first, are drawn again by `raster.rs`; an inside whose bake has
  not changed its picture keeps its revision.
- **`GET /v1/board/{version}/inside/{id}/{rev}.png`**: the thumbnail, immutable as the tiles are.
- **The description** lists, for each portal: its inside id, the thumbnail's revision, `w`, `h`,
  `bounds` and `count`.

### Front

- **`insides.ts`** keeps the table of portals and the mapping between a box and a region; it loses
  `reanchor`, the fade and `INSIDE_OPEN_LO` / `INSIDE_OPEN_HI`. It gains, pure and unit tested:
  `thumbRect(box, thumb)` (the thumbnail fitted in the box), `openView(box, bounds, viewport)` and
  `closeView(...)` (the camera on each side of the swap, so that nothing moves).
- **The camera** holds the level (`inside`, 0 at the root) with its `x`, `y`, `scale`; the
  shell's store keeps the last view of each level opened in the session, and the URL.
- **The renderer** draws one pass, the level's chunks, as a board without portals today. The
  nested passes, the scissor, the veil, the ancestors' passes and `MAX_INSIDES_DRAWN` are removed.
  Portals are drawn as frames, then their thumbnails as sprites in the bricks' depth order.
- **Thumbnails' textures:** loaded for the portals on screen at `THUMB_MIN_PX` or more, the largest
  first; at most `THUMB_TEXTURES` held on the GPU (proposed 64, about 38 MB at 384 px), the least
  recently drawn released first. One upload a thumbnail, none when nothing changed.
- **The hit test, the selection and the tools** run in the level's region only; the marquee and
  the pan cannot leave it.
- **The crumbs** (`ui/crumbs.tsx`) show the path of the level; Escape flies up.

### Performance

- The root board with portals draws one pass plus a sprite a portal on screen: the 1 000 000-brick
  figures stay as they are.
- In an inside, the figures are those of a board of the inside's size.
- Opening a portal starts the loading of its chunks at the start of the fly, so that they are
  there at the swap.

## Tests and benchmark

- **Unit (web):** `thumbRect`, `openView` and `closeView` (the contents land on the thumbnail's
  box, both ways, nested); the URL read and written; the last view kept per level; the texture
  cache's order.
- **Integration (server):** a thumbnail baked for an inside, again when it changes, its ancestors
  baked again, innermost first; an unchanged picture keeps its revision; the description's fields.
- **E2E:** Ctrl+Alt+F on three boxes, then on a plain frame; double-click into a portal (the
  bricks are there, the crumbs show the path), edit, Escape, the thumbnail changed (pixels);
  Back and Forward; a reload with `?in=`; a portal in a portal.
- **Bench:** opening a portal of 100 000 bricks from the 1M board (time to the inside drawn whole);
  panning the 1M board with 200 portals on screen, held to 16.7 ms median and 1 % dropped.

## Acceptance criteria

1. Ctrl+Alt+F makes a portal around a selection or of a plain frame; one undo each.
2. A portal shows its thumbnail, its title and its count; an empty portal says so.
3. A double click opens it with no jump at the swap; every tool works inside; Escape, the crumbs
   and Back go up to the view one had.
4. A change inside shows in the thumbnail, and in its ancestors' thumbnails, within a second of
   the bake.
5. Only one level is drawn at a time; the fades, the nested passes and the zoom's moves between
   levels are gone.
6. A reload or a link with `?in=` opens in that inside.
7. `pnpm check:full` passes, and the bench's new scenarios hold their thresholds.

## Out of scope

- The overview panel: the tree of portals with a search, a click to open any level (the next
  step, as agreed on 2026-12-11).
- Bricks dropped onto a portal moving into it, and dragged out of an open portal.
- Arrows between a level and another; an arrow to a portal from its board works as to any frame.
- A portal turned back into a plain frame (its contents brought out).
- Copying a portal with a new inside (today's copy shares the original's inside: TODO.md).
- The same inside shown in two portals (a reference); kinds of diagram.

## Open questions

1. **Opening:** a double click on the box, or the badge; a double click on the title edits it.
   Alternative: a single click on the badge only, the double click keeping its plain-frame
   meaning.
2. **Thumbnails' sizes:** 384 px a side and 64 textures at most. Larger shows more detail at a
   close zoom on the root board, for more memory.
3. **`insideScale`:** kept at 1 and ignored in this step, dropped with the formats' next version,
   rather than a format change now.
4. **Opening again:** on the last view of the session (proposed), or always fitted to the
   contents.

## Validation

Approved by the user on 2026-12-11, with the choices of the open questions as proposed.

## As built

Differences from the design above, to be read with it:

- **Status of the steps:** everything above is built but the bench's two scenarios (TODO.md).
- **The thumbnail's bounds** in the description are the contents' bounds padded by 3 % and widened
  on their short side to the picture's exact ratio, so they are exactly what the picture covers;
  the front maps the swap with them.
- **When a thumbnail is baked again:** its source is the count, highest revision and total of the
  region's chunks, a hash of the region's arrows, the frame's fill and its children's revisions.
  A picture painted again identical keeps its revision. Thumbnails are baked after every chunk
  bake that baked chunks, once at start, and inside a seed's transaction (`thumbs.rs`).
- **The thumbnail's painting:** each brick's fill and a grey outline (a white box on a white frame
  stays seen), texts as grey bars, arrows as polylines above the bricks, a portal inside as its own
  thumbnail; painted at twice the size and averaged down.
- **The ETag** also carries the highest thumbnail revision.
- **Two partial indexes**: the portals (`brick(inside) WHERE inside > 0`) and the arrows of the
  regions, so a bake never scans a board of 1 000 000.
- **Undo** sets back a frame's `inside` and `insideScale`, 0 and 1 when its fields had none
  (a plain frame made a portal by Ctrl+Alt+F is undone in one step).
- **A portal carries nothing on its board** when moved: what it holds is in its inside.
- **Going up** lands on the view had before the flight into the portal.
