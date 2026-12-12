# The selection's tab: daily settings open, the same places for every kind

## Status

Built (2026-12-12); revision 2 built (2026-12-12); revision 3 built (2026-12-12), below. Design: canvas "Top bar and ribbon redesign", artboards S2 and S3, without
the group names under the line (https://claude.ai/artifact/FogCPda9Lj5EquGENez5cb).

## Depends on

- `docs/specs/ribbon-tools.md`: the tool bar beside the line, Home's Colour and Text.
- `docs/specs/inspector.md`, `shape-settings.md`, `arrows.md`, `arrow-heads-and-curves.md`,
  `images.md`, `icon-library.md`, `pencil.md`, `frames.md`, `groups.md`, `lock.md`: the settings
  this tab shows. None of them changes; only where they are drawn.

## Objective

The selection's tab (Shape, Note, Text, Frame, Arrow, Line, Picture, Icon, Stroke, Group, Pen) is
today a row of seven closed menus: nothing says what the selection looks like until a menu is
opened, Colour and the line styles repeat Home, and Duplicate, Order, Lock and Delete fall behind
"…" on a 1400 px window. Each kind also orders its menus its own way.

After this change, the settings used every day are open on the line, one press each, and every
kind puts them in the same four places, so the eye finds Fill, the text's size and Delete where
they were whatever is selected.

## Use cases

1. A shape selected: its fill is one of five swatches on the line, pressed; another press
   changes it. Its border and its text's size are segments beside it.
2. From a shape to an arrow: the colour is where the fill was, the label's size where the text's
   was, Delete at the same place at the right.
3. A rare setting (opacity, angle, corners, dashes, a heading size): in More, one panel.
4. A narrow window: the line wraps behind "…" as today, but Arrange never does.

## Key functionality

1. **Four places, then Arrange.** The line holds, left to right, separated by dividers and with no
   name under them:
   1. **Its own**: what only this kind has.
   2. **Look**: its colours and its outline.
   3. **Text**: its text's size and alignment.
   4. **More**: one drop-down button, its panel holding the rare settings.
   5. **Arrange**, pinned at the line's right: Duplicate, Order (its menu), Group or Ungroup,
      Lock, Delete.
2. **By kind** (a place a kind does not use shows a greyed word, so nothing slides):

   | Kind                  | Its own                        | Look                                                | Text                          | More                                                                                 |
   | --------------------- | ------------------------------ | --------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------ |
   | Shape                 | Rectangle, Ellipse, Diamond    | 5 fills, ⌄ all fills; Border None, Thin, Thick      | S M L XL; left, centre, right | Opacity, Corners, Slant, Points, presets, Dashed, Angle, text colour, headings, Mono |
   | Note                  | (none)                         | 5 fills, ⌄; Border                                  | S M L XL; alignment           | Opacity, Angle, text colour, headings, Mono                                          |
   | Text                  | (none)                         | text colour: 5 swatches, ⌄                          | S M L XL; alignment           | Angle, headings, Mono                                                                |
   | Frame                 | Layout (its menu)              | 5 fills, ⌄; Border                                  | S M L XL (its title)          | Dashed, text colour, headings                                                        |
   | Arrow, Line           | Start, End, Swap; Route        | 5 colours, ⌄; Thin, Thick                           | label S M L XL                | Dashed, Follows, Auto route                                                          |
   | Picture               | Original proportions, Download | Border None, Thin, Thick (its colour once bordered) | "No text"                     | Angle                                                                                |
   | Icon                  | Replace icon (one)             | 5 colours, ⌄                                        | "No text"                     | (none)                                                                               |
   | Stroke                | Pen, Highlighter               | 5 colours, ⌄; Thin, Medium, Thick                   | "No text"                     | (none)                                                                               |
   | Pen (the Pencil held) | Pen, Highlighter               | 5 colours, ⌄; widths                                | "No text"                     | (none); no Arrange                                                                   |
   | Several kinds         | what they share                | what they share                                     | what they share               | what they share                                                                      |

   A page card adds Open page to Its own. A locked selection shows Locked and Unlock in place of
   the four places, Arrange keeping Lock.

3. **Five swatches and a chevron.** The five shown are the first five of the palette; the chevron
   opens the whole palette. A colour chosen there that is not among the five shows pressed on the
   chevron (its swatch in it).
4. **No name on the line.** The selection's name and kind leave the line: the tab's name says the
   kind, the board shows the text. A picture's file name and size go in Original proportions'
   tooltip.
5. **What leaves the tab:** Colour (the text's colour) for shapes and notes, and the line styles
   Title, Bold, Italic, Bullets, now in Home; they stay reachable in More (text colour) and by
   their keys. Move to new page leaves for Insert, where it already is (Ctrl+Alt+F).
6. **Wrapping:** what does not fit goes behind "…" from the right, More first, then Text, then
   Look; Its own and Arrange always show.
7. **Keyboard and focus as today:** a press keeps the text being written open; Escape leaves the
   line for the board.

## Technical requirements and design

- `ui/inspector.tsx` is reorganised around one `SelectionLine` drawing the five places from a
  per-kind description (a function per kind returning its places' controls), so the order is
  written once. The existing pieces (`ButtonGroup` with its dots, swatches and segments,
  `HeadPicker`, `Panel`, `OrderMenu`, `LayoutSection`, `OutlineRows`, `AngleSection`) are reused.
- Each open group is a `role="group"` named as today's section ("Fill", "Border", "Text"…), so
  the e2e helper `section()` still finds it; for a setting moved into More, the helper opens More
  and returns its group there.
- `Ribbon` gains an optional `pinned` slot drawn after the wrapping items (Arrange); the wrap
  measures only the items before it.
- No engine change: every control calls the same `edit` property as today.
- The inspector's `aside` and its name stay, so the tests and the Escape handling keep working.

## Acceptance criteria

1. A shape selected shows its fill pressed among five swatches without opening anything; a press
   on another changes it, one undo step.
2. For a shape, a note, an arrow and a picture, Arrange's Delete is at the same x on a 1400 px
   window; the Text place starts at the same x for a shape and a note.
3. At 1280 and 1024 px, Duplicate, Order, Lock and Delete are visible; what wraps is behind "…".
4. Every setting the tab offers today is still reachable: on the line, in More, in Home or by its
   keys (a unit test lists them per kind).
5. Unit tests: the places per kind; the chevron's pressed state for a colour beyond the five;
   Arrange pinned. E2E: the inspector specs pass, their helper adapted.

## Out of scope

- The floating bar by the selection (S4).
- New settings: the Medium border and the Dotted style stay out, as today.
- Group names under the line (S2's labels): not wanted.

## Open questions

1. The selection's name leaves the line. Keep it as a small first item when there is room? I
   propose no: the tab's name and the board already say it.
2. Move to new page leaves the tab for Insert. Keep it in Its own as well? I propose no: one place
   per command, as for the other tabs.

## Validation

- `pnpm check`, the inspector's e2e (`board-inspector`, `board-arrows`, `board-images`,
  `board-pencil`, `board-frames`), `pnpm check:full`.
- Looked at in the app for each kind, at 1400, 1280 and 1024 px.
- Not a hot path: no bench beyond `-g "interface-shell"` when the machine is quiet.

## As built

- The four places are `inspector-place-own|look|text|more`, with minimum widths (own 150 px, look
  250 px, text 190 px) so the Text place starts at the same x for a shape and a note. A kind
  without its own settings (Text, Note) keeps the own place empty rather than shifting the line.
- Arrange is rendered by the inspector but portalled into a slot the ribbon keeps at the line's
  right (`ui/ribbon/pinned.ts`, `.ribbon-pinned`), so it never wraps behind "…". Without a slot
  (unit tests) it is drawn inline.
- More is a sliders icon (`More settings`), not a word, to save width. Its groups are titled; a
  row of choices that names itself ("Border style", "Stroke style") is not wrapped in a second
  group of the same name.
- The arrow's start and end pickers show their heads without names on the line; their grid opens
  fixed under the button.
- The group's summary ("2 boxes") moved to the Ungroup button's tooltip; the picture's name and
  size to Original proportions' tooltip.
- Measured with the gallery's Checkout flow: at 1400 and 1280 px every kind (shape, note, frame,
  text, arrow) holds on one line, Arrange at x 1123 at 1280. At 1024 px the line wraps More then
  Text, Arrange still in sight (e2e `board-inspector.spec.ts`).
- The bench was not run: the change is in the ribbon's React, not on the board's hot paths.

## Revision 2: everything on the line, one top row (built 2026-12-12)

Seen in the desktop app at 2000 px: the line was half empty while More hid six settings behind a
button. Fixed minimum widths left gaps after short places (a shape's own place, the Text place),
and Arrange sat at the far right, a screen away from the settings. The title bar and the tabs
took two rows for little.

### Key functionality

1. **No More button.** Every setting it held is drawn on the line, in places of its own, after
   the four places: they are the first to go behind the ribbon's "…" when the window is narrow,
   in this order (the last first):
   - Shape: `Outline ⌄` (its corners, slant, points and presets stay a drop-down: a gallery),
     `Angle` (the field and the two quarter turns), `Opacity` (100 75 50 25 %), `Border style`
     (Solid Dashed Dotted), then the text's `Colour` (five dots and a chevron, as Fill),
     `Headings` (H3 H2 H1 D) and `Lines` (Title Bold Italic Mono Bullet).
   - Arrow: `Stroke style` (Solid Dashed), `Free end`, `Auto route` when shaped by hand.
   - Picture: `Angle`.
   - The others had nothing in More.
2. **No fixed widths.** Each place is as wide as its content, the same gap and divider between
   all of them. The "same x for every kind" criterion is dropped: an empty place (Text's own, a
   stroke's text) is not drawn at all, "No text" included.
3. **Arrange follows the settings**, after a divider, instead of the far right. It still never
   goes behind "…": when the line is too narrow, the settings before it wrap, not Arrange.
4. **One top row.** The title bar and the tabs merge: the lists' button, Back, Forward, the mark,
   the project's name and its menu, then the tabs (File, Home, Insert, Draw, View, the
   selection's in violet), then at the right the saving's state and the ribbon's chevron. The
   ribbon is then this row and the line under it.
5. **No search box, for now.** The box leaves the top row; Ctrl+F does nothing until it comes
   back. The search's code and unit tests stay; its e2e spec is skipped with that reason.

### Acceptance criteria

- At 2000 px with a shape selected, every setting is on the line, no "…", Arrange right after.
- At 1280 px, the later places go behind "…" in the order above; Arrange stays in sight.
- No place leaves an empty gap wider than the common gap.
- The top row holds Back, the project's name, the tabs and "Saved" on one row, 40 px high.
- Unit and e2e tests pass (the search's e2e skipped).

### Open questions

- Should Ctrl+F keep opening the search, as a box floating under the top row, until the bar's
  search returns? Proposed: no, as asked ("pour le moment").

### As built (revision 2)

- The extras are places of their own (`inspector-place-extra`), in the order of item 1, so the
  ribbon's "…" takes the last first. The ribbon's items are now as wide as their content
  (`flex: 0 1 auto`), so the pinned Arrange comes right after them.
- To fit a shape's whole line in 2000 px: the angle's quarter turns are two arrows (↺ ↻), its
  field 40 px; the opacities read "100%"; the border and stroke styles are short strokes of that
  style; the lines' styles are glyphs (T, B, I, </>, •), named "Line title"… in their tooltips.
  A button drawn by an icon is now named by its label even when it also has a word.
- Measured at 2000 px with a rectangle: every place on the line, Arrange at x 1797, no "…". At
  1280 px: own, look, text and Outline on the line, the other six behind "…", Arrange at x 1123.
- The ribbon draws its tabs and chevron, through a portal, into a slot the title bar keeps after
  the project's name (`title-bar-tabs`); without a slot (unit tests) they stay over the line. The
  ribbon's padding under the line is 10 px, so the board starts at 96 px, a multiple of 4.
  Collapsed, nothing is left under the title row.
- With the search's box gone, Ctrl+F is the browser's own find again. Its e2e test is skipped;
  a test checks that File's commands are still disabled in a browser and no search box shows.
- Fixed on the way: Ctrl+0 (zoom to 100 %) could land on 0.9999999999999999 for some board
  heights, the factor's rounding; the scale is now set exactly (`zoomTo`, board-engine.ts). The new
  board height made it fail in most e2e specs.

## Revision 3: the line explains itself, Layout and Icons redone (built 2026-12-12)

Design: canvas "Top bar and ribbon redesign", artboards R3, R3b, L1, L2, I1 and I2
(https://claude.ai/artifact/FogCPda9Lj5EquGENez5cb). Seen in the app after revision 2: the line
is dense and silent, its extras in no useful order, Delete moves from kind to kind, Home and the
tab draw the same settings two ways, the search is gone, and the frame's Layout and the icon
library are hard to read and to use.

### Key functionality

1. **Each setting draws what it does** (R3), still with no names under the line:
   - the text's colour is an "A" over a bar of its colour, its five colours in its drop-down
     (no more dots beside the fills);
   - border and stroke styles are short strokes of that style (as now);
   - a setting a picture cannot say leads with a small grey icon: opacity (a half disc), angle;
   - every group's tooltip names it with its value ("Opacity of the fill: 100 %").
2. **The extras in order of use**: text colour, border style, lines' styles, opacity, outline,
   angle. Headings join Lines' drop-down (H1, H2, H3, D), which Home uses too. The last go behind
   "…" first.
3. **Arrange first**: Duplicate, Order, Group, Lock and Delete come right after the tool bar,
   before the selection's settings, so Delete is at the same place for every kind and never
   wraps. Home's Duplicate stays.
4. **One look for Home and the tab**: the lines' styles are the same icon buttons in both (Title,
   Bold, Italic, Mono, Bullets: the icons Home has), the text colour the same "A" drop-down.
5. **The search back as a button** (R3b): a magnifier with "Ctrl+F" in the title row, before
   "Saved". Pressed, or Ctrl+F, it opens the search's field and results under it, over the board;
   Escape or a pick closes it. Its behaviour (accents ignored, the page opened, the brick
   selected) is the one built before.
6. **Layout on the line** (L2, recommended; L1 as its panel):
   - the mode is a drop-down of pictures named under them: Free (was None), Column, Row, Grid,
     Tree, Layers, Radial; the ribbon's button shows the mode's icon and name;
   - its settings on the line, each led by a small icon and named in its tooltip: Spacing (S M L
     XL, the number in the tooltip), Margin (0 S M L), then what the mode uses: Align (Stretch,
     Start, Middle, End) for Column and Row, Columns (− n +) for Grid, Direction (↓ →) for Tree and
     Layers;
   - no row of bare numbers, no scrollbar.
7. **Icons in a panel docked at the right** (I1, recommended): the board's height, 330 px wide,
   the diagram in sight. The search at its top, the categories wrapping on two lines, 40 px cells
   with their names in tooltips, Recent then the suggestions. A click places the icon at the view's
   centre (or replaces the icon selected), a drag drops it where it is released; the panel stays
   open until × or Escape. Replace icon… opens the same panel. The footer becomes one line of how
   to use it.

### Acceptance criteria

- A rectangle at 1400 px: Arrange starts right after the tool bar; Delete's x is the same for a
  shape, a note, an arrow, a picture and a stroke.
- No two controls of the line look alike for different settings (the fills and the text colour).
- Home's and the tab's lines' styles are the same buttons.
- The search opens from its button and from Ctrl+F, finds a text on another page and selects it
  (its e2e test runs again).
- A frame's Layout: its mode chosen from pictures; Spacing and Margin on the line; Align, Columns
  and Direction shown only for the modes that use them.
- The icon panel docked at the right: an icon dragged from it lands where dropped, the panel open.
- Unit and e2e tests pass.

### Open questions

- Layout: L2 (on the line) or L1 (a panel)? Answered: L2.
- Icons: I1 (docked panel) or I2 (gallery under Insert)? Answered: I1.

### As built (revision 3)

- **Arrange first:** the ribbon's pinned slot (`ribbon.tsx`) now sits before the items, so
  Duplicate, Order, Group, Lock and Delete start right after the tool bar for every kind, a
  divider after them; they never wrap.
- **Extras by use:** a box's text colour, Border style, Lines (with Headings' sizes in their
  drop-down beside them), Opacity, Outline, Angle. Opacity and Angle carry a small grey lead icon
  (`inspector-lead`) and their value in the place's tooltip ("Opacity of the fill: 100 %",
  "Angle: 0°"). Opacity's buttons read 100, 75, 50, 25 (the % in the tooltip).
- **The text colour** of a box (`TextColour`) is an "A" over a bar of its colour; its eight
  colours are in its drop-down, which closes on a pick. Arrows, strokes and icons keep their
  palette of five, their colour being their only one. Home's Colour group is the same "A"
  drop-down (`TextColourMenu`, exported from `inspector.tsx`), showing the colour picked last,
  disabled without a selection.
- **Lines' styles** are Home's icons (Title, Bold, Italic, Bullets) plus a new `MonoIcon`; their
  accessible names are now "Title", "Bold", "Italic", "Mono" and "Bullets".
- **Search:** `SearchButton` (`search-box.tsx`) in the title row, before "Saved": a magnifier and
  "Ctrl+F". Pressed, or Ctrl+F, it drops `SearchBox` under it, the keyboard in its field; Escape,
  a pick or a press outside closes it. The search's e2e test runs again.
- **Layout (L2):** `LayoutPlaces` replaces the Layout drop-down. The mode is a drop-down whose
  panel shows the seven modes as tiles, a picture named under each (new `Layout*Icon`s); its
  button shows the mode's picture and name. Spacing (0 S M L XL, or XS–XL for the graph modes)
  and Margin (0 S M L) follow with lead icons and the number in the tooltip; Align (Stretch,
  Start, Middle, End, by icons) for Column, Row and Grid; Columns as − n + for Grid; Direction
  ↓ → for Tree and Layers. "None" is now "Free", here and on the frame's badge, which also names
  the graph modes.
- **Icons (I1):** `IconLibrary` is a panel docked at the board's right, its full height, 330 px
  wide: chips wrapping, 40 px cells seven a row, the grid taking the height left (measured with a
  ResizeObserver). A pick no longer closes it, nor does a press outside; only × and Escape do.
  The preview footer became one line of how to use it.
- Tests: the unit tests (671) and the e2e suite (116, none skipped) pass. The bench was not run:
  no hot path changed (the overlay's badge only gained names).
