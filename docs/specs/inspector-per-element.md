# The inspector, element by element

- **Status:** Built (2026-12-14), in four pieces: the floating bar, Shape, the places per
  element, then no scroll bar.
- **Depends on:**
  - the inspector and its panel (`docs/specs/inspector.md`, `docs/specs/selection-tab.md`, done);
  - free values (`docs/specs/free-values.md`, done): any colour, free corners, slant, points,
    opacity, border width and text size, each a slider with its presets.
- **Place in the plan:** the second of the two steps asked on 2026-12-14: "revoir les éléments
  dans l'inspecteur pour chaque élément et remove la toolbar qui pop quand on sélectionne un
  élément; supprimer les scrollbar, les textes qui dépassent, les trucs qui n'ont pas de sens; le
  outline qui change le shape et quand c'est dot c'est irréversible, alors que ça devrait être
  dans shape". A wider shape library is the step after this one.
- **Design:** the inspector card of P1-Epuree (`.design/project/P1-Epuree.dc.html`), at the top
  right; the mockups per element shown in the conversation on 2026-12-14.

## Objective

Each kind of element shows, in the inspector, the settings it has and no other, in one order,
without a scroll bar or a text cut, and with no floating bar over the board. Every choice can be
undone by another choice in the same place.

## Use cases

1. **A box:** a person selects a rectangle. The inspector shows its shape, its fill, its border,
   its text, its angle and its arrangement. No bar appears over the board.
2. **Back from a dot:** a person turns a box into a Dot, then picks Rectangle in the same Shape
   place. The box is a rectangle again, of a new box's size about its centre.
3. **A free text:** a person selects a free text. The inspector shows its text and its angle; no
   fill, no border, no shape.
4. **Several bricks:** a person selects three boxes. The inspector shows their common settings,
   then Align and Distribute, which were in the floating bar.
5. **A small window:** the panel is taller than the window. It scrolls with the wheel, with no
   scroll bar shown, and no label is cut.

## Key functionality

1. **No floating bar.** The selection bar over the board goes. What only it held moves to the
   inspector: Replace the icon (an icon's own place), Align and Distribute (Arrange, from two
   bricks selected). Group, Ungroup and Unlock are already there.
2. **Shape is one place.** Rectangle, Ellipse and Diamond, then the outline presets as shapes:
   Rounded (today's Process), Terminal, Input / output, Preparation and Dot. One is pressed when
   the brick matches it; picking another always goes to it. Corners, Slant and Points follow, only
   for the shapes drawn from a rectangle. The Outline section goes.
3. **Dot is reversible.** Dot brings the brick to 16 × 16 about its centre, as today. Picking any
   other shape on a dot brings it back to a new box's size about its centre.
4. **Only what applies,** in this order:

   | Element               | Places                                                                      |
   | --------------------- | --------------------------------------------------------------------------- |
   | Box (rect., ellipse…) | Shape · Fill (and opacity) · Border (width, style) · Text · Angle · Arrange |
   | Note                  | Fill · Border · Text · Angle · Arrange                                      |
   | Free text             | Text · Angle · Arrange                                                      |
   | Frame                 | Layout · Fill · Border · Title (size, colour) · Arrange                     |
   | Picture               | Border (width, colour) · Angle · Arrange, and its file's details            |
   | Icon                  | Colour · Replace the icon · Angle · Arrange                                 |
   | Stroke                | Colour · Width · Kind · Arrange                                             |
   | Page card             | Open page · Arrange                                                         |
   | Arrow                 | as today                                                                    |
   | Several kinds         | the places they share · Arrange (with Align and Distribute)                 |

   Text is its size, alignment, colour, lines' styles and headings. A place of one setting shows
   no title of its own.

5. **No scroll bar, no text cut.** The panel scrolls with the wheel or the keyboard, its scroll
   bar hidden, as the page tree's. A row too wide for the panel wraps to a second line (the Lines
   row today); a label never ends in "…" except a brick's name in the head.

## Technical requirements and design

- `src/ui/inspector.tsx`: one `…Places` component per element kind, from the table; the Shape
  place built from `SHAPES` and `LOOK_PRESETS`; `OutlineBody` folded into it.
- `src/board/inspector-edits.ts`: a shape that is an outline preset sets the shape and the look in
  one change; leaving Dot sets the size back, in the same change (one history step).
- `src/ui/shell/selection-bar.tsx` and its styles go, with its tests; the e2e specs that press its
  buttons press the inspector's instead.
