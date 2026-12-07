// The lint of the API: the base of every package (@applied/eslint-config), on Node.
import { base, prettier } from '@applied/eslint-config';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig([
  base(import.meta.dirname),
  {
    files: ['**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      // Nest modules are decorated classes, sometimes empty
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    },
  },
  // Must stay last: turns off the style rules handled by Prettier
  prettier,
]);
