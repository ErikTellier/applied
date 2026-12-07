// Vitest for the API's unit tests (test/**/*.spec.ts): @applied/contracts read from its sources
// (the @applied/source condition), so no build of it comes first. vitest.config.int.ts reuses
// `shared` for the integration tests.
import { defaultServerConditions } from 'vite';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

// The conditions a package's exports are resolved with: the contracts' sources first
const conditions = ['@applied/source', ...defaultServerConditions];

// What the unit and the integration tests share
export const shared = {
  resolve: { conditions },
  ssr: { resolve: { conditions } },
} satisfies ViteUserConfig;

export default defineConfig({
  ...shared,
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'html'],
    },
  },
});
