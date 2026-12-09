# Desktop app: Tauri, a Rust back end and SQLite

**Status:** built, deliveries (a), (b) and (c) (2026-12-09)

**Depends on:** every built spec. The HTTP contract they describe (brick.md, live-layer.md,
engine-optimisation.md, interface-shell.md, arrows.md, arrow-shaping.md) is kept as it is.

## Objective

Make applied a Windows desktop app: a Tauri window showing the board, its data in one SQLite file
on the user's machine, and the back end rewritten in Rust in place of NestJS on PostgreSQL. The
front, its engine and its figures stay as they are: the same pages, the same binary formats, the
same bench thresholds.

Collaboration stays the step after editing. It will need a shared server; this spec keeps that
door open by putting the whole back end in a Rust crate that can run inside the app or alone.

## Use cases

- The user opens applied from the Start menu, without Docker, Node or a browser; the board they
  left is there, saved as they go.
- The developer runs `pnpm dev`, `pnpm check:full` and `pnpm bench` as today, without Docker.
- Later, the same Rust server runs on a machine several people reach (out of scope here).

## Key functionality

1. **One Rust server, two ways to run it.** A crate `applied-server` holds the API, the store, the
   change log and the bakers. It runs:
   - in the Tauri app, started on `127.0.0.1` on a free port, the window opened at that address;
   - as a binary of its own (`applied-server --db <file> --port <n> [--static <dir>]`), for
     `pnpm dev`, the e2e stands and the bench stands.
2. **The same HTTP contract.** The six routes answer the same bodies, statuses and headers as the
   NestJS API does today (`GET /v1/board`, `POST /v1/board/:version/changes`, `PUT /v1/board/title`,
   the chunks, the arrows snapshot, the preview PNG), ETags and `Cache-Control: immutable`
   included. The front's API client does not change.
3. **The server serves the front too.** In the app and in the e2e stands, it serves the built front
   (`apps/web/dist`) at `/` and the API at `/v1`: one origin, as `vite preview` and its proxy give
   today. In `pnpm dev`, Vite keeps serving the front with hot reload and proxies `/v1` to the Rust
   server.
4. **The data in SQLite.** One file per board store: in the app, in the user's application data
   folder (`%APPDATA%\applied\board.sqlite`); for the stands, one file per stand in place of one
   database. The same tables and columns as today; the schema migrations (plain SQL files) run at
   the start, as they do now.
5. **The bakers off the request path.** The chunks and the preview are baked in background tasks
   on the same delays as today (1 s after a batch, at most every 2 s, the preview at most every
   10 s); painting and encoding the preview on a thread of its own, as the worker thread does now.
6. **Seeding** stays a command: `pnpm seed --count 100000 [--seed 2]` runs the server binary's
   `seed` subcommand, the same boards for the same seed.
7. **The desktop shell.** A Tauri 2 app (`apps/desktop`): one window, the title from the board's
   title, its size and place kept between launches. The server stops with the window. No Tauri
   command (IPC) is needed: everything goes through HTTP.

## Technical requirements and design

### Layout

- `crates/applied-contracts`: the server's side of `packages/contracts`: the chunk and arrows
  encoders, the changes' and title's parsing and checks, the constants (`BOARD_EXTENT`,
  `MAX_BENDS`, the palette, the format versions).
- `crates/applied-server`: axum (HTTP), tokio, rusqlite (SQLite, bundled), the `png` crate, the
  store, the change log, the bakers, the seed, the migrations.
- `apps/desktop`: the Tauri 2 shell, depending on `applied-server` as a library.
- `packages/contracts` stays for the front (its decoders and the clipboard). The formats are
  written twice, once per language: shared fixtures (`packages/contracts/fixtures/`, a JSON input
  and the bytes expected) are checked by both test suites, so neither side drifts.

### PostgreSQL features, mapped

