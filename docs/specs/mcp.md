# Agents: a local MCP server, so an agent documents in applied

## Status

Built (2026-12-12), approved with the recommended answers to the open questions. Its note and
database tools (`write_note`, `edit_note`, the database's) are removed by `whiteboard-1-0.md`.

## Depends on

- `tauri-rust-sqlite.md`: the desktop app, which starts the Rust server on 127.0.0.1 and a free
  port, answering its window alone (a token per launch).
- `notebook.md`, `page-tree.md`: sections and pages; `notes.md`: a note's Markdown and its save by
  revision; `ribbon-unified.md`: a note's ink, saved with its text.
- `container-layout.md`, `auto-layout.md`, `quick-connect.md`: frames that place what they hold
  (Column, Row, Grid, Tree, Layers, Radial), written in both languages (`applied-contracts`'
  `layout.rs` and `graph.rs`); `rich-text.md` and the server's lettering, which size a brick to its
  text.
- `live-layer.md`: every open page polls the board's description every 2 s, so a change made
  through the server is seen without a reload.

## Objective

applied is meant to suffice on its own: no import or export of other tools' formats. The way in for
everything an AI can write is an **agent working inside applied**: Claude Code, Claude Desktop or
any MCP client reads the project's notebook and writes in it, as a person would, through a local
**MCP server** (Model Context Protocol).

The aim is a **powerful and practical documentation tool**. An agent that has just read a codebase,
a meeting's transcript or a spec writes the notes, draws the diagrams laid out by applied's own
modes, links the pages, and keeps them up to date later; the person opens applied and finds the
work there, live, in their notebook, editable by hand like the rest.

The study of the market (`docs/research/reports/Comparatif concurrents applied.md`) found an MCP
server in at least 17 of 25 tools in 2026; none of them pairs it with a layout that holds a large
diagram, in a local notebook with no account.

## Use cases

1. **Document a codebase.** In Claude Code, a developer says "document this service in applied".
   The agent reads the notebook's outline, makes a section "Billing service" with a note
   "Overview" (Markdown: purpose, modules, how to run) and a whiteboard "Architecture" where it
   draws the modules as a Layers diagram, each box linked to the note that describes it.
2. **Keep it up to date.** A week later: "update the billing docs, we split the invoicer". The agent
   searches, reads the note and the diagram, edits two paragraphs (the ink drawn on them stays on
   its lines) and adds a box and two arrows to the diagram: the Layers frame places them again.
3. **Meeting notes.** In Claude Desktop, after a call: "put the decisions in applied, with the org
   chart of the new team". A note with the decisions and tasks, a Tree diagram of the team.
4. **Ask the notebook.** "What did we decide about the export?" The agent searches the project and
   answers from the notes, citing the pages; it changes nothing.
5. **A person watches.** applied is open on the whiteboard while the agent draws: the boxes appear
   within two seconds, arranged; the person moves one by hand, the agent's next change keeps it
   (a graph frame places it back, a free one leaves it).
6. **A person keeps control.** Agents are off until the person turns them on, in read-only or
   read-and-write mode, and can be turned off again at once. Every agent change can be undone.

## Key functionality

### Connecting

1. **Off by default.** File gets an **Agents** group: a switch "Let agents in" with **Read only**
   and **Read and write**, kept per computer (not per project), and **Copy setup**, which copies
   the JSON to paste in an MCP client's configuration, with a one-line explanation and a link to
   this page's user-facing help. While agents are in, the title bar shows a small "Agents" mark;
   pressed, it opens File › Agents.
2. **Two ways in, one server.** The project's server answers MCP over **Streamable HTTP** at
   `/mcp`, with a bearer token (the MCP clients that take an URL). The installed `applied.exe`
   also answers **stdio** with `applied.exe mcp`: it finds the running app's address and token in
   `%APPDATA%\applied\agents.json` and relays each message to `/mcp` (the clients that start a
   command, Claude Desktop among them). Copy setup gives the stdio form, which survives a restart
   of the app (its port changes at each launch).
3. **The open project.** Agents work on the project open in applied. With applied closed, every
   call answers "applied is not open: open it and turn agents on" and names the menu
   under the project's name. Opening another
   project moves the agents to it; a tool's answer names the project it worked on.

### What an agent can do (the tools)

4. **Read** (both modes):
   - `outline`: the project's name, its sections and pages (id, title, kind, parent, depth), in the
     lists' order.
   - `search`: words → the pages whose title, note lines or brick texts hold them, as the app's
     search finds them (accents and case ignored), with the line or the brick.
   - `read_note`: a note's Markdown, its revision, and how many strokes of ink it holds.
   - `read_whiteboard`: a whiteboard's content as structured data: each brick (id, kind, text,
     box, colour, fill, the frame holding it, a frame's layout and its children) and each arrow
     (id, ends, label, route), the frames nested. A large page is read by pages of 500 objects, or
     within a box, or a frame alone; the answer says how many objects the page holds.
5. **Write** (Read and write mode):
   - `create_section`, `create_page` (a note or a whiteboard, in a section or under a page),
     `rename_page`, `move_page` (another section, parent or place). No tool deletes a page or a
     section.
   - `write_note`: a note's whole Markdown, from the revision read; refused with the text as it is
     now when the person (or another agent) saved since. `edit_note`: replaces one exact passage
     (found once) by another, the way agents edit files, without the whole text. Page links are
     written `[title](page:<id>)`. A note's ink follows its lines through both (its anchors mapped
     through the change, as in the editor).
   - `draw_diagram`: on a whiteboard, a new diagram from **nodes** (key, text, shape among
     rectangle, rounded, ellipse, diamond, pill, note; colour; an optional page it links to) and
     **edges** (from, to, label, a dashed or plain line, heads), in a **layout** (Tree, Layers,
     Radial, Column, Row, Grid, or none with positions given), a direction, and a **place** (a
     point, or "after the page's content", the default). applied sizes each box to its text,
     wraps the diagram in a frame of that layout with an optional title, and places it with its
     own rules; the answer gives the ids made for each key.
   - `edit_whiteboard`: changes to what is there: add, change or delete bricks and arrows, by id,
     with the same fields `read_whiteboard` gives, a brick added into a frame by naming it. A frame
     with a layout places its children again after the change, as when a person edits it.
   - `place_page_card`: a page's card on a whiteboard (as dropping it from the lists does).
