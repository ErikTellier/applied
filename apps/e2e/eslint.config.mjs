// The lint of the end-to-end tests: the base of every package (@applied/eslint-config), on Node,
// with the DOM of the pages they script.
import { base, prettier } from '@applied/eslint-config';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';

export default defineConfig([
  globalIgnores(['playwright-report', 'test-results']),
  base(import.meta.dirname),
  {
    files: ['**/*.{ts,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  // Must stay last: turns off the style rules handled by Prettier
  prettier,
]);
