// Vitest for the front: the tests in test/, the @/ alias of src/ and the contracts from their
// sources, as in Vite. The engine's logic runs without a DOM nor a GPU.
//
// The tests run in Node, where Vite resolves a package by ssr.resolve.conditions, not by
// resolve.conditions (the page's alone): the contracts' condition is given to both, or the tests
// read packages/contracts/dist, missing in a fresh worktree and stale after a merge.
import { fileURLToPath } from 'node:url';
import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    conditions: ['@applied/source', ...defaultClientConditions],
  },
  ssr: { resolve: { conditions: ['@applied/source', ...defaultServerConditions] } },
  test: {
    globals: true,
    include: ['test/**/*.spec.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary', 'html'],
    },
  },
});
