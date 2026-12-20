# Releases: branches, published versions and the desktop app updating itself

## Status

Built (2026-12-12), not released yet. Approved (2026-12-12): no CI on GitHub but the release's build (the account's 2 000 free minutes
kept); the checks run on this PC before every push instead. The other open questions as proposed.

## Depends on

- `tauri-rust-sqlite.md`: the desktop app (Tauri 2), its NSIS installer, the server it runs on
  127.0.0.1.
- `notebook.md`, step 4: the window reaches the desktop app through the server's `/v1/project`
  routes (`Desktop::act`), never through a Tauri command. The update goes the same way.
- `ribbon-tools.md`: File's buttons, some only for the desktop app (`needs: 'desktop'`).

## Objective

Today the desktop app is built on this PC (`pnpm desktop:build`) and nothing carries a new build
to the app installed: the shortcut opens what the installer last put there, days old. The code is
about to become public, which is the moment to give it a way of working that a public project
has:

- **Branches:** work happens on `feature/<name>` branches, gathered on `dev`; `main` holds only
  what is released.
- **Releases:** a version is published from `main` as a GitHub Release, built, signed and
  uploaded by GitHub Actions, not by hand.
- **Updates:** the installed app sees a new release, says so, and installs it when asked, then
  starts again on the project that was open.

Installed once, the app stays current with what `main` releases.

## Use cases

1. **A feature.** Claude (or the user) starts `feature/notes-export` from `dev` and commits there.
   Each push runs the checks on this PC first (`pnpm check`); once the user agrees, the branch is
   merged into `dev` (by a pull request, or locally), and that push runs them all
   (`pnpm check:full`).
2. **A release.** When `dev` holds what should ship, a pull request `dev → main` is opened and
   merged. `pnpm release minor` on `main` raises the version (0.1.0 → 0.2.0), commits
   "Release: v0.2.0", tags `v0.2.0` and pushes; GitHub Actions builds the installer, signs it and
   publishes the release with its notes.
3. **The app updates.** At start, and every 6 hours while open, the installed app asks for the
   latest release. A newer one is downloaded quietly; then the title bar shows "Update 0.2.0
   ready" with **Restart**. Pressed, the project's text is saved, the installer runs without its
   wizard, and the app opens again on the same project.
4. **Not now.** The user ignores the button: the update waits, the button stays, at the next
   start too. Nothing is installed until the user presses Restart.
5. **Offline, or GitHub down.** The check fails quietly; the app works as before and tries again
   later. File › About says "Could not check for updates" with **Try again**.
6. **Which version is this?** File › About shows the version, the date it was built, the
   release's notes and **Check for updates**.
7. **A broken release.** A release that does not start is fixed by the next one (0.2.1); an app
   that has it updates as usual. A release can also be withdrawn on GitHub: the app then sees the
   previous one as latest and offers nothing (no downgrade).

## Key functionality

1. **Branches.** `main` (released), `dev` (the default branch on GitHub, where pull requests go),
   `feature/<name>` and `fix/<name>` from `dev`. A hotfix may branch from `main` and go back to
   both. Nobody pushes to `main` or `dev` directly once the protections are on (item 6).
2. **Checks before a push, on this PC.** GitHub runs no checks (the free minutes are kept for the
   releases). A git hook (`.githooks/pre-push`, set by `pnpm bootstrap`) runs them before every
   push: `pnpm check` for a feature branch, `pnpm check:full` (with the e2e tests) for `dev` and
   `main`; a failure stops the push. A push of tags alone, or of a branch's deletion, runs
   nothing. The bench is still run by hand.
3. **Versions.** One version for the whole repository, kept in step in `package.json` (root),
   `apps/desktop/src-tauri/tauri.conf.json` and `apps/desktop/src-tauri/Cargo.toml`.
   `pnpm release <patch|minor|major>` (on `main`, clean, up to date) writes it in all three,
   commits, tags `v<version>` and pushes the commit and the tag. Semantic versions: a minor for
   features, a patch for fixes; 1.0.0 when the user decides.
4. **The release workflow.** On a tag `v*`: build on Windows with `tauri-apps/tauri-action`,
   signed with the updater's key (a GitHub secret), creating the release with the installer
   (`applied_<version>_x64-setup.exe`), its signature and `latest.json`. The release's notes are
   the titles of the commits since the last tag, grouped by their prefix ("Notes:",
   "Gallery:"…).
