# Handoff, 2026-12-17: variables, prefabs and playable screens, built in parallel

This note says where the work on `docs/specs/variables-and-prefabs.md` stands and how to pick it up
on another computer, in a new Claude Code session. Claude's memory is kept per computer, so what
the sessions learned is written here.

## Where it stands

- **The spec** was approved on 2026-12-17, with the recommended answer to each open question. It
  was built in seven lanes at once: the gestures here, and six side sessions, each on its own
  branch.
- **Branch `dev`** holds all seven steps, merged through `feature/variables-and-prefabs`. Nothing
  is merged into `main`, which is at v0.3.0.
- **Checks:**
  - `pnpm check` passes on the merged branch: 11 tasks of 11, 1 232 web unit tests, and every
    server test.
  - No lane ran the full e2e suite green: six suites ran at once, so the PC sat at 100 % CPU and
    tests timed out. Each lane's own e2e spec passed alone, except the prefabs' spec, which never
    ran (see below).
  - The bench has not been run on any of the new scenarios.
- **What each lane built.** Each lane's commit says what it built and why:

| Step                   | Items        | Merged from                  |
| ---------------------- | ------------ | ---------------------------- |
| 1. Gestures            | 1–6          | `feature/vp-gestures`        |
| 2. Variables           | 9–17         | `claude/vp-variables-d1cd62` |
| 3–4. Prefabs, variants | 22–31, 48–49 | `claude/vp-prefabs-a17de3`   |
| 5. Play                | 32–39        | `claude/vp-play-dfa4ea`      |
| 6. Versions            | 40–42        | `claude/vp-versions-9a9d32`  |
| 7. Remarks             | 43–47, 50    | `feature/vp-remarks`         |
| Tools                  | 7–8          | `claude/vp-tools-dd7ad9`     |

- **Gestures:** the outer object first, in and out by the keyboard, Alt copies and measures.
- **Variables:** colours, numbers and text styles, and the Dark mode.
- **Prefabs, variants:** prefabs and their variants, with the agents' tools.
- **Play:** links between screens, screens played, frames that scroll.
- **Versions:** save a version, open it read only, go back to it.
- **Remarks:** remarks on elements, with the agents' tools.
- **Tools:** copy and paste a look, the pipette, fields that count, rulers and guides.

## Left to do, in this order

1. **Done: the full e2e suite** passes on `dev` (its pre-push `check:full`), after three fixes
   made at integration:
   - `startBoard` read the prefabs before they were made, so the board threw at its start. The page
     then says "It needs WebGL 2", which the prefabs' lane took for the browser (3a8e013).
   - Play's link handle sat on the east side's resize handle and took its presses: it is now 52 px
     out, past the quick connection's handle (`LINK_HANDLE_GAP_PX` in `board-play.ts`).
   - `board-prefabs.spec.ts` ran for the first time and needed three corrections: its copies are
     placed left of the Insert panel, Escape is pressed twice (once to end the placing, once to
     close Insert), and the page is reloaded before a copy made there is selected by its id.
   - **Not fixed:** a brick created on a page is known to it by its reference until a reload, so
     `selectOnly('#id')` finds nothing there. Tests reload first; an agent's tool or a feature that
     selects by id on the page that made the brick would meet it.
2. **The joins between lanes**, which no lane could do alone:
   - Links on prefabs (item 36), and the "change a variant" action of Play.
   - The pipette taking a variable: the hook is `takePicked(pick, apply)` in
     `apps/web/src/ui/pipette.ts`.
   - Play hides the remarks' marks (`RemarkLayer` in `board-page.tsx`).
   - Copies made by Alt+drag carry their remarks and give prefab copies.
   - A click on a prefab's copy takes the copy, now that the outer object comes first.
3. **The gallery** (acceptance criterion 5), in `crates/applied-server/src/diagrams.rs`:
   - Northbound uses variables and prefabs, and has a Dark page.
   - Its phones play from the first screen to the last.
4. **The spec's "As built"**, from the differences listed below.
5. **The bench:**
   - Run `pnpm bench -- -g variables-and-prefabs`, which covers the lanes' new scenarios: variables,
     prefabs, scrolling, version saved while panning.
   - It opens a visible Edge window: tell the user first.
   - Then run `pnpm bench:baseline` once the user accepts the figures.

## Differences from the spec (for "As built")

- **Gestures:**
  - Ctrl, not Alt, frees a move from snapping and the grid, since Alt now copies.
  - Tab goes from sibling to sibling only inside a frame.
- **Variables:**
  - Dark applies to the page on screen only: the server's preview tiles, thumbnails and the other
    pages' cards keep the light values.
  - An effect's colour does not take `"$Name"` from agents.
  - The agents' undo does not restore links.
  - Text style variables have no letter spacing.
  - The migration moves bricks onto the variable's own colour row.
  - "Make it a variable" names it `Colour`.
  - A deleted page's variables are kept for undo, so a new page of the same title is refused the
    names until they are deleted.
- **Prefabs:**
  - The changed fields are listed with dots in the Prefab section, not marked on each field.
  - Undoing an original's deletion does not link its copies back.
  - Undoing "Make a prefab" leaves the frame it drew.
  - Arrows inside an original are not copied.
  - `make_prefab` is not in the agents' journal.
- **Play:** see the hand-over note `vp-play-step5.md` in the lanes' shared notes folder. That
  folder is on the PC that built them, so the play lane's commit message is the record elsewhere.
- **Versions:**
  - A version is served on the same port, under `/v1/versions/{id}/view/…`, and its page is
    `/?version=<id>`.
  - A person can delete a version.
  - There is no "copy this page" command: copy a whole page by Ctrl+A then Ctrl+C.
  - Going back copies every table generically.
- **Remarks:**
  - Marks are HTML over the canvas, updated only while the page has remarks.
  - Shift+M shows or hides them.
  - Remark changes are not steps in the agents' journal.
  - Remarks of deleted objects are kept hidden and never cleaned up.
  - A paste copies remarks only within the same window.
- **Tools:**
  - In a counting field, an ASCII `-8` counts down from each object's value; the displayed `−`
    types a negative number.
  - In the opacity field, `50 %` means 50 % opacity.
  - Guides are hidden, and nothing snaps to them, while the rulers are off.
  - Guides snap moves and resizes only.
  - Each guide change is its own undo step.

## Known issues

- **Tests that read the contracts' build:** `packages/contracts/dist` is not versioned. After a
  merge that changes the contracts, build it again (`pnpm --filter @applied/contracts build`), or
  the web unit tests read stale code: two Play tests failed that way. Why those tests read `dist`
  rather than the sources is not found.
- **Parallel lanes:** six e2e suites at once saturate this PC. Next time, run only one lane's e2e
  suite at a time.
- **The desktop app** must be built again (`pnpm desktop:build`): five new migrations, and an older
  app refuses the board.

## To resume on another computer

1. `git fetch`, then `git checkout dev && git pull`.
2. `pnpm install`, `pnpm --filter @applied/contracts build`, then `pnpm check`.
3. In Claude Code: "lis `docs/handoff/2026-12-17-variables-and-prefabs.md` et reprends à
   l'étape 1 de « Left to do »".
