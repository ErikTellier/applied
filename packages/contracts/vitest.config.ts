// Vitest for the contracts: the tests in test/, the coverage of src/ with its thresholds.
import { defineConfig } from 'vitest/config';

export default defineConfig({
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
