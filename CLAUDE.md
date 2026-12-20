# applied

A whiteboard that must stay fluid with a million objects ("bricks"). The engine comes first;
editing, then collaboration, are built on it. Strategy: push the engine as far as wanted, then
refactor.

## Layout

- `crates/applied-server`: the board's server in Rust (axum, tokio, rusqlite), one SQLite file
  per board: the store, the change log, the baking of chunks and of the preview (`src/`), the
  HTTP API at `/v1` and, given a folder, the built front (`site.rs`). Migrations are in
  `migrations/` and run at startup. Its binary runs `serve` and `seed`. It is the pnpm package
  `@applied/server`, so turbo builds, lints (`cargo fmt`, `clippy -D warnings`) and tests it.
- `crates/applied-contracts`: the server's side of the binary formats and the changes' checks.
- `apps/web`: React + Vite front. The engine is `src/board/` (PixiJS v8, WebGL 2). Its logic is
  kept apart from PixiJS so it can be unit tested without a GPU. UI components are in `src/ui/`.
- `packages/contracts`: the front's side of the binary formats and codecs. The front reads its
  sources directly, so it needs no build. The formats are written once per language; the shared
  fixtures (`packages/contracts/fixtures/`) are checked by both test suites.
- `apps/e2e`: Playwright end-to-end tests (`tests/`) and the benchmark (`bench/`).
- `apps/desktop`: the desktop app, Tauri 2 (`src-tauri/`), which starts the Rust server on
  127.0.0.1 and opens one window on it. The user's board is `%APPDATA%ppliedoard.sqlite`.
- `docs/specs/`: one spec per feature. `docs/bench/<date>.md`: the benchmark's results.
- `.github/workflows/release.yml`: the only workflow, run by a tag `v*`: it builds, signs and
  publishes the desktop app's release, which installed apps update themselves from
  (`docs/specs/releases.md`). `.githooks/pre-push`: the checks run on this PC before a push.

## Commands

All commands run from the root. `pnpm dev`, the tests and the bench run `pnpm bootstrap` first,
which creates `.env` from `.env.example` if it is missing. Nothing else needs starting: no
database server, no Docker. The development board is `boards/dev.db`.

