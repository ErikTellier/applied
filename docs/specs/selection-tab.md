# The selection's tab: daily settings open, the same places for every kind

## Status

Built (2026-12-12). Design: canvas "Top bar and ribbon redesign", artboards S2 and S3, without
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
