# Page settings: background, grid, snap, colours and text styles

- **Status:** Built (2026-12-15), see "As built".
- **Depends on:** the notebook and its pages (`docs/specs/notebook.md`, `docs/specs/page-tree.md`),
  free colours (`docs/specs/free-values.md`), typography (`docs/specs/typography.md`, for the
  styles' families), the inspector's page panel (`docs/specs/inspector-figma.md`). Wave 2.
- **Place in the plan:** "il manque un inspecteur du canvas quand rien n'est sélectionné"
  (2026-12-14).
- **Design:** the canvas's Page panel, https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW.

## Objective

A page has a look of its own and a small design system, so that a POC is coherent: its background
and grid, a snap to that grid, the colours offered first in every picker of the page, and named
text styles. An agent sets them first, then draws with them.

## Use cases

1. **A dark POC:** an agent sets a page's background to `#0F172A` and its grid to none. The page is
   drawn on that colour, its thumbnail too.
2. **A 8-unit grid:** a person picks the lines grid of 8 with snap on. Drawn and moved boxes land
   on it; Alt frees a move.
3. **Brand colours:** the page's colours are Brand, Ink, Surface, Muted, Success and Danger. Every
   colour picker of the page offers them first, under the page's name.
4. **Text styles:** H1 (Inter 600, 32, 120 %), H2, Body. Picking H1 in a text's style menu sets its
   family, weight, size and line height at once.

## Key functionality

1. **Background:** a colour (any, with opacity ignored); none keeps the board's `#F8F9FA`.
2. **Grid:** none, dots (today) or lines; its step, 4 to 128 units (today 20); its colour follows
   the background (darker on a light one, lighter on a dark one).
3. **Snap to the grid:** on or off (off by default), for moves, resizes and drawing; the alignment
   guides of neighbours stay and win when nearer; Alt frees a gesture as today.
4. **The page's colours:** up to 24, each a name and a colour, ordered; shown first in the
   pickers of the page; a colour used by a brick is stored as today (the board's `colour` table),
   so removing it from the page changes no brick.
5. **Text styles:** up to 12, each a name, a family, a weight, a size and a line height; the style
   menu of the Text section lists them (the page's, then Body, H3, H2, H1 by default when there are
   none). Applying a style copies its values (no link, `figma-like-pocs.md`'s open question 2).
6. **Agents' access** stays the notebook's setting in the Agents panel; the page panel shows it and
   opens that panel (a per-page access is out of scope).

## Technical requirements and design

- **Storage:** a migration adds to `page` `background` (INTEGER rgba, 0 none), `grid` (0 dots, 1
  none, 2 lines), `grid_step` (0 the default 20), `snap` (0/1); tables `page_colour` (page, ord,
  name, rgba) and `page_text_style` (page, ord, name, font, size_px, line_height). `notebook.rs`'s
  page JSON and routes carry them, bumping `notebook_rev`.
- **Drawing:** the renderer's clear colour and `tintBackground` take the page's background;
  `board-grid.ts`' uniforms its kind, step and colour (lines are a shader branch). The preview
  atlas is baked with a transparent background (palette entry 0 transparent) so that the page's
  colour shows under it; `thumbs.rs` paints page thumbnails on the page's background.
- **Snap:** `snap.ts` gains a grid target used by `selection.ts` (move, resize) and `creation.ts`.
- **Pickers:** `ui/colour-picker.tsx` lists the page's colours first.
- **Inspector:** `ui/inspector/page.tsx` (Background, Grid, Snap, Colours, Text styles, Agents).

## Acceptance criteria

1. A page made before looks exactly as before (dots of 20 on `#F8F9FA`, no snap).
2. The four use cases work as written; the background shows in the page, its card, its thumbnail
   and at every zoom (the preview's tiles included).
3. Undo covers the page's settings as the notebook's other changes do.

## Out of scope

- A style that stays linked to its bricks, variables, modes (light / dark) of one page, a
  background picture.

## Open questions

None beyond `figma-like-pocs.md`'s.

## Validation

- `pnpm check`, `pnpm check:full`, `pnpm bench:quick -- -g preview` (the preview's background).
- In the running app: a dark page zoomed out to its tiles, a lines grid with snap.

## As built (2026-12-15)

**What was built.** The migration `20270116000000_page_settings.sql`; `notebook.rs` carries the
settings flat in a page's JSON (`background`, `grid`, `gridStep`, `snap`, `colours`, `textStyles`)
and takes them in its `PATCH`, each checked and whole (a list replaces the list). A page deleted
takes its colours and styles with it, by a trigger, and its undo gives them back. On the front,
`board/page-look.ts` turns a page's settings into what is drawn; the page's panel sections are
`ui/inspector/page-settings.tsx`, the page's styles in the Text section `ui/inspector/text-styles.tsx`,
and `ui/page-design.ts` gives the page's colours and styles to the pickers by a React context.

**Decisions the spec left open:**

- **The grid's origin.** A page that never chose a step and does not snap keeps its dots where they
  were, on the plane's multiples of 20. Once it has a step of its own or snaps, its grid starts at
  the page's origin, so the X and Y shown in the inspector are multiples of the step.
- **The grid's colour** is `#D5D9DF` on the default background; else the background mixed 16 % with
  Ink when light, 20 % with white when dark. It fades out from a gap of 10 px to 5 px as today, so a
  step of 8 is faint at 100 % and a step of 4 shows from 125 % up.
- **The snap** puts a moved selection's top-left corner on the grid, and each side a handle moves. A
  neighbour's line wins at an equal or smaller distance. A brick drawn has sides of whole steps, 40
  units at least; a click puts its top-left corner on the grid. Not snapped: a resize that keeps its
  proportions (Shift, a picture's corner, an icon), a turned brick, a frame's height when its tool
  has a format, arrows, pencil lines, and what is dropped or pasted.
- **The preview atlas** holds each colour with its opacity (a `tRNS` chunk), fitted on how it looks
  over `#F8F9FA`, so a page without a background looks the same. On the tests' board, what is drawn is nearer the true
  colours than before on that ground (0.8 levels off on average and 16 at most, against 2.6 and 17:
  the empty ground no longer takes part in the fit), and 4 levels off on average on `#0F172A` (65 at most).
  A tile patched after an edit and a whole bake may differ by 20 levels on a few pixels of a million
  (the tests allowed 16 before). The atlases stored are
  baked again once, at the first start, and the front asks for `?v=2` so that a browser's copy of
  the old one is not used.
- **A card** of a page with a background takes it as its tile's colour, its name and icon light on a
  dark one; the card's own fill shows again once the page has none. The thumbnail is painted again
  a second after the background changes.
- **Over a dark background**, the zoom's percent and the empty page's hint are written in white.
- **The polls.** A description asked for before the API took a change of the notebook is no longer
  shown after it: it put a setting just chosen back until the next poll. Renames and moves in the
  lists, sent the same way, are held to it too; a page or a folder being made is not.
- **The page's colours** come first, under its name, in every colour picker of the inspector, in
  the note's quick colours, and in the tools' bar: shapes' fill, arrow's, line's and text's colour,
  note, frame's background, pens and highlighters. Picked in the bar, one is numbered in the board's
  colours as any free colour, and the tool keeps it for what it draws next. Left out: the folders'
  colours (the project's, not a page's) and Ctrl+K's colour commands (named commands, not a picker).
- **Undo:** each change in the panel is one step of the history of the page shown.
- **Text styles** are applied to the texts of shapes, notes and free texts, not to a frame's title,
  and not to arrows' labels. The menu reads "None" when the text has no style of the page.

**Limits:**

- A brick just drawn and pressed before its first bake reaches the page, then moved only after, does
  not follow the pointer: it changes key in between (`selection.ts`' `moveFrom`). It is so on every
  page, with or without these settings, and was left as it is.
- Text colours do not follow the background: a free text in Ink on a dark page is dark until its
  colour is changed.
- No MCP tool sets these yet: `set_page_style` is `mcp-visual-settings.md`'s (wave 3), on the
  `PATCH /v1/pages/:id` built here. Until then a person sets them.

**Bench:** level with `dev` on the same PC, see the plan's As built (`figma-like-pocs.md`, Wave 2).

**Joined at the merge:** a text style goes through the Text section's font edits (`typography.md`), so
a box that follows its text is sized in the style's own font and line height.