| Need                                            | Command                                              | Time                |
| ----------------------------------------------- | ---------------------------------------------------- | ------------------- |
| Run the app                                     | `pnpm dev` (front http://localhost:4311, API :4310)  | ~15 s               |
| Verdict after each edit, in one line            | `pnpm quick` (the sides of the last edit or commit)  | ~5 s front          |
| Gate before a commit                            | `pnpm check` (prettier, typecheck, lint, unit tests) | ~15 s, <1 s cached  |
| Everything before a commit                      | `pnpm check:full` (check + e2e)                      | ~75 s               |
| E2E, all                                        | `pnpm test:e2e`                                      | ~70 s               |
| E2E, only specs touched by uncommitted changes  | `pnpm test:e2e:changed`                              | less                |
| E2E, one file                                   | `pnpm test:e2e -- tests/board-text.spec.ts`          |                     |
| Fill the dev board (bricks, arrows and lines)   | `pnpm seed --count 100000 [--arrows n] [--seed 2]`   |                     |
| Replace the dev board with the gallery          | `pnpm seed --kind diagrams`                          |                     |
| Benchmark (Edge, headed, window visible)        | `pnpm bench`                                         | ~25 min             |
| Benchmark, shorter plays                        | `pnpm bench:quick`                                   | ~2 min              |
| Benchmark before a merge: a scenario a hot path | `pnpm bench:merge`                                   | ~1 min 30           |
| Benchmark, some scenarios                       | `pnpm bench -- -g selection`                         |                     |
| Keep the last bench run as the baseline         | `pnpm bench:baseline`                                | <1 s                |
| Format                                          | `pnpm format`                                        |                     |
| Known flaws of the dependencies (npm and Rust)  | `pnpm audit:deps` (also run before each push)        | ~5 s                |
| Desktop app's installer (NSIS)                  | `pnpm desktop:build`                                 | ~2 min              |
| Release a version (on `main`, when asked)       | `pnpm release <patch\|minor\|major> [--dry-run]`     | <1 min + ~15 min CI |

- `pnpm dev` runs the server through `scripts/dev-server.mjs`: built again at each change to the
  Rust code, a migration or a Cargo file (a failed build leaves the last one running), and the
  dev board seeded again with the gallery when it shows the gallery and the gallery's
  code changed (`applied-server gallery`, `src/gallery.rs`). The page reloads on the new board, so
  the gallery shown is always the latest; edits made on it last until its code changes.
- The server's integration tests are `cargo test` (`crates/applied-server/tests/`), each on a
  temporary SQLite file: `pnpm check` runs them. They are one program, `tests/main.rs`, where each
  file is a module (a new file is declared there); one file's tests: `cargo test -p
applied-server site::`.
- The e2e suite runs on `E2E_WORKERS` workers (default 6). Each worker has its own stand: the
  Rust server (`crates/applied-server`) on port `E2E_FIRST_PORT` + i (4340 by default; a worktree
  running its suite at the same time sets another range in its `.env`), serving the built front and the API,
  on its SQLite file `apps/e2e/boards/e2e-<i>.db`. A file's tests run in turn on their worker's
  board. Specs import `E2E` from `servers.ts`, which is the current worker's stand. Turbo builds
  the server and the front first.
- The benchmark uses its own stands (ports 4325–4338, SQLite files in `apps/e2e/boards/`),
  seeded once and kept between runs. Its desktop scenario drives `target/release/applied.exe`
  (built by `pnpm desktop:build`) over WebView2's debugging port 4339, and is skipped when the app
  is not built. The bench opens an Edge window (and the app's) that must stay visible, because a
  hidden page gets fewer animation frames. The windows open on another screen than the main one when there is one
  (`BENCH_WINDOW=x,y` picks the place) and never take the keyboard, so the PC can be used meanwhile, a game
  included; the figures are those of the main screen's rate. Tell the user before running it.
- `pnpm bench:merge` plays the scenarios tagged `@merge` (2 s each) and measures a failed one once more. It is
  held to the same baseline with wider margins (times twice + 50 ms, frames + 11.5 ms), as the PC is busy with other
  apps; it prints its figures and keeps none. A scenario for a new hot path takes the tag in place of one like it,
  so that the run stays under two minutes. The screen must be on: a sleeping display draws no frame.
- **Bench guard:** every scenario is held to the spec's absolute thresholds and to
  `docs/bench/baseline.json`, the figures this machine last reached. A figure worse than its
  baseline by more than its kind's tolerance fails the bench (`apps/e2e/bench/baseline.ts`:
  times +25 % + 25 ms, frame intervals +1.5 ms, dropped share +0.5 pt + 2 frames, bytes +5 %,
  heap +25 %). The baseline is only compared on the machine that measured it. Once a change's
  figures are accepted (better, or worse on purpose), run `pnpm bench:baseline` and commit the
  baseline with the change. The run prints the figures that are clearly better.
- The front's stats overlay: add `?stats` to the URL (frame time, bricks on screen, and so on).

## Verifying a change

1. After each edit, run `pnpm quick`: it runs only the sides of the uncommitted changes, or of the last
   commit when there are none (front: types, oxlint, related tests; server: fmt, clippy, tests), prints one line when it passes and the first
   failures (file and line) when not, and says what it did not run. `pnpm quick --since dev`
   verifies the whole branch. A hook also runs oxlint on each file written and shows
   its errors. Before a commit, `pnpm check`.
2. For an engine, UI or API change, look at it in the running app. The project skill `run`
   (`.claude/skills/run/SKILL.md`) says how to start it, drive it and read its stats.
3. Before committing, run `pnpm check:full`. For a change on a hot path (rendering, selection,
   loading, saving), also run `pnpm bench:merge`, and the scenarios of what changed with
   `pnpm bench:quick -- -g`. The whole `pnpm bench` takes 25 minutes: only before a release, or when asked. Bench
   figures are a 16.7 ms median frame and under about 1 % dropped frames at 1 000 000 bricks.

## Claude Code setup

`.claude/settings.json` allows the project's commands without prompts (pnpm scripts, prettier,
playwright, turbo, docker compose up/ps/logs, read-only git). Its PostToolUse hook formats every
file written with Prettier (`scripts/claude-format.mjs`), so formatting never fails `pnpm check`.
The conversation on the main checkout delegates building (the `conduct` skill) to builders in
warm worktrees (`pnpm stands`); its PreToolUse guard (`scripts/claude-guard.mjs`, mode in
`.claude/guard.json`) keeps code out of the main checkout and refuses what cannot be undone.

## Conventions

- **Language:** code, comments, specs, commits and the UI's texts are in English ("Untitled
  board", "Retry").
- **Specs first:** a feature starts as `docs/specs/<name>.md`, with Status, Depends on,
  Objective, Use cases, Key functionality, Technical requirements and design, Acceptance
  criteria, Out of scope, Open questions and Validation. It is approved by the user before it is
  built. An "As built" section records the differences once it is done.
- **Comments:** every file opens with a comment saying what it is and why. Exported functions
  carry a block with `Args:`, `Returns:` and `Purpose:` (see existing files). Comments say why,
  in full sentences.
- **Performance is a feature:** no per-frame allocation on hot paths, data in typed arrays
  (columns) rather than objects, and nothing uploaded to the GPU when nothing changed. Measure
  before and after with the bench, and record the figures in the commit message.
- **Branches:** `main` holds only what is released, `dev` gathers the work, and work happens on
  `feature/<name>` or `fix/<name>` branches from `dev`, merged back into `dev` once the user
  agrees. Never commit or push to `main` directly: `dev` is merged into `main` to release, then
  `pnpm release`, only when the user asks. A push runs the checks first (`.githooks/pre-push`,
  set by `pnpm bootstrap`): `pnpm check` for a branch, `pnpm check:full` for `dev` and `main`;
  GitHub runs none, to keep its free minutes. Never skip the hook (`--no-verify`).
- **Commits:** a title `Feature: what it does, in words` (for example "Copy, cut and paste:
  bricks through the system clipboard"), a list of what was built and why, the figures measured,
  then `Spec: docs/specs/<name>.md`.

## Known issues

- The bench counts a frame as dropped past a fixed 33 ms (`DROPPED_MS`). That is 2 frames at
  60 Hz but 6 at 180 Hz, the display's rate when the baseline was taken. On a fast display,
  "dropped" is more lenient than the spec meant.
- `board-history.spec.ts` (~48 s) sets the e2e suite's duration. Splitting it would shorten the
  run.
