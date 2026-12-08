# The inspector: editing the bricks selected; a stats overlay in sections

- **Status:** Approved (Erik Tellier, 2026-12-08), the stats overlay included (Key
  functionality 11, criteria 11 to 13)
- **TODO.md item:** None.
- **Depends on:**
  - the shell (`docs/specs/interface-shell.md`, done), whose layout, tokens and store it
    extends;
  - the selection (`docs/specs/selection.md`, done), whose bricks it edits;
  - the live layer (`docs/specs/live-layer.md`, done), whose editing API makes every change.
- **Place in the plan:** second step of the interface (B): B1, the shell; **B2, the inspector**;
  B3, undo and redo.

## Objective

A brick can be drawn, moved and written in, but its look cannot change: every brick keeps the
fill, border and text size it was made with.

This step adds the design's **inspector**: the floating card at the window's top right
(`.design/project/P1-Epuree.dc.html`, the same as `S1-Inspecteur.dc.html`, the variant chosen).
It shows while bricks are selected and edits what a brick already stores:

- its **fill**, among the 8 colours;
- its **border**: none, thin or thick, solid or dashed;
- its **text size**: S, M, L or XL.

It also **duplicates** and **deletes** them.

The design shows more than a brick stores: border colours, a medium width, dots and the text's
alignment. Those controls are shown disabled, "Bientôt disponible", as B1 did for the tools to
come. Storing them is a later step, which changes the brick's model, the chunks and the GPU's
layout.

The **stats overlay** (`?stats`) moves to make room for the card, and B2 makes it more useful at
the same time. It has six sections that open and close, and their state is kept between visits:

- **Images:** the frames, and the time spent drawing them;
- **Rendu:** what the frame draws;
- **Chargement:** what is loaded, and when;
- **Édition et réseau:** the saving and the poll;
- **Vue:** where the view is, and the pointer;
- **Sélection:** what is selected.

A button copies every figure, for a bug report.

## Use cases

1. **A person colours a brick:** they select it, and the inspector shows its fill pressed; a
   click on another colour fills it, at the next frame, on every page within 3 s.
2. **A person restyles several bricks:** they select some. The inspector says how many, and
   shows a value pressed only when every brick has it. A click sets it on all of them, in one
   change.
3. **A person changes a border or a text size:** the segmented controls set them the same way.
4. **A person duplicates bricks:** Ctrl+D or the inspector's button copies the selection 20
   units right and down. The copies are selected.
