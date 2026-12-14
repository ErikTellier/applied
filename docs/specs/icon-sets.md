# Icon sets: icons, tech logos and cloud services, inserted from the inspector

- **Status:** Approved (Erik Tellier, 2026-12-14: "ok pour les icônes, écris la spec et code
  directement"; the design: the canvas's page "3 · Insert").
- **Depends on:** `icon-library.md` (the icon brick, the atlas, the library), `whiteboard-shell.md`
  (the inspector panel, the dock's Insert).

## Objective

Insert › Icon opens the library inside the inspector, not as a panel of its own, and the library
holds three sets: **Icons** (Lucide's line icons, as today), **Logos** (technologies' marks) and
**Cloud** (the services of AWS, Azure, Google Cloud and Kubernetes), so an architecture diagram is
drawn with the marks people expect, without leaving the app.

## Use cases

1. **An icon:** + › Icon (or I): the inspector shows Insert, the Icons tab, the search focused;
   typing "data" shows database, server…; a click places one at the view's centre.
2. **A logo:** the Logos tab, the chip Databases, PostgreSQL clicked: its mark in its brand colour.
3. **A cloud service:** the Cloud tab, AWS, Compute › Lambda dragged onto the board.
4. **Back:** ← (or Esc) brings the inspector back to the selection; placing an icon selects it and
   the inspector stays on Insert, so several are placed in a row.
5. **Replace:** an icon selected, a click on another icon of any set replaces it, as today.

## Key functionality

1. **The library in the inspector** (canvas: `InsIcons`): the inspector panel switches to Insert:
   header (← back, "Insert", the tab's count, × close), the tabs Icons · Logos · Cloud, the search
   field (focused), the tab's category chips, "Recent" (the last placed, all sets), then the grid,
   six a row, under its category's title. The arrows and Enter pick with the keyboard; a drag drops
   where released. The inspector opens if hidden, and closes again on ← if it was hidden. The old
   docked panel is removed.
2. **Logos** (canvas: `InsLogos`): Simple Icons (CC0, pinned), one filled mark each with its brand
   colour, four a row with their title under. Chips: Languages, Frameworks, Databases, DevOps,
   Tools, Services, from a map of the common ones kept in the repo; every logo is in All and in
   search (by title and slug).
3. **Cloud** (canvas: `InsCloud`): the provider chips (AWS, Azure, Google Cloud, Kubernetes), its
   services under the provider's own categories, four a row with their name. Each provider's
   official architecture icons, in full colour. Until a provider's pack is in the repo, its chip
   says so ("Not installed") and the tab shows that empty state.
4. **Colour:** a logo or a cloud icon placed is in its own colours; choosing a colour in the bar or
   the inspector paints it in that one colour, and choosing Ink back gives its own colours again.
   Lucide's icons are unchanged (Ink, tinted).

## Technical requirements and design

- **Names:** the brick's text stays the icon's name: Lucide's as today, `logo-<slug>` for a logo,
  `aws-<service>`, `azure-<service>`, `gcp-<service>`, `k8s-<resource>` for cloud; all fit the
  icon name's form (`is_icon_name`), so the formats, the server and the history do not change.
- **Data:** `packages/icons` makes, from pinned sources, `icons.json` (Lucide, unchanged),
  `logos.json` (`{version, licence, categories, icons:[{n, title, hex, d, c}]}`) and, per provider
  whose pack is in `packages/icons/cloud/<provider>/`, `cloud-<provider>.json` (`{version,
licence, categories, icons:[{n, title, c, svg}]}`, the SVG cleaned: no script, no external
  reference). Each is a lazy chunk, loaded on the first icon of its set drawn or its tab opened.
- **`icon-set.ts`:** `loadIconSet(set: 'icons' | 'logos' | 'cloud-aws' | …)` and `iconByName(name)`
  find the set from the name's prefix; `searchIcons` searches one set's icons.
- **Drawing:** the atlas keeps its three sizes; a cell is drawn by the worker as today for Lucide
  (strokes, white), filled in its brand colour for a logo (Path2D fill), and from the SVG for a
  cloud icon (an image decoded on the main thread, then drawn into the cell). An instance carries
  whether it is tinted (Lucide, or a colour other than Ink) or drawn in its cell's own colours.
- **Server:** the previews draw an icon as a light square of its colour, as today; a logo or a
  cloud icon in Ink as a light square of grey.
- **Performance:** no change to a board without logos or cloud icons; the sets load only when used;
  `first-js` must not grow by more than a few kB (the library's UI moves, it is not added).

## Acceptance criteria

1. - › Icon and I open Insert in the inspector, the search focused; ← and Esc go back.
2. A logo and an icon placed side by side: the logo in its brand colour, the icon in Ink; a colour
   chosen paints the logo in it; Ink gives its brand colour back.
3. Search, chips, Recent, the keyboard, drag and replace work in every tab.
4. `pnpm check:full` passes; the bench's icon scenarios stay within their baseline.

## Out of scope

- Uploading one's own icons or packs; editing an icon's paths.
- The cloud packs themselves until they are fetched with the user's OK (their sources, sizes and
  terms named first).

## Open questions

1. **Terms:** Simple Icons' data is CC0, but each mark stays its owner's trademark; the cloud
   providers publish their icons for architecture diagrams under their own terms. The credits go
   in the tab's foot, as Lucide's does.

## Validation

- Unit tests: the sets' loading and search, the names' prefixes, the cells' kinds.
- E2E: a logo and a Lucide icon placed from the inspector, their pixels; the tabs and Esc.
- Bench: the icon scenarios; `first-js`.

## As built (engine)

- **Data:** `logos.json` holds all 3477 marks of simple-icons 16.40.0 (16.41.0 was under the
  workspace's one-day release age), their paths rounded to 2 decimals (1.49 MB gzipped, its own
  chunk); the chips come from `packages/icons/logo-categories.json` (278 common marks). The cloud
  packs are in the repo as fetched (`packages/icons/cloud/<provider>/<Category>/<slug>.svg` and a
  `meta.json`): AWS 303 icons, Azure 644, Google Cloud 252, Kubernetes 41 (kubectl's short names
  spelled out as titles); an icon in two categories is one icon in both. Every set's licence ends
  with a line saying the marks stay their owners' trademarks.
- **Terms:** Microsoft's terms for the Azure icons ask not to crop, flip, rotate, distort or change
  them; the app does not stop a person turning one, so the Azure tab's credit line says it.
- **Drawing:** a logo's or a cloud icon's cell is never blurred, so it is not thresholded at 512
  (a little softer past 512 pixels on screen). A cloud SVG that cannot be decoded draws as "?".
  The instance keeps 48 bytes: its tint flag is the style's third byte.

## As built (Insert without category chips, 2026-12-14)

- **No chips:** the category chips are gone (Key functionality 1 to 3, use case 2, acceptance
  criterion 3). One chip always had to be on (Suggested, All or a category), so a tab never showed
  everything at once, and a big set's chips (AWS's thirty) took the room of the grid. The person
  chose, among a dropdown and chips that can all be off, sections without chips.
- **Sections:** a tab shows, one under the other, "Recent" (the last placed, all sets), "Suggested
  for diagrams" (Icons only), then every category under its title with its count, and "Other" for
  the icons in no category (most logos: only the 278 common marks have one; a set without
  categories has one section, "All"). An icon in two categories is in both sections. The arrows
  and Enter go through every section, as they went through Recent and the chip's icons.
- **Search:** unchanged, it stays within the tab (or the cloud provider) open, and its results
  are one "Results" section counted against the tab's total.
- **Providers:** the cloud's provider buttons stay: each provider is its own set, loaded on its
  own.