6. **Limits.** A call changes at most 2 000 objects and writes at most 2 MiB of text; a larger
   job takes several calls. Locked bricks are not changed or deleted; the answer lists them.

### Seeing it and undoing it

7. **Live.** A whiteboard open in applied shows an agent's change within two seconds (the poll that
   already brings other windows' changes). A note open and untouched since its last save takes an
   agent's new text at once, by a poll of its revision every 2 s while it is shown; a note being
   typed in keeps the existing conflict bar ("changed in another window").
8. **Undo.** Each write call is one step in an **agent journal** kept in the project: File ›
   Agents lists the last steps (the time, the tool, the page, a one-line summary) and **Undo the
   last agent change** puts back what that call changed, provided nothing changed it since
   (otherwise it says what is in the way). A person's own Ctrl+Z stays theirs: it does not undo an
   agent's step.
9. **Guidance for agents.** The server's instructions (sent at connection) explain applied in a
   page: a notebook of sections and pages, notes in Markdown with page links, whiteboards of
   bricks and arrows, frames that lay out, and the good practices (read the outline first, one
   diagram per idea, link the boxes to their notes, prefer `edit_note` and `edit_whiteboard` to
   rewriting).

## Technical requirements and design

### Server (`crates/applied-server`)

- **`src/mcp.rs`** (new): the MCP server, JSON-RPC 2.0 on the protocol's current revision
  (initialize, tools/list, tools/call, ping; no resources or prompts in this step), each tool a
  function over what the HTTP API already does (`notebook.rs`, `notes.rs`, `changes.rs`, search).
  Its schemas are written by hand (JSON Schema in the tool list), so no new dependency is needed
  for the protocol; checked by the MCP Inspector during development.
- **The route** `POST /mcp` (and `GET`/`DELETE` answered as the transport requires), outside
  `/v1`, with its own bearer token: not the window's token, and refused unless agents are in.
  Read-only refuses the write tools with a message that says how to allow them.
- **Diagrams on the server.** `draw_diagram` and `edit_whiteboard` build their changes with the
  same pieces the gallery uses (`diagrams.rs`): `lettering`'s text layout for the sizes,
  `applied_contracts::layout` and `graph` for the frames' places, then apply them through the
  change path the front uses (`changes.rs`), so the chunks, baking and poll are unchanged. A frame
  with a layout is placed again on the server after an agent's change (the front does it after a
  person's).