| Today (PostgreSQL)                                      | SQLite                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------- |
| `COPY public.brick ... FROM STDIN` (seed)               | one prepared `INSERT` in one transaction, batched             |
| `COPY (...) TO STDOUT` (reading the columns for a bake) | one `SELECT` read into typed columns                          |
| `real[]` (the arrows' bends)                            | a `BLOB` of little-endian f32 pairs, its length checked       |
| `generate_series`, `unnest`                             | a loop in Rust, or a recursive CTE                            |
| `FOR UPDATE`, `pg_advisory_xact_lock`                   | one writer: a write lock in the process and `BEGIN IMMEDIATE` |
| serializable transactions and their retries             | not needed; the known "could not serialize access" goes away  |
| `ON CONFLICT`, `RETURNING`                              | kept (SQLite has both)                                        |
| several API processes on one database                   | one server process per file (the file is locked by it)        |

SQLite runs in WAL mode, `synchronous = NORMAL`: the bakers read while a batch is written.

### Tests

- The API's unit and integration tests (vitest, a PostgreSQL database each) become `cargo test`,
  each on a temporary SQLite file. They keep their cases, ported one for one.
- The e2e suite keeps its specs. A stand becomes a server binary on its port with its SQLite file,
  serving the built front: no `vite preview`, no database to create. Playwright drives Chromium
  as today.
- The bench keeps its scenarios and thresholds, and drives Edge as today. Its stands are SQLite
  files kept between runs. One more check opens the Tauri app itself (WebView2, driven over CDP)
  and plays the 1 000 000-brick full view, to show the window does what Edge does.
- `pnpm check` adds `cargo fmt --check`, `cargo clippy -D warnings` and `cargo test` (cached by
  turbo like the rest).

### Deliveries

Each delivery ends with `pnpm check:full` and the bench passing against the baseline.

- **(a) The Rust server, at parity.** `applied-server` and `applied-contracts` answer the e2e
  suite and the bench in place of NestJS; the integration tests ported. NestJS stays in the tree until (c),
  both servers passing the same suite.
- **(b) The desktop app.** `apps/desktop`, the packaged installer (`pnpm desktop:build`, an MSI or
  NSIS installer), the window's state kept, the bench's check of the window.
- **(c) The clean-up.** `apps/api`, Docker Compose, `pg` and the bootstrap's PostgreSQL step
  removed; CLAUDE.md and the `run` skill updated.

## Acceptance criteria

1. The e2e suite passes against the Rust server, every spec unchanged but its stand setup.
2. The bench passes against its baseline, re-measured once on the Rust server and kept with
   `pnpm bench:baseline` only when the user accepts the figures. Every scenario stays within the
   spec thresholds (16.7 ms median frame, under about 1 % dropped at 1 000 000 bricks).
3. Seeding 1 000 000 bricks takes no longer than today.
4. The shared format fixtures pass in both languages.
5. The installed app opens the board without Docker, Node or a browser; a brick drawn, the app
   closed and opened again, the brick is there.
6. `pnpm check:full` needs no Docker.

## Out of scope

- macOS and Linux: their webviews (WebKit) draw WebGL more slowly; to be measured before any
  promise.
- Collaboration and a shared server; several boards per file; accounts.
- Moving the existing PostgreSQL boards into SQLite: the dev and test boards are seeded again.
- Auto-update of the installed app, code signing.
- Rewriting the front or the engine.

## Open questions

Answered by the user on 2026-12-09:

1. **One file, one board**, as now: a board is a file the user can copy.
2. **`127.0.0.1` and a token:** the app's server listens on a free local port and requires a random
   token in a header (`x-applied-token`), given to the window only; the standalone server, for
   development and the stands, runs without one.
3. **NestJS, PostgreSQL and Docker are removed after (b)**, once the app is installed and used.

## Validation

Approved by the user on 2026-12-09, delivery (a) to be built first.

## As built

### Delivery (a): the Rust server (2026-12-09)

- **Crates.** `crates/applied-contracts` (the codecs, the changes' and title's checks, the numbers
  as JavaScript wrote them: `js_round`, float32 values printed shortest) and
  `crates/applied-server` (db, store, changes, arrows, bake, raster, palette, png, rebake, baker,
  seed, http, and the `applied-server serve | seed` binary). It is a pnpm package
  (`@applied/server`), so turbo builds, lints (`cargo fmt --check`, `clippy -D warnings`) and tests
  it with the rest.
- **Parity, measured.** For the same count and seed, the seed's chunks, its arrows' snapshot and
  its preview's palette and pixels are identical to the NestJS seed's, at 20 000 and 300 000
  bricks (the k-means palette included). Only the gzip and zlib streams differ (another deflate),
  not what they hold. The PNG is written by hand (flate2) rather than with the `png` crate, so its
  layout matches the TypeScript one.
- **The bake no longer conflicts with the batches.** A bake reads in a snapshot (a read
  transaction, which a batch does not block), computes off any lock, then writes its result in one
  short write transaction, after checking that the version and the last bake are those it read.
  The chunk and preview bakes run in turn in one task. This removes the "could not serialize
  access" error of the known issues.
- **Fixtures.** `packages/contracts/fixtures/` (chunks, arrows, changes, titles), written from the
  TypeScript contracts by `pnpm --filter @applied/contracts fixtures`, are checked by
  `test/fixtures.spec.ts` and by `crates/applied-contracts/tests/fixtures.rs`.
- **Integration tests.** The API's integration tests are ported to
  `crates/applied-server/tests/` (controller, store, arrows, schema: 58 tests), on a temporary
  SQLite file each. PostgreSQL-only checks (advisory locks, constraint names, `pg_indexes`) are
  adapted or left out. The baker runs for real in them.
- **E2E and bench on Rust only.** Unlike Deliveries (a), which kept both servers under the same
  suite, the stands moved wholly to the Rust server (`apps/e2e/servers.ts`: one board file per
  stand in `apps/e2e/boards/`, seeded by the binary). The tests' SQL now uses SQLite's dialect,
  read through `node:sqlite`. `pg` and the database-creation script left the e2e package. NestJS
  stays in the tree, untested end to end, until (c).
- **`pnpm dev` and `pnpm seed`** run the Rust server on `boards/dev.db` (the port from `API_PORT`
  or the nearest `.env`). The NestJS watcher became `pnpm --filter @applied/api dev:nest`. The
  PostgreSQL dev board is left as it was, not moved.
- **Left for (b):** the token header and serving the front's files, which only the app needs.
- **Known differences from Express:** an empty path segment (`/chunks//0/0`) answers 400 rather
  than 404, and a trailing slash does not match.
- **Figures.** A seed of 1 000 000 bricks and 100 000 arrows takes 8.0 s, against 17.2 s for
  the NestJS seed on PostgreSQL. All 55 e2e tests pass first time. The bench passes all 14 scenarios
  within its baseline, several clearly better: opening 1 000 000 bricks cold 271 ms (was 389),
  warm 219 ms (was 286), 10 000 cold 70 ms (was 100), the live bake's preview 298 ms (was 698)
  and its swap 1 688 ms (was 2 159), a paste of 1 000 bricks 8.7 ms (was 11.0).

### Delivery (b): the desktop app (2026-12-09)

- **The server serves the front** (`crates/applied-server/src/site.rs`). `site::start` opens the
  board, binds `127.0.0.1` on the port given (0: a free one) and serves the API at `/v1` and,
  given a folder, the built front everywhere else: `/assets/` immutable (a missing asset is a
  404, not the page), any other path `index.html` without cache, for the front's own routes.
  `applied-server serve --static <dir>` does the same without a token.
- **The token is a cookie, not a header.** Open question 2 said a header (`x-applied-token`). The
  front's API client was not to change, and a page cannot set a header on its own loads (the
  `index.html`, its scripts, the worker, the preview image). So the window first opens
  `/open?token=<token>`, which sets an `HttpOnly`, `SameSite=Strict` cookie and redirects to `/`.
  Every later request needs that cookie or the header; any other answers 403. The Host must also
  be `127.0.0.1:<port>`, so a page elsewhere cannot reach the server by a DNS name pointed at
  127.0.0.1. The token is 32 random bytes, new at each launch, and compared in constant time.
