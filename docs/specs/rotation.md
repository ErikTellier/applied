# Rotation: objects turned by a handle, their text with them

- **Status:** Built (see As built)
- **Depends on:**
  - the bricks' shader and text layout (`docs/specs/brick.md`, `docs/specs/html-texts.md`, done):
    a brick, its outline and its text are drawn turned about its centre;
  - the selection overlay and its handles (`docs/specs/selection-frame.md`, done);
  - arrows anchored to a side (`docs/specs/arrows.md`, done);
  - the pencil and groups (`docs/specs/pencil.md`, `docs/specs/groups.md`): strokes turn, groups
    turn as one.
- **Place in the plan:** the fourth of the seven engine features in the order asked on
  2026-12-10.
- **Design:** the render proposal, https://claude.ai/artifact/PzUSuae6JLmnk9HNpEtuz9, artboard
  "4. Rotation".

## Objective

Every brick is square to the board today. Excalidraw, tldraw and Miro turn any object: a tilted
note, a diagonal label, a stamp, a sketch put straight. This step stores an **angle** with every
brick and gives a handle above the selection to turn it, Shift for steps of 15°, and an Angle row
in the inspector.

It stays fluid at 1 000 000 bricks: an angle is two bytes in the chunk and four in the GPU
instance; the shader turns the quad, the shapes are drawn in the brick's own frame, and a brick
that is not turned costs what it costs today.

## Use cases

1. **A person tilts a note:** the handle above it dragged a little to the left; the note and its
   text lean by 8°, saved.
2. **A person sets a label vertical:** the inspector's Angle set to 90; the free text reads bottom
   to top.
3. **A person turns a part of a diagram:** two boxes and the arrow between them selected, turned
   by 30° about their centre; the arrow stays anchored to the same sides, which turned with them.
4. **A person straightens a sketch:** strokes drawn askew, turned with Shift to the nearest 15°.

## Key functionality

1. **The handle.** A disc 14 pixels across, 24 pixels above the middle of the selection frame's
   top side, joined to it by a line; the pointer becomes a turning cursor over it. Dragging it
   turns the selection about the centre of its frame; the angle shows beside the pointer (0–359°).
   With Shift, the angle goes by 15°. Escape during the drag puts it back.
2. **What turns:** every brick (boxes, ellipses, diamonds, notes, free texts, strokes, and later
   images and icons) and groups; frames stay square to the board (no handle). Several selected turn
   together about their common centre: each turns by the same angle and its centre moves around.
3. **Its text** turns with it, laid out in the brick's own frame, and stays sharp: drawn by the
   glyphs below the HTML texts' zoom, by the HTML texts above it.
4. **The frame and handles** of a turned object turn with it; resizing acts along its own sides,
   the opposite corner fixed; the size label reads its own width and height.
5. **The inspector:** an Angle row, a field in degrees (typed, 0 straightens) and two buttons that
   turn the selection by 90° left or right. With several selected, a typed angle sets each one; the
   buttons turn the whole set.
6. **Arrows:** an end anchored to a turned brick stays on the same side, at the same place along
   it, which turned with the brick; an elbow arrow leaves that side along the axis nearest to its
   outward direction.
7. **Hit test, marquee, guides:** a click finds a turned brick inside its turned outline; a
   marquee takes it when its turned box lies wholly inside; snap guides align the boxes that hold
   the turned objects.
8. **The preview tiles** paint a turned brick turned.

## Technical requirements and design

### Data and API

- **`brick.angle`**, a REAL in turns, from 0 inclusive to 1 exclusive, NOT NULL DEFAULT 0, and in
  `brick_change`. `angle` is a field of a brick's changes, rounded to 1/65 536 of a turn; the
  brick rule refuses an angle on a frame.
- **The chunk** (format 12): a u16 `angle` column per brick, in 1/65 536 of a turn. Earlier
  formats read with no angle.
- **The reach:** a turned brick reaches as far as its diagonal, so `MAX_REACH` = ceil(2 047 × √2) =
  2 895 units replaces `MAX_BRICK_SIDE` wherever it stands for how far a brick reaches from its
  cell (`levels.ts`, `hit-test.ts`, `text-cells.ts`, `selection.ts`, `snap.ts`, `clipboard.ts`,
  `inspector-edits.ts`, the server's dirty tiles). The cell stays 2 048 units, so one more cell is
  read on each side in the worst case.

### Front

- **Shader** (`board-bricks.ts`): the instance gains a float `aAngle` (24 to 28 bytes); the vertex
  shader turns the quad about its centre (cos and sin computed once per vertex); the fragment
  shader's distance functions take the point in the brick's own frame, so every shape, the dashes
  and the note's shadow are unchanged. A brick at angle 0 takes the same path as today.
- **Glyphs** (`board-glyphs.ts`, `text-glyphs.ts`): a glyph carries its brick's centre and angle
  (9 to 12 floats); the text is laid out unturned and turned in the vertex shader.
- **HTML texts** (`html-texts.ts`): a turned text gets a `rotate()` about its box's centre; the
  cut-outs where bricks cover it become polygons (`clip-path: polygon`).
- **Strokes** (`board-strokes.ts`): the stroke's mesh is turned in the vertex shader by the same
  instance angle.
- **`rotation.ts`** (pure, unit tested): the angle from the handle's drag (Shift steps), the
  turned centres of several objects, the turned box (`turnedBox`), point-in-turned-outline, and the
  resize along turned sides.
- **Selection, overlay:** the handle in `overlay-geometry.ts`; `handleAt` finds it; the frame and
  handles of one object drawn turned; the frame of several stays square to the board.
- **Arrows** (`arrows.ts`, `arrow-route.ts`): an end's point is turned with its brick; the elbow
  route's first leg follows the nearest axis.

### Server

- `raster.rs` paints a turned brick by testing each pixel in the brick's frame (the same tests as
  today); the dirty tiles of a change use the turned box.

