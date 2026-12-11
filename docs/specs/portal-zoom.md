# Portal zoom: zooming into a portal opens it, and a frame is made a diagram from the inspector

- **Status:** Approved
- **Depends on:**
  - portals (`docs/specs/portals.md`, built): a portal shows its inside's thumbnail, the swap from
    one level to the other (`openView`, `closeView`) leaves the picture where it was, and only one
    level is drawn at a time. This step keeps all of that and adds a second way through: the zoom;
  - the inspector (`docs/specs/inspector.md`, done): the card where the new buttons go, as in the
    design P1-Epuree.
- **Place in the plan:** asked on 2026-12-11, after trying the portals. Opening a portal with a
  double click, and going back with Escape, works but still feels like a chore: the user wants to
  zoom into a service and land in it with no click, and to find a control to make a frame a
  sub-diagram without knowing Ctrl+Alt+F.

## Objective

Levels are crossed by zooming, as in a map. Zooming in on a portal until it fills most of the
screen swaps the view into its inside, with nothing moving: the contents lie where the thumbnail
was, and the zoom goes on in the inside. Zooming out of an inside until its contents are small
swaps back to the level above, with the portal at the same size. Unlike the insides' fractal
(`docs/specs/insides.md`), two levels are never drawn at once: what crosses is the view, at one
point of the gesture.

The inspector says what a frame can become: **Make diagram** on a plain frame (or on a
selection), **Open** and **Unpack** on a portal.

## Use cases

1. A user zooms with the wheel toward the "API" portal of an architecture diagram. As the portal
   grows past 70 % of the screen, the view is in the API's inside; the thumbnail fades into the
   real bricks and texts. The crumbs read "Board › API", the address `?in=<id>`. The zoom goes on
   in it without a stop.
2. In the API's inside, the user zooms out. When its contents fill less than 40 % of the screen,
   the view is back on the board, the API portal where its contents were, and the zoom goes on.
3. Back, Escape and the crumbs still go up, and a double click still opens, as built.
4. A user selects a plain frame: the inspector shows **Make diagram**. Pressed, the frame is a
   portal (as Ctrl+Alt+F), in one step of the history.
5. A user selects three boxes: **Make diagram** draws a portal around them, their contents moved
   into its inside, its title open (as Ctrl+Alt+F).
6. A user selects a portal: **Open** flies into it; **Unpack** brings its contents back onto the
   board, in the frame grown to hold them, the frame a plain one again; one step of the history.

## Key functionality

1. **Entering by the zoom.** After each zoom in (wheel with Ctrl, pinch, the zoom menu's +), the
   portal of the level under the zoom's point (the pointer, or the screen's centre for the menu) is
   entered when its thumbnail fills at least `ENTER_FILL` = 60 % of the screen's width or of its height.
   A zoom in that the level's largest zoom stops, over a portal, enters it whatever its size. The
   view is swapped with `openView`: nothing moves.
2. **Leaving by the zoom.** After each zoom out in an inside, the view goes to the level above when
   the inside's contents fill less than `LEAVE_FILL` = 35 % of the screen's width and of its
   height, or when the inside's smallest zoom stops the zoom out. The view is swapped with
   `closeView`.
3. **No flicker.** Entering leaves the contents at about 60 to 70 % of the screen, leaving leaves
   the portal at about 40 %: neither swap can be undone by the zoom's next step alone, and a zoom in
   one direction never crosses twice.
4. **The contents ready before the swap.** While a portal under the zoom's point fills more than
   `PREFETCH_FILL` = 40 % of the screen, the chunks its inside would show are asked for, and its
   thumbnail, so the swap shows bricks, or at worst the thumbnail.
5. **The fade.** At a swap in by the zoom, the inside's own thumbnail is drawn over its contents
   and faded out in `ENTER_FADE_MS` = 150 ms: the grey bars of the thumbnail's texts give way to
   the texts. The swap out has no fade: the portal's thumbnail is already small there.
6. **The history and the address.** A swap by the zoom pushes the level's address as a double
   click or Escape does: Back undoes it. The level left remembers a view where its portal fills
   `LEAVE_FILL` of the screen, so Escape back up lands near the portal without entering it again.
7. **Make diagram.** The inspector shows a **Make diagram** button, with Ctrl+Alt+F, for a
   selection that is not a single portal, not locked, and holds a brick: the same action as
   Ctrl+Alt+F.
