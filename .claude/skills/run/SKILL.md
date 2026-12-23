---
name: run
description: Launch the applied whiteboard (the Rust server on SQLite + the Vite front), or its desktop app, and drive it in the Browser pane to see a change working; fill the board with up to a million bricks, read the stats overlay, edit bricks through the page's own API. Use when asked to run, start, show or screenshot the app, or to check a change in the real app.
---

# Running applied

## Start it

1. Open the Browser pane with `preview_start` and `{name: "dev"}` (`.claude/launch.json`). It runs
   `pnpm dev`: the `.env` is created if it is missing, then Vite serves the front
   (http://localhost:4311, hot reload) and proxies `/v1` to the Rust server (:4310), which runs
   on the development board `boards/dev.db`. No database server or Docker is needed.
2. The front is ready a few seconds before the server (cargo builds it first, about a minute
   the first time). A first page that says **"The board could not be loaded"** usually means
   the server was not up yet. Wait for it, then reload:

   ```bash
   for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4310/v1/board)" = 200 ] && break; sleep 1; done
   ```

   If it still fails, read `preview_logs` with the search `server:dev`.

## The desktop app

`pnpm desktop:build` builds the installer (`target/release/bundle/nsis/`) and
`target/release/applied.exe`. The app keeps the user's board in `%APPDATA%ppliedoard.sqlite`:
never run it on that board for a test. Run it on a board of your own instead, with
`APPLIED_BOARD=<file>` (it then keeps no window state and runs beside the user's app), and drive
its window with Playwright's `chromium.connectOverCDP` after setting
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` and
`WEBVIEW2_USER_DATA_FOLDER=<a folder of your own>`. The bench's `openDesktop`
(`apps/e2e/bench/board.bench.ts`) does exactly this.

## Drive it

- **Tools:** each tool bar button shows its letter. `r` is Rectangle, `t` is Text (a click places
  a free text and opens its editor) and `v` is Selection. A tool creates nothing below the bricks'
  level (the preview tiles, under about 1.6 % of zoom): zoom in first (Ctrl+0 is 100 %).
- **Vite and `sed -i`:** on Windows, Vite's watcher can miss a file that `sed -i` rewrote, and keep
  serving the old module. Edit with the Edit tool, or write the file again, before judging a change
  in the running app.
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
  says "The board is empty".

## Fill the board

`pnpm seed --count <n> [--arrows <m>] [--seed <s>]` replaces **the development board** with n
generated bricks (up to 1 000 000), a fifth of them ellipses, a tenth diamonds and a tenth notes, about a fifth in a colour other than Ink, and m arrows between neighbours (n / 10
when not given), a quarter of them lines and a tenth with a label. The same n and s always give the same board. This erases what is on the dev
board, including anything the user drew, so ask first unless the user asked for it. Reload the
page afterwards.

`pnpm seed --kind diagrams` replaces it instead with the gallery (`docs/specs/gallery.md`,
`crates/applied-server/src/gallery.rs`, a JSON file a page in `src/gallery/`): "Applied, the tour",
with a Welcome page, a presentation to play (Ctrl+Alt+P), a whole project (a drone) and sixteen check
sheets, each sample with what to try and what should be seen. It is the board to look at a feature
on. A feature adds its sample to its sheet: `tests/gallery.rs` fails when a shape, an arrow head, an
effect, a layout, a font or anything of Play is on none. Same
warning: it erases the dev board. Once the dev board is the gallery, `pnpm dev` keeps it current: each change
to the Rust code rebuilds the server, and a change to the gallery's code seeds it again (edits
made on the gallery are lost then); the page reloads by itself.

## Don't

- Don't use the e2e or bench board files (`apps/e2e/boards/`) for manual runs. The tests own
  them.
- Don't leave test bricks on the user's dev board. Delete what you drew, or say that you left
  it.
