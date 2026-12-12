# Shape settings: corners, slant, points, fill opacity and small sides

- **Status:** Built
- **Depends on:**
  - the brick and its shapes (`docs/specs/brick.md`, `docs/specs/ellipse.md`,
    `docs/specs/diamond-and-colours.md`, done): one instanced quad per brick, drawn by a distance
    field;
  - arrows' ends on a shape's outline (`docs/specs/arrows.md`, done);
  - the inspector (`docs/specs/inspector.md`, done).
- **Place in the plan:** the fourth of the five diagram mechanisms validated on 2026-12-11
  (container layout; free anchors; automatic layout; **shape settings**; rich text), chosen after
  their POCs: https://claude.ai/artifact/H8qiTnJL9sEHYCSnjW9Agk, artboard "4 · Paramètres de forme".
- **Design:** the POC's artboard is the render proposal: one rectangle turned into a process, a
  terminal pill, an input/output parallelogram, a preparation hexagon, a dot and Venn circles.

## Objective

A flowchart needs a pill to start, a parallelogram for input, a hexagon for preparation; a state
machine needs a filled dot to start; a Venn diagram needs circles you can see through; a junction
needs a dot smaller than a box. Each could be a new shape, and the toolbar would grow with every
diagram type.

This step gives the rectangle **four settings** (corners, slant, points, fill opacity) and lets a
rectangle or an ellipse be **as small as 8 units**. The pill, the parallelogram, the hexagon, the
dot and the see-through circle all come out of the bricks that exist, drawn by the same shader.

## Use cases

1. **A person draws a flowchart's start:** they draw a rectangle and pick Corners: Pill. It becomes
   a capsule; its text stays centred.
2. **A person draws an input step:** Slant: 15 %. The rectangle leans into a parallelogram. An
   arrow into its left side ends on the slanted side, not in the air.
3. **A person draws a preparation step:** Points: 25 %. Its left and right ends become points: a
   hexagon.
4. **A person draws a Venn diagram:** two circles, Fill opacity 50 %. Where they overlap, both
   fills show.
5. **A person draws a state machine's start:** an ellipse resized down to 16 × 16, filled dark: a
   dot. An arrow leaves it.
6. **A person draws a junction:** an 8 × 8 dot where three arrows meet.

## Key functionality

1. **Corners** (rectangle): **Default** (8 units, as today), **Square** (0), **Large** (16) and
   **Pill** (half the shorter side).
2. **Slant** (rectangle): **0**, **±15 %** or **±30 %** of the height: the top edge slides right
   (or left) by that much and the bottom edge the other way, keeping the brick's box. The corners
   stay rounded as set.
3. **Points** (rectangle): **0**, **15 %**, **25 %** or **50 %** of the height: the left and right
   ends become points that deep. With a slant, both apply.
4. **Fill opacity** (rectangle, ellipse, diamond, note, frame): **100 %**, **75 %**, **50 %** or
   **25 %**. The border and the text stay opaque.
5. **Small sides.** A rectangle or an ellipse may be from **8 units** on each side (40 today), by
   resizing it or from the inspector. Drawing a new one by dragging keeps 40 as its least size, so a
   slip does not make a dot. Below 40 the text is hidden if it does not fit, as today when a text is
   cut. Other shapes keep 40.
6. **Hit testing** follows the outline: a press beside a parallelogram's slant, outside a pill's
   rounded end or outside a point does not hit it. A brick smaller than 12 pixels on the screen is
   hit within 6 pixels of its centre, so a dot can be grabbed.
7. **Arrow ends** meet the outline: a side's anchor is moved onto the slanted or pointed edge (a
   hexagon's left anchor is its point), and a pill's or a dot's onto its curve.
8. **The inspector.** The Shape section of a rectangle gains Corners, Slant and Points; Fill gains
   an Opacity row. Five presets name the common uses and set the four settings at once: Process,
   Terminal, Input / output, Preparation, Dot.
9. **Copy, paste, undo, the server's pictures.** The settings are copied, pasted and undone with
   the brick. The portal thumbnails and the preview tiles draw the outline and the opacity.
