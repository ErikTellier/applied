# The inspector, Figma-like: every element and the page

- **Status:** Built (2026-12-14), on `feature/inspector-figma`; see As built.
- **Depends on:** the inspector element by element (`docs/specs/inspector-per-element.md`, done),
  free values (`docs/specs/free-values.md`, done). Wave 1 of `docs/specs/figma-like-pocs.md`,
  built beside the Storage.
- **Place in the plan:** asked on 2026-12-14 after the canvas of proposals: "le but final c'est de
  pouvoir faire du Figma-like visuel", "il manque un inspecteur du canvas quand rien n'est
  sélectionné". It replaces the corners' icons fix (folded in here).
- **Design:** https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW, the ten panels.

## Objective

The inspector reads like Figma's: sections with a title on the left and their icons on the right,
number fields with an icon or a letter in front, a colour as one row (swatch, hex, opacity),
choices as icons with their name in a tooltip, presets behind a field's chevron rather than a row
of words. It shows what a selected element is (its size and place too) so that a person checks an
agent's POC and touches it up, and it shows the page when nothing is selected.

This step redraws **today's values**. The values that wave 2 adds (font, shadow, sizing…) are
added to these panels by their own specs.

## Use cases

1. **Exact size:** a person selects a box, reads W 176 H 72 X 1 240 Y 380, types 200 in W. The box
   is 200 wide, its arrows and its frame's layout follow; Ctrl+Z gives it back.
2. **Corners as icons:** the person picks Large among four corner icons, or types 12 in the
   corners field.
3. **Several boxes:** three boxes of different widths read W "Mixed"; typing 120 makes all three
   120 wide, each keeping its own left edge.
4. **Nothing selected:** the person clicks the board's background. The inspector shows the page:
   its folder, its date, and the sections that `page-settings.md` fills.

## Key functionality

1. **Shared controls** (`ui/inspector/controls.tsx`), used by every panel:
   - `Section`: a title and, on its right, its actions (+, −, icons); no title for a section of
     one row only (the head).
   - `NumberField`: an icon or a letter in front, the value, a unit when it helps; typed, or
     dragged on its icon to change it (Shift: by 10); Enter or leaving the field sets it, Escape
     gives it back; "Mixed" when the selection differs; a chevron opens its presets when it has
     some (corners, slant, points, text size, widths).
   - `ColourRow`: swatch, hex, opacity in %; the swatch opens today's colour picker; − removes the
     fill or the border where that has a meaning.
   - `IconChoices`: a segmented row of icons, the name and key in a tooltip and `aria-label`.
   - `Switch`: an on/off with its label on the left.
2. **Layout section** for every brick but strokes: W, H, X, Y, the angle, and a quarter turn.
   - X and Y are the top-left corner of the brick's box before its turn, in units; W and H are its
     size, within the brick's minimum and 2 047. Setting W or H marks it `handSized`, as a resize by
     hand does. A free text's H reads Auto and cannot be typed.
   - A picture's and an icon's W and H keep their ratio while the lock is pressed (pressed by
     default); a box's lock is off by default.
   - For several elements, each takes the value typed; X and Y move each to the value (not the
     group), as Figma does.
   - Corners (rectangles, the shapes drawn from one): a field and four icons (square, default,
     large, pill) in place of today's words. Slant and points: fields with their icon, presets
     behind the chevron.
