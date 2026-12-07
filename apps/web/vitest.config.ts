// Vitest for the front: the tests in test/, the @/ alias of src/ and the contracts from their
// sources, as in Vite. The engine's logic runs without a DOM nor a GPU.
import { fileURLToPath } from 'node:url';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    conditions: ['@applied/source', ...defaultClientConditions],
  },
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
