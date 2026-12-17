// Vitest for the contracts: the tests in test/, the coverage of src/ with its thresholds. The
// script that writes the fixtures imports the built package, as Node runs it: here it reads the
// sources, so its test needs no build and never checks a stale one.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^\.\.\/dist\/(.+)\.js$/,
        replacement: `${fileURLToPath(new URL('./src', import.meta.url))}/$1.ts`,
      },
    ],
  },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'html'],
      // A ratchet: the coverage of the tests when it was set, never lower
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
