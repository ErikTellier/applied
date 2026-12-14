# More shapes: triangle, star, cross, arrow, callout, document, cylinder, cloud

- **Status:** Approved (2026-12-14). Built one figure at a time, from the Triangle.
- **Depends on:**
  - free values (`docs/specs/free-values.md`, done): a rectangle's free look, its corners, slant,
    points and opacity packed in one uint32, bits 27–30 kept at 0;
  - the inspector per element (`docs/specs/inspector-per-element.md`, done): the Shape place
    and its choices (`SHAPE_FORMS`).
- **Place in the plan:** step 5, the last of the plan asked on 2026-12-14 ("pareil les shapes
  etc"): the shape library, after free values and the inspector per element.
- **Design:** the Shape place of P1-Epuree's inspector card; the mockup shown in the conversation
  on 2026-12-14.

## Objective

A box can be any of eight more figures, drawn, hit, anchored and previewed as exactly as a
rectangle is today, still fluid with a million bricks.

## Use cases

1. **A flowchart:** a person draws a box and picks Cylinder in Shape for a database, Document
   for a report. Arrows meet their outlines.
2. **A sketch:** a person picks Star, Cloud or Callout; the text stays inside the figure.
3. **Back:** a person picks Rectangle again; the box is a rectangle of the same size.
4. **An agent** draws a cylinder through the MCP tools, by its name.

## Key functionality

1. **Eight figures,** each a rectangle's look: Triangle, Star, Cross, Arrow (a block arrow
   pointing right), Callout (a rounded box with a tail), Document (a wavy bottom), Cylinder,
   Cloud. Each fills its box; the box stays the brick's place and size.
2. **In Shape,** after today's seven choices, pressed when the brick has it. Picking one keeps
   the brick's size and its fill's opacity, as the other choices do; a dot leaving for one of
   them gets a new box's size.
3. **Their settings:** the corners' radius rounds the polygon figures (Triangle, Star, Cross,
   Arrow, Callout). Slant and Points belong to today's outline alone: hidden for a figure.
4. **Their text** lies in the figure's own text box (a triangle's in its lower middle, a
   cylinder's under its top), so a box that follows its text grows to hold it.
5. **The same everywhere:** drawn by the GPU, hit by its outline (a click beside a star's point
   meets nothing), arrows anchored on its outline, its selection halo, the server's preview
   tiles, and the agents.
6. **Each figure turns,** takes a border, dashes and an opacity like a rectangle.

## Technical requirements and design

- **Storage:** the free look's bits 27–30 hold the figure, 0 for today's outline, 1 to 8 for the
  eight (Triangle, Star, Cross, Arrow, Callout, Document, Cylinder, Cloud). A look with a figure is
  always a free look. `isLook` / `is_look` accept figures 0 to 8; the brick stays
  SHAPE_RECTANGLE. No chunk version, no migration: the look is already a uint32 in the chunk, the
  GPU instance and SQLite.
- **One outline per figure, in both contracts** (`board.look.ts`, `look.rs`): `figurePath(box,
look)`, a closed polygon, its curves sampled (at most 48 vertices), for the hit test, the
  arrows' anchors, the halo and the server's raster; and `figureTextBox(box, look)`. The fixtures
  hold one path per figure, checked by both test suites.
- **The GPU:** the brick shader's fragment stage draws each figure from its own signed distance
  (an isosceles triangle, a five-point star, a cross, an arrow, a box with a tail, a box with a
  wavy bottom, a box with two ellipses, a union of circles), rounded by the radius, chosen by the
  figure in the look. No new attribute: the look is already there. A brick without a figure takes
  the same path as today.
- **The inspector:** `SHAPE_FORMS` gains the eight; Shape shows its fifteen choices as icons with
  their names in tooltips, in rows of five (the chips no longer fit).
- **The agents:** `shape` accepts the eight names; the read-back gives them.
- **Bench:** the brick shader is on the hot path. The bench is run when the user asks, before the
  last commit.

## Acceptance criteria

1. Each figure can be picked in Shape, is drawn as its name says, and back to Rectangle.
2. A click inside a figure's box but outside its outline meets nothing; inside meets the brick.
3. An arrow drawn to a figure ends on its outline.
4. Each figure turns, takes a border, a dashed border and an opacity.
5. The server's preview shows the figure.
6. An agent creates and reads back a cylinder.
7. With a million bricks, a tenth of them figures, the bench stays within its thresholds.

## Out of scope

- A figure's own settings (a star's number of points, an arrow's head size, a callout's tail
  place): fixed for each figure here.
- A shape of its own drawn by hand, or imported (SVG).
- The dock's shape tool offering the figures: Shape changes a box once drawn.

## Open questions

None left. Settled on approval (2026-12-14): one figure at a time from the Triangle, in the
order above, each committed alone; Shape as fifteen icons in rows of five; the corners' radius
rounds the polygon figures.

## Validation

- `pnpm check` after each figure; `pnpm check:full` before each commit.
- In the running app: each figure picked, turned, bordered, linked by an arrow, previewed.
- `pnpm bench:quick` when asked, before the last figure's commit.

## As built

### 1. Triangle (2026-12-14)

- **The figure in the look:** `FIGURE_TRIANGLE` (1) in a free look's bits 27–30, read by
  `figureOf` / `figure_of`; `FreeLook` gains `figure` (absent in TypeScript for none).
  `isLook` / `is_look` accept the figures built so far (`MAX_FIGURE`), so a later figure's
  number is refused until it is built. A look with a figure is never packed as presets.
