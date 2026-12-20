# Zoom menu: the percent opens the view's commands

- **Status:** Done (approved by Erik Tellier, 2026-12-08: "Je te donne le go pour implementer")
- **TODO.md item:** None.
- **Depends on:**
  - the interface shell (`docs/specs/interface-shell.md`, done): the zoom controls it replaces
    (functionality 5), the tools, the shell store;
  - the selection (`docs/specs/selection.md`, done): the bricks selected, for "Zoom sur la
    sélection".
- **Place in the plan:** a step of the polish, after the alignment guides (`snap-guides.md`).
- **Design:** the canvas "Menu de zoom" (https://claude.ai/artifact/X9JieYWZdBiyFn799u74op), its
  three states: closed, open, interface hidden.

## Objective

The zoom controls are three buttons, − the percent +, and the percent fits the board when
pressed. The view's other commands only have shortcuts nobody finds: 100 % is Shift+0, the hand is
H, and there is no way to zoom on what is selected nor to hide the interface to look at the board
alone.

On eraser, the percent is a menu: − the percent +, then the hand, zoom to fit, zoom to selection,
zoom to 100 % and hide the UI, each with its shortcut. This step gives the board the same menu, in
the interface's own look (`tokens.css`).

## Use cases

1. **A person zooms by steps:** they open the menu and press + or − several times; it stays open,
   the percent following.
2. **A person sets an exact zoom:** they type 250 in the menu's field and press Enter.
3. **A person looks at what they selected:** "Zoom sur la sélection" (or Shift+2) brings the
   selected bricks to the middle of the screen, as large as they fit.
4. **A person comes back to 100 %:** "Zoom à 100 %" or Ctrl+0.
5. **A person shows the board alone:** "Masquer l'interface" (or Ctrl+\) hides the title, the tools
   and the inspector; the zoom stays, to show them again.
6. **A person who did not know the shortcuts** reads them in the menu.

## Key functionality

1. **The pill.** At the zoom controls' place (16 px from the right, 20 px from the bottom), one
   button replaces − the percent +: the percent (the view's scale × 100, rounded, as today) and a
   chevron. Its name is "Zoom N %, menu". It is pressed (`aria-expanded`) while the menu is open.
   A press opens the menu, a second press closes it.
2. **The menu**, above the pill, aligned on its right, 252 px wide, a card of the interface
   (surface, line, `--shadow-bar`, 12 px radius):
   - **− the percent +:** − and + zoom by the step (1.25) around the screen's centre, within the
     limits, and keep the menu open. The percent is a field: Enter sets the zoom it holds (a
     number, with or without "%") around the centre, within the limits; a field that does not
     hold a number gives back the percent shown. The field shows the zoom while it is not edited.
   - **Main** (H): the Hand tool chosen, or Selection again when it is the active one; checked
     while the Hand is active.
   - **Tout voir** (Maj+1): the whole board in view, as the percent's press did.
   - **Zoom sur la sélection** (Maj+2): the selected bricks' common frame centred, as large as it
     fits with 48 px around it on every side, within the zoom's limits and at most 400 %. Inert
     (`aria-disabled`) when nothing is selected.
   - **Zoom à 100 %** (Ctrl+0): the scale set to 1 around the screen's centre.
   - **Masquer l'interface** (Ctrl+\): see 4; it reads "Afficher l'interface" while hidden.
   - Each item shows its shortcut on its right, in the muted colour.
3. **Closing.** An item chosen closes the menu (not − and + nor the field). Escape, a press
   outside the menu and the pill, or the pill pressed again close it. The keyboard then goes back
   to the board.
4. **The interface hidden.** The title card, the tool bar, the inspector and the empty board's
   hint are hidden; the board, the zoom pill and the stats (`?stats`) stay. Nothing else changes:
   the tools, the selection, the shortcuts work as before. It is not kept across a reload.
5. **Keyboard.**
   - The menu: opened, the focus moves to its first item; Up and Down move between the field, −,
     - and the items, Home and End to the first and last; Enter or Space chooses; Escape closes,
       the focus back on the pill. It is a `role="menu"`, its items `menuitem` (the Hand a
       `menuitemcheckbox`).
   - The shortcuts work while the board has the keyboard: Shift+1, Shift+2, Ctrl+0 and Ctrl+\
     (the key's code, `Backslash`, is read as well as the character). Ctrl+0 is the browser's
     zoom reset: it is prevented over the board, as Ctrl and + or − are. Shift+0 keeps working as
     100 %.
6. **The look** (the design's canvas): the pill 44 px high, 13 px medium text, tabular figures;
   the menu's rows 34 px, 13 px text, 16 px stroke icons in the text's colour; the − field +
   row on `--color-segment`, the field white; a separator under it and above "Masquer
   l'interface"; the focus ring of the interface (2 px accent).

## Technical requirements and design

- **Front only.** No API, no contract changes.
- `camera.ts`: `fitRect(rect, viewport, margin, maxScale)`, the view centring a rectangle as large
  as it fits within a margin of screen pixels, at most `maxScale`; `fitView` keeps its meaning.
- `board-engine.ts`: `zoomToSelection()` (the frame of the selected bricks, from the editor's
  fields: at most `MAX_SELECTED` bricks, read only when asked); `setUiHidden(hidden)`; the keys
  Shift+2, Ctrl+0, Ctrl+\. The view's limits are applied by `zoomAt`, as for every zoom.
- `shell-store.ts`: `uiHidden` and `hasSelection` in the shell's state, so the menu reads them
  without polling.
- `ui/zoom-menu.tsx` replaces `ui/zoom-controls.tsx`: the pill and the menu, their state (open,
  the field's text) kept in the component; the menu rendered only while open.
- **Performance:** nothing per frame. The percent re-renders only when its rounded value changes,
  as today; the menu's closed state renders the pill alone. The bench's zoom-buttons scenario
  presses − and + inside the open menu.

## Tests and benchmark

- **Unit (Vitest):** `fitRect` (centred, the margin kept, capped, a zero-sized frame); the parse
  of the field's text (`"250"`, `"250 %"`, `"abc"`, `"0"`).
- **End-to-end (`board-zoom-menu.spec.ts`):** the pill's place and text; the menu opened, − and +
  change the percent and keep it open; 250 typed gives 250 %; "Tout voir"; a brick selected, then
  "Zoom sur la sélection" centres it; Ctrl+0 gives 100 %; Ctrl+\ hides the title card and the tool
  bar, and again shows them; Escape and a press outside close the menu; the Hand item.
- **Bench:** `shell-zoom-buttons` presses − and + in the open menu; its baseline holds.

## Acceptance criteria

1. **Given** the board, **when** the page opens, **then** one zoom pill is shown 16 px from the
   right and 20 px from the bottom, reading "100 %" for a board smaller than the window. —
   _e2e_
2. **Given** the menu open, **when** + then − are pressed, **then** the percent reads 125 %, then
   100 %, and the menu stays open. — _e2e_
3. **Given** the menu open, **when** 250 is typed in the field and Enter pressed, **then** the
   zoom is 250 %. — _e2e_
4. **Given** a brick selected, **when** "Zoom sur la sélection" is chosen, **then** the brick is
   in the middle of the screen, the menu closed. — _e2e_
5. **Given** a zoom other than 100 %, **when** Ctrl+0 is pressed on the board, **then** the zoom
   is 100 %. — _e2e_
6. **Given** the board, **when** Ctrl+\ is pressed, **then** the title card and the tool bar are
   hidden and the pill stays; pressed again, they are back. — _e2e_
7. **Given** the menu open, **when** Escape is pressed, or the board is pressed, **then** it
   closes. — _e2e_
8. **Given** 1 000 000 bricks, **when** − and + are pressed every frame in the menu, **then** the
   frame interval and the dropped frames hold the bench's baseline. — _benchmark_

## Validation

- `pnpm check`, `pnpm test:e2e`, `pnpm bench -- -g zoom`.
- Live: `pnpm dev`, the menu opened with the mouse and with the keyboard (Tab to the pill,
  Enter, arrows), each item tried.

## Out of scope

- Zoom presets in the menu (50 %, 200 %…), and the field's arrows.
- The interface hidden kept across reloads.
- A "Zoom sur la sélection" that animates the view.

## As built

- **Status:** Done (2026-12-08).
- As specified. Besides the menu, the opening view was fixed on the way: a board smaller than the
  window opened fitted to it, up to 10 000 %, and the smallest zoom (half the fit) then held it
  above 100 % (`whiteboard-engine.md`, functionality 2, amended). It opens at 100 % at most, and
  the smallest zoom is half that opening zoom.
- `hasSelection` is set from the renderer's selection signal (`onSelection`), so the menu reads
  it without a poll.
- Ctrl+\ is read from the key `\` or the code `Backslash`. On AZERTY, \ is AltGr+8, which Windows
  sends as Ctrl+Alt: the key `\` still matches. `IntlBackslash` was not added: on AZERTY it is the
  < > key.
- **Tests:** unit, `fitRect` and `parseZoomPercent`, the page's menu (open, − +, the field, the
  items, the selection's item inert, the interface hidden); end-to-end, `board-zoom-menu.spec.ts`
  (3 tests, criteria 1 to 7); `board-shell.spec.ts` reads the pill.
- **Bench (Edge, 180 Hz, 2026-12-08):** − or + pressed every frame in the open menu on 1 000 000:
  median 5.6 ms, p95 5.7 ms, 0 of 1 792 frames dropped, the same as the baseline.

## Open questions

1. **The cap of "Zoom sur la sélection".** Decided: 400 %, so one brick does not fill the screen
   with its border 8 px thick.
2. **"Tout voir"'s margin.** Decided: unchanged (no margin), as the percent's press did.

### A page opens whole (2026-12-16)

- **Opening a page is a zoom to fit**, asked by the user: loaded, opened from the tree, from a search or
  through its card, it shows all it holds. It no longer opens at the view kept from the last visit. A
  page smaller than the window still opens at 100 % at most, not blown up.
- **It stays whole as the window changes size** (the panels take their room after the opening, which cut
  the sides of a wide page), until the view is moved or the board is pressed. After that the view keeps
  its centre and its zoom, as before.
- **Back and Forward** still show a page where it was left, and a zoom into a card goes on from where the
  gesture is.
- Tests: `apps/e2e/tests/board-opening.spec.ts`.