5. **The updater.** `tauri-plugin-updater` in the desktop app, its public key in
   `tauri.conf.json`, its endpoint
   `https://github.com/ErikTellier/applied/releases/latest/download/latest.json`. The installer is
   checked against the key before it runs: a file not signed by the key is refused. NSIS runs in
   `passive` mode (a progress bar, no questions), installing for the current user as today.
6. **What the user does once, by hand** (Claude does not touch GitHub's settings or secrets):
   - makes the repository public;
   - adds the secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The
     key is made on this PC (`pnpm tauri signer generate`) and kept outside the repository; the
     user pastes it into GitHub and keeps a copy somewhere safe. Lost, no update can be signed
     again: the apps installed would have to be installed again by hand;
   - makes `dev` the default branch and protects `main` and `dev` (pull requests only, CI
     passing);
   - installs the first release by hand, from their own terminal or the browser.
7. **In the window.** The update's state comes with `GET /v1/project` (`version`,
   `update: { version, notes, ready }`); Restart is a project action (`POST /v1/project`,
   `{ action: "update" }`) handed to the desktop app like Open or New. The title bar shows the
   button once the update is downloaded; File gets an **About** group: the version and **Check for
   updates**. In a browser (`pnpm dev`, e2e) none of this shows, as File's other desktop
   commands.
8. **CLAUDE.md.** Its Commits section says: work on a `feature/` branch from `dev`, a pull request
   to `dev`, never a push to `main`; a release is `pnpm release`, run when the user asks.

## Technical requirements and design

- **Desktop (Rust, `apps/desktop/src-tauri`):**
  - dependencies `tauri-plugin-updater` and `tauri-plugin-process` (the restart); the
    capability files allow them;
  - `tauri.conf.json`: `bundle.createUpdaterArtifacts: true`, `plugins.updater.pubkey`,
    `plugins.updater.endpoints`, `plugins.updater.windows.installMode: "passive"`;
  - a task checks at start and every 6 hours (`updater().check()`), downloads a newer version
    (`download`), keeps it, and tells the server (`Desktop::update_state`). Restart asks the
    window to save (the note's keepalive save, the board's pending changes), stops the server,
    installs (`install`) and lets the installer start the app again with the project's path;
  - the `Desktop` trait (`crates/applied-server/src/project.rs`) gains `version()` and
    `update()`; `ProjectAction` gains `Update` and `CheckUpdates`.
- **Server:** `GET /v1/project` adds `version` and `update`; the actions above pass through.
- **Front:** `api/project.ts` reads them; the title bar's button; File's About group
  (`ribbon/commands.ts`, `needs: 'desktop'`); polled with the project's info (no new timer: the
  desktop app's check is the timer).
- **Scripts:** `scripts/release.mjs` (`pnpm release <part>`): checks it is on `main`, clean, in
  step with `origin`; writes the version in the three files (and `Cargo.lock`), commits, tags,
  pushes.
- **Workflow:** `.github/workflows/release.yml` alone (tags `v*`, on Windows: `pnpm install`,
  `tauri-action` with `includeUpdaterJson`, the signing secrets), about 15 minutes a release.
- **Hook:** `.githooks/pre-push` calls `scripts/pre-push.mjs`, which reads the refs pushed and
  runs the checks they need; `scripts/bootstrap.mjs` sets `core.hooksPath` to `.githooks`.
- **Build on this PC:** `pnpm desktop:build` keeps working without the key (no updater artifacts
  then); the bench's desktop scenario is unchanged.

## Acceptance criteria

1. A push of a feature branch runs `pnpm check`, of `dev` or `main` `pnpm check:full`; a check
   failing stops the push.
2. `pnpm release patch` on `main` raises the three files' version, commits, tags and pushes; on
   another branch, or with changes not committed, it refuses and says why.
3. A tag `v*` publishes a release holding the installer, its `.sig` and `latest.json`, with
   notes; the installer installs and starts.
4. An app on 0.2.0, a release 0.2.1 published: within a start (or 6 hours) the title bar offers
   it; Restart installs it and the app opens again on the same project, the note being typed
   saved.