3. **Panels per element,** in this order (the canvas's):

   | Element       | Sections                                                                                                                             |
   | ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
   | Box           | Shape (a picker: icon and name, the 15 shapes in its menu) · Layout · Fill · Stroke (colour, width, style) · Text · Arrange          |
   | Note          | Layout · Fill (its colours as dots, then the row) · Stroke · Text · Arrange                                                          |
   | Free text     | Layout (W fixed or Auto) · Text (with its colour) · Arrange                                                                          |
   | Frame         | Auto layout (7 modes as icons, gap, padding, columns, direction, children) · Layout · Fill · Stroke · Title (size, colour) · Arrange |
   | Picture       | head with Download; its file's name and size · Layout (ratio lock, Original proportions as an icon) · Stroke · Arrange               |
   | Icon          | Icon (its tile, set and name, Replace) · Colour · Layout · Arrange                                                                   |
   | Stroke        | Kind (pen, highlighter) · Stroke (colour, width) · Arrange                                                                           |
   | Arrow         | Path (routes, Auto route) · Ends (two head pickers, swap) · Stroke · Label · Free end (Follows as a switch) · Arrange                |
   | Several kinds | Align and Distribute first · the sections they share · Arrange                                                                       |
   | Nothing       | the page: its name and kind, Folder, Created; then `page-settings.md`'s sections                                                     |
   - **Text** is a style menu (Body, H3, H2, H1: today's heading sizes), the size field, the
     alignment's three icons, the line styles' icons (bold, italic, mono, bullets; Title is the
     menu's H1), and the colour row.
   - Today's gap and padding sizes (0, S, M, L, XL) become number fields showing their units, with
     the presets behind the chevron; free values come with `frame-sizing.md`.
   - Today's arrow widths (Thin, Thick) and label sizes stay presets in their fields until
     `arrow-free-values.md`.

4. **No words where an icon does** (the user's rule for the ribbon, kept here): the shape, the
   ends' heads, the corners, the routes, the layout modes, the kinds, the alignments are icons.
   Words stay for a section's title, a field's unit and the style menu.
5. **The inspector's files:** `inspector.tsx` (2 200 lines) is split into `ui/inspector/` with
   one file per panel (`box.tsx`, `note.tsx`, `text.tsx`, `frame.tsx`, `picture.tsx`, `icon.tsx`,
   `stroke.tsx`, `arrow.tsx`, `mixed.tsx`, `page.tsx`), the shared `controls.tsx` and
   `sections.tsx` (Layout, Fill, Stroke, Text, Arrange), so wave 2's sessions each edit their own.

## Technical requirements and design

- `board/inspector-state.ts`: `x`, `y`, `width`, `height` (`Common<number>`), and the ratio lock's
  default by kind.
- `board/inspector-edits.ts`: `layoutBoxEdits(property, value)` making one `update` per brick
  (x, y, width, height, `handSized`), clamped by `minSideOf` and `MAX_BRICK_SIDE`, a free text's
  height from `textHeight`; through `history.apply` so arrows and layouts follow (`expand`).
- `board/board-engine.ts`: `edit` routes `x`, `y`, `width`, `height` to it.
- Panel CSS in `ui/shell/inspector-panel.css`: rows of 28 px, fields on `#F4F5F7`, 6 px corners,
  as the canvas.
- No change to the contracts, the chunk, the server or the agents.

## Acceptance criteria

1. Each kind of element shows the sections of the table, in that order, and the page shows when
   nothing is selected.
2. W, H, X and Y set a brick exactly, in one history step, arrows and layouts following; a value
   under the minimum is raised to it.
3. Every choice of the table that was words is icons, each with its tooltip.
4. The e2e and unit tests that read the old labels read the new controls; no scroll bar, no text
   cut (`inspector-per-element.md`'s criterion 6 still holds).

## Out of scope

- The values of wave 2 (font, line height, shadow, image fill, sizing, free gap and padding,
  arrow width, page settings): each spec adds its rows.
- Constraints, and X / Y relative to the frame a brick is in (they are the page's).

## Open questions

1. Should X and Y be relative to the frame a brick is in, as in Figma? Proposed: the page's in
   this step; a frame's own coordinates are a follow-up if agents need them.

## Validation

- `pnpm check`, then `pnpm check:full`.
- In the running app: select each kind, a mix and nothing; type W, H, X and Y; compare with the
  canvas.

## As built

- **Files:** `ui/inspector.tsx` is gone; `ui/inspector/` holds `controls.tsx` (Section, Row,
  IconButton, Popover, Menu, MenuField, NumberField, IconChoices, Switch, Palette, ColourRow, the
  icons), `sections.tsx` (Layout, Fill, Stroke, Text, Align and distribute, Arrange, Locked), one
  file per panel (`box`, `note`, `text`, `frame`, `picture`, `icon`, `stroke`, `arrow`, `mixed`,
  `card`, `page`) and `index.tsx`, which picks the panel. The ribbon layout of the old file, unused
  since the whiteboard shell, was not carried over.
- **X and Y are the page's**, from its region's origin, as agents see them through the MCP
  (`board-engine.ts`'s `pageOrigin`); a typed X or Y moves each brick as a drag does, so a
  frame's contents and the arrows follow. W and H go through `layoutBoxEdits`
  (`inspector-edits.ts`): raised to the kind's minimum, one history step, the ratio kept when the
  lock is pressed (pressed by default for pictures and icons). A free text's H reads "Auto" and its
  W has an Auto preset (back to its line's width).
- **Text:** the style menu holds Body, H3, H2, H1 and also Display (today's largest size). The
  Lines row has Bold, Italic, Mono and Bullets; Title is the menu's H1, as the spec says, and stays
  on Ctrl+Alt+1 in the editor. The e2e of rich text checks Bullets from the row instead of Title.
- **Fill:** − sets the fill's opacity to 0 and + gives 100 % back; the box's Stroke has no colour
  row, since a box's border takes its fill's ink today (a stroke colour comes with wave 2).
- **Values of today's steps** (gap, padding, stroke width, arrow width, label size): a typed value
  snaps to the nearest step until the free values come; the presets behind the chevron are the
  steps. Dotted is shown, disabled ("to come").
- **Arrow:** Path (route icons, Auto route when shaped), Ends (the two head pickers and Swap),
  Stroke (colour, width, style), Label (size), and Free end with its switch when one end is free.
  The label's colour row is left for wave 2.
- **Icon:** the tile shows a generic icon beside the icon's name; Replace icon… opens the library.
- **Page panel:** name and kind in the head, then Folder, Created, Edited, Objects and Links to
  where they apply, the "On this page" frames, and a `pageSettings` slot left for
  `page-settings.md`.
- **Pencil stroke:** Kind, Stroke (colour and width), then Arrange.
- **Figures:** no rendering path touched, so no bench run. Unit tests: the inspector's
  (`test/ui/inspector.spec.tsx`, 23), the shell's and `test/board/inspector.spec.ts` (Layout
  edits). The e2e specs press the new controls through `support/inspector.ts`' `pickColour`,
  `pickPreset` and `typeInto`.
