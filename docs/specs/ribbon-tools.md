# Ribbon: tools always there, tabs for commands

## Status

Built (2026-12-12). Design: canvas "Top bar and ribbon redesign", artboards A and N1
(https://claude.ai/artifact/FogCPda9Lj5EquGENez5cb).

## Depends on

- `notebook.md`: the shell, its ribbon described as data (`ui/ribbon/commands.ts`), the lists,
  Back and Forward.
- `pencil.md`: the pen's colour, width and kind (pen or highlighter).
- `rich-text.md`: the line styles Title, Bold, Italic and Bullets.

## Objective

Today the ribbon is empty and full at once:

- Home repeats Insert and Draw: nine tools show twice.
- Draw, File and View hold a handful of buttons on a long, empty line.
- Hide lists and Back sit on the board, as if they were part of the page.

The tools move to a bar of their own that never changes, and each tab keeps only commands that
no other tab has. Lists and history move to the title bar, where navigation belongs.

## Use cases

1. The user draws a rectangle, then a note, then an arrow, whatever tab is open. Even while the
   Shape tab shows the selection, the tools stay one click away.
2. The user selects three bricks, opens Home and clicks Blue: all three turn blue. They click Bold:
   their texts turn bold.
3. The user opens Draw, picks the red pen and Bold: the Pen tool is on, and the next line is red
   and thick.
4. The user enters a page through a page card, then clicks ‹ in the title bar to go back, and ›
   to return.
5. The user hides the lists with the lists icon at the title bar's left, and shows them again the
   same way.

## Key functionality

1. **The tool bar.** It sits at the left of the ribbon's line, a white rounded bar of its own, on
   every tab, the contextual one included. It holds, in three groups:
   - Select (V), Hand (H), Pen (P);
   - Rectangle (R), Ellipse (O), Diamond (D), Note (N), Text (T);
   - Arrow (A), Line (L), Frame (F).

   The tool in use is pressed. Each button's name and key show in its tooltip.

2. **The command bar.** It fills the rest of the line, beside the tool bar, and holds the active
   tab's commands. A word shows beside an icon only where the icon alone is unclear.
3. **The tabs:**
   - **File:**
     - Project: New, Open, Save a copy (desktop app only, as today).
     - Recent: the three projects opened last, the one open marked (desktop app only).
   - **Home:**
     - History: Undo, Redo.
     - Clipboard: Cut, Copy, Duplicate.
     - Colour: five swatches (the brick colours' first five), applied to the selection.
     - Text: Title, Bold, Italic, Bullets, toggled on the selection's texts (as the Lines row
       does).

     Colour and Text are disabled without a selection.

   - **Insert:**
     - Media: Icons (I), and Image, which opens a file picker and places the picture at the
       view's centre, as a drop does.
     - Pages: Page card; Move to new page (Ctrl+Alt+F), which needs a selection.
   - **Draw:**
     - Pens: black, blue and red.
     - Highlighters: yellow and green.
     - Width: Fine, Medium and Bold.

     A press sets the pen's next line and turns the Pen tool on. The pen's current colour and
     width are pressed.

   - **View:**
     - Zoom: Zoom out, 100 %, Zoom in.
     - Fit: Fit page, Fit selection.
     - Show: Lists (pressed while shown).
     - Focus: Hide interface (Ctrl+\\).
   - **The selection's tab** (Shape, Arrow, Line, Pen…) is unchanged: the inspector's sections.
     It now sits beside the tool bar.
4. **The title bar's left (N1)**, before the app mark, holds three icon buttons:
   - Lists (Ctrl+Shift+H): pressed while the lists show.
   - Back ‹ (Alt+Left).
   - Forward › (Alt+Right).

   Back and Forward are disabled when they lead nowhere. Forward is enabled after a Back, until
   the next page opened another way.

5. **The page's top right is empty:** Hide lists and Back leave the page header.

## Technical requirements and design

- `ui/ribbon/commands.ts` stays the one table:
  - the tools become `TOOLS` (one group list, no tab);
  - the tabs' rows lose every tool;
  - new actions: `cut`, `copy`, `color:<n>`, `style:<style>`, `image`, `pen:<colour>`,
    `highlighter:<colour>`, `width:<n>`, `toggleLists`, `back`, `forward`.
- Cut and Copy run the engine's existing clipboard paths (those that Ctrl+X and Ctrl+C run).
- Colour and Text reuse the inspector's edits (`inspector-edits.ts`, `rich-edits.ts toggleAll`),
  so one undo step undoes one press.
- The pen's presses set `pencil.settings` and choose the Pen tool.
- `title-bar.tsx` takes `canBack`, `canForward`, `listsShown` and their handlers.
- The engine's shell gains `canForward`.
- `page-header.tsx` loses its buttons.
- No change to the board, the API or a format. Nothing on a hot path.
- The ribbon's wrapping ("…" for what does not fit) applies to the command bar only. The tool bar
  never wraps.

## Acceptance criteria

1. No command appears in two tabs, and no tool appears in a tab.
2. The tool bar shows on every tab, the selection's included, and its pressed tool follows V, R,
   N and the other keys.
3. With two bricks selected, Home's Blue colours both, and one Ctrl+Z undoes it. Bold makes their
   texts bold.
4. Draw's red pen, then Bold, turn the Pen tool on, and the next line drawn is red at width 8.
5. Insert's Image places the chosen picture at the view's centre.
6. The title bar's ‹ and › go back and forward between pages entered through a page card, each
   disabled when it leads nowhere. Its lists icon hides and shows the lists.
7. The page header has no button.
8. Unit tests cover the table (no duplicate, no tool in a tab), the title bar's buttons and
   Home's presses. The e2e covers the tool bar on the Shape tab, Back from the title bar and the
   lists toggle.

## Out of scope

- An eraser and a lasso (Draw's tools for later).
- Paste from a button: reading the clipboard asks the browser's permission, so Ctrl+V stays the
  way to paste.
- Export (image, PDF).
- A new design for the selection's tab: next step, once this one is in use.

## Open questions

1. Recent in File repeats the project's menu in the title bar. Keep both, or remove the menu? I
   propose keeping both: the menu is where people look first.
2. The tool bar takes about 400 px. On a narrow window, should it fold into a single tool button
   with a menu? I propose not yet: the command bar wraps first.

## Validation

- `pnpm check` and the e2e (`board-shell`, `board-notebook`).
- Looked at in the app, at 1280 × 800 and in the desktop app.
- `pnpm bench -- -g "interface-shell"`: the shell's frame figures are unchanged.

## As built

- The tool bar is a `toolbar` named "Tools", a white bar of its own left of the command bar, 44 px
  high, never wrapped. The tools keep their former names, "Pencil (P)" and "Elbow arrow (A)",
  which the e2e suite and the bench look for.
- Draw's buttons turn the Pen tool on and set the pen through `edit`, as the inspector does; the
  pen's contextual tab does not take over while Draw is shown. Width's icons are three line
  thicknesses.
- Insert's Image opens a hidden file picker; the engine gains `addImages(files)`, the drop's
  path, which places the pictures at the view's centre.
- Forward: the engine keeps the deepest history entry pushed since the last page opened, and
  `canForward` is true while the entry shown is above it.
- File's Recent shows only in the desktop app, its three last projects, the open one pressed and
  disabled.
- Open questions answered as proposed: Recent kept in both places, no fold of the tool bar.
- Validation: `pnpm check:full` passed but for an intermittent zoom check in `viewAt` (a scale of
  0.9999999999999999 after Ctrl+0, under load), which passed 4 times out of 4 when repeated. The
  bench was not run: the machine was loaded, and the timed figures are to be measured again
  together (see 2026-12-12.md).
