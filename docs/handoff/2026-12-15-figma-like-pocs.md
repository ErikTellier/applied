# Handoff, 2026-12-15: Figma-like POCs, after wave 1

This note says where the work stands and how to pick it up on another computer, in a new Claude
Code session. Its memory is per computer, so what it knew is written here.

## Where it stands

- **Branch `dev`** holds everything below (last merge `d76ccc9`). `pnpm check` passes on it.
  Nothing is merged into `main`.
- **Done and merged into `dev`:**
  - the eight specs, approved (`92ca97c`);
  - Insert without category pills: every category is a section of the grid (`01fb064`);
  - the fix of an arrow that flickered when drawn to a brick just created (`d5dccea`);
  - **wave 1**: the Figma-like inspector (`0ba2599`, `docs/specs/inspector-figma.md`) and the
    Storage of every new value (`d76ccc9`, `docs/specs/figma-like-pocs.md`).
- **Next: wave 2**, five sessions at once, not started (the user stopped before it).
- **Then wave 3**, the MCP (`docs/specs/mcp-visual-settings.md`).

## The plan and the design

- The plan: `docs/specs/figma-like-pocs.md` (waves, the storage's table, what each spec owns).
- The specs of wave 2: `arrow-free-values.md`, `frame-sizing.md`, `typography.md`,
  `shadow-and-image-fill.md`, `page-settings.md`. Wave 3: `mcp-visual-settings.md`.
- The design, a Claude Design canvas: **"Inspector, element by element (Figma-like)"**,
  https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW. Ten panels (Box, Arrow, Note, Free text, Frame,
  Picture, Icon, Pencil stroke, Several elements, Page), a note under each, and two notes on top
  (the rules of every panel; the MCP's gaps). Its artboards are `project/<Name>.dc.html`.

## Decisions the user made (not in the code)

- **The aim (2026-12-14):** applied stays a whiteboard. Pushed far enough, an **agent makes visual
  POCs on it through the MCP**; a person checks and touches up in the inspector. "Les humains ne se
  feront jamais chier pour ça, mais l'IA pour en jouer grâce au MCP." So every visual setting is
  specified for the MCP and the inspector.
- **Specs first:** a feature's spec is shown and approved before it is built, even after a "go".
- **Design proposals go in a Design canvas** artifact (the app's look: Inter, board `#F8F9FA` with
  dots, accent `#2563EB`), not in text alone.
- **Icons, not words,** for commands and choices (ribbon, inspector); names and keys in tooltips.
- **No import or export** of other tools' formats: agents come in through the local MCP.
- **Merges:** each session works on its own branch from `dev` and merges only on the user's OK.
- Answers of the open questions, approved with the specs: families Inter, Source Serif 4,
  JetBrains Mono, Caveat; text styles copy their values (no link); X / Y are the page's; one
  padding for all sides.

## Wave 2: how to launch it

Start five sessions, each in its own worktree from `dev`, one spec each:

| Session       | Spec                       | Owns                                                                                                                                                       |
| ------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arrows        | `arrow-free-values.md`     | arrows' renderer, labels, hit test; `ui/inspector/arrow.tsx`; thumbs/raster arrows                                                                         |
| frame-sizing  | `frame-sizing.md`          | `layout.rs` / `board.layout.ts` placement, graph modes, fixtures; `board/layouts.ts`; `ui/inspector/frame.tsx` and the child's W / H menu                  |
| typography    | `typography.md`            | `text-faces.ts`, `brick-font.ts` (atlas pages), `html-texts.ts`, `text-layout.ts`, `text-editor.ts`, fonts; `lettering.rs`, server fonts; the Text section |
| shadow-image  | `shadow-and-image-fill.md` | `board-bricks.ts` shadow, `board-images.ts` outline clip, `levels.ts` reach; `raster.rs`, `thumbs.rs`; the Shadow section and Fill's Picture…              |
| page-settings | `page-settings.md`         | migration on `page`, `notebook.rs`, `board-grid.ts`, renderer background, `snap.ts`, colour picker; `ui/inspector/page.tsx`                                |

Each brief should say: build the spec on `feature/<name>` from `dev`; don't touch the other
sessions' files (above) nor the storage, which is done; run `pnpm check` then `pnpm check:full`;
for a hot path (shadow, typography, arrows, layouts) run `pnpm bench:quick` with the relevant `-g`,
**telling the user first** (it opens a visible Edge window and uses ports 4330-4336: one bench at
a time); add an "As built" section; commit in the project's format; don't merge, report and wait.

`text-layout.ts` is shared by typography (line height) and frame sizing (hug of a text through
`fitBox`): frame sizing only calls it, typography owns it. `ui/inspector/sections.tsx` is shared by
typography (Text), shadow-image (Shadow, Fill) and frame sizing (the child's W / H menu): each edits
its own section only, and the second to merge resolves.

## What the Storage left for wave 2 (from its "As built")

- **Dotted** is its own field `dotted` (stored as `dashed` = 2); `dashed` stays a boolean. The
  inspector must send `dotted` with `dashed`, or the page shows the old style until a reload. Until
  wave 2 draws dots, a dotted line is drawn dashed.
- **An arrow's stroke width is `lineWidth`** (`width` already holds Thin or Thick). Its label size
  takes 8 to 128.
- **Free gap and padding:** bit 31 of a frame's layout, 0 to 255 units each.
- **The GPU instance is 32 bytes,** the shadow in bytes 28-31; no shader reads it yet.
- The inspector snaps a typed gap, padding, stroke width or label size to the nearest preset until
  wave 2's free values: remove that snapping in each spec's session.
- The inspector's icon tile shows a generic icon, and an arrow's label has no colour row yet.

## Known issues found on the way

- **Flaky tests under load** (several sessions running tests at once): e2e `board-live`,
  `board-shell`, `board-ellipse`; unit `arrow-routing.spec.ts`. Each passes alone.
- **Live bake of a chunk** is over the spec's 500 ms (baseline 697 ms, last run 722 ms), on `dev`
  before this work.
- **Preview atlas too large** on the bench's board: "a preview atlas of 4608×4096 px exceeds
  4096" in the server's log.
- **The agents' journal** does not write a brick's own border width or text size when it recreates
  a brick (before this work).
- **A fresh worktree** needs `packages/contracts/dist` and `apps/web/dist` built before
  `pnpm check`, or the unit tests and clippy fail; give each worktree its own ports in its `.env`
  (`E2E_FIRST_PORT` and the API/front ports) so parallel sessions don't clash.
- `docs/research/` is untracked in the first computer's checkout, not committed.

## To resume on another computer

1. `git fetch` then `git checkout dev && git pull` (once `dev` is pushed from the first computer).
2. `pnpm install`, then `pnpm dev` to look at the app (`pnpm seed --kind diagrams` for the gallery).
3. In Claude Code: "lis `docs/handoff/2026-12-15-figma-like-pocs.md` et lance la vague 2".
