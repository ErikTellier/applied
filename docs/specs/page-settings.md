# Page settings: background, grid, snap, colours and text styles

- **Status:** Approved (2026-12-14), with the proposed answers to the open questions.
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
