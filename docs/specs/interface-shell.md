# The interface's shell: title, tools, zoom, dotted board, creating a brick

- **Status:** Approved, revision 2 (Erik Tellier, 2026-12-08). Revision 1, approved the same day, followed the
  design's first draft (`Main.dc.html`). The design validated is the iteration
  `P1-Epuree.dc.html`, "1. Épurée, outils en bas", so this revision replaces revision 1's
  layout. Its behaviour (the title, the creation, the saving's state, the API) is unchanged and
  already built.
- **TODO.md item:** None.
- **Depends on:**
  - the selection (`docs/specs/selection.md`, done) and the text
    (`docs/specs/text-editing.md`, done), which a created brick goes through;
  - the live layer (`docs/specs/live-layer.md`, done), whose editing API creates it.
- **Place in the plan:** first step of the interface (B), after the V0's engine steps A1 to A4:
  **B1, the shell**; B2, the inspector (the design's floating card on the right); B3, undo and
  redo.

## Objective

The board can be edited, but nothing on the screen says so. There is no button, no tool, no
title and no sign that a change was saved. A new brick comes only from the seed.

This step gives the board the frame of the validated design (`.design/project/P1-Epuree.dc.html`).
It is an uncluttered interface: the board fills the whole window, and a few floating cards lie
over it:

- a **title card** at the top left: the logo, the board's title (editable and saved) and the
  state of the saving;
- a **tool bar** centred at the bottom, in three groups:
  - Selection and Rectangle work;
  - the other tools are shown and disabled until their step;
- the **zoom controls** at the bottom right;
- a **dotted board**: a grid of dots that follows the view.

A brick is **created** with the Rectangle tool, by a click or a drag, and its text opens at once.
A board can start empty, with no seed.

The shell is built as the interface's base:

- the design's colours and sizes as CSS variables;
- accessible React components;
- icons in the code.

## Use cases

1. **A person opens a board:** they see the board in the whole window, its title and the state
   of the saving at the top left, the tools at the bottom and the zoom at the bottom right.
2. **A person names the board:** a click on the title lets them type a new one. Enter keeps it,
   and every other page shows it within 3 s.
3. **A person draws a brick:** they choose Rectangle (the button or R), then click on the board
   or drag a rectangle. The brick appears there, selected, with its text open to type in. The
   tool goes back to Selection.
4. **A person moves around:**
   - Space and a drag, the middle button, or the Hand shortcut (H) move the view;
   - −, + and the zoom percent ("Tout voir") zoom;
   - the zoom shown is the view's;
   - the dots follow the view.
5. **A person checks their work is saved:**
   - "Enregistré" once every change is saved;
   - "Enregistrement…" while some are being sent;
   - "Hors ligne" while the API does not answer;
   - a warning when changes were refused.
6. **A person starts from nothing:** an empty board shows the interface and a hint to choose
   Rectangle. The first brick drawn starts the board.

## Key functionality

1. **The layout.** It follows the design's `P1-Epuree.dc.html`. The inspector is left for B2.
   - **The board** fills the window: no bar takes space from it.
   - **The title card** floats 16 px from the window's left and 16 px from its top. It is 44 px
     high, white, with a border of `#E3E5E8`, a radius of 12 px and the shadow
     `0 2px 8px rgba(29,33,40,0.08)`. Its padding is 0 14 px 0 8 px, with 10 px between its
     items:
     - the logo: a 28 px square, `#1D2128`, radius 7 px, holding the design's 16 px white
       mark;
     - the title: an `h1`, 14 px, weight 600, `#1D2128`;
     - the saving's state: 12 px, `#5B6270`.
   - **The tool bar** is a `nav` labelled "Outils". It is centred horizontally, 20 px from the
     window's bottom, and made of three cards 12 px apart.
     - Each card is white, with a border of `#E3E5E8`, a radius of 14 px and the shadow
       `0 4px 16px rgba(29,33,40,0.12)`. It has 6 px of padding and 2 px between its buttons.
     - The buttons are 44 px, with a radius of 10 px and 20 px icons stroked at 1.5 in
       `#1D2128`. Each shows its shortcut's letter at its bottom right (9 px, `#5B6270`, 4 px
       from the right, 2 px from the bottom).
     - The cards hold, in order:
       1. **Ajouter** (+), with no letter;
       2. **Sélection (V)**, a separator (1 × 28 px, `#E3E5E8`, 4 px of margin on each side),
          then **Rectangle (R)**, **Ellipse (O)**, **Flèche coudée (A)**, **Ligne (L)**,
          **Dessin libre (P)** and **Texte (T)**;
       3. **Bibliothèque d'icônes (I)**, **Cadre (F)** and **Note (N)**.
     - The active tool has the background `#E8EFFE`, its icon and its letter in `#2563EB`, and
       is `aria-pressed`.
     - The icons are the design's SVG paths.
   - **The zoom controls** float 16 px from the window's right and 20 px from its bottom. They
     are white, with a border of `#E3E5E8`, a radius of 12 px, the shadow
     `0 2px 8px rgba(29,33,40,0.08)` and 2 px of padding. They hold:
     - − (40 px, radius 10 px, 18 px glyph);
     - the zoom in percent (40 px high, 0 6 px of padding, 13 px);
     - - (40 px, radius 10 px, 18 px glyph).
         All are `#1D2128` on a transparent background.
   - **The stats overlay** (`?stats`) sits at the window's top right, where B2's inspector will
     come; B2 moves it.
2. **Buttons not working yet.** These are Ajouter, Ellipse, Flèche coudée, Ligne, Dessin libre,
   Texte, Bibliothèque d'icônes, Cadre and Note. Each is shown disabled:
   - 35 % opacity and the `not-allowed` cursor;
   - `aria-disabled` and no action;
   - a tooltip "Bientôt disponible".
     Their shortcuts (O, A, L, P, T, I, F, N) do nothing.
3. **The tools.** One tool is active at a time, Selection at the start.
   - **Selection (V):** the board works as now: hover, select, move, resize, double click to
     edit.
   - **Hand (H):** it has no button, as in the design. H makes it active and V goes back to
     Selection.
     - A left drag moves the view.
     - The cursor is `grab`, and `grabbing` while dragging.
     - There is no hover and no selection.
     - No button is pressed in the tool bar while it is active.
   - **Rectangle (R):**
     - The cursor is `crosshair`, and there is no hover.
     - A press on the board starts a brick (see 4), whether or not a brick lies there.
     - Escape goes back to Selection.
   - **What works with every tool:**
     - The shortcuts work while the board has the keyboard and no text is open.
     - A click on a tool gives the keyboard back to the board.
     - Space and a drag, the middle button and the wheel move the view.
4. **Creating a brick.** With Rectangle:
   - **A click.** A press and a release within 3 px create a brick of **176 × 72** units, centred
     on the point.
   - **A drag.** A drag beyond 3 px draws the brick from the press to the pointer.
     - It is shown while dragging as the brick it will be.
     - Each side is at least 40 and at most 2 047 units.
     - It can be drawn in any direction.
   - **The brick.** It is white, with a thin solid border and an empty text of size M
     (`BRICK_FILLS[0]`, `BORDER_THIN`, text size 1).
   - **At the release:**
     - it is **one `create`** of the editing API, drawn at the next frame;
     - it is selected alone, and its text is open (`docs/specs/text-editing.md`);
     - the text field opens at once, so a key typed straight after the release goes into it;
     - the tool is Selection again.
   - It is drawn on top of the board: the live layer draws it after the chunks.
5. **The zoom controls.** _Replaced by `docs/specs/zoom-menu.md`: one pill opens a menu with − the
   percent +, the Hand, "Tout voir", "Zoom sur la sélection", "Zoom à 100 %" (Ctrl+0) and
   "Masquer l'interface"._
   - The percent shown is the view's scale × 100, rounded. It follows the view as it zooms by
     the wheel, a pinch or the buttons.
   - − and + zoom by a factor of 1.25 around the board's centre on the screen, within the zoom's
     limits.
   - The percent is the design's "Tout voir" button: pressed, it fits the board's bounds, as at
     the opening. Its name is "Tout voir (zoom actuel N %)".
   - Shortcuts:
     - Shift+0 sets the scale to 1 (100 %) around the centre;
     - Shift+1 does "Tout voir";
     - Ctrl and + or − zoom, and the browser's own zoom is prevented over the board.
6. **The dotted board.** The board's background stays `#F8F9FA` (`BOARD_BACKGROUND`).
   - **The dots:** 1 px dots of `#D5D9DF`, one every **20 board units**, at whole multiples of 20.
     At 100 % this is the design's 20 px grid.
   - **Following the view:** the dots pan and zoom with it, drawn under every brick.
   - **Their size:** they stay 1 screen pixel at any zoom.
   - **Their visibility:** it depends on their gap on the screen.
     - From 10 px up they are fully shown.
     - Between 10 and 5 px they fade linearly to nothing.
     - Under 5 px they are hidden; that is a zoom under 25 %, so the bricks' squares and tiles
       never show them.
   - **Their cost:** they cost one draw call and no allocation per frame. Their geometry is
     made once, and each frame only sets its offset, scale and opacity.
7. **The title.**
   - The board's title has 1 to 100 characters, and is "Tableau sans titre" for a board without
     one.
   - It is shown in the title card and as the page's title (`<title>`).
   - A click on it (or Enter while it has the focus) turns it into a field of the same size and
     font, all of it selected.
     - Enter or leaving the field saves it: trimmed, and an empty title gives back the one
       before.
     - Escape gives back the one before.
   - The title is saved at once (`PUT /v1/board/title`). Every page shows it within 3 s, through
     the description's poll.
8. **The saving's state.** It is read from the editing API and the poll:
   - "Enregistré" when no change waits to be sent nor is being sent;
   - "Enregistrement…" while changes wait or are sent;
   - "Hors ligne" while the poll fails, or while a request fails for the network or the API,
     before it is retried (`ChangeQueue`'s 1, 2 and 4 s);
   - "Modifications non enregistrées", in `#B42318`, once changes were given up (refused, or
     after the last retry), until the next change is saved.
     It is announced to screen readers (`aria-live="polite"`). Its changes may widen the card, but
     never move the title.
9. **An empty board.**
   - The API always has a board. When none was seeded, it has an empty one: version 1 and no
     brick.
   - The page shows the interface over the empty board at zoom 100 %, with the dots. In the
     middle of the window it shows a hint, 14 px, `#5B6270`: "Le tableau est vide. Choisissez
     Rectangle (R) pour dessiner une première brique."
   - The hint goes once a brick exists.
   - The first brick created is saved and baked as any other: the bake makes its chunk and the
     preview.
10. **Accessibility.**
    - Every button has its name: the design's `aria-label`, the shortcut in it.
    - Every button is reachable with Tab and shows a focus ring: 2 px of `#2563EB`, 2 px of
      offset.
    - The tool bar is one `nav` labelled "Outils". The arrow keys move between all its buttons
      across its three cards (a roving tab index), and Home and End go to the first and the
      last.
    - The zoom percent and the title are buttons.
    - The shortcut letters are `aria-hidden`: the names already carry them.

## Technical requirements and design

### Front

- **Design tokens** (`apps/web/src/ui/tokens.css`): the design's colours, radii, shadows and
  font sizes as CSS variables. These include:
  - `--color-text: #1D2128`, `--color-muted: #5B6270`, `--color-line: #E3E5E8`,
    `--color-dot: #D5D9DF`;
  - `--color-accent: #2563EB`, `--color-accent-soft: #E8EFFE`, `--color-danger: #B42318`;
  - `--shadow-card` (`0 2px 8px …0.08`) and `--shadow-bar` (`0 4px 16px …0.12`);
  - `--radius-*`.
    The components and the existing styles use them. Inter comes from `@fontsource/inter` (400,
    500, 600).
- **Components** (`apps/web/src/ui/`):
  - `TitleCard` (with `BoardTitle` and the saving's state), `ToolBar` (its three groups, data
    driven), `ZoomControls`;
  - the icons (`icons.tsx`, P1's SVG paths: Ajouter, Sélection, Rectangle, Ellipse, Flèche
    coudée, Ligne, Dessin libre, Texte, Bibliothèque d'icônes, Cadre, Note, and the logo).
    Each one is small, typed and unit tested with Testing Library. Revision 1's `TopBar`, its
    Undo, Redo and Exporter, and the Hand and Losange buttons are removed.
- **Layout** (`board-page.tsx`):
  - the board's host fills the window;
  - the title card, the tool bar, the zoom controls, the hint and the messages are absolutely
    placed over it;
  - the host keeps the pointer everywhere but on the cards.
- **The dotted board** (`apps/web/src/board/board-grid.ts`, drawn by `board-renderer.ts`):
  - a PixiJS `TilingSprite` of a 20 × 20 texture holding one dot, under the chunks' container;
  - at each frame, its tile position and its tile scale are set from the view, and its alpha
    from `gridAlpha(scale)`;
  - it is not rendered (`visible = false`) under the fade's end;
  - the texture is made once, with the dot drawn at 1 px whatever the scale. If the tiling's
    scale would blur the dot, the sprite is drawn at the screen's resolution and the texture
    resampled to the screen's gap (`20 × scale` px).
    A pure function holds the geometry, unit tested: the dot's screen offset, the gap and the
    alpha for a view.
- **The engine's interface to the shell** (`board-engine.ts`, built):
  - the active tool (`setTool`);
  - the view (`zoomBy(factor)`, `zoomTo(scale)`, `fitAll()`);
  - the title (`rename`);
  - a store the components subscribe to (`useSyncExternalStore`): the tool, the zoom percent
    rounded, the saving's state, the board's emptiness and the title.
    The store notifies only when a value changes: a zoom at 60 frames a second re-renders the
    percent only when its rounded value changes, and never the board.
- **Tools and creation** (`board-controls.ts`, `creation.ts`, `selection.ts`, built):
  - the controls hand a press to the selection, the hand or the creation, by the active tool;
  - at the release, the creation makes the `create` with a reference of the page, then calls
    `selection.openNew(ref)`;
  - the selection follows the brick by its id once baked;
  - a change of the selection opens the text field at once, not at the next frame.
- **Saving's state** (`board-editor.ts`, `change-queue.ts`, built): the queue says when a request
  fails and will be retried, and when changes were given up; the poll says when it fails.
- **The title** (`api/client.ts`, built): `title` and `titleRev` are read from the description;
  `saveTitle(title)` puts it (`PUT /v1/board/title`).
- **Coordinates in the tests:** the board fills the window again, so the end-to-end helpers that
  take the window's centre as the view's centre hold.

### API (built)

- **Migration:**
  - `public.board.title text NOT NULL DEFAULT 'Tableau sans titre'` (1 to 100 characters) and
    `title_rev integer NOT NULL DEFAULT 0`;
  - at the start, an empty board is written when there is none;
  - the seed keeps the title of the board it replaces.
- **The description** (`GET /v1/board`):
  - it carries `title` and `titleRev`;
  - an empty board answers its description, with count 0;
  - the ETag becomes `version.seq.baked.preview.titleRev`.
- **`PUT /v1/board/title`** `{ title }`:
  - the title must have 1 to 100 characters once trimmed (the contract's `parseTitle`, shared in
    `@applied/contracts`), or the answer is 400;
  - it sets the title, increments `title_rev` and answers `{ title }`;
  - with no board, the answer is 404.
- **The bake on an empty board:** the first chunk and the preview are made from nothing, and the
  board's bounds grow to the bricks.

### Contracts (built)

- `parseTitle`, `MAX_TITLE_LENGTH = 100`, `DEFAULT_TITLE`, `TitleError`.

## Tests and benchmark

- **Unit (web):**
  - the components: rendering, names, `aria-pressed`, the disabled buttons, the three groups in
    order, the letters `aria-hidden`, the roving tab index across the groups;
  - the store's notifications: once per change;
  - the creation's geometry: a click, a drag in each direction, the least and the largest sides;
  - the zoom's buttons: the factor, the limits, "Tout voir", Shift+0;
  - the grid's geometry: the offset for a view, the gap, the alpha at 100 %, 50 %, 37.5 % and
    25 %, hidden under;
  - the saving's state from the queue's events;
  - the title's field: Enter, Escape, empty, trimmed, too long.
- **Unit and integration (API), built:**
  - the migration on an empty and a seeded database;
  - the title's endpoint: valid, empty, too long;
  - the description of an empty board and its ETag;
  - the bake of a first brick on an empty board.
- **End-to-end:**
  - the layout's places, sizes and colours;
  - a dot's colour where the grid puts it, at 100 %;
  - a brick drawn by a click and by a drag, its text typed straight after the release, checked
    after a reload and on a second page;
  - the Hand shortcut;
  - the zoom controls;
  - the title renamed and seen by a second page;
  - the saving's state with the API cut;
  - an empty board's first brick.
- **Benchmark:**
  - the existing scenarios with the interface and the dots shown, their frames unchanged;
  - a zoom of 10 s through the + and − buttons' code path on a million bricks, crossing the
    dots' fade.

## As built

Where the build departs from the design above, the departures in short:

- **An empty board** is described with count 0, bounds 0, 0, 0, 0 and a 1 × 1 preview of the
  background at chunk (0, 0), not null bounds and preview. The bake makes it (`EMPTY_PLACE`), so
  the client's types did not change. `boundsOf(board)` gives `undefined` for count 0, and the
  view then shows the origin at 100 %. The client takes `null` (the message "Aucun tableau") only
  for `{ count: 0 }` without a version. Found by the end-to-end test: it took an empty board's
  description for no board.
- **The description** carries `titleRev` next to `title`, and the client's ETag includes it.
  `PUT /v1/board/title` reads the title it wrote back through a CTE: TypeORM's `UPDATE …
RETURNING` answers `[rows, count]`.
- **A failed bake is tried again:** `BoardBaker` retries `betweenBakes` later, instead of at the
  next batch. Found by the end-to-end test: a title saved during a bake broke its REPEATABLE READ
  transaction ("could not serialize access"), and its changes stayed unbaked.
- **The saving's state** comes from `saveStateOf(pending, retrying, pollFailing, givenUp)`.
  `ChangeQueue` tells its host when a request goes out (`sending`) and whether it is retrying.
- **A brick created** is followed after its bake:
  - while its text is open, the editor pins it in the live layer (`BoardEditor.hold` adds it to
    `pinned`, and `settle` skips it);
  - once saved, `BoardEditor.renamed(ref)` gives its `#id`, which `Selection.prune` puts in the
    selection's place of the page's reference.
- **The text field** is opened by the renderer as soon as the selection changes, not at the next
  frame. Found in the browser: the keys typed right after the release went to the board.
- **The Hand** keeps its tool in the store (`'hand'`), with no button. The tool bar then presses
  none.
- **The tool bar's roving focus** starts on Selection, the first working tool, and not on
  Ajouter.
- **The dots** are a full-screen quad whose fragment shader draws each pixel's share of the
  nearest dot (`board-grid.ts`), not a `TilingSprite`:
  - a round dot of 1 CSS pixel's radius, smoothed over one device pixel, as the design's
    `radial-gradient`;
  - each frame sets four uniforms;
  - it is counted in the stats' draw calls.
- **The stats overlay** moved to the top right, 16 px from the sides.
- **Fonts:** Inter 500 and 600 are loaded (`main.tsx`) beside 400.
- **No `@testing-library/user-event`:** `fireEvent` was enough.
- **End-to-end, the board's colour:** the tests that looked for the board's background now
  accept its dots (`isBoard` in `apps/e2e/support/board-view.ts`). The colour must be within
  `TOLERANCE` of the line from the background to the dot, so a point the grid happens to put
  there does not fail them, and the selection's halo is still told apart.
- **End-to-end, the empty board** is tested by seeding the end-to-end board with 0 bricks, then
  with `E2E_SQUARES` again after it, as `board-levels.spec.ts` does.
- **Bench, criterion 13** presses − or + every frame through the buttons' own `click()`, 10
  frames out from 100 % (to some 11 %) and 10 back in. It reads the percent shown 600 ms after the
  last press, so the stats overlay (refreshed every 250 ms) is up to date.
- **Bench, the openings** (2026-12-08): the cold preview of 1 000 000 measured 260, 392 and
  302 ms over three runs of B1, against 362 and 264 ms for A4 the same morning, around the 300 ms
  threshold. The first JavaScript grew from 208 to 212 KB gzipped, the shell's components. The
  first run on the newly migrated bench database baked three times slower (1 484 ms for a chunk);
  the next run was back to 355 ms.
- **End-to-end, "Hors ligne"** is shown by aborting the page's `/v1/**` requests
  (`page.route`), not by stopping the API.

## Acceptance criteria

1. **Given** the shell's components, **when** they render, **then**:
   - the tool bar has its three groups in the design's order;
   - each button has its name and shortcut, and its letter shown and `aria-hidden`;
   - the active tool is `aria-pressed`;
   - the buttons not working yet are `aria-disabled` with "Bientôt disponible";
   - the arrows move the focus across the groups.

   — _unit (web)_

2. **Given** a press with Rectangle, **when** it is released within 3 px, or dragged in any
   direction, **then**:
   - one `create` of a white, thin-bordered, M-sized, empty brick is applied: 176 × 72 centred on
     the point, or the rectangle dragged (40 to 2 047 a side);
   - the brick is selected alone, with its text open;
   - the tool is back to Selection.

   — _unit (web)_

3. **Given** a view, **when** −, + or the percent is pressed, or Shift+0, **then**:
   - the scale is divided or multiplied by 1.25 around the centre within the limits, fitted to
     the bounds, or set to 1;
   - the percent shown follows any zoom, and the store notifies once per rounded value.

   — _unit (web)_

4. **Given** a view, **when** the grid's geometry is computed, **then** the dots fall on the
   multiples of 20 units, 1 px wide. They are fully shown from a 10 px gap, fade to nothing at
   5 px, and are hidden under. — _unit (web)_
5. **Given** the editing API's queue, **when** changes wait, are sent, fail and are retried, or
   are given up, **then** the state is "Enregistrement…", "Hors ligne" or "Modifications non
   enregistrées", and "Enregistré" once all are saved. — _unit (web)_
6. **Given** an empty database, **when** the API starts and is asked for the board, **then** it
   describes an empty board titled "Tableau sans titre". **When** a brick is created, **then**
   it is saved, baked into a chunk and the preview, and described as any other. —
   _integration (API)_
7. **Given** a title, **when** it is put, **then** it is trimmed and saved, and the description
   and its ETag change. An empty title, or one longer than 100 characters, is refused (400). —
   _integration (API)_
8. **Given** a board of 1 000 bricks, **when** the page opens, **then**:
   - the board fills the window;
   - the title card, the tool bar and the zoom controls are at the design's places, sizes and
     colours, with Selection active;
   - at 100 %, a dot of `#D5D9DF` lies at a multiple of 20 units, on the background, away from
     the bricks.

   — _end-to-end_

9. **Given** that board, **when** Rectangle is chosen and the board clicked, then dragged
   elsewhere, **then**:
   - each brick is drawn at the next frame where it was made, selected, with its text open;
   - its text, typed straight after the release, is all kept: after a reload too, and shown on
     a second page within 3 s.

   — _end-to-end_

10. **Given** that board, **when** the title is renamed, **then** the title card and `<title>`
    show it, after a reload too, and a second page shows it within 3 s. — _end-to-end_
11. **Given** that board, **when** the API stops answering then answers again, **then** the
    state shows "Hors ligne" then "Enregistré", and the changes made meanwhile are saved. —
    _end-to-end_
12. **Given** an empty board, **when** the page opens, **then** the interface, the dots and the
    hint are shown. **When** a brick is drawn, **then** the hint goes, and the brick is there
    after a reload. — _end-to-end_
13. **Given** 1 000 000 bricks loaded, **when** the view is zoomed in and out for 10 s through
    the zoom controls' code path, the percent shown following and the dots fading in and out,
    **then**:
    - the median frame interval is at most 17 ms;
    - at most 1 % of the frames are dropped;
    - the existing criteria hold with the interface and the dots shown.

    — _benchmark_

## Validation

- Format, typecheck, lint, the unit, integration and end-to-end tests and the build pass.
- `pnpm bench` passes criterion 13 and the existing criteria, in Edge, on mains power, the
  display at 60 Hz.
- Live check: run `pnpm dev`, then open `http://localhost:4311/` beside
  `.design/project/P1-Epuree.dc.html`, and compare the cards, the bar and the dots. Then:
  - rename the board;
  - draw bricks by a click and by a drag, and type in them at once;
  - use H, V, R, the zoom buttons and their shortcuts;
  - Tab through the buttons;
  - stop the API a moment;
  - check that a second window shows the title and the bricks within 3 s.

## Out of scope

- The inspector, the design's floating card on the right (B2); undo and redo (B3); the other
  shapes and tools; the export.
- Several boards, a list of boards, accounts and sharing; a menu behind the logo.
- Snapping to the dots or to other bricks; drawing a brick by a double click on the board.
- Touch screens; a layout for windows narrower than 768 px.
- A dark theme.

## Open questions

1. **The title's storage.** Decided: stored with the board, editable, seen by every page.
2. **The tools not working yet.** Decided: shown disabled, "Bientôt disponible".
3. **After a brick is drawn.** Decided: selected, its text open, the tool back to Selection.
4. **An empty board.** Decided: the API always has a board; an empty one shows a hint.
5. **The zoom's step.** Decided: 1.25 a press.
6. **The design.** Decided: P1, "Épurée, outils en bas", not `Main.dc.html`.
7. **The Hand tool.** Decided: no button, as in the design; H, Space and the middle button.
8. **The zoom percent.** Decided: as in the design, it fits the board ("Tout voir"); 100 % is
   Shift+0.
9. **The dots under 25 %.** Decided: they fade out between a 10 and a 5 px gap, and are hidden
   under. The alternative, doubling their gap at each step as some whiteboards do, is left out
   for now.
10. **Undo, Redo and Exporter.** Decided: not shown in B1, since P1 has no place for them; B3
    places undo and redo.
