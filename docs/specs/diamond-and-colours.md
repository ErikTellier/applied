# Diamond and colours: a decision shape, and a colour for lines and texts

- **Status:** Built on 2026-12-09 (approved the same day)
- **Depends on:**
  - the ellipse (`docs/specs/ellipse.md`, done): the shape field, its two style bits, the outline
    the drawing, the hit test, the text, the halo and the anchors follow;
  - the note (`docs/specs/note.md`, done): the third shape;
  - the arrows and their text (`docs/specs/arrows.md`, `docs/specs/arrow-text.md`, done): the
    line, its heads and its label;
  - the inspector (`docs/specs/inspector.md`, done): its sections and swatches.
- **Place in the plan:** the first of the diagram features in the order validated on 2026-12-09
  (diamond and colours; free text; frames; quick connect; heads and curves; routing around bricks;
  rich text; icons). The diagram gallery (`pnpm seed --kind diagrams`) takes both at once.

## Objective

A flowchart's decisions are drawn as yellow rectangles today, and nothing on a board can be red:
an error path, a blocking link or a warning look like everything else. This step adds:

1. **The diamond**, a fourth shape, drawn with D: a brick like the ellipse, its outline the
   diamond inscribed in its box.
2. **A colour** for every brick and every arrow, chosen from eight: for a brick, its border and
   its text; for an arrow, its line, its heads and its label. The fills stay as they are.

Both stay fluid at 1 000 000 bricks: no byte more for a brick on the GPU or in a chunk, and none
for an arrow.

## Use cases

1. **A person draws a decision:** they press D, drag a diamond, write "Payment accepted?" in it
   and join it with two arrows labelled "yes" and "no".
2. **A person marks an error path:** they select the arrow and the box of the error branch and
   choose Red in the inspector; the border, the text, the line, its head and its label turn red.
3. **A person colours a group:** they select the services of an architecture and choose Green;
   each keeps its own fill.
4. **A person changes a shape:** a rectangle drawn first becomes a diamond from the inspector's
   Shape row, its text, its colour and its arrows kept.

## Key functionality

1. **The diamond.** Shape 3 (after rectangle 0, ellipse 1, note 2): the diamond whose corners are
   the middles of the box's sides. Like the ellipse:
   - **The tool:** Diamond (D), after Ellipse in the tool bar, works as Rectangle does; a click
     makes a diamond of **200 × 120 units** centred on the point; white, a thin border, the colour
     Ink, an empty text of size M; then back to Select.
   - **The drawing:** on the GPU, by the bricks' instanced quads and a signed distance to the
     diamond, sharp at every zoom; its corners slightly rounded, with the radius of a rectangle's
     corners; a dashed border cut along its perimeter; the preview tiles paint it as a diamond.
   - **Its text:** laid out in the rectangle inscribed in the diamond (half the width × half the
     height), centred, with the rectangle's padding; by the GPU, in HTML and while editing.
   - **Hit test and halo:** a press finds it only inside its outline; the hover halo follows the
     outline; the selection frame and the marquee stay on the box.
   - **Arrows:** an anchor keeps its side and its place along it; on a diamond it is the point of
     the outline found from that side, so the middles of the sides are its four corners; the route
     leaves straight out from that point, as from an ellipse.
2. **The colours.** Eight, in this order, each strong enough on white and on the fills:

   | #   | Name   | Line and border | Text      |
   | --- | ------ | --------------- | --------- |
   | 0   | Ink    | `#3B4250`       | `#1D2128` |
   | 1   | Grey   | `#868E9C`       | `#5C6370` |
   | 2   | Blue   | `#3366D6`       | `#2B57B8` |
   | 3   | Green  | `#2F9E5B`       | `#237A46` |
   | 4   | Amber  | `#D19A1A`       | `#8F6610` |
   | 5   | Orange | `#E8590C`       | `#B8460A` |
   | 6   | Red    | `#E03131`       | `#B32525` |
   | 7   | Violet | `#7048E8`       | `#5A38C2` |

   Ink is today's look, the default: every brick and arrow so far is Ink. A text takes its
   colour's darker shade, so it reads on the colour's own fill (blue on Blue, and so on).
   - **A brick:** the colour draws its border and its text; a brick without border shows it in
     its text only. A note keeps its slip and takes the colour in its text.
   - **An arrow:** the colour draws its line, its heads and its label.
   - **Selected:** a selected arrow is drawn in the selection's blue as today, whatever its
     colour; the selected label too. A brick's selection frame is unchanged.

