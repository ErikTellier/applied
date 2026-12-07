// The lint of the front: the base of every package (@applied/eslint-config) and React's hooks
// rules, in the browser.
import { base, prettier } from '@applied/eslint-config';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig([
  base(import.meta.dirname),
  reactHooks.configs.flat['recommended-latest'],
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    rules: {
      // Higher-order functions (hooks, factories) type only their outer function
      '@typescript-eslint/explicit-module-boundary-types': [
        'error',
        { allowHigherOrderFunctions: true },
      ],
    },
  },
  // Must stay last: turns off the style rules handled by Prettier
  prettier,
]);
