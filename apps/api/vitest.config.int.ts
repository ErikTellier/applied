// Vitest for the API's integration tests (test/**/*.int-spec.ts, on PostgreSQL): the unit tests'
// resolution, a global setup making the test database new and migrated once per run, and one
// file at a time: they share that database.
import { defineConfig } from 'vitest/config';
import { shared } from './vitest.config.js';

export default defineConfig({
  ...shared,
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.int-spec.ts'],
    globalSetup: ['test/database/int.setup.ts'],
    fileParallelism: false,
  },
});