- **The lock moved out of the look:** the GPU instance kept the lock in the look's bit 30, a
  figure's bit. It is now bit 7 of the border's byte (a width, at most `MAX_BORDER_HALVES`, 24,
  takes 5 bits); the shader masks the width to 7 bits.
- **No `figurePath` of its own:** a polygon figure is `outline()` in both contracts with its
  own vertices (the triangle's apex at the top's middle, its base the box's bottom), so the
  hit test, arrows' anchors, the server's preview and thumbnails, the agents' anchors and the
  fixtures follow it with no change. Slant and points are unused for a figure. The radius is held
  to the distance from the box's centre to the nearest edge, as before.
- **The GPU:** `outlineOf` in the brick shader takes the figure and builds the same three
  vertices, padded to six; no new attribute and no new SDF.
- **Its text:** `figureTextBox` (TypeScript only: the server lays out no text) gives the
  largest rectangle of the box's proportions on the base, half its width and height.
  `layoutText`, `textHeight` and `fitBox` take the look; the layout's `offsetY` moves the text
  down (glyphs and HTML texts alike), and the text editor's box follows it.
- **The halo:** `figureHalo` draws the hovered figure's halo as segments along its outline
  grown by the halo, its corners in six steps, turned with the brick.
- **The inspector:** Shape is a grid of icons, five a row, named in tooltips; Triangle follows
  Dot. A triangle is the Triangle whatever its corners. Slant and Points are hidden for a figure.
- **The agents:** `triangle` among the box shapes, read back by name.

### 2. Star (2026-12-14)

- **`FIGURE_STAR` (2):** a regular five-point star (its valleys at (3 − √5) / 2 of its points'
  reach), a point up, its ten vertices stretched to fill the box. `outline()` gives them as its
  points; its corners' radius rounds the points, held to a quarter of the shorter side, the star
  drawn round them being the box's shrunk by the radius on every side. The valleys stay sharp.
- **A concave outline:** the inside of `polygonDistance` / `polygon_distance` is now counted by
  the crossings of a ray (even-odd), which gives the same answer for the convex outlines (all
  the fixtures before unchanged) and the right one for a star. The changes fixture that refused
  an unbuilt figure now uses figure 15, refused until step 5's end.
- **The GPU:** a star is no convex polygon of six vertices: the vertex stage passes the
  rounded star's half size, and the fragment stage's `star()` builds its ten vertices and its
  signed distance (nearest edge, crossings for the sign). `vLook.x` is 2 for a star.
- **Its text:** the largest rectangle the star holds, from the line of its upper valleys down to
  its lower valley and as wide as its side valleys: 38 % of the box each way. A first try under
  the inner pentagon's top edge gave 24 % of the width and cut a short word; dropped.
- **The halo:** at a valley, the two edges moved out end where they meet, with no arc.
- **The inspector and the agents:** Star after Triangle; `"star"` among the box shapes.

### 3. Cross (2026-12-14)

- **`FIGURE_CROSS` (3):** a plus, each arm a third of the box across, twelve vertices. Its outer
  corners are rounded by the radius, held to a sixth of the shorter side so the arms keep a
  width; its inner corners stay sharp (its inside is the same cross moved in by the radius).
  The crossings' inside test and the halo's joins, built for the star, take it as they are.
- **The GPU:** the union of its two bars moved in by the radius, `crossShape()`, the nearer of
  two boxes' distances: exact outside, which is where the edge and the border are drawn.
  `vLook.x` is 3. The name `cross` is GLSL's own function: redeclaring it stopped the shader
  from compiling, and no brick was drawn until it was renamed (the unit tests cannot see it; the
  e2e suite does).
- **Its text:** its bar across, the whole width and the middle third.
- **The inspector and the agents:** Cross after Star; `"cross"` among the box shapes.

### 4–8. Arrow, Callout, Document, Cylinder, Cloud (2026-12-14)

Built together, at the user's word, rather than one commit each.

- **One polygon each:** `FIGURE_ARROW` (4) to `FIGURE_CLOUD` (8), drawn by `shapePoints()` /
  `shape_points()` in both contracts and `figureVertex()` in the shader, the same vertices
  everywhere. The curves are sampled: a document's wave in 24 steps (8 % of its height deep), a
  cylinder's two ends in 16 steps each (a sixth of its height, a quarter of its width at most),
  a cloud of 8 bumps in 48 steps (its valleys at 82 % of its half sides, a bump on each of its
  box's sides). The arrow's head takes 45 % of its width, 60 % of its height at most; the
  callout's tail is the bottom fifth, at its left.
- **The radius:** it rounds the arrow and the callout (at most a sixth of the shorter side), not
  the curved three (`figureRounds()`); the inspector hides Corners for those.
- **The GPU:** one generic path, `figurePolygon()`: the nearest of the polygon's edges, inside by
  the crossings, a loop of at most 48 vertices computed in the fragment stage. It costs more per
  pixel than the other figures, only on those bricks. A cylinder's front rim is drawn as its
  border, dashed when it is.
- **Their text:** an arrow's in its shaft, a callout's above its tail, a document's above its
  wave, a cylinder's under its rim, a cloud's in the rectangle its valleys hold.
- **The inspector and the agents:** the 15 forms in rows of 5; `"arrow"`, `"callout"`,
  `"document"`, `"cylinder"`, `"cloud"` among the box shapes, read back by the figure's index.
- **Fixtures:** two per figure in `looks.json` (46 in all), checked by both suites.
