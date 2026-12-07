// The lint of @applied/contracts: the base of every package (@applied/eslint-config), and no
// import of an app.
import { base, prettier } from '@applied/eslint-config';
import { defineConfig } from 'eslint/config';

export default defineConfig([
  base(import.meta.dirname),
  {
    files: ['**/*.ts'],
    rules: {
      // A contract is what the apps share: no code of an app reaches it
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@applied/*', '!@applied/contracts'],
              message: 'A contract imports no app.',
            },
          ],
        },
      ],
    },
  },
  // Must stay last: turns off the style rules handled by Prettier
  prettier,
]);
