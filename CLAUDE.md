# applied

A whiteboard that must stay fluid with a million objects ("bricks"). The engine comes first;
editing, then collaboration, are built on it. Strategy: push the engine as far as wanted, then
refactor.

## Layout

- `apps/api`: NestJS API on PostgreSQL (TypeORM, raw SQL). The board domain is `src/board/`:
  the store, the change log, the baking of chunks and of the preview. Migrations are in
  `migrations/` and run at startup.
- `apps/web`: React + Vite front. The engine is `src/board/` (PixiJS v8, WebGL 2). Its logic is
  kept apart from PixiJS so it can be unit tested without a GPU. UI components are in `src/ui/`.
- `packages/contracts`: binary formats and codecs shared by the API and the front. The front
  reads its sources directly, so it needs no build.
- `apps/e2e`: Playwright end-to-end tests (`tests/`) and the benchmark (`bench/`).
- `crates/applied-server`: the board's server in Rust on SQLite (the API at parity with NestJS),
  which serves the e2e and bench stands. `crates/applied-contracts`: its side of the formats.
- `apps/desktop`: the desktop app, Tauri 2, carrying the Rust server and the built front.
- `docs/specs/`: one spec per feature. `docs/bench/<date>.md`: the benchmark's results.

## Commands

All commands run from the root. Every command that needs the database runs `pnpm bootstrap`
first. Bootstrap creates `.env` from `.env.example` if it is missing, then starts PostgreSQL
with Docker Compose unless it already answers. It is idempotent and takes about 0.5 s when all
is up.

| Need                                           | Command                                              | Time               |
| ---------------------------------------------- | ---------------------------------------------------- | ------------------ |
| Run the app                                    | `pnpm dev` (front http://localhost:4311, API :4310)  | ~15 s              |
| Fast feedback after a change                   | `pnpm check` (prettier, typecheck, lint, unit tests) | ~15 s, <1 s cached |
| Everything before a commit                     | `pnpm check:full` (check + integration + e2e)        | ~75 s              |
| Integration tests (API + PostgreSQL)           | `pnpm test:int`                                      | ~30 s              |
| E2E, all                                       | `pnpm test:e2e`                                      | ~70 s              |
| E2E, only specs touched by uncommitted changes | `pnpm test:e2e:changed`                              | less               |
| E2E, one file                                  | `pnpm test:e2e -- tests/board-text.spec.ts`          |                    |
| Fill the dev board                             | `pnpm seed --count 100000 [--seed 2]`                |                    |
| Benchmark (Edge, headed, window visible)       | `pnpm bench`                                         | ~4 min             |
| Benchmark, shorter plays                       | `pnpm bench:quick`                                   | ~2 min             |
| Benchmark, some scenarios                      | `pnpm bench -- -g selection`                         |                    |
| Keep the last bench run as the baseline        | `pnpm bench:baseline`                                | <1 s               |
| Format                                         | `pnpm format`                                        |                    |
| Desktop app's installer (NSIS)                 | `pnpm desktop:build`                                 | ~2 min             |

- Docker Desktop must be running. If it is not, bootstrap says so; ask the user to start it.
- The e2e suite runs on `E2E_WORKERS` workers (default 6). Each worker has its own stand: the
  Rust server (`crates/applied-server`) on port 4340 + i, serving the built front and the API,
  on its SQLite file `apps/e2e/boards/e2e-<i>.db`. A file's tests run in turn on their worker's
  board. Specs import `E2E` from `servers.ts`, which is the current worker's stand. Turbo builds
  the server and the front first.
- The benchmark uses its own stands (ports 4330–4332, SQLite files in `apps/e2e/boards/`),
  seeded once and kept between runs. Its desktop scenario drives `target/release/applied.exe`
  (built by `pnpm desktop:build`) over WebView2's debugging port 4339, and is skipped when the app
  is not built. It opens an Edge window that must
  stay visible, because a hidden page gets fewer animation frames. Tell the user before
  running it.
- **Bench guard:** every scenario is held to the spec's absolute thresholds and to
  `docs/bench/baseline.json`, the figures this machine last reached. A figure worse than its
  baseline by more than its kind's tolerance fails the bench (`apps/e2e/bench/baseline.ts`:
  times +25 % + 25 ms, frame intervals +1.5 ms, dropped share +0.5 pt + 2 frames, bytes +5 %,
  heap +25 %). The baseline is only compared on the machine that measured it. Once a change's
  figures are accepted (better, or worse on purpose), run `pnpm bench:baseline` and commit the
  baseline with the change. The run prints the figures that are clearly better.
- The front's stats overlay: add `?stats` to the URL (frame time, bricks on screen, and so on).

## Verifying a change

1. After each edit, run `pnpm check`.
2. For an engine, UI or API change, look at it in the running app. The project skill `run`
   (`.claude/skills/run/SKILL.md`) says how to start it, drive it and read its stats.
3. Before committing, run `pnpm check:full`. For a change on a hot path (rendering, selection,
   loading, saving), also run `pnpm bench:quick`, or the relevant scenarios with `-g`. Bench
   figures are a 16.7 ms median frame and under about 1 % dropped frames at 1 000 000 bricks.

## Claude Code setup

`.claude/settings.json` allows the project's commands without prompts (pnpm scripts, prettier,
playwright, turbo, docker compose up/ps/logs, read-only git). Its PostToolUse hook formats every
file written with Prettier (`scripts/claude-format.mjs`), so formatting never fails `pnpm check`.

## Conventions

- **Language:** code, comments, specs and commits are in English. The UI's texts are in French
  ("Tableau sans titre", "Réessayer").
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
- **Commits:** a title `Feature: what it does, in words` (for example "Copy, cut and paste:
  bricks through the system clipboard"), a list of what was built and why, the figures measured,
  then `Spec: docs/specs/<name>.md`.

## Known issues

- The baker sometimes logs `could not serialize access due to concurrent update` (in the API's
  unit tests and in e2e). The tests pass anyway. It has not been investigated.
- The bench counts a frame as dropped past a fixed 33 ms (`DROPPED_MS`). That is 2 frames at
  60 Hz but 6 at 180 Hz, the display's rate when the baseline was taken. On a fast display,
  "dropped" is more lenient than the spec meant.
- `board-history.spec.ts` (~48 s) sets the e2e suite's duration. Splitting it would shorten the
  run.
