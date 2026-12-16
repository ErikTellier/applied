# Handoff, 2026-12-16: Figma-like POCs, after wave 2

This note says where the work stands and how to pick it up on another computer, in a new Claude
Code session. Its memory is per computer, so what it knew is written here.

## Where it stands

- **Branch `dev`** holds everything below and is pushed. Nothing is merged into `main`, which is at
  v0.3.0.
- **Wave 1:** the Figma-like inspector and the Storage of every new value.
- **Wave 2, built and merged on 2026-12-15:** `arrow-free-values.md`, `frame-sizing.md`,
  `typography.md`, `shadow-and-image-fill.md`, `page-settings.md`. Each spec has its "As built".
- **Next: wave 3**, the MCP (`docs/specs/mcp-visual-settings.md`), approved, not started.

## The plan and the design

- The plan: `docs/specs/figma-like-pocs.md` (waves, the storage's table, wave 2's figures).
- The design, a Claude Design canvas: **"Inspector, element by element (Figma-like)"**,
  https://claude.ai/artifact/LAnBfPVLjbAAKGcToJTPwW. Ten panels (Box, Arrow, Note, Free text, Frame,
  Picture, Icon, Pencil stroke, Several elements, Page), a note under each, and two notes on top
  (the rules of every panel; the MCP's gaps). Its artboards are `project/<Name>.dc.html`.

## Decisions the user made (not in the code)

- **The aim (2026-12-14):** applied stays a whiteboard. Pushed far enough, an **agent makes visual
  POCs on it through the MCP**; a person checks and touches up in the inspector. So every visual
  setting is specified for the MCP and the inspector.
- **Specs first:** a feature's spec is shown and approved before it is built, even after a "go".
- **One step at a time:** nothing is scaffolded ahead of need; the next step is proposed, then
  waits for the user's OK.
- **Design proposals go in a Design canvas** artifact (the app's look: Inter, board `#F8F9FA` with
  dots, accent `#2563EB`), not in text alone.
- **Icons, not words,** for commands and choices (ribbon, inspector); names and keys in tooltips.
- **No import or export** of other tools' formats: agents come in through the local MCP.
- **Merges:** each session works on its own branch from `dev` and merges only on the user's OK.
- **Wave 2's choices (2026-12-15):** no picture in notes nor frames; a picture dropped on an
  unlocked box fills it; a shadow turns with its brick; "252 Hug" keeps the number; a Fixed frame
  grows to hold its children; no colour row for an arrow's label; open heads grow with the width;
  Caveat stays in 400 and 700; the default ink stays dark on a dark page for now.

## Wave 3: how to start it

One session, on `feature/mcp-visual-settings` from `dev`. Read the spec, then the "As built" of the
five specs of wave 2: they say how each value is stored and checked. The code is in
`crates/applied-server/src/agents/` and its tests in `crates/applied-server/tests/mcp.rs`.

## Left to propose (not started)

- A small spec: a text in the default ink stays dark on a dark page.
- The preview's size: 40 % heavier since it is seen through (`page-settings.md`).
- `pnpm fixtures` drops the figures of `looks.json`.
- A brick pressed before its first bake may not follow the pointer.

## Known issues

- **The bench's baseline** is from another computer (180 Hz). On that one, the bench will say
  that the bytes transferred at 1 000 000 are past the 5 % tolerance: it is the preview above. Once
  the user accepts it, `pnpm bench:baseline` there.
- **The desktop app's scenario** needs a fresh `pnpm desktop:build`: an app older than the board's
  last migration refuses the board, and the scenario fails with `ECONNREFUSED`.
- **100 000 arrows, and a chunk's bake,** go from a fast to a slow mode on the laptop (Core Ultra 7
  255U), on `dev` before wave 2 as after. The cause is not found. The bake is over the spec's 500 ms
  in both.
- **Preview atlas too large** on the bench's board: "a preview atlas of 4608×4096 px exceeds
  4096" in the server's log.
- **The agents' journal** does not write a brick's own border width or text size when it recreates
  a brick.
- **E2e tests on a busy or slow PC:** set `E2E_WORKERS=2` in `.env`, and run one full suite at a
  time.
- **A fresh worktree** needs `packages/contracts/dist` and `apps/web/dist` built before
  `pnpm check`, or the unit tests and clippy fail; `packages/contracts/dist` is also to build again
  after a merge that changes the contracts (`npx turbo run build --filter=@applied/contracts`). Give
  each worktree its own ports in its `.env` (`E2E_FIRST_PORT` and the API/front ports).

## To resume on another computer

1. `git fetch`, then `git checkout dev && git pull`.
2. `pnpm install`, then `pnpm dev` to look at the app (`pnpm seed --kind diagrams` for the gallery; it
   replaces the development board).
3. In Claude Code: "lis `docs/handoff/2026-12-16-figma-like-pocs.md` et lance la vague 3".