- **The app** (`apps/desktop`, the crate `applied-desktop` in the Cargo workspace, the binary
  `applied.exe`). Tauri 2. It starts the server in Tauri's runtime on the board
  `%APPDATA%\applied\board.sqlite` (the folder created when missing), with the front from the
  installer's resources (`web/`), or from `apps/web/dist` for a build run in place. It creates the
  one window in code on the token's address, with no Tauri command open to it (its capability
  grants nothing). The window's title follows the page's (`on_document_title_changed`), which is
  the board's title. Closing the window stops the server gracefully. `tauri-plugin-window-state`
  keeps the window's size and place. `tauri-plugin-single-instance` makes a second launch bring
  the first window forward, so a board file has only one server. The icon is the title card's
  logo, white on dark (`apps/desktop/icon.svg`, its sizes written by
  `pnpm --filter @applied/desktop icons`).
- **`APPLIED_BOARD`** names another board file, for the bench. The app then neither keeps its
  window's state nor checks for a single instance, so it never touches what the user's app keeps.
- **The installer.** `pnpm desktop:build` builds the front, then the app in release, then an NSIS
  installer (`target/release/bundle/nsis/applied_0.1.0_x64-setup.exe`, 3.9 MB), installed for the
  current user without admin rights, in French. The first build downloads NSIS (Tauri does it).
  WebView2 comes with Windows 11. NSIS was chosen over MSI because it needs no admin and no WiX.
