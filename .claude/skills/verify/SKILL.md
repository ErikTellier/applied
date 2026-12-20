---
name: verify
description: Check a change by really running the app from the worktree it was made in, on its own ports and its own board - start it, seed a small board, go through the part that changed in the Browser pane, try something that should fail, and show a screenshot or the page's text. Use after an engine, UI or API change, before saying it works, and when asked to verify, check or try a change. The `run` skill has the reference (tools, stats, seeding, desktop app).
---

# Verifying a change in the running app

Several worktrees run at once, so never use the fixed ports of `.claude/launch.json` (4310 and 4311) and never touch the user's board. Everything below is read from the worktree you are in.

## 1. Know your ports and your board

Read `API_PORT` and `WEB_PORT` in the worktree's `.env` (copied by `pnpm bootstrap`; set other
ports there if two worktrees share them). The board is `boards/dev.db` **of this worktree**, a
file of its own. The user's real project is `%APPDATA%\...\board.sqlite` of the desktop app: never
open it. Run the desktop app only with `APPLIED_BOARD=<a file of yours>` (see `run`).

## 2. Seed a board of your own, then start the app

```bash
pnpm seed --count 300 --arrows 30     # first time in a worktree: ~80 s, the server is built
pnpm dev > ../verify-dev.log 2>&1 &   # run in the background (run_in_background)
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$API_PORT/v1/board)" = 200 ] && break; sleep 1; done
```

Seed first: the server then starts in ~10 s. `pnpm seed --kind diagrams` gives the gallery
when the change is about a feature it shows. Do not use `preview_start {name: "dev"}`: it waits on
port 4311. Open the page with `preview_start {url: "http://localhost:<WEB_PORT>/?stats"}`.

## 3. Go through what changed

- **Show the pane.** Call `tabs_select` on the tab and `show_pane {pane: "preview"}`. A page in a
  hidden pane runs as a background page: frames come every second or more, saves stay on
  "Saving...", and keys such as Ctrl+Z seem to do nothing. Every figure taken before that is
  wrong; take them again once the pane is shown.
- Drive it as a person would (`run` lists the keys): click, drag, type, then look at the
  screenshot. Read state from the stats overlay: `[data-stat="history"]` (undo / redo steps),
  `save` ("Saved"), `pending`, `total` (bricks stored), `scale`, `selected`, `tool`, `interval`
  (frame time). Use `javascript_tool` for that text, and `window.__board` only to set up a state.
- Wait for `save` to read "Saved" before judging what was stored; reload the page to check that it
  persisted.
- Read `read_console_messages` with `onlyErrors`: a clean console is part of working.

## 4. Try something that should fail

For each thing the change must refuse or survive, do it and see the refusal: a locked brick moved,
a text past its limit, an undo with nothing to undo (`history` 0 / n), an API call with a wrong
body (`curl -i` to `http://localhost:$API_PORT/v1/...` answers 4xx, not 500), a reload in the
middle of a save. If nothing can fail, say so rather than inventing a case.

## 5. Show it

End with a screenshot (`computer {action: "screenshot"}`) or the stats text read above, and say
what you did and saw, including what you could not check. A blank or grey frame, or "The board
could not be loaded" (the server was not up yet: wait, reload), is a failure to report.

## 6. Stop what you started

Stop `pnpm dev` and its children by the ports 4440/4441 of this worktree (PowerShell:
`Get-NetTCPConnection -LocalPort <port> -State Listen`, then `Stop-Process`), never by a name
that would hit another worktree's server. Leave `boards/dev.db`: it is this worktree's own and is
not committed.

## Known slow or flaky

- First `pnpm seed` in a worktree builds the server: ~80 s. Then `pnpm dev` is up in ~10 s.
- A hidden Browser pane distorts every timing and stops saves (step 3).
- `sed -i` on a file under the running dev server can go unseen by Vite: edit with the Edit tool.
- Below about 10 % zoom a rectangle drag still creates a brick; `run`'s note that it creates
  nothing is out of date.
