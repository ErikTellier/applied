# Review guide

Read by `/code-review` (one fresh reviewer, one round). See CLAUDE.md for the project's rules.

1. **A board lost or damaged is always Important.** A change that can lose, corrupt or silently
   rewrite a person's board (the store, the change log, the baking, undo and redo, a migration, the
   updater, an agent's writes) is Important, whatever its size.
2. **Then a dropped frame on a hot path:** rendering, selection, loading, saving. Check
   CLAUDE.md's performance rules: no per-frame allocation, data in typed arrays, nothing uploaded
   to the GPU when nothing changed. A hot-path change with no bench figure is a finding.
3. **A claim needs a file and a line.** No file and line, no finding. Say how the fault happens, in
   one or two sentences.
4. **The binary formats:** when `crates/applied-contracts` or `packages/contracts` changes, check
   both languages and the shared fixtures (`packages/contracts/fixtures/`, written by
   `scripts/write-fixtures.mjs`). A format changed in one language only is Important.
5. **A migration:** check that a board written before it still opens, with its bricks and arrows
   unchanged.
6. **A fix comes with a test that fails without it.** Where the invariant is "what is read is what
   was written", it belongs in the property tests (`properties.rs`, `properties.spec.ts`).
7. **Skip** lockfiles, generated files, fixtures' contents, and anything `pnpm check` already
   checks (formatting, types, lint, tests).
8. **Style and naming are nits:** five at most, after the real findings, never first.
