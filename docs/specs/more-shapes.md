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