5. An installer whose signature does not match is refused and the app stays as it was.
6. Offline, the app starts and works as before; File › About says it could not check.
7. In a browser, nothing about updates shows; the e2e tests pass unchanged.

## Out of scope

- macOS and Linux builds (the workflow could add them later; the app is used on Windows).
- Windows code signing (Authenticode): SmartScreen may warn on the first install by hand. The
  updater's own signature is what protects the updates.
- Channels (a beta from `dev`): only `main` is released.
- Downgrading, or choosing a version.
- Automatic releases on every merge to `main`: a release is a decision, `pnpm release`.

## Open questions

1. Answered: no CI on GitHub; the checks run before each push on this PC.
2. The update installed at Restart only (proposed), or also on its own when the app is closed?
3. The first version released: 0.2.0 (proposed: notes are the first real feature after the
   whiteboard) or 0.1.0?
4. Release notes from the commit titles (proposed), or written by hand in the pull request
   `dev → main`?

## Validation

- Unit tests: the version written in the three files by `release.mjs` (on a copy); the title
  bar's button and File's About from a project's info, desktop or not.
- Server tests: `/v1/project` with a desktop that has an update, and without.
- E2E: unchanged (a browser shows nothing of it).
- By hand: a first release 0.2.0 installed, then 0.2.1 published; the app updates itself, on the
  same project; the same with the network cut.

## As built

- Branches: `dev` made from `main` at 0.1.0; this work on `feature/releases`, merged into `dev`.
- Checks: `.githooks/pre-push` runs `scripts/pre-push.mjs` (`checksFor` reads the refs: `main`
  or `dev` → `pnpm check:full`, another branch → `pnpm check`, tags or deletions → nothing);
  `pnpm bootstrap` sets `core.hooksPath`. No workflow runs checks on GitHub.
- Versions: the root `package.json` gained `"version"`; `scripts/release.mjs` writes the four
  files (`VERSION_FILES`), refuses outside `main`, with changes, out of step with `origin` or
  when the versions differ, runs `cargo update --workspace --offline`, commits, tags (annotated)
  and pushes `main` and the tag atomically (the hook runs `pnpm check:full` on it). `--dry-run`
  says the next version and stops.
- Release workflow: Windows, Node 26, pnpm from `packageManager`, the Rust cache;
  `tauri-action` with `--config src-tauri/tauri.release.conf.json`, which alone turns
  `createUpdaterArtifacts` on, so `pnpm desktop:build` on the PC still needs no key. The notes are
  the commit titles since the previous tag, "Release:" commits left out.
- Key: made with `tauri signer generate`, kept in `%USERPROFILE%\.tauri\` (the private key, its
  password, the public key); the public key is in `tauri.conf.json`.
- Desktop: `tauri-plugin-updater`; a thread checks 10 s after the start, then every 6 hours, and
  on File › About's button; one check at a time; an update downloaded is kept until Restart. The
  install leaves the page (`about:blank`, its pagehide sends a note's text), waits 800 ms, stops
  the server, runs the installer (passive). The bench's file (`APPLIED_BOARD`) checks nothing.
- Server: `Desktop::version` and `Desktop::update` (with defaults), `UpdateState`,
  `ProjectAction::CheckUpdates` and `InstallUpdate` (`/v1/project/check`, `/v1/project/update`);
  `GET /v1/project` adds `version` and `update`.
- Front: the title bar's "Update x ready · Restart"; File's About group (`aboutCommands`): the
  version, checking when pressed, and "Restart to update to x" once downloaded. The project is
  read again every 30 s in the desktop app only, and at 0.3, 2 and 8 s after a check.
- No unit test runs `release.mjs` or `pre-push.mjs` (they are outside the packages' tests); their
  functions (`nextVersion`, `writeVersion`, `checksFor`) were tried by hand, and the release's
  dry run on a feature branch refuses as it should.
- **A project before its update (2026-12-20):** the app converts a project's file as it opens it. A file written by an
  older app is first copied among the project's versions, listed as "Before the update to x" in Versions…,
  where it can be looked at, gone back to or deleted. Without room for the copy the project is neither
  opened nor changed. The copy stays as the older app wrote it: it is read through a copy of its own, so
  that app can still open it. The migrations run in one transaction: one that fails changes nothing.