### Performance

- Two bytes per brick in the chunk, four in the GPU instance (4 MB at 1 000 000 bricks); the
  shader's turn costs two multiplications per vertex.
- The bench gains a scenario: 1 000 bricks selected and turned by the handle on 1 000 000, every
  move drawn at the next frame; and the pan scenario on a board where a tenth of the bricks are
  turned (the seed gains `--turned`).

## Tests and benchmark

- **Unit (contracts):** the angle round-trips; earlier formats read at 0; a frame's angle refused.
- **Unit (web):** `rotation.ts`; the hit test on turned shapes; the text's turned layout; the
  overlay's handle; an arrow's end on a turned brick.
- **Integration (server):** the angle stored and logged; the turned raster; the dirty tiles.
- **E2E:** the handle turns a box (pixels at its turned corners, the angle saved, read after a
  reload); Shift steps; the Angle field; several turned together; undo.
- **Bench:** the scenarios above.

## Acceptance criteria

1. The handle and the inspector turn any object but a frame, and several together, saved.
2. A turned object's text, outline, frame, handles, hit test and arrows follow its angle.
3. Boards baked before draw as before.
4. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- Turning a frame and what it holds.
- Flipping (mirror) an object.
- Arrows that leave a turned side at its own angle rather than along the nearest axis.

## Open questions

1. **Elbow arrows on a turned brick** leave along the nearest axis, so they stay made of
   horizontal and vertical segments, as Miro's do; tldraw bends them at the side's own angle.
2. **Snap guides** align turned objects by the boxes that hold them, as Excalidraw does.

## Validation

Approved by the user on 2026-12-10, with the choices of the open questions as proposed, to be built one after another in the order above.

## As built

- **The angle** is `brick.angle`, a REAL in turns (migration `20261222000000_rotation.sql`, which
  also gives `brick_change` the angle and the place the brick came from, `from_bx` and `from_by`,
  so the dirty tiles of a move cover the turned box it left). Changes round it to 1/65 536 of a
  turn; the brick rule refuses a frame turned ("a frame is not turned"). The chunk (format 12)
  keeps it as a u16; format 11 reads at 0. The clipboard's format is 6.
- **The reach:** `MAX_REACH` (2 895) bounds how far right and down a brick reaches from its
  corner, and `TURNED_OVERHANG` (1 024, half the longest side) how far left and up a turned one
  reaches, as a thin brick turned a quarter does. The hit test, the marquee, the levels and the
  text cells read one more chunk on a side only when the point lies that close to its edge. The
  uses of `MAX_BRICK_SIDE` in `selection.ts`, `clipboard.ts`, `inspector-edits.ts` and `snap.ts`
  are limits on a brick's size and place, not its reach, and stay.
- **The GPU instance** went from 20 to 24 bytes (the spec said 24 to 28: the fill bytes had been
  packed since), the angle a float in turns at byte 20; a glyph from 9 to 12 floats (its brick's
  centre and angle). Strokes turn their points about their box's centre on the CPU when written,
  as their mesh is built once.
- **HTML texts:** a turned text gets `rotate()`; when the text or a brick covering it is turned,
  the cut-outs are an SVG mask (`mask-image`) rather than `clip-path: polygon`, so overlapping
  covers cut as their union.
- **The overlay's shapes** carry an angle in their spare float: the frame, the halo, the border of
  a text being written and the corner handles of a turned object are drawn turned; the frame of
  several holds their turned boxes, square to the board.
- **The handle of one object** lies 56 px above its own top, not 24 px above the frame: 24 px is
  where the quick-connect handle above it is (`quick-connect.md`), which would take the press. Its
  line starts above that handle. Several objects keep the spec's 24 px above their frame. The
  cursor is `grab`, `grabbing` while turning; the angle shows in a label right of and under the
  pointer.
- **Quick-connect handles** are not shown on a turned brick: a copy's place is worked out square
  to the board.
- **Several turned together** (`turnFrom` in the selection, `turnBy` in the inspector): a frame
  among them moves round the centre without turning; the free ends and points of the arrows
  selected turn too. A group resized by its frame scales a turned member's centre and its own
  sides by the frame's factors, which is exact for a uniform scale only.
- **Arrows:** `anchorEnd` takes the brick's angle. The end's place turns with the brick, its side
  becomes the axis nearest its turned outward direction, and its box the box that holds the
  brick turned, the end lying inside it by `inset`, as an end on an ellipse does. The A and L tools
  pick the anchor nearest the pointer in the brick's own frame. The arrows' store keeps the angle
  of the bricks it reads from chunks.
- **The inspector's Angle row** is a text field in degrees (Enter or leaving it sets it; Escape
  puts it back) and the two quarter turns, hidden when every brick is a frame.
- **Not built:** the bench's pan scenario on a board a tenth turned (the seed has `--turned`, but a
  fourth 1 000 000 stand was not added to the bench); routing around a turned brick takes the box
  that holds it.