- **Notes.** `write_note` and `edit_note` use `write_note` (`notes.rs`) with its revision check;
  the ink's anchors are mapped on the server through the text change (a common prefix and suffix,
  then the edited span), the rule `notes/ink.ts` follows in the editor, written once more in Rust.
- **The journal**: a table `agent_step (id, at, tool, page, summary, undo JSON)`, a migration; the
  undo JSON holds the inverse changes (bricks and arrows as they were, a note's text and ink as
  they were). Kept for the last 200 steps.
- **`agents.json`**: written by the desktop app when agents are turned on (address, token,
  project, mode), removed when turned off or at exit; readable by the user alone (the folder's
  own rights). The token is new at each launch.

### Desktop (`apps/desktop`)

- `applied.exe mcp`: the stdio relay (reads a line of JSON-RPC, POSTs it, writes the answer), a
  few dozen lines, in the same binary so Copy setup can name its own path.
- The switch's state in `%APPDATA%\applied\settings.json`.

### Front (`apps/web`)

- File › Agents: the switch, the mode, Copy setup, the journal and its undo (`ui/ribbon` and a
  small panel).
- The title bar's mark; the note page's revision poll (`ui/note-page.tsx`).

### Performance

- Nothing on the board's hot paths changes: an agent's change is an ordinary batch. A
  `read_whiteboard` of 500 objects answers in under 50 ms on the 1 000 000-brick bench board; a
  `draw_diagram` of 200 nodes in under 300 ms.

## Acceptance criteria

1. **Given** agents off, **then** `/mcp` answers 403 and `applied.exe mcp` answers every call with
   how to turn them on.
2. **Given** agents in (Read and write) and Claude Code set up with Copy setup, **when** it is asked
   to document a small project, **then** a section, a note and a whiteboard appear, the diagram
   laid out, without touching applied.
3. **Given** a whiteboard open in applied, **when** an agent draws a 20-node Layers diagram, **then**
   it appears within 2 s, arranged, each box fitting its text.
4. **Given** a note with ink on line 10, **when** an agent inserts three lines above it with
   `edit_note`, **then** the stroke is on the same line of text after the save.
5. **Given** a note being typed in, **when** an agent writes it, **then** the person sees the
   conflict bar, and nothing typed is lost.
6. **Given** Read only, **then** the write tools are refused and the read tools work.
7. **Given** an agent's `draw_diagram`, **when** the person presses Undo the last agent change,
   **then** the diagram is gone; Ctrl+Z on the board does not remove it.
8. **Given** applied closed, **then** every call answers "applied is not open".

## Out of scope

- Importing or exporting other tools' formats (Mermaid, draw.io, OneNote, images): agents come in
  through the tools above instead.
- An AI inside applied (a chat panel, a model, an API key): the agent is the person's own.
- Access from another computer; any cloud relay.
- Pictures (`view_page` as an image): the server's raster paints texts as bars, so it would not let
  an agent check its work; the structured `read_whiteboard` does. To reconsider later.
- Deleting pages or sections; ink drawn by an agent; MCP resources and prompts.

## Open questions

1. **Off by default, two modes** (1): recommended, as Muse/Allume does. Or on in read-only by
   default?
2. **applied closed** (3): an error (recommended for this step), or `applied.exe mcp` opens the
   last project without a window?
3. **The agent journal and its undo** (8): recommended, since agents write in the person's
   documents; it is the largest part of this step after the tools. Or rely on the conflict bar and
   the page's own history?
4. **The tool list** (4, 5): enough for documentation? Candidates left out: tags or tasks across
   notes, moving bricks between pages.

## Validation

- Server: `tests/mcp.rs` drives `/mcp` with JSON-RPC: initialize, the tool list, each tool's
  answers and refusals (off, read only, stale revision, locked bricks, limits), `draw_diagram`'s
  boxes checked against the contracts' layout fixtures, the ink's anchors after `edit_note`, the
  journal's undo.
- Unit: the stdio relay; the anchors' mapping, shared fixtures with `notes/ink.ts`.
- E2E: an agent's diagram seen in an open page within 2 s; a note open and untouched takes the
  agent's text; File › Agents' switch and Copy setup.
- By hand: Claude Code and Claude Desktop connected to the installed app, use cases 1 to 4.

## As built