3. **The inspector.**
   - **Colour**, a new section first among a brick's (Colour, Fill, Border, Text) and an arrow's
     (Colour, Line, Text): the eight swatches as filled circles; the one every selected object
     has is pressed; it applies to the bricks and the arrows selected together.
   - **Shape**, a row in the brick's head: Rectangle, Ellipse, Diamond (a note stays a note: it is
     not offered for notes, and the row is hidden when a note is selected).
   - The head names a diamond "Diamond", and "Shapes" for a mix.
4. **Everything else, unchanged.** The shape and the colour are fields: copy and paste, duplicate,
   undo and redo, the other pages and the saving carry them with no new code path.
5. **The gallery.** `crates/applied-server/src/diagrams.rs` takes them: the checkout flow's
   decisions become diamonds, its error branch and the sprint's "blocks" link turn red, the
   lifecycle's states and the architecture's groups take colours, and the legend gains a row of
   shapes and a row of colours.

## Technical requirements and design

### Data and API

- **Database:** a migration lets `shape` take 3 (`CHECK (shape IN (0, 1, 2, 3))`) and adds
  `color INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7)` to the bricks and to the
  arrows.
- **Changes:** `create` and `update` take an optional `color` (0 to 7) for bricks and arrows, and
  `shape` up to 3; both languages check them, with shared fixtures.
- **Chunks:** the colour takes bits 3–5 of the `fill` byte, whose bits 0–2 hold the fill (bits 6–7
  stay free). A brick stays 19 bytes. `CHUNK_VERSION` goes from 4 to 5; versions 3 and 4 are still
  read, their bricks Ink. The diamond is the last value of the shape's two bits.