10. **The gallery.** The checkout flow uses a terminal, an input/output and a preparation; the
    state machine its start and end dots (its "Later" comment goes); a Venn diagram joins it.

## Technical requirements and design

### Data and API

- **`brick.look`**, an INTEGER, 0 for today's look, packed as:
  - bits 0–1: the corners (Default, Square, Large, Pill);
  - bits 2–4: the slant (0, +15, +30, −15, −30 %);
  - bits 5–6: the points (0, 15, 25, 50 %);
  - bits 7–8: the fill opacity (100, 75, 50, 25 %).

  In `brick` and `brick_change` (migration `20261230000000_looks.sql`). `brick_rule` /
  `brickRule`: corners, slant and points only on a rectangle, opacity on the shapes item 4 names,
  every field in its range.

- **Sides:** `MIN_SHAPE_SIDE = 8` for rectangles and ellipses in `board.brick.ts` / `brick.rs`,
  checked in `board.change.ts` and `change.rs` (the 40 stays for the others and for creation).
- **The chunk** (format 17): the bricks with a look other than 0, as the layouts are carried: a
  count, then each brick's index (u32) and look (u16). Format 16 reads with none.
- **`look.ts` / `look.rs`** in the contracts: `outline(box, look) → polygon and corner radius`,
  `anchorOn(box, look, side, at) → point`, `holdsLook(box, look, point)`. Pure, written once per
  language, checked by shared fixtures (`packages/contracts/fixtures/looks.json`).

### Front

- **The GPU instance** grows from 24 to 28 bytes (32 live): the look as a `uint16` and 2 bytes kept.
  The fragment shader adds one path: when the look is not 0, the distance to a rounded convex
  polygon of 4 or 6 vertices (slant and points), with the corner radius; the opacity multiplies the
  fill's alpha only. Bricks with no look take today's path.
- **`gpu-layout.ts` `holds`** and the hit test call `holdsLook` for a brick with a look, and widen
  a small brick's reach (item 6).
- **`arrow-route.ts` `anchorEnd`** moves a side's anchor onto the outline with `anchorOn`.
- **`selection.ts` `resized`** takes 8 as the least side for a rectangle or an ellipse.
- **The live layer and the chunk reader** carry the look as they carry the layout.
- **The inspector** (`inspector.tsx`, `inspector-state.ts`, `inspector-edits.ts`): the rows and
  presets of item 8.

### Server

- `raster.rs` (preview tiles) and `thumbs.rs` (portal thumbnails) test pixels against the outline
  with `look.rs` and blend the fill at its opacity.

### Performance

- The instance's 4 more bytes are 4 MB more on the GPU for 1 000 000 bricks; the bench says whether
  the pan and zoom scenarios notice.
- Bricks with no look cost one branch in the shader. A board of 1 000 000 bricks with a look
  each must hold the bench's pan and zoom thresholds.
- The bench gains one scenario: pan and zoom over 1 000 000 bricks where one in four has a look.

## Tests and benchmark

- **Unit (contracts, both languages):** the look's packing and checks; `outline`, `anchorOn` and
  `holdsLook` over the shared fixtures (pill, parallelogram both ways, hexagon, both, dots); the
  chunk's looks and format 16 read with none; 8-unit sides accepted for rectangles and ellipses and
  refused for the others.
- **Unit (web):** the inspector's rows and presets; resize down to 8; a small brick's reach; an
  arrow end on a slanted side.
- **Integration (server):** looks stored, checked and baked; the thumbnails' outline.
- **E2E** (`board-looks.spec.ts`): a rectangle made a pill, a parallelogram and a hexagon from the
  inspector (saved looks, reload); an ellipse resized to a 16 × 16 dot and an arrow drawn from it;
  undo of each.
- **Bench:** the scenario above, and the existing pan and zoom scenarios against their baseline.

## Acceptance criteria

1. A rectangle can be given corners, a slant and points; a rectangle, ellipse, diamond, note or
   frame a fill opacity; from the inspector and its presets.
2. The shapes are drawn sharp at every zoom, and hit and reached by arrows on their outline.
3. A rectangle or an ellipse can be resized down to 8 × 8 and grabbed on the screen.
4. Each change is one undo step, saved and read back after a reload. Boards baked before read as
   before.
