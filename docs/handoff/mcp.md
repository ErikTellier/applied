# Handoff: MCP agents (branch `feature/mcp`)

Notes for picking the work up in another session. They say where the branch stands, what is left
to do on it, and the two bugs the trial found that belong on their own branches. Delete this file
once the branch is merged and the two tasks are done.

## Where it stands (2026-12-12)

- `feature/mcp`, cut from `dev` at `4c06da4` (v0.2.1), two commits:
  - `caf33ad`: the feature. It adds `/mcp` on the project's server, 13 tools, the agent journal
    and its undo, the stdio relay `applied.exe mcp`, File › Agents, the title bar's mark, and
    the 2 s poll of a shown note.
  - `a99a892`: fixes from a trial on the release app (see below).
- The spec is `docs/specs/mcp.md`. It is approved and built, and its "As built" section lists
  what differs from the plan and what the trial found.
- Checks: `pnpm check:full` was green on `caf33ad` (125 e2e). On `a99a892`, `pnpm check` and
  `tests/board-agents.spec.ts` are green. The full e2e suite was not run again after the fixes.
- The bench was not run. The save path only moved into `changes::apply_changes`, without
  changing what it does.
- Not merged into `dev`: merging waits for the user's go-ahead.

## Where the code is

- Server: `crates/applied-server/src/agents/`.
  - `mcp.rs`: the protocol, the tools' schemas and the agents' instructions.
  - `routes.rs`: `/mcp`, `/v1/agents` and `/v1/agents/undo`.
  - `board.rs`, `diagram.rs`, `layout.rs`: whiteboards and diagrams, with frames laid out again
    on the server using the front's rules.
  - `notes.rs`, `tools.rs`: notes, the outline, search, sections and pages.
  - `journal.rs`: the journal and its undo. `relay.rs`: the stdio relay.
  - Migration `20270105000000_agent_journal.sql`.
  - `db::nested` lets the notebook's and notes' writes run inside an agent's transaction.
- Desktop: `apps/desktop/src-tauri/src/main.rs`.
  - `applied.exe mcp` is handled before Tauri starts.
  - The mode is kept in `%APPDATA%\applied\settings.json` (`agents`).
  - `agents.json` is written while the app is open, in every mode, and removed at exit.
- Front:
  - `apps/web/src/api/agents.ts` and `apps/web/src/ui/agents-panel.tsx`.
  - File › Agents in `ui/ribbon/commands.ts`, the mark in `ui/title-bar.tsx`, the note's poll in
    `ui/note-page.tsx`.
- Tests: `crates/applied-server/tests/mcp.rs`, the unit tests in `relay.rs` and `notes.rs`, and
  `apps/e2e/tests/board-agents.spec.ts`.

## What is left on this branch

Update of 2026-12-12, evening: items 1 and 2 are done. The trial with Claude went through (spec,
As built), `draw_diagram`'s description now warns about `layers` and edges that skip a layer, and
`pnpm check:full` is green (125 e2e). Only the merge into `dev` waits for the user. The layers
layout's long edges are a third fix for their own branch (`fix/layers-long-edges`): give an edge
that skips layers room between the boxes, in `packages/contracts/src/board.graph.ts` and
`crates/applied-contracts/src/graph.rs` alike.

1. **A trial with a real agent.** The first trial used a scripted stdio client, because Claude Code's
   login had expired on this PC. To try it with Claude:
   - Build the app with `pnpm desktop:build`.
   - Open `target/release/applied.exe` on a test project, passing the file as the argument.
     Without `APPLIED_BOARD`: that variable turns off what the app remembers.
   - Choose File › Agents › Read and write.
   - Give Claude Code a config file `{"mcpServers":{"applied":{"command":"<path to applied.exe>","args":["mcp"]}}}`
     and run `claude -p "<task>" --mcp-config <file> --strict-mcp-config --allowedTools "mcp__applied"`.
   - Ask it to document something: a section, a note, a diagram, and a link from the note to
     the diagram.
   - Watch how it uses the tools and what the window shows. Fix the tools' descriptions and the
     instructions (`mcp::INSTRUCTIONS`) where it goes wrong.
   - The trial touches `%APPDATA%\applied\recent.json` and `settings.json`: back them up first
     and put them back after.
2. **`pnpm check:full`**, then merge into `dev` once the user agrees (CLAUDE.md, Branches).
3. **Known, left as is:**
   - When arrows fan out from one box, the label of the middle arrow sits where the arrows split.
     The front places labels the same way.
   - In a row diagram, an elbow arrow between two neighbouring boxes makes a small loop upward.

## Task 1: pills drawn narrower than their brick (branch `fix/pill-outline` from `dev`)

A rectangle with the pill look (`CORNERS_PILL`) is sometimes drawn narrower than its brick. Its
outline starts about 70 units in from its left edge, while its text stays centred on the whole
brick. This also affects pills that people make.

To reproduce on the dev board (`pnpm dev`, http://localhost:4311):

- Put three pills on one page: 120×56, 200×56 and 260×72.
- The 200×56 one is drawn wrong; the other two are right.
- It is wrong in the baked chunks and after a reload too.

Likely cause:

- In `outline` (`packages/contracts/src/board.look.ts`, and its Rust twin
  `crates/applied-contracts/src/look.rs`), a pill's radius is `min(wide, h) / 2`. That is exactly
  the inradius.
- The polygon from `shrunk` therefore collapses to a segment of no height.
- Clipping it leaves duplicate points that depend on rounding, and
  `region.slice(0, vertices.length)` can keep the wrong ones.
- Confirm this before fixing.

Done means:

- Both languages give the same outline for any pill size.
- A shared fixture in `packages/contracts/fixtures/` covers the size that failed, and both test
  suites check it.
- `pnpm check:full` is green.
- `pnpm bench:quick` has run, since this is the rendering path. Tell the user first: it opens an
  Edge window that must stay visible.
- A commit in CLAUDE.md's format.

## Task 2: thumbnails of whiteboards shown only in notes (branch `fix/note-card-thumbs` from `dev`)

In a note, a whiteboard's card (`![title](page:<id>)`) shows a thumbnail through
`engine.pageThumb(region)` (`apps/web/src/board/board-engine.ts`). The problem:

- That thumbnail comes from `renderer.description.portals`.
- The server bakes thumbnails only for the insides a portal brick points at
  (`crates/applied-server/src/thumbs.rs`: `SELECT ... FROM brick WHERE inside > 0`).
- So a whiteboard page that has no card on any board has no thumbnail, and its card in a note
  stays empty.
- This affects pages people make from the lists as well as pages agents make.

What to do:

- Write a short spec in `docs/specs/` first, and have the user approve it before building.
  Choose between baking a thumbnail for every whiteboard page's region and baking one only for
  regions a note's card shows.
- Have the description carry those thumbnails, and the note's card use them.

Done means:

- A whiteboard with no portal shows its picture in a note's card.
- A server test and an e2e test cover it (`apps/e2e/tests/board-notes.spec.ts`).
- `pnpm check:full` is green.
- `pnpm bench:quick` has run, since the bake is a hot path. Tell the user first.

## Also uncommitted on this PC

`docs/research/` holds the competitive study: 25 sheets and a report, in French. It was never
committed. Ask the user whether it belongs in the repository.
