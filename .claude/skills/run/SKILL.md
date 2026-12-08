---
name: run
description: Launch the applied whiteboard (API + front on PostgreSQL) and drive it in the Browser pane to see a change working; fill the board with up to a million bricks, read the stats overlay, edit bricks through the page's own API. Use when asked to run, start, show or screenshot the app, or to check a change in the real app.
---

# Running applied

## Start it

1. Open the Browser pane with `preview_start` and `{name: "dev"}` (`.claude/launch.json`). It runs
   `pnpm dev`, which runs `pnpm bootstrap` first: the `.env` is created if it is missing and
   PostgreSQL is started through Docker if it does not answer. If bootstrap says Docker is not
   running, ask the user to start Docker Desktop. Do not work around it.
2. The front (http://localhost:4311) is ready a few seconds before the API (:4310, Nest
   compiles first). A first page that says **"Le tableau n'a pas pu être chargé"** usually means
   the API was not up yet. Wait for it, then reload:

   ```bash
   for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4310/v1/board)" = 200 ] && break; sleep 1; done
   ```

   If it still fails, read `preview_logs` with the search `api:dev`.

## Drive it

- **Tools:** each tool bar button shows its letter. `r` is Rectangle and `v` is Selection.
  Drawing is `r` then a drag. A double click on a brick edits its text, and Escape closes it.
  Delete removes the selection. Ctrl+Z and Ctrl+Y undo and redo.
- **View:** the middle button, or Space with the left button, drags the view. The wheel
  scrolls. Ctrl with the wheel zooms toward the pointer.
- **Stats:** open http://localhost:4311/?stats. The overlay shows frame time, bricks on screen,
  loading and saving. Read its figures as `[data-stat="<name>"]` elements, for example
  `scale` (its `data-scale` attribute), `texts`, `htmlTexts`, `gpu` and `center` (its `data-x`
  and `data-y` attributes).
- **Page API (only with `?stats`):** `window.__board` is the editor (`fieldsOf(key)`,
  `apply(changes)`, …, see `apps/web/src/board/board-editor.ts`) and `window.__selection` is
  the selection. Use them through `javascript_tool` to set up a state quickly, but check what a
  person would see with clicks and a screenshot.
- Look at the screenshot. A blank or grey frame means the app did not start. The empty board
  says "Le tableau est vide".

## Fill the board

`pnpm seed --count <n> [--seed <s>]` replaces **the development board** with n generated bricks
(up to 1 000 000). The same n and s always give the same board. This erases what is on the dev
board, including anything the user drew, so ask first unless the user asked for it. Reload the
page afterwards.

## Don't

- Don't use the e2e or bench databases (`applied_e2e_*`, `applied_bench_*`) for manual runs.
  The tests own them.
- Don't leave test bricks on the user's dev board. Delete what you drew, or say that you left
  it.