5. **A person deletes bricks:** the inspector's button does what Delete does.
6. **A person selects nothing:** the inspector is not shown, and the board is clear.
7. **A developer looks into a slowdown:** with `?stats`, they open the sections they need (the
   frames' p95 and worst, the drawing's time, the chunks waiting, the saving's retries), close
   the others, and find them the same at the next visit. They copy the figures into a report.

## Key functionality

1. **The card.** It follows the design's inspector (`P1-Epuree.dc.html`, `aside` "Inspecteur").
   - **Place and look:** it floats 16 px from the window's right and 16 px from its top, 256 px
     wide. It is white, with a border of `#E3E5E8`, a radius of 14 px and the shadow
     `0 8px 24px rgba(29,33,40,0.12)`. It has 16 px of padding, 18 px between its sections, and
     13 px text.
   - **When it shows:** while at least one brick is selected, the tool being Selection. It
     follows the selection at once. It is not shown while a rectangle is dragged to select, nor
     while bricks are dragged or resized; it comes back at the release.
   - **Its head:**
     - **The name:** an `h2`, 14 px, weight 600. For one brick, it is the first line of its
       text, cut with "…" to the card's width, or "Sans texte" in `#5B6270`. For several, it
       is "N briques".
     - **The kind:** "Rectangle", 12 px, `#5B6270`.
     - **"Plus d'actions"** (the three dots): disabled, "Bientôt disponible".
2. **Remplissage.** The section's title is 12 px, weight 600, `#5B6270`.
   - **The swatches:** 8 buttons of 22 × 22 px, radius 6 px, in a grid of 8 columns 6 px apart,
     in `BRICK_FILLS`' order. Their names are "Remplissage blanc", "gris", "bleu", "vert",
     "jaune", "orange", "rose" and "violet". Each has the design's fill and border.
   - **The common fill** is pressed: `aria-pressed`, and the ring
     `0 0 0 2px #FFFFFF, 0 0 0 3.5px #2563EB`.
   - **A click** sets the fill of every brick selected.
3. **Bordure.**
   - **The colours:** a row of 6 round swatches, 22 px, with a 3 px border: ardoise, bleu,
     vert, orange, rouge and violet.
     - **Ardoise** (`BRICK_BORDER_COLOR`) is pressed while every brick selected has a border.
     - **The other five** are disabled, "Bientôt disponible".
   - **The width:** a segmented control, as in the design (background `#F1F3F5`, radius 8 px,
     2 px of padding; 28 px segments, the pressed one white with the shadow
     `0 1px 2px rgba(29,33,40,0.12)`). Its segments are **Aucune**, **Fine**, **Moyenne** and
     **Épaisse**, set to `BORDER_NONE`, `BORDER_THIN`, (none) and `BORDER_THICK`.
     - Moyenne is disabled, "Bientôt disponible".
     - Aucune is added to the design's three: a brick of the seed may have no border, and a
       person must be able to take it off. See Open question 2.
   - **The style:** a segmented control of **Continue**, **Tirets** and **Points**: `dashed`
     false, true, and (none).
     - Points is disabled, "Bientôt disponible".
     - The style applies to the bricks with a border. It stays enabled while some have none,
       and sets their `dashed` too, for when a border is put back.
4. **Texte.**
   - **The size:** a segmented control of **S**, **M**, **L** and **XL**: `textSize` 0 to 3 (12,
     14, 18 and 24 units).
   - **A larger size never cuts a text.** When the text needs more height at the new size, the
     brick's height grows to `textHeight` in the same change, as in writing
     (`docs/specs/text-editing.md`), never above `MAX_BRICK_SIDE`. A smaller size leaves the
     height as it is.
   - **The alignment:** a segmented control of **Gauche**, **Centre** and **Droite**. Centre is
     pressed, and the other two are disabled, "Bientôt disponible".
5. **Several values.** A control shows a value pressed only when every brick selected has it;
   otherwise none is pressed. Its name then says so: for example "Remplissage (plusieurs)",
   through the group's `aria-label`. A press sets the value on all of them.
6. **The actions.** A 1 px line of `#E3E5E8`, then three 34 px icon buttons (radius 8 px, 18 px
   icons, the design's):
   - **Dupliquer (Ctrl+D):** copies every brick selected 20 units right and down, in one
     change.
     - Each copy is a `create` with the brick's fields; the copies are made in the bricks'
       drawing order.
     - The copies are selected, alone, and followed by their ids once baked, as a brick drawn in
       B1.
     - A copy that would leave the board's extent (`BOARD_EXTENT`) is not made.
     - Ctrl+D also works from the keyboard while the board has it and no text is open; the
       browser's own Ctrl+D (a bookmark) is prevented over the board.
   - **Ordre:** disabled, "Bientôt disponible". A brick's drawing order follows its chunk and its
     id (`docs/specs/brick.md`); changing it is a later step's.
   - **Supprimer (Suppr):** its icon in `#B42318`. It deletes the bricks selected, as Delete
     does.
7. **One change per press.** Each press is one `editor.apply` of one `update` per brick selected
   (or one `create` per copy). It is drawn at the next frame through the live layer, saved in
   batches of `MAX_BATCH`, and seen by every page within 3 s. A press that changes nothing (the
   value already everyone's) applies nothing. B3 will undo a press as one step.
8. **The keyboard.**
   - The inspector is an `aside` labelled "Inspecteur", reachable with Tab after the tool bar.
   - Each section is a `group` labelled by its title.
   - The swatches and the segments are buttons, `aria-pressed`. The arrow keys move between the
     buttons of one group (a roving tab index), as in the tool bar.
   - A press gives the keyboard back to the board, so Delete, the arrows and Ctrl+D act on the
     selection at once.
   - Escape in the inspector gives the keyboard back to the board, the selection kept.
9. **An open text.** While a brick's text is open, the inspector shows it, and its presses apply
   to it: its fill, its border and its size. The field follows the new size at once, keeping its
   caret.
10. **Other pages.** When another page changes a brick selected here, the inspector shows the new
    values at the next description (within 3 s). When another page deletes one, it leaves the
    selection (`Selection.prune`), and the card follows.

11. **The stats overlay** (`?stats`, for developers; not in the design).
    - **Place and look:** it sits at the window's bottom left, 16 px from the left and 84 px
      from the bottom, above the tool bar's height. It is 280 px wide, at most the window's
      height less 200 px, and scrolls inside. Its text is 12 px monospace, white on
      `rgb(33 37 41 / 85%)`, with a radius of 8 px.
    - **Its head:** "Stats", a button "Copier" (copies every figure as text, one
      `section: name value` line each, and says "Copié" for 2 s), and a button folding the
      whole overlay to its head ("Replier les stats" / "Déplier les stats").
    - **Its sections:** each title is a button (`aria-expanded`) that opens and closes it. The
      open sections are kept in `localStorage` (`applied.stats.open`). Images and Rendu are open
      at the first visit.
      - **Images:** images per second; the mean interval, the p95 and the worst over the last
        2 s; the frames dropped (over 33 ms) in the last 10 s; the time the last frame spent in
        the renderer's `draw()`, and its mean over 2 s.
      - **Rendu:** the mode (aperçu or briques); the bricks drawn and on the board; the texts
        drawn; the preview tiles drawn; the draw calls; the dots, with their opacity, or
        "masqués".
      - **Chargement:** the chunks loaded, of the board, and waiting; the GPU memory, the
        bricks' and all of it; the JavaScript heap, where the browser gives it
        (`performance.memory`); the time to the preview and to every brick since the
        navigation (the renderer's marks), or "—".
      - **Édition et réseau:** the saving's state (the shell's words); the bricks of the live
        layer; the changes waiting, and those being sent; the retry under way (1 of 3, and in
        how long); the poll: the time since the last description, and whether it fails; the
        board's version, last change (`seq`) and last change baked (`baked`).
      - **Vue:** the centre; the zoom in px per unit and in percent; the board's width and
        height shown, in units; the pointer's board point, or "—" off the board.
      - **Sélection:** the tool; the bricks selected; the brick hovered; the text open (a key,
        or "—").
    - **What does not change:** every figure keeps its `data-stat` and its data attributes
      (`fps`, `interval`, `mode`, `drawn`, `texts`, `total`, `chunks`, `live`, `pending`,
      `draw-calls`, `gpu`, `center`, `scale`), read by the tests and the bench. A closed section
      keeps its figures in the page (`hidden`), so they still read. The new figures have their
      own `data-stat`. It still refreshes every 250 ms, and still sets `window.__board` and
      `window.__selection`.
    - **The pointer** stays the board's: only the overlay's buttons take it. The rest lets the
      pointer through (`pointer-events: none`).

## Technical requirements and design

### Front

- **Inspector state** (`apps/web/src/board/inspector-state.ts`): a pure function from the bricks
  selected (their fields) to what the card shows:
  - the count, and the name;
  - for each property, its common value or `mixed`: the fill, the border, `dashed`, `textSize`;
  - whether any has a border.

  It is unit tested. The engine keeps it in its own small store (as `ShellStore`), notified
  only when the value changes. A move or a resize of the selected bricks changes none of its
  fields, so it re-renders nothing.

- **Changes** (`apps/web/src/board/inspector-edits.ts`): pure functions giving the changes of a
  press, unit tested:
  - `setFill`, `setBorder`, `setDashed`;
  - `setTextSize`, with the heights from `textHeight` and the font's measure (once loaded;
    before, the height is left as it is);
  - `duplicate`, with references of the page and the extent's check.

  Each returns `[]` when nothing changes.

- **The engine** (`board-engine.ts`):
  - `inspector` (the store);
  - `edit(property, value)` and `duplicate()`, applying the changes through `editor.apply`;
  - `removeSelected()`;
  - Ctrl+D in its keys.

  The store is refreshed when the selection changes (its `version`) or the editor applies or
  receives a change of a brick selected.

- **Components** (`apps/web/src/ui/inspector.tsx`): `Inspector`, `Swatches`,
  `SegmentedControl` and `IconButton`, with the design's icons (Plus d'actions, Dupliquer, Ordre,
  Supprimer) added to `icons.tsx`. They are tested with Testing Library: names, `aria-pressed`,
  the disabled controls, mixed values, the roving focus and the presses.
- **Layout:** the card is placed over the board at the top right. The stats overlay moves to the
  bottom left (Key functionality 11).
- **Duplicated bricks** are followed as created ones are (B1: `pinned`, `renamed`), so the
  selection holds them by their ids once baked.

- **Stats** (`apps/web/src/board/stats-overlay.tsx`, split into `stats-sections.tsx`):
  - **Frames:** a ring of the last 600 frame intervals, read by a pure function (mean, p95,
    worst, dropped over a window), unit tested.
  - **Draw time:** the renderer adds `drawMs`, the time of its last `draw()` by
    `performance.now()`, to `RenderStats`. It also adds `waitingChunks`, `tiles` (already
    counted), `gridAlpha`, and the times of its two marks.
  - **The saving and the poll:** `BoardEditor` exposes `sending`; `ChangeQueue` exposes
    `retryAt` and its attempt; the renderer exposes `lastSyncAt`. These are read-only fields,
    no new event.
  - **The pointer:** the engine keeps the pointer's board point.
  - **The open sections:** kept by a small hook over `localStorage`, which ignores a stored
    value it cannot read.

### API and contracts

- None. Every change is an `update`, `create` or `delete` the API already takes.

## Tests and benchmark

- **Unit (web):**
  - the inspector's state: one brick, several of the same values, mixed values, no border, no
    text, a long first line;
  - the changes of each press, including none when nothing changes;
  - the heights of a larger text size, and the limit;
  - the duplicate's offset, order, references and extent;
  - the store's notifications: none for a move;
  - the components.
- **End-to-end:**
  - the card's place, size and colours, shown only with a selection;
  - a fill, a thick dashed border and a size XL set on one brick, then on two, drawn at the
    next frame, after a reload and on a second page within 3 s;
  - a larger size growing a brick of three lines;
  - Ctrl+D and the button duplicating two bricks, the copies selected and saved;
  - the inspector's delete.
- **Benchmark:**
  - 1 000 bricks selected on 1 000 000, a fill pressed every frame for 10 s (alternating two
    colours), through the swatches' own `click()`;
  - the existing scenarios with the inspector shown (selection.md 10 drags 1 000 selected: the
    card shown, not re-rendered by the move).

- **Stats:**
  - unit: the frames' figures from a ring; the sections opened and closed, kept and read back,
    a bad stored value ignored; the copied text; every `data-stat` of before still rendered in
    a closed section;
  - end-to-end: the overlay at the bottom left, clear of the inspector and the tools; a section
    closed stays closed after a reload; the existing tests reading the stats still pass;
  - bench: the existing scenarios, run with `?stats` and its sections open, keep their figures.

## Acceptance criteria

1. **Given** the bricks selected, **when** the inspector's state is computed, **then**:
   - the count, the name and each common value are those of the bricks;
   - a property whose values differ is `mixed`;
   - a move or a resize leaves the state equal, and the store does not notify.

   — _unit (web)_

2. **Given** a press on a fill, a border width, a style or a text size, **when** its changes are
   made, **then**:
   - there is one `update` per brick whose value differs, none for the others;
   - a larger size grows the height a text needs, at most `MAX_BRICK_SIDE`, and a smaller one
     leaves it.

   — _unit (web)_

3. **Given** bricks selected, **when** they are duplicated, **then**:
   - one `create` each, 20 units right and down, in their drawing order, with references of
     the page;
   - a copy out of the extent is not made;
   - the copies are selected, alone.

   — _unit (web)_

4. **Given** the inspector's components, **when** they render a state, **then**:
   - each control has its design name;
   - the common values are `aria-pressed`, and none is pressed for a mixed value;
   - the controls to come are `aria-disabled` with "Bientôt disponible";
   - the arrows move the focus within a group;
   - a press calls the engine once and gives the keyboard back to the board.

   — _unit (web)_

5. **Given** a board of 1 000 bricks, **when** nothing is selected, then a brick, then two,
   **then** the inspector is hidden, then shown at the design's place, size and colours with
   the brick's name, then shows "2 briques". — _end-to-end_
6. **Given** one brick, then two, selected, **when** a fill, the thick dashed border and size XL
   are pressed, **then**:
   - each brick is drawn so at the next frame;
   - it is so after a reload;
   - a second page shows it within 3 s.

   — _end-to-end_

7. **Given** a brick of three lines at size S, **when** XL is pressed, **then** its height grows
   to show every line, saved. — _end-to-end_
8. **Given** two bricks selected, **when** Ctrl+D, then the inspector's Dupliquer, are pressed,
   **then**:
   - two copies, then two more, are drawn 20 units right and down, selected;
   - they are saved, kept after a reload.

   — _end-to-end_

9. **Given** two bricks selected, **when** the inspector's Supprimer is pressed, **then** they
   are gone at the next frame, after a reload, and on a second page within 3 s. — _end-to-end_
10. **Given** 1 000 000 bricks loaded and 1 000 of them selected, **when** a fill swatch is
    pressed every frame for 10 s, alternating two fills, **then**:
    - the median frame interval is at most 17 ms;
    - at most 1 % of the frames are dropped;
    - every press is drawn at the next frame;
    - the existing criteria hold with the inspector shown.

    — _benchmark_

11. **Given** a ring of frame intervals, **when** the overlay's figures are computed, **then**
    the mean, the p95 and the worst over the last 2 s, and the frames over 33 ms in the last
    10 s, are those of the ring. — _unit (web)_
12. **Given** the stats overlay, **when** a section is closed, the page reloaded, and "Copier"
    pressed, **then**:
    - the section is still closed;
    - its figures are still in the page with their `data-stat`;
    - the clipboard holds one line a figure, every section's.

    — _unit (web)_

13. **Given** a board of 1 000 bricks with `?stats`, **when** the page opens and a brick is
    selected, **then**:
    - the overlay is at the bottom left, clear of the inspector, the title card and the tool
      bar;
    - a click on a section's title closes it, and the board still takes the pointer around the
      overlay's buttons.

    — _end-to-end_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 10 and the existing criteria, in Edge, on mains power, the
  display at 60 Hz.
- Live check: run `pnpm dev`, then open `http://localhost:4311/` beside
  `.design/project/P1-Epuree.dc.html`, and compare the card. Then:
  - select one brick, then several;
  - set fills, borders and sizes, by the mouse and by the keyboard (Tab, the arrows, Enter);
  - duplicate with Ctrl+D and the button, then delete;
  - check that a second window shows each change within 3 s.

## Out of scope

- **Border colours, a medium width, dots, and the text's alignment:** they are shown disabled.
  Storing them changes the brick's model, the chunks, the GPU layout and the bake: a step of its
  own after B2.
- **The drawing order** ("Ordre", bring to front or to back): it is shown disabled.
- **"Plus d'actions":** its menu.
- **Editing the position and the size by numbers**, as in `Main.dc.html`: P1 has no such fields.
- **Undo and redo (B3);** copy and paste, and the clipboard.
- **Other shapes:** the kind is always "Rectangle".

## As built

Where the build departs from the design above, the departures in short:

- **The changes' functions** are two, not five: `inspectorEdits(bricks, property, value,
measure)` for every property, and `duplicates(bricks, ref)`. The store, `InspectorStore`, sits
  in `inspector-state.ts`.
- **The duplicates' drawing order:** the bricks baked by their id, then those of the page by
  their reference. The order of the chunks is left out: copies of bricks of two chunks may be
  made in another order than they are drawn.
- **The store is refreshed** at every change of the selection (`renderer.onSelection`), of the
  editor and of the description (`renderer.onShell`), and of the tool. It notifies only when
  what the card shows changes, so a move re-renders nothing.
- **The Selection gained** `dragging`, `selectOnly(keys)` and `deleteSelected()`; Delete and the
  inspector's Supprimer share the last.
- **The components** are one `ButtonGroup` (the swatches, the round border colours and the
  segmented controls) and one `IconButton`, not `Swatches` and `SegmentedControl`. Each section
  is a group labelled by its title; inside, each control is a group of its own ("Couleurs de
  remplissage", "Couleur de bordure", "Épaisseur de bordure", "Style de bordure", "Taille du
  texte", "Alignement du texte"), and "(plusieurs)" is added to the label of the one whose
  value differs (Remplissage on its section).
- **A press keeps an open text open:** the card prevents the mouse's default focus
  (`mousedown`), and gives the keyboard back to the board only when no text is open. Found in
  the browser: the press otherwise closed the text.
- **The stats** are split in three: `stats-figures.ts` (the ring, the frames' figures, the
  sections, the copied text, the stored state; pure), `stats-sections.tsx` (the panel) and
  `stats-overlay.tsx` (reading the engine every 250 ms). The engine gained `viewport`,
  `description`, `lastSyncAt` and `pollFailing` for them; the renderer `lastSyncAt`;
  `RenderStats` `tileBytes`, `waitingChunks`, `gridAlpha`, `drawMs`, `drawAt`, `previewAt` and
  `squaresAt`; `BoardEditor` `sending` and `retry`; `ChangeQueue` `sendingCount` and `retry`.
- **The interval** shown is now the mean of the last 2 s, not of the last 250 ms.
- **The stats' rows are memoized**, and counts share one `Intl.NumberFormat`. Found by the
  bench: re-rendering every figure every 250 ms dropped two frames a refresh while 1 000 bricks
  were dragged (selection.md 10: 2.8 to 31.7 % dropped, against 0.2 to 2.2 % for B1 the same
  hour). Memoized: 0.2 to 0.5 %.
- **Bench, 2026-12-08 (Edge):** inspector 10, a fill pressed every frame on 1 000 selected:
  median 16.7 ms, 0.0 to 0.2 % dropped, every press drawn at the next frame. The frame
  scenarios pass. The openings (criteria 11 and 12) and the bake times swung from run to run
  this day (warm opening 392 to 997 ms, B1 included), as recorded in A4 and B1; the first
  JavaScript is unchanged (217 KB).
- **The overlay's scroll:** it lets the wheel through to the board (`pointer-events: none`), so
  with every section open in a low window it scrolls only as Tab moves the focus through its
  section titles. Closing sections is the way to keep it short.

## Open questions

1. **The variant.** Decided: S1, the card at the top right, the same as in P1.
2. **"Aucune" in the border's width.** Decided: added before Fine. The design has only Fine,
   Moyenne and Épaisse, but the model and the seed have bricks without a border, and nothing
   else could take a border off.
3. **What the design shows and a brick does not store.** Decided: shown disabled, "Bientôt
   disponible"; storing it is a later step.
4. **The duplicate's offset.** Decided: 20 units right and down, one step of the dotted grid.
5. **A larger text size.** Decided: the brick grows to show its text, as when writing; a smaller
   size never shrinks it.
6. **The stats' sections.** Decided: Images, Rendu, Chargement, Édition et réseau, Vue and
   Sélection; Images and Rendu open at the first visit; their state kept in `localStorage`.
