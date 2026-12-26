// Vitest for the front: the tests in test/, the @/ alias of src/ and the contracts from their
// sources, as in Vite. The engine's logic runs without a DOM nor a GPU.
//
// The tests run in Node, where Vite resolves a package by ssr.resolve.conditions, not by
// resolve.conditions (the page's alone): the contracts' condition is given to both, or the tests
// read packages/contracts/dist, missing in a fresh worktree and stale after a merge.
import { fileURLToPath } from 'node:url';
import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// The tests read and write numbers with points, whatever this PC's language is (src/api/typed-numbers.ts)
process.env['LC_ALL'] = 'en_US.UTF-8';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    conditions: ['@applied/source', ...defaultClientConditions],
  },
  ssr: { resolve: { conditions: ['@applied/source', ...defaultServerConditions] } },
  test: {
    globals: true,
    // One worker per file spent ~1.3 s starting 128 times (35 s against 8 s with workers reused).
    // So the files share their modules, their page and their globals: what one leaves behind fails
    // another, by which one comes next. setupFiles fails the file that leaves it.
    isolate: false,
    setupFiles: ['test/leaves-nothing.ts'],
    // A busy PC is the normal condition: a panel's test takes 1 s alone, and went past the 5 s
    // given by default while the rest was built beside it. So did the plots' code, asked for before
    // theirs: 1 s alone, past the 10 s given
    testTimeout: 20_000,
    hookTimeout: 30_000,
    include: ['test/**/*.spec.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary', 'html'],
    },
  },
});