- **Where it lives.** `crates/applied-server/src/agents/`: `mcp.rs` (the protocol, the tools'
  schemas, the dispatch), `routes.rs` (`/mcp`, `/v1/agents`, `/v1/agents/undo`), `tools.rs`
  (outline, search, sections and pages), `notes.rs`, `board.rs` (reading and editing whiteboards,
  page cards), `diagram.rs`, `layout.rs` (frames laid out again on the server), `journal.rs`,
  `relay.rs` (`applied.exe mcp`). The window's token does not apply to `/mcp`, which checks the
  Host, the Origin and its own bearer token. Without the token, `/mcp` answers 401 before saying
  whether agents are off (403), so it tells nothing to whoever does not hold the token.
- **Layout on the server.** An agent's write lays out again, in the same transaction, the frames
  it touched, with the front's own rules (`layouts.ts`): contents wholly within the frame, strokes,
  locked bricks and bricks in a smaller frame left out, read order, graph links sorted by the
  arrow's key. Checked in the app: the front lays the frame out the same way when a person then
  moves a child.
- **The journal.** Each write is a step holding inverse changes in the page's format. Undoing
  checks the change log: a brick or arrow the step touched and changed since by anyone but a later
  agent step already undone refuses the undo. An undone step keeps the change numbers its undo
  wrote (`undo_from`, `undo_to`), so undoing the step before it works. Notes are written back at
  their recorded revision, their ink mapped as `notes/ink.ts` maps it.
- **Nested writes.** The notebook's and the notes' own writes now open a savepoint when they run
  inside a transaction (`db::nested`), so an agent's step is one transaction.
- **Front.** File › Agents is one button opening a panel (mode, Copy setup, Claude Code's command,
  the journal, Undo the last agent change); the title bar's "Agents" mark opens it. A shown note
  reads its revision every 2 s and takes a newer text when nothing typed here waits.
- **Left out:** a node linked to a page (bricks hold no page links; a page card is the link).
  `draw_diagram`'s and `edit_whiteboard`'s arrows take `label` as well as `text`, since agents
  name it so.
- **The trial** (the release app on a copy of the gallery, driven through `applied.exe mcp`):
  pills, hexagons and parallelograms are now fitted wider by their ends, whose text otherwise
  overflowed; the instructions say not to repeat the page's title as the note's first heading.
  A diagram in a column, row or grid starts its frame as wide or as tall as its largest node,
  so the nodes, which fill the frame across, keep their size (they were squashed to 8 units).
  File › Agents' panel stands over a note's page too. Found but left for their own fixes: a
  pill whose radius is exactly half its height is sometimes drawn narrower than its brick (the
  look's outline, `shrunk`, for people's pills as well), and a whiteboard with no card on any
  board has no thumbnail, so its card in a note is empty.
  A label on the middle arrow of a fan-out can sit where the other arrows split (the front places
  labels the same way); left for the label placement's own work.
- **The trial with Claude** (Claude Code headless on the release app, an empty project, only
  `mcp__applied` allowed, asked to document a web request's journey in a section, a note, a
  diagram and a link): done in 20 turns, about 65 s. It read the outline, searched, made the
  section and both pages, drew the diagram, read it back, edited it, wrote the note with a
  link and a card, then fixed two sentences with `edit_note` at the right revision. The window
  showed each change as it came, and the journal listed every step. It dropped its first
  `layers` diagram after reading it back: an edge that skips a layer runs straight through the
  boxes between (the layout keeps no room for it, in the front as on the server), so it placed
  the nodes itself. `draw_diagram`'s description said so until the layout's own fix
  (`docs/specs/layers-long-edges.md`) gave such an edge a lane between the boxes; the warning is
  gone.
- **Arrows' paths** (found by a second trial, after the three fixes): asked whether any arrow
  crossed a box, Claude could only guess from the boxes' places, since `read_whiteboard` gave an
  arrow's ends and not its line, and it guessed wrong. Each arrow now carries `path`: for a
  straight arrow or an elbow with stored bends (a Layers lane, a route shaped by hand), the line
  applied draws, its joins to the ends squared off along their sides as the page routes them, with
  `crosses`, the bricks read that it passes through (by their boxes, 2 units in; its own two
  bricks, frames and strokes left out). A computed elbow or a curve is `"auto"`: the page routes it
  around the bricks in its way and the server does not hold that line. Asked again, Claude checked
  the two lanes from their points and said what it could not check for the others.
- **Desktop.** The mode is kept in `%APPDATA%\applied\settings.json` (`agents`), and
  `agents.json` is written while the app is open, in every mode (so the relay says "agents are
  off" rather than "applied is not open", found in the trial), and removed at exit. In development (no desktop
  app) the mode starts off at each start of the server, and Copy setup gives the HTTP form.