- `styles.css`: the panel's scroll bar hidden (`scrollbar-width: none`), rows wrapping.
- No change to the bricks, the chunk, the server or the agents.

## Acceptance criteria

1. Selecting any element shows no bar over the board.
2. For each kind in the table, the inspector shows its places and no other.
3. Rectangle → Dot → Rectangle gives back a rectangle of a new box's size, in two history steps.
4. The Outline section is gone; its presets are pressed in Shape when the brick matches.
5. Align, Distribute and Replace the icon work from the inspector.
6. At the panel's narrowest and in a window 600 px high: no scroll bar seen, no label cut.

## Out of scope

- New shapes (triangle, star, cylinder…): the next step.
- The arrows' inspector, kept as it is.
- Keyboard shortcuts of the floating bar's actions, kept.

## Open questions

None left. Settled on approval (2026-12-14): after a dot, a new box's size (no new field); notes
keep their border.

## Validation

- `pnpm check`, then `pnpm check:full` before the commit.
- In the running app: select each kind of element, a mix, and a small window.

## As built

### First piece: no floating bar

- The selection bar (`ui/shell/selection-bar.tsx`, its styles, `bar-place.ts`) is gone, with its
  unit test. So is what only fed it: the selection's box on the screen (`board/selection-box.ts`),
  carried to the screen at every move of the view, and the shell's `textEditing`.
- Replace icon was already in the inspector. Align and Distribute join Arrange, a line of their
  own above Group, Order, Lock and Delete, for two bricks or more (not arrows, not locked), as the
  bar had them. They are named by their edges ("Align left edges", "Align top edges"…) so they
  are not taken for the text's alignment, which is also "Align left".
- The e2e tests that pressed the bar press the inspector; the align test also checks that no bar
  shows over the board.

### Second piece: Shape is one place, Dot reversible

- Shape holds seven choices (`SHAPE_FORMS`): Rectangle, Ellipse, Diamond, Terminal, Input /
  output, Preparation, Dot. Rectangle is today's Process (the default outline, 8-unit corners),
  so the spec's "Rounded" is Rectangle itself rather than a second name for the same outline.
  One choice is pressed when every brick has it (`formOf`); a rectangle whose outline is its own
  presses none.
- A choice is one property, `form`, and one change per brick (`formEdits`): shape and outline
  together, the fill's opacity kept (a preset used to reset it). An ellipse or a diamond becomes a
  rectangle when an outline is chosen. Dot brings the brick to 16 × 16 about its centre; any other
  choice on a dot gives it a click's size of its new shape (176 × 72, 160 × 100 or 200 × 120)
  about the same centre. A dot is a pill of 16 a side.
- Corners, Slant and Points follow, for rectangles but a dot, each labelled once (the row's own
  label; the titles above them went). The Outline extra, `lookPreset` and `LOOK_PRESETS` are
  gone, and so is the `SHAPES` list.
- Tests: `formOf` and `formEdits` units; an e2e Rectangle → Dot → Rectangle with its sizes and
  two undos.

### Third piece: only what applies, in one order

- Boxes, notes, free texts and frames share one order: Shape (or Layout), Fill, Opacity,
  Border, Border style, Text (or Title), the text's colour, Lines and Headings, Angle, then
  Arrange. Before, the opacity, the border's style and the text's colour came after the text,
  as the ribbon's extras did.
- A frame no longer shows Lines and Headings: its title is one line of its size and colour.
  It still has no angle.
- An icon gains its Angle, which it already took (an icon turns).
- A page card keeps its Fill, though the table gave it only Open page: its tile is drawn in its
  fill (docs/specs/page-cards-tile.md), so the colour applies.
- Pictures, strokes and arrows were already as the table says.

### Fourth piece: no scroll bar, no text cut

- The panel scrolls by the wheel, the touchpad and the keyboard, its bar hidden
  (`scrollbar-width: none`), as the page tree's. That also gives its 16 px back to the settings.
- What was wider than the panel's value column (156 px) was three groups of segments: Corners'
  presets (188 px), Slant's (158) and Lines (162). Segments now share the row's width, each as
  wide as its word, and wrap to a second line only when they cannot fit; none does today.
- Checked in the app on a box, a note, an arrow, a free text, a frame and a mixed selection, and
  in a window 600 px high: no bar, nothing past the panel, no label cut. An e2e test holds the
  short window's case.