8. **Open.** A single portal selected shows **Open**: the view flies into it, as a double click.
9. **Unpack.** A single portal selected shows **Unpack**. Its inside's chunks are loaded (asked
   for at once, up to 10 s), then in one step of the history: every brick and arrow of its region
   is moved back next to the frame, the frame's top-left corner kept, the frame grown to hold them
   with the margin Ctrl+Alt+F leaves (40), and its `inside` set to 0. Unpack is refused, the button
   disabled with its reason, when the contents with their margin are larger than the largest brick
   side (2 047): such a frame could not hold them. Portals inside come out as portals.
10. **Unchanged:** the double click, the badge, Escape, the crumbs, Back and Forward, the tint, the
    thumbnails and their bake.

## Technical requirements and design

- **`insides.ts`:** `ENTER_FILL`, `LEAVE_FILL`, `PREFETCH_FILL`, `fillOf(rect, view, viewport)` (the
  larger of its shares of the screen's width and height), `portalUnder(table, level, view,
viewport, point)` and `zoomCrossing(...)`: given the view after a zoom, its direction and
  whether the limits stopped it, the portal to enter, the inside to leave, or nothing. Pure, unit
  tested.
- **`board-engine.ts`:** the controls' `zoom` and the zoom menu call `zoomed(point, factor)`,
  which zooms as before, then asks `zoomCrossing` and swaps with `enter`, pushing the address. A
  flight under way is never crossed. `unpack(id)` and `makeDiagram()` for the inspector; the
  engine's interface gains `portalAction`.
- **`board-renderer.ts`:** `fadeIn()` starts the fade; the portals' `update` gets its share, and
  frames are asked for until it ends. `loadedWithin(rect)` says whether every chunk of the board
  meeting a rectangle is loaded, for Unpack.
- **`board-portals.ts`:** the level's own thumbnail (the backdrop) is drawn while chunks wait, as
  built, or at the fade's alpha.
- **`inspector-state.ts`, `inspector.tsx`:** the state carries `portal` (the inside of a single
  portal selected) and `diagrammable`; the inspector shows a "Diagram" section with the buttons,
  and calls `onPortal('make' | 'open' | 'unpack')`.
- **Tests:** unit tests of `fillOf`, `portalUnder` and `zoomCrossing` (enters at 70 %, not at
  69 %; leaves under 40 %; enters when the largest zoom stops; never crosses during a zoom the
  other way), of the inspector's buttons; e2e: zooming with Ctrl+wheel into a portal of the gallery
  board opens it (address, crumbs), zooming out leaves it; Make diagram on a frame, Unpack back,
  undone.

## Acceptance criteria

- Zooming with the wheel toward a portal enters it with no click, nothing jumping at the swap;
  zooming out leaves it, the portal where the contents were.
- Back after a swap by the zoom goes back to the level left.
- A plain frame or a selection becomes a portal from the inspector's Make diagram; a portal is
  opened by Open, unpacked by Unpack, each one step of the history.
- `pnpm check` passes; the portals' e2e pass.

## Out of scope

- A fade at the swap out.
- Crossing by a pan (only the zoom crosses).
- Unpacking a portal whose contents are larger than a brick may be (refused, see item 9).
- A floating bar over the selection (the inspector is the place, per the design).

## Open questions

1. The thresholds: 70 % to enter, asked by the user; 40 % to leave and 50 % to prefetch,
   proposed. To be tried in the gallery.

## Validation

Asked by the user on 2026-12-11 ("70% … et le reste go"): the entry at 70 %, the buttons in the
inspector, Unpack in this step.

## As built

- **The entry is measured on the thumbnail**, not on the box: a portal whose contents have
  another ratio than its box has a thumbnail much smaller than it, and measured on the box the
  contents filled barely more than 40 % after the swap, so the next zoom out left again. Measured
  on the thumbnail, the contents fill 70 % after the swap, and four steps of the wheel or more
  separate entering from leaving (tried in the gallery: Shop platform, then API, and back).
- **Unpack leaves locked bricks in the inside** (the hit test skips them); the region keeps them.
- **Open** shows no keys: "Double-click" wrapped in the half-width button.
- **60 % to enter, 35 % to leave, 40 % to prefetch**, asked by the user on 2026-12-11 after trying 70 %.
- **The sharp thumbnail.** A thumbnail drawn on the screen wider than 1.25 times its pixels is asked
  for sharp: `GET /v1/board/{version}/inside/{id}/{rev}-sharp.png`, the same bounds painted 1 536
  pixels long (`thumbs.rs`, `paint_sharp`), on demand while `rev` is current, the last 8 kept by
  the server; the front holds 3 at most (`board-portals.ts`, `SHARP_TEXTURES`). The portals inside
  it keep their own 384-pixel thumbnails.
- **Still not shown in a thumbnail: the boxes' texts** (no font on the server); free texts stay grey
  bars.