- **Arrows' snapshot:** the colour takes bits 2–4 of the texts' sizes byte, renamed `style` (bits
  0–1 the label's size). An arrow stays 47 bytes. Version 4; versions 1 to 3 still read, Ink.
- **Preview raster:** diamonds painted as diamonds; borders in their colour.
- **Seed:** the random seed draws a colour for a brick in five and an arrow in five, and a diamond
  for a brick in ten (taken from the rectangles), so the bench measures them.

### Front

- **Bricks on the GPU:** the instance keeps its 20 bytes, but its last four hold the fill's index,
  the colour's index, a spare byte and the style, in place of the fill's red, green and blue. The
  shader reads both colours from two palettes of eight in uniforms. The live layer writes indices.
- **Texts on the GPU:** a glyph's last float, the brick's rank, also carries the colour (rank × 8 +
  colour, exact in a float32 below 2²¹ bricks a cell); the glyph shader takes the shade from a
  palette uniform. No float more a glyph.
- **Arrows on the GPU:** the colour goes into the instance's flags float (bits 2–4); the arrows'
  shader takes it from a palette uniform. The labels' meshes take a colour per glyph the same way
  as the bricks' texts.
- **HTML texts and the text editor:** the text's colour from the same table.
- **Diamond:** `holds` (`|dx| + |dy| ≤ 1` in the box's halves), the text box, the halo, the
  anchors (`arrow-route.ts`) and the dashes, beside the ellipse's.
- **Inspector:** the Colour section and the Shape row (`inspector-state.ts`, `inspector-edits.ts`,
  `ui/inspector.tsx`); the tool bar's Diamond button and the D key.

### Performance

- No byte more a brick, a glyph or an arrow, in a chunk, a snapshot or on the GPU; no per-frame
  allocation; the palettes are uniforms set once.
- The shader's diamond branch is uniform per brick, as the ellipse's.
- The bench at 1 000 000 bricks (a tenth diamonds, a fifth coloured) stays within the spec's
  thresholds and the baseline.

## Tests and benchmark

- **Unit:** the fill byte's and the arrow style byte's bits in both languages, with fixtures; the
  older versions read as Ink; the diamond's hit test, text box and anchors; the glyph rank's
  packing; the inspector's Colour section and Shape row (state and edits).
- **Server:** a diamond and a coloured brick and arrow created and updated, baked, and painted in
  the preview; a colour out of range refused.
- **E2E (`board-diamond-colours.spec.ts`):** a diamond drawn with D, kept after a reload, its
  corner of the box not selecting it; its text inside; an arrow on its top corner; a brick and an
  arrow turned Red from the inspector, read back in their pixels (border, text, line, label), on
  a second page, and undone; a rectangle made a diamond from the Shape row.
- **Bench:** the existing scenarios on boards reseeded with diamonds and colours.

## Acceptance criteria

1. D draws a diamond by a drag or a click; it is drawn sharp at every zoom, dashed or not, and as
   a diamond in the preview.
2. A press outside its outline, in its box, finds what lies beneath; its text lies inside it.
3. Arrows anchor to its outline, its corners at the middles of the sides.
4. The inspector's Colour section colours the selected bricks' borders and texts and the selected
   arrows' lines, heads and labels; the Shape row turns a rectangle, an ellipse or a diamond into
   another.
5. Copy, paste, undo, redo, the other pages and a reload keep shapes and colours.
6. Boards baked before are drawn as before, Ink.
7. The gallery shows diamonds and colours.
8. `pnpm check:full` passes, and the bench passes against its baseline.

## Out of scope

- A colour for the fill beyond the eight fills, a colour picker, or opacity.
- A text colour apart from its border's (see the open questions).
- Other shapes (hexagon, cylinder, parallelogram) and a note's slip in other colours.
- Arrows' heads and curves (the fifth feature of the plan).

## Open questions

1. **One colour or two for a brick:** one colour for the border and the text is proposed (as in
   tldraw and Excalidraw); a separate text colour would need three more bits the fill byte does
   not have.
2. **A selected coloured arrow:** drawn in the selection's blue as today is proposed; the other
   way keeps its colour and adds a blue halo under it.
3. **The Shape row** in the inspector: proposed in this step, as it costs little now that there
   are three shapes to turn into one another.
4. **The palette:** the eight colours above, shown in the design canvas.

## Validation

Approved by the user on 2026-12-09, with the render proposal in the design canvas.

## As built

- `CHUNK_VERSION` became 6, not 5: the chunk's byte `fill` is now the paint (fill in bits 0–2,
  colour in bits 3–5). Versions 5, 4 and 3 are still read, their bricks in Ink. The arrow
  snapshot is version 4 (its `textSizes` column renamed `styles`: text size in bits 0–1, colour
  in bits 2–4); version 3 is still read.
- The brick's GPU instance carries the fill and colour indices (bytes 16 and 17) rather than the
  fill's RGB; the shaders look both up in palettes generated from the contracts
  (`palette-glsl.ts`).
- A glyph's colour rides in its u0 (`u0 + color × COLOR_STEP`) rather than in its rank: ranks
  reach 2^22, and a colour multiplied into them would leave float32's exact integers.
- The design's six border colours, shown disabled until now, gave way to the Colour section;
  the Shape row sits under the head. Changing a shape refits a brick that follows its text (a
  diamond's text box is smaller).
- The seed makes a tenth of the bricks diamonds and about a fifth coloured, the colour derived
  from an existing draw so a seed gives the same board as before. The e2e pixel tests that
  expected the default ink pick Ink bricks.
- The gallery: the checkout's decisions are amber diamonds and its error path red; the
  architecture's groups are grey and its external systems violet; the mind map's branches each
  have a colour; the sprint's blocking link is red; the legend has a Diamond and a Colours row.