- **The stands are one server each.** The e2e and bench stands are the server binary with
  `--static apps/web/dist`, one port each (e2e: 4340 + worker; bench: 4330, 4331, 4332), with no
  `vite preview`.
- **The bench's check of the window.** The scenario "the desktop window, 1 000 000 loaded, full
  view" launches `target/release/applied.exe` on the bench's 1 000 000-brick file, with WebView2's
  debugging port (4339) and a profile of its own (`apps/e2e/boards/desktop-webview`). Playwright
  drives it over CDP and plays the full view as Edge does. It is skipped when the app is not
  built.
- **Verified by hand.** The installer installs silently. The installed app opens an empty board.
  A brick was drawn ("Installée"), then the app closed and opened again, and the brick was there
  (criterion 5). A window moved to (140, 90) at 1100 × 700 opened there again. Renaming the board
  renamed the window. A second launch left one process. Requests without the cookie, or with
  another Host, answered 403.
- **Figures.** All 55 e2e tests pass on single-server stands. The bench passes all 15 scenarios
  within its baseline. The desktop window plays the full view of 1 000 000 bricks at a 5.6 ms
  median frame, p95 5.6 ms, with 0 of 1 799 frames dropped, the same as Edge (5.6 ms). Opening
  1 000 000 bricks cold showed its preview in 104 ms (baseline 138).

### Delivery (c): the clean-up (2026-12-09)

- **Removed:** `apps/api` (NestJS, TypeORM, its unit and integration tests, its migrations),
  `compose.yml`, `packages/typescript-config/nest.json`, the root scripts `infra`, `infra:down`
  and `test:int`, and turbo's `test:int` task and `POSTGRES_*` variables. `pg`, `typeorm` and
  NestJS left the lockfile.
- **Bootstrap** only creates `.env` from `.env.example`, which now holds `API_PORT` and
  `WEB_PORT` alone. `pnpm dev` runs Vite and the Rust server on `boards/dev.db`.
- **CLAUDE.md and the `run` skill** describe the Rust server, the SQLite board files and the
  desktop app. The skill says how to run the app on a board of one's own and drive it over CDP.
  The known issue "could not serialize access" is gone with PostgreSQL.
- **Comments** that pointed at `apps/api` as a live source (the e2e configs, the contracts'
  text-length comments) now point at the Rust server. The Rust files' headers still say which
  NestJS file each was ported from, as history.
- **Left to the user:**
  - the PostgreSQL dev board in its Docker volume, not moved (Out of scope);
  - the Docker permissions in `.claude/settings.json`, now unused;
  - the dev server that was still running NestJS from `apps/api/dist` when the folder was
    removed, which needs a restart of `pnpm dev`.
- **Figures.** `pnpm check:full` passes in 65 s with no Docker and no database server. All 55
  e2e tests pass. The bench passes all 15 scenarios within its baseline.