5. The portal thumbnails and the preview tiles show the outlines and opacities.
6. The gallery uses the new looks.
7. `pnpm check:full` passes, and the bench passes against its baseline with its new scenario.

## Out of scope

- Free polygons, star shapes, a corner per corner, arcs.
- A border's own opacity, gradients, shadows other than the note's.
- The disabled "Medium" border width and "Dotted" style (their own step).
- Small sides for notes, diamonds and frames.

## Open questions

1. **Fixed steps rather than sliders** (corners in four steps, slant in five, points in four,
   opacity in four), as the inspector's other rows. A board stays consistent, and the look fits in
   9 bits. The POC's sliders went further than a diagram needs.
2. **The settings are on the rectangle only, with no new shape in the toolbar.** The presets give
   the names a person looks for.
3. **The GPU instance grows by 4 bytes** rather than squeezing the look into the 6 free bits of the
   fill and style bytes, which do not hold 9.
4. **8 units as the least side**, rather than 1: below it a brick cannot hold a border and a fill.

## Validation

Approved by the user on 2026-12-11 ("Approve all four", with the other three remaining diagram
mechanisms), with the choices of the open questions as proposed.

## As built

- **The look** is `board.look.ts` and `look.rs`. The shared fixtures `looks.json` hold 22 cases
  (outline, distances, anchors), matched within 1e-9: Rust's `hypot` and V8's differ in the last
  bit. A polygon whose area is under a billionth of its extent squared has no inside. Rounding
  left a slanted pill at its inradius a segment a few bits wide, which held points far along its
  line.
- **A polygon shrunk to a segment** (a radius at the inradius, as a pill's) has its points on the
  next edges' lines, and rounding put them a bit either side: the clip dropped an end, and the
  page drew a 200 × 56 pill 70 units short, the float64 outline a long slanted pill as a dot. The
  clip keeps a point within a share of the extent of a line as it is (a billionth in float64,
  1e-4 in the shader's float32), then drops the points that close to the one before, so the
  vertex count is held without losing an end.
- **The shader** works the outline out in the vertex shader, for the bricks with one only. It
  builds the polygon, its inradius and its radius, clips the polygon moved in by the radius, and
  hands six vertices to the fragment shader. The fragment shader takes the distance to that
  convex polygon minus the radius. The dashes of an outline follow the box's nearest edge, as a
  rectangle's do. The opacity multiplies the fill alone, in the tiny bricks' path too.
- **Depth:** a see-through brick still writes its depth. A text under it, of a brick drawn before,
  is hidden as under an opaque one. The Venn diagram's labels are free texts drawn after the
  circles.
- **The inspector:** an **Outline** section under the Shape row holds the presets (named chips)
  and the Corners, Slant % and Points % rows, each under its title. **Opacity** is a section of
  its own under Fill. A change of shape drops a rectangle's outline and keeps its opacity. The
  **Dot** preset is Terminal's outline brought to 16 × 16 about the brick's centre, so it reads
  as a dot; it is never shown pressed (Terminal is).
- **Hit testing:** a brick under 12 pixels on the screen is met within 6 pixels of its centre,
  live or baked. The hit test reads the look from the chunk's instances.
- **No dark fill:** the fills are pastels, so the gallery's start dot is a grey ellipse with a
  thick Ink border, which at 16 units reads as a dark ring. Its end states are a ring of 28 with a
  dot of 16 in it.
- **The preview tiles** keep a pixel for a rectangle under 2 pixels across, whatever its outline,
  so a dot never vanishes. The thumbnails' paint version is 3, so every thumbnail is painted
  again.
- **The seed** takes `--looks n`: n boxes spread over the board, the rectangles given a pill, a
  parallelogram each way, a hexagon and a slanted hexagon at 50 % in turn, the ellipses and
  diamonds a fill at 50 %. The bench's board of looks is its own stand, `bench-looks` (port 4336).
- **An 8-wide diamond** is refused with the existing message "a side under 16 is for a stroke
  alone", the rule's first check, in both languages.
